/**
 * "Nova empresa" do portal `config.` (spec docs/design/telas/portal-config-enxuto.md §4 e §11): corpo do
 * `POST /v1/plataforma/empresas-com-plano` (`CriarEmpresaComPlanoSchema`, ADR 0047), erros por campo em pt-BR e o aviso de sucesso
 * de uma vez só. Puro, para teste.
 * - Código da empresa = código da licença, UF + 4 dígitos (ex.: AM4821; migração 0068). O contrato de hoje ainda pede o `codigo`
 *   (o servidor não sorteia pela UF): o portal sorteia o número e confere antes com `simular: true` que o código é novo
 *   (`resultado: 'criado'`); código já em uso = sorteia outro. Sem o campo "Código" na tela.
 * - Sem `parametros` (R-20261114-122200: a empresa nasce com os padrões) e sem `modulos` (vêm do plano, RN-PLA-01).
 * - Administrador inicial (RN-CORE-34) com a senha na RN-CORE-32; a senha só vive no estado da tela (nunca em storage, URL ou log).
 */
import { ehUf } from '@macuxi/comum/endereco';
import { faltasNaSenha, mensagemDaSenha, textoDoErroDaSenha } from '@macuxi/core/contracts';
import {
  AdminInicialEmpresaSchema,
  CriarEmpresaComPlanoRespostaSchema,
  CriarEmpresaComPlanoSchema,
  type ConsultaCnpjResposta,
  type CriarEmpresaComPlanoResposta,
  type PorteEmpresa,
  type SituacaoCadastral,
} from '@macuxi/platform-sdk';

import { ErroPortal, type OpcoesChamada } from './portal-api';
import { CAMPOS_VAZIOS, cnpjLiberaCriar, textoDoEstadoCnpj, type CamposDaReceita, type EstadoCnpj } from './portal-cnpj';
import { codigoDaLicenca } from './portal-formato';
import { adicionaisDaEscolha, ESCOLHA_VAZIA, errosDaEscolha, mensagensDosProblemas, type EscolhaDaTela } from './portal-planos';
import { ROTAS_PORTAL } from './portal-rotas';

export const TEXTOS_NOVA_EMPRESA = Object.freeze({
  titulo: 'Nova empresa',
  empresa: 'Empresa',
  criar: 'Criar empresa',
  criando: 'Criando…',
  confira: 'Confira os campos marcados.',
  escolhaUf: 'Escolha a UF.',
  // o código já está no cabeçalho da página da empresa (RD-2614)
  criada: 'Empresa criada.',
});

/** Etapas oficiais do assistente "Nova empresa" em popup amplo (FDV-UI-04). */
export const ETAPAS_NOVA_EMPRESA = Object.freeze([
  { numero: 1, titulo: 'Empresa e CNPJ' },
  { numero: 2, titulo: 'Plano, módulos e licenças' },
  { numero: 3, titulo: 'Administrador inicial' },
  { numero: 4, titulo: 'Conferência' },
] as const);

export type EtapaNovaEmpresa = (typeof ETAPAS_NOVA_EMPRESA)[number]['numero'];

export const TEXTOS_ASSISTENTE_EMPRESA = Object.freeze({
  continuar: 'Continuar',
  voltarEtapa: 'Voltar etapa',
  cancelar: 'Cancelar',
  subtituloEtapa: (etapa: EtapaNovaEmpresa) => {
    const item = ETAPAS_NOVA_EMPRESA[etapa - 1] ?? ETAPAS_NOVA_EMPRESA[0];
    return `Etapa ${etapa} de ${ETAPAS_NOVA_EMPRESA.length} · ${item.titulo}`;
  },
  codigoPlaceholder: 'Automático (UF + 4 dígitos)',
  codigoInvalido: 'Use de 2 a 40 letras minúsculas, dígitos ou hífen.',
  codigoEmUso: 'Este código já está em uso. Escolha outro ou deixe em branco.',
  codigoAutomaticoResumo: 'Automático (gerado pela UF)',
  cnpjObrigatorio: 'Consulte um CNPJ ativo na Receita para continuar.',
  cnpjBuscando: 'Aguarde a consulta na Receita.',
  criadaNaLista: (razaoSocial: string, codigo: string) => `Empresa ${razaoSocial} (${codigoDaLicenca(codigo)}) criada.`,
  seloNova: 'Nova',
});

/** Textos do bloco "Administrador da empresa" (§4 item 3; RD-0272), os mesmos no passo antigo (RD-2620). */
export const TEXTOS_ADMIN = Object.freeze({
  titulo: 'Administrador da empresa',
  passeASenha: 'Passe esta senha ao administrador.',
  faltaAdmin: 'Informe o administrador da empresa.',
  nomeVazio: 'Informe o nome.',
  emailVazio: 'Informe o e-mail.',
  senhaVazia: 'Informe a senha inicial.',
  nomeCurto: 'Informe o nome, de 2 a 120 caracteres.',
  emailInvalido: 'Informe um e-mail válido, como nome@empresa.com.br.',
});

/** Cópia de `e` sem as chaves dadas (o erro antigo do campo some ao digitar). */
export function semChaves(e: Record<string, string>, ...ks: string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(e).filter(([c]) => !ks.includes(c)));
}

export interface AdminDoForm {
  nome: string;
  email: string;
  senha: string;
}

/** O que a tela manda (os outros campos da Receita, como endereço e CNAE, só aparecem: o contrato da empresa não os tem). */
export interface FormNovaEmpresa {
  cnpj: string;
  razao_social: string;
  uf: string;
  fuso: string;
  escolha: EscolhaDaTela;
  admin: AdminDoForm;
  /** Chave de idempotência da assinatura (`EscolhaNaCriacaoSchema.pedido_id`), gerada no portal. */
  pedido_id: string;
  /** Código/slug opcional digitado pelo operador; vazio = sorteado automaticamente pela UF. */
  codigo?: string;
}

/** Resultado retornado à `ListaEmpresas` após criar a empresa sem navegar para fora. */
export interface EmpresaCriadaNoPortal {
  tenant_id: string;
  codigo: string;
  razao_social: string;
}

/** Mesmo formato aceito pelo `CodigoTenant` do SDK (2 a 40 letras minúsculas, dígitos ou hífen). */
const CODIGO_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;

/** Normaliza a digitação do campo opcional de código/slug (minúsculas, letras, dígitos e hífen, até 40 chars). */
export function normalizarCodigoSlug(valor: string): string {
  return valor
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 40);
}

/** Erro do código/slug opcional (vazio = válido, pois será sorteado pela UF). */
export function erroDoCodigoOpcional(valor: string): string | null {
  const limpo = valor.trim().toLowerCase();
  if (!limpo) return null;
  return CODIGO_SLUG_RE.test(limpo) ? null : TEXTOS_ASSISTENTE_EMPRESA.codigoInvalido;
}

/** Porte extraído da consulta da Receita, inferindo `MEI` também pelo `regime_tributario`. */
export function porteDaConsulta(r: Pick<ConsultaCnpjResposta, 'porte' | 'regime_tributario'>): PorteEmpresa | null {
  if (r.porte) return r.porte;
  return r.regime_tributario === 'mei' ? 'MEI' : null;
}

/**
 * Código da licença sorteado para a UF: sigla + 4 dígitos (0000 a 9999), em minúsculas no corpo (o `CodigoTenant` do contrato
 * normaliza; a tela e o login mostram em maiúsculas). `n` fora de 0..9999 = erro de quem chama.
 */
export function codigoDaUf(uf: string, n: number): string {
  if (!ehUf(uf) || !Number.isInteger(n) || n < 0 || n > 9_999) throw new RangeError('codigoDaUf: UF ou número inválido');
  return `${uf.toLowerCase()}${String(n).padStart(4, '0')}`;
}

/** Tentativas de sorteio antes de desistir (cada uma é um `simular`). */
export const SORTEIOS_DO_CODIGO = 5;

/** O `simular` confirma que o código é novo só com `resultado: 'criado'` (outro resultado = código de uma empresa que já existe). */
export const codigoLivre = (r: Pick<CriarEmpresaComPlanoResposta, 'resultado'>): boolean => r.resultado === 'criado';

/**
 * Erros do administrador por campo (`admin.nome`, `admin.email`, `admin.senha`): vazio, formato do contrato e a RN-CORE-32 pela
 * regra do Core; a API revalida. Senha vazia: só "Informe a senha inicial." (RD-0272).
 */
export function errosDoAdmin(a: AdminDoForm): Record<string, string> {
  const e: Record<string, string> = {};
  if (!a.nome.trim()) e['admin.nome'] = TEXTOS_ADMIN.nomeVazio;
  if (!a.email.trim()) e['admin.email'] = TEXTOS_ADMIN.emailVazio;
  if (!a.senha) e['admin.senha'] = TEXTOS_ADMIN.senhaVazia;
  else {
    const m = mensagemDaSenha(faltasNaSenha(a.senha), a.senha);
    if (m) e['admin.senha'] = m;
  }
  const p = AdminInicialEmpresaSchema.safeParse({ nome: a.nome, email: a.email, senha: a.senha });
  if (!p.success) {
    for (const i of p.error.issues) {
      const campo = String(i.path[0] ?? '');
      if (campo === 'nome') e['admin.nome'] ??= TEXTOS_ADMIN.nomeCurto;
      else if (campo === 'email') e['admin.email'] ??= TEXTOS_ADMIN.emailInvalido;
    }
  }
  return e;
}

/** Corpo do `POST /v1/plataforma/empresas-com-plano` com o código sorteado; `simular` confere sem gravar. */
export function corpoDaNovaEmpresa(f: FormNovaEmpresa, codigo: string, simular: boolean): unknown {
  return {
    codigo,
    razao_social: f.razao_social.trim(),
    cnpj: f.cnpj,
    fuso: f.fuso,
    // sem `trim` na senha (RN-CORE-32); o e-mail o contrato normaliza
    admin: { nome: f.admin.nome.trim(), email: f.admin.email.trim(), senha: f.admin.senha },
    assinatura: { plano: f.escolha.plano, ciclo: f.escolha.ciclo, adicionais: adicionaisDaEscolha(f.escolha), com_teste: f.escolha.teste, pedido_id: f.pedido_id },
    simular,
  };
}

/** Mensagens em pt-BR para as falhas do Zod nos campos da empresa. */
const MENSAGEM_DO_CAMPO = Object.freeze({
  razao_social: 'Informe a razão social, de 2 a 200 caracteres.',
  cnpj: 'CNPJ inválido. Confira os 14 dígitos.',
  fuso: 'Escolha o fuso da empresa.',
});

/** Erros por campo do formulário inteiro (empresa, UF, código opcional, plano, adicionais e administrador). */
export function errosDaNovaEmpresa(f: FormNovaEmpresa): Record<string, string> {
  const e: Record<string, string> = {};
  if (!ehUf(f.uf)) e.uf = TEXTOS_NOVA_EMPRESA.escolhaUf;
  const erroCod = erroDoCodigoOpcional(f.codigo ?? '');
  if (erroCod) e.codigo = erroCod;
  // o código ainda não foi sorteado aqui: um válido só para conferir o resto do corpo
  const p = CriarEmpresaComPlanoSchema.safeParse(corpoDaNovaEmpresa(f, 'am0000', false));
  if (!p.success) {
    for (const i of p.error.issues) {
      const k = String(i.path[0] ?? '');
      if (k === 'razao_social' || k === 'cnpj' || k === 'fuso') e[k] ??= MENSAGEM_DO_CAMPO[k];
    }
  }
  return { ...e, ...errosDaEscolha(f.escolha), ...errosDoAdmin(f.admin) };
}

/** Validação pura da Etapa 1 (Empresa e CNPJ), aceitando MEI e razão social longa (> 60 caracteres, até 200). */
export function errosDaEtapa1(dados: {
  cnpj: string;
  estadoCnpj: EstadoCnpj;
  situacao: SituacaoCadastral | null;
  razao_social: string;
  uf: string;
  fuso: string;
  codigo: string;
}): Record<string, string> {
  const e: Record<string, string> = {};
  if (!cnpjLiberaCriar(dados.estadoCnpj)) {
    if (dados.estadoCnpj === 'buscando') e.cnpj = TEXTOS_ASSISTENTE_EMPRESA.cnpjBuscando;
    else e.cnpj = textoDoEstadoCnpj(dados.estadoCnpj, dados.situacao) ?? TEXTOS_ASSISTENTE_EMPRESA.cnpjObrigatorio;
  }
  const razao = dados.razao_social.trim();
  if (razao.length < 2 || razao.length > 200) e.razao_social = MENSAGEM_DO_CAMPO.razao_social;
  if (!ehUf(dados.uf)) e.uf = TEXTOS_NOVA_EMPRESA.escolhaUf;
  if (dados.fuso.trim().length < 3) e.fuso = MENSAGEM_DO_CAMPO.fuso;
  const erroCod = erroDoCodigoOpcional(dados.codigo);
  if (erroCod) e.codigo = erroCod;
  return e;
}

/** Validação pura da Etapa 2 (Plano, módulos e licenças). */
export function errosDaEtapa2(escolha: EscolhaDaTela): Record<string, string> {
  return errosDaEscolha(escolha);
}

/** Validação pura da Etapa 3 (Administrador inicial). */
export function errosDaEtapa3(admin: AdminDoForm): Record<string, string> {
  return errosDoAdmin(admin);
}

/** Estado completo do assistente em popup, preservado ao avançar e voltar entre as 4 etapas. */
export interface EstadoAssistenteNovaEmpresa {
  etapa: EtapaNovaEmpresa;
  cnpj: string;
  estadoCnpj: EstadoCnpj;
  situacao: SituacaoCadastral | null;
  campos: CamposDaReceita;
  codigo: string;
  cnae: string;
  porte: PorteEmpresa | null;
  fuso: string;
  escolha: EscolhaDaTela;
  admin: AdminDoForm;
  pedidoId: string;
  erros: Record<string, string>;
  erro: string | null;
  erroAdmin: string | null;
  problemasPlano: string[] | null;
  destacarSenha: boolean;
}

export function criarEstadoInicialAssistente(pedidoId: string, parcial: Partial<EstadoAssistenteNovaEmpresa> = {}): EstadoAssistenteNovaEmpresa {
  return {
    etapa: 1,
    cnpj: '',
    estadoCnpj: 'vazio',
    situacao: null,
    campos: { ...CAMPOS_VAZIOS },
    codigo: '',
    cnae: '',
    porte: null,
    fuso: 'America/Manaus',
    escolha: { ...ESCOLHA_VAZIA, adicionais: {} },
    admin: { nome: '', email: '', senha: '' },
    pedidoId,
    erros: {},
    erro: null,
    erroAdmin: null,
    problemasPlano: null,
    destacarSenha: false,
    ...parcial,
  };
}

/** Indica se houve qualquer dado digitado ou selecionado no assistente (alimenta a guarda "Descartar as alterações?"). */
export function assistenteAlterado(s: Pick<EstadoAssistenteNovaEmpresa, 'cnpj' | 'campos' | 'codigo' | 'fuso' | 'escolha' | 'admin'>): boolean {
  if (s.cnpj.trim() !== '') return true;
  if (s.codigo.trim() !== '') return true;
  if (s.fuso !== 'America/Manaus') return true;
  if (Object.values(s.campos).some((v) => v.trim() !== '')) return true;
  if (s.escolha.plano !== null || s.escolha.ciclo !== 'mensal' || s.escolha.teste || Object.keys(s.escolha.adicionais).length > 0) return true;
  if (s.admin.nome.trim() !== '' || s.admin.email.trim() !== '' || s.admin.senha !== '') return true;
  return false;
}

/** Avança uma etapa no assistente validando somente os campos da etapa atual e preservando 100% dos valores digitados. */
export function avancarEtapaAssistente(s: EstadoAssistenteNovaEmpresa): EstadoAssistenteNovaEmpresa {
  if (s.etapa === 1) {
    const erros = errosDaEtapa1({
      cnpj: s.cnpj,
      estadoCnpj: s.estadoCnpj,
      situacao: s.situacao,
      razao_social: s.campos.razao_social,
      uf: s.campos.uf,
      fuso: s.fuso,
      codigo: s.codigo,
    });
    if (Object.keys(erros).length > 0) return { ...s, erros, erro: TEXTOS_NOVA_EMPRESA.confira };
    return { ...s, etapa: 2, erros: {}, erro: null };
  }
  if (s.etapa === 2) {
    const erros = errosDaEtapa2(s.escolha);
    if (Object.keys(erros).length > 0) return { ...s, erros, erro: TEXTOS_NOVA_EMPRESA.confira };
    return { ...s, etapa: 3, erros: {}, erro: null, problemasPlano: null };
  }
  if (s.etapa === 3) {
    const erros = errosDaEtapa3(s.admin);
    const destacarSenha = s.admin.senha !== '' && faltasNaSenha(s.admin.senha).length > 0;
    if (Object.keys(erros).length > 0) return { ...s, erros, erro: TEXTOS_NOVA_EMPRESA.confira, destacarSenha };
    return { ...s, etapa: 4, erros: {}, erro: null, erroAdmin: null, destacarSenha: false };
  }
  return s;
}

/** Volta uma etapa (ou vai para etapa anterior) preservando 100% dos valores digitados. */
export function voltarEtapaAssistente(s: EstadoAssistenteNovaEmpresa, destino?: EtapaNovaEmpresa): EstadoAssistenteNovaEmpresa {
  const proxima = destino && destino < s.etapa ? destino : ((Math.max(1, s.etapa - 1) as EtapaNovaEmpresa));
  return { ...s, etapa: proxima, erro: null };
}

/** Trava síncrona reentrante contra duplo clique no envio (bloqueia chamadas concorrentes antes do re-render). */
export function criarTravaDeEnvio() {
  let ocupada = false;
  return async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (ocupada) return undefined;
    ocupada = true;
    try {
      return await fn();
    } finally {
      ocupada = false;
    }
  };
}

/** Tipo injetável da chamada ao portal (permite testar criação, sorteio de código e trava de duplo clique sem rede). */
export type ChamarPortalFn = <T = unknown>(caminho: string, opcoes?: OpcoesChamada<T>) => Promise<T>;

/** Executa a conferência de código livre (`simular: true`) e a criação (`simular: false`) em `POST /v1/plataforma/empresas-com-plano`. */
export async function executarCriacaoEmpresaComPlano(
  form: FormNovaEmpresa,
  deps: { chamar: ChamarPortalFn; sortearNumero: () => number },
): Promise<EmpresaCriadaNoPortal> {
  const codigoManual = form.codigo?.trim().toLowerCase() ?? '';
  let codigoEscolhido: string | null = null;

  if (codigoManual) {
    const previa = await deps.chamar(ROTAS_PORTAL.empresaComPlano, {
      metodo: 'POST',
      corpo: corpoDaNovaEmpresa(form, codigoManual, true),
      schema: CriarEmpresaComPlanoRespostaSchema,
    });
    if (!codigoLivre(previa)) throw new ErroPortal(409, 'CODIGO_EM_USO', TEXTOS_ASSISTENTE_EMPRESA.codigoEmUso);
    codigoEscolhido = codigoManual;
  } else {
    for (let i = 0; i < SORTEIOS_DO_CODIGO; i++) {
      const candidato = codigoDaUf(form.uf, deps.sortearNumero());
      const previa = await deps.chamar(ROTAS_PORTAL.empresaComPlano, {
        metodo: 'POST',
        corpo: corpoDaNovaEmpresa(form, candidato, true),
        schema: CriarEmpresaComPlanoRespostaSchema,
      });
      if (codigoLivre(previa)) {
        codigoEscolhido = candidato;
        break;
      }
    }
  }

  if (!codigoEscolhido) throw new Error('Não foi possível reservar um código livre. Tente de novo.');

  const resposta = await deps.chamar(ROTAS_PORTAL.empresaComPlano, {
    metodo: 'POST',
    corpo: corpoDaNovaEmpresa(form, codigoEscolhido, false),
    schema: CriarEmpresaComPlanoRespostaSchema,
  });

  if (!resposta.tenant_id) throw new Error('A API não devolveu o identificador da empresa criada.');

  return {
    tenant_id: resposta.tenant_id,
    codigo: resposta.codigo,
    razao_social: form.razao_social.trim(),
  };
}

/**
 * Erro 422 da API no administrador: `RN-CORE-34` = falta o administrador (aviso no topo do bloco); `RN-CORE-32` = a senha não
 * serve (texto da fonte única do Core, embaixo do campo). Outro erro: `null`.
 */
export function erroDoAdminNaApi(x: unknown, senha: string): { bloco: string } | { senha: string } | null {
  if (!(x instanceof ErroPortal) || x.status !== 422) return null;
  if (x.codigo === 'RN-CORE-34') return { bloco: TEXTOS_ADMIN.faltaAdmin };
  if (x.codigo === 'RN-CORE-32') return { senha: textoDoErroDaSenha(x, senha) };
  return null;
}

/** Problemas do plano no 422 (`PLANO_*`, `ADICIONAL_*`; `detalhes.problemas[].mensagem`): uma linha por item, no cartão do plano. */
export function problemasDoPlano(x: unknown): string[] | null {
  if (!(x instanceof ErroPortal) || x.status !== 422 || !/^(PLANO_|ADICIONAL_)/.test(x.codigo)) return null;
  return mensagensDosProblemas(x.detalhes, x.message);
}

// ---------------------------------------------------------------------------------------------------------------- aviso, uma vez

/** Empresa recém-criada → código, só na memória da aba: a página da empresa mostra o aviso uma vez e o retira. */
const criadas = new Map<string, string>();
export function guardarEmpresaCriada(tenantId: string, codigo: string): void {
  criadas.set(tenantId, codigo);
}
export function retirarEmpresaCriada(tenantId: string): string | null {
  const c = criadas.get(tenantId) ?? null;
  criadas.delete(tenantId);
  return c;
}
