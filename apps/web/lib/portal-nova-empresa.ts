/**
 * "Nova empresa" do portal `config.` (T-0252, Paridade 1:1 com Macuxi ERP T-0240; ADR 0047 e ADR 0048):
 * - 3 etapas (Dados e Endereço · Plano e Licenças · Administrador), sem campo manual de código da empresa.
 * - O código interno legado é gerado automaticamente pela UF e CNPJ no backend/contrato (`gerarCodigoEmpresaAutomatico`),
 *   enquanto a empresa é identificada pelo CNPJ e pelo Subdomínio (`<slug>.macuxifdv.com.br`).
 * - Administrador inicial (RN-CORE-34) com login `<usuario>@<subdominio>.macuxifdv.com.br` e senha na regra global (8+ chars,
 *   letra e caractere especial, RN-CORE-32). A senha só vive no estado da tela (nunca em storage, URL ou log).
 */
import { ehUf } from '@macuxi/comum/endereco';
import { faltasNaSenha, mensagemDaSenha, textoDoErroDaSenha } from '@macuxi/core/contracts';
import {
  AdminInicialEmpresaSchema,
  CriarEmpresaComPlanoRespostaSchema,
  CriarEmpresaComPlanoSchema,
  DOMINIO_BASE_MACUXI,
  fusoSugeridoPorUf,
  gerarCodigoEmpresaAutomatico,
  normalizarSlugSubdominio,
  PADRAO_IDENTIFICADOR_USUARIO,
  PADRAO_SLUG_SUBDOMINIO,
  subdominioReservado,
  type ConsultaCnpjResposta,
  type CriarEmpresaComPlanoResposta,
  type FichaInicialNovaEmpresa,
  type PorteEmpresa,
  type RegimeTributario,
  type SituacaoCadastral,
} from '@macuxi/platform-sdk';

import { ErroPortal, type OpcoesChamada } from './portal-api';
import { CAMPOS_VAZIOS, cnpjLiberaCriar, textoDoEstadoCnpj, type CamposDaReceita, type EstadoCnpj } from './portal-cnpj';
import { codigoDaLicenca } from './portal-formato';
import {
  adicionaisDaEscolha,
  ESCOLHA_VAZIA,
  errosDaEscolha,
  mensagensDosProblemas,
  modoInicioDaEscolha,
  type EscolhaDaTela,
} from './portal-planos';
import { ROTAS_PORTAL } from './portal-rotas';

export const TEXTOS_NOVA_EMPRESA = Object.freeze({
  titulo: 'Nova empresa',
  empresa: 'Empresa',
  criar: 'Criar empresa',
  criando: 'Criando…',
  confira: 'Confira os campos marcados.',
  escolhaUf: 'Escolha a UF.',
  criada: 'Empresa criada.',
});

/** Etapas oficiais do assistente "Nova empresa" em popup amplo (T-0252, Paridade 1:1 com ERP T-0240). */
export const ETAPAS_NOVA_EMPRESA = Object.freeze([
  { numero: 1, titulo: 'Dados e Endereço' },
  { numero: 2, titulo: 'Plano e Licenças' },
  { numero: 3, titulo: 'Administrador' },
] as const);

export type EtapaNovaEmpresa = (typeof ETAPAS_NOVA_EMPRESA)[number]['numero'];

export const TEXTOS_ASSISTENTE_EMPRESA = Object.freeze({
  continuar: 'Continuar',
  voltarEtapa: 'Etapa anterior',
  cancelar: 'Cancelar',
  subtituloEtapa: (etapa: EtapaNovaEmpresa) => {
    const item = ETAPAS_NOVA_EMPRESA[etapa - 1] ?? ETAPAS_NOVA_EMPRESA[0];
    return `Etapa ${etapa} de ${ETAPAS_NOVA_EMPRESA.length} · ${item.titulo}`;
  },
  subdominioInvalido: 'Use de 2 a 32 letras minúsculas, dígitos ou hífen (sem hífen nas pontas).',
  subdominioReservado: 'Este subdomínio é reservado pela plataforma. Escolha outro.',
  subdominioEmUso: 'Este subdomínio já está em uso por outra empresa.',
  codigoInvalido: 'Use de 2 a 40 letras minúsculas, dígitos ou hífen.',
  codigoEmUso: 'Este código já está em uso. Tente novamente.',
  cnpjObrigatorio: 'Consulte um CNPJ ativo na Receita para continuar.',
  cnpjBuscando: 'Aguarde a consulta na Receita.',
  criadaNaLista: (razaoSocial: string, codigo: string) => `Empresa ${razaoSocial} (${codigoDaLicenca(codigo)}) criada.`,
  seloNova: 'Nova',
});

export const TEXTOS_ADMIN = Object.freeze({
  titulo: 'Administrador da empresa',
  passeASenha: 'Passe esta senha ao administrador.',
  faltaAdmin: 'Informe o administrador da empresa.',
  nomeVazio: 'Informe o nome completo.',
  emailVazio: 'Informe o usuário ou e-mail.',
  senhaVazia: 'Informe a senha inicial.',
  nomeCurto: 'Informe o nome, de 2 a 120 caracteres.',
  emailInvalido: 'Informe um usuário/e-mail válido.',
  emailEmOutraEmpresa: 'Este e-mail já está em uso por outra empresa.',
});

export const OPCOES_REGIME_TRIBUTARIO_PORTAL: readonly { valor: RegimeTributario; rotulo: string }[] = Object.freeze([
  { valor: 'simples', rotulo: 'Simples Nacional' },
  { valor: 'mei', rotulo: 'MEI' },
  { valor: 'normal', rotulo: 'Regime normal (Lucro Presumido / Real)' },
]);

const CODIGO_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const EMAIL_BASICO_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Normaliza a entrada do subdomínio da empresa (`^[a-z0-9-]{0,32}$`). */
export function normalizarSubdominio(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 32);
}

/** Sugere subdomínio limpo a partir do nome fantasia ou razão social, usando a regra oficial do SDK. */
export function sugerirSubdominio(texto: string): string {
  const limpo = normalizarSlugSubdominio(texto);
  if (!limpo || subdominioReservado(limpo)) return '';
  return limpo;
}

/** Valida subdomínio corporativo opcional (se preenchido, precisa ser válido e não reservado no SDK). */
export function erroDoSubdominio(valor: string): string | null {
  const limpo = valor.trim().toLowerCase();
  if (!limpo) return null;
  if (limpo.length < 2 || !PADRAO_SLUG_SUBDOMINIO.test(limpo)) return TEXTOS_ASSISTENTE_EMPRESA.subdominioInvalido;
  if (subdominioReservado(limpo)) return TEXTOS_ASSISTENTE_EMPRESA.subdominioReservado;
  return null;
}

/** Normaliza identificador local do usuário (antes do `@`; descarta domínio colado após `@`). */
export function normalizarUsuarioCorporativo(valor: string): string {
  const local = valor.split('@')[0] ?? '';
  return local
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 64);
}

/** Monta e-mail corporativo completo a partir do identificador e subdomínio da empresa. */
export function montarEmailCorporativoFdv(usuarioOuEmail: string, subdominio: string): string {
  const limpo = usuarioOuEmail.trim().toLowerCase();
  if (!limpo) return '';
  if (limpo.includes('@')) return limpo;
  const slug = subdominio.trim().toLowerCase();
  return slug ? `${limpo}@${slug}.${DOMINIO_BASE_MACUXI}` : `${limpo}@${DOMINIO_BASE_MACUXI}`;
}

/** Cópia de `e` sem as chaves dadas (o erro antigo do campo some ao digitar). */
export function semChaves(e: Record<string, string>, ...ks: string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(e).filter(([c]) => !ks.includes(c)));
}

export interface AdminDoForm {
  nome: string;
  /** Pode ser identificador (`nome.sobrenome`) combinado ao `@subdominio.macuxifdv.com.br` ou e-mail completo. */
  email: string;
  senha: string;
  deve_trocar_senha?: boolean;
  ativar_email_corporativo?: boolean;
}

export interface FormNovaEmpresa {
  cnpj: string;
  razao_social: string;
  uf: string;
  fuso: string;
  escolha: EscolhaDaTela;
  admin: AdminDoForm;
  pedido_id: string;
  slug_subdominio?: string;
  ficha?: FichaInicialNovaEmpresa;
  /** Código interno opcional (mantido apenas para retrocompatibilidade de testes; não é digitado na UI). */
  codigo?: string;
}

export interface EmpresaCriadaNoPortal {
  tenant_id: string;
  codigo: string;
  slug_subdominio?: string | null;
  razao_social: string;
}

/** Mantido para compatibilidade com testes existentes. */
export function normalizarCodigoSlug(valor: string): string {
  return normalizarSubdominio(valor);
}

export function erroDoCodigoOpcional(valor: string): string | null {
  const limpo = valor.trim().toLowerCase();
  if (!limpo) return null;
  return CODIGO_SLUG_RE.test(limpo) ? null : TEXTOS_ASSISTENTE_EMPRESA.codigoInvalido;
}

export function porteDaConsulta(r: Pick<ConsultaCnpjResposta, 'porte' | 'regime_tributario'>): PorteEmpresa | null {
  if (r.porte) return r.porte;
  return r.regime_tributario === 'mei' ? 'MEI' : null;
}

export function codigoDaUf(uf: string, n: number): string {
  if (!ehUf(uf) || !Number.isInteger(n) || n < 0 || n > 9_999) throw new RangeError('codigoDaUf: UF ou número inválido');
  return `${uf.toLowerCase()}${String(n).padStart(4, '0')}`;
}

export const SORTEIOS_DO_CODIGO = 5;

export const codigoLivre = (r: Pick<CriarEmpresaComPlanoResposta, 'resultado'>): boolean => r.resultado === 'criado';

export function errosDoAdmin(a: AdminDoForm, slugSubdominio = ''): Record<string, string> {
  const e: Record<string, string> = {};
  if (!a.nome.trim()) e['admin.nome'] = TEXTOS_ADMIN.nomeVazio;
  const emailBruto = a.email.trim().toLowerCase();
  const emailResolvido = montarEmailCorporativoFdv(a.email, slugSubdominio);
  if (!emailBruto) e['admin.email'] = TEXTOS_ADMIN.emailVazio;
  else if (slugSubdominio.trim() && !emailBruto.includes('@') && !PADRAO_IDENTIFICADOR_USUARIO.test(emailBruto)) {
    e['admin.email'] = TEXTOS_ADMIN.emailInvalido;
  }
  if (!a.senha) e['admin.senha'] = TEXTOS_ADMIN.senhaVazia;
  else {
    const m = mensagemDaSenha(faltasNaSenha(a.senha), a.senha);
    if (m) e['admin.senha'] = m;
  }
  const p = AdminInicialEmpresaSchema.safeParse({
    nome: a.nome,
    email: emailResolvido,
    senha: a.senha,
    deve_trocar_senha: a.deve_trocar_senha,
    ativar_email_corporativo: a.ativar_email_corporativo,
  });
  if (!p.success) {
    for (const i of p.error.issues) {
      const campo = String(i.path[0] ?? '');
      if (campo === 'nome') e['admin.nome'] ??= TEXTOS_ADMIN.nomeCurto;
      else if (campo === 'email') e['admin.email'] ??= TEXTOS_ADMIN.emailInvalido;
    }
  }
  return e;
}

/** Corpo do `POST /v1/plataforma/empresas-com-plano` com ficha cadastral completa e subdomínio (T-0252). */
export function corpoDaNovaEmpresa(
  f: FormNovaEmpresa,
  codigo: string,
  simular: boolean,
  opcoes?: { podeUsarPiloto?: boolean },
): unknown {
  const slug = f.slug_subdominio?.trim().toLowerCase() || undefined;
  let modo = modoInicioDaEscolha(f.escolha);
  if (modo === 'piloto' && opcoes?.podeUsarPiloto === false) modo = 'ativa';
  const emailAdmin = montarEmailCorporativoFdv(f.admin.email, slug ?? '');
  return {
    codigo: codigo || gerarCodigoEmpresaAutomatico(f.uf, f.cnpj),
    ...(slug ? { slug_subdominio: slug } : {}),
    razao_social: f.razao_social.trim(),
    cnpj: f.cnpj,
    fuso: f.fuso,
    ...(f.ficha ? { ficha: f.ficha } : {}),
    admin: {
      nome: f.admin.nome.trim(),
      email: emailAdmin,
      senha: f.admin.senha,
      ...(f.admin.deve_trocar_senha !== undefined ? { deve_trocar_senha: f.admin.deve_trocar_senha } : {}),
      ...(f.admin.ativar_email_corporativo !== undefined ? { ativar_email_corporativo: f.admin.ativar_email_corporativo } : {}),
    },
    assinatura: {
      plano: f.escolha.plano,
      ciclo: f.escolha.ciclo,
      adicionais: adicionaisDaEscolha(f.escolha),
      com_teste: modo === 'teste_14_dias',
      modo_inicio: modo,
      pedido_id: f.pedido_id,
    },
    simular,
  };
}

const MENSAGEM_DO_CAMPO = Object.freeze({
  razao_social: 'Informe a razão social, de 2 a 200 caracteres.',
  cnpj: 'CNPJ inválido. Confira os 14 dígitos.',
  fuso: 'Escolha o fuso da empresa.',
  numero: 'Informe o número do endereço (ou S/N).',
  cep: 'CEP deve ter 8 dígitos.',
  municipio_ibge: 'Código IBGE deve ter 7 dígitos.',
  inscricao_estadual: 'Inscrição estadual inválida (use de 2 a 14 dígitos ou marque Isento).',
  email: 'Informe um e-mail fiscal válido.',
  telefone: 'Informe um telefone válido com DDD (10 ou 11 dígitos).',
});

export function errosDaNovaEmpresa(f: FormNovaEmpresa, opcoes?: { podeUsarPiloto?: boolean }): Record<string, string> {
  const e: Record<string, string> = {};
  if (!ehUf(f.uf)) e.uf = TEXTOS_NOVA_EMPRESA.escolhaUf;
  const erroSub = erroDoSubdominio(f.slug_subdominio ?? '');
  if (erroSub) e.slug_subdominio = erroSub;
  const erroCod = erroDoCodigoOpcional(f.codigo ?? '');
  if (erroCod) e.codigo = erroCod;
  const p = CriarEmpresaComPlanoSchema.safeParse(corpoDaNovaEmpresa(f, 'am0000', false, opcoes));
  if (!p.success) {
    for (const i of p.error.issues) {
      const k = String(i.path[0] ?? '');
      if (k === 'razao_social' || k === 'cnpj' || k === 'fuso') e[k] ??= MENSAGEM_DO_CAMPO[k];
      else if (k === 'slug_subdominio') e.slug_subdominio ??= TEXTOS_ASSISTENTE_EMPRESA.subdominioInvalido;
      else if (k === 'ficha') {
        const sub = String(i.path[1] ?? '');
        if (sub === 'cep' || sub === 'municipio_ibge' || sub === 'inscricao_estadual' || sub === 'email' || sub === 'telefone') {
          e[sub] ??= MENSAGEM_DO_CAMPO[sub];
        } else if (sub) {
          e[sub] ??= i.message;
        }
      }
    }
  }
  return { ...e, ...errosDaEscolha(f.escolha), ...errosDoAdmin(f.admin, f.slug_subdominio ?? '') };
}

export function errosDaEtapa1(dados: {
  cnpj: string;
  estadoCnpj: EstadoCnpj;
  situacao: SituacaoCadastral | null;
  razao_social: string;
  uf: string;
  fuso: string;
  numero?: string;
  slug_subdominio?: string;
  cep?: string;
  municipio_ibge?: string;
  inscricao_estadual?: string;
  ie_isento?: boolean;
  email?: string;
  telefone?: string;
  codigo?: string;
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
  const num = (dados.numero ?? '').trim();
  if (!num) e.numero = MENSAGEM_DO_CAMPO.numero;
  else if (num.length > 20) e.numero = 'Número deve ter até 20 caracteres.';
  const erroSub = erroDoSubdominio(dados.slug_subdominio ?? '');
  if (erroSub) e.slug_subdominio = erroSub;
  if (!dados.ie_isento) {
    const ieBruta = (dados.inscricao_estadual ?? '').trim();
    if (ieBruta) {
      const ieDig = ieBruta.replace(/\D/g, '');
      if (ieDig.length < 2 || ieDig.length > 14) e.inscricao_estadual = MENSAGEM_DO_CAMPO.inscricao_estadual;
    }
  }
  const emailFiscal = (dados.email ?? '').trim();
  if (emailFiscal && !EMAIL_BASICO_RE.test(emailFiscal)) e.email = MENSAGEM_DO_CAMPO.email;
  const telDig = (dados.telefone ?? '').replace(/\D/g, '');
  if (telDig && (telDig.length < 10 || telDig.length > 11)) e.telefone = MENSAGEM_DO_CAMPO.telefone;
  const cepDig = (dados.cep ?? '').replace(/\D/g, '');
  if (cepDig && cepDig.length !== 8) e.cep = MENSAGEM_DO_CAMPO.cep;
  const ibgeDig = (dados.municipio_ibge ?? '').replace(/\D/g, '');
  if (ibgeDig && ibgeDig.length !== 7) e.municipio_ibge = MENSAGEM_DO_CAMPO.municipio_ibge;
  const erroCod = erroDoCodigoOpcional(dados.codigo ?? '');
  if (erroCod) e.codigo = erroCod;
  return e;
}

export function errosDaEtapa2(escolha: EscolhaDaTela): Record<string, string> {
  return errosDaEscolha(escolha);
}

export function errosDaEtapa3(admin: AdminDoForm, slugSubdominio = ''): Record<string, string> {
  return errosDoAdmin(admin, slugSubdominio);
}

export interface EstadoAssistenteNovaEmpresa {
  etapa: EtapaNovaEmpresa;
  cnpj: string;
  estadoCnpj: EstadoCnpj;
  situacao: SituacaoCadastral | null;
  campos: CamposDaReceita;
  slug_subdominio: string;
  subdominioEditado: boolean;
  /** Mantido apenas para compatibilidade interna de testes antigos; não é exibido na UI. */
  codigo: string;
  cnae: string;
  cnaeCodigo: string;
  cnaeDescricao: string;
  porte: PorteEmpresa | null;
  regime_tributario: RegimeTributario | '';
  inscricao_estadual: string;
  ie_isento: boolean;
  inscricao_municipal: string;
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  municipio_ibge: string;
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
    slug_subdominio: '',
    subdominioEditado: false,
    codigo: '',
    cnae: '',
    cnaeCodigo: '',
    cnaeDescricao: '',
    porte: null,
    regime_tributario: '',
    inscricao_estadual: '',
    ie_isento: false,
    inscricao_municipal: '',
    cep: '',
    logradouro: '',
    numero: '',
    complemento: '',
    bairro: '',
    municipio_ibge: '',
    fuso: 'America/Manaus',
    escolha: { ...ESCOLHA_VAZIA, adicionais: {} },
    admin: { nome: '', email: '', senha: '', deve_trocar_senha: true, ativar_email_corporativo: false },
    pedidoId,
    erros: {},
    erro: null,
    erroAdmin: null,
    problemasPlano: null,
    destacarSenha: false,
    ...parcial,
  };
}

/** Constrói a ficha estruturada enviada no payload de `POST /v1/plataforma/empresas-com-plano`. */
export function montarFichaDoAssistente(s: EstadoAssistenteNovaEmpresa): FichaInicialNovaEmpresa {
  const ie = s.ie_isento ? 'ISENTO' : s.inscricao_estadual.trim() || null;
  const cepDig = s.cep.replace(/\D/g, '');
  const ibgeDig = s.municipio_ibge.replace(/\D/g, '');
  return {
    nome_fantasia: s.campos.nome_fantasia.trim() || null,
    logradouro: s.logradouro.trim() || s.campos.endereco.trim() || null,
    numero: s.numero.trim() || null,
    complemento: s.complemento.trim() || null,
    bairro: s.bairro.trim() || null,
    municipio: s.campos.municipio.trim() || null,
    municipio_ibge: ibgeDig.length === 7 ? ibgeDig : null,
    uf: s.campos.uf.trim().toUpperCase() || null,
    cep: cepDig.length === 8 ? cepDig : null,
    telefone: s.campos.telefone.trim() || null,
    email: s.campos.email.trim() || null,
    inscricao_estadual: ie,
    inscricao_municipal: s.inscricao_municipal.trim() || null,
    porte: s.porte ?? null,
    regime_tributario: s.regime_tributario || null,
    cnae_principal: s.cnaeCodigo.trim() || null,
    cnae_principal_descricao: s.cnaeDescricao.trim() || null,
    situacao_cadastral: s.situacao ?? null,
  };
}

export function assistenteAlterado(
  s: Pick<EstadoAssistenteNovaEmpresa, 'cnpj' | 'campos' | 'slug_subdominio' | 'codigo' | 'fuso' | 'escolha' | 'admin' | 'cep' | 'logradouro' | 'numero'>,
): boolean {
  if (s.cnpj.trim() !== '') return true;
  if (s.slug_subdominio.trim() !== '') return true;
  if (s.codigo.trim() !== '') return true;
  if (s.cep.trim() !== '' || s.logradouro.trim() !== '' || s.numero.trim() !== '') return true;
  if (s.fuso !== 'America/Manaus') return true;
  if (Object.values(s.campos).some((v) => v.trim() !== '')) return true;
  if (
    s.escolha.plano !== null ||
    s.escolha.ciclo !== 'mensal' ||
    s.escolha.teste ||
    (s.escolha.modo_inicio && s.escolha.modo_inicio !== 'ativa') ||
    Object.keys(s.escolha.adicionais).length > 0
  )
    return true;
  if (s.admin.nome.trim() !== '' || s.admin.email.trim() !== '' || s.admin.senha !== '') return true;
  return false;
}

export function avancarEtapaAssistente(s: EstadoAssistenteNovaEmpresa): EstadoAssistenteNovaEmpresa {
  if (s.etapa === 1) {
    const erros = errosDaEtapa1({
      cnpj: s.cnpj,
      estadoCnpj: s.estadoCnpj,
      situacao: s.situacao,
      razao_social: s.campos.razao_social,
      uf: s.campos.uf,
      fuso: s.fuso,
      numero: s.numero,
      slug_subdominio: s.slug_subdominio,
      cep: s.cep,
      municipio_ibge: s.municipio_ibge,
      inscricao_estadual: s.inscricao_estadual,
      ie_isento: s.ie_isento,
      email: s.campos.email,
      telefone: s.campos.telefone,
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
  return s;
}

export function voltarEtapaAssistente(s: EstadoAssistenteNovaEmpresa, destino?: EtapaNovaEmpresa): EstadoAssistenteNovaEmpresa {
  const proxima = destino && destino < s.etapa ? destino : (Math.max(1, s.etapa - 1) as EtapaNovaEmpresa);
  return { ...s, etapa: proxima, erro: null };
}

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

export type ChamarPortalFn = <T = unknown>(caminho: string, opcoes?: OpcoesChamada<T>) => Promise<T>;

/** Executa a criação atômica em `POST /v1/plataforma/empresas-com-plano` gerando o código interno pela UF automaticamente. */
export async function executarCriacaoEmpresaComPlano(
  form: FormNovaEmpresa,
  deps: { chamar: ChamarPortalFn; sortearNumero: () => number; podeUsarPiloto?: boolean },
): Promise<EmpresaCriadaNoPortal> {
  const codigoManual = form.codigo?.trim().toLowerCase() ?? '';
  let codigoEscolhido: string | null = null;
  const opcoes = deps.podeUsarPiloto !== undefined ? { podeUsarPiloto: deps.podeUsarPiloto } : undefined;

  if (codigoManual) {
    const previa = await deps.chamar(ROTAS_PORTAL.empresaComPlano, {
      metodo: 'POST',
      corpo: corpoDaNovaEmpresa(form, codigoManual, true, opcoes),
      schema: CriarEmpresaComPlanoRespostaSchema,
    });
    if (!codigoLivre(previa)) throw new ErroPortal(409, 'CODIGO_EM_USO', TEXTOS_ASSISTENTE_EMPRESA.codigoEmUso);
    codigoEscolhido = codigoManual;
  } else {
    for (let i = 0; i < SORTEIOS_DO_CODIGO; i++) {
      const candidato = codigoDaUf(form.uf, deps.sortearNumero());
      const previa = await deps.chamar(ROTAS_PORTAL.empresaComPlano, {
        metodo: 'POST',
        corpo: corpoDaNovaEmpresa(form, candidato, true, opcoes),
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
    corpo: corpoDaNovaEmpresa(form, codigoEscolhido, false, opcoes),
    schema: CriarEmpresaComPlanoRespostaSchema,
  });

  if (!resposta.tenant_id) throw new Error('A API não devolveu o identificador da empresa criada.');

  return {
    tenant_id: resposta.tenant_id,
    codigo: resposta.codigo,
    slug_subdominio: resposta.slug_subdominio ?? form.slug_subdominio ?? null,
    razao_social: form.razao_social.trim(),
  };
}

export function erroDoAdminNaApi(x: unknown, senha: string): { bloco: string } | { senha: string } | null {
  if (!(x instanceof ErroPortal) || x.status !== 422) return null;
  if (x.codigo === 'RN-CORE-34') return { bloco: TEXTOS_ADMIN.faltaAdmin };
  if (x.codigo === 'RN-CORE-32') return { senha: textoDoErroDaSenha(x, senha) };
  return null;
}

export function problemasDoPlano(x: unknown): string[] | null {
  if (!(x instanceof ErroPortal) || x.status !== 422 || !/^(PLANO_|ADICIONAL_)/.test(x.codigo)) return null;
  return mensagensDosProblemas(x.detalhes, x.message);
}

const criadas = new Map<string, string>();
export function guardarEmpresaCriada(tenantId: string, codigo: string): void {
  criadas.set(tenantId, codigo);
}
export function retirarEmpresaCriada(tenantId: string): string | null {
  const c = criadas.get(tenantId) ?? null;
  criadas.delete(tenantId);
  return c;
}

export { fusoSugeridoPorUf };
