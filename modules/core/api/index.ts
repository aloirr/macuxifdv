/**
 * API do módulo Core (`/v1/core/*`, `/v1/auth/*`) — ADR 0006. O `apps/api` monta `moduloApi` sem conhecer o Fastify.
 * - Serviços de plataforma (só o Core): `autenticar` (JWT + usuário ativo) e `carteira` (RN-CORE-04).
 * - Rotas públicas: `auth/login`, `auth/refresh`, `auth/logout`, `auth/senha/trocar` e `auth/senha/esqueci` (T-0094, ADR 0032), com limite por IP + e-mail.
 * - Rotas da T-0217 (ADR 0084): `notificacoes/bko` (sino do BKO: comunicados do time Macuxi, lido por usuário; RN-CORE-93 a RN-CORE-96).
 * - Rotas: licenças por tenant → perfil → usuário (admin); usuários no BKO (`usuarios`, `equipes`; T-0067, escrita só admin). `GET /v1/me/modulos` é da plataforma (T-0004).
 * - Rotas da T-0017: `clientes`, `clientes/:id` (Cliente 360), `carteira`, `equipe/hierarquia`; aparelhos (RN-CORE-15).
 * - Rotas da T-0195 (ADR 0070): `app/apk` e `app/aviso-versao` (link do APK do próprio app e aviso de versão nova, RN-CORE-80).
 * - Rotas da T-0018: `rotas` (leitura/edição/copiar/gerar), `visitas`, `motivos`, `coordenadas-sugeridas`, `clientes/:id/coordenada`.
 * - Sync: pull de `cliente`, `carteira`, `produto`, `cliente_contato`, `cliente_financeiro`, `titulo`, `historico_compra`, `motivo`,
 *   `rota`, `rota_parada`, `visita`; push de `visita` e `visita_checkout`.
 * Segredo do JWT: `MACUXI_JWT_SEGREDO` (mín. 32 caracteres); sem ele o login responde 503 e ninguém autentica (falha fechada).
 */
import { definirModuloApi, definirTarefa, type ModuloApi } from '@macuxi/platform-sdk';
import { ConsultarEsqueciSenhaRequestSchema, EntrarRequestSchema, EscolherEmpresaPortalSchema, EsqueciSenhaRequestSchema, LoginPortalSchema, LoginSenhaRequestSchema, LogoutRequestSchema, RefreshRequestSchema, TrocarSenhaPortalSchema, TrocarSenhaRequestSchema } from '../contracts';
import { REFRESH_DIAS } from '../domain/auth';
import { normalizarEmail } from '../domain/usuarios';
import { manifest } from '../manifest';
import { criarAutenticacao, type DepsAutenticacao } from './autenticacao';
import { entrarWeb } from './entrada-web';
import { criarSuperAdmin, type DepsSuperAdmin } from './super-admin';
import { carteiraDoUsuario } from './carteira';
import { rotasDeClientes } from './clientes';
import { rotasDeDispositivos } from './dispositivos';
import { provedoresDeNotificacao, rotasDeNotificacoes } from './notificacoes';
import { rotasDeNotificacoesBko } from './notificacoes-bko';
import { consultaCadastroCliente, consultaCadastroResumo, consultaCalendarioMetas, consultaFinanceiroCliente, consultaProdutosPorSku, consultaPromotorVePedidos, consultaUsuariosResumo } from './consultas';
import { consultaClientesPreCadastroSemErp, rotasDeClienteCadastro } from './cliente-cadastro';
import { rotasDeParametrosCamposObrigatorios } from './parametros-campos-obrigatorios';
import { rotasDePreCadastroBko } from './cliente-pre-cadastro-bko';
import { consultaProdutividadeEquipe, registrarContatoDoAparelho } from './produtividade-equipe';
import { consumidorPushNotificacao } from './consumidores';
import { consumidoresDoErp } from './consumidores-erp';
import { consumidoresDePedido } from './consumidores-pedido';
import { consumidorMetaDefinida } from './consumidores-sistema';
import { rotasDeLicencas } from './licencas';
import { rotaLinkFixoApp } from './link-fixo-app';
import { rotasDeNovidadesApps } from './novidades-apps';
import { rotasDeAppAtualizacao } from './app-atualizacao';
import { alertarPendenciasVencidas, consumidorBaixaPorResposta, rotasDePendenciaCheckout } from './etapas-pendencia';
import { consultaFiliais, consultaFiliaisDoUsuario, rotasDeFiliais } from './filiais';
import { rotasDeFilialDoProprioUsuario } from './filiais-usuario-rotas';
import { rotasDeFotosPdv } from './fotos-pdv';
import { guardaArquivoDocumento, rotasDeCliente360V2 } from './cliente360-v2';
import { rotasDeCarteiraDoCliente } from './carteira-cliente';
import { consultaMedidas, rotasDeMedidas } from './medidas';
import { consultaCredencialConferir, consultaUsuariosComAcao } from './credencial';
import { rotasDeFarol } from './farol';
import { rotasDePlanoRv } from './plano-rv';
import { rotasDeInicio } from './inicio';
import { rotasDeInicioBko } from './inicio-bko';
import { rotasDeParametrosHorarioCarga } from './parametros-horario-carga';
import { rotasDeMetas } from './metas';
import { rotasDeProdutos } from './produtos';
import { rotasDePromotorPedidos } from './promotor-pedidos';
import { rotasDeParametrosInicio } from './parametros-inicio';
import { rotasDeParametrosAlertas } from './parametros-alertas';
import { rotasDeParametrosJornada } from './parametros-jornada';
import { rotasDeParametrosCurvaAbc } from './parametros-curvas-abc';
import { rotasDeAvatar } from './avatar';
import { rotasDeMeuPerfil } from './perfil-eu';
import { rotasDeFrases } from './frases';
import { rotasDeMetasProdutividade } from './metas-produtividade';
import { rotasDePerformance } from './performance';
import { provedoresSyncT0170 } from './sync-t0170';
import { provedoresSyncTrajeto } from './sync-trajeto';
import { rotasDeRastreamento } from './rastreamento-bko';
import { consultaTrajetoDoDia, rotasDeTrajeto } from './trajeto-consulta';
import { rotasDeTarefas } from './tarefas';
import { rotasDeRotasEVisitas } from './rotas';
import { rotasDeCriarRotaEBase } from './rotas-criar';
import { rotasDeUsuarios } from './usuarios';
import { rotasDeCep } from './cep';
import { rotasDeIbge } from './ibge';
import { rotasDeVinculoErp } from './vinculo-erp';
import { rotasDePerfisV2 } from './perfis-v2';
import { provedoresSyncCore } from './sync';
import { usuariosVisiveisDoUsuario } from './usuarios-visiveis';
import { rotasDeCarteiraMovimentos } from './carteira-movimentos';
import { rotasDeUsuarioAcesso } from './usuario-acesso';
import { consultaHierarquiaDoUsuario } from './hierarquia-superior';

const CINCO_MINUTOS = 5 * 60_000;
/** Chave do limite por e-mail (login, trocar e esqueci): a mesma forma do índice único. */
const chaveDoEmail = (e: { corpo: unknown }): string => normalizarEmail(String((e.corpo as { email?: unknown } | null)?.email ?? ''));

/** Segredo do portal (ADR 0031: o único), lido do ambiente a cada uso; sem ele as rotas `plataforma/auth/*` respondem 503. */
const depsPlataformaDoAmbiente: DepsSuperAdmin = {
  segredo: () => process.env.MACUXI_JWT_SEGREDO_PLATAFORMA,
};

export function criarModuloApiCore(deps: DepsAutenticacao, plataforma: DepsSuperAdmin = depsPlataformaDoAmbiente): ModuloApi {
  const auth = criarAutenticacao(deps);
  const sa = criarSuperAdmin(plataforma);
  return definirModuloApi({
    manifesto: manifest,
    guardaArquivo: guardaArquivoDocumento,
    rotas: [...rotasDeFilialDoProprioUsuario, ...rotasDeMeuPerfil, ...rotasDeLicencas, ...rotasDeNovidadesApps, ...rotasDeAppAtualizacao, ...rotasDeUsuarioAcesso, ...rotasDeUsuarios, ...rotasDeCep, ...rotasDeIbge, ...rotasDeVinculoErp, ...rotasDePerfisV2, ...rotasDeClientes, ...rotasDeCarteiraMovimentos, ...rotasDeClienteCadastro, ...rotasDePreCadastroBko, ...rotasDeParametrosCamposObrigatorios, ...rotasDeDispositivos, ...rotasDeRotasEVisitas, ...rotasDeCriarRotaEBase, ...rotasDeMetas, ...rotasDeInicio, ...rotasDeInicioBko, ...rotasDeParametrosHorarioCarga, ...rotasDeProdutos, ...rotasDeMedidas, ...rotasDeFiliais, ...rotasDeFotosPdv, ...rotasDeCliente360V2, ...rotasDeCarteiraDoCliente, ...rotasDePromotorPedidos, ...rotasDeParametrosInicio, ...rotasDeParametrosAlertas, ...rotasDeParametrosJornada, ...rotasDeParametrosCurvaAbc, ...rotasDeFarol, ...rotasDePlanoRv, ...rotasDePendenciaCheckout, ...rotasDeNotificacoes, ...rotasDeNotificacoesBko, ...rotasDeTarefas, ...rotasDeFrases, ...rotasDeAvatar, ...rotasDeMetasProdutividade, ...rotasDePerformance, ...rotasDeTrajeto, ...rotasDeRastreamento],
    sync: [...provedoresSyncCore, ...provedoresDeNotificacao, ...provedoresSyncT0170, ...provedoresSyncTrajeto],
    consumidores: [consumidorPushNotificacao, ...consumidoresDePedido, consumidorBaixaPorResposta, consumidorMetaDefinida, ...consumidoresDoErp],
    // ADR 0022: varredura do alerta de pendência de etapa do checkout (RN-CORE-12); período múltiplo de 15 min (RN-CORE-23).
    tarefas: [definirTarefa({ nome: 'alerta_pendencia_checkout', cadaMin: 60, executar: (ctx) => alertarPendenciasVencidas(ctx) })],
    consultas: [consultaCadastroResumo, consultaCadastroCliente, consultaFinanceiroCliente, consultaMedidas, consultaFiliais, consultaFiliaisDoUsuario, consultaPromotorVePedidos, consultaUsuariosResumo, consultaCalendarioMetas, consultaProdutosPorSku, consultaProdutividadeEquipe, consultaCredencialConferir, consultaUsuariosComAcao, consultaTrajetoDoDia, consultaClientesPreCadastroSemErp, consultaHierarquiaDoUsuario],
    // T-0180 (ADR 0059 §5): último contato do aparelho, chamado pela API depois do novidades e do push (melhor esforço)
    contatoDoAparelho: registrarContatoDoAparelho,
    rotasPublicas: [
      // T-0219 (ADR 0086, RN-CORE-67): link fixo do APK, sem login nem tenant; 302 para a URL assinada ou a loja
      rotaLinkFixoApp,
      {
        metodo: 'POST', caminho: 'auth/entrar', conexao: 'app+portal',
        cookieSessao: { papel: 'emitir', validadeSegundos: REFRESH_DIAS * 86_400 },
        limite: { max: 10, janelaMs: CINCO_MINUTOS },
        corpo: EntrarRequestSchema,
        executar: (ctx) => entrarWeb(ctx, auth, sa),
      },
      {
        metodo: 'POST',
        caminho: 'auth/login',
        // T-0117 (ADR 0038): no modo cookie do BKO a plataforma troca o refresh_token do corpo por cookie httpOnly; o app segue com o corpo.
        cookieSessao: { papel: 'emitir', validadeSegundos: REFRESH_DIAS * 86_400 },
        // Teto geral contra abuso (conta tudo, inclusive acertos), folgado: atrás de túnel vários aparelhos dividem o IP.
        // O limite de FALHAS (10/5 min por IP + e-mail) está em `limite-login.ts` (T-0026).
        limite: { max: 300, janelaMs: CINCO_MINUTOS, chave: chaveDoEmail },
        corpo: LoginSenhaRequestSchema,
        executar: (ctx) => auth.login(ctx),
      },
      {
        metodo: 'POST',
        caminho: 'auth/refresh',
        // T-0117 (ADR 0038): no modo cookie do BKO a plataforma troca o refresh_token do corpo por cookie httpOnly; o app segue com o corpo.
        cookieSessao: { papel: 'renovar', validadeSegundos: REFRESH_DIAS * 86_400 },
        limite: { max: 30, janelaMs: CINCO_MINUTOS, chave: (e) => (e.corpo as { refresh_token?: string } | null)?.refresh_token?.slice(0, 36) ?? '' },
        corpo: RefreshRequestSchema,
        executar: (ctx) => auth.refresh(ctx),
      },
      // RN-CORE-82 (ADR 0079 D5): o "Continuar" do aviso "Sua sessão vai expirar" no BKO; lê o acesso no `Authorization`, conta como uso na hora
      {
        metodo: 'POST',
        caminho: 'auth/continuar',
        limite: { max: 30, janelaMs: CINCO_MINUTOS },
        executar: (ctx) => auth.continuar(ctx),
      },
      {
        metodo: 'POST',
        caminho: 'auth/logout',
        // T-0117 (ADR 0038): no modo cookie do BKO a plataforma troca o refresh_token do corpo por cookie httpOnly; o app segue com o corpo.
        cookieSessao: { papel: 'encerrar' },
        status: 200,
        limite: { max: 30, janelaMs: CINCO_MINUTOS, chave: (e) => (e.corpo as { refresh_token?: string } | null)?.refresh_token?.slice(0, 36) ?? '' },
        corpo: LogoutRequestSchema,
        executar: (ctx) => auth.logout(ctx),
      },
      // T-0094 + 0149: "Crie sua senha" e recuperação unificada (usuário de tenant e super_admin)
      {
        metodo: 'POST',
        caminho: 'auth/senha/trocar',
        conexao: 'app+portal',
        // T-0117 (ADR 0038): no modo cookie do BKO a plataforma troca o refresh_token do corpo por cookie httpOnly; o app segue com o corpo.
        cookieSessao: { papel: 'emitir', validadeSegundos: REFRESH_DIAS * 86_400 },
        limite: { max: 60, janelaMs: CINCO_MINUTOS, chave: chaveDoEmail },
        corpo: TrocarSenhaRequestSchema,
        executar: (ctx) => auth.trocarSenha(ctx, sa),
      },
      {
        metodo: 'POST',
        caminho: 'auth/senha/esqueci/consultar',
        conexao: 'app+portal',
        status: 200,
        limite: { max: 30, janelaMs: CINCO_MINUTOS, chave: chaveDoEmail },
        corpo: ConsultarEsqueciSenhaRequestSchema,
        executar: (ctx) => auth.consultarEsqueciSenha(ctx, sa),
      },
      {
        metodo: 'POST',
        caminho: 'auth/senha/esqueci',
        conexao: 'app+portal',
        status: 202,
        limite: { max: 60, janelaMs: CINCO_MINUTOS, chave: chaveDoEmail },
        corpo: EsqueciSenhaRequestSchema,
        executar: (ctx) => auth.esqueciSenha(ctx, sa),
      },
      // T-0093 / ADR 0031: entrada no portal só com e-mail e senha (limite por IP: 10/5 min no login, 30/5 min na escolha da empresa)
      { metodo: 'POST', caminho: 'plataforma/auth/login', conexao: 'portal', limite: { max: 10, janelaMs: CINCO_MINUTOS }, corpo: LoginPortalSchema, executar: (ctx) => sa.login(ctx) },
      { metodo: 'POST', caminho: 'plataforma/auth/empresa', conexao: 'portal', limite: { max: 30, janelaMs: CINCO_MINUTOS }, corpo: EscolherEmpresaPortalSchema, executar: (ctx) => sa.escolherEmpresa(ctx) },
      { metodo: 'POST', caminho: 'plataforma/auth/renovar', conexao: 'portal', limite: { max: 10, janelaMs: CINCO_MINUTOS }, executar: (ctx) => sa.renovar(ctx) },
      // RN-CORE-82 (ADR 0079 D5): o "Continuar" do aviso "Sua sessão vai expirar" no portal; conta como uso e devolve o token novo
      { metodo: 'POST', caminho: 'plataforma/auth/continuar', conexao: 'portal', limite: { max: 30, janelaMs: CINCO_MINUTOS }, executar: (ctx) => sa.continuar(ctx) },
      // ADR 0075: troca da própria senha pela sessão do portal
      { metodo: 'POST', caminho: 'plataforma/auth/senha', conexao: 'portal', status: 204, limite: { max: 10, janelaMs: CINCO_MINUTOS }, corpo: TrocarSenhaPortalSchema, executar: (ctx) => sa.trocarSenha(ctx) },
      { metodo: 'POST', caminho: 'plataforma/auth/sair', conexao: 'portal', status: 204, limite: { max: 10, janelaMs: CINCO_MINUTOS }, executar: (ctx) => sa.sair(ctx) },
    ],
    servicos: {
      autenticar: (cabecalhos, banco) => auth.autenticar(cabecalhos, banco),
      carteira: (usuario, banco, opcoes) => carteiraDoUsuario(usuario, banco, opcoes),
      usuariosVisiveis: (usuario, banco) => usuariosVisiveisDoUsuario(usuario, banco),
      autenticarPortal: (cabecalhos, banco) => sa.autenticarPortal(cabecalhos, banco),
    },
  });
}

/** Instância de produção: o segredo vem do ambiente a cada uso. */
export const moduloApi = criarModuloApiCore({ segredo: () => process.env.MACUXI_JWT_SEGREDO });
export default moduloApi;

export { criarAutenticacao } from './autenticacao';
export type { Autenticacao } from './autenticacao';
/** T-0083 (RN-CORE-31): política do admin inicial, lida pelo comando `pnpm tenant:criar` (a fronteira não deixa o shell importar o domain). */
export { normalizarEmail, validarSenhaInicial } from '../domain/usuarios';
export { bloqueioPorTentativas } from '../domain/auth';
/** 423 único do portal por tentativas (RN-CORE-31); lança `ErroHttpModulo` do platform-sdk. */
export { exigirChaveLivre } from './bloqueio-portal';
export { gerarSenhaTemporaria } from '../domain/acesso-senha';
// Leitores puros de CEP (RN-CORE-75): a consulta de CNPJ da API completa o endereço da Receita pelo CEP (T-0213); a API só importa `/api` e `/contracts` do Core.
export { cepDaBrasilApi, cepDoViaCep } from '../domain/cep';
/** T-0219 (RN-CORE-67, PS3): a subida da API e a CLI conferem o destino do link fixo do app (a fronteira não deixa o `apps/api` importar o domain). */
export { destinoDoLinkFixo } from '../domain/link-fixo-app';
