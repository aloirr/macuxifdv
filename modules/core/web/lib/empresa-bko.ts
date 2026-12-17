import { formatarCep } from '@macuxi/comum/endereco';
import {
  ehInscricaoEstadualIsenta,
  formatarCnae,
  fusoDoTenantOuPadrao,
  type ConsultaCnpjResposta,
} from '@macuxi/platform-sdk';
import {
  EmpresaCadastroGravarSchema,
  type CepEncontrado,
  type EmpresaCadastro,
  type EmpresaCadastroGravar,
} from '../../contracts';

export const CAMPOS_EMPRESA_CADASTRO = [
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
export type CampoEmpresaCadastro = (typeof CAMPOS_EMPRESA_CADASTRO)[number];
export type FormEmpresaCadastro = Record<CampoEmpresaCadastro, string>;

const CAMPOS_CONTADOS_ALTERACAO: readonly CampoEmpresaCadastro[] = CAMPOS_EMPRESA_CADASTRO.filter(
  (c) => c !== 'cnae_principal_descricao' && c !== 'receita_consultada_em',
);

function rotuloSituacaoCadastral(s: string | null | undefined): string | null {
  const t = s?.trim() ?? '';
  if (!t) return null;
  return t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1).toLocaleLowerCase('pt-BR');
}

/** Converte leitura/resposta de `EmpresaCadastro` para o estado plano de formulário de `Empresa › Dados cadastrais`. */
export function paraFormEmpresaCadastro(
  dados: Partial<Record<CampoEmpresaCadastro, string | null | undefined>> & Pick<EmpresaCadastro, 'razao_social'>,
): FormEmpresaCadastro {
  return {
    razao_social: dados.razao_social ?? '',
    logradouro: dados.logradouro ?? '',
    numero: dados.numero ?? '',
    complemento: dados.complemento ?? '',
    bairro: dados.bairro ?? '',
    municipio: dados.municipio ?? '',
    municipio_ibge: dados.municipio_ibge ?? '',
    uf: dados.uf ?? '',
    cep: dados.cep ? formatarCep(dados.cep) : '',
    telefone: dados.telefone ?? '',
    email: dados.email ?? '',
    inscricao_estadual: dados.inscricao_estadual ?? '',
    porte: dados.porte ?? '',
    regime_tributario: dados.porte === 'MEI' ? 'mei' : (dados.regime_tributario ?? ''),
    cnae_principal: dados.cnae_principal ? formatarCnae(dados.cnae_principal) : '',
    cnae_principal_descricao: dados.cnae_principal_descricao ?? '',
    cnae_secundarios: dados.cnae_secundarios ?? '',
    situacao_cadastral: dados.situacao_cadastral ?? '',
    situacao_cadastral_data: dados.situacao_cadastral_data ?? '',
    data_abertura: dados.data_abertura ?? '',
    natureza_juridica: dados.natureza_juridica ?? '',
    receita_consultada_em: dados.receita_consultada_em ?? '',
  };
}

export function completarCadastro<T extends Record<CampoEmpresaCadastro, string | null>>(
  atual: T,
  r: ConsultaCnpjResposta,
  consultadoEm?: string,
): T {
  const cnaePrincipalFmt = r.cnae_principal ? formatarCnae(r.cnae_principal.codigo) : null;
  const cnaeSecundariosTexto = r.cnae_secundarios?.length
    ? r.cnae_secundarios
        .map((c) => (c.descricao ? `${formatarCnae(c.codigo)} — ${c.descricao}` : formatarCnae(c.codigo)))
        .join('\n')
    : null;
  const fonte: Record<CampoEmpresaCadastro, string | null> = {
    ...r.endereco,
    razao_social: r.razao_social,
    municipio: r.municipio,
    municipio_ibge: r.municipio_ibge ?? null,
    uf: r.uf,
    cep: r.cep ? formatarCep(r.cep) : null,
    telefone: r.telefone,
    email: r.email,
    inscricao_estadual: null,
    porte: r.porte ?? null,
    regime_tributario: r.regime_tributario ?? (r.porte === 'MEI' ? 'mei' : null),
    cnae_principal: cnaePrincipalFmt,
    cnae_principal_descricao: r.cnae_principal?.descricao?.trim() || null,
    cnae_secundarios: cnaeSecundariosTexto,
    situacao_cadastral: rotuloSituacaoCadastral(r.situacao_cadastral),
    situacao_cadastral_data: r.situacao_cadastral_data ?? null,
    data_abertura: r.data_abertura ?? null,
    natureza_juridica: r.natureza_juridica ?? null,
    receita_consultada_em: consultadoEm ?? new Date().toISOString(),
  };
  const novo = { ...atual };
  for (const campo of CAMPOS_EMPRESA_CADASTRO) {
    const valor = fonte[campo];
    if (campo === 'receita_consultada_em') {
      if (valor) novo[campo] = valor as T[typeof campo];
      continue;
    }
    if (!atual[campo]?.trim() && valor) novo[campo] = valor as T[typeof campo];
  }
  if (novo.porte === 'MEI') novo.regime_tributario = 'mei' as T['regime_tributario'];
  return novo;
}

/** Conta quantos campos rastreados pelo formulário foram preenchidos pela consulta na Receita. */
export function contarCamposPreenchidosReceita(
  antes: FormEmpresaCadastro,
  depois: FormEmpresaCadastro,
): number {
  let n = 0;
  for (const campo of CAMPOS_CONTADOS_ALTERACAO) {
    if (antes[campo].trim() === '' && depois[campo].trim() !== '') n += 1;
  }
  return n;
}

/**
 * Sincroniza Porte × Regime tributário exatamente como o Macuxi ERP (`ficha-receita.tsx`):
 * - `Porte === 'MEI'` trava `regime_tributario` em `'mei'` (Simples Nacional — SIMEI).
 * - Saindo de `'MEI'`, troca `'mei'` por `'simples'` (quando há porte selecionado) ou `''`.
 */
export function sincronizarPorteERegimeCadastro(
  atual: FormEmpresaCadastro,
  novoPorte: string,
): FormEmpresaCadastro {
  if (novoPorte === 'MEI') return { ...atual, porte: novoPorte, regime_tributario: 'mei' };
  const proximoRegime =
    atual.regime_tributario === 'mei' ? (novoPorte ? 'simples' : '') : atual.regime_tributario;
  return { ...atual, porte: novoPorte, regime_tributario: proximoRegime };
}

/** Formata o instante ISO da última consulta na Receita no fuso da empresa (`DD/MM/AAAA HH:MM`). */
export function formatarUltimaConsultaReceita(iso: string | null | undefined, fuso?: string | null): string {
  const t = iso?.trim() ?? '';
  if (!t) return '';
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return '';
  const opcoes: Intl.DateTimeFormatOptions = {
    timeZone: fusoDoTenantOuPadrao(fuso),
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  };
  try {
    return new Intl.DateTimeFormat('pt-BR', opcoes).format(d).replace(',', '');
  } catch {
    return new Intl.DateTimeFormat('pt-BR', { ...opcoes, timeZone: fusoDoTenantOuPadrao(undefined) })
      .format(d)
      .replace(',', '');
  }
}

/**
 * Alterna o checkbox `Isento` da Inscrição estadual:
 * - Ao marcar: preserva o valor numérico anterior (se houver) e preenche `'ISENTO'`.
 * - Ao desmarcar: limpa `'ISENTO'` restaurando o valor numérico anterior (ou `''`).
 */
export function alternarIsentoInscricaoEstadual(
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

/**
 * Aplica o resultado da consulta de CEP (`GET /core/cep?cep=`) no formulário sem gravar:
 * preenche Logradouro, Bairro, Município e UF (preservando logradouro/bairro anteriores quando o CEP único de cidade
 * vem sem eles) e formata o CEP no padrão `00000-000`.
 */
export function aplicarCepNoCadastro(atual: FormEmpresaCadastro, cep: CepEncontrado): FormEmpresaCadastro {
  const logradouro = cep.logradouro.trim();
  const bairro = cep.bairro.trim();
  const municipio = cep.cidade.trim();
  const uf = cep.uf.trim().toUpperCase();
  return {
    ...atual,
    cep: formatarCep(atual.cep),
    logradouro: logradouro || atual.logradouro,
    bairro: bairro || atual.bairro,
    municipio: municipio || atual.municipio,
    uf: uf || atual.uf,
  };
}

/** Conta quantos campos mudaram entre o formulário atual e o salvo (ignorando espaços nas pontas). */
export function contarCamposAlteradosCadastro(
  atual: FormEmpresaCadastro,
  salvo: FormEmpresaCadastro,
): number {
  let n = 0;
  for (const campo of CAMPOS_CONTADOS_ALTERACAO) {
    if ((atual[campo] ?? '').trim() !== (salvo[campo] ?? '').trim()) n += 1;
  }
  return n;
}

export const ERRO_NUMERO_EMPRESA = 'Informe o número do endereço (ou S/N).';

export function validarNumeroEmpresaCadastro(numero: string | null | undefined): string | undefined {
  return (numero ?? '').trim() ? undefined : ERRO_NUMERO_EMPRESA;
}

export function validarFormularioEmpresaDados(
  form: FormEmpresaCadastro,
  ehMei: boolean,
): { ok: true; dados: EmpresaCadastroGravar } | { ok: false; erros: Partial<Record<CampoEmpresaCadastro, string>> } {
  const corpo = EmpresaCadastroGravarSchema.safeParse({
    ...form,
    regime_tributario: ehMei ? 'mei' : form.regime_tributario,
  });
  const erroNumero = validarNumeroEmpresaCadastro(form.numero);
  if (corpo.success && !erroNumero) {
    return { ok: true, dados: corpo.data };
  }
  const erros: Partial<Record<CampoEmpresaCadastro, string>> = {};
  if (!corpo.success) {
    for (const issue of corpo.error.issues) {
      const campo = issue.path[0] as CampoEmpresaCadastro | undefined;
      if (campo && !erros[campo]) erros[campo] = issue.message;
    }
  }
  if (erroNumero && !erros.numero) erros.numero = erroNumero;
  return { ok: false, erros };
}
