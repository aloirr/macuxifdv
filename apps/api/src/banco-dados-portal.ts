/**
 * Rotas `/v1/plataforma/banco/*` do Superadmin (ADR 0091, paridade 1:1 com a ADR 0028 do Macuxi ERP):
 *   GET  /v1/plataforma/banco/status          — monitoramento real (SQL + controlador macuxi-fdv-dbctl)
 *   POST /v1/plataforma/banco/testar          — valida SSRF/rota, TLS, PG 16, vector >= 0.8, privilégios e espaço (rate limit 10/min)
 *   POST /v1/plataforma/banco/preparar        — prepara destino (modo superadmin ou completo)
 *   POST /v1/plataforma/banco/copiar          — cópia assíncrona em 4 etapas (senha + 2FA se ativo + confirmar_sobrescrita)
 *   GET  /v1/plataforma/banco/operacoes/:id   — progresso em tempo real das 4 etapas e conferência pós-cópia
 *   POST /v1/plataforma/banco/ativar          — virada com trava pré-ativação e rollback automático ≤ 30 s (senha + 2FA se ativo)
 *   POST /v1/plataforma/banco/reverter        — reverte para o banco anterior acessível (senha + 2FA se ativo)
 *
 * Garantias inegociáveis:
 * - RN-BD-01: acesso exclusivo ao perfil Master (`super_admin` com `perfil_plataforma === 'superadmin'`).
 * - RN-BD-13 (Regra 8): `Cache-Control: private, no-store`; zero vazamento de senha, CA ou `postgres://` em respostas/logs/auditoria.
 * - RN-BD-14: confirmação forte (senha Argon2id com limite RN-CORE-31 + TOTP 6 dígitos quando ativo na conta).
 */
import { exigirChaveLivre } from '@macuxi/core/api';
import { CODIGOS_PORTAL } from '@macuxi/core/contracts';
import {
  AtivarBancoEntradaSchema,
  AtivarBancoRespostaSchema,
  CODIGOS_BANCO_DADOS,
  CopiarBancoEntradaSchema,
  CopiarBancoRespostaSchema,
  InspecionarBancoEntradaSchema,
  InspecionarBancoRespostaSchema,
  PrepararBancoEntradaSchema,
  PrepararBancoRespostaSchema,
  ProgressoOperacaoBancoSchema,
  redigirSegredosBanco,
  resumirDestinoSeguro,
  ReverterBancoEntradaSchema,
  ReverterBancoRespostaSchema,
  ROTAS_BANCO_DADOS,
  StatusBancoRespostaSchema,
  TestarBancoEntradaSchema,
  TestarBancoRespostaSchema,
  UltimaViradaBancoSchema,
  type AcessoBanco,
  type AcessoPortalAutenticado,
  type UltimaViradaBanco,
} from '@macuxi/platform-sdk';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { type ClienteDbctl, type RespostaDbctl } from './banco-dados-cliente';
import { coletarTelemetriaSqlBanco, type TelemetriaSqlBanco } from './banco-dados-monitoramento';
import { decifrarSegredoTotp, verificarCodigoTotp } from './banco-dados-totp';
import {
  conferirSenhaDoSuperAdmin,
  fonteAcoesEmpresaNoBanco,
  type FonteReautenticar,
} from './empresa-acoes-portal';
import { ErroHttp } from './erros';
import { atorDaAuditoria, prefixoDoIp, type FontePlataforma } from './plataforma';
import { exigirSuperAdmin, type AutenticarPortal } from './portal-comum';

const C = CODIGOS_BANCO_DADOS;
const MENSAGEM_SO_MASTER = 'Apenas o perfil Master da plataforma pode gerenciar o banco de dados.';
const ParamsOperacaoSchema = z.object({ id: z.string().uuid('Identificador de operação inválido.') }).strict();

/** Estado TOTP da conta Master (quando 2FA está ativo no super-admin). */
export interface EstadoTotpSuperAdmin {
  ativo: boolean;
  /** Segredo Base32 puro (em testes) ou cifrado (`v1.<iv>.<tag>.<cifra>` via `MACUXI_CHAVE_TOTP`). */
  segredoBase32?: string | null;
  segredoCifrado?: string | null;
  ultimoPasso?: number | null;
}

export interface DepsBancoDadosPortal {
  autenticar: AutenticarPortal;
  acessoApp: AcessoBanco | null;
  acessoPortal: AcessoBanco;
  fontePlataforma: FontePlataforma;
  fonteReautenticar?: FonteReautenticar;
  validar(schema: z.ZodTypeAny, valor: unknown, onde: string): unknown;
  clienteDbctl: ClienteDbctl | null;
  segredoPlataforma: () => string | undefined;
  chaveTotp?: () => string | undefined;
  conferirSenha?: (senha: string, phc: string) => boolean | Promise<boolean>;
  /** Consulta se o super-admin tem 2FA/TOTP ativo (padrão: inativo, ADR 0031; injetável em testes e evolução TOTP). */
  lerTotpSuperAdmin?: (quem: AcessoPortalAutenticado & { tipo: 'super_admin' }) => Promise<EstadoTotpSuperAdmin>;
  registrarPassoTotp?: (superAdminId: string, passo: number) => Promise<void>;
  /** Coletor SQL real (padrão: `coletarTelemetriaSqlBanco`); injetável em testes sem Postgres. */
  coletarTelemetria?: (banco: AcessoBanco) => Promise<TelemetriaSqlBanco>;
  /** Host/porta/banco fallback quando controlador está indisponível (ex.: ambiente local). */
  hostPadrao?: string;
  portaPadrao?: number;
  bancoPadrao?: string;
  relogio?: () => Date;
}

/** Traduz código de erro retornado pelo `macuxi-fdv-dbctl` para status HTTP sem vazar segredos. */
function erroDoDbctl(resp: RespostaDbctl, segredos: readonly (string | undefined | null)[] = []): ErroHttp {
  const codigo = typeof resp.codigo === 'string' ? resp.codigo : C.controladorIndisponivel;
  const msg = redigirSegredosBanco(
    typeof resp.mensagem === 'string' && resp.mensagem.trim() ? resp.mensagem : 'Falha na operação do controlador de banco.',
    segredos,
  );
  const detalhes = resp.rollback_executado !== undefined ? { rollback_executado: Boolean(resp.rollback_executado) } : undefined;
  switch (codigo) {
    case 'VALIDACAO':
    case C.hostBloqueado:
    case C.tlsObrigatorio:
    case C.pgVersaoIncompativel:
    case C.vectorIndisponivel:
    case C.privilegiosInsuficientes:
    case C.espacoInsuficiente:
      return new ErroHttp(422, codigo, msg, detalhes);
    case C.operacaoNaoEncontrada:
      return new ErroHttp(404, codigo, msg, detalhes);
    case C.operacaoExpirada:
    case C.operacaoDivergente:
    case C.preValidacaoObrigatoria:
    case C.sobrescritaNaoConfirmada:
    case C.operacaoEmAndamento:
    case C.bancoAnteriorIndisponivel:
      return new ErroHttp(409, codigo, msg, detalhes);
    case C.rollbackExecutado:
      return new ErroHttp(503, codigo, msg, detalhes);
    default:
      return new ErroHttp(503, codigo, msg, detalhes);
  }
}

function semCache(reply: FastifyReply): FastifyReply {
  return reply.header('cache-control', 'private, no-store');
}

export function registrarRotasBancoDados(app: FastifyInstance, dep: DepsBancoDadosPortal): void {
  const fonteReauth = dep.fonteReautenticar ?? fonteAcoesEmpresaNoBanco;
  const coletar = dep.coletarTelemetria ?? coletarTelemetriaSqlBanco;
  const relogio = dep.relogio ?? (() => new Date());
  const passosTotpMemoria = new Map<string, number>();
  // Rate limit de 10 req/min em /testar por superadmin (spec §4.7)
  const historicoTeste = new Map<string, number[]>();

  async function exigirMaster(req: FastifyRequest): Promise<AcessoPortalAutenticado & { tipo: 'super_admin' }> {
    const quem = await exigirSuperAdmin(dep.autenticar, req, null, MENSAGEM_SO_MASTER);
    if (dep.fontePlataforma.perfilDaSessao) {
      const perfil = await dep.fontePlataforma.perfilDaSessao(quem, dep.acessoPortal);
      if (perfil && perfil.perfil !== 'superadmin') {
        throw new ErroHttp(403, C.perfilSemAcesso, MENSAGEM_SO_MASTER);
      }
    }
    return quem;
  }

  async function lerEstadoTotp(quem: AcessoPortalAutenticado & { tipo: 'super_admin' }): Promise<EstadoTotpSuperAdmin> {
    if (!dep.lerTotpSuperAdmin) return { ativo: false };
    return dep.lerTotpSuperAdmin(quem);
  }

  /** Confirmação forte (RN-BD-14): senha Argon2id obrigatória + TOTP de 6 dígitos quando ativo na conta. */
  async function exigirConfirmacaoForte(
    quem: AcessoPortalAutenticado & { tipo: 'super_admin' },
    senha: string,
    codigoTotp: string | null | undefined,
  ): Promise<void> {
    const segredo = dep.segredoPlataforma();
    if (!segredo || segredo.length < 32) {
      throw new ErroHttp(503, CODIGOS_PORTAL.indisponivel, 'A confirmação de identidade está indisponível neste servidor.');
    }
    const r = await conferirSenhaDoSuperAdmin(
      { sessao_id: quem.sessao_id, senha, super_admin_id: quem.id },
      { acesso: dep.acessoPortal, segredo, fonte: fonteReauth, conferirSenha: dep.conferirSenha, relogio },
    );
    if (r.resultado === 'bloqueado') exigirChaveLivre(r.bloqueado_ate, r.agora);
    if (r.resultado !== 'ok') {
      throw new ErroHttp(403, C.reautenticacaoFalhou, 'Senha do Master incorreta.');
    }

    const totp = await lerEstadoTotp(quem);
    if (!totp.ativo) return;

    const codigoLimpo = codigoTotp?.trim() ?? '';
    if (!codigoLimpo) {
      throw new ErroHttp(403, C.totpObrigatorio, 'Informe o código 2FA (6 dígitos) da sua conta Master.');
    }
    let segredoBase32 = totp.segredoBase32 ?? null;
    if (!segredoBase32 && totp.segredoCifrado) {
      const chave = dep.chaveTotp?.();
      if (!chave) {
        throw new ErroHttp(503, CODIGOS_PORTAL.indisponivel, 'Chave de verificação 2FA ausente neste servidor.');
      }
      try {
        segredoBase32 = decifrarSegredoTotp(totp.segredoCifrado, chave, quem.id);
      } catch {
        throw new ErroHttp(503, CODIGOS_PORTAL.indisponivel, 'Não foi possível validar o 2FA da conta.');
      }
    }
    if (!segredoBase32) {
      throw new ErroHttp(503, CODIGOS_PORTAL.indisponivel, 'Segredo 2FA não disponível para validação.');
    }
    const ultimoPasso = Math.max(totp.ultimoPasso ?? -1, passosTotpMemoria.get(quem.id) ?? -1);
    const passoAceito = verificarCodigoTotp(segredoBase32, codigoLimpo, {
      agora: relogio(),
      ultimoPasso: ultimoPasso >= 0 ? ultimoPasso : null,
    });
    if (passoAceito === null) {
      throw new ErroHttp(403, C.totpInvalido, 'Código 2FA inválido, expirado ou já utilizado.');
    }
    passosTotpMemoria.set(quem.id, passoAceito);
    if (dep.registrarPassoTotp) await dep.registrarPassoTotp(quem.id, passoAceito);
  }

  function exigirControlador(): ClienteDbctl {
    if (!dep.clienteDbctl) {
      throw new ErroHttp(503, C.controladorIndisponivel, 'Controlador local macuxi-fdv-dbctl não configurado neste servidor.');
    }
    return dep.clienteDbctl;
  }

  function checarRateLimitTeste(superAdminId: string): void {
    const agoraMs = relogio().getTime();
    const janela = (historicoTeste.get(superAdminId) ?? []).filter((t) => agoraMs - t < 60_000);
    if (janela.length >= 10) {
      throw new ErroHttp(429, C.rateLimitExcedido, 'Limite de 10 testes de conexão por minuto atingido. Aguarde alguns segundos.');
    }
    janela.push(agoraMs);
    historicoTeste.set(superAdminId, janela);
  }

  async function auditarBanco(
    req: FastifyRequest,
    quem: AcessoPortalAutenticado & { tipo: 'super_admin' },
    acao: string,
    status: number,
  ): Promise<void> {
    try {
      await dep.fontePlataforma.auditar(
        {
          ...atorDaAuditoria(quem),
          tenant_id: null,
          acao,
          metodo: req.method,
          rota: req.routeOptions?.url ?? req.url.split('?')[0] ?? ROTAS_BANCO_DADOS.status,
          status,
          request_id: String(req.id),
          ip_prefixo: prefixoDoIp(req.ip),
        },
        dep.acessoPortal,
      );
    } catch {
      // falha de auditoria explícita não mascara o resultado já gravado no dbctl (onResponse também audita)
    }
  }

  // ---------- GET /v1/plataforma/banco/status ----------
  app.get(ROTAS_BANCO_DADOS.status, async (req, reply) => {
    const quem = await exigirMaster(req);
    const [sql, totpEstado, dbctlResp] = await Promise.all([
      dep.acessoApp ? coletar(dep.acessoApp) : Promise.resolve<TelemetriaSqlBanco>({
        conectado: false,
        latencia_ms: null,
        banco: dep.bancoPadrao ?? 'macuxi',
        versao_pg: null,
        tls_ativo: false,
        tls_versao: null,
        vector_versao: null,
        uso_bytes: 0,
        conexoes_ativas: 0,
        conexoes_totais: 0,
        conexoes_max: 100,
        ultima_migracao: null,
        total_migracoes: 0,
        rls_violacoes: 0,
        tabelas_protegidas_rls: 0,
        maiores_tabelas: [],
        papeis: [],
      }),
      lerEstadoTotp(quem),
      dep.clienteDbctl
        ? dep.clienteDbctl.chamar({ verbo: 'status', request_id: String(req.id), ator_id: quem.id }, { timeoutMs: 10_000 }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const ctlOk = Boolean(dbctlResp && dbctlResp.ok);
    const volumeGib = ctlOk && typeof dbctlResp?.volume_gib === 'number' ? dbctlResp.volume_gib : null;
    const usoPct = volumeGib ? Math.min(100, Math.round((sql.uso_bytes / (volumeGib * 1024 * 1024 * 1024)) * 1000) / 10) : null;
    const tlsModo =
      ctlOk && (dbctlResp?.tls_modo === 'verify-full' || dbctlResp?.tls_modo === 'require' || dbctlResp?.tls_modo === 'no-verify')
        ? dbctlResp.tls_modo
        : sql.tls_ativo
          ? 'require'
          : 'no-verify';

    const backupBruto = ctlOk && dbctlResp?.ultimo_backup_timer && typeof dbctlResp.ultimo_backup_timer === 'object'
      ? (dbctlResp.ultimo_backup_timer as Record<string, unknown>)
      : null;

    const normalizarUltimaViradaDbctl = (bruto: unknown): UltimaViradaBanco | null => {
      if (!bruto || typeof bruto !== 'object') return null;
      const parsed = UltimaViradaBancoSchema.safeParse(bruto);
      if (!parsed.success) return null;
      return {
        ...parsed.data,
        motivo: parsed.data.motivo ? redigirSegredosBanco(parsed.data.motivo) : null,
      };
    };

    const adminUsuarioDbctl =
      ctlOk && typeof dbctlResp?.admin_usuario === 'string' && dbctlResp.admin_usuario.trim().length > 0
        ? dbctlResp.admin_usuario.trim()
        : undefined;

    const resposta = StatusBancoRespostaSchema.parse({
      conectado: sql.conectado,
      latencia_ms: sql.latencia_ms,
      origem: ctlOk && dbctlResp?.origem === 'superadmin' ? 'superadmin' : 'secrets_github',
      controlador_disponivel: ctlOk,
      servidor: {
        host: ctlOk && typeof dbctlResp?.host === 'string' ? dbctlResp.host : dep.hostPadrao ?? 'localhost',
        porta: ctlOk && typeof dbctlResp?.porta === 'number' ? dbctlResp.porta : dep.portaPadrao ?? 5432,
        banco: sql.banco ?? (ctlOk && typeof dbctlResp?.banco === 'string' ? dbctlResp.banco : dep.bancoPadrao ?? 'macuxi'),
        ...(adminUsuarioDbctl ? { admin_usuario: adminUsuarioDbctl } : {}),
        versao_pg: sql.versao_pg,
        tls_ativo: sql.tls_ativo,
        tls_modo: tlsModo,
        tls_versao: sql.tls_versao,
        vector_versao: sql.vector_versao,
      },
      vector_versao: sql.vector_versao,
      recursos: {
        uso_bytes: sql.uso_bytes,
        volume_gib: volumeGib,
        uso_pct: usoPct,
        conexoes_ativas: sql.conexoes_ativas,
        conexoes_totais: sql.conexoes_totais,
        conexoes_max: sql.conexoes_max,
      },
      migracoes: {
        ultima_migracao: sql.ultima_migracao,
        total_aplicadas: sql.total_migracoes,
      },
      rls_violacoes: sql.rls_violacoes,
      tabelas_protegidas_rls: sql.tabelas_protegidas_rls,
      ultimo_backup_timer: {
        timer_ativo: Boolean(backupBruto?.timer_ativo),
        ultimo_em_utc: typeof backupBruto?.ultimo_em_utc === 'string' ? backupBruto.ultimo_em_utc : null,
        proximo_em_utc: typeof backupBruto?.proximo_em_utc === 'string' ? backupBruto.proximo_em_utc : null,
        situacao:
          backupBruto?.situacao === 'ok' ||
          backupBruto?.situacao === 'atrasado' ||
          backupBruto?.situacao === 'erro' ||
          backupBruto?.situacao === 'inativo'
            ? backupBruto.situacao
            : 'desconhecido',
        detalhe: typeof backupBruto?.detalhe === 'string' ? backupBruto.detalhe : null,
      },
      maiores_tabelas: sql.maiores_tabelas,
      papeis: sql.papeis,
      pode_reverter: Boolean(ctlOk && dbctlResp?.pode_reverter),
      banco_anterior: ctlOk && dbctlResp?.banco_anterior ? dbctlResp.banco_anterior : null,
      totp_ativo_conta: totpEstado.ativo,
      operacao_vm_em_andamento: Boolean(ctlOk && dbctlResp?.operacao_vm_em_andamento),
      ultima_virada: ctlOk ? normalizarUltimaViradaDbctl(dbctlResp?.ultima_virada) : null,
      atualizado_em_utc: relogio().toISOString(),
    });

    await auditarBanco(req, quem, 'sa.banco.status', 200);
    return semCache(reply).send(resposta);
  });

  // ---------- POST /v1/plataforma/banco/testar ----------
  app.post(ROTAS_BANCO_DADOS.testar, async (req, reply) => {
    const quem = await exigirMaster(req);
    checarRateLimitTeste(quem.id);
    const entrada = dep.validar(TestarBancoEntradaSchema, req.body, 'corpo') as z.output<typeof TestarBancoEntradaSchema>;
    const ctl = exigirControlador();
    const resp = await ctl.chamar(
      {
        verbo: 'testar',
        request_id: String(req.id),
        ator_id: quem.id,
        destino: entrada.destino,
        modo_preparo: entrada.modo_preparo,
      },
      { timeoutMs: 25_000 },
    );
    if (!resp.ok) {
      await auditarBanco(req, quem, 'sa.banco.testar.erro', 422);
      throw erroDoDbctl(resp, [entrada.destino.admin_senha, entrada.destino.ca_pem]);
    }
    const resumo = resumirDestinoSeguro(entrada.destino);
    const saida = TestarBancoRespostaSchema.parse({
      ok: true,
      operacao_id: resp.operacao_id,
      expira_em_utc: resp.expira_em_utc,
      destino: {
        host: resumo.host,
        porta: resumo.porta,
        banco: resumo.banco,
        volume_gib: resumo.volume_gib,
        tls_modo: resumo.tls_modo,
      },
      diagnostico: resp.diagnostico,
      ...(Array.isArray(resp.bancos_destino) ? { bancos_destino: resp.bancos_destino } : {}),
      ...(Array.isArray(resp.bancos_origem) ? { bancos_origem: resp.bancos_origem } : {}),
      ...(Array.isArray(resp.tabelas) ? { tabelas: resp.tabelas } : {}),
    });
    await auditarBanco(req, quem, 'sa.banco.testar', 200);
    return semCache(reply).send(saida);
  });

  // ---------- POST /v1/plataforma/banco/inspecionar ----------
  app.post(ROTAS_BANCO_DADOS.inspecionar, async (req, reply) => {
    const quem = await exigirMaster(req);
    const entrada = dep.validar(InspecionarBancoEntradaSchema, req.body, 'corpo') as z.output<typeof InspecionarBancoEntradaSchema>;
    const ctl = exigirControlador();
    const resp = await ctl.chamar(
      {
        verbo: 'inspecionar',
        request_id: String(req.id),
        ator_id: quem.id,
        destino: entrada.destino,
      },
      { timeoutMs: 30_000 },
    );
    if (!resp.ok) {
      await auditarBanco(req, quem, 'sa.banco.inspecionar.erro', 422);
      throw erroDoDbctl(resp, [entrada.destino.admin_senha, entrada.destino.ca_pem]);
    }
    const saida = InspecionarBancoRespostaSchema.parse({
      ok: true,
      banco_selecionado: resp.banco_selecionado,
      bancos_destino: resp.bancos_destino ?? [],
      bancos_origem: resp.bancos_origem ?? [],
      tabelas: resp.tabelas ?? [],
      atualizado_em_utc: resp.atualizado_em_utc,
    });
    await auditarBanco(req, quem, 'sa.banco.inspecionar', 200);
    return semCache(reply).send(saida);
  });

  // ---------- POST /v1/plataforma/banco/preparar ----------
  app.post(ROTAS_BANCO_DADOS.preparar, async (req, reply) => {
    const quem = await exigirMaster(req);
    const entrada = dep.validar(PrepararBancoEntradaSchema, req.body, 'corpo') as z.output<typeof PrepararBancoEntradaSchema>;
    if (entrada.modo_preparo === 'completo') {
      if (!entrada.senha_superadmin) {
        throw new ErroHttp(403, C.reautenticacaoFalhou, 'A preparação com cópia completa exige a senha atual da conta Master.');
      }
      await exigirConfirmacaoForte(quem, entrada.senha_superadmin, entrada.codigo_totp);
    }
    const ctl = exigirControlador();
    const resp = await ctl.chamar(
      {
        verbo: 'preparar',
        request_id: String(req.id),
        ator_id: quem.id,
        operacao_id: entrada.operacao_id,
        destino: entrada.destino,
        modo_preparo: entrada.modo_preparo,
        confirmar_sobrescrita: entrada.confirmar_sobrescrita,
      },
      { timeoutMs: 120_000 },
    );
    if (!resp.ok) {
      await auditarBanco(req, quem, 'sa.banco.preparar.erro', 409);
      throw erroDoDbctl(resp, [entrada.destino.admin_senha, entrada.destino.ca_pem, entrada.senha_superadmin]);
    }
    const saida = PrepararBancoRespostaSchema.parse({
      ok: true,
      operacao_id: resp.operacao_id,
      preparo_ok: true,
      resumo: resp.resumo,
    });
    await auditarBanco(req, quem, 'sa.banco.preparar', 200);
    return semCache(reply).send(saida);
  });

  // ---------- POST /v1/plataforma/banco/copiar ----------
  app.post(ROTAS_BANCO_DADOS.copiar, async (req, reply) => {
    const quem = await exigirMaster(req);
    const entrada = dep.validar(CopiarBancoEntradaSchema, req.body, 'corpo') as z.output<typeof CopiarBancoEntradaSchema>;
    await exigirConfirmacaoForte(quem, entrada.senha_superadmin, entrada.codigo_totp);
    const ctl = exigirControlador();
    const resp = await ctl.chamar(
      {
        verbo: 'copiar',
        request_id: String(req.id),
        ator_id: quem.id,
        ...(entrada.operacao_id ? { operacao_id: entrada.operacao_id } : {}),
        destino: entrada.destino,
        ...(entrada.banco_origem ? { banco_origem: entrada.banco_origem } : {}),
        confirmar_sobrescrita: entrada.confirmar_sobrescrita,
      },
      { timeoutMs: 20_000 },
    );
    if (!resp.ok) {
      await auditarBanco(req, quem, 'sa.banco.copiar.erro', 409);
      throw erroDoDbctl(resp, [entrada.destino.admin_senha, entrada.destino.ca_pem, entrada.senha_superadmin]);
    }
    const saida = CopiarBancoRespostaSchema.parse({
      ok: true,
      operacao_id: resp.operacao_id,
      operacao: resp.operacao,
    });
    await auditarBanco(req, quem, 'sa.banco.copiar', 202);
    return semCache(reply).code(202).send(saida);
  });

  // ---------- GET /v1/plataforma/banco/operacoes/:id ----------
  app.get(ROTAS_BANCO_DADOS.operacao, async (req, reply) => {
    const quem = await exigirMaster(req);
    const { id } = dep.validar(ParamsOperacaoSchema, req.params, 'params') as z.output<typeof ParamsOperacaoSchema>;
    const ctl = exigirControlador();
    const resp = await ctl.chamar(
      { verbo: 'operacao', request_id: String(req.id), ator_id: quem.id, operacao_id: id },
      { timeoutMs: 10_000 },
    );
    if (!resp.ok) {
      throw erroDoDbctl(resp);
    }
    const saida = ProgressoOperacaoBancoSchema.parse(resp.operacao);
    return semCache(reply).send(saida);
  });

  // ---------- POST /v1/plataforma/banco/ativar ----------
  app.post(ROTAS_BANCO_DADOS.ativar, async (req, reply) => {
    const quem = await exigirMaster(req);
    const entrada = dep.validar(AtivarBancoEntradaSchema, req.body, 'corpo') as z.output<typeof AtivarBancoEntradaSchema>;
    await exigirConfirmacaoForte(quem, entrada.senha_superadmin, entrada.codigo_totp);
    const ctl = exigirControlador();
    const resp = await ctl.chamar(
      {
        verbo: 'ativar',
        request_id: String(req.id),
        ator_id: quem.id,
        operacao_id: entrada.operacao_id,
        destino: entrada.destino,
      },
      { timeoutMs: 90_000 },
    );
    if (!resp.ok) {
      await auditarBanco(req, quem, resp.rollback_executado ? 'sa.banco.rollback' : 'sa.banco.ativar.erro', 503);
      throw erroDoDbctl(resp, [entrada.destino.admin_senha, entrada.destino.ca_pem, entrada.senha_superadmin]);
    }
    const saida = AtivarBancoRespostaSchema.parse({
      ok: true,
      ativado_em_utc: resp.ativado_em_utc,
      rollback_executado: false,
      versao_saude: resp.versao_saude ?? null,
      host: resp.host,
      porta: resp.porta,
      banco: resp.banco,
      tls_modo: resp.tls_modo,
    });
    await auditarBanco(req, quem, 'sa.banco.ativar', 200);
    return semCache(reply).send(saida);
  });

  // ---------- POST /v1/plataforma/banco/reverter ----------
  app.post(ROTAS_BANCO_DADOS.reverter, async (req, reply) => {
    const quem = await exigirMaster(req);
    const entrada = dep.validar(ReverterBancoEntradaSchema, req.body, 'corpo') as z.output<typeof ReverterBancoEntradaSchema>;
    await exigirConfirmacaoForte(quem, entrada.senha_superadmin, entrada.codigo_totp);
    const ctl = exigirControlador();
    const resp = await ctl.chamar(
      {
        verbo: 'reverter',
        request_id: String(req.id),
        ator_id: quem.id,
        ...(entrada.motivo ? { motivo: entrada.motivo } : {}),
      },
      { timeoutMs: 90_000 },
    );
    if (!resp.ok) {
      await auditarBanco(req, quem, 'sa.banco.reverter.erro', 409);
      throw erroDoDbctl(resp, [entrada.senha_superadmin]);
    }
    const saida = ReverterBancoRespostaSchema.parse({
      ok: true,
      revertido_em_utc: resp.revertido_em_utc,
      host: resp.host,
      porta: resp.porta,
      banco: resp.banco,
      tls_modo: resp.tls_modo,
      versao_saude: resp.versao_saude ?? null,
    });
    await auditarBanco(req, quem, 'sa.banco.reverter', 200);
    return semCache(reply).send(saida);
  });
}
