/**
 * `createApp` — bootstrap Fastify do monólito modular (desenho T-0004 §3; ADR 0006).
 *
 * Monta, para cada módulo instalado (`MODULOS_API`), as rotas declaradas em `definirModuloApi` sob
 * `/v1/<modulo>/<caminho>`; as rotas públicas do Core sob `/v1/<caminho>`; e as rotas da plataforma:
 * `GET /v1/saude`, `GET /v1/me/modulos`, `GET /v1/sync/novidades` (RN-CORE-23), `GET /v1/sync/pull`, `POST /v1/sync/push`, `GET /v1/sync/pacotes` (ADR 0054), `PUT|GET /v1/arquivos/:id` (ADR 0010) e `GET /v1/auditoria` (RN-AUD-01).
 *
 * Toda rota autenticada passa por `prepararRequisicao` (401 → sem a filial de cadastro 403 USUARIO_SEM_FILIAL, RN-CORE-39 e ADR 0056,
 * salvo rota do Core `liberadaSemFilial` e o sync restrito → licença 403 MODULO_INATIVO → perfil/ação
 * 403 PERFIL_SEM_ACESSO → Zod 400 → carteira 403 FORA_DA_CARTEIRA). Os módulos efetivos são calculados
 * por requisição (RN-CORE-01/03, `modulosEfetivos` do SDK) a partir da fonte de licenças. Banco só por
 * `comTenant` com o tenant do token (papel macuxi_app). Corpo de erro: `ErroApiSchema` `{ codigo, mensagem, detalhes? }`;
 * o status do erro do módulo é o do `ErroHttpModulo` (401/403/404/409/410/422/423/503) e `ctx.dependencias` traz o
 * `depende` de todos os manifestos instalados (RN-CORE-03). `ctx.parametros()` = parâmetros do tenant do módulo da rota;
 * `tx.consultar` liga as consultas dos módulos instalados (ADR 0012; `{ licenca: 'tenant' }` em GET/HEAD e, em escrita, só para consulta `configuracaoDoTenant`, ADR 0025 §4.1) e
 * `tx.auditar` grava a auditoria (RN-AUD-01).
 *
 * T-0091 (condição da ADR 0029): a sessão do portal vai por um 2º banco (`bancoPortal`, papel `macuxi_portal`, o único com
 * EXECUTE nas `plataforma.sa_*`): rotas públicas com `conexao: 'portal'`, `/v1/plataforma/*`, a conferência da sessão
 * (`autenticarPortal`), o `sa_tenant_ativo` e a auditoria do `onResponse`. Dado de tenant (inclusive nas rotas com
 * `superAdmin`) segue no `macuxi_app`. Sem `bancoPortal`, o portal responde 503 `PORTAL_INDISPONIVEL` e os tenants seguem.
 * T-0093 (ADR 0031): o token do portal é do super-admin OU do admin do cliente (`autenticarPortal`). Numa rota com
 * `superAdmin: 'aceita'`, o admin do cliente entra como o usuário `admin` REAL da empresa escolhida na sessão (cabeçalho
 * `x-macuxi-tenant` igual a ela; senão 403 `EMPRESA_NAO_PERMITIDA`; sem empresa escolhida, 409 `EMPRESA_NAO_ESCOLHIDA`), com
 * licença do perfil, ação/perfil e carteira como no BKO e sem `ctx.superAdmin`; `'exige'` = 403 para ele.
 *
 * Rotas de Conector (ADR 0013): `conector.ts` monta `/<modulo>/v1/*` do módulo com `conector` (chave de API, sem JWT).
 *
 * Proteção do Zod (GHSA-mrhx-c7xc-m3w5: o Zod acumula um problema por elemento inválido de array, sem teto): todo corpo
 * JSON com mais de `MAX_ELEMENTOS_CORPO` elementos de array (somados, em qualquer profundidade) é recusado com 413
 * ANTES de qualquer schema, e a resposta 400 lista no máximo `MAX_PROBLEMAS_RESPOSTA` problemas.
 *
 * Teto de BYTES do corpo: 1 MiB (`LIMITE_CORPO_ROTA_PADRAO`) ou o `limiteCorpoBytes` da rota de módulo (até
 * `LIMITE_CORPO_ROTA_MAX`, 32 MiB; ex.: CSV da carga por arquivo). Estourou: 413 `CORPO_GRANDE_DEMAIS` com a mensagem
 * "Arquivo grande demais: o limite é X MB." (rota com limite próprio) ou "Envio grande demais: o limite é X MB. …" (demais),
 * e `detalhes.limite_bytes`. Rota com limite acima do padrão exige `Authorization` antes de ler o corpo (401 sem buffer).
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { erroModuloInativo, ROTA_ME_MODULOS } from '@macuxi/core/contracts';
import {
  autorizarRotaPeloCargo,
  camposPeloCargo,
  cargoDaBase,
  modelosDePerfil,
  perfilDeCompatibilidade,
  consultasSemImplementacao,
  corpoDoErro,
  corpoDoErroModulo,
  retryAfterDoErroModulo,
  criarPermissoes,
  perfilDeFabrica,
  type PerfilDeAcesso,
  resolverPerfil,
  podeEntrar,
  perfilUsaSuperficie,
  CODIGO_PERFIL_SEM_BKO,
  acessoSemFilial,
  CODIGO_USUARIO_SEM_FILIAL,
  MENSAGEM_USUARIO_SEM_FILIAL,
  dependenciasDosManifestos,
  ehTokenJwtCompat,
  erroCorpoGrande,
  ErroHttpModulo,
  escopoDoPerfil,
  fusoDoTenantOuPadrao,
  LIMITE_CORPO_ROTA_PADRAO,
  modulosEfetivos,
  MODULO_INATIVO,
  problemasApiConector,
  caminhoDaRotaPublica,
  problemasRotaPublica,
  problemasConteudoRota,
  problemasCabecalhosRota,
  cabecalhosDaRota,
  problemasLimiteCorpo,
  NOME_ARQUIVO_ROTA_RE,
  promotorBarradoNaRota,
  SaudeRespostaSchema,
  SERVICO_API_MACUXI,
  validarConjunto,
  verificarAcao,
  verificarAcesso,
  verificarCarteira,
  type AcessoBanco,
  type ClienteBanco,
  type ContextoBase,
  type EntradaRota,
  type ErroApi,
  type Manifesto,
  type ModuloApi,
  type ModuloId,
  type RotaModulo,
  type RotaPublica,
  type ServicosCore,
  type ServicoEmail,
  type ServicoPacotes,
  SERVICO_PACOTES_DESLIGADO,
  urlDePacoteValida,
  type VarianteApp,
  GEOCODIFICADOR_DESLIGADO,
  type Geocodificador,
  type LogRota,
  type AcessoPortalAutenticado,
  CABECALHO_TENANT_PLATAFORMA,
  cabecalhosPublicos,
  type ModoSuperAdmin,
  type UsuarioAutenticado,
  type UsuarioDaRequisicao,
} from '@macuxi/platform-sdk';
import type { ChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';
import type { OpcoesConexaoErp, PortaHttpErp, ReceptorWebhookErp, ServicoCompatMaxPedido } from '@macuxi/integracao/api';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import { ZodError, type ZodTypeAny } from 'zod';
import { esperaDoPoolEsgotada, RETRY_AFTER_BANCO_OCUPADO_S, type BancoApp, type BancoPortal } from './banco';
import { excedeElementos, MAX_PROBLEMAS_RESPOSTA } from './corpo';
import { corpoBinarioDoDocumento, corpoDoDocumento, criarMemoEtag, ifNoneMatchAtende, TIPO_DOCUMENTO_PUBLICO } from './cache-publico';
import { criarLimitador, recusarPorLimite } from './limitador';
import { prepararSessaoWeb, SESSAO_WEB_PADRAO, type OpcoesSessaoWeb } from './sessao-web';
import { registrarExpiracoesDaSessao } from './sessao-expiracao';
import { registrarConector, ehRotaConector } from './conector';
import { ehRotaCompatMaxPedido, registrarCompatMaxPedido } from './compat-maxpedido';
import { ehRotaWebhookErp, registrarWebhookErp } from './webhook-erp';
import { licencasDoBanco, licencasDoTenantNoBanco, motorDoTenant, type FonteLicencas, type FonteLicencasTenant, type LicencasUsuario } from './licencas';
import { criarModulosApi } from './modulos';
import { motorPermissoesDe, registroDeConsultas, transacaoTenant } from './outbox';
import { registrarArquivos, type ArmazenamentoArquivos } from './arquivos';
import { registrarAuditoria } from './auditoria';
import { registrarDiagnosticos } from './diagnosticos';
import { registrarRotasDiagnosticosPortal, type FonteDiagnosticosPortal } from './diagnosticos-portal';
import { registrarRotasDadosLegais, type FonteDadosLegais } from './dados-legais';
import { registrarRotasFrasesCarga, type FonteFrasesCarga } from './frases-carga';
import { registrarRotasComunicados, type FonteComunicados } from './comunicados';
import { carregarChavesCofreIa } from './ia/cofre';
import type { FonteDadosFerramentasIa } from './ia/ferramentas';
import type { MapaAdaptadoresIa } from './ia/provedores';
import { registrarRotasPortalIa, type FontePortalIa } from './ia/rotas-portal';
import { registrarRotasVendedorIa, type FonteExecucaoIa } from './ia/rotas-vendedor';
import { registrarRotasCadastroEmpresa, type FonteCadastroEmpresa } from './empresa-cadastro';
import { registrarRotasMarcaEmpresa, type FonteMarcaEmpresa } from './empresa-logo';
import { criarFonteVersoesApp, portaVersaoApp, registrarBloqueioVersaoApp, registrarRotaAppVersao, urlApiPublicaDoAmbiente, versoesAppDoAmbiente, type VersoesApp } from './app-versao';
import { consultaCnpjPadrao, registrarRotaConsultaCnpj, rotaConsultaCnpjDoTenant, type ConsultaCnpj } from './consulta-cnpj';
import { registrarRotasPlanosPortal, type FontePlanosPortal } from './planos-portal';
import { acoesDasEmpresas, registrarRotasAcoesEmpresa, type FonteAcoesEmpresa } from './empresa-acoes-portal';
import { registrarRotasZerarEmpresa, type FonteZerarEmpresa } from './empresa-zerar-portal';
import { criarClienteDbctlSocket, type ClienteDbctl } from './banco-dados-cliente';
import { registrarRotasBancoDados, type DepsBancoDadosPortal } from './banco-dados-portal';
import { registrarRotasSetupBloqueado, registrarRotasSmtpPlataforma } from './setup/rotas';
import {
  criarClienteIdentidadesErpHttp,
  registrarRotasIdentidadesHubFdv,
  type PortaIdentidadesErp,
} from './identidades-hub';
import { registrarRotasContasPortal } from './contas-portal';
import { registrarRotasBibliotecaESuporte } from './biblioteca';
import { verificarSenha } from '@macuxi/db';
import { criarTransporteDaConfig, lerConfigEmail } from './email';
import { registrarSync } from './sync';
import { registrarSyncPacotes, syncPacotesDoAmbiente, type OpcoesSyncPacotes } from './sync-pacotes';
import { MAX_TENTATIVAS_PADRAO, nomesConsumidos } from './despachante';
import { avaliarAlertas, comPrazo, criarMetricasApi, type EstadoBanco, type MetricasApi, type ResumoOutbox } from './observabilidade';
import { respostaMeusModulos } from './me-modulos';
import { atorDaAuditoria, fontePlataformaNoBanco, marcaPortal, marcarPortal, prefixoDoIp, registrarRotasPlataforma, type EmailDoPortal, type FontePlataforma, type SenhaDoPortal } from './plataforma';
import type { Plataforma } from './tipos';
import { ErroHttp, semBanco } from './erros';
import { SERVICO_EMAIL_DESLIGADO } from './email/servico';
import { dentroDaTransacao, transacaoAberta } from './transacao-corrente';
import { exigirParametrosValidos, gravarParametrosDoModulo } from './parametros-modulo';

export { ErroHttp } from './erros';

export interface OpcoesApp {
  /** Módulos instalados (padrão: os 8 do produto). Testes passam módulos de fixture. */
  modulos?: readonly ModuloApi[];
  /** Banco com o papel macuxi_app (`criarBancoApp`). `null`/ausente = rotas que tocam dado respondem 503. */
  banco?: BancoApp | null;
  /** Fonte das licenças (padrão: tabelas `plataforma.*` via `comTenant`). */
  licencas?: FonteLicencas;
  /** Autenticação (padrão: a do Core; sem Core Fase 2 = ninguém autentica — falha fechada). */
  autenticar?: ServicosCore['autenticar'];
  /** Escopo de carteira (padrão: o do Core; sem ele, só perfis de escopo `tenant` veem clientes). */
  carteira?: ServicosCore['carteira'];
  /** Usuários visíveis (padrão: o do Core; sem ele, só o próprio — ou `'tenant'` nos perfis de escopo tenant). */
  usuariosVisiveis?: ServicosCore['usuariosVisiveis'];
  /** Bytes dos arquivos (ADR 0010). `null`/ausente = upload/download respondem 503. */
  arquivos?: ArmazenamentoArquivos | null;
  /** ADR 0058: URL assinada de envio das partes (`MACUXI_ENVIO_URL_ASSINADA=1`; só vale com o driver S3). Padrão: desligada. */
  envioUrlAssinada?: boolean;
  relogio?: () => Date;
  logger?: FastifyServerOptions['logger'];
  /** T-0250: segredo HMAC-SHA256 do Hub de Identidades (`/integracao/v1/identidades/*`). */
  segredoHmacIdentidade?: string | null;
  /** T-0250: cliente HMAC para consultar/sincronizar identidades no Macuxi ERP (injetável em testes). */
  identidadesErp?: PortaIdentidadesErp;
  /** T-0251: transporte de e-mail para envio interno do Suporte Técnico (`suporte@macuxifdv.com.br`), injetável em testes. */
  transporteSuporte?: import('@macuxi/platform-sdk').TransporteEmail | null;
  /** T-0251: segredo JWT da Biblioteca de Conhecimento (falha fechado se ausente ou < 32 chars). */
  segredoBiblioteca?: () => string;
  /**
   * Proxy confiável na frente da API (`MACUXI_TRUST_PROXY`, `lerTrustProxy` em `config.ts`): com ele, `req.ip` vem do
   * `X-Forwarded-For` (ex.: túnel `cloudflared` da demo, T-0026) e os limites por IP contam cada aparelho. Padrão:
   * desligado (`req.ip` = quem abriu a conexão).
   * Sem CORS e sem cookie, de propósito (T-0038, desenho §3): o BKO (inclusive em `https://bko-demo.macuxifdv.com.br`)
   * chama a API pelo proxy same-origin do Next (`/api-proxy`, pelo loopback), que repassa o `X-Forwarded-For` do túnel;
   * o app usa `Authorization: Bearer`. Nenhum navegador fala direto com a API, então nenhuma origem é liberada.
   * Exceção do cookie (T-0117, ADR 0038): as rotas públicas com `cookieSessao` gravam o token de renovação do BKO em cookie
   * httpOnly, que o rewrite repassa como cookie do host do BKO (`sessaoWeb` abaixo).
   */
  trustProxy?: FastifyServerOptions['trustProxy'];
  /** Versão devolvida em `GET /v1/saude` (padrão: `MACUXI_VERSAO` ou a versão do package.json da API). */
  versao?: string;
  /** Licenças do tenant sem usuário, para as rotas de Conector (ADR 0013; padrão: tabelas `plataforma.*` via `comTenant`). */
  licencasTenant?: FonteLicencasTenant;
  /** Contagem de respostas (T-0078; padrão: uma nova por app). O servidor passa a mesma para o log periódico. */
  metricas?: MetricasApi;
  /**
   * Quem entrou pelo portal (T-0093, ADR 0031: super-admin ou admin do cliente; padrão: o `autenticarPortal` do Core; sem ele,
   * nenhuma rota aceita o token do portal).
   */
  autenticarPortal?: ServicosCore['autenticarPortal'];
  /** Regra, e-mail e hash da senha do admin inicial no passo Empresa (padrão: os do Core; RN-CORE-32/34). Testes injetam a sua. */
  senhaPortal?: SenhaDoPortal;
  /**
   * T-0094 (ADR 0032; desenho §10 item 6): porta do e-mail transacional entregue como `ctx.email` às rotas de módulo e às públicas.
   * Padrão: desligada (`disponivel() = false`); o `servidor.ts` passa a fábrica da configuração (`MACUXI_SMTP_*`/`MACUXI_EMAIL_ARQUIVO_DIR`).
   */
  email?: ServicoEmail | ((log: LogRota) => ServicoEmail);
  /**
   * T-0098 (ADR 0037): pacotes para download por link temporário (`ctx.pacotes` nas rotas de módulo). Padrão: desligada
   * (`linkDoUltimo` responde 503); o `servidor.ts` passa a fábrica do ambiente (`lerPacotesDoAmbiente`, só com S3).
   */
  pacotes?: ServicoPacotes | ((log: LogRota) => ServicoPacotes);
  /**
   * T-0191 (RN-CORE-77): geocodificação do endereço do cliente (`ctx.geocodificador` nas rotas de módulo). Padrão: desligada
   * (`localizar` responde 503); o `servidor.ts` passa a fábrica do ambiente (`geocodificadorDoAmbiente`, `MACUXI_NOMINATIM_URL`).
   */
  geocodificador?: Geocodificador | ((log: LogRota) => Geocodificador);
  /** Funções do super-admin no banco (0035; padrão: `fontePlataformaNoBanco`). Testes injetam a sua. */
  plataforma?: FontePlataforma;
  /**
   * T-0091: banco do portal (`criarBancoPortal`, papel `macuxi_portal`). `null`/ausente = o portal (rotas `plataforma/*` e
   * token de plataforma) responde 503 `PORTAL_INDISPONIVEL`; as rotas dos tenants seguem normais.
   */
  bancoPortal?: BancoPortal | null;
  /**
   * T-0117 (ADR 0038): cookie do token de renovação do BKO (`cookieSessao` das rotas públicas do Core). Padrão: seguro
   * (`__Secure-macuxi_rt`, `Secure`); o `servidor.ts` lê `MACUXI_SESSAO_COOKIE_SEGURO` (`lerSessaoWeb`).
   */
  sessaoWeb?: OpcoesSessaoWeb;
  /**
   * T-0158 (ADR 0043): Portal › Diagnósticos (`GET /v1/plataforma/diagnosticos[/:id[/print]]`, só super-admin). Padrão:
   * DESLIGADO (as rotas não existem); o `servidor.ts` liga com `MACUXI_DIAGNOSTICOS=1` (a migração 0058 aplicada).
   */
  diagnosticosPortal?: boolean;
  /**
   * T-0158 (R-20261111-011107): chave remota do botão do app, `recursos.diagnosticos` do `GET /v1/saude`. Padrão: DESLIGADO;
   * o `servidor.ts` liga com `MACUXI_DIAGNOSTICOS_APP=1` (`diagnosticosAppLigados`). Só vale com `diagnosticosPortal` ligado.
   */
  diagnosticosApp?: boolean;
  /** T-0158: fonte das funções `sa_*` dos diagnósticos (padrão: `fonteDiagnosticosNoBanco`). Testes injetam a sua. */
  fonteDiagnosticos?: FonteDiagnosticosPortal;
  /** ADR 0048: consulta de CNPJ do portal (`POST /v1/plataforma/cnpj` e a conferência do CNPJ ATIVO no `POST /v1/plataforma/empresas`). Padrão: BrasilAPI com a reserva CNPJá. Testes injetam a sua. */
  consultaCnpj?: ConsultaCnpj;
  /**
   * ADR 0047: planos e licenças no portal (`/v1/plataforma/planos`, `empresas-com-plano`, `empresas/:tenant_id/assinatura`).
   * Padrão: DESLIGADO (as rotas não existem); o `servidor.ts` liga com `MACUXI_PLANOS=1` (depois da migração do banco-dados).
   */
  planosPortal?: boolean;
  /** ADR 0047: fonte das funções `sa_*` dos planos (padrão: `fontePlanosNoBanco`). Testes injetam a sua. */
  fontePlanos?: FontePlanosPortal;
  /**
   * ADR 0052: Inativar/Reativar, Backup e Excluir empresa no portal (`/v1/plataforma/empresas/:tenant_id/...`, só super-admin)
   * e o bloco `acoes` da lista de empresas. Padrão: DESLIGADO; o `servidor.ts` liga com `MACUXI_EMPRESA_ACOES=1` (migração 0072).
   */
  empresaAcoesPortal?: boolean;
  /** ADR 0052: fonte das funções `sa_*` da 0072 (padrão: `fonteAcoesEmpresaNoBanco`). Testes injetam a sua. */
  fonteAcoesEmpresa?: FonteAcoesEmpresa;
  /** ADR 0068: fonte das `sa_*` do Zerar dados (0100; padrão: `fonteZerarEmpresaNoBanco`). Testes injetam a sua. */
  fonteZerarEmpresa?: FonteZerarEmpresa;
  /** ADR 0052: bucket S3 e `MACUXI_BACKUP_EMPRESA_CHAVE` configurados (falso = 503 `BACKUP_INDISPONIVEL`). Padrão: falso. */
  backupEmpresaDisponivel?: boolean;
  /** Rodapé legal (docs/design/telas/rodape-legal.md §3.4): fonte das funções dos dados legais (padrão: `fonteDadosLegaisNoBanco`). Testes injetam a sua. */
  fonteDadosLegais?: FonteDadosLegais;
  /** T-0181: fonte das funções das frases da carga (0081; padrão: `fonteFrasesCargaNoBanco`). Testes injetam a sua. */
  fonteFrasesCarga?: FonteFrasesCarga;
  /** T-0217: fonte das funções dos comunicados do portal (0115; padrão: `fonteComunicadosNoBanco`). Testes injetam a sua. */
  fonteComunicados?: FonteComunicados;
  /**
   * ADR 0054: pacote pronto da primeira carga (`GET /v1/sync/pacotes` e, no disco, `/:id/arquivo`; `sync-pacotes.ts`). `null` =
   * desligado (manifesto vazio). Ausente = pelo ambiente (`MACUXI_SYNC_PACOTES=1` liga; padrão DESLIGADO; `syncPacotesDoAmbiente`).
   */
  syncPacotes?: OpcoesSyncPacotes | null;
  /** Item 19 (v1.0.17): versões do APK em `GET /v1/app/versao` (padrão: `APP_<CAMPO|GESTAO>_*` do ambiente, `versoesAppDoAmbiente`). */
  versoesApp?: VersoesApp;
  /**
   * Base pública desta API (padrão: `urlApiPublicaDoAmbiente`, `MACUXI_API_URL_PUBLICA`): `ctx.urlApiPublica` das rotas de módulo
   * e base do link fixo do app no `apk_url` do contrato antigo de `/v1/app/versao` (T-0219, ADR 0086).
   */
  urlApiPublica?: string;
  /**
   * T-0219 (ADR 0086, PS3): destino cru do link fixo de cada app (`MACUXI_APP_DESTINO_CAMPO`/`_GESTAO`, já conferidos pelo
   * `servidor.ts`); vai em `ctx.destinosApp` só das rotas públicas com `redireciona`. Ausente = nenhum configurado (`apk`).
   */
  destinosApp?: Readonly<Partial<Record<VarianteApp, string>>>;
  /** T-0219: produção (padrão: `NODE_ENV === 'production'`); o `local` do redirecionamento só aceita https (`urlDePacoteValida`). */
  producao?: boolean;
  /** T-0182: fonte das funções da logo e do nome fantasia (padrão: `fonteMarcaNoBanco`). Testes injetam a sua. */
  fonteMarca?: FonteMarcaEmpresa;
  /** ADR 0075: fonte das funções do cadastro da empresa (padrão: `fonteCadastroNoBanco`). Testes injetam a sua. */
  fonteCadastro?: FonteCadastroEmpresa;
  /**
   * T-0227 (ADR 0089, RN-INT-28): fonte de variáveis `MACUXI_CHAVE_SEGREDOS_V<n>` usada nas rotas `/v1/integracao/conexao-erp*`
   * e no receptor de webhooks do Macuxi ERP (padrão: `() => process.env`). Ausente = o servidor sobe normalmente e as rotas
   * que cifram/decifram respondem 503.
   */
  envSegredos?: OpcoesConexaoErp['envSegredos'];
  /**
   * T-0227 (ADR 0089, RN-INT-28/30): chaves já carregadas do cofre para o receptor de webhooks (atalho de teste; `null`
   * força ambiente sem chave mesmo se `process.env` tiver a variável).
   */
  chavesConexaoErp?: ChavesSegredos | null;
  /** ADR 0090 (Assistente IA): chaves do cofre, adaptadores e fontes injetáveis para testes (zero chamada paga no CI). */
  chavesIa?: ChavesSegredos | null;
  adaptadoresIa?: MapaAdaptadoresIa;
  fontePortalIa?: FontePortalIa;
  fonteExecucaoIa?: FonteExecucaoIa;
  fonteFerramentasIa?: FonteDadosFerramentasIa;
  verificarSenhaIa?: (hash: string, senha: string) => Promise<boolean>;
  /** T-0227: porta HTTP injetável para testes das rotas `/v1/integracao/conexao-erp*` (padrão: anti-SSRF). */
  portaHttpErp?: PortaHttpErp;
  /** T-0227: receptor de webhooks do Macuxi ERP injetável em testes (padrão: `criarReceptorWebhookErp`). */
  receptorWebhookErp?: ReceptorWebhookErp;
  /** ADR 0092: serviço do Modo 3 Compatibilidade maxPedido injetável em testes (padrão: `criarServicoCompatMaxPedido`). */
  servicoCompatMaxPedido?: ServicoCompatMaxPedido;
  /** ADR 0091: cliente Unix socket do controlador local macuxi-fdv-dbctl (padrão: `MACUXI_DBCTL_SOCKET`). */
  clienteDbctl?: ClienteDbctl | null;
  /** ADR 0091: dependências extras/injetáveis das rotas `/v1/plataforma/banco/*` (telemetria, TOTP, reautenticação). */
  bancoDadosPortal?: Partial<
    Pick<
      DepsBancoDadosPortal,
      'fonteReautenticar' | 'conferirSenha' | 'lerTotpSuperAdmin' | 'registrarPassoTotp' | 'coletarTelemetria' | 'hostPadrao' | 'portaPadrao' | 'bancoPadrao' | 'segredoPlataforma' | 'chaveTotp'
    >
  >;
}

/** Cache da sonda de dependências do `/v1/saude` (a rota é pública: não vira amplificador de consultas no banco). */
const CACHE_SAUDE_MS = 10_000;
/** Prazo de cada sonda do `/v1/saude`. */
const PRAZO_SONDA_SAUDE_MS = 2_000;

/** Teto do memo dos avisos de divergência (cheio = recomeça; só evita repetir o mesmo aviso a cada requisição). */
const MAX_DIVERGENCIAS_AVISADAS = 1000;

/** Versão do pacote da API (package.json), lida uma vez. */
export const VERSAO_API: string = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

export { excedeElementos, MAX_ELEMENTOS_CORPO, MAX_PROBLEMAS_RESPOSTA } from './corpo';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const acessoIndisponivel: AcessoBanco = { comTenant: async () => semBanco(), semTenant: async () => semBanco() };

/** T-0091: sem a senha do `macuxi_portal` (`MACUXI_PG_PORTAL_SENHA`) o portal fica fora do ar; falha fechada. */
function semPortal(): never {
  throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'O portal de implantação está indisponível neste servidor. Avise o suporte.');
}

const portalIndisponivel: AcessoBanco = { comTenant: async () => semPortal(), semTenant: async () => semPortal() };

function negar(r: { ok: false; status: 401 | 403; codigo: string; mensagem: string }, modulo: ModuloId): never {
  if (r.codigo === MODULO_INATIVO) {
    const c = erroModuloInativo(modulo);
    throw new ErroHttp(403, c.codigo, c.mensagem, c.detalhes);
  }
  const corpo = corpoDoErro(r as never);
  throw new ErroHttp(r.status, corpo.codigo, corpo.mensagem);
}

function validar<S extends ZodTypeAny>(schema: S | undefined, valor: unknown, onde: string): unknown {
  if (!schema) return valor ?? {};
  const r = schema.safeParse(valor ?? (onde === 'corpo' ? undefined : {}));
  if (!r.success) {
    throw new ErroHttp(400, 'VALIDACAO', `Dados inválidos em ${onde}.`, {
      problemas: r.error.issues.slice(0, MAX_PROBLEMAS_RESPOSTA).map((i) => ({ caminho: [onde, ...i.path].join('.'), mensagem: i.message })),
      ...(r.error.issues.length > MAX_PROBLEMAS_RESPOSTA ? { total_problemas: r.error.issues.length } : {}),
    });
  }
  return r.data;
}

export function createApp(op: OpcoesApp = {}): FastifyInstance {
  // T-0227: fonte das chaves `MACUXI_CHAVE_SEGREDOS_V*` usada pelo módulo Integração e pelo receptor de webhooks
  const envSegredos = op.envSegredos ?? (op.chavesConexaoErp === null ? () => ({}) : () => process.env);
  let invalidarCompatTenant: ((tenantId: string) => void) | null = null;
  // T-0212 (ADR 0080): a reautenticação do super-admin na cópia da chave de API usa o banco do portal desta API
  const modulos =
    op.modulos ??
    criarModulosApi({
      portal: op.bancoPortal ?? null,
      envSegredos,
      aoInvalidarCompatTenant: (tenantId) => invalidarCompatTenant?.(tenantId),
      ...(op.portaHttpErp ? { portaHttpErp: op.portaHttpErp } : {}),
      ...(op.fonteAcoesEmpresa ? { fonte: op.fonteAcoesEmpresa } : {}),
      ...(op.relogio ? { relogio: op.relogio } : {}),
    });
  const manifestos = modulos.map((m) => m.manifesto);
  // ADR 0012: na API real, toda consulta oferecida tem implementação (fixtures de teste podem trocar um módulo sem as dele)
  const problemas = [
    ...validarConjunto(manifestos),
    ...(op.modulos ? [] : consultasSemImplementacao(modulos)),
    // ADR 0013: fixture montada sem definirModuloApi também passa pela checagem das rotas de Conector
    ...modulos.flatMap((m) => problemasApiConector(m.manifesto, m.conector).map((x) => `${m.manifesto.id}: ${x}`)),
    // fixture sem definirModuloApi também passa pelo teto de corpo das rotas
    ...modulos.flatMap((m) => (m.rotas ?? []).flatMap((r) => problemasLimiteCorpo(`${r.metodo} /v1/${m.manifesto.id}/${r.caminho}`, r))),
    // T-0087: tipo de conteúdo e nome de arquivo das rotas de download (lista fechada; nada executável no navegador)
    ...modulos.flatMap((m) => (m.rotas ?? []).flatMap((r) => problemasConteudoRota(`${r.metodo} /v1/${m.manifesto.id}/${r.caminho}`, r))),
    // v1.0.16: semCache/cabecalhos (nome, valor, reservados da API)
    ...modulos.flatMap((m) => (m.rotas ?? []).flatMap((r) => problemasCabecalhosRota(`${r.metodo} /v1/${m.manifesto.id}/${r.caminho}`, r))),
    // T-0091: sessão do super-admin só na conexão do portal; T-0092: rota pública fora do core só documento com cache
    // (fixture sem definirModuloApi também passa por aqui)
    ...modulos.flatMap((m) => (m.rotasPublicas ?? []).flatMap((r) => problemasRotaPublica(m.manifesto.id, r))),
  ];
  if (problemas.length > 0) throw new Error(`Módulos instalados inconsistentes: ${problemas.join('; ')}`);
  const permissoes = criarPermissoes(manifestos);
  // ADR 0033 (T-0111): padrão de fábrica dos perfis de acesso (plataforma + `perfis` das ações dos manifestos instalados)
  const motorPermissoes = motorPermissoesDe(manifestos);
  const matriz = motorPermissoes.matriz;
  // ADR 0073 (E4): o super-admin, no motor 'cargo', recebe o modelo `admin` dos manifestos instalados (código `admin`)
  const adminDoModelo = { codigo: 'admin', ...modelosDePerfil(manifestos).admin };
  // ADR 0073 (E6): perfis cujo cargo diverge da base congelada já avisados no log (um aviso por perfil e processo)
  const divergenciasAvisadas = new Set<string>();
  const dependencias = dependenciasDosManifestos(manifestos);
  const porId = new Map(modulos.map((m) => [m.manifesto.id, m] as const));
  const consultas = registroDeConsultas(modulos);
  const core = porId.get('core');
  const banco = op.banco ?? null;
  const acesso: AcessoBanco = banco ?? acessoIndisponivel;
  // T-0118 (D-T0107a): `ctx.carteira()`/`ctx.usuariosVisiveis()` chamados DENTRO de `ctx.comTenant` leem pela transação
  // corrente (mesmo tenant, mesma RLS), sem pedir 2ª conexão ao pool; fora dela, abrem a sua como antes
  const acessoDaRequisicao: AcessoBanco = {
    comTenant: (tenantId, fn) => {
      const t = transacaoAberta(acesso);
      return t && t.tenantId === tenantId ? fn(t.db) : acesso.comTenant(tenantId, fn);
    },
    semTenant: (fn) => acesso.semTenant(fn),
  };
  // T-0091: o macuxi_portal só serve à sessão do super-admin; nunca entra em ContextoRota, consultas nem handlers de evento
  const bancoPortal = op.bancoPortal ?? null;
  const acessoPortal: AcessoBanco = bancoPortal ?? portalIndisponivel;
  const relogio = op.relogio ?? (() => new Date());
  const sessaoWeb = op.sessaoWeb ?? SESSAO_WEB_PADRAO;
  const urlApiPublica = op.urlApiPublica ?? urlApiPublicaDoAmbiente(process.env);
  const fonteLicencas = op.licencas ?? licencasDoBanco;
  const autenticar = op.autenticar ?? core?.servicos?.autenticar ?? (async () => null);
  const carteiraDe =
    op.carteira ?? core?.servicos?.carteira ?? (async (u: UsuarioAutenticado) => (escopoDoPerfil(u.perfil) === 'tenant' ? ('tenant' as const) : new Set<string>()));
  // falha fechada (ADR 0009 §6): sem o serviço do Core, supervisor e gerente veem só os próprios dados
  const usuariosDe =
    op.usuariosVisiveis ??
    core?.servicos?.usuariosVisiveis ??
    (async (u: UsuarioAutenticado) => (escopoDoPerfil(u.perfil) === 'tenant' ? ('tenant' as const) : new Set<string>([u.id])));
  // ADR 0029/0031: quem entrou pelo portal (falha fechada sem o serviço do Core) e as funções do portal no banco
  const autenticarPortal: NonNullable<ServicosCore['autenticarPortal']> = op.autenticarPortal ?? core?.servicos?.autenticarPortal ?? (async () => null);
  const fontePlataforma = op.plataforma ?? fontePlataformaNoBanco;
  const licencasTenant = op.licencasTenant ?? licencasDoTenantNoBanco;

  const app = Fastify({
    logger: op.logger ?? false,
    trustProxy: op.trustProxy ?? false,
    genReqId: (req) => {
      const h = req.headers['x-request-id'];
      return typeof h === 'string' && UUID.test(h) ? h : randomUUID();
    },
  });

  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });
  // ADR 0079 D5: as expirações da sessão do BKO e do portal (`sessao_web` do Core) vão nos cabeçalhos `x-macuxi-expira-*`
  const expiracoes = registrarExpiracoesDaSessao(app);
  // T-0094: a fábrica recebe o log do app (o `servidor.ts` monta a porta da configuração com ele)
  const logDoApp: LogRota = { info: (o, m) => app.log.info(o, m), warn: (o, m) => app.log.warn(o, m), error: (o, m) => app.log.error(o, m) };
  const email: ServicoEmail = typeof op.email === 'function' ? op.email(logDoApp) : (op.email ?? SERVICO_EMAIL_DESLIGADO);
  // T-0098 (ADR 0037): a fábrica dos pacotes também recebe o log do app
  const pacotes: ServicoPacotes = typeof op.pacotes === 'function' ? op.pacotes(logDoApp) : (op.pacotes ?? SERVICO_PACOTES_DESLIGADO);
  // T-0195 (ADR 0070, RN-CORE-80): versão publicada dos APKs (manifesto, senão ambiente) e o 426 do app antigo depois das 24 h
  const fonteVersoesApp = criarFonteVersoesApp({ pacotes, doAmbiente: op.versoesApp ?? versoesAppDoAmbiente(process.env), relogio, log: logDoApp });
  registrarBloqueioVersaoApp(app, { fonte: fonteVersoesApp, relogio });
  // T-0191: uma instância por processo (a fila de 1 req/s e o cache valem para todas as requisições)
  const geocodificador: Geocodificador =
    typeof op.geocodificador === 'function' ? op.geocodificador(logDoApp) : (op.geocodificador ?? GEOCODIFICADOR_DESLIGADO);

  // T-0078: contagem por status (5xx) na janela; o `/v1/saude` e o log periódico do servidor leem daqui
  const metricas = op.metricas ?? criarMetricasApi({ relogio });
  app.addHook('onResponse', async (req, reply) => {
    metricas.registrar(reply.statusCode);
    // ADR 0029 §6: toda requisição com o token do portal (super-admin ou admin do cliente, T-0093) vira uma linha de
    // auditoria da plataforma (também as recusadas)
    const marca = marcaPortal(req);
    if (!marca) return;
    try {
      await fontePlataforma.auditar(
        {
          ...atorDaAuditoria(marca.quem),
          tenant_id: marca.tenantId,
          acao: 'sa.requisicao',
          metodo: req.method,
          rota: req.routeOptions.url ?? '(sem rota)',
          status: reply.statusCode,
          request_id: req.id,
          ip_prefixo: prefixoDoIp(req.ip),
        },
        acessoPortal,
      );
    } catch (erro) {
      req.log.error({ err: erro, request_id: req.id }, 'falha ao gravar a auditoria da plataforma');
    }
  });

  if (banco) app.addHook('onReady', () => banco.verificar());
  if (bancoPortal) app.addHook('onReady', () => bancoPortal.verificar());

  // antes de qualquer schema Zod (rotas de módulo, públicas e de sync): corpo com coleções gigantes é recusado.
  // As rotas de Conector (ADR 0013) e o receptor de webhooks do Macuxi ERP (ADR 0089) têm teto e tratamento próprios.
  app.addHook('preValidation', async (req) => {
    if (!ehRotaConector(req) && !ehRotaWebhookErp(req) && !ehRotaCompatMaxPedido(req) && excedeElementos(req.body)) {
      throw new ErroHttp(413, 'CORPO_GRANDE_DEMAIS', 'Envio grande demais. Divida em partes menores.');
    }
  });

  app.setErrorHandler((erro, req, reply) => {
    if (erro instanceof ErroHttp) return reply.code(erro.status).send(erro.corpo());
    // corpo acima do teto de bytes da rota (o parser do Fastify recusa antes de ler o JSON): 413 com o limite em MB
    if ((erro as { code?: string }).code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      const limite = req.routeOptions.bodyLimit ?? LIMITE_CORPO_ROTA_PADRAO;
      const arquivo = (req.routeOptions.config as ConfigRotaModulo | undefined)?.limiteCorpoProprio === true;
      return reply.code(413).send(erroCorpoGrande(limite, arquivo));
    }
    // erro do módulo (ErroHttpModulo e os casos ErroRegraNegocio 422 / ErroNaoEncontrado 404): status e código do módulo
    if (erro instanceof ErroHttpModulo) {
      const espera = retryAfterDoErroModulo(erro);
      if (espera !== null) reply.header('retry-after', String(espera));
      return reply.code(erro.status).send(corpoDoErroModulo(erro) satisfies ErroApi);
    }
    if (erro instanceof ZodError) return reply.code(400).send({ codigo: 'VALIDACAO', mensagem: 'Dados inválidos.' } satisfies ErroApi);
    const status = (erro as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ codigo: 'REQUISICAO_INVALIDA', mensagem: 'Requisição inválida.' } satisfies ErroApi);
    }
    // T-0118: a espera por conexão do pool venceu (pool cheio): 503 com Retry-After, o aparelho reenvia; nunca fila sem prazo
    if (esperaDoPoolEsgotada(erro)) {
      req.log.warn({ codigo: 'BANCO_OCUPADO' }, 'pool do banco cheio: espera por conexão vencida');
      reply.header('retry-after', String(RETRY_AFTER_BANCO_OCUPADO_S));
      return reply.code(503).send({ codigo: 'BANCO_OCUPADO', mensagem: 'Servidor ocupado. Tente de novo em instantes.' } satisfies ErroApi);
    }
    req.log.error({ err: erro }, 'erro não tratado');
    return reply.code(500).send({ codigo: 'ERRO_INTERNO', mensagem: 'Erro interno. Tente de novo; se continuar, avise o suporte.' } satisfies ErroApi);
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' } satisfies ErroApi));

  const cabecalhos = (req: FastifyRequest): Record<string, string | undefined> =>
    Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v[0] : v]));
  // quem entrou (BKO/app e portal), com as expirações da sessão web guardadas para os cabeçalhos da resposta (ADR 0079).
  // ADR 0092 (RN-INT-36): JWT do Modo 3 (typ='compat_jwt' ou aud='macuxi-compat-maxpedido') é sempre recusado em BKO/Portal/App.
  const autenticarDoTenant = async (req: FastifyRequest) => {
    const auth = typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    if (ehTokenJwtCompat(auth)) return null;
    return expiracoes.guardar(req, await autenticar(cabecalhos(req), acesso));
  };
  const autenticarNoPortal = async (req: FastifyRequest) => {
    const auth = typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    if (ehTokenJwtCompat(auth)) return null;
    return expiracoes.guardar(req, await autenticarPortal(cabecalhos(req), acessoPortal));
  };

  /**
   * ADR 0029 §5 e Unificação de Casca:
   * - super-admin: aceito quando `modo` é `'aceita'`|`'exige'` ou `aceitarSuperAdminPorPadrao` (com `modo` ausente).
   *   Usa o tenant do cabeçalho `x-macuxi-tenant` validado em `fontePlataforma.tenantAtivo`; vira `admin` sintético do tenant,
   *   com os módulos licenciados AO TENANT; carteira e equipe = `'tenant'`; `ctx.superAdmin` presente.
   * - admin do cliente (T-0093 §4): ESTRITAMENTE restrito a `modo === 'aceita'` (nunca alargado por padrão); o cabeçalho tem
   *   de ser a empresa escolhida na sessão; vira o usuário `admin` REAL dela (licença do perfil, ação/perfil e carteira como no
   *   BKO); `ctx.superAdmin` ausente.
   * - `modo === 'nega'`: recusa qualquer token do portal (401 + auditoria).
   */
  type DoPortal = { quem: AcessoPortalAutenticado; usuario: UsuarioAutenticado; superAdmin: { id: string; sessao_id: string } | null };
  const portalDaRequisicao = async (
    req: FastifyRequest,
    modo: ModoSuperAdmin | undefined,
    aceitarPorPadrao: boolean | undefined,
  ): Promise<DoPortal | null> => {
    const usaPadrao = aceitarPorPadrao === true && modo === undefined;
    if (modo === 'nega' || (!modo && !usaPadrao)) return null;
    const quem = await autenticarNoPortal(req);
    if (!quem) {
      if (modo === 'exige') {
        // usuário do tenant numa rota só do super-admin: 401 se nem login tiver, 403 se tiver
        if (await autenticarDoTenant(req)) throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Seu perfil não tem acesso a esta ação.');
        throw new ErroHttp(401, 'NAO_AUTENTICADO', 'Faça login para continuar.');
      }
      return null;
    }
    const bruto = cabecalhos(req)[CABECALHO_TENANT_PLATAFORMA];
    if (quem.tipo === 'admin_cliente') {
      const empresa = quem.empresa;
      marcarPortal(req, { quem, tenantId: empresa?.tenant_id ?? null });
      if (modo === 'exige') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Seu perfil não tem acesso a esta ação.');
      // Regra crítica de segurança: admin_cliente nunca é alargado por padrão; só entra com superAdmin: 'aceita' explícito
      if (modo !== 'aceita') throw new ErroHttp(401, 'NAO_AUTENTICADO', 'Faça login para continuar.');
      if (!empresa) throw new ErroHttp(409, 'EMPRESA_NAO_ESCOLHIDA', 'Escolha a empresa para continuar.');
      if (!bruto || !UUID.test(bruto)) throw new ErroHttp(400, 'TENANT_OBRIGATORIO', 'Escolha a empresa (cabeçalho x-macuxi-tenant).');
      if (bruto.toLowerCase() !== empresa.tenant_id.toLowerCase()) throw new ErroHttp(403, 'EMPRESA_NAO_PERMITIDA', 'Você não tem acesso a esta empresa. Escolha outra.');
      return {
        quem,
        usuario: { id: empresa.usuario_id, tenant_id: empresa.tenant_id, perfil: 'admin', ...(empresa.sem_filial === true ? { sem_filial: true } : {}) },
        superAdmin: null,
      };
    }
    marcarPortal(req, { quem, tenantId: null });
    if (!bruto || !UUID.test(bruto)) throw new ErroHttp(400, 'TENANT_OBRIGATORIO', 'Escolha a empresa (cabeçalho x-macuxi-tenant).');
    const tenantId = bruto.toLowerCase();
    if (!(await fontePlataforma.tenantAtivo(quem, tenantId, acessoPortal))) throw new ErroHttp(404, 'TENANT_NAO_ENCONTRADO', 'Empresa não encontrada ou inativa.');
    marcarPortal(req, { quem, tenantId });
    return { quem, usuario: { id: quem.id, tenant_id: tenantId, perfil: 'admin' }, superAdmin: { id: quem.id, sessao_id: quem.sessao_id } };
  };

  const preparar: Plataforma['preparar'] = async (req, modulo, opcoes = {}) => {
    const modoSuperAdmin = opcoes.superAdmin;
    const aceitaPortal =
      modoSuperAdmin === 'aceita' || modoSuperAdmin === 'exige' || (opcoes.aceitarSuperAdminPorPadrao === true && modoSuperAdmin === undefined);
    const doPortal = await portalDaRequisicao(req, modoSuperAdmin, opcoes.aceitarSuperAdminPorPadrao);
    // super-admin: autorização pela opção da rota, licença do tenant, carteira 'tenant'; admin do cliente: como um usuário do BKO
    const doSA = doPortal?.superAdmin ? { sa: doPortal.superAdmin, tenantId: doPortal.usuario.tenant_id } : null;
    const token: UsuarioAutenticado | null = doPortal ? doPortal.usuario : await autenticarDoTenant(req);
    if (!token) {
      // ADR 0029 §6: token do portal válido numa rota bloqueada também é requisição do portal (recusada) e vai à auditoria
      if (!aceitaPortal) {
        const quem = await autenticarNoPortal(req);
        if (quem) marcarPortal(req, { quem, tenantId: quem.tipo === 'admin_cliente' ? (quem.empresa?.tenant_id ?? null) : null });
      }
      throw new ErroHttp(401, 'NAO_AUTENTICADO', 'Faça login para continuar.');
    }
    if (!UUID.test(token.tenant_id)) throw new ErroHttp(401, 'NAO_AUTENTICADO', 'Sessão inválida. Faça login de novo.');
    // T-0176 (RN-CORE-39; ADR 0056): usuário sem a filial de cadastro = 403 fora das exceções (antes das licenças: nenhuma leitura a mais)
    const filial = acessoSemFilial(token, opcoes.semFilial === 'aceita');
    if (filial === 'bloqueado') throw new ErroHttp(403, CODIGO_USUARIO_SEM_FILIAL, MENSAGEM_USUARIO_SEM_FILIAL);
    const restritoSemFilial = filial === 'restrito';
    // licença checada a cada requisição (RN-CORE-01/02; nunca congelada no token). Super-admin: a do tenant (todos os perfis)
    const licencas = doSA
      ? await licencasTenant(doSA.tenantId, acesso).then((t) => ({ ...t, doPerfil: t.ativosNoTenant, removidosDoUsuario: [] as ModuloId[] }))
      : await fonteLicencas(token, acesso);
    const efetivos = modulosEfetivos({ manifestos, ...licencas });
    // ADR 0033 (T-0111/T-0112): perfis de acesso resolvidos A CADA REQUISIÇÃO (fábrica + o que o tenant mudou + limites travados).
    // Fonte sem perfis (antes das tabelas de perfil) = o perfil de fábrica do token; lista vazia = nenhum perfil (nada permitido).
    // Super-admin: o Admin de fábrica do tenant.
    const perfisDaFonte: readonly PerfilDeAcesso[] | undefined = doSA ? undefined : (licencas as { perfis?: PerfilDeAcesso[] }).perfis;
    const perfisDeAcesso = doSA ? [perfilDeFabrica('admin')] : (perfisDaFonte ?? [perfilDeFabrica(token.perfil)]);
    const usuario: UsuarioDaRequisicao = {
      id: token.id,
      tenant_id: token.tenant_id,
      perfil: token.perfil,
      modulos: efetivos,
      perfis: perfisDeAcesso.map((p) => resolverPerfil(p, matriz)),
    };
    // ADR 0073 (E6, RN-CORE-35): motor do tenant pela marca `plataforma.catalogo_aplicado`. No 'cargo' (tenant em 'concessao')
    // decide o perfil por concessão (`plataforma.perfil_do_usuario`; super-admin: o modelo admin): `cargo` e `perfil_acesso`
    // decidem a rota (`montarRota`), `perfil` passa a ser a base congelada do perfil e `perfis` passa a ter um perfil só, com as
    // concessões (o módulo que ainda consulta `pode(ctx.usuario.perfis, ...)` decide pelas concessões). No 'base', nada muda.
    const motor = motorDoTenant(licencas.catalogo);
    if (motor === 'cargo' && doSA) Object.assign(usuario, camposPeloCargo(adminDoModelo));
    else if (motor === 'cargo') {
      const doUsuario = (licencas as LicencasUsuario).perfilPorCargo ?? null;
      Object.assign(usuario, camposPeloCargo(doUsuario));
      const acessoNovo = usuario.perfil_acesso;
      const base = doUsuario?.base ?? (acessoNovo ? perfilDeCompatibilidade(acessoNovo.cargo, acessoNovo.permissoes) : token.perfil);
      usuario.perfil = base;
      usuario.perfis = acessoNovo ? [{ codigo: acessoNovo.codigo, base, permissoes: acessoNovo.permissoes }] : [];
      // o código que ainda compara o NOME do perfil (`ctx.usuario.perfil`, transição do plano §5 passo 4) decide pela base
      // congelada: se o cargo do perfil não é o da base, ele decide diferente do cargo. Uma vez por perfil, sem dado pessoal
      if (acessoNovo && doUsuario?.base && cargoDaBase(doUsuario.base) !== acessoNovo.cargo) {
        const chave = `${usuario.tenant_id}:${acessoNovo.codigo}:${acessoNovo.cargo}:${doUsuario.base}`;
        if (!divergenciasAvisadas.has(chave)) {
          if (divergenciasAvisadas.size >= MAX_DIVERGENCIAS_AVISADAS) divergenciasAvisadas.clear();
          divergenciasAvisadas.add(chave);
          req.log.warn(
            {
              evento: 'perfis.motores_divergem',
              tenant_id: usuario.tenant_id,
              modulo: modulo ?? 'plataforma',
              request_id: req.id,
              perfil: acessoNovo.codigo,
              cargo: acessoNovo.cargo,
              base: doUsuario.base,
            },
            'Cargo do perfil diverge da base congelada (ADR 0073): quem compara o nome do perfil decide pela base',
          );
        }
      }
    }
    // ADR 0025: `tx.consultar(..., { licenca: 'tenant' })`: efetivos do TENANT (todos os instalados no lugar do perfil), com as
    // mesmas dependências (RN-CORE-03) e o core sempre ativo. Em escrita (≠ GET/HEAD; o pull do sync é GET, o push não) só
    // para consulta `configuracaoDoTenant`, executada num savepoint somente leitura (§4.1, T-0114)
    const escrita = req.method !== 'GET' && req.method !== 'HEAD';
    const modulosDoTenant = modulosEfetivos({ manifestos, ativosNoTenant: licencas.ativosNoTenant, doPerfil: manifestos.map((x) => x.id) });
    // escopo de carteira e de equipe (RN-CORE-04) pelo perfil da requisição: no 'cargo', a base congelada do perfil
    const tokenDoEscopo: UsuarioAutenticado = usuario.perfil === token.perfil ? token : { ...token, perfil: usuario.perfil };
    let carteira: Promise<ReadonlySet<string> | 'tenant'> | null = null;
    let usuariosVisiveis: Promise<ReadonlySet<string> | 'tenant'> | null = null;
    // parâmetros do tenant (`plataforma.parametro`) lidos junto com as licenças, por requisição (T-0029 E3); o que a rota gravou
    // nesta requisição (`ctx.gravarParametros`, T-0180) vale por cima, sem mexer no objeto da fonte de licenças
    const gravadosNaRequisicao: Partial<Record<ModuloId, Record<string, unknown>>> = {};
    const parametros = (m: ModuloId): Readonly<Record<string, unknown>> => {
      const g = gravadosNaRequisicao[m];
      return g ? { ...(licencas.parametros[m] ?? {}), ...g } : (licencas.parametros[m] ?? {});
    };
    // fuso do tenant (RN-CORE-11; T-0035): lido com as licenças; ausente ou inválido = America/Manaus
    const fuso = fusoDoTenantOuPadrao(licencas.fuso);
    const txDe = (m: ModuloId | null, db: ClienteBanco) =>
      transacaoTenant(db, {
        manifestos,
        modulo: m,
        tenantId: usuario.tenant_id,
        usuarioId: usuario.id,
        requestId: req.id,
        agora: relogio,
        usuario,
        modulosDoTenant,
        escrita,
        consultas,
        parametros,
        fuso: () => fuso,
        log: req.log.child({ tenant_id: usuario.tenant_id, request_id: req.id }),
      });
    const contexto = (m: ModuloId | null): ContextoBase => ({
      usuario,
      dependencias,
      permissoes: motorPermissoes,
      requestId: req.id,
      agora: relogio,
      comTenant: (fn) =>
        acesso.comTenant(usuario.tenant_id, (db) => dentroDaTransacao(acesso, db, usuario.tenant_id, () => fn(db, txDe(m, db)))),
      // T-0180 (ADR 0059 §8): só o módulo da rota; dentro do comTenant, na mesma transação (acessoDaRequisicao); depois, o
      // ctx.parametros() desta requisição já enxerga o valor novo
      gravarParametros: async (valores, opcoes) => {
        exigirParametrosValidos(m, valores);
        const { alteradas } = await acessoDaRequisicao.comTenant(usuario.tenant_id, (db) =>
          gravarParametrosDoModulo(db, m, valores, (r) => txDe(m, db).auditar(r), opcoes),
        );
        if (m && alteradas.length > 0) gravadosNaRequisicao[m] = { ...gravadosNaRequisicao[m], ...Object.fromEntries(alteradas.map((c) => [c, valores[c]])) };
      },
      // memo por requisição; rejeitada (ex.: transação abortada) não fica guardada
      // T-0176: o usuário sem filial (restrito) não vê cliente nem equipe; só o próprio
      carteira: () =>
        (carteira ??= restritoSemFilial
          ? Promise.resolve(new Set<string>())
          : doSA
          ? Promise.resolve('tenant' as const)
          : carteiraDe(tokenDoEscopo, acessoDaRequisicao, { agora: relogio, fuso }).catch((e: unknown) => {
              carteira = null;
              throw e;
            })),
      // o próprio usuário sempre está no conjunto, mesmo que o serviço o omita
      usuariosVisiveis: () =>
        (usuariosVisiveis ??= restritoSemFilial
          ? Promise.resolve(new Set<string>([token.id]))
          : doSA
          ? Promise.resolve('tenant' as const)
          : usuariosDe(tokenDoEscopo, acessoDaRequisicao).then(
              (v) => (v === 'tenant' || v.has(token.id) ? v : new Set([...v, token.id])),
              (e: unknown) => {
                usuariosVisiveis = null;
                throw e;
              },
            )),
      parametros: () => (m ? parametros(m) : {}),
      fuso: () => fuso,
      log: req.log.child({ tenant_id: usuario.tenant_id, modulo: m ?? 'plataforma', request_id: req.id, ...(doSA ? { super_admin: true } : doPortal ? { portal: true } : {}) }),
      ...(doSA ? { superAdmin: doSA.sa } : {}),
      email,
      pacotes,
      versaoApp: portaVersaoApp(fonteVersoesApp, req.headers),
      urlApiPublica,
      geocodificador,
    });
    return { ctx: contexto(modulo), licencas, doModulo: contexto, restritoSemFilial, motor };
  };

  const plataforma: Plataforma = { manifestos, modulos, permissoes, preparar, relogio, banco };

  // ---------- plataforma ----------
  // identificação verificável (R-20261101-023742-alexandre): o app só salva o servidor e só envia o login se `servico` for macuxi-api
  // T-0158 (R-20261111-011107): `recursos.diagnosticos` é a chave remota do botão do app (`MACUXI_DIAGNOSTICOS_APP`), e só
  // liga junto com o Portal › Diagnósticos (`MACUXI_DIAGNOSTICOS`): o app não envia o que ninguém lê
  const saude = SaudeRespostaSchema.parse({
    ok: true,
    servico: SERVICO_API_MACUXI,
    versao: op.versao ?? (process.env.MACUXI_VERSAO || VERSAO_API),
    modo: 'operacao',
    modulos: manifestos.map((m) => m.id),
    recursos: { diagnosticos: op.diagnosticosPortal === true && op.diagnosticosApp === true },
  });
  // T-0078: dependências (banco e outbox, só contagens), métricas da janela e códigos de alerta; sempre 200 enquanto o processo
  // responde (o app identifica o servidor por aqui). Quem monitora olha `alertas` (scripts/deploy/demo/alerta-saude.sh).
  const eventosComConsumidor = nomesConsumidos(modulos);
  let sonda: { em: number; valor: Promise<{ banco: EstadoBanco; outbox: ResumoOutbox | null }> } | null = null;
  const sondar = async (): Promise<{ banco: EstadoBanco; outbox: ResumoOutbox | null }> => {
    if (!banco) return { banco: 'ausente', outbox: null };
    const estadoBanco: EstadoBanco = await comPrazo(banco.instanteSync(), PRAZO_SONDA_SAUDE_MS).then(
      () => 'ok' as const,
      () => 'falha' as const,
    );
    if (estadoBanco !== 'ok' || !banco.resumoOutbox) return { banco: estadoBanco, outbox: null };
    const outbox = await comPrazo(banco.resumoOutbox(eventosComConsumidor, MAX_TENTATIVAS_PADRAO), PRAZO_SONDA_SAUDE_MS).catch(() => undefined);
    return { banco: estadoBanco, outbox: outbox ?? null };
  };
  app.get('/v1/saude', async () => {
    const agora = relogio().getTime();
    if (!sonda || agora - sonda.em >= CACHE_SAUDE_MS) sonda = { em: agora, valor: sondar() };
    const dependencias = await sonda.valor;
    const janela = metricas.janela();
    return {
      ...saude,
      dependencias,
      metricas: janela,
      alertas: avaliarAlertas({ ...dependencias, erros_5xx: janela.erros_5xx }),
    };
  });

  // item 19 (v1.0.17): "Verificar atualização" do app, pública como o `/v1/saude`
  registrarRotaAppVersao(app, {
    fonte: fonteVersoesApp,
    urlApiPublica,
    relogio,
    validar,
  });

  app.get(ROTA_ME_MODULOS, async (req) => {
    const { ctx, licencas } = await preparar(req, 'core', { superAdmin: 'aceita' });
    return respostaMeusModulos(manifestos, ctx.usuario.modulos, licencas.parametros, relogio());
  });

  registrarSync(app, plataforma);
  const syncPacotes = op.syncPacotes !== undefined ? op.syncPacotes : syncPacotesDoAmbiente(process.env);
  registrarSyncPacotes(app, plataforma, syncPacotes);
  if (syncPacotes) app.log.info({ sync_pacotes: syncPacotes.armazenamento.driver }, 'pacote da primeira carga ligado (ADR 0054)');
  registrarArquivos(app, plataforma, op.arquivos ?? null, { envioUrlAssinada: op.envioUrlAssinada ?? false });
  registrarAuditoria(app, plataforma);
  // T-0158 (ADR 0043): diagnóstico do aparelho (sessão do app, sem licença de módulo)
  registrarDiagnosticos(app, plataforma);
  // ADR 0029/0031: rotas do portal sem tenant (empresas); a autenticação do portal é do Core (`plataforma/auth/*`)
  // T-0091: tudo do portal na conexão do macuxi_portal; sem ela, 503 antes de olhar o token
  // ADR 0048: uma consulta de CNPJ só (mesmo cache) para a rota de consulta e para a criação da empresa
  const consultaCnpj = op.consultaCnpj ?? consultaCnpjPadrao();
  const autenticarDoPortal = async (req: FastifyRequest) => (bancoPortal ? autenticarNoPortal(req) : semPortal());
  registrarRotasPlataforma(app, {
    manifestos,
    agora: relogio,
    acesso: acessoPortal,
    fonte: fontePlataforma,
    autenticar: autenticarDoPortal,
    validar,
    ...(op.senhaPortal ? { senha: op.senhaPortal } : {}),
    // T-0094: o redefinir senha do admin cifra a carga do e-mail com a mesma chave da porta (só a porta da API sabe cifrar)
    email: {
      disponivel: () => email.disponivel() && typeof (email as Partial<EmailDoPortal>).cifrar === 'function',
      cifrar: (carga, aad) => (email as unknown as EmailDoPortal).cifrar(carga, aad),
    },
    consultaCnpj,
    // ADR 0052: bloco `acoes` na lista de empresas (só super-admin), só com as ações ligadas
    ...(op.empresaAcoesPortal
      ? { acoesDasEmpresas: (quem: AcessoPortalAutenticado) => acoesDasEmpresas(quem, acessoPortal, op.fonteAcoesEmpresa) }
      : {}),
  });

  // ADR 0052: Inativar/Reativar, Backup e Excluir empresa no portal (só super-admin); desligado por padrão
  if (op.empresaAcoesPortal) {
    registrarRotasAcoesEmpresa(app, {
      acesso: acessoPortal,
      ...(op.fonteAcoesEmpresa ? { fonte: op.fonteAcoesEmpresa } : {}),
      autenticar: autenticarDoPortal,
      validar,
      backupDisponivel: op.backupEmpresaDisponivel ?? false,
      segredoPlataforma: () => process.env.MACUXI_JWT_SEGREDO_PLATAFORMA,
      relogio,
    });
    registrarRotasZerarEmpresa(app, { acesso: acessoPortal, ...(op.fonteZerarEmpresa ? { fonte: op.fonteZerarEmpresa } : {}), ...(op.fonteAcoesEmpresa ? { reautenticacao: op.fonteAcoesEmpresa } : {}), autenticar: autenticarDoPortal, validar, segredoPlataforma: () => process.env.MACUXI_JWT_SEGREDO_PLATAFORMA, relogio }); // ADR 0068
  }

  // ADR 0091: /config › Banco de Dados (só Master / superadmin; comunicação via Unix socket macuxi-fdv-dbctl)
  const clienteDbctl =
    op.clienteDbctl !== undefined
      ? op.clienteDbctl
      : process.env.MACUXI_DBCTL_SOCKET
        ? criarClienteDbctlSocket(process.env.MACUXI_DBCTL_SOCKET)
        : null;
  registrarRotasBancoDados(app, {
    autenticar: autenticarDoPortal,
    acessoApp: banco,
    acessoPortal,
    fontePlataforma,
    ...(op.fonteAcoesEmpresa ? { fonteReautenticar: op.fonteAcoesEmpresa } : {}),
    validar,
    clienteDbctl,
    segredoPlataforma: () => process.env.MACUXI_JWT_SEGREDO_PLATAFORMA,
    chaveTotp: () => process.env.MACUXI_CHAVE_TOTP,
    relogio,
    ...op.bancoDadosPortal,
  });

  // Painel E-mail SMTP pós-setup (/v1/plataforma/smtp/*) e trava definitiva de /v1/setup/* em operação
  registrarRotasSmtpPlataforma(app, {
    autenticar: autenticarDoPortal,
    acessoPortal,
    fontePlataforma,
    validar,
    clienteDbctl,
    chaveTotp: op.bancoDadosPortal?.chaveTotp ?? (() => process.env.MACUXI_CHAVE_TOTP),
    ...(op.bancoDadosPortal?.lerTotpSuperAdmin ? { lerTotpSuperAdmin: op.bancoDadosPortal.lerTotpSuperAdmin } : {}),
    ...(op.bancoDadosPortal?.registrarPassoTotp ? { registrarPassoTotp: op.bancoDadosPortal.registrarPassoTotp } : {}),
    relogio,
  });
  registrarRotasSetupBloqueado(app);

  // T-0250: Hub de Identidades HMAC ERP ↔ FDV e Painel Unificado `Plataforma › Contas` (Paridade 1:1 com ERP)
  const segredoHmacIdentidade =
    op.segredoHmacIdentidade !== undefined
      ? op.segredoHmacIdentidade
      : process.env.MACUXI_CHAVE_IDENTIDADE ?? process.env.MACUXIERP_CHAVE_IDENTIDADE ?? null;
  registrarRotasIdentidadesHubFdv(app, { banco, segredoHmac: segredoHmacIdentidade });
  const identidadesErp =
    op.identidadesErp ??
    (process.env.MACUXI_ERP_URL && segredoHmacIdentidade
      ? criarClienteIdentidadesErpHttp({
          baseUrl: process.env.MACUXI_ERP_URL,
          segredo: segredoHmacIdentidade,
        })
      : undefined);
  registrarRotasContasPortal(app, {
    autenticar: autenticarDoPortal,
    acessoPortal,
    acessoApp: banco ?? undefined,
    ...(identidadesErp ? { identidadesErp } : {}),
  });

  // T-0251: Biblioteca de Conhecimento (biblioteca.macuxifdv.com.br, RN-BIB-01/02) e Suporte Técnico (suporte@macuxifdv.com.br)
  const transporteSuporte =
    op.transporteSuporte !== undefined
      ? op.transporteSuporte
      : (() => {
          try {
            const cfg = lerConfigEmail(process.env);
            return criarTransporteDaConfig(cfg, { log: app.log, agora: relogio });
          } catch {
            return null;
          }
        })();
  const rotaEsqueciCore = core?.rotasPublicas?.find((r) => r.caminho === 'auth/senha/esqueci');
  registrarRotasBibliotecaESuporte(app, {
    banco,
    validarSenha: verificarSenha,
    segredoJwt: () =>
      op.segredoBiblioteca?.() ||
      process.env.MACUXI_JWT_SEGREDO_BIBLIOTECA ||
      process.env.MACUXI_JWT_SEGREDO_PLATAFORMA ||
      process.env.MACUXI_JWT_SEGREDO ||
      '',
    autenticarPortal: autenticarDoPortal,
    verificarTokenBko: async (token) => {
      const u = await autenticar({ authorization: `Bearer ${token}` }, acesso);
      if (!u) return null;
      return {
        usuarioId: u.id,
        tenantId: u.tenant_id,
        perfil: u.perfil,
      };
    },
    transporteEmail: transporteSuporte,
    relogio,
    ...(rotaEsqueciCore
      ? {
          solicitarRecuperacaoSenha: async ({ email: emailAlvo, ip, requestId, agora, log }) => {
            await rotaEsqueciCore.executar({
              corpo: { email: emailAlvo },
              query: {},
              params: {},
              requestId,
              ip,
              agora: () => agora,
              banco: acesso,
              log,
              cabecalhos: {},
              email,
            } as never);
          },
        }
      : {}),
  });

  // T-0158 (ADR 0043): Portal › Diagnósticos, só super-admin, no banco do portal; desligado por padrão
  if (op.diagnosticosPortal) {
    registrarRotasDiagnosticosPortal(app, {
      acesso: acessoPortal,
      ...(op.fonteDiagnosticos ? { fonte: op.fonteDiagnosticos } : {}),
      autenticar: autenticarDoPortal,
      validar,
      armazenamento: op.arquivos ?? null,
    });
  }

  // Rodapé legal (rodape-legal.md §3.4): sempre ligado; a pública no macuxi_app (sem login), as do portal só super-admin.
  // Antes da migração do banco-dados, respondem 503 e o cliente usa o próprio cache.
  registrarRotasDadosLegais(app, {
    banco,
    acessoPortal,
    ...(op.fonteDadosLegais ? { fonte: op.fonteDadosLegais } : {}),
    autenticar: autenticarDoPortal,
    validar,
    relogio,
  });

  // T-0181: frases da tela de carga (docs/desenho/T-0181.md §2)
  registrarRotasFrasesCarga(app, plataforma, {
    acessoPortal,
    ...(op.fonteFrasesCarga ? { fonte: op.fonteFrasesCarga } : {}),
    autenticar: autenticarDoPortal,
    validar,
  });

  // T-0217: comunicados do sino do BKO, publicados só pelo super-admin (docs/desenho/T-0217.md §6.2; antes da 0115, 503)
  registrarRotasComunicados(app, {
    acessoPortal,
    ...(op.fonteComunicados ? { fonte: op.fonteComunicados } : {}),
    autenticar: autenticarDoPortal,
    validar,
  });

  // ADR 0090 (Frente C): Assistente IA — painel multi-provedor (/v1/plataforma/ia/*) e geração de orçamento (/v1/vendedor/orcamentos/gerar-ia)
  const chavesIa =
    op.chavesIa !== undefined
      ? op.chavesIa
      : (op.chavesConexaoErp ?? carregarChavesCofreIa(op.envSegredos ? op.envSegredos() : process.env));
  registrarRotasPortalIa(app, {
    acessoPortal,
    autenticar: autenticarDoPortal,
    validar,
    chavesSegredos: chavesIa,
    ...(op.fontePortalIa ? { fonte: op.fontePortalIa } : {}),
    ...(op.adaptadoresIa ? { adaptadores: op.adaptadoresIa } : {}),
    ...(op.verificarSenhaIa ? { verificarSenhaFn: op.verificarSenhaIa } : {}),
  });
  registrarRotasVendedorIa(app, plataforma, {
    validar,
    chavesSegredos: chavesIa,
    ...(op.adaptadoresIa ? { adaptadores: op.adaptadoresIa } : {}),
    ...(op.fonteExecucaoIa ? { fonteExecucao: op.fonteExecucaoIa } : {}),
    ...(op.fonteFerramentasIa ? { fonteFerramentas: op.fonteFerramentasIa } : {}),
  });

  // T-0182: logo do cliente e nome fantasia (portal: grava só o super-admin; `GET /v1/me/empresa/logo/:sha256` para o app e o BKO)
  registrarRotasMarcaEmpresa(app, {
    acessoPortal,
    ...(op.fonteMarca ? { fonte: op.fonteMarca } : {}),
    autenticar: autenticarDoPortal,
    validar,
    armazenamento: op.arquivos ?? null,
    relogio,
    plataforma,
  });

  // ADR 0075: dados cadastrais da empresa
  registrarRotasCadastroEmpresa(app, {
    acessoPortal,
    ...(op.fonteCadastro ? { fonte: op.fonteCadastro } : {}),
    autenticar: autenticarDoPortal,
    validar,
  });

  // ADR 0048: consulta de CNPJ na base pública da Receita (passo Empresa do portal), super-admin ou admin do cliente
  registrarRotaConsultaCnpj(app, {
    autenticar: autenticarDoPortal,
    validar,
    consulta: consultaCnpj,
  });
  if (core) montarRota(app, plataforma, permissoes, core.manifesto, rotaConsultaCnpjDoTenant(consultaCnpj));
  // ADR 0047: planos e licenças no portal, no banco do portal; desligado por padrão
  if (op.planosPortal) {
    registrarRotasPlanosPortal(app, {
      manifestos,
      acesso: acessoPortal,
      fonte: fontePlataforma,
      ...(op.senhaPortal ? { senha: op.senhaPortal } : {}),
      ...(op.fontePlanos ? { fontePlanos: op.fontePlanos } : {}),
      ...(op.consultaCnpj ? { consultaCnpj: op.consultaCnpj } : !process.env.VITEST ? { consultaCnpj } : {}),
      autenticar: autenticarDoPortal,
      validar,
      relogio,
    });
  }

  // ---------- rotas dos módulos ----------
  // T-0219 (ADR 0086): só as rotas públicas com `redireciona` (o link fixo do app) recebem os pacotes e o destino
  const redirecionamento: ExtrasRedirecionamento = {
    pacotes,
    destinosApp: Object.freeze({ ...op.destinosApp }),
    producao: op.producao ?? process.env.NODE_ENV === 'production',
  };
  for (const m of modulos) {
    for (const rota of m.rotas ?? []) montarRota(app, plataforma, permissoes, m.manifesto, rota);
    for (const rota of m.rotasPublicas ?? [])
      montarRotaPublica(app, m.manifesto.id, rota.conexao === 'portal' ? (bancoPortal ?? null) : acesso, relogio, rota, email, sessaoWeb, redirecionamento, rota.conexao === 'app+portal' ? bancoPortal : null);
    // ADR 0013: rotas do Conector em /<modulo>/v1 (chave de API, licença do tenant da chave)
    if (m.conector) registrarConector(app, m, { manifestos, acesso, relogio, licencasTenant: op.licencasTenant ?? licencasDoTenantNoBanco, versoesApp: fonteVersoesApp });
  }

  // T-0227 (ADR 0089 §3.3, RN-INT-30): receptor público de webhooks HMAC do Macuxi ERP com raw body exato
  if (porId.has('integracao')) {
    registrarWebhookErp(app, {
      acesso,
      relogio,
      ...(op.receptorWebhookErp ? { receptor: op.receptorWebhookErp } : {}),
      opcoesReceptor: op.chavesConexaoErp ? { chaves: op.chavesConexaoErp } : { envSegredos },
    });

    // ADR 0092 (Modo 3 — Compatibilidade Plug-and-Play maxPedido): plugin encapsulado /compat/maxpedido/*
    const ctrlCompat = registrarCompatMaxPedido(app, {
      manifestos,
      acesso,
      relogio,
      ...(op.servicoCompatMaxPedido ? { servico: op.servicoCompatMaxPedido } : {}),
      opcoesServico: op.chavesConexaoErp ? { chaves: op.chavesConexaoErp } : { envSegredos },
    });
    invalidarCompatTenant = ctrlCompat.invalidarCacheTenant;
  }

  return app;
}

/** `config` da rota Fastify de módulo: `limiteCorpoProprio` = a rota declarou `limiteCorpoBytes` (mensagem "Arquivo grande demais"). */
interface ConfigRotaModulo {
  limiteCorpoProprio?: boolean;
}

/**
 * Passos 2 e 3 de `montarRota` no motor 'cargo' (ADR 0073 E6; RN-CORE-33, RN-PRO-01 e RN-CORE-35 pelo cargo e pela concessão):
 * só `autorizarRotaPeloCargo`. A rota sem `acao` vale pela licença do módulo (o perfil usa o módulo); a lista `perfis` da rota e
 * do manifesto não decide mais (`test/acesso-por-cargo.test.ts` confere que os 7 modelos respondem igual nas rotas reais).
 */
function autorizarPeloCargo(u: UsuarioDaRequisicao, permissoes: ReturnType<typeof criarPermissoes>, modulo: ModuloId, rota: RotaModulo): void {
  const r = autorizarRotaPeloCargo(u, permissoes, modulo, rota);
  if (!r.ok) negar(r, rota.acao ? (permissoes.moduloDaAcao(rota.acao) ?? modulo) : modulo);
}

/** RN-PRO-01 com RN-CORE-35: o usuário só tem perfis de base promotor (sem a lista resolvida, o perfil do token). */
function soPromotor(u: UsuarioDaRequisicao): boolean {
  return u.perfis && u.perfis.length > 0 ? u.perfis.every((p) => p.base === 'promotor') : u.perfil === 'promotor';
}

/** Prefixos relativos de rotas pessoais/mobile que nunca aceitam `super_admin` por padrão. */
const PREFIXOS_EXCLUIDOS_SUPER_ADMIN_PADRAO: readonly string[] = [
  'eu',
  'visitas/push',
  'trajeto/push',
  'foto-pdv/push',
  'dispositivos/atual/push',
  'notificacoes/bko',
  'notificacoes-bko',
];

/**
 * Permite que o `super_admin` (com `x-macuxi-tenant` validado) opere rotas de módulo BKO/leitura por padrão,
 * mantendo `admin_cliente` restrito exclusivamente às rotas com `superAdmin: 'aceita'` explícito.
 * Rotas pessoais/mobile e rotas com `superAdmin: 'nega'` continuam recusando o token do portal.
 */
export function aceitarSuperAdminPorPadrao(rota: Pick<RotaModulo, 'caminho' | 'superAdmin'>): boolean {
  if (rota.superAdmin !== undefined) return false;
  const caminho = rota.caminho.replace(/^\/+/, '').toLowerCase();
  return !PREFIXOS_EXCLUIDOS_SUPER_ADMIN_PADRAO.some((p) => caminho === p || caminho.startsWith(`${p}/`));
}

function montarRota(app: FastifyInstance, p: Plataforma, permissoes: ReturnType<typeof criarPermissoes>, manifesto: Manifesto, rota: RotaModulo): void {
  const modulo = manifesto.id;
  const url = `/v1/${modulo}${rota.caminho ? `/${rota.caminho}` : ''}`;
  const limite = rota.limiteCorpoBytes;
  const aceitaSAPadrao = aceitarSuperAdminPorPadrao(rota);
  // v1.0.16: `semCache`/`cabecalhos` entram no 1º gancho da rota, antes do parser e do handler: valem no sucesso e em todo
  // erro da rota (401, 403, 400 do JSON, 413, 422, 500), porque o tratador de erro não limpa os cabeçalhos já postos
  const fixos = Object.entries(cabecalhosDaRota(rota));
  const ganchos: Array<(req: FastifyRequest, reply: FastifyReply) => Promise<void>> = [];
  if (fixos.length > 0)
    ganchos.push(async (_req, reply) => {
      for (const [nome, valor] of fixos) reply.header(nome, valor);
    });
  // corpo grande só é lido de quem diz estar autenticado: sem `Authorization`, 401 antes do parser (sem buffer de MBs);
  // o token em si é conferido no handler, como em toda rota
  if (limite !== undefined && limite > LIMITE_CORPO_ROTA_PADRAO)
    ganchos.push(async (req) => {
      if (!req.headers.authorization) throw new ErroHttp(401, 'NAO_AUTENTICADO', 'Faça login para continuar.');
    });
  app.route({
    method: rota.metodo,
    url,
    ...(limite !== undefined ? { bodyLimit: limite, config: { limiteCorpoProprio: true } satisfies ConfigRotaModulo } : {}),
    ...(ganchos.length > 0 ? { onRequest: ganchos } : {}),
    handler: async (req: FastifyRequest, reply: FastifyReply) => {
      const { ctx, motor } = await p.preparar(req, modulo, {
        superAdmin: rota.superAdmin,
        aceitarSuperAdminPorPadrao: aceitaSAPadrao,
        semFilial: rota.liberadaSemFilial ? 'aceita' : undefined,
      });
      const u = ctx.usuario;
      // 1) licença do módulo da rota (403 MODULO_INATIVO); para o super-admin, a licença do tenant
      const lic = verificarAcesso(u, { modulo, perfis: [u.perfil] });
      if (!lic.ok) negar(lic, modulo);
      // ADR 0029 §5: o super-admin numa rota com `superAdmin` não passa por ação/perfil (a opção da rota é a autorização) e
      // tem carteira 'tenant'; licença, Zod e RLS valem. Usuário do tenant em rota 'exige' já saiu com 403 no preparar.
      if (!ctx.superAdmin && motor === 'cargo') autorizarPeloCargo(u, permissoes, manifesto.id, rota);
      else if (!ctx.superAdmin) {
      // 2) superfície (T-0094, RN-CORE-33/35): rota só do BKO recusa quem não entra no BKO — perfil fora de PERFIS_DO_APP.web, ou
      //    multiperfil com algum perfil que não entra (regra mais restritiva nos acessos) —, qualquer que seja o app do token
      if (rota.superficie === 'bko' && !(u.perfis ? podeEntrar(u.perfis, 'bko') : perfilUsaSuperficie(u.perfil, 'bko'))) {
        throw new ErroHttp(403, CODIGO_PERFIL_SEM_BKO, 'Seu perfil não tem acesso ao backoffice.');
      }
      // 3) perfil: RN-PRO-01 (escrita de pedido barrada ao PERFIL promotor; leitura GET pedido.ver segue o manifesto — O-3). Pela
      //    RN-CORE-35, quem também tem outro perfil (ex.: vendedor) escreve pelo outro: a barreira vale se TODOS forem promotor.
      //    Depois, ação do manifesto (ADR 0004; motor dos perfis, ADR 0033) ou lista de perfis
      if (soPromotor(u) && promotorBarradoNaRota(rota)) throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Seu perfil não tem acesso a esta ação.');
      const perfil = rota.acao ? verificarAcao(u, permissoes, rota.acao) : verificarAcesso(u, { modulo, perfis: rota.perfis ?? manifesto.perfis });
      if (!perfil.ok) negar(perfil, rota.acao ? permissoes.regraDaAcao(rota.acao).modulo : modulo);
      }
      // 4) entrada validada por Zod
      const params = validar(rota.params, req.params, 'params');
      const query = validar(rota.query, req.query, 'query');
      const corpo = validar(rota.corpo, req.body, 'corpo');
      // 5) escopo de carteira (RN-CORE-04)
      if (typeof rota.carteira === 'function') {
        const clienteId = rota.carteira({ corpo, query, params });
        if (!clienteId) throw new ErroHttp(400, 'VALIDACAO', 'Informe o cliente.');
        const r = verificarCarteira(clienteId, await ctx.carteira());
        if (!r.ok) negar(r, modulo);
      }
      const resultado = await rota.executar({ ...ctx, corpo, query, params } as never);
      const status = rota.status ?? 200;
      if (status === 204) return reply.code(204).send();
      // T-0087: download (CSV, OpenAPI…) com tipo e nome declarados na rota
      // (tudo conferido antes do 1º cabeçalho: um erro de programação vira o 500 JSON sem cabeçalho de download)
      const nome = rota.nomeArquivo !== undefined ? nomeDoArquivo(rota, { corpo, query, params }) : null;
      const bruto = rota.tipoConteudo !== undefined && rota.tipoConteudo !== 'application/json';
      if (bruto && typeof resultado !== 'string' && !(resultado instanceof Uint8Array))
        throw new Error(`${rota.metodo} ${url}: tipoConteudo ${String(rota.tipoConteudo)} exige string ou Uint8Array no executar`);
      if (nome !== null) reply.header('content-disposition', `attachment; filename="${nome}"`);
      if (bruto) {
        reply.header('content-type', rota.tipoConteudo).header('x-content-type-options', 'nosniff');
        return reply.code(status).send(typeof resultado === 'string' ? resultado : Buffer.from(resultado as Uint8Array));
      }
      return reply.code(status).send(resultado ?? {});
    },
  });
}

/** Nome do arquivo do `Content-Disposition` (fixo ou calculado da entrada validada); fora do padrão = erro de programação (500). */
function nomeDoArquivo(rota: RotaModulo, entrada: EntradaRota): string {
  const nome = typeof rota.nomeArquivo === 'function' ? rota.nomeArquivo(entrada) : rota.nomeArquivo;
  if (typeof nome !== 'string' || !NOME_ARQUIVO_ROTA_RE.test(nome)) throw new Error(`${rota.metodo} ${rota.caminho}: nomeArquivo calculado fora do padrão`);
  return nome;
}

/**
 * T-0092: banco da rota pública com `cache` (documento público) ou, desde a T-0219, com `redireciona` (link fixo do app): a
 * conexão padrão, mas `comTenant` lança (erro de programação, 500). A resposta nunca pode depender de tenant.
 */
function acessoSemTenant(acesso: AcessoBanco, rotulo: string): AcessoBanco {
  return {
    comTenant: async () => {
      throw new Error(`${rotulo}: rota pública com cache ou redireciona não abre sessão de tenant`);
    },
    semTenant: (fn) => acesso.semTenant(fn),
  };
}

const SEM_CABECALHOS = Object.freeze({});

/** T-0219 (ADR 0086): o que só a rota pública com `redireciona` recebe. */
interface ExtrasRedirecionamento {
  pacotes: ServicoPacotes;
  destinosApp: Readonly<Partial<Record<VarianteApp, string>>>;
  producao: boolean;
}

/** `local` devolvido pela rota com `redireciona`: URL aceita por `urlDePacoteValida`; senão erro de programação (500), sem o valor. */
function localDoRedirecionamento(resultado: unknown, rotulo: string, producao: boolean): string {
  const local = (resultado as { local?: unknown } | null | undefined)?.local;
  if (typeof local !== 'string' || !urlDePacoteValida(local, producao)) throw new Error(`${rotulo}: redirecionamento com local inválido`);
  return local;
}

/**
 * Rota pública do `modulo` (core em `/v1`, outro em `/<modulo>/v1`; T-0092).
 * `acesso` = `null`: rota do portal (`conexao: 'portal'`) sem o banco do portal → 503 antes de validar ou contar tentativa (T-0091).
 * Com `cache` (T-0092): sem cabeçalhos para a rota, banco sem tenant, `Cache-Control` público, ETag e 304 por `If-None-Match`;
 * com `tipoConteudo` (v1.0.21, ex.: PDF), os bytes vão como estão, com `Content-Disposition: attachment`.
 * Com `redireciona` (T-0219, ADR 0086): banco sem tenant, sem cabeçalhos, `ctx.pacotes` e `ctx.destinosApp`; 302 para o `local`
 * com `Referrer-Policy: no-referrer`; `Cache-Control: no-store` desde o `onRequest` (vale no 404, 429 e 503). O `local` não vai
 * para log (pode ser um link assinado).
 */
function montarRotaPublica(
  app: FastifyInstance,
  modulo: ModuloId,
  acesso: AcessoBanco | null,
  relogio: () => Date,
  rota: RotaPublica,
  email: ServicoEmail,
  sessaoWeb: OpcoesSessaoWeb,
  redirecionamento: ExtrasRedirecionamento,
  dbPortal: BancoPortal | null,
): void {
  const limitador = criarLimitador(rota.limite.max, rota.limite.janelaMs, () => relogio().getTime());
  const url = caminhoDaRotaPublica(modulo, rota.caminho);
  const cache = rota.cache;
  const redireciona = rota.redireciona === true;
  const etagDe = criarMemoEtag();
  const banco = (cache || redireciona) && acesso ? acessoSemTenant(acesso, `${rota.metodo} ${url}`) : acesso;
  app.route({
    method: rota.metodo,
    url,
    ...(redireciona
      ? {
          onRequest: async (_req: FastifyRequest, reply: FastifyReply) => {
            reply.header('cache-control', 'no-store');
          },
        }
      : {}),
    handler: async (req: FastifyRequest, reply: FastifyReply) => {
      if (!acesso || (rota.conexao === 'app+portal' && !dbPortal)) semPortal();
      // T-0117: modo cookie do BKO (só rotas com `cookieSessao`); 403 CSRF_RECUSADO antes de validar ou contar tentativa
      const web = rota.cookieSessao
        ? prepararSessaoWeb(req, reply, rota.cookieSessao, sessaoWeb, rota.caminho === 'auth/entrar')
        : null;
      if (!web) return atender(req, reply, req.body, (r) => r);
      try {
        if (web.semCookie) return rota.status === 204 ? reply.code(204).send() : reply.code(rota.status ?? 200).send({});
        return await atender(req, reply, web.corpo, (r) => web.aoSucesso(r));
      } catch (e) {
        web.aoErro(e);
        throw e;
      }
    },
  });

  async function atender(req: FastifyRequest, reply: FastifyReply, corpoBruto: unknown, saida: (resultado: unknown) => unknown) {
    const params = validar(rota.params, req.params, 'params');
    const query = validar(rota.query, req.query, 'query');
    const corpo = validar(rota.corpo, corpoBruto, 'corpo');
    const extra = rota.limite.chave?.({ corpo, query, params }) ?? '';
    const chave = `${req.ip}|${String(extra).toLowerCase()}`;
    if (!limitador.tentar(chave)) recusarPorLimite(reply, limitador.esperaSegundos(chave));
    const log = req.log.child({ modulo, request_id: req.id });
    // T-0087: só a lista fechada de cabeçalhos (hoje `authorization`), com valores censurados se serializados; com cache, nenhum
    const cabecalhosRota = cache || redireciona ? SEM_CABECALHOS : cabecalhosPublicos(req.headers);
    const extras = redireciona ? { pacotes: redirecionamento.pacotes, destinosApp: redirecionamento.destinosApp } : cache ? {} : { email };
    const resultado = await rota.executar({ corpo, query, params, requestId: req.id, ip: req.ip, agora: relogio, banco, ...(dbPortal ? { dbPortal: { semTenant: dbPortal.semTenant.bind(dbPortal) } } : {}), log, cabecalhos: cabecalhosRota, ...extras } as never);
    if (redireciona) {
      const local = localDoRedirecionamento(resultado, `${rota.metodo} ${url}`, redirecionamento.producao);
      return reply.code(302).header('location', local).header('referrer-policy', 'no-referrer').send();
    }
    if (cache) {
      // v1.0.21: com `tipoConteudo` (ex.: PDF), bytes como estão e sempre `attachment`; sem ele, JSON como antes
      const binario = rota.tipoConteudo !== undefined;
      const documento = binario ? corpoBinarioDoDocumento(resultado, `${rota.metodo} ${url}`) : corpoDoDocumento(resultado);
      const etag = etagDe(documento);
      reply.header('cache-control', `public, max-age=${cache.maxAgeSegundos}`).header('etag', etag);
      if (ifNoneMatchAtende(req.headers['if-none-match'], etag)) return reply.code(304).send();
      reply.header('content-type', rota.tipoConteudo ?? TIPO_DOCUMENTO_PUBLICO).header('x-content-type-options', 'nosniff');
      if (binario) reply.header('content-disposition', `attachment; filename="${rota.nomeArquivo}"`);
      return reply.code(200).send(documento);
    }
    const corpoResposta = saida(resultado);
    const status = rota.status ?? 200;
    if (status === 204) return reply.code(204).send();
    return reply.code(status).send(corpoResposta ?? {});
  }
}
