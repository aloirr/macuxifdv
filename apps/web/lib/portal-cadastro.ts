/**
 * Dados cadastrais da empresa no portal (ADR 0075; R-20261124-090942 item 04): regras puras do cartão "Dados da empresa" da aba
 * Empresa (`components/portal/cartao-dados-cadastrais.tsx`; "Dados cadastrais" é o do menu do usuário: uma tela, um nome por item).
 * - Leitura: `GET rotaCadastroEmpresa` (`DadosCadastraisEmpresaSchema`); o que não está preenchido fica em branco; o endereço numa
 *   linha só (`linhaDoEndereco`).
 * - Edição: as 11 chaves do `GravarDadosCadastraisEmpresaSchema` (CNPJ só leitura); o nome fantasia grava pela rota da marca
 *   (T-0182), só para o time da Macuxi (a gaveta cuida dele).
 * - "Trazer dados da Receita Federal": a consulta existente (`POST /plataforma/cnpj`, ADR 0048) com o CNPJ da empresa preenche SÓ
 *   os campos vazios (`preencherVazios`); nada grava sem o "Salvar".
 * - 422 `CADASTRO_EMPRESA_INVALIDO`: a frase de cada campo (`detalhes.problemas`, caminho `corpo.<campo>`), embaixo do campo.
 */
import { formatarCep } from '@macuxi/comum/endereco';
import type { CepEncontrado } from '@macuxi/core/contracts';
import {
  CODIGOS_CADASTRO_EMPRESA,
  ehInscricaoEstadualIsenta,
  formatarCnae,
  GravarFichaCadastralEmpresaSchema,
  rotuloPorteEmpresa,
  rotuloRegimeTributario,
  type ConsultaCnpjResposta,
  type DadosCadastraisEmpresa,
  type GravarFichaCadastralEmpresa,
} from '@macuxi/platform-sdk';

import { ehRotaAusente, ErroPortal } from './portal-api';
import { formatarTelefone, mascararCnpj } from './portal-formato';

/** As 22 chaves que o administrador edita/persiste (11 da 0102 + `porte` da 0125 + 10 da ficha da Receita 0126). */
export const CAMPOS_CADASTRO = [
  'razao_social',
  'logradouro',
  'numero',
  'complemento',
  'bairro',
  'municipio',
  'municipio_ibge',
  'uf',
  'cep',
  'telefone',
  'email',
  'inscricao_estadual',
  'porte',
  'regime_tributario',
  'cnae_principal',
  'cnae_principal_descricao',
  'cnae_secundarios',
  'situacao_cadastral',
  'situacao_cadastral_data',
  'data_abertura',
  'natureza_juridica',
  'receita_consultada_em',
] as const;
export type CampoCadastro = (typeof CAMPOS_CADASTRO)[number];
/** O que o formulário edita: texto como digitado (vazio = não preenchido). */
export type FormularioCadastro = Record<CampoCadastro, string>;

const CAMPOS_CONTADOS_ALTERACAO: readonly CampoCadastro[] = CAMPOS_CADASTRO.filter(
  (c) => c !== 'cnae_principal_descricao' && c !== 'receita_consultada_em',
);

export const TEXTOS_CADASTRO = Object.freeze({
  titulo: 'Dados da empresa',
  editar: 'Editar',
  salvar: 'Salvar',
  salvando: 'Salvando…',
  cancelar: 'Cancelar',
  descartar: 'Descartar',
  salvos: 'Dados da empresa salvos.',
  receita: 'Atualizar pela Receita',
  buscando: 'Consultando a Receita…',
  buscarCep: 'Buscar CEP',
  buscandoCep: 'Buscando…',
  cepPreenchido: 'Endereço preenchido pelo CEP. Confira e salve.',
  preenchidos: (n: number, peloCep = false) =>
    `${n === 1 ? '1 campo preenchido' : `${n} campos preenchidos`} com os dados da Receita.${peloCep ? ' Endereço completado pelo CEP.' : ''} Confira e salve.`,
  nadaVazio: 'A Receita não tem dado para os campos vazios.',
  buscandoDados: 'Buscando os dados da empresa…',
});

export const ROTULOS_CADASTRO: Readonly<Record<CampoCadastro | 'cnpj' | 'nome_fantasia', string>> = Object.freeze({
  cnpj: 'CNPJ',
  razao_social: 'Razão social',
  nome_fantasia: 'Nome fantasia',
  logradouro: 'Logradouro',
  numero: 'Número',
  complemento: 'Complemento',
  bairro: 'Bairro',
  municipio: 'Município',
  municipio_ibge: 'Código IBGE',
  uf: 'UF',
  cep: 'CEP',
  telefone: 'Telefone',
  email: 'E-mail',
  inscricao_estadual: 'Inscrição estadual',
  porte: 'Porte',
  regime_tributario: 'Regime tributário',
  cnae_principal: 'Principal',
  cnae_principal_descricao: 'Descrição do CNAE principal',
  cnae_secundarios: 'Secundários',
  situacao_cadastral: 'Situação',
  situacao_cadastral_data: 'Data da situação',
  data_abertura: 'Abertura',
  natureza_juridica: 'Natureza jurídica',
  receita_consultada_em: 'Última consulta',
});

export const ROTULO_ENDERECO = 'Endereço';

/** Campos que ocupam a linha toda no cartão e na gaveta (o resto vai em pares). */
export const CAMPOS_LARGOS: ReadonlySet<string> = new Set(['razao_social', 'nome_fantasia', 'endereco', 'email']);

function rotuloSituacaoCadastral(s: string | null | undefined): string | null {
  const t = s?.trim() ?? '';
  if (!t) return null;
  return t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1).toLocaleLowerCase('pt-BR');
}

/** Converte data civil ISO (`YYYY-MM-DD`) para `DD/MM/AAAA`; mantém valores já formatados ou retorna `''`. */
export function formatarDataCivilBrPortal(iso: string | null | undefined): string {
  const t = iso?.trim() ?? '';
  if (!t) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : t;
}

/** Formata o instante ISO da última consulta na Receita no fuso da empresa (`Consultada em DD/MM/AAAA HH:MM`). */
export function formatarUltimaConsultaPortal(iso: string | null | undefined, fuso?: string | null): string {
  const t = iso?.trim() ?? '';
  if (!t) return '';
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return '';
  try {
    const fmt = new Intl.DateTimeFormat('pt-BR', {
      timeZone: fuso?.trim() || 'America/Manaus',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return `Consultada em ${fmt.format(d).replace(',', '')}`;
  } catch {
    return `Consultada em ${t.slice(0, 10).split('-').reverse().join('/')}`;
  }
}

/** Sincroniza Porte × Regime tributário exatamente como o Macuxi ERP (`ficha-receita.tsx`). */
export function sincronizarPorteERegimePortal(atual: FormularioCadastro, novoPorte: string): FormularioCadastro {
  if (novoPorte === 'MEI') return { ...atual, porte: novoPorte, regime_tributario: 'mei' };
  const proximoRegime =
    atual.regime_tributario === 'mei' ? (novoPorte ? 'simples' : '') : atual.regime_tributario;
  return { ...atual, porte: novoPorte, regime_tributario: proximoRegime };
}

/**
 * Linhas do cadastro, na ordem da tela (a gaveta; o cartão junta o endereço em `linhasDaLeitura`): CNPJ, inscrição estadual,
 * porte, regime tributário, razão social, nome fantasia, endereço, telefone e e-mail. `valor` vazio = não preenchido.
 */
export function linhasDoCadastro(d: DadosCadastraisEmpresa): { campo: keyof typeof ROTULOS_CADASTRO; rotulo: string; valor: string }[] {
  const valores: Partial<Record<keyof typeof ROTULOS_CADASTRO, string>> = {
    cnpj: d.cnpj ? mascararCnpj(d.cnpj) : '',
    razao_social: d.razao_social,
    nome_fantasia: d.nome_fantasia ?? '',
    logradouro: d.logradouro ?? '',
    numero: d.numero ?? '',
    complemento: d.complemento ?? '',
    bairro: d.bairro ?? '',
    municipio: d.municipio ?? '',
    uf: d.uf ?? '',
    cep: d.cep ? formatarCep(d.cep) : '',
    telefone: d.telefone ? formatarTelefone(d.telefone) : '',
    email: d.email ?? '',
    inscricao_estadual: d.inscricao_estadual ?? '',
    porte: rotuloPorteEmpresa(d.porte),
    regime_tributario: rotuloRegimeTributario(d.regime_tributario),
  };
  const ordem = ['cnpj', 'inscricao_estadual', 'porte', 'razao_social', 'nome_fantasia', 'logradouro', 'numero', 'complemento', 'bairro', 'municipio', 'uf', 'cep', 'telefone', 'email'] as const;
  return ordem.map((campo) => ({ campo, rotulo: ROTULOS_CADASTRO[campo], valor: valores[campo] ?? '' }));
}

/**
 * O endereço numa linha só, no cartão (R-20261124-090942 item 04, RD-3130): "Rua X, 100 · Sala 2 · Chapada · Manaus/AM ·
 * 69000-000"; o que falta sai da linha; tudo vazio = em branco. A gaveta edita os campos separados.
 */
export function linhaDoEndereco(d: DadosCadastraisEmpresa): string {
  const v = (x: string | null | undefined) => x?.trim() ?? '';
  const rua = [v(d.logradouro), v(d.numero)].filter(Boolean).join(', ');
  const cidade = [v(d.municipio), v(d.uf)].filter(Boolean).join('/');
  return [rua, v(d.complemento), v(d.bairro), cidade, d.cep ? formatarCep(d.cep) : ''].filter(Boolean).join(' · ');
}

type LinhaDaLeitura = { campo: keyof typeof ROTULOS_CADASTRO | 'endereco'; rotulo: string; valor: string };

/** Os 7 campos do endereço, que o cartão junta em `linhaDoEndereco`. */
const CAMPOS_ENDERECO: ReadonlySet<string> = new Set(['logradouro', 'numero', 'complemento', 'bairro', 'municipio', 'uf', 'cep']);

/** Linhas do cartão (só leitura): as de `linhasDoCadastro`, com o endereço numa linha só, no lugar do logradouro. */
export function linhasDaLeitura(d: DadosCadastraisEmpresa): LinhaDaLeitura[] {
  return linhasDoCadastro(d).flatMap((l): LinhaDaLeitura[] => {
    if (l.campo === 'logradouro') return [{ campo: 'endereco', rotulo: ROTULO_ENDERECO, valor: linhaDoEndereco(d) }];
    return CAMPOS_ENDERECO.has(l.campo) ? [] : [l];
  });
}

/** Formulário a partir do cadastro lido (CEP, telefone e CNAE já com a máscara). */
export function formularioDoCadastro(d: DadosCadastraisEmpresa): FormularioCadastro {
  return {
    razao_social: d.razao_social,
    logradouro: d.logradouro ?? '',
    numero: d.numero ?? '',
    complemento: d.complemento ?? '',
    bairro: d.bairro ?? '',
    municipio: d.municipio ?? '',
    municipio_ibge: d.municipio_ibge ?? '',
    uf: d.uf ?? '',
    cep: d.cep ? formatarCep(d.cep) : '',
    telefone: d.telefone ? formatarTelefone(d.telefone) : '',
    email: d.email ?? '',
    inscricao_estadual: d.inscricao_estadual ?? '',
    porte: d.porte ?? '',
    regime_tributario: d.porte === 'MEI' ? 'mei' : (d.regime_tributario ?? ''),
    cnae_principal: d.cnae_principal ? formatarCnae(d.cnae_principal) : '',
    cnae_principal_descricao: d.cnae_principal_descricao ?? '',
    cnae_secundarios: d.cnae_secundarios ?? '',
    situacao_cadastral: d.situacao_cadastral ?? '',
    situacao_cadastral_data: d.situacao_cadastral_data ?? '',
    data_abertura: d.data_abertura ?? '',
    natureza_juridica: d.natureza_juridica ?? '',
    receita_consultada_em: d.receita_consultada_em ?? '',
  };
}

/**
 * Alterna o checkbox `Isento` da Inscrição estadual no Superadmin:
 * - Ao marcar: preserva o valor numérico anterior (se houver) e preenche `'ISENTO'`.
 * - Ao desmarcar: limpa `'ISENTO'` restaurando o valor numérico anterior (ou `''`).
 */
export function alternarIsentoInscricaoEstadualPortal(
  atual: string,
  ultimoNumerico: string,
  marcar: boolean,
): { inscricao_estadual: string; ultimoNumerico: string } {
  if (marcar) {
    const preservado = ehInscricaoEstadualIsenta(atual) ? ultimoNumerico : atual;
    return { inscricao_estadual: 'ISENTO', ultimoNumerico: preservado };
  }
  const restaurado = ehInscricaoEstadualIsenta(ultimoNumerico) ? '' : ultimoNumerico;
  return { inscricao_estadual: restaurado, ultimoNumerico: restaurado };
}

/** O que a Receita devolve, campo a campo (`null` = a Receita não tem). A inscrição estadual não vem da Receita. */
function daReceita(r: ConsultaCnpjResposta, consultadoEm?: string): Record<CampoCadastro, string | null> {
  const cnaeSecundariosTexto = r.cnae_secundarios?.length
    ? r.cnae_secundarios
        .map((c) => (c.descricao ? `${formatarCnae(c.codigo)} — ${c.descricao}` : formatarCnae(c.codigo)))
        .join('\n')
    : null;
  return {
    razao_social: r.razao_social,
    logradouro: r.endereco.logradouro,
    numero: r.endereco.numero,
    complemento: r.endereco.complemento,
    bairro: r.endereco.bairro,
    municipio: r.municipio,
    municipio_ibge: r.municipio_ibge ?? null,
    uf: r.uf,
    cep: r.cep ? formatarCep(r.cep) : null,
    telefone: r.telefone ? formatarTelefone(r.telefone) : null,
    email: r.email,
    inscricao_estadual: null,
    porte: r.porte ?? null,
    regime_tributario: r.regime_tributario ?? (r.porte === 'MEI' ? 'mei' : null),
    cnae_principal: r.cnae_principal ? formatarCnae(r.cnae_principal.codigo) : null,
    cnae_principal_descricao: r.cnae_principal?.descricao?.trim() || null,
    cnae_secundarios: cnaeSecundariosTexto,
    situacao_cadastral: rotuloSituacaoCadastral(r.situacao_cadastral),
    situacao_cadastral_data: r.situacao_cadastral_data ?? null,
    data_abertura: r.data_abertura ?? null,
    natureza_juridica: r.natureza_juridica ?? null,
    receita_consultada_em: consultadoEm ?? new Date().toISOString(),
  };
}

/**
 * Preenche SÓ os campos vazios (ou só com espaços) com o que a Receita tem (ADR 0075 §5): o que o administrador já digitou nunca
 * é sobrescrito. Devolve o formulário novo, os campos preenchidos, na ordem da tela, e `peloCep`: algum campo
 * preenchido veio do CEP (`r.pelo_cep`, T-0213; pesquisa de CEP da RN-CORE-75), não da
 * Receita; o aviso diz "Endereço completado pelo CEP".
 */
export function preencherVazios(
  atual: FormularioCadastro,
  r: ConsultaCnpjResposta,
  consultadoEm?: string,
): { formulario: FormularioCadastro; preenchidos: CampoCadastro[]; peloCep: boolean } {
  const receita = daReceita(r, consultadoEm);
  const formulario = { ...atual };
  const preenchidos: CampoCadastro[] = [];
  for (const c of CAMPOS_CADASTRO) {
    const valor = receita[c]?.trim();
    if (c === 'receita_consultada_em') {
      if (valor) formulario[c] = valor;
      continue;
    }
    if ((atual[c] ?? '').trim() === '' && valor) {
      formulario[c] = valor;
      if (c !== 'cnae_principal_descricao') preenchidos.push(c);
    }
  }
  if (formulario.porte === 'MEI') formulario.regime_tributario = 'mei';
  const doCep: readonly string[] = r.pelo_cep ?? [];
  return { formulario, preenchidos, peloCep: preenchidos.some((c) => doCep.includes(c)) };
}

/** O formulário mudou em relação ao que foi lido (sem contar espaços nas pontas). */
export function formularioMudou(f: FormularioCadastro, lido: FormularioCadastro): boolean {
  return CAMPOS_CADASTRO.some((c) => (f[c] ?? '').trim() !== (lido[c] ?? '').trim());
}

/**
 * Aplica o endereço devolvido por `GET /api-proxy/portal/cep?cep=` no formulário sem gravar:
 * preenche Logradouro, Bairro, Município e UF (preservando logradouro/bairro anteriores quando o CEP único de cidade vem vazio)
 * e formata o CEP no padrão `00000-000`.
 */
export function aplicarCepNoFormulario(atual: FormularioCadastro, cep: CepEncontrado): FormularioCadastro {
  const logradouro = cep.logradouro.trim();
  const bairro = cep.bairro.trim();
  const municipio = cep.cidade.trim();
  const uf = cep.uf.trim().toUpperCase();
  return {
    ...atual,
    cep: atual.cep.replace(/\D/g, '').length === 8 ? formatarCep(atual.cep) : atual.cep,
    logradouro: logradouro || atual.logradouro,
    bairro: bairro || atual.bairro,
    municipio: municipio || atual.municipio,
    uf: uf || atual.uf,
  };
}

/** Total de campos alterados (campos visíveis do cadastro + nome fantasia quando editável e modificado). */
export function contarCamposAlterados(
  f: FormularioCadastro,
  lido: FormularioCadastro,
  nomeFantasiaMudou = false,
): number {
  let n = nomeFantasiaMudou ? 1 : 0;
  for (const c of CAMPOS_CONTADOS_ALTERACAO) {
    if ((f[c] ?? '').trim() !== (lido[c] ?? '').trim()) n += 1;
  }
  return n;
}

export function textoCamposAlterados(n: number): string {
  if (n <= 0) return '';
  return n === 1 ? '1 campo alterado' : `${n} campos alterados`;
}

export type ErrosDoCadastro = Partial<Record<CampoCadastro, string>>;

/** Erros por campo a partir dos problemas do Zod (na tela) ou do `detalhes.problemas` da API (`corpo.<campo>`). */
function errosDosProblemas(problemas: readonly { caminho: string; mensagem: string }[]): ErrosDoCadastro {
  const erros: ErrosDoCadastro = {};
  for (const p of problemas) {
    const campo = p.caminho.replace(/^corpo\./, '').split('.')[0] as CampoCadastro;
    if ((CAMPOS_CADASTRO as readonly string[]).includes(campo) && !erros[campo]) erros[campo] = p.mensagem;
  }
  return erros;
}

/**
 * Confere o formulário com o schema do SDK antes de enviar (a API revalida): o corpo do `PUT` (normalizado) ou os
 * erros por campo.
 */
export function corpoDoCadastro(f: FormularioCadastro): { ok: true; corpo: GravarFichaCadastralEmpresa } | { ok: false; erros: ErrosDoCadastro } {
  const p = GravarFichaCadastralEmpresaSchema.safeParse(f);
  const faltaNumero = f.numero.trim().length === 0;
  if (p.success && !faltaNumero) return { ok: true, corpo: p.data };
  const erros: ErrosDoCadastro = p.success
    ? {}
    : errosDosProblemas(p.error.issues.map((i) => ({ caminho: i.path.join('.'), mensagem: i.message })));
  if (faltaNumero && !erros.numero) erros.numero = 'Informe o número do endereço (ou S/N).';
  return { ok: false, erros };
}

/** 422 `CADASTRO_EMPRESA_INVALIDO` → erros por campo; outro erro → `null` (a gaveta mostra a mensagem geral). */
export function errosDaApi(e: unknown): ErrosDoCadastro | null {
  if (!(e instanceof ErroPortal) || e.status !== 422 || e.codigo !== CODIGOS_CADASTRO_EMPRESA.invalido) return null;
  const lista = Array.isArray(e.detalhes?.problemas) ? (e.detalhes.problemas as unknown[]) : [];
  const problemas = lista.filter((p): p is { caminho: string; mensagem: string } => !!p && typeof (p as { caminho?: unknown }).caminho === 'string' && typeof (p as { mensagem?: unknown }).mensagem === 'string');
  const erros = errosDosProblemas(problemas);
  return Object.keys(erros).length > 0 ? erros : null;
}

/** 503 `CADASTRO_EMPRESA_INDISPONIVEL` (banco sem a 0102) ou a rota ainda ausente: o cartão diz que não está disponível. */
export function cadastroIndisponivel(e: unknown): boolean {
  return ehRotaAusente(e) || (e instanceof ErroPortal && e.status === 503 && e.codigo === CODIGOS_CADASTRO_EMPRESA.indisponivel);
}
