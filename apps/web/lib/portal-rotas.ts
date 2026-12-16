/**
 * Caminhos que o portal `config.` chama (T-0087; desenho §4 e §5; confirmados pelo modulo-integracao em R-20261106-011153).
 * Todos relativos ao `/v1` da API (o navegador chama `/api-proxy<caminho>`, o proxy same-origin do Next). Um lugar só: se um
 * caminho mudar, muda aqui.
 */
import {
  rotaCadastroEmpresa,
  rotaLogoEmpresa,
  rotaMarcaEmpresa,
  rotaOcultarMarcaMacuxi,
  rotaPortalAssinatura,
  ROTA_PORTAL_CNPJ,
  ROTA_PORTAL_COMUNICADOS,
  ROTA_PORTAL_EMPRESA_ATUAL,
  ROTA_PORTAL_EMPRESA_COM_PLANO,
  ROTA_PORTAL_FRASES_CARGA,
  ROTA_PORTAL_IA,
  ROTA_PORTAL_PERFIS,
  ROTA_PORTAL_PLANOS,
  ROTA_PORTAL_SESSAO,
  ROTA_PORTAL_TROCAR_SENHA,
  ROTA_PORTAL_USUARIOS,
  ROTAS_BANCO_DADOS,
  ROTAS_SETUP,
  ROTAS_SMTP_PLATAFORMA,
  type PerfilPlataformaEditavel,
} from '@macuxi/platform-sdk';

import { CAMINHO_ESQUECI_SENHA, CAMINHO_ESQUECI_SENHA_CONSULTAR, CAMINHO_TROCAR_SENHA } from './ciclo-senha';

/** Caminho do SDK (`/v1/...`) relativo ao `/v1`, como o portal e o `api()` do BKO chamam. */
export const semV1 = (caminho: string) => caminho.replace(/^\/v1(?=\/)/, '');

/** T-0181: a rota das frases vem do SDK (com o `/v1`). */
const FRASES_CARGA = semV1(ROTA_PORTAL_FRASES_CARGA);
/** T-0217: comunicados do sino do BKO (rota do SDK, com o `/v1`). */
const COMUNICADOS = semV1(ROTA_PORTAL_COMUNICADOS);
/** P1: perfis da plataforma (rota do SDK, com o `/v1`). */
const PERFIS_PLATAFORMA_ROTA = semV1(ROTA_PORTAL_PERFIS);
/** T-0161: operadores da plataforma (rota do SDK, com o `/v1`). */
const USUARIOS_PLATAFORMA_ROTA = semV1(ROTA_PORTAL_USUARIOS);
/** ADR 0090: Assistente IA no portal Plataforma (rota do SDK, com o `/v1`). */
const IA_PORTAL = semV1(ROTA_PORTAL_IA);

export const ROTAS_PORTAL = {
  // Core: acesso ao portal só com e-mail e senha (T-0093; ADR 0031). `login` é pública; `empresa`, `renovar` e `sair` levam o token.
  login: '/plataforma/auth/login',
  /** Admin do cliente: escolhe ou troca de empresa (`EscolherEmpresaPortalSchema`); devolve uma sessão nova (token novo). */
  escolherEmpresa: '/plataforma/auth/empresa',
  renovar: '/plataforma/auth/renovar',
  /** T-0211 (ADR 0079 D5): o "Continuar" do aviso "Sua sessão vai expirar"; conta como uso e devolve a sessão com o token novo. */
  continuar: '/plataforma/auth/continuar',
  sair: '/plataforma/auth/sair',
  /** v1.0.49 (PR2 #1026): leitura da sessão ativa (resolve `ultima_empresa_id` + fallback pt-BR para super-admin). */
  sessao: semV1(ROTA_PORTAL_SESSAO),
  /** v1.0.49 (PR2 #1026): persiste `ultima_empresa_id` ao trocar a empresa ativa no seletor do super-admin. */
  empresaAtual: semV1(ROTA_PORTAL_EMPRESA_ATUAL),
  /** v1.0.49 (P1): perfis da plataforma (GET lista contagens + matrizes; PUT /:perfil edita; só Master). */
  perfis: PERFIS_PLATAFORMA_ROTA,
  perfil: (perfil: PerfilPlataformaEditavel) => `${PERFIS_PLATAFORMA_ROTA}/${encodeURIComponent(perfil)}`,
  /** T-0161: gestão dos operadores da plataforma (/config/usuarios). */
  usuariosPlataforma: USUARIOS_PLATAFORMA_ROTA,
  usuarioPlataforma: (id: string) => `${USUARIOS_PLATAFORMA_ROTA}/${encodeURIComponent(id)}`,
  usuarioPlataformaSituacao: (id: string) => `${USUARIOS_PLATAFORMA_ROTA}/${encodeURIComponent(id)}/situacao`,
  usuarioPlataformaRedefinirSenha: (id: string) => `${USUARIOS_PLATAFORMA_ROTA}/${encodeURIComponent(id)}/redefinir-senha`,
  /** ADR 0090 (Frente C): Assistente IA multi-provedor, travas financeiras, cotas e monitoramento LGPD. */
  iaConfig: `${IA_PORTAL}/config`,
  iaProvedores: `${IA_PORTAL}/provedores`,
  iaProvedorTestar: `${IA_PORTAL}/provedores/testar`,
  iaProvedorRevogar: `${IA_PORTAL}/provedores/revogar`,
  iaTravas: `${IA_PORTAL}/travas`,
  iaEmpresa: (tenantId: string) => `${IA_PORTAL}/empresas/${encodeURIComponent(tenantId)}`,
  iaUsuarioCota: (tenantId: string, usuarioId: string) =>
    `${IA_PORTAL}/empresas/${encodeURIComponent(tenantId)}/usuarios/${encodeURIComponent(usuarioId)}`,
  iaMonitoramento: `${IA_PORTAL}/monitoramento`,
  iaResumoExecutivo: `${IA_PORTAL}/resumo-executivo`,
  /** ADR 0091 (Frente D): Banco de Dados no Superadmin (exclusivo Master). */
  bancoStatus: semV1(ROTAS_BANCO_DADOS.status),
  bancoTestar: semV1(ROTAS_BANCO_DADOS.testar),
  bancoInspecionar: semV1(ROTAS_BANCO_DADOS.inspecionar),
  bancoPreparar: semV1(ROTAS_BANCO_DADOS.preparar),
  bancoCopiar: semV1(ROTAS_BANCO_DADOS.copiar),
  bancoOperacao: (id: string) => `${semV1(ROTAS_BANCO_DADOS.operacao).replace('/:id', '')}/${encodeURIComponent(id)}`,
  bancoAtivar: semV1(ROTAS_BANCO_DADOS.ativar),
  bancoReverter: semV1(ROTAS_BANCO_DADOS.reverter),
  /** Painel E-mail transacional (SMTP) no Superadmin (exclusivo Master). */
  smtpStatus: semV1(ROTAS_SMTP_PLATAFORMA.status),
  smtpTestarConexao: semV1(ROTAS_SMTP_PLATAFORMA.testarConexao),
  smtpEnviarTeste: semV1(ROTAS_SMTP_PLATAFORMA.enviarTeste),
  smtpSalvar: semV1(ROTAS_SMTP_PLATAFORMA.salvar),
  smtpPendente: semV1(ROTAS_SMTP_PLATAFORMA.pendente),
  /** T-0209 + 0149: "Esqueci a senha" unificado (consultar + pedir) e troca obrigatória de senha temporária. */
  esqueciSenhaConsultar: CAMINHO_ESQUECI_SENHA_CONSULTAR,
  esqueciSenha: CAMINHO_ESQUECI_SENHA,
  trocarSenhaTemporaria: CAMINHO_TROCAR_SENHA,
  /**
   * ADR 0075 (v1.0.35): "Trocar a senha" do time Macuxi e do admin do cliente com a empresa escolhida, com o token do portal
   * (`TrocarSenhaPortalSchema`); 204 derruba todas as sessões da pessoa, inclusive esta.
   */
  trocarSenha: semV1(ROTA_PORTAL_TROCAR_SENHA),
  // API da plataforma
  empresas: '/plataforma/empresas',
  empresaSubdominio: (tenantId: string) => `/plataforma/empresas/${encodeURIComponent(tenantId)}/subdominio`,
  /** T-0250: Painel Unificado Plataforma › Contas (Paridade 1:1 com Macuxi ERP). */
  contas: '/plataforma/contas',
  conta: (email: string) => `/plataforma/contas/${encodeURIComponent(email)}`,
  contaInativar: (email: string) => `/plataforma/contas/${encodeURIComponent(email)}/inativar`,
  /** T-0094 fatia S: admins da empresa (`ListaAdminsDaEmpresaSchema`); só o time da Macuxi. Tenant no caminho, sem `x-macuxi-tenant`. */
  adminsDaEmpresa: (tenantId: string) => `/plataforma/empresas/${encodeURIComponent(tenantId)}/admins`,
  /** Redefine a senha do admin (`RedefinirSenhaAdminSchema` → `RedefinirSenhaAdminRespostaSchema`); idempotente por `email_id`. */
  redefinirSenhaAdmin: (tenantId: string, usuarioId: string) =>
    `/plataforma/empresas/${encodeURIComponent(tenantId)}/admins/${encodeURIComponent(usuarioId)}/redefinir-senha`,
  /** T-0158 (ADR 0043): Portal › Diagnósticos, só o time da Macuxi (o admin do cliente recebe 403). Sem `x-macuxi-tenant`. */
  diagnosticos: '/plataforma/diagnosticos',
  diagnostico: (id: string) => `/plataforma/diagnosticos/${encodeURIComponent(id)}`,
  /** Bytes do print (JPEG), `private, no-store`; o portal abre como `Blob`. */
  printDoDiagnostico: (id: string) => `/plataforma/diagnosticos/${encodeURIComponent(id)}/print`,
  /** T-0181: frases da tela de carga do app, só o time da Macuxi (o admin do cliente recebe 403). Sem DELETE. */
  frasesCarga: FRASES_CARGA,
  fraseCarga: (id: string) => `${FRASES_CARGA}/${encodeURIComponent(id)}`,
  /**
   * T-0217 (RN-CORE-95): comunicados do sino do BKO, só o time da Macuxi (o admin do cliente recebe 403). `GET` lista e `POST`
   * publica; no `:id` (o `publicacao_id`), `PATCH` corrige título, texto e link e `DELETE` retira (204).
   */
  comunicados: COMUNICADOS,
  comunicado: (id: string) => `${COMUNICADOS}/${encodeURIComponent(id)}`,
  /**
   * T-0182: nome fantasia e resumo da logo (`MarcaEmpresaSchema`; `PUT` com `GravarNomeFantasiaSchema`). Logo: `GET` (bytes),
   * `PUT` (bytes crus PNG/JPEG) e `DELETE`. Ler: time da Macuxi e admin do cliente (a própria); gravar: só o time da Macuxi.
   */
  marcaDaEmpresa: (tenantId: string) => semV1(rotaMarcaEmpresa(encodeURIComponent(tenantId))),
  logoDaEmpresa: (tenantId: string) => semV1(rotaLogoEmpresa(encodeURIComponent(tenantId))),
  /** Item 15 (v1.0.17): `PUT { ocultar }` oculta a logomarca do Macuxi no app e no BKO; só o time da Macuxi; responde a marca. */
  ocultarMarcaMacuxi: (tenantId: string) => semV1(rotaOcultarMarcaMacuxi(encodeURIComponent(tenantId))),
  /** ADR 0047 (atrás de `MACUXI_PLANOS`; desligado = 404): catálogo (`ListaPlanosSchema`), criar com plano e a ficha/troca. */
  planos: semV1(ROTA_PORTAL_PLANOS),
  empresaComPlano: semV1(ROTA_PORTAL_EMPRESA_COM_PLANO),
  assinatura: (tenantId: string) => semV1(rotaPortalAssinatura(encodeURIComponent(tenantId))),
  /**
   * ADR 0075: dados cadastrais da empresa (`GET` → `DadosCadastraisEmpresaSchema`; `PUT` com `GravarDadosCadastraisEmpresaSchema`).
   * Time da Macuxi em qualquer empresa; admin do cliente só na dele. Tenant no caminho, sem `x-macuxi-tenant`.
   */
  cadastroDaEmpresa: (tenantId: string) => semV1(rotaCadastroEmpresa(encodeURIComponent(tenantId))),
  /** ADR 0048: `POST { cnpj }` → dados da Receita (`ConsultaCnpjRespostaSchema`). */
  cnpj: semV1(ROTA_PORTAL_CNPJ),
  /** T-0236: `GET /api-proxy/portal/cep?cep=` → consulta de CEP (BrasilAPI com fallback ViaCEP) para o formulário do portal. */
  cep: '/portal/cep',
  // Integração (com `x-macuxi-tenant`)
  /** Conector (tipo `conector`) e credencial de API (tipo `nuvem`): `GET` lista os dois, `POST` cria com o `tipo` (`ConectorCriar`). */
  conectores: '/integracao/conectores',
  /** `PATCH` (`ConectorAtualizar`: `{ entidades }` troca as bases; `{ ativo: false }` desativa e revoga as chaves, RN-INT-10) → `ConectorResumo`. */
  conector: (id: string) => `/integracao/conectores/${encodeURIComponent(id)}`,
  /** v1.0.21 (S10): "Gerar nova chave". `POST` → a chave nova (`ConectorCriado.shape.chave`, em claro UMA vez). */
  chaveConector: (id: string) => `/integracao/conectores/${encodeURIComponent(id)}/chave`,
  /** T-0212 (RN-INT-23): "Copiar chave". `POST { senha }` (só no corpo) → `ChaveCopiada`; 409 sem cifra, 422 senha, 429, 503. */
  copiaChaveConector: (id: string) => `/integracao/conectores/${encodeURIComponent(id)}/chave/copia`,
  /** T-0098: link temporário (presign) do pacote do Conector on-premise; auditado na API. Ausente = 'em breve'. */
  conectorDownload: '/integracao/conector/download',
  /** T-0235: PDF do Guia do Conector servido pelo proxy do portal com o link real temporário de download + passo a passo. */
  guiaConectorPdf: '/portal/integracao/guia-conector.pdf',
  /** ADR 0092 (Modo 3): pacote pronto das 12 views Oracle WinThor (`views-winthor.sql`). */
  compatViewsWinthorSql: '/integracao/compat/views-winthor.sql',
} as const;

/**
 * OpenAPI 3.1 do Hub (T-0092, ADR 0030): rota pública `GET /integracao/v1/openapi.json`, fora do `/v1` e sem token. O navegador
 * baixa pelo caminho same-origin abaixo, que o `next.config.ts` (`PROXY_OPENAPI_HUB`) repassa à API; teste em `portal.test.ts`.
 */
export const OPENAPI_HUB = Object.freeze({ rotaNaApi: '/integracao/v1/openapi.json', viaProxy: '/api-proxy/_publico/integracao/v1/openapi.json' });

/**
 * Guia da API em PDF (spec portal-config-enxuto §10.2): rota pública `GET /integracao/v1/guia.pdf` (S6, v1.0.23), sem sessão, como o
 * OpenAPI (R-20261121-235000); o navegador baixa pelo caminho same-origin que o `next.config.ts` (`PROXY_GUIA_PDF_HUB`) repassa à API.
 */
export const GUIA_PDF_HUB = Object.freeze({ rotaNaApi: '/integracao/v1/guia.pdf', viaProxy: '/api-proxy/_publico/integracao/v1/guia.pdf' });

/**
 * Guia do Conector em PDF (T-0235): rota pública `GET /integracao/v1/guia-conector.pdf` pelo mesmo caminho same-origin.
 * Quando baixado pelo portal autenticado (`ROTAS_PORTAL.guiaConectorPdf`), o proxy injeta o link temporário real do instalador.
 */
export const GUIA_CONECTOR_PDF_HUB = Object.freeze({
  rotaNaApi: '/integracao/v1/guia-conector.pdf',
  viaProxy: '/api-proxy/_publico/integracao/v1/guia-conector.pdf',
});

/** Rotas públicas (sem token): entrada com e-mail e senha, "Esqueci a senha" (consultar + pedir) e troca de senha temporária. */
export const ROTAS_PUBLICAS_PORTAL: readonly string[] = [
  ROTAS_PORTAL.login,
  ROTAS_PORTAL.esqueciSenha,
  ROTAS_PORTAL.esqueciSenhaConsultar,
  ROTAS_PORTAL.trocarSenhaTemporaria,
];

/** Rotas de Primeira Configuração (`/v1/setup/*`), relativas ao `/v1` para chamadas via `/api-proxy`. */
export const ROTAS_SETUP_PROXY = {
  saude: '/saude',
  estado: semV1(ROTAS_SETUP.estado),
  autorizar: semV1(ROTAS_SETUP.autorizar),
  bancoTestar: semV1(ROTAS_SETUP.bancoTestar),
  bancoPreparar: semV1(ROTAS_SETUP.bancoPreparar),
  bancoAtivar: semV1(ROTAS_SETUP.bancoAtivar),
  bancoOperacao: (id: string) => `${semV1(ROTAS_SETUP.bancoOperacao).replace('/:id', '')}/${encodeURIComponent(id)}`,
  smtp: semV1(ROTAS_SETUP.smtp),
  smtpTestarConexao: semV1(ROTAS_SETUP.smtpTestarConexao),
  smtpEnviarTeste: semV1(ROTAS_SETUP.smtpEnviarTeste),
  smtpSalvar: semV1(ROTAS_SETUP.smtpSalvar),
  smtpPendente: semV1(ROTAS_SETUP.smtpPendente),
  concluir: semV1(ROTAS_SETUP.concluir),
} as const;
