/**
 * Login, troca de senha, "Esqueci a senha", refresh, logout e autenticação do token (RF-CORE-01; ADR 0006; T-0094, ADR 0032).
 * Orquestra o domínio (`domain/auth.ts`, `domain/acesso-senha.ts`), o repositório e as primitivas de segurança. Regras:
 * - e-mail inexistente, empresa encerrada ou senha errada: MESMA resposta e o mesmo tempo (`gastarTempoDeSenha`); sempre DUAS conferências
 *   argon2id (a senha atual e a temporária), para o tempo não revelar se há "Esqueci a senha" pendente nem se o e-mail existe;
 * - a empresa vem do e-mail (`plataforma.tenant_por_email`, ADR 0078); nome/fuso do tenant só depois da senha validada;
 * - empresa suspensa: 401 com a senha errada; só com a senha certa vem 403 EMPRESA_SUSPENSA (sem sessão e sem `ultimo_login_em`);
 * - falha de senha é gravada e SÓ DEPOIS o erro é lançado (lançar dentro da transação desfaria a contagem);
 * - bloqueio (admin, tentativas, inativo, aparelho), perfil fora do app (RN-CORE-33), senha vencida e senha a trocar só são
 *   revelados a quem acertou a senha; nenhum deles abre sessão nem grava `ultimo_login_em`;
 * - "Esqueci a senha" responde sempre 202 {} e grava uma senha temporária PARALELA (P6): a atual continua valendo;
 * - toda troca de senha sobe a `sessao_versao` (o token de acesso cai na próxima requisição) e revoga os refresh;
 * - refresh rotativo: reuso de refresh já trocado revoga a família inteira;
 * - RN-CORE-82 (ADR 0079; T-0211): só a sessão do BKO (login com `app: 'web'`, canal `web`) expira por inatividade (60 min) e por
 *   teto (12 h). Tanto BKO quanto app levam `fid` (a família) para revogação imediata no logout (RF-CORE-01); `autenticar` e `refresh`
 *   aplicam `avaliarUsoDaSessao` apenas no canal `web`, o uso é marcado só com `x-macuxi-uso: 1` (no máximo 1x/min) e o refresh nunca
 *   conta como uso. Campo e Gestão (canal `app`) seguem isentos de expiração por inatividade e teto.
 * - nada de e-mail, senha ou token em log, auditoria ou evento.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import {
  mensagemPerfilForaDoApp,
  pediuUso,
  type AcessoBanco,
  type ClienteBanco,
  type ContextoPublico,
  type ExpiracoesSessao,
  type Perfil,
  type UsuarioAutenticado,
} from '@macuxi/platform-sdk';
import {
  CODIGO_DISPOSITIVO_BLOQUEADO,
  CODIGOS_AUTH,
  MENSAGEM_APARELHO_BLOQUEADO,
  MENSAGEM_BLOQUEADO_ADMIN,
  MENSAGEM_CREDENCIAIS,
  MENSAGEM_EMPRESA_SUSPENSA,
  MENSAGEM_SESSAO,
  mensagemBloqueioPorTentativas,
  mensagemMuitasTentativas,
  MENSAGEM_SENHA_A_TROCAR,
  MENSAGEM_SENHA_VENCIDA,
  validarDataNascimentoIso,
  type ConsultarEsqueciSenhaRequest,
  type ConsultarEsqueciSenhaResposta,
  type EsqueciSenhaRequest,
  type LoginSenhaRequest,
  type LogoutRequestSchema,
  type RefreshRequest,
  type RefreshResposta,
  type SessaoAtividade,
  type SessaoPortal,
  type SessaoResposta,
  type TrocarSenhaRequest,
} from '../contracts';
import { ZodError, type z } from 'zod';
import {
  SENHA_TEMPORARIA_HORAS,
  avaliarBloqueioRecuperacao,
  avaliarSenhaDoLogin,
  decidirAposSenhaCerta,
  decidirEntradaPorEmail,
  decidirModoConsultaRecuperacao,
  normalizarEmail,
  estadoDoLoginComAcesso,
  minutosRestantesDoBloqueio,
  estadoDoRefresh,
  expiracaoDoAcesso,
  expiracaoDoRefresh,
  gerarSenhaTemporaria,
  registrarFalhaDeLogin,
  registrarFalhaRecuperacao,
  validadeDaSenhaTemporaria,
  validarEmailRecuperacao,
  validarSenhaNova,
  SEGUNDOS_DO_ACESSO,
  type MotivoDaTroca,
  type RecusaSenhaNova,
  podeUsarApp,
  avaliarUsoDaSessao,
  expiracoesDaSessao,
  tetoDaSessaoWebHoras,
} from '../domain';
import { erroDeFimDeSessao, type FimDaSessao } from './fim-de-sessao';
import { auditar } from './auditoria';
import { appsDosPerfis, emailDisponivel, empresaDoTenant, enviarEmail } from './email';
import { erroHttp } from './erros';
import { perfisDoUsuarioNoLogin } from './perfis-do-usuario';
import { filiaisDoUsuario } from './filiais-usuario';
import { gestorImediatoDoUsuario } from './gestor-imediato';
import { chaveDeLogin, criarLimiteDeFalhas, type LimiteDeFalhas } from './limite-login';
import { fabricaSql, type FabricaRepositorios, type RepositorioTenant, type SessaoWebDaFamilia, type TenantExibicao, type UsuarioLogin } from './repositorio';
import { assinarAcesso, exigirSegredo, gastarTempoDeSenha, hashSenha, lerRefresh, novoRefresh, SegredoInvalido, tokenDoCabecalho, verificarJwtAcesso, verificarSenha } from './seguranca';
import type { SuperAdmin } from './super-admin';

/** Conferência e hash de senha (injetáveis nos testes para contar as conferências e baratear o argon2). */
export interface ServicoDeSenhas {
  verificar(senha: string, phc: string): Promise<boolean>;
  gastar(senha: string): Promise<void>;
  hash(senha: string): Promise<string>;
}

const senhasReais: ServicoDeSenhas = { verificar: verificarSenha, gastar: gastarTempoDeSenha, hash: (s) => hashSenha(s) };

export interface DepsAutenticacao {
  /** Segredo do JWT (lido a cada uso: `MACUXI_JWT_SEGREDO`). */
  segredo(): string | undefined;
  repos?: FabricaRepositorios;
  /** Limite de falhas de login (T-0026); padrão: 10 falhas / 5 min por IP + e-mail. Testes injetam o seu. */
  limiteLogin?: LimiteDeFalhas;
  /** T-0209: teto de FALHAS só por IP (100 / 5 min), contra password spraying com e-mails diferentes. */
  limiteLoginIp?: LimiteDeFalhas;
  /** "Esqueci a senha" (T-0094): pedidos por IP (padrão 5 / 15 min) e por e-mail (padrão 3 / 1 h). Cada pedido conta. */
  limiteEsqueciIp?: LimiteDeFalhas;
  limiteEsqueciChave?: LimiteDeFalhas;
  senhas?: ServicoDeSenhas;
  /** Bytes aleatórios seguros para a senha temporária (padrão `crypto.randomBytes`). */
  aleatorio?: (n: number) => Uint8Array;
}

const MENSAGEM_MUITOS_PEDIDOS = 'Muitos pedidos de senha. Aguarde alguns minutos e tente de novo.';
/** Entre dois "Esqueci a senha" do mesmo usuário (no banco): não gera outra senha nem manda outro e-mail. */
const INTERVALO_ESQUECI_MS = 15 * 60_000;
/** 2A-07: máximo de sessões (famílias) simultâneas ativas por usuário; excedendo, a mais antiga é revogada. */
export const LIMITE_SESSOES_SIMULTANEAS = 5;

/** `expira_*`: só no canal `web` (ADR 0079 D5); ausentes no app. */
type Sessao = Omit<SessaoResposta, 'tenant'> & Partial<ExpiracoesSessao>;
type RefreshComExpiracoes = RefreshResposta & Partial<ExpiracoesSessao>;
/** Início e último uso da sessão do BKO que a linha nova da família herda (ADR 0079 D3). */
interface UsoWeb {
  iniciadaEm: Date;
  ultimoUsoEm: Date;
}
type SenhaLiberada = { tipo: 'ok' } | { tipo: 'trocar'; usada: 'atual' | 'temporaria'; motivo: MotivoDaTroca; expiraEm: Date | null };

/** Motivos internos da falha de login (só na auditoria e no log; a resposta ao app não muda). */
type MotivoFalhaLogin = 'email_nao_encontrado' | 'senha_nao_confere' | 'bloqueio_tentativas' | 'bloqueio_admin' | 'aparelho_bloqueado' | 'perfil_fora_do_app' | 'senha_vencida' | 'empresa_sem_dados' | 'empresa_suspensa';

type ResultadoLogin =
  | { tipo: 'ok'; sessao: Sessao; tenantId: string }
  | { tipo: 'credenciais' }
  /** ADR 0078, D3: só com a senha certa; sem sessão. */
  | { tipo: 'empresa_suspensa' }
  /** RN-CORE-01: `minutos` presente = bloqueio por tentativas; ausente = administrador ou inativo. */
  | { tipo: 'bloqueado'; minutos?: number }
  /** RN-CORE-15: aparelho bloqueado (vale para o tenant inteiro); só chega aqui quem acertou a senha. */
  | { tipo: 'aparelho' }
  /** RN-CORE-33: perfil não usa este app. */
  | { tipo: 'fora_do_app'; mensagem: string }
  | { tipo: 'vencida' }
  | { tipo: 'trocar'; motivo: MotivoDaTroca; expiraEm: Date | null }
  /** Só na troca: a senha nova não serve (RN-CORE-32/34). */
  | { tipo: 'senha_nova'; recusa: RecusaSenhaNova };

export function criarAutenticacao(deps: DepsAutenticacao) {
  const repos = deps.repos ?? fabricaSql;
  const limiteLogin = deps.limiteLogin ?? criarLimiteDeFalhas();
  const limiteLoginIp = deps.limiteLoginIp ?? criarLimiteDeFalhas(100, 5 * 60_000);
  const limiteEsqueciIp = deps.limiteEsqueciIp ?? criarLimiteDeFalhas(5, 15 * 60_000);
  const limiteEsqueciChave = deps.limiteEsqueciChave ?? criarLimiteDeFalhas(3, 60 * 60_000);
  const senhas = deps.senhas ?? senhasReais;
  const aleatorio = deps.aleatorio ?? ((n: number) => randomBytes(n));
  const segredo = (): string => {
    try {
      return exigirSegredo(deps.segredo());
    } catch (e) {
      if (e instanceof SegredoInvalido) throw erroHttp(503, 'AUTENTICACAO_INDISPONIVEL', 'O login está indisponível no momento. Avise o suporte.');
      throw e;
    }
  };

  /** `usuario` da sessão (login e troca de senha): identidade, filiais e gestor imediato. */
  const usuarioDaSessao = async (db: ClienteBanco, u: { id: string; nome: string; nome_curto: string | null; email: string; perfil: Perfil }) => ({
    id: u.id,
    nome: u.nome,
    nome_curto: u.nome_curto,
    email: u.email,
    perfil: u.perfil,
    ...(await filiaisDoUsuario(db, u.id)),
    ...(await gestorImediatoDoUsuario(db, u.id)),
  });

  /** `web` presente = sessão do BKO (canal `web`, `expira_*` na resposta); ausente = app (sem inatividade/teto, ADR 0079 D6). Ambos levam `fid` no JWT para revogação imediata no logout. */
  const emitir = async (r: RepositorioTenant, tenantId: string, u: { id: string; perfil: Perfil }, familiaId: string, dispositivoId: string | null, agora: Date, sessaoVersao: number, web?: UsoWeb) => {
    const refresh = novoRefresh(tenantId);
    await r.criarSessao({
      id: randomUUID(),
      usuario_id: u.id,
      familia_id: familiaId,
      token_hash: refresh.hash,
      dispositivo_id: dispositivoId,
      expira_em: expiracaoDoRefresh(agora),
      ...(web ? { canal: 'web' as const, iniciada_em: web.iniciadaEm, ultimo_uso_em: web.ultimoUsoEm } : {}),
    });
    const access = assinarAcesso({ sub: u.id, tid: tenantId, perfil: u.perfil, did: dispositivoId, sv: sessaoVersao, fid: familiaId }, agora, expiracaoDoAcesso(agora), segredo());
    return {
      access_token: access,
      token_type: 'Bearer' as const,
      expires_in: SEGUNDOS_DO_ACESSO,
      refresh_token: refresh.token,
      ...(web ? expiracoesDaSessao({ ...web, tetoHoras: tetoDaSessaoWebHoras('bko') }) : {}),
    };
  };
  /** Login e "Crie sua senha" com `app: 'web'` abrem a família no canal `web` (início = último uso = agora). */
  const usoDoLogin = (app: LoginSenhaRequest['app'], agora: Date): UsoWeb | undefined => (app === 'web' ? { iniciadaEm: agora, ultimoUsoEm: agora } : undefined);

  /** Sempre uma conferência por senha possível (atual e temporária); a que não existe gasta o mesmo tempo. */
  const conferir = async (senha: string, phc: string | null): Promise<boolean> => {
    if (phc) return senhas.verificar(senha, phc);
    await senhas.gastar(senha);
    return false;
  };

  interface EntradaDeSenha {
    email: string;
    senha: string;
    app: LoginSenhaRequest['app'];
    dispositivo_id: string | undefined;
    dispositivo_nome: string | undefined;
  }

  /**
   * RN-CORE-34 (RN-AUD-01): a falha de login entra na auditoria do tenant com o motivo interno e o usuário (quando há), na
   * mesma transação. Nunca a senha, o hash, o e-mail digitado ou o IP.
   */
  async function auditarFalha(db: ClienteBanco, ctx: ContextoPublico<unknown>, usuarioId: string | null, motivo: MotivoFalhaLogin): Promise<void> {
    await auditar(db, { usuario: { id: usuarioId }, requestId: ctx.requestId }, { acao: 'usuario.login_falha', entidade: 'usuario', entidadeId: usuarioId, antes: null, depois: { motivo } });
  }

  const motivoDoBloqueio = (estado: string): MotivoFalhaLogin => (estado === 'bloqueado_tentativas' ? 'bloqueio_tentativas' : 'bloqueio_admin');

  /** Passos 1 a 8 do desenho §3, compartilhados por `login` e `senha/trocar`. `aoLiberar` roda dentro da transação, com a senha já aceita. */
  async function entrar(
    ctx: ContextoPublico<unknown>,
    e: EntradaDeSenha,
    aoLiberar: (r: RepositorioTenant, u: UsuarioLogin, senha: SenhaLiberada, db: ClienteBanco, tenantId: string, agora: Date) => Promise<ResultadoLogin>,
    prioridadePlataforma?: () => Promise<boolean>,
  ): Promise<{ resultado: ResultadoLogin; tenantId: string }> {
    segredo(); // sem segredo configurado: 503 antes de qualquer consulta
    const { banco, agora } = ctx;
    const email = normalizarEmail(e.email);
    // T-0026: só FALHAS contam (entrada certa não consome); chave por IP real + e-mail (a empresa vem do e-mail, ADR 0078)
    const chave = chaveDeLogin(ctx.ip, email);
    const registrarFalhaNosLimites = (t: Date): void => {
      limiteLogin.registrarFalha(chave, t);
      limiteLoginIp.registrarFalha(ctx.ip, t);
    };
    const espera = Math.max(limiteLogin.bloqueadoPor(chave, agora()), limiteLoginIp.bloqueadoPor(ctx.ip, agora()));
    if (!prioridadePlataforma && espera > 0) {
      ctx.log.warn({ motivo: 'bloqueio_por_ip' }, 'login recusado');
      throw erroHttp(429, CODIGOS_AUTH.muitasTentativas, mensagemMuitasTentativas(espera), { retry_after_s: espera });
    }
    const publico = repos.publico(banco);
    const tenant = await publico.tenantPorEmail(email);
    if (!tenant || decidirEntradaPorEmail(tenant) === 'credenciais_sem_usuario') {
      // sem empresa para o e-mail (ou encerrada) não há tenant para a auditoria: só o motivo no log (nunca e-mail, senha ou IP)
      await conferir(e.senha, null);
      await conferir(e.senha, null);
      if (!prioridadePlataforma || !(await prioridadePlataforma())) {
        ctx.log.warn({ motivo: tenant ? 'empresa_inativa' : 'empresa_nao_encontrada' }, 'login recusado');
        if (!prioridadePlataforma) registrarFalhaNosLimites(agora());
      }
      throw erroHttp(401, CODIGOS_AUTH.credenciais, MENSAGEM_CREDENCIAIS);
    }
    const agoraData = agora();

    const resultado = await banco.comTenant<ResultadoLogin>(tenant.id, async (db) => {
      const r = repos.doTenant(db);
      const u = await r.usuarioPorEmail(email);
      // duas conferências SEMPRE, exista ou não o usuário/a temporária (o tempo não vira oráculo)
      const certaAtual = await conferir(e.senha, u?.senha_hash ?? null);
      const certaTemporaria = await conferir(e.senha, u?.senha_temporaria_hash ?? null);
      // A conferência dupla termina antes de decidir. O ramo perdedor não altera a conta do tenant.
      if (prioridadePlataforma && await prioridadePlataforma()) return { tipo: 'credenciais' };
      if (!u) {
        await auditarFalha(db, ctx, null, 'email_nao_encontrado');
        return { tipo: 'credenciais' };
      }
      // RN-CORE-85: sem acesso é recusado como o inativo (mesma resposta; nada novo revelado)
      const estado = estadoDoLoginComAcesso({ ativo: u.ativo, acessaSistema: u.acessa_sistema !== false, bloqueadoEm: u.bloqueado_em, bloqueioAte: u.bloqueio_ate, agora: agoraData });
      const senha = avaliarSenhaDoLogin({
        certaAtual,
        certaTemporaria,
        trocarSenha: u.trocar_senha,
        senhaExpiraEm: u.senha_expira_em,
        temporariaExpiraEm: u.senha_temporaria_expira_em,
        ultimoLoginEm: u.ultimo_login_em,
        agora: agoraData,
      });
      if (senha.tipo === 'errada') {
        // só conta tentativa de quem pode tentar; bloqueado não estende o bloqueio nem revela o estado
        if (!prioridadePlataforma && estado === 'ok') {
          const c = registrarFalhaDeLogin({ falhas: u.tentativas_falhas, bloqueioAte: u.bloqueio_ate }, agoraData);
          await r.gravarTentativas(u.id, c.falhas, c.bloqueioAte);
        }
        await auditarFalha(db, ctx, u.id, estado === 'ok' ? 'senha_nao_confere' : motivoDoBloqueio(estado));
        return { tipo: 'credenciais' };
      }
      // daqui em diante só quem acertou uma das senhas
      // ADR 0078, D3: empresa suspensa só se revela a quem acertou a senha, ANTES do bloqueio do usuário; sem sessão e sem `ultimo_login_em`
      if (decidirAposSenhaCerta(tenant.status, true) === 'empresa_suspensa' || !(await r.tenantAtivo())) {
        await auditarFalha(db, ctx, u.id, 'empresa_suspensa');
        return { tipo: 'empresa_suspensa' };
      }
      if (estado !== 'ok') {
        await auditarFalha(db, ctx, u.id, motivoDoBloqueio(estado));
        return estado === 'bloqueado_tentativas' && u.bloqueio_ate ? { tipo: 'bloqueado', minutos: minutosRestantesDoBloqueio(u.bloqueio_ate, agoraData) } : { tipo: 'bloqueado' };
      }
      if (e.dispositivo_id && (await r.dispositivoBloqueado(e.dispositivo_id))) {
        await auditarFalha(db, ctx, u.id, 'aparelho_bloqueado');
        return { tipo: 'aparelho' };
      }
      // RN-CORE-33: perfil que não usa o app; sem sessão
      if (e.app) {
        const perfisDoLogin = await perfisDoUsuarioNoLogin(db, u.id, u.perfil);
        if (!podeUsarApp(perfisDoLogin, e.app)) {
          // T-0111: a mensagem fala do perfil real que fecha o app (não só do principal)
          await auditarFalha(db, ctx, u.id, 'perfil_fora_do_app');
          const quemFecha = perfisDoLogin.find((p) => !podeUsarApp([p], e.app!));
          return { tipo: 'fora_do_app', mensagem: mensagemPerfilForaDoApp(quemFecha?.base ?? u.perfil, e.app) ?? 'Este perfil não usa este aplicativo.' };
        }
      }
      if (senha.tipo === 'vencida') {
        await auditarFalha(db, ctx, u.id, 'senha_vencida');
        return { tipo: 'vencida' };
      }
      return aoLiberar(r, u, senha, db, tenant.id, agoraData);
    });

    if (!prioridadePlataforma) {
      if (resultado.tipo === 'credenciais') registrarFalhaNosLimites(agoraData);
      else limiteLogin.zerar(chave);
    }
    return { resultado, tenantId: tenant.id };
  }

  /** Erros comuns do login e da troca (a ordem do desenho §3). Devolve a sessão se for `ok`. */
  function lancarOuSessao(resultado: ResultadoLogin): { sessao: Sessao; tenantId: string } {
    switch (resultado.tipo) {
      case 'ok':
        return { sessao: resultado.sessao, tenantId: resultado.tenantId };
      case 'credenciais':
        throw erroHttp(401, CODIGOS_AUTH.credenciais, MENSAGEM_CREDENCIAIS);
      case 'empresa_suspensa':
        throw erroHttp(403, CODIGOS_AUTH.empresaSuspensa, MENSAGEM_EMPRESA_SUSPENSA);
      case 'bloqueado': {
        // RN-CORE-01: mesmo código nos dois bloqueios (o APK em uso segue funcionando); o de tentativas traz o tempo
        const { minutos } = resultado;
        if (minutos === undefined) throw erroHttp(423, CODIGOS_AUTH.bloqueado, MENSAGEM_BLOQUEADO_ADMIN);
        throw erroHttp(423, CODIGOS_AUTH.bloqueado, mensagemBloqueioPorTentativas(minutos), { minutos_restantes: minutos });
      }
      case 'aparelho':
        throw erroHttp(423, CODIGO_DISPOSITIVO_BLOQUEADO, MENSAGEM_APARELHO_BLOQUEADO);
      case 'fora_do_app':
        throw erroHttp(403, CODIGOS_AUTH.perfilForaDoApp, resultado.mensagem);
      case 'vencida':
        throw erroHttp(410, CODIGOS_AUTH.senhaVencida, MENSAGEM_SENHA_VENCIDA);
      case 'trocar':
        throw erroHttp(403, CODIGOS_AUTH.senhaATrocar, MENSAGEM_SENHA_A_TROCAR, { motivo: resultado.motivo, expira_em: resultado.expiraEm ? resultado.expiraEm.toISOString() : null });
      case 'senha_nova':
        throw new Error('senha_nova é tratada pela troca antes deste ponto');
    }
  }

  async function comDadosDoTenant(ctx: ContextoPublico<unknown>, tenantId: string, sessao: Sessao, lido?: TenantExibicao): Promise<SessaoResposta> {
    // senha validada: agora sim os dados da empresa (a troca de senha já os leu antes de gravar)
    const exib = lido ?? (await repos.publico(ctx.banco).tenantParaExibicao(tenantId));
    if (!exib) throw erroHttp(401, CODIGOS_AUTH.credenciais, MENSAGEM_CREDENCIAIS);
    ctx.log.info({ tenant_id: tenantId, usuario_id: sessao.usuario.id }, 'login');
    return { ...sessao, tenant: { id: exib.id, codigo: exib.codigo, nome: exib.nome, fuso: exib.fuso } };
  }

  async function login(ctx: ContextoPublico<LoginSenhaRequest>, prioridadePlataforma?: () => Promise<boolean>): Promise<SessaoResposta> {
    const { senha, email, app, dispositivo_id, dispositivo_nome } = ctx.corpo;
    const { resultado, tenantId } = await entrar(ctx, { email, senha, app, dispositivo_id, dispositivo_nome }, async (r, u, s, db, tid, agoraData) => {
      // senha temporária a trocar: nenhuma sessão, nenhum `ultimo_login_em`; a tela "Crie sua senha" segue
      if (s.tipo === 'trocar') return { tipo: 'trocar', motivo: s.motivo, expiraEm: s.expiraEm };
      await r.registrarLoginOk(u.id, agoraData);
      // entrou com a senha atual: a temporária do "Esqueci" (se havia) deixa de existir
      if (u.senha_temporaria_hash) await r.descartarSenhaTemporaria(u.id);
      if (dispositivo_id) await r.upsertDispositivo(u.id, dispositivo_id, dispositivo_nome ?? null, agoraData);
      await r.revogarSessoesExcedentes(u.id, LIMITE_SESSOES_SIMULTANEAS - 1, agoraData);
      const tokens = await emitir(r, tid, u, randomUUID(), dispositivo_id ?? null, agoraData, u.sessao_versao, usoDoLogin(app, agoraData));
      return { tipo: 'ok', tenantId: tid, sessao: { ...tokens, usuario: await usuarioDaSessao(db, u) } };
    }, prioridadePlataforma);
    const { sessao } = lancarOuSessao(resultado);
    return comDadosDoTenant(ctx, tenantId, sessao);
  }

  /** `POST /v1/auth/senha/trocar` (desenho §4 + 0149): "Crie sua senha" unificado (usuário de tenant ou `super_admin`). */
  async function trocarSenha(
    ctx: ContextoPublico<TrocarSenhaRequest>,
    sa?: Pick<SuperAdmin, 'trocarSenhaTemporaria'>,
  ): Promise<SessaoResposta | { destino: 'plataforma'; sessao: SessaoPortal }> {
    if (ctx.dbPortal && sa) {
      const emailNorm = normalizarEmail(ctx.corpo.email);
      const temContaTenant = (await repos.publico(ctx.banco).tenantPorEmail(emailNorm)) !== null;
      const respostaSa = await sa.trocarSenhaTemporaria(ctx, ctx.dbPortal, { temContaTenant });
      if (respostaSa) return respostaSa;
    }
    const c = ctx.corpo;
    let exibicao: TenantExibicao | undefined;
    const { resultado, tenantId } = await entrar(
      ctx,
      { email: c.email, senha: c.senha_atual, app: c.app, dispositivo_id: c.dispositivo_id, dispositivo_nome: c.dispositivo_nome },
      async (r, u, s, db, tid, agoraData) => {
        const usada = s.tipo === 'ok' ? 'atual' : s.usada;
        const hashUsado = usada === 'atual' ? u.senha_hash : u.senha_temporaria_hash;
        const igual = hashUsado ? await senhas.verificar(c.senha_nova, hashUsado) : false;
        const recusa = validarSenhaNova(c.senha_nova, u.email, igual);
        if (recusa) return { tipo: 'senha_nova', recusa };
        // RN-CORE-34: a troca só é gravada se o login vai dar certo; sem os dados da empresa nada muda (mesma transação,
        // lida pela conexão corrente: um `comTenant` aninhado pediria 2ª conexão ao pool com a linha do usuário já lida)
        const exib = await r.tenantDaSessao();
        if (!exib) {
          await auditarFalha(db, ctx, u.id, 'empresa_sem_dados');
          return { tipo: 'credenciais' };
        }
        exibicao = exib;
        const novoHash = await senhas.hash(c.senha_nova);
        const versao = await r.trocarSenha(u.id, novoHash, agoraData);
        await r.registrarLoginOk(u.id, agoraData);
        if (c.dispositivo_id) await r.upsertDispositivo(u.id, c.dispositivo_id, c.dispositivo_nome ?? null, agoraData);
        const tokens = await emitir(r, tid, u, randomUUID(), c.dispositivo_id ?? null, agoraData, versao, usoDoLogin(c.app, agoraData));
        // RN-AUD-01: só ids e fatos — nunca a senha, o hash, o e-mail ou o nome
        await auditar(db, { usuario: { id: u.id }, requestId: ctx.requestId }, {
          acao: 'usuario.senha_trocar',
          entidade: 'usuario',
          entidadeId: u.id,
          antes: null,
          depois: { motivo: s.tipo === 'ok' ? 'voluntaria' : s.motivo, sessoes_revogadas: true },
        });
        return { tipo: 'ok', tenantId: tid, sessao: { ...tokens, usuario: await usuarioDaSessao(db, u) } };
      },
    );
    if (resultado.tipo === 'senha_nova') {
      const x = resultado.recusa;
      throw erroHttp(422, x.codigo, x.mensagem, x.codigo === 'RN-CORE-32' ? { faltas: x.faltas } : undefined);
    }
    const { sessao } = lancarOuSessao(resultado);
    return comDadosDoTenant(ctx, tenantId, sessao, exibicao);
  }

  const MENSAGEM_DADOS_RECUPERACAO_INVALIDOS = 'Os dados informados não conferem. Confira e tente novamente.';

  /**
   * 0149 Passo 1 (`POST /v1/auth/senha/esqueci/consultar`): retorna `confirmar_email` (com `email_mascarado`)
   * se já houver e-mail de recuperação cadastrado, `cadastrar_recuperacao` se não houver, ou `confirmar_email`
   * com `email_mascarado: null` se a conta não existir (anti-enumeração).
   */
  async function consultarEsqueciSenha(
    ctx: ContextoPublico<ConsultarEsqueciSenhaRequest>,
    sa?: Pick<SuperAdmin, 'consultarRecuperacao'>,
  ): Promise<ConsultarEsqueciSenhaResposta> {
    const agoraData = ctx.agora();
    const email = normalizarEmail(ctx.corpo.email);
    const espera = Math.max(limiteEsqueciIp.bloqueadoPor(ctx.ip, agoraData), limiteEsqueciChave.bloqueadoPor(email, agoraData));
    if (espera > 0) throw erroHttp(429, CODIGOS_AUTH.muitasTentativas, MENSAGEM_MUITOS_PEDIDOS, { retry_after_s: espera });
    limiteEsqueciIp.registrarFalha(ctx.ip, agoraData);

    if (ctx.dbPortal && sa) {
      const contaSa = await sa.consultarRecuperacao(email, ctx.dbPortal);
      if (contaSa) {
        return decidirModoConsultaRecuperacao({
          ativo: contaSa.ativo,
          emailRecuperacao: contaSa.email_recuperacao,
          dataNascimento: contaSa.data_nascimento,
        });
      }
    }

    const publico = repos.publico(ctx.banco);
    const tenant = await publico.tenantPorEmail(email);
    if (!tenant || tenant.status !== 'ativo') {
      return decidirModoConsultaRecuperacao(null);
    }

    return ctx.banco.comTenant(tenant.id, async (db) => {
      const r = repos.doTenant(db);
      const u = await r.usuarioPorEmail(email);
      if (!u || !u.ativo || u.acessa_sistema === false || u.bloqueado_em) {
        return decidirModoConsultaRecuperacao(null);
      }
      return decidirModoConsultaRecuperacao({
        ativo: true,
        emailRecuperacao: u.email_recuperacao ?? null,
        dataNascimento: u.data_nascimento ?? null,
      });
    });
  }

  /**
   * `POST /v1/auth/senha/esqueci` (desenho §5 + 0149):
   * - Sem `email_recuperacao` nem `data_nascimento`: caminho legado (202 {}, respeita bloqueio e destino de recuperação).
   * - Com `email_recuperacao` (Cenário A) ou `data_nascimento` + `email_recuperacao` (Cenário B): fluxo unificado
   *   para usuário de tenant (`core.usuario`) e operador de plataforma (`plataforma.super_admin`), com bloqueio 5/15min.
   */
  async function esqueciSenha(
    ctx: ContextoPublico<EsqueciSenhaRequest>,
    sa?: Pick<SuperAdmin, 'consultarRecuperacao' | 'registrarFalhaRecuperacao' | 'emitirTemporariaRecuperacao'>,
  ): Promise<Record<string, never>> {
    const agoraData = ctx.agora();
    const email = normalizarEmail(ctx.corpo.email);
    const chave = email; // por e-mail (qualquer IP)
    // a recusa por limite é igual para e-mail que existe e que não existe (não vira oráculo)
    const espera = Math.max(limiteEsqueciIp.bloqueadoPor(ctx.ip, agoraData), limiteEsqueciChave.bloqueadoPor(chave, agoraData));
    if (espera > 0) throw erroHttp(429, CODIGOS_AUTH.muitasTentativas, MENSAGEM_MUITOS_PEDIDOS, { retry_after_s: espera });

    if (ctx.corpo.data_nascimento !== undefined && ctx.corpo.email_recuperacao === undefined) {
      throw erroHttp(422, 'VALIDACAO', 'Informe o e-mail pessoal de recuperação.');
    }

    const modoUnificado = ctx.corpo.email_recuperacao !== undefined || ctx.corpo.data_nascimento !== undefined;
    if (!modoUnificado) {
      limiteEsqueciIp.registrarFalha(ctx.ip, agoraData);
      limiteEsqueciChave.registrarFalha(chave, agoraData);

      const temporaria = gerarSenhaTemporaria(aleatorio);
      const hash = await senhas.hash(temporaria); // sempre, mesmo sem usuário: mesmo custo nos dois caminhos

      if (ctx.dbPortal && sa) {
        const contaSa = await sa.consultarRecuperacao(email, ctx.dbPortal);
        if (contaSa && !contaSa.email_recuperacao) {
          return {};
        }
      }

      const publico = repos.publico(ctx.banco);
      const tenant = await publico.tenantPorEmail(email);
      if (!tenant || tenant.status !== 'ativo') return {};

      const resLegado = await ctx.banco.comTenant<{ tipo: 'ok' } | { tipo: 'bloqueado'; retryAfterS: number }>(tenant.id, async (db) => {
        const r = repos.doTenant(db);
        // trava a linha: o 2º pedido (toque duplo) espera o 1º e cai na regra dos 15 min, sem sobrescrever a senha
        const u = await r.usuarioPorEmail(email, { travar: true });
        if (!u || !u.ativo || u.acessa_sistema === false || u.bloqueado_em) return { tipo: 'ok' };
        const bloq = avaliarBloqueioRecuperacao(u.recuperacao_bloqueado_ate ?? null, agoraData);
        if (bloq.bloqueado) return { tipo: 'bloqueado', retryAfterS: bloq.retryAfterS };
        // menos de 15 min da última: não gera outra nem manda outro e-mail (mesma resposta)
        if (u.senha_temporaria_criada_em && agoraData.getTime() - u.senha_temporaria_criada_em.getTime() < INTERVALO_ESQUECI_MS) return { tipo: 'ok' };
        if (!emailDisponivel(ctx)) {
          ctx.log.warn({ tenant_id: tenant.id, usuario_id: u.id }, 'esqueci a senha: e-mail não configurado, nada enviado');
          return { tipo: 'ok' };
        }
        const empresa = await empresaDoTenant(db);
        const criadaEm = agoraData;
        const destino = u.email_recuperacao ?? u.email;
        await r.gravarSenhaTemporaria(u.id, hash, criadaEm, validadeDaSenhaTemporaria(agoraData));
        const envio = await enviarEmail(ctx, db, {
          modelo: 'nova_senha',
          usuario_id: u.id,
          para: destino,
          dados: { nome: u.nome, empresa_nome: empresa.nome, login: u.email, senha: temporaria, validade_horas: SENHA_TEMPORARIA_HORAS, apps: appsDosPerfis(await perfisDoUsuarioNoLogin(db, u.id, u.perfil)), motivo: 'esqueci' },
          chave_idempotencia: `${u.id}:esqueci:${criadaEm.toISOString()}`,
        });
        await auditar(db, { usuario: { id: u.id }, requestId: ctx.requestId }, { acao: 'usuario.senha_esqueci', entidade: 'usuario', entidadeId: u.id, antes: null, depois: { email: envio } });
        return { tipo: 'ok' };
      });
      if (resLegado.tipo === 'bloqueado') {
        throw erroHttp(429, CODIGOS_AUTH.muitasTentativas, MENSAGEM_MUITOS_PEDIDOS, { retry_after_s: resLegado.retryAfterS });
      }
      return {};
    }

    // Fluxo unificado (0149): valida formato dos campos antes de consultar
    const rec = normalizarEmail(ctx.corpo.email_recuperacao ?? '');
    if (!rec) {
      throw erroHttp(422, 'DADOS_RECUPERACAO_INVALIDOS', 'Informe o e-mail pessoal de recuperação.');
    }
    const erroRec = validarEmailRecuperacao(rec, email);
    if (erroRec) {
      throw erroHttp(422, 'DADOS_RECUPERACAO_INVALIDOS', erroRec);
    }
    const dataNascInformada = ctx.corpo.data_nascimento?.trim();
    const cenarioB = dataNascInformada !== undefined;
    if (cenarioB) {
      const erroData = validarDataNascimentoIso(dataNascInformada, agoraData);
      if (erroData) {
        throw erroHttp(422, 'DADOS_RECUPERACAO_INVALIDOS', erroData);
      }
    }

    const temporaria = gerarSenhaTemporaria(aleatorio);
    const hash = await senhas.hash(temporaria);

    // 1) Tenta super_admin via conexão do portal
    if (ctx.dbPortal && sa) {
      const contaSa = await sa.consultarRecuperacao(email, ctx.dbPortal);
      if (contaSa) {
        if (!contaSa.ativo) {
          throw erroHttp(422, 'DADOS_RECUPERACAO_INVALIDOS', MENSAGEM_DADOS_RECUPERACAO_INVALIDOS);
        }
        const bloq = avaliarBloqueioRecuperacao(contaSa.recuperacao_bloqueado_ate, agoraData);
        if (bloq.bloqueado) {
          throw erroHttp(429, CODIGOS_AUTH.muitasTentativas, MENSAGEM_MUITOS_PEDIDOS, { retry_after_s: bloq.retryAfterS });
        }
        const valido = cenarioB
          ? !contaSa.email_recuperacao && contaSa.data_nascimento !== null && contaSa.data_nascimento === dataNascInformada
          : Boolean(contaSa.email_recuperacao && normalizarEmail(contaSa.email_recuperacao) === rec);
        if (!valido) {
          limiteEsqueciIp.registrarFalha(ctx.ip, agoraData);
          const falha = await sa.registrarFalhaRecuperacao(contaSa.id, ctx.dbPortal);
          const apos = avaliarBloqueioRecuperacao(falha?.bloqueado_ate ?? null, agoraData);
          if (apos.bloqueado) {
            throw erroHttp(429, CODIGOS_AUTH.muitasTentativas, MENSAGEM_MUITOS_PEDIDOS, { retry_after_s: apos.retryAfterS });
          }
          throw erroHttp(422, 'DADOS_RECUPERACAO_INVALIDOS', MENSAGEM_DADOS_RECUPERACAO_INVALIDOS);
        }
        if (contaSa.senha_temporaria_criada_em && agoraData.getTime() - contaSa.senha_temporaria_criada_em.getTime() < INTERVALO_ESQUECI_MS) {
          return {};
        }
        if (!emailDisponivel(ctx) || !ctx.email?.enviarDireto) {
          ctx.log.warn({ super_admin_id: contaSa.id }, 'esqueci a senha (super_admin): transporte de e-mail direto não configurado');
          return {};
        }
        const expiraEm = validadeDaSenhaTemporaria(agoraData);
        // Envia SMTP antes de commitar no banco: se SMTP falhar, nada é gravado em plataforma.super_admin.
        await ctx.email.enviarDireto(rec, {
          modelo: 'nova_senha',
          usuario_id: contaSa.id,
          para: rec,
          dados: {
            nome: contaSa.nome,
            empresa_nome: 'Macuxi FDV · Plataforma',
            login: contaSa.email,
            senha: temporaria,
            validade_horas: SENHA_TEMPORARIA_HORAS,
            apps: ['web'],
            motivo: 'esqueci',
          },
          chave_idempotencia: `${contaSa.id}:esqueci:${agoraData.toISOString()}`,
        });
        await sa.emitirTemporariaRecuperacao(contaSa.id, hash, expiraEm, cenarioB ? rec : null, ctx.dbPortal);
        return {};
      }
    }

    // 2) Usuário de tenant (`core.usuario`)
    const publico = repos.publico(ctx.banco);
    const tenant = await publico.tenantPorEmail(email);
    if (!tenant || tenant.status !== 'ativo') {
      limiteEsqueciIp.registrarFalha(ctx.ip, agoraData);
      limiteEsqueciChave.registrarFalha(chave, agoraData);
      throw erroHttp(422, 'DADOS_RECUPERACAO_INVALIDOS', MENSAGEM_DADOS_RECUPERACAO_INVALIDOS);
    }

    type ResultadoRecTenant =
      | { tipo: 'ok' }
      | { tipo: 'invalido' }
      | { tipo: 'bloqueado'; retryAfterS: number };

    const resTenant = await ctx.banco.comTenant<ResultadoRecTenant>(tenant.id, async (db) => {
      const r = repos.doTenant(db);
      const u = await r.usuarioPorEmail(email, { travar: true });
      if (!u || !u.ativo || u.acessa_sistema === false || u.bloqueado_em) return { tipo: 'invalido' };
      const bloq = avaliarBloqueioRecuperacao(u.recuperacao_bloqueado_ate ?? null, agoraData);
      if (bloq.bloqueado) return { tipo: 'bloqueado', retryAfterS: bloq.retryAfterS };

      const valido = cenarioB
        ? !u.email_recuperacao && u.data_nascimento != null && u.data_nascimento === dataNascInformada
        : Boolean(u.email_recuperacao && normalizarEmail(u.email_recuperacao) === rec);

      if (!valido) {
        limiteEsqueciIp.registrarFalha(ctx.ip, agoraData);
        const falha = r.registrarFalhaRecuperacao
          ? await r.registrarFalhaRecuperacao(u.id, agoraData)
          : (() => {
              const prox = registrarFalhaRecuperacao(
                { falhas: u.recuperacao_falhas ?? 0, bloqueadoAte: u.recuperacao_bloqueado_ate ?? null },
                agoraData,
              );
              return { falhas: prox.falhas, bloqueado_ate: prox.bloqueadoAte };
            })();
        if (falha.bloqueado_ate) {
          const apos = avaliarBloqueioRecuperacao(falha.bloqueado_ate, agoraData);
          if (apos.bloqueado) return { tipo: 'bloqueado', retryAfterS: apos.retryAfterS };
        }
        return { tipo: 'invalido' };
      }

      if (u.senha_temporaria_criada_em && agoraData.getTime() - u.senha_temporaria_criada_em.getTime() < INTERVALO_ESQUECI_MS) {
        return { tipo: 'ok' };
      }
      if (!emailDisponivel(ctx)) {
        ctx.log.warn({ tenant_id: tenant.id, usuario_id: u.id }, 'esqueci a senha: e-mail não configurado, nada enviado');
        return { tipo: 'ok' };
      }
      const empresa = await empresaDoTenant(db);
      const criadaEm = agoraData;
      const expiraEm = validadeDaSenhaTemporaria(agoraData);
      if (r.gravarEmailRecuperacaoESenhaTemporaria) {
        await r.gravarEmailRecuperacaoESenhaTemporaria(u.id, hash, criadaEm, expiraEm, cenarioB ? rec : null);
      } else {
        await r.gravarSenhaTemporaria(u.id, hash, criadaEm, expiraEm);
      }
      const envio = await enviarEmail(ctx, db, {
        modelo: 'nova_senha',
        usuario_id: u.id,
        para: rec,
        dados: {
          nome: u.nome,
          empresa_nome: empresa.nome,
          login: u.email,
          senha: temporaria,
          validade_horas: SENHA_TEMPORARIA_HORAS,
          apps: appsDosPerfis(await perfisDoUsuarioNoLogin(db, u.id, u.perfil)),
          motivo: 'esqueci',
        },
        chave_idempotencia: `${u.id}:esqueci:${criadaEm.toISOString()}`,
      });
      await auditar(db, { usuario: { id: u.id }, requestId: ctx.requestId }, {
        acao: 'usuario.senha_esqueci',
        entidade: 'usuario',
        entidadeId: u.id,
        antes: null,
        depois: { email: envio, cadastrou_email_recuperacao: cenarioB },
      });
      return { tipo: 'ok' };
    });

    if (resTenant.tipo === 'bloqueado') {
      throw erroHttp(429, CODIGOS_AUTH.muitasTentativas, MENSAGEM_MUITOS_PEDIDOS, { retry_after_s: resTenant.retryAfterS });
    }
    if (resTenant.tipo === 'invalido') {
      throw erroHttp(422, 'DADOS_RECUPERACAO_INVALIDOS', MENSAGEM_DADOS_RECUPERACAO_INVALIDOS);
    }
    return {};
  }

  type ResultadoRefresh = { tipo: 'ok'; resposta: RefreshComExpiracoes } | { tipo: 'invalido' } | { tipo: 'aparelho' } | { tipo: 'fim'; estado: FimDaSessao };

  async function refresh(ctx: ContextoPublico<RefreshRequest>): Promise<RefreshComExpiracoes> {
    segredo();
    const lido = lerRefresh(ctx.corpo.refresh_token);
    if (!lido) throw erroHttp(401, CODIGOS_AUTH.sessao, MENSAGEM_SESSAO);
    const agoraData = ctx.agora();
    const resultado = await ctx.banco.comTenant<ResultadoRefresh>(lido.tenantId, async (db) => {
      const r = repos.doTenant(db);
      const s = await r.sessaoPorHash(lido.hash);
      if (!s) return { tipo: 'invalido' };
      // RN-PLA-07 / RN-CORE-32 (2A-01): empresa suspensa/inativa/excluída bloqueia renovação imediatamente e revoga a família
      if (!(await r.tenantAtivo())) {
        await r.revogarFamilia(s.familia_id, agoraData);
        return { tipo: 'invalido' };
      }
      const estado = estadoDoRefresh({ expiraEm: s.expira_em, usadoEm: s.usado_em, revogadoEm: s.revogado_em, agora: agoraData });
      if (estado === 'reutilizado') {
        // refresh já trocado reapresentado = cópia/roubo: derruba a família (o erro sai DEPOIS do commit)
        await r.revogarFamilia(s.familia_id, agoraData);
        ctx.log.warn({ tenant_id: lido.tenantId, usuario_id: s.usuario_id }, 'refresh reutilizado: família revogada');
        return { tipo: 'invalido' };
      }
      if (estado !== 'valido') return { tipo: 'invalido' };
      const u = await r.usuarioAtual(s.usuario_id);
      if (!u || !u.ativo || u.acessa_sistema === false || u.bloqueado_em) {
        await r.revogarFamilia(s.familia_id, agoraData);
        return { tipo: 'invalido' };
      }
      // RN-CORE-82 (ADR 0079 D3, D7a): só o canal `web`; confere sem marcar uso (o refresh não conta). Inativa ou no teto: a família acaba
      let web: UsoWeb | undefined;
      if (s.canal === 'web') {
        if (!s.iniciada_em || !s.ultimo_uso_em) return { tipo: 'invalido' };
        // 🟡1: uma marca de uso gravada por "Continuar" concorrente pode estar só na linha que esta rotação consome; vale o maior da família
        const familia = await r.sessaoWebDaFamilia(s.familia_id);
        const ultimo = familia && familia.ultimo_uso_em.getTime() > s.ultimo_uso_em.getTime() ? familia.ultimo_uso_em : s.ultimo_uso_em;
        web = { iniciadaEm: s.iniciada_em, ultimoUsoEm: ultimo };
        const uso = avaliarUsoDaSessao({ ...web, agora: agoraData, tetoHoras: tetoDaSessaoWebHoras('bko'), marcar: 'nunca' });
        if (uso.acao === 'encerrar') {
          await r.revogarFamilia(s.familia_id, agoraData);
          return { tipo: 'fim', estado: uso.fim };
        }
      }
      const dispositivo = ctx.corpo.dispositivo_id ?? s.dispositivo_id;
      if (dispositivo && (await r.dispositivoBloqueado(dispositivo))) {
        // RN-CORE-15: quem tem um refresh válido já se autenticou neste aparelho; só a ele se revela o bloqueio (o app limpa os dados)
        await r.revogarFamilia(s.familia_id, agoraData);
        return { tipo: 'aparelho' };
      }
      await r.marcarSessaoUsada(s.id, agoraData);
      const tokens = await emitir(r, lido.tenantId, u, s.familia_id, s.dispositivo_id, agoraData, u.sessao_versao, web);
      return { tipo: 'ok', resposta: tokens };
    });
    if (resultado.tipo === 'aparelho') throw erroHttp(423, CODIGO_DISPOSITIVO_BLOQUEADO, MENSAGEM_APARELHO_BLOQUEADO);
    if (resultado.tipo === 'fim') {
      throw erroDeFimDeSessao(resultado.estado);
    }
    if (resultado.tipo !== 'ok') throw erroHttp(401, CODIGOS_AUTH.sessao, MENSAGEM_SESSAO);
    return resultado.resposta;
  }

  async function logout(ctx: ContextoPublico<z.infer<typeof LogoutRequestSchema>>): Promise<Record<string, never>> {
    const agoraData = ctx.agora();
    const tokenBearer = tokenDoCabecalho(ctx.cabecalhos?.authorization);
    // T-0117 CK-05 (CSRF): corpo vazio sem refresh_token (injetado via cookie só com X-Macuxi-CSRF: 1) nem Authorization: Bearer → 400 VALIDACAO
    if (!ctx.corpo.refresh_token && !tokenBearer) {
      throw new ZodError([{ code: 'custom', path: ['refresh_token'], message: 'Informe o refresh_token ou o cabeçalho Authorization.' }]);
    }
    const lido = ctx.corpo.refresh_token ? lerRefresh(ctx.corpo.refresh_token) : null;
    const familiaRevogada: string | null = lido
      ? await ctx.banco.comTenant<string | null>(lido.tenantId, async (db) => {
          const r = repos.doTenant(db);
          const s = await r.sessaoPorHash(lido.hash);
          if (!s) return null;
          await r.revogarFamilia(s.familia_id, agoraData);
          // RN-CORE-15/RF-CORE-09: o aparelho deixa de receber push do usuário que saiu
          if (s.dispositivo_id) await db.query('update core.dispositivo set push_token = null, push_plataforma = null where id = $1 and usuario_id = $2', [s.dispositivo_id, s.usuario_id]);
          return s.familia_id;
        })
      : null;
    // 2A-04: também revoga a família pelo Bearer JWT (quando o cliente faz logout sem refresh_token ou com outro refresh)
    const seg = deps.segredo();
    const bearer = seg && seg.length >= 32 ? tokenBearer : null;
    const claims = bearer && seg ? verificarJwtAcesso(bearer, agoraData, seg) : null;
    const fidBearer = claims?.fid;
    if (claims && fidBearer && fidBearer !== familiaRevogada) {
      await ctx.banco.comTenant(claims.tid, async (db) => {
        const r = repos.doTenant(db);
        if (await r.sessaoDaFamilia(fidBearer, claims.sub)) {
          await r.revogarFamilia(fidBearer, agoraData);
          if (claims.did) await db.query('update core.dispositivo set push_token = null, push_plataforma = null where id = $1 and usuario_id = $2', [claims.did, claims.sub]);
        }
      });
    }
    return {}; // sempre igual: não revela se o refresh existia
  }

  /** `servicos.autenticar`: JWT válido, empresa ativa, família não revogada E usuário ainda ativo, não bloqueado; o perfil vem do banco (vale na hora). */
  async function autenticar(cabecalhos: Readonly<Record<string, string | undefined>>, banco: AcessoBanco, agora: Date = new Date()): Promise<UsuarioAutenticado | null> {
    const s = deps.segredo();
    if (!s || s.length < 32) return null;
    const token = tokenDoCabecalho(cabecalhos.authorization);
    if (!token) return null;
    const claims = verificarJwtAcesso(token, agora, s);
    if (!claims) return null;
    const { tenantAtivo, u, aparelhoBloqueado, familia } = await banco.comTenant(claims.tid, async (db) => {
      const r = repos.doTenant(db);
      // RN-PLA-07 / RN-CORE-32 (2A-01): empresa suspensa/inativa/excluída derruba imediatamente qualquer token emitido antes
      const ativo = await r.tenantAtivo();
      if (!ativo) return { tenantAtivo: false, u: null, aparelhoBloqueado: false, familia: null as EstadoFamilia | null };
      const usuario = await r.usuarioAtual(claims.sub);
      // RN-CORE-15: corte imediato; consulta pela chave primária (sem cache, sem janela de acesso residual)
      const bloqueado = claims.did ? await r.dispositivoBloqueado(claims.did) : false;
      const usuarioValido = Boolean(usuario && usuario.ativo && usuario.acessa_sistema !== false && !usuario.bloqueado_em && (claims.sv ?? 0) === usuario.sessao_versao);
      // RN-CORE-82 (BKO: inatividade/teto) + RF-CORE-01 (2A-04: BKO e app validam família viva no logout; tokens legados sem `fid` seguem até expirar)
      const estadoFamilia: EstadoFamilia | null =
        claims.fid && usuarioValido
          ? await conferirFamilia(r, claims.fid, claims.sub, agora, pediuUso(cabecalhos) ? 'se_passou_1_min' : 'nunca')
          : null;
      return { tenantAtivo: true, u: usuario, aparelhoBloqueado: bloqueado, familia: estadoFamilia };
    });
    if (!tenantAtivo) return null;
    if (!u || !u.ativo || u.acessa_sistema === false || u.bloqueado_em) return null;
    // T-0094: troca/redefinição/desativação sobe a sessao_versao — o token com versão antiga cai na próxima requisição (token antigo, sem `sv`, vale 0)
    if ((claims.sv ?? 0) !== u.sessao_versao) return null;
    if (familia?.tipo === 'fim') {
      throw erroDeFimDeSessao(familia.estado);
    }
    // família sem linha viva (saiu no logout ou já encerrada): o acesso de 15 min não sobrevive ao logout (BKO e app)
    if (claims.fid && familia?.tipo !== 'web_viva' && familia?.tipo !== 'app_viva') return null;
    if (aparelhoBloqueado) throw erroHttp(423, CODIGO_DISPOSITIVO_BLOQUEADO, MENSAGEM_APARELHO_BLOQUEADO);
    return { id: u.id, tenant_id: claims.tid, perfil: u.perfil, ...(u.sem_filial ? { sem_filial: true } : {}), ...(familia?.tipo === 'web_viva' ? { sessao_web: familia.expiracoes } : {}) };
  }

  type FamiliaWeb = { tipo: 'viva'; expiracoes: ExpiracoesSessao } | { tipo: 'fim'; estado: FimDaSessao } | { tipo: 'sem_linha' };
  type EstadoFamilia = { tipo: 'web_viva'; expiracoes: ExpiracoesSessao } | { tipo: 'app_viva' } | { tipo: 'fim'; estado: FimDaSessao } | { tipo: 'sem_linha' };

  /** Avalia inatividade/teto (RN-CORE-82) de uma linha web viva, marcando uso quando pedido ou revogando a família ao encerrar. */
  async function avaliarLinhaWeb(r: RepositorioTenant, familiaId: string, linha: SessaoWebDaFamilia, agora: Date, marcar: 'nunca' | 'se_passou_1_min' | 'sempre'): Promise<FamiliaWeb> {
    const tetoHoras = tetoDaSessaoWebHoras('bko');
    const uso = avaliarUsoDaSessao({ iniciadaEm: linha.iniciada_em, ultimoUsoEm: linha.ultimo_uso_em, agora, tetoHoras, marcar });
    if (uso.acao === 'encerrar') {
      await r.revogarFamilia(familiaId, agora);
      return { tipo: 'fim', estado: uso.fim };
    }
    let ultimoUsoEm = linha.ultimo_uso_em;
    if (uso.acao === 'marcar') {
      await r.marcarUsoDaFamilia(familiaId, agora);
      if (agora.getTime() > ultimoUsoEm.getTime()) ultimoUsoEm = agora;
    }
    return { tipo: 'viva', expiracoes: expiracoesDaSessao({ iniciadaEm: linha.iniciada_em, ultimoUsoEm, tetoHoras }) };
  }

  /**
   * RF-CORE-01 / RN-CORE-82: confere se a família da sessão segue viva para o usuário.
   * No canal `app` (Campo/Gestão), apenas valida existência de linha viva (sem inatividade nem teto); no canal `web` (BKO), aplica `avaliarLinhaWeb`.
   */
  async function conferirFamilia(r: RepositorioTenant, familiaId: string, usuarioId: string, agora: Date, marcar: 'nunca' | 'se_passou_1_min' | 'sempre'): Promise<EstadoFamilia> {
    const linha = await r.sessaoDaFamilia(familiaId, usuarioId);
    if (!linha) return { tipo: 'sem_linha' };
    if (linha.canal === 'app') return { tipo: 'app_viva' };
    const web = await avaliarLinhaWeb(r, familiaId, linha, agora, marcar);
    return web.tipo === 'viva' ? { tipo: 'web_viva', expiracoes: web.expiracoes } : web;
  }

  /**
   * RN-CORE-82: lê a linha viva da família web (dentro da transação do tenant), aplica `avaliarUsoDaSessao` e, quando `viva`, marca o uso
   * (`se_passou_1_min`: no máximo uma escrita por minuto; `sempre`: o "Continuar"; `nunca`: só confere). Inativa ou no teto: revoga a
   * família (o 401 sai DEPOIS do commit, pelo chamador).
   */
  async function conferirFamiliaWeb(r: RepositorioTenant, familiaId: string, agora: Date, marcar: 'nunca' | 'se_passou_1_min' | 'sempre'): Promise<FamiliaWeb> {
    const linha: SessaoWebDaFamilia | null = await r.sessaoWebDaFamilia(familiaId);
    if (!linha) return { tipo: 'sem_linha' };
    return avaliarLinhaWeb(r, familiaId, linha, agora, marcar);
  }

  /**
   * `POST /v1/auth/continuar` (ADR 0079 D5): o "Continuar" do aviso "Sua sessão vai expirar". Lê o acesso do BKO no `Authorization`
   * (como o `renovar` do portal), conta como uso na hora (sem esperar 1 min) e devolve as duas expirações. Sessão inativa ou no teto:
   * 401 `SESSAO_INATIVA`/`SESSAO_TETO` (a família acaba); acesso do app (canal `app`), sem `fid` ou família sem linha viva: 401 `SESSAO_INVALIDA`.
   */
  async function continuar(ctx: ContextoPublico<unknown>): Promise<SessaoAtividade> {
    const s = segredo();
    const agora = ctx.agora();
    const token = tokenDoCabecalho(ctx.cabecalhos?.authorization);
    const claims = token ? verificarJwtAcesso(token, agora, s) : null;
    const familiaId = claims?.fid;
    if (!claims || !familiaId) throw erroHttp(401, CODIGOS_AUTH.sessao, MENSAGEM_SESSAO);
    const resultado = await ctx.banco.comTenant<FamiliaWeb>(claims.tid, async (db) => {
      const r = repos.doTenant(db);
      if (!(await r.tenantAtivo())) return { tipo: 'sem_linha' };
      const usuario = await r.usuarioAtual(claims.sub);
      if (!usuario || !usuario.ativo || usuario.acessa_sistema === false || usuario.bloqueado_em || (claims.sv ?? 0) !== usuario.sessao_versao) return { tipo: 'sem_linha' };
      return conferirFamiliaWeb(r, familiaId, agora, 'sempre');
    });
    if (resultado.tipo === 'fim') {
      throw erroDeFimDeSessao(resultado.estado);
    }
    if (resultado.tipo !== 'viva') throw erroHttp(401, CODIGOS_AUTH.sessao, MENSAGEM_SESSAO);
    return resultado.expiracoes;
  }

  return { login, trocarSenha, consultarEsqueciSenha, esqueciSenha, refresh, logout, autenticar, continuar };
}

export type Autenticacao = ReturnType<typeof criarAutenticacao>;
