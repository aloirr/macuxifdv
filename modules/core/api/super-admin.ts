/**
 * Acesso ao portal de implantação só com e-mail e senha (T-0093; ADR 0031; RN-CORE-31/32/33; desenho docs/desenho/T-0093.md §2 a §4).
 * Rotas públicas `plataforma/auth/{login,empresa,renovar,sair}` e `autenticarPortal` (token + sessão viva no banco).
 * Quem entra: o super-admin (vê todas as empresas) ou o `admin` do cliente (só nas empresas em que a senha conferiu; escolhe uma).
 * Segurança:
 * - e-mail inexistente e senha errada: MESMA resposta e o mesmo número de conferências (`gastarTempoDeSenha` quando não há conta);
 * - 5 falhas seguidas na chave HMAC do e-mail = 423 por 15 min, antes de tudo e também para e-mail inexistente (sem oráculo);
 * - as contas do e-mail são conferidas em paralelo; a precedência é do super-admin; a lista de empresas nunca traz empresa em
 *   que a senha não conferiu;
 * - sem `MACUXI_JWT_SEGREDO_PLATAFORMA` a rota responde 503 (falha fechada);
 * - tudo auditado em `plataforma.auditoria_plataforma` (sa_auditar), sem e-mail, senha nem token; nada disso vai a log;
 * - RN-CORE-82 (ADR 0079 D4; T-0211): a sessão acaba depois de 60 min sem uso ou no teto de 8 h. `sa_sessao_valida` só lê; o uso é
 *   marcado por `sa_marcar_uso_portal` só com `x-macuxi-uso: 1` (no máximo 1x/min) e no "Continuar"; `renovar` não conta. Inativa:
 *   `sa_revogar` e 401 `SESSAO_INATIVA`; teto (a claim `sti` distingue o token de 15 min vencido): 401 `SESSAO_TETO`.
 */
import { pediuUso, type AcessoBanco, type AcessoPortalAutenticado, type ContextoPublico, type ExpiracoesSessao, type UsuarioDoPortal } from '@macuxi/platform-sdk';
import { decidirAcessoDoLogin, expiracaoDoTokenPlataforma, type AcessoDecidido } from '../domain/super-admin';
import { avaliarUsoDaSessao, expiracoesDaSessao, type QuandoMarcarUso, tetoDaSessaoWebHoras } from '../domain/sessao-inatividade';
import { CODIGOS_AUTH, MENSAGEM_SENHA_A_TROCAR, MENSAGEM_SENHA_VENCIDA, type TrocarSenhaRequest } from '../contracts/auth';
import { CODIGOS_PORTAL, MENSAGEM_PORTAL_SENHA_A_TROCAR, type EscolherEmpresaPortal, type LoginPortal, type SessaoPortal, type TrocarSenhaPortal } from '../contracts/plataforma';
import { avaliarSenhaDoLogin, validarSenhaNova } from '../domain/acesso-senha';
import { normalizarEmail } from '../domain/usuarios';
import { barrarSeBloqueado, contarFalhaDeSenha } from './bloqueio-portal';
import { erroHttp } from './erros';
import { erroDeFimDeSessao } from './fim-de-sessao';
import { fabricaSuperAdminSql, type ContaSuperAdminRecuperacao, type EmpresaDaSessao, type FabricaSuperAdmin, type LinhaAuditoriaAuth, type RepositorioSuperAdmin, type SessaoViva } from './super-admin-repositorio';
import { gastarTempoDeSenha, hashSenha, tokenDoCabecalho, verificarSenha } from './seguranca';
import { ConfiguracaoPlataformaInvalida, assinarTokenPlataforma, chaveDeTentativa, exigirSegredoPlataforma, verificarTokenPlataformaVencivel, type ClaimsPlataforma } from './seguranca-plataforma';

export interface DepsSuperAdmin {
  /** `MACUXI_JWT_SEGREDO_PLATAFORMA` (lido a cada uso). Único segredo do portal: sem TOTP e sem convite (ADR 0031). */
  segredo(): string | undefined;
  repo?: FabricaSuperAdmin;
  /** Conferência de senha (teste injeta contadores). Padrão: argon2id real. */
  senha?: { verificar(senha: string, hash: string): Promise<boolean>; gastar(senha: string): Promise<void>; hash?(senha: string): Promise<string> };
}

const MENSAGEM_CREDENCIAIS = 'E-mail ou senha incorretos. Confira e tente de novo.';
const MENSAGEM_SESSAO = 'Sua sessão do portal expirou. Entre de novo.';
const MENSAGEM_EMPRESA = 'Você não tem acesso a esta empresa. Escolha uma da lista.';

/** Prefixo do IP para a auditoria (LGPD): IPv4 /24, IPv6 /48. */
export function prefixoDoIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/i.exec(ip);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0/24`;
  if (ip.includes(':')) {
    const grupos = (ip.split('::')[0] ?? '').split(':').filter(Boolean).slice(0, 3);
    while (grupos.length < 3) grupos.push('0');
    return `${grupos.join(':').toLowerCase()}::/48`;
  }
  return null;
}

type Ctx<C> = ContextoPublico<C>;
type Quem = Pick<LinhaAuditoriaAuth, 'super_admin_id' | 'sessao_id' | 'ator_tipo' | 'usuario_id'>;
const ANONIMO: Quem = { super_admin_id: null, sessao_id: null, ator_tipo: null, usuario_id: null };

/** Os claims do token batem com a sessão viva (tipo, `sub` e `tid`)? Token sem empresa só serve a sessão sem empresa atual. */
export function claimsBatemComSessao(c: ClaimsPlataforma, s: SessaoViva): boolean {
  if (c.typ === 'sa') return s.tipo === 'super_admin' && s.super_admin_id === c.sub && c.tid === undefined;
  if (s.tipo !== 'admin_cliente') return false;
  if (c.tid === undefined) return s.tenant_id === null && c.sub === c.sid;
  return s.tenant_id === c.tid && s.usuario_id === c.sub;
}

export function criarSuperAdmin(deps: DepsSuperAdmin) {
  const fabrica = deps.repo ?? fabricaSuperAdminSql;
  const conferir = deps.senha?.verificar ?? verificarSenha;
  const gastar = deps.senha?.gastar ?? gastarTempoDeSenha;
  const gerarHash = deps.senha?.hash ?? ((s: string) => hashSenha(s));

  /** Confere o segredo; sem ele, 503 antes de qualquer consulta. */
  const config = (): string => {
    try {
      return exigirSegredoPlataforma(deps.segredo());
    } catch (e) {
      if (e instanceof ConfiguracaoPlataformaInvalida) throw erroHttp(503, CODIGOS_PORTAL.indisponivel, 'O acesso ao portal está indisponível no momento. Avise o suporte da Macuxi.');
      throw e;
    }
  };

  const auditar = async (repo: RepositorioSuperAdmin, ctx: Ctx<unknown>, acao: string, status: number, rota: string, quem: Quem, detalhes?: LinhaAuditoriaAuth['detalhes']): Promise<void> => {
    await repo.auditar({
      ...quem,
      acao,
      metodo: 'POST',
      rota,
      status,
      request_id: ctx.requestId,
      ip_prefixo: prefixoDoIp(ctx.ip),
      ...(detalhes ? { detalhes } : {}),
    });
  };

  const TETO_HORAS = tetoDaSessaoWebHoras('portal');
  /** O `sti` do token (início da sessão) já passou do teto de 8 h? Token sem `sti` (anterior à v1.0.44) nunca diz que é o teto. */
  const tetoPeloToken = (c: ClaimsPlataforma, agora: Date): boolean => c.sti !== undefined && agora.getTime() >= (c.sti + TETO_HORAS * 3600) * 1000;

  /**
   * Lê o token do `Authorization`: assinatura boa e dentro do prazo = os claims; vencido = `null` (o navegador renova), exceto quando o
   * vencimento é o teto de 8 h (`sti`): 401 `SESSAO_TETO` (ADR 0079 D4). Qualquer outra coisa = `null`.
   */
  function lerToken(cabecalhos: Readonly<Record<string, string | undefined>> | undefined, agora: Date, segredo: string): ClaimsPlataforma | null {
    const token = tokenDoCabecalho(cabecalhos?.authorization);
    const lido = token ? verificarTokenPlataformaVencivel(token, agora, segredo) : null;
    if (!lido) return null;
    if (!lido.vencido) return lido.claims;
    if (tetoPeloToken(lido.claims, agora)) throw erroDeFimDeSessao('teto');
    return null;
  }

  /**
   * RN-CORE-82: aplica a regra à sessão lida do banco. Inativa ou no teto: revoga (`sa_revogar`) e responde 401. Viva: marca o uso
   * (`se_passou_1_min`: com `x-macuxi-uso: 1`, no máximo 1x/min; `sempre`: o "Continuar"; `nunca`: só confere) e devolve as expirações.
   */
  async function conferirUso(repo: RepositorioSuperAdmin, sid: string, viva: SessaoViva, agora: Date, marcar: QuandoMarcarUso): Promise<{ viva: SessaoViva; expiracoes: ExpiracoesSessao }> {
    const uso = avaliarUsoDaSessao({ iniciadaEm: viva.criada_em, ultimoUsoEm: viva.ultimo_uso_em, agora, tetoHoras: TETO_HORAS, marcar });
    if (uso.acao === 'encerrar') {
      await repo.revogarSessao(sid);
      throw erroDeFimDeSessao(uso.fim);
    }
    let atual = viva;
    if (uso.acao === 'marcar') {
      const uso = await repo.marcarUso(sid).catch((e: unknown) => {
        if ((e as { code?: string } | null)?.code === '28000') throw erroHttp(401, CODIGOS_PORTAL.sessao, MENSAGEM_SESSAO);
        throw e;
      });
      atual = { ...viva, ultimo_uso_em: uso };
    }
    return { viva: atual, expiracoes: expiracoesDaSessao({ iniciadaEm: atual.criada_em, ultimoUsoEm: atual.ultimo_uso_em, tetoHoras: TETO_HORAS }) };
  }

  /** Monta a resposta e o token do estado da sessão: super-admin, admin sem empresa (escolher) ou admin com empresa. */
  async function sessaoDoPortal(repo: RepositorioSuperAdmin, sid: string, viva: SessaoViva, agora: Date, segredo: string, ctx: Pick<Ctx<unknown>, 'log' | 'requestId'>): Promise<SessaoPortal> {
    const expiraEm = expiracaoDoTokenPlataforma(agora, viva.expira_em);
    // ADR 0075: o nome para o topo do portal; sem nome = `null` (a tela mostra sem ele).
    const usuario: UsuarioDoPortal | null = await repo.quemSou(sid).catch((e: unknown) => {
      ctx.log.warn({ request_id: ctx.requestId, erro: e instanceof Error ? e.name : 'desconhecido' }, 'portal: quemSou falhou');
      return null;
    });
    const { expira_inatividade_em } = expiracoesDaSessao({ iniciadaEm: viva.criada_em, ultimoUsoEm: viva.ultimo_uso_em, tetoHoras: TETO_HORAS });
    const base = { expira_em: expiraEm.toISOString(), sessao_expira_em: viva.expira_em.toISOString(), expira_inatividade_em, usuario };
    // `sti`: início da sessão em segundos UTC; com ele o servidor diz que o token vencido é o teto de 8 h (ADR 0079 D4)
    const sti = Math.floor(viva.criada_em.getTime() / 1000);
    if (viva.tipo === 'super_admin') {
      if (!viva.super_admin_id) throw erroHttp(401, CODIGOS_PORTAL.sessao, MENSAGEM_SESSAO);
      return { ...base, token: assinarTokenPlataforma({ sub: viva.super_admin_id, sid, typ: 'sa', sti }, agora, expiraEm, segredo), tipo: 'super_admin', empresa: null, empresas: [] };
    }
    const empresas: EmpresaDaSessao[] = await repo.listarEmpresas(sid);
    if (viva.tenant_id === null) {
      return { ...base, token: assinarTokenPlataforma({ sub: sid, sid, typ: 'cli', sti }, agora, expiraEm, segredo), tipo: 'admin_cliente', empresa: null, empresas };
    }
    const empresa = empresas.find((e) => e.id === viva.tenant_id);
    if (!empresa || !viva.usuario_id) throw erroHttp(401, CODIGOS_PORTAL.sessao, MENSAGEM_SESSAO);
    return { ...base, token: assinarTokenPlataforma({ sub: viva.usuario_id, sid, typ: 'cli', tid: empresa.id, sti }, agora, expiraEm, segredo), tipo: 'admin_cliente', empresa, empresas };
  }

  async function prepararLogin(ctx: Ctx<LoginPortal>, banco: Pick<AcessoBanco, 'semTenant'>, rota: string) {
    const segredo = config();
    const repo = fabrica(banco);
    const agora = ctx.agora();
    const chave = chaveDeTentativa(segredo, ctx.corpo.email);

    // RN-CORE-31: bloqueado = 423 para QUALQUER senha e QUALQUER e-mail (existente ou não), sem conferir nem contar
    const estado = await repo.tentativaEstado(chave);
    await barrarSeBloqueado(estado.bloqueado_ate, agora, async () => {
      await gastar(ctx.corpo.senha);
      await auditar(repo, ctx, 'sa.login.falha', 423, rota, ANONIMO, { motivo: 'bloqueado' });
    });

    async function conferirContas() {
      const contas = await repo.contasParaLogin(ctx.corpo.email);
      const temSa = contas.some((c) => c.tipo === 'super_admin');
      const tempSa = temSa && repo.superAdminTemporariaParaLogin ? await repo.superAdminTemporariaParaLogin(ctx.corpo.email) : null;
      if (contas.length === 0) await gastar(ctx.corpo.senha);
      const conferidas = await Promise.all(
        contas.map(async (c) => {
          const conferiu = await conferir(ctx.corpo.senha, c.senha_hash);
          if (c.tipo === 'super_admin' && tempSa && tempSa.conta_id === c.conta_id) {
            const temporariaConferiu = tempSa.senha_temporaria_hash ? await conferir(ctx.corpo.senha, tempSa.senha_temporaria_hash) : false;
            return {
              ...c,
              conferiu,
              trocar_senha: tempSa.trocar_senha,
              senha_expira_em: tempSa.senha_expira_em,
              temporaria_conferiu: temporariaConferiu,
              temporaria_expira_em: tempSa.senha_temporaria_expira_em,
            };
          }
          return { ...c, conferiu };
        }),
      );
      return decidirAcessoDoLogin(conferidas, agora);
    }

    async function abrir(decidido: Exclude<AcessoDecidido, null | { tipo: 'senha_a_trocar' } | { tipo: 'senha_vencida' }>) {
      const aberta = await repo.abrirSessao(
        decidido.tipo === 'super_admin'
          ? { tipo: 'super_admin', super_admin_id: decidido.conta_id }
          : { tipo: 'admin_cliente', empresas: decidido.empresas.map((e) => ({ tenant_id: e.tenant_id, usuario_id: e.usuario_id, sessao_versao: e.sessao_versao })) },
      );
      // o banco reconfere a conta; se ela deixou de valer entre a conferência e a abertura, é credencial inválida
      if (!aberta) throw erroHttp(401, CODIGOS_PORTAL.credenciais, MENSAGEM_CREDENCIAIS);
      const viva = await repo.sessaoValida(aberta.sessao_id);
      if (!viva) throw erroHttp(401, CODIGOS_PORTAL.credenciais, MENSAGEM_CREDENCIAIS);
      const sessao = await sessaoDoPortal(repo, aberta.sessao_id, viva, agora, segredo, ctx);
      await auditar(
        repo,
        ctx,
        'sa.login.ok',
        200,
        rota,
        { super_admin_id: viva.super_admin_id, sessao_id: aberta.sessao_id, ator_tipo: viva.tipo, usuario_id: viva.tipo === 'admin_cliente' ? viva.usuario_id : null },
        { empresas: decidido.tipo === 'admin_cliente' ? decidido.empresas.length : 0 },
      );
      return sessao;
    }
    return {
      conferirContas, abrir,
      sucesso: () => repo.tentativaSucesso(chave),
      falhar: (mensagem: string) => contarFalhaDeSenha(() => repo.tentativaFalha(chave), agora, mensagem, (status, falhas) =>
        auditar(repo, ctx, 'sa.login.falha', status, rota, ANONIMO, { motivo: 'credenciais', falhas })),
      auditarTroca: () => auditar(repo, ctx, 'sa.login.falha', 403, rota, ANONIMO, { motivo: 'senha_a_trocar' }),
    };
  }

  async function login(ctx: Ctx<LoginPortal>): Promise<SessaoPortal> {
    const tentativa = await prepararLogin(ctx, ctx.banco, '/v1/plataforma/auth/login');
    const decidido = await tentativa.conferirContas();
    if (!decidido) return tentativa.falhar(MENSAGEM_CREDENCIAIS);
    await tentativa.sucesso();
    if (decidido.tipo === 'senha_vencida') {
      throw erroHttp(410, CODIGOS_AUTH.senhaVencida, MENSAGEM_SENHA_VENCIDA);
    }
    if (decidido.tipo === 'senha_a_trocar') {
      await tentativa.auditarTroca();
      if (decidido.destino === 'plataforma') {
        throw erroHttp(403, CODIGOS_PORTAL.senhaATrocar, MENSAGEM_SENHA_A_TROCAR, {
          motivo: 'senha_temporaria',
          expira_em: decidido.expira_em ? decidido.expira_em.toISOString() : null,
          email: normalizarEmail(ctx.corpo.email),
          destino: 'plataforma',
        });
      }
      throw erroHttp(403, CODIGOS_PORTAL.senhaATrocar, MENSAGEM_PORTAL_SENHA_A_TROCAR);
    }
    return tentativa.abrir(decidido);
  }

  /**
   * Token do `Authorization` de uma rota pública (empresa, renovar, sair, continuar): assinatura, `aud`, `typ`, prazo e sessão viva igual
   * ao token. RN-CORE-82: confere a inatividade e o teto (401 `SESSAO_INATIVA`/`SESSAO_TETO`); `conferir: 'nunca'` só lê (o `sair` sempre
   * sai), `'sempre'` é o "Continuar". Nenhuma destas rotas conta como uso, a não ser o "Continuar" (e a escolha da empresa, no banco).
   */
  async function sessaoDoCabecalho(ctx: Ctx<unknown>, segredo: string, conferir: 'sim' | 'nunca' | 'sempre' = 'sim'): Promise<{ claims: ClaimsPlataforma; viva: SessaoViva }> {
    const agora = ctx.agora();
    const claims = lerToken(ctx.cabecalhos, agora, segredo);
    const viva = claims ? await fabrica(ctx.banco).sessaoValida(claims.sid) : null;
    if (claims && !viva && tetoPeloToken(claims, agora)) throw erroDeFimDeSessao('teto');
    if (!claims || !viva || !claimsBatemComSessao(claims, viva)) throw erroHttp(401, CODIGOS_PORTAL.sessao, MENSAGEM_SESSAO);
    if (conferir === 'nunca') return { claims, viva };
    const { viva: atual } = await conferirUso(fabrica(ctx.banco), claims.sid, viva, agora, conferir === 'sempre' ? 'sempre' : 'nunca');
    return { claims, viva: atual };
  }

  const quemDe = (c: ClaimsPlataforma, viva: SessaoViva): Quem => ({
    super_admin_id: viva.super_admin_id,
    sessao_id: c.sid,
    ator_tipo: viva.tipo,
    usuario_id: viva.tipo === 'admin_cliente' ? viva.usuario_id : null,
  });

  /** Escolhe ou troca a empresa (admin do cliente): o token anterior morre (o `tid`/`sub` dele deixa de bater com a sessão). */
  async function escolherEmpresa(ctx: Ctx<EscolherEmpresaPortal>): Promise<SessaoPortal> {
    const segredo = config();
    const { claims, viva } = await sessaoDoCabecalho(ctx, segredo);
    const repo = fabrica(ctx.banco);
    const rota = '/v1/plataforma/auth/empresa';
    if (viva.tipo !== 'admin_cliente') throw erroHttp(403, CODIGOS_PORTAL.empresaNaoPermitida, 'O acesso do time da Macuxi já vê todas as empresas. Escolha a empresa na lista.');
    const escolhida = await repo.escolherEmpresa(claims.sid, ctx.corpo.tenant_id);
    if (!escolhida) {
      await auditar(repo, ctx, 'sa.empresa.escolher', 403, rota, quemDe(claims, viva), { motivo: 'fora_da_lista' });
      throw erroHttp(403, CODIGOS_PORTAL.empresaNaoPermitida, MENSAGEM_EMPRESA);
    }
    const nova = await repo.sessaoValida(claims.sid);
    if (!nova) throw erroHttp(401, CODIGOS_PORTAL.sessao, MENSAGEM_SESSAO);
    return sessaoDoPortal(repo, claims.sid, nova, ctx.agora(), segredo, ctx);
  }

  async function renovar(ctx: Ctx<unknown>): Promise<SessaoPortal> {
    const segredo = config();
    const { claims, viva } = await sessaoDoCabecalho(ctx, segredo);
    return sessaoDoPortal(fabrica(ctx.banco), claims.sid, viva, ctx.agora(), segredo, ctx);
  }

  /** `POST /v1/plataforma/auth/continuar` (ADR 0079 D5): o "Continuar" do aviso; conta como uso na hora e devolve a sessão com o token novo. */
  async function continuar(ctx: Ctx<unknown>): Promise<SessaoPortal> {
    const segredo = config();
    const { claims, viva } = await sessaoDoCabecalho(ctx, segredo, 'sempre');
    return sessaoDoPortal(fabrica(ctx.banco), claims.sid, viva, ctx.agora(), segredo, ctx);
  }

  async function sair(ctx: Ctx<unknown>): Promise<void> {
    const segredo = config();
    const { claims, viva } = await sessaoDoCabecalho(ctx, segredo, 'nunca');
    const repo = fabrica(ctx.banco);
    await repo.revogarSessao(claims.sid);
    await auditar(repo, ctx, 'sa.sair', 204, '/v1/plataforma/auth/sair', quemDe(claims, viva));
  }

  /**
   * `POST /v1/plataforma/auth/senha` (ADR 0075): troca da PRÓPRIA senha pela sessão do portal; responde 204.
   * - super-admin: a senha atual é conferida com o hash da própria sessão, no mesmo bloqueio do login (5 erros = 423 por 15 min);
   *   a nova segue a RN-CORE-32 (422) e difere da atual (422 RN-CORE-34); gravada só se o hash não mudou (senão 409); todas as
   *   sessões dele caem (inclusive esta);
   * - admin do cliente (com empresa escolhida): mesma troca pelas funções `sa_*_admin` (0103); a senha atual é conferida com o hash da
   *   conta e o bloqueio é o da conta (RN-CORE-01: 5 erros = 423 por 15 min; bloqueio vivo recusa antes de gravar); sem empresa
   *   escolhida = 403 EMPRESA_NAO_PERMITIDA; as sessões do portal e do app dele caem.
   */
  async function trocarSenha(ctx: Ctx<TrocarSenhaPortal>): Promise<void> {
    const segredo = config();
    const { claims, viva } = await sessaoDoCabecalho(ctx, segredo);
    const repo = fabrica(ctx.banco);
    const sid = claims.sid;
    if (viva.tipo === 'admin_cliente') {
      // 0103: bloqueio e falhas da própria conta (`core.usuario`); erro SQL vira HTTP.
      const sqlParaHttp = (e: unknown): never => {
        const codigo = (e as { code?: string } | null)?.code;
        if (codigo === '28000') throw erroHttp(401, CODIGOS_PORTAL.sessao, MENSAGEM_SESSAO);
        if (codigo === '42501') throw erroHttp(403, CODIGOS_PORTAL.empresaNaoPermitida, 'Escolha a empresa antes de trocar a senha.');
        throw e;
      };
      const conta = await repo.reautenticarAdmin(sid).catch(sqlParaHttp);
      return trocarSenhaDaConta(ctx, repo, quemDe(claims, viva), conta && {
        email: conta.email,
        senha_hash: conta.senha_hash,
        bloqueado_ate: conta.bloqueado_ate,
        falha: () => repo.falhaSenhaAdmin(sid).catch(sqlParaHttp),
        gravar: (atual, novo) => repo.gravarSenhaAdmin(sid, atual, novo).catch(sqlParaHttp),
      });
    }
    const conta = await repo.reautenticar(sid);
    if (!conta) return trocarSenhaDaConta(ctx, repo, quemDe(claims, viva), null);
    const chave = chaveDeTentativa(segredo, conta.email.toLowerCase());
    const estado = await repo.tentativaEstado(chave);
    return trocarSenhaDaConta(ctx, repo, quemDe(claims, viva), {
      email: conta.email,
      senha_hash: conta.senha_hash,
      bloqueado_ate: estado.bloqueado_ate,
      falha: () => repo.tentativaFalha(chave),
      sucesso: () => repo.tentativaSucesso(chave),
      gravar: (atual, novo) => repo.gravarSenhaSuperAdmin(sid, atual, novo),
    });
  }

  /** Fluxo único da troca de senha; cada tipo de conta entra com a sua "porta" (conta, falha, sucesso opcional, gravar). */
  async function trocarSenhaDaConta(
    ctx: Ctx<TrocarSenhaPortal>,
    repo: RepositorioSuperAdmin,
    quem: Quem,
    porta: {
      email: string;
      senha_hash: string;
      bloqueado_ate: Parameters<typeof barrarSeBloqueado>[0];
      falha: () => ReturnType<RepositorioSuperAdmin['tentativaFalha']>;
      sucesso?: () => Promise<void>;
      gravar: (hashAtual: string, hashNovo: string) => Promise<boolean>;
    } | null,
  ): Promise<void> {
    if (!porta) throw erroHttp(401, CODIGOS_PORTAL.sessao, MENSAGEM_SESSAO);
    const rota = '/v1/plataforma/auth/senha';
    const { senha_atual: atual, senha_nova: nova } = ctx.corpo;
    const agora = ctx.agora();
    await barrarSeBloqueado(porta.bloqueado_ate, agora, () => auditar(repo, ctx, 'sa.senha.falha', 423, rota, quem, { motivo: 'bloqueado' }));
    if (!(await conferir(atual, porta.senha_hash))) {
      return contarFalhaDeSenha(porta.falha, agora, 'Senha atual incorreta. Confira e tente de novo.', (status, falhas) =>
        auditar(repo, ctx, 'sa.senha.falha', status, rota, quem, { motivo: 'senha_atual', falhas }),
      );
    }
    await porta.sucesso?.();
    const recusa = validarSenhaNova(nova, porta.email, await conferir(nova, porta.senha_hash));
    if (recusa) {
      await auditar(repo, ctx, 'sa.senha.falha', 422, rota, quem, { motivo: recusa.codigo });
      throw erroHttp(422, recusa.codigo, recusa.mensagem, recusa.codigo === 'RN-CORE-32' ? { faltas: recusa.faltas } : undefined);
    }
    if (!(await porta.gravar(porta.senha_hash, await gerarHash(nova)))) {
      await auditar(repo, ctx, 'sa.senha.falha', 409, rota, quem, { motivo: 'mudou_no_meio' });
      throw erroHttp(409, CODIGOS_PORTAL.senhaMudou, 'A senha mudou enquanto você a trocava. Entre de novo e repita a troca.');
    }
  }

  /**
   * `servicos.autenticarPortal`: assinatura (segredo próprio), `aud`, `typ`, `exp` E sessão viva no banco com o mesmo tipo,
   * `sub` e `tid`. Qualquer outra coisa (token de tenant, token sem `typ`, token antigo de outra empresa, segredo ausente) = `null`.
   */
  async function autenticarPortal(cabecalhos: Readonly<Record<string, string | undefined>>, banco: AcessoBanco, agora: Date = new Date()): Promise<AcessoPortalAutenticado | null> {
    const segredo = deps.segredo();
    if (!segredo || segredo.length < 32) return null;
    // RN-CORE-82: o token vencido por ter chegado ao teto de 8 h (`sti`) responde `SESSAO_TETO`; o vencido de 15 min segue `null` (renova)
    const claims = lerToken(cabecalhos, agora, segredo);
    if (!claims) return null;
    const repo = fabrica(banco);
    const lida = await repo.sessaoValida(claims.sid);
    if (!lida && tetoPeloToken(claims, agora)) throw erroDeFimDeSessao('teto');
    if (!lida || !claimsBatemComSessao(claims, lida)) return null;
    // inativa ou no teto: revoga e 401; viva: marca o uso só com `x-macuxi-uso: 1` (no máximo 1x/min)
    const { viva, expiracoes } = await conferirUso(repo, claims.sid, lida, agora, pediuUso(cabecalhos) ? 'se_passou_1_min' : 'nunca');
    if (viva.tipo === 'super_admin') return { tipo: 'super_admin', id: claims.sub, sessao_id: claims.sid, sessao_web: expiracoes };
    if (viva.tenant_id === null || !viva.usuario_id) return { tipo: 'admin_cliente', sessao_id: claims.sid, sessao_web: expiracoes, empresa: null };
    return { tipo: 'admin_cliente', sessao_id: claims.sid, sessao_web: expiracoes, empresa: { tenant_id: viva.tenant_id, usuario_id: viva.usuario_id, ...(viva.sem_filial === true ? { sem_filial: true } : {}) } };
  }

  async function consultarRecuperacao(email: string, banco: Pick<AcessoBanco, 'semTenant'>): Promise<ContaSuperAdminRecuperacao | null> {
    const repo = fabrica(banco);
    if (!repo.recuperacaoConsultar) return null;
    return repo.recuperacaoConsultar(normalizarEmail(email));
  }

  async function registrarFalhaRecuperacao(id: string, banco: Pick<AcessoBanco, 'semTenant'>) {
    const repo = fabrica(banco);
    if (!repo.recuperacaoRegistrarFalha) return null;
    return repo.recuperacaoRegistrarFalha(id);
  }

  async function emitirTemporariaRecuperacao(
    id: string,
    senhaHash: string,
    expiraEm: Date,
    emailRecuperacao: string | null,
    banco: Pick<AcessoBanco, 'semTenant'>,
  ): Promise<boolean> {
    const repo = fabrica(banco);
    if (!repo.recuperacaoEmitirTemporaria) return false;
    return repo.recuperacaoEmitirTemporaria(id, senhaHash, expiraEm, emailRecuperacao);
  }

  /**
   * 0149: troca obrigatória de senha temporária de `super_admin` via `POST /v1/auth/senha/trocar`.
   * Devolve `null` quando o e-mail não pertence a nenhum `super_admin` ativo ou quando há conta de tenant
   * para o mesmo e-mail e o `super_admin` não possui senha temporária ativa válida que bata com `senha_atual`
   * (cedendo ao fluxo de tenant sem contabilizar falha nem bloquear o `super_admin`).
   */
  async function trocarSenhaTemporaria(
    ctx: Ctx<TrocarSenhaRequest>,
    banco: Pick<AcessoBanco, 'semTenant'>,
    opcoes?: { temContaTenant?: boolean },
  ): Promise<{ destino: 'plataforma'; sessao: SessaoPortal } | null> {
    const repo = fabrica(banco);
    const email = normalizarEmail(ctx.corpo.email);
    const contas = await repo.contasParaLogin(email);
    const sa = contas.find((c) => c.tipo === 'super_admin');
    if (!sa) return null;
    const temTenant = opcoes?.temContaTenant ?? contas.some((c) => c.tipo === 'admin_cliente');
    const segredo = config();
    const agora = ctx.agora();
    const chave = chaveDeTentativa(segredo, email);
    const rota = '/v1/auth/senha/trocar';

    const temp = repo.superAdminTemporariaParaLogin ? await repo.superAdminTemporariaParaLogin(email) : null;
    const temporariaAtiva = Boolean(
      temp?.senha_temporaria_hash &&
        (!temp.senha_temporaria_expira_em || temp.senha_temporaria_expira_em.getTime() > agora.getTime()),
    );
    const certaTemporaria = temp?.senha_temporaria_hash ? await conferir(ctx.corpo.senha_atual, temp.senha_temporaria_hash) : false;

    if (temTenant && (!temporariaAtiva || !certaTemporaria)) {
      return null;
    }

    const estado = await repo.tentativaEstado(chave);
    await barrarSeBloqueado(estado.bloqueado_ate, agora, async () => {
      await gastar(ctx.corpo.senha_atual);
      await auditar(repo, ctx, 'sa.senha.trocar_falha', 423, rota, ANONIMO, { motivo: 'bloqueado' });
    });

    const certaAtual = temTenant ? false : await conferir(ctx.corpo.senha_atual, sa.senha_hash);
    const aval = avaliarSenhaDoLogin({
      certaAtual,
      certaTemporaria,
      trocarSenha: temp?.trocar_senha ?? false,
      senhaExpiraEm: temp?.senha_expira_em ?? null,
      temporariaExpiraEm: temp?.senha_temporaria_expira_em ?? null,
      ultimoLoginEm: agora,
      agora,
    });
    if (aval.tipo === 'errada') {
      return contarFalhaDeSenha(() => repo.tentativaFalha(chave), agora, MENSAGEM_CREDENCIAIS, (status, falhas) =>
        auditar(repo, ctx, 'sa.senha.trocar_falha', status, rota, ANONIMO, { motivo: 'credenciais', falhas }),
      );
    }
    await repo.tentativaSucesso(chave);
    if (aval.tipo === 'vencida') {
      throw erroHttp(410, CODIGOS_AUTH.senhaVencida, MENSAGEM_SENHA_VENCIDA);
    }
    const usada = aval.tipo === 'ok' ? 'atual' : aval.usada;
    const hashUsado = usada === 'atual' ? sa.senha_hash : (temp?.senha_temporaria_hash ?? null);
    const igual = hashUsado ? await conferir(ctx.corpo.senha_nova, hashUsado) : false;
    const recusa = validarSenhaNova(ctx.corpo.senha_nova, email, igual);
    if (recusa) {
      throw erroHttp(422, recusa.codigo, recusa.mensagem, recusa.codigo === 'RN-CORE-32' ? { faltas: recusa.faltas } : undefined);
    }
    if (!repo.consumirTemporariaETrocarSenha) {
      throw erroHttp(503, CODIGOS_PORTAL.indisponivel, 'A troca de senha do portal está indisponível no momento.');
    }
    const ok = await repo.consumirTemporariaETrocarSenha(sa.conta_id, await gerarHash(ctx.corpo.senha_nova));
    if (!ok) throw erroHttp(401, CODIGOS_PORTAL.credenciais, MENSAGEM_CREDENCIAIS);

    const aberta = await repo.abrirSessao({ tipo: 'super_admin', super_admin_id: sa.conta_id });
    if (!aberta) throw erroHttp(401, CODIGOS_PORTAL.credenciais, MENSAGEM_CREDENCIAIS);
    const viva = await repo.sessaoValida(aberta.sessao_id);
    if (!viva) throw erroHttp(401, CODIGOS_PORTAL.credenciais, MENSAGEM_CREDENCIAIS);
    const sessao = await sessaoDoPortal(repo, aberta.sessao_id, viva, agora, segredo, ctx);
    return { destino: 'plataforma', sessao };
  }

  return {
    login,
    prepararLogin,
    escolherEmpresa,
    renovar,
    continuar,
    sair,
    trocarSenha,
    autenticarPortal,
    consultarRecuperacao,
    registrarFalhaRecuperacao,
    emitirTemporariaRecuperacao,
    trocarSenhaTemporaria,
  };
}

export type SuperAdmin = ReturnType<typeof criarSuperAdmin>;
