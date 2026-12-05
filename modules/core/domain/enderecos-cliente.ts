/**
 * Regras puras dos 3 endereços do cliente com IBGE (`principal`, `cobranca`, `entrega`) — Frente B,
 * paridade 1:1 FDV = Macuxi ERP (RN-CORE-97: 3 tipos únicos por cliente com códigos UF e Município IBGE).
 */
import type { EnderecoClienteIbge } from '../contracts';

export const TIPOS_TRES_ENDERECOS = ['principal', 'cobranca', 'entrega'] as const;
export type TipoTresEnderecos = (typeof TIPOS_TRES_ENDERECOS)[number];

export const ROTULO_TIPO_ENDERECO: Readonly<Record<TipoTresEnderecos, string>> = Object.freeze({
  principal: 'Endereço Principal (Receita Federal)',
  cobranca: 'Endereço de Cobrança',
  entrega: 'Endereço de Entrega',
});

export interface EnderecoFormularioIbge {
  codigo_uf: string;
  uf: string;
  codigo_municipio: string;
  municipio: string;
  bairro: string;
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
}

export const ENDERECO_IBGE_VAZIO: EnderecoFormularioIbge = Object.freeze({
  codigo_uf: '',
  uf: '',
  codigo_municipio: '',
  municipio: '',
  bairro: '',
  cep: '',
  logradouro: '',
  numero: '',
  complemento: '',
});

export interface EnderecoPersistivelIbge {
  tipo: TipoTresEnderecos;
  codigo_uf: string | null;
  uf: string;
  codigo_municipio: string | null;
  cidade: string;
  bairro: string | null;
  cep: string | null;
  logradouro: string;
  numero: string | null;
  complemento: string | null;
  principal: boolean;
}

const limpar = (v: string | null | undefined): string => (v ?? '').trim();
const limparOuNull = (v: string | null | undefined): string | null => {
  const s = limpar(v);
  return s === '' ? null : s;
};
const limparCep = (v: string | null | undefined): string | null => {
  const d = limpar(v).replace(/\D/g, '');
  return d.length === 8 ? d : null;
};

/** RN-CORE-97: copia integralmente o endereço principal para Cobrança ou Entrega (incluindo códigos IBGE). */
export function copiarEnderecoPrincipal(principal: EnderecoFormularioIbge): EnderecoFormularioIbge {
  return {
    codigo_uf: principal.codigo_uf,
    uf: principal.uf,
    codigo_municipio: principal.codigo_municipio,
    municipio: principal.municipio,
    bairro: principal.bairro,
    cep: principal.cep,
    logradouro: principal.logradouro,
    numero: principal.numero,
    complemento: principal.complemento,
  };
}

/** Converte payload da API/contrato para o formato de formulário de 1 bloco de endereço IBGE. */
export function formularioDoEnderecoIbge(e?: EnderecoClienteIbge | null): EnderecoFormularioIbge {
  if (!e) return { ...ENDERECO_IBGE_VAZIO };
  const codigoMun = limpar(e.codigo_municipio);
  const codigoUf = limpar(e.codigo_uf) || (codigoMun.length === 7 ? codigoMun.slice(0, 2) : '');
  return {
    codigo_uf: codigoUf,
    uf: limpar(e.uf).toUpperCase(),
    codigo_municipio: codigoMun,
    municipio: limpar(e.municipio ?? e.cidade),
    bairro: limpar(e.bairro),
    cep: limpar(e.cep),
    logradouro: limpar(e.logradouro),
    numero: limpar(e.numero),
    complemento: limpar(e.complemento),
  };
}

/** Converte formulário de endereço IBGE para o payload canônico da API. */
export function payloadDoEnderecoIbge(
  e: EnderecoFormularioIbge,
  mesmoQuePrincipal?: boolean,
): EnderecoClienteIbge {
  const codigoMun = limparOuNull(e.codigo_municipio);
  const codigoUf = limparOuNull(e.codigo_uf) ?? (codigoMun && codigoMun.length === 7 ? codigoMun.slice(0, 2) : null);
  const uf = limparOuNull(e.uf)?.toUpperCase() ?? null;
  const municipio = limparOuNull(e.municipio);
  return {
    codigo_uf: codigoUf,
    uf,
    codigo_municipio: codigoMun,
    municipio,
    cidade: municipio,
    bairro: limparOuNull(e.bairro),
    cep: limparOuNull(e.cep),
    logradouro: limparOuNull(e.logradouro),
    numero: limparOuNull(e.numero),
    complemento: limparOuNull(e.complemento),
    ...(mesmoQuePrincipal !== undefined ? { mesmo_que_principal: mesmoQuePrincipal } : {}),
  };
}

/** RN-CORE-97: verifica se dois endereços têm os mesmos dados (usado para marcar/desmarcar "Mesmo endereço principal"). */
export function enderecosIguais(a: EnderecoFormularioIbge, b: EnderecoFormularioIbge): boolean {
  return (
    limpar(a.codigo_uf) === limpar(b.codigo_uf) &&
    limpar(a.uf).toUpperCase() === limpar(b.uf).toUpperCase() &&
    limpar(a.codigo_municipio) === limpar(b.codigo_municipio) &&
    limpar(a.municipio) === limpar(b.municipio) &&
    limpar(a.bairro) === limpar(b.bairro) &&
    limpar(a.cep).replace(/\D/g, '') === limpar(b.cep).replace(/\D/g, '') &&
    limpar(a.logradouro) === limpar(b.logradouro) &&
    limpar(a.numero) === limpar(b.numero) &&
    limpar(a.complemento) === limpar(b.complemento)
  );
}

/** RN-CORE-97: valida coerência entre código UF (2 dígitos) e código Município IBGE (7 dígitos). */
export function codigoIbgeCoerente(codigoUf: string | null | undefined, codigoMunicipio: string | null | undefined): boolean {
  const uf = limpar(codigoUf);
  const mun = limpar(codigoMunicipio);
  if (uf && !/^[0-9]{2}$/.test(uf)) return false;
  if (mun && !/^[0-9]{7}$/.test(mun)) return false;
  if (uf && mun && mun.slice(0, 2) !== uf) return false;
  return true;
}

/**
 * Normaliza um endereço para gravação em `core.cliente_endereco`.
 * Retorna `null` se faltar algum campo mínimo exigido pela tabela (`logradouro`, `cidade` ou `uf`).
 */
export function normalizarEnderecoParaBanco(
  tipo: TipoTresEnderecos,
  e: EnderecoClienteIbge | null | undefined,
): EnderecoPersistivelIbge | null {
  if (!e) return null;
  const logradouro = limpar(e.logradouro);
  const cidade = limpar(e.municipio ?? e.cidade);
  const uf = limpar(e.uf).toUpperCase();
  if (!logradouro || !cidade || !/^[A-Z]{2}$/.test(uf)) return null;
  const codigoMun = limparOuNull(e.codigo_municipio);
  const codigoMunValido = codigoMun && /^[0-9]{7}$/.test(codigoMun) ? codigoMun : null;
  const codigoUfBruto = limparOuNull(e.codigo_uf);
  const codigoUfValido =
    codigoUfBruto && /^[0-9]{2}$/.test(codigoUfBruto)
      ? codigoUfBruto
      : codigoMunValido
        ? codigoMunValido.slice(0, 2)
        : null;
  // Garante coerência (nunca envia codigo_uf diferente de left(codigo_municipio, 2))
  const codigoUfFinal = codigoMunValido ? codigoMunValido.slice(0, 2) : codigoUfValido;
  return {
    tipo,
    codigo_uf: codigoUfFinal,
    uf,
    codigo_municipio: codigoMunValido,
    cidade,
    bairro: limparOuNull(e.bairro),
    cep: limparCep(e.cep),
    logradouro,
    numero: limparOuNull(e.numero),
    complemento: limparOuNull(e.complemento),
    principal: tipo === 'principal',
  };
}

/**
 * RN-CORE-97: resolve os até 3 endereços persistíveis (`principal`, `cobranca`, `entrega`) a partir
 * dos campos planos legados + blocos `endereco_principal`, `endereco_cobranca`, `endereco_entrega`.
 * Quando `mesmo_que_principal === true` em cobrança ou entrega, replica o endereço principal.
 */
export function resolverTresEnderecosDoCliente(entrada: {
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  uf?: string | null;
  cep?: string | null;
  codigo_uf?: string | null;
  codigo_municipio?: string | null;
  endereco_principal?: EnderecoClienteIbge | null;
  endereco_cobranca?: EnderecoClienteIbge | null;
  endereco_entrega?: EnderecoClienteIbge | null;
}): EnderecoPersistivelIbge[] {
  const principalFonte: EnderecoClienteIbge = entrada.endereco_principal ?? {
    codigo_uf: entrada.codigo_uf ?? null,
    uf: entrada.uf ?? null,
    codigo_municipio: entrada.codigo_municipio ?? null,
    municipio: entrada.cidade ?? null,
    cidade: entrada.cidade ?? null,
    bairro: entrada.bairro ?? null,
    cep: entrada.cep ?? null,
    logradouro: entrada.logradouro ?? null,
    numero: entrada.numero ?? null,
    complemento: entrada.complemento ?? null,
  };

  const cobrancaFonte = entrada.endereco_cobranca?.mesmo_que_principal ? principalFonte : entrada.endereco_cobranca;
  const entregaFonte = entrada.endereco_entrega?.mesmo_que_principal ? principalFonte : entrada.endereco_entrega;

  const resultado: EnderecoPersistivelIbge[] = [];
  const p = normalizarEnderecoParaBanco('principal', principalFonte);
  if (p) resultado.push(p);
  const c = normalizarEnderecoParaBanco('cobranca', cobrancaFonte);
  if (c) resultado.push(c);
  const e = normalizarEnderecoParaBanco('entrega', entregaFonte);
  if (e) resultado.push(e);
  return resultado;
}
