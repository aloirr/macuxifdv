/**
 * Rotas de Primeira Configuração (`/v1/setup/*`) e Painel E-mail SMTP (`/v1/plataforma/smtp/*`) do Macuxi FDV.
 * Paridade 1:1 com o Macuxi ERP.
 *
 * Garantias de segurança:
 * - Em `primeira_configuracao`, a API sobe um Fastify enxuto com `/v1/saude` e `/v1/setup/*`, sem chamar `lerConfigApp()`
 *   nem conectar ao PostgreSQL antes da etapa de banco estar concluída.
 * - Se `setup-concluido.json` existir (`manutencao_banco` ou `operacao`), TODAS as rotas `/v1/setup/*` respondem
 *   `403 SETUP_ENCERRADO` — o setup jamais é reaberto automaticamente se o banco cair no futuro.
 * - `POST /v1/setup/autorizar` consome código temporário de uso único via `macuxi-fdv-dbctl` e emite sessão efêmera (30 min).
 * - `/v1/plataforma/smtp/*` exige Superadmin Master autenticado (+ 2FA TOTP quando ativo na conta) e `Cache-Control: private, no-store`.
 * - Nenhuma rota jamais devolve a senha SMTP em texto puro (`StatusSmtpSchema` é estrito e sem campo `senha`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { hashSenha } from '@macuxi/db';
import {
  AutorizarSetupEntradaSchema,
  CODIGOS_BANCO_DADOS,
  CODIGOS_SETUP_SMTP,
  ConcluirSetupEntradaSchema,
  ConfigSmtpEntradaSchema,
  DestinoBancoSchema,
  EnviarTesteSmtpEntradaSchema,
  EnviarTesteSmtpRespostaSchema,
  EstadoSetupSchema,
  redigirSegredosBanco,
  ROTAS_SETUP,
  ROTAS_SMTP_PLATAFORMA,
  SERVICO_API_MACUXI,
  StatusSmtpSchema,
  TestarConexaoSmtpRespostaSchema,
  type AcessoBanco,
  type AcessoPortalAutenticado,
  type ModoServidor,
  type StatusSmtp,
} from '@macuxi/platform-sdk';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import pg from 'pg';
import { z, ZodError, type ZodTypeAny } from 'zod';
import { type ClienteDbctl, type RespostaDbctl } from '../banco-dados-cliente';
import type { EstadoTotpSuperAdmin } from '../banco-dados-portal';
import { decifrarSegredoTotp, verificarCodigoTotp } from '../banco-dados-totp';
import { mascararEmail } from '../cli/tenant';
import { ErroHttp } from '../erros';
import { atorDaAuditoria, prefixoDoIp, type FontePlataforma } from '../plataforma';
import { exigirSuperAdmin, type AutenticarPortal } from '../portal-comum';
import { setupJaConcluido } from './estado';

const CS = CODIGOS_SETUP_SMTP;
const CB = CODIGOS_BANCO_DADOS;
const COOKIE_SETUP = 'macuxi_setup_sessao';
const TTL_SESSAO_SETUP_MS = 30 * 60 * 1000;
const MENSAGEM_SO_MASTER_SMTP = 'Apenas o perfil Master da plataforma pode gerenciar as configurações de e-mail SMTP.';

const ParamsOperacaoSchema = z.object({ id: z.string().uuid('Identificador de operação inválido.') }).strict();
const BancoTestarSetupSchema = z
  .object({
    destino: DestinoBancoSchema,
    modo_preparo: z.enum(['superadmin', 'completo', 'primeira_instalacao']).default('primeira_instalacao'),
  })
  .strict();
const BancoPrepararSetupSchema = z
  .object({
    operacao_id: z.string().uuid('Execute o teste de conexão antes de preparar o banco.'),
    destino: DestinoBancoSchema,
    modo_preparo: z.enum(['superadmin', 'completo', 'primeira_instalacao']).default('primeira_instalacao'),
    confirmar_sobrescrita: z.boolean().optional().default(false),
  })
  .strict();
const BancoAtivarSetupSchema = z
  .object({
    operacao_id: z.string().uuid('Execute o teste ou preparo do banco antes de ativar.'),
    destino: DestinoBancoSchema,
  })
  .strict();
const ConfigSmtpPlataformaEntradaSchema = ConfigSmtpEntradaSchema.extend({
  codigo_totp: z.string().trim().regex(/^\d{6}$/, 'O código 2FA deve ter 6 dígitos numéricos.').optional().nullable(),
}).strict();
const PendenteSmtpPlataformaSchema = z
  .object({
    codigo_totp: z.string().trim().regex(/^\d{6}$/, 'O código 2FA deve ter 6 dígitos numéricos.').optional().nullable(),
  })
  .strict()
  .optional();

function semCache(reply: FastifyReply): FastifyReply {
  return reply.header('cache-control', 'private, no-store');
}

function validarLocal<S extends ZodTypeAny>(schema: S, valor: unknown, onde: string): z.infer<S> {
  const r = schema.safeParse(valor ?? {});
  if (!r.success) {
    throw new ErroHttp(400, 'VALIDACAO', `Dados inválidos em ${onde}.`, {
      problemas: r.error.issues.slice(0, 20).map((i) => ({ caminho: [onde, ...i.path].join('.'), mensagem: i.message })),
    });
  }
  return r.data;
}

function erroDoDbctlSetup(resp: RespostaDbctl, segredos: readonly (string | undefined | null)[] = []): ErroHttp {
  const codigo = typeof resp.codigo === 'string' ? resp.codigo : CB.controladorIndisponivel;
  const msg = redigirSegredosBanco(
    typeof resp.mensagem === 'string' && resp.mensagem.trim() ? resp.mensagem : 'Falha ao executar operação no controlador local.',
    segredos,
  );
  const detalhes = resp.rollback_executado !== undefined ? { rollback_executado: Boolean(resp.rollback_executado) } : undefined;
  switch (codigo) {
    case CS.setupEncerrado:
      return new ErroHttp(403, CS.setupEncerrado, msg, detalhes);
    case CS.codigoInvalido:
    case CS.codigoExpirado:
    case CS.codigoJaUsado:
      return new ErroHttp(403, codigo, msg, detalhes);
    case 'VALIDACAO':
    case CS.smtpSenhaObrigatoria:
    case CB.hostBloqueado:
    case CB.tlsObrigatorio:
    case CB.pgVersaoIncompativel:
    case CB.vectorIndisponivel:
    case CB.privilegiosInsuficientes:
    case CB.espacoInsuficiente:
    case CS.schemaInconsistente:
      return new ErroHttp(422, codigo, msg, detalhes);
    case CB.operacaoNaoEncontrada:
      return new ErroHttp(404, codigo, msg, detalhes);
    case CB.operacaoExpirada:
    case CB.operacaoDivergente:
    case CB.preValidacaoObrigatoria:
    case CB.sobrescritaNaoConfirmada:
    case CB.operacaoEmAndamento:
      return new ErroHttp(409, codigo, msg, detalhes);
    default:
      return new ErroHttp(503, codigo, msg, detalhes);
  }
}

function extrairTokenSessaoSetup(req: FastifyRequest): string | null {
  const headerToken = req.headers['x-macuxi-setup-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  const cookieHeader = req.headers.cookie;
  if (typeof cookieHeader === 'string') {
    for (const parte of cookieHeader.split(';')) {
      const [k, ...resto] = parte.trim().split('=');
      if (k === COOKIE_SETUP) {
        const val = resto.join('=').trim();
        if (val) return decodeURIComponent(val);
      }
    }
  }
  return null;
}

function normalizarStatusSmtp(bruto: Record<string, unknown>): StatusSmtp {
  const candidato: Record<string, unknown> = {
    status: bruto.status === 'ativo' ? 'ativo' : 'pendente',
    tem_senha: Boolean(bruto.tem_senha),
    escopo: bruto.escopo === 'ambos' ? 'ambos' : 'produto',
  };
  if (typeof bruto.host === 'string' && bruto.host) candidato.host = bruto.host;
  if (Number.isInteger(Number(bruto.porta)) && Number(bruto.porta) >= 1 && Number(bruto.porta) <= 65535) {
    candidato.porta = Number(bruto.porta);
  }
  if (bruto.tls === 'starttls' || bruto.tls === 'tls') candidato.tls = bruto.tls;
  if (typeof bruto.usuario === 'string' && bruto.usuario) candidato.usuario = bruto.usuario;
  if (typeof bruto.remetente === 'string' && bruto.remetente) candidato.remetente = bruto.remetente;
  if (typeof bruto.atualizado_em === 'string' && bruto.atualizado_em) candidato.atualizado_em = bruto.atualizado_em;
  if (bruto.ultimo_teste && typeof bruto.ultimo_teste === 'object') candidato.ultimo_teste = bruto.ultimo_teste;
  return StatusSmtpSchema.parse(candidato);
}

function lerEnvArquivo(caminho: string): Record<string, string> {
  if (!existsSync(caminho)) return {};
  const out: Record<string, string> = {};
  for (const linha of readFileSync(caminho, 'utf8').split(/\r?\n/)) {
    const l = linha.trim();
    if (!l || l.startsWith('#')) continue;
    const eq = l.indexOf('=');
    if (eq <= 0) continue;
    out[l.slice(0, eq).trim()] = l.slice(eq + 1).trim();
  }
  return out;
}

/** Cria o 1º Superadmin no banco ativo usando `plataforma.criar_super_admin` pela conexão admin materializada. */
export async function criarPrimeiroSuperAdminNoBanco(
  entrada: { nome: string; email: string; senha: string },
  op: { dirApp?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<{ super_admin_id: string | null; resultado: string }> {
  const env = op.env ?? process.env;
  const dirApp = op.dirApp ?? env.MACUXI_DIR ?? '/opt/macuxi';
  const bancoEnv = lerEnvArquivo(path.join(dirApp, 'banco.env'));
  const adminEnv = lerEnvArquivo(path.join(dirApp, 'admin.env'));

  const host = bancoEnv.MACUXI_PG_HOST || env.MACUXI_PG_HOST;
  const porta = Number(bancoEnv.MACUXI_PG_PORTA || env.MACUXI_PG_PORTA || 5432);
  const banco = bancoEnv.MACUXI_PG_BANCO || env.MACUXI_PG_BANCO || 'macuxi';
  const usuario = adminEnv.MACUXI_PG_ADMIN_USUARIO || env.MACUXI_PG_ADMIN_USUARIO;
  const senhaAdmin = adminEnv.MACUXI_PG_ADMIN_SENHA || env.MACUXI_PG_ADMIN_SENHA;
  if (!host || !usuario || !senhaAdmin) {
    throw new ErroHttp(409, CS.bancoPendente, 'Banco de dados ainda não está ativo para criar o primeiro Superadmin.');
  }

  const caPath = path.join(dirApp, 'certs', 'dbaas-ca.pem');
  const ssl = existsSync(caPath) ? { ca: readFileSync(caPath, 'utf8'), rejectUnauthorized: true } : { rejectUnauthorized: false };
  const senhaHash = await hashSenha(entrada.senha);

  const client = new pg.Client({
    host,
    port: porta,
    database: banco,
    user: usuario,
    password: senhaAdmin,
    ssl,
    application_name: 'macuxi-fdv-setup',
    connectionTimeoutMillis: 10_000,
  });
  await client.connect();
  try {
    await client.query('begin');
    const payload = JSON.stringify({
      acao: 'criar',
      email: entrada.email.trim().toLowerCase(),
      nome: entrada.nome.trim(),
      senha_hash: senhaHash,
    });
    const r = await client.query<{ r: { resultado?: string; super_admin_id?: string | null } }>(
      'select plataforma.criar_super_admin($1::jsonb) as r',
      [payload],
    );
    await client.query('commit');
    const res = r.rows[0]?.r ?? {};
    return {
      resultado: typeof res.resultado === 'string' ? res.resultado : 'criado',
      super_admin_id: typeof res.super_admin_id === 'string' ? res.super_admin_id : null,
    };
  } catch (e) {
    await client.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    await client.end().catch(() => undefined);
  }
}

export interface DepsRotasSetup {
  modo: ModoServidor;
  clienteDbctl: ClienteDbctl | null;
  caminhoSetupConcluido?: string;
  env?: NodeJS.ProcessEnv;
  relogio?: () => Date;
  criarPrimeiroSuperAdmin?: (entrada: { nome: string; email: string; senha: string }) => Promise<{ super_admin_id: string | null; resultado: string }>;
  /** Em produção, concluir o setup pode recriar api/worker para entrar em modo operacao (padrão: true fora de testes). */
  recriarServicosAoConcluir?: boolean;
}

/**
 * Registra as rotas `/v1/setup/*` no Fastify (modo `primeira_configuracao` ou `manutencao_banco`).
 */
export function registrarRotasSetup(app: FastifyInstance, dep: DepsRotasSetup): void {
  const relogio = dep.relogio ?? (() => new Date());
  const sessoes = new Map<string, number>();

  function estaEncerrado(): boolean {
    if (dep.modo !== 'primeira_configuracao') return true;
    return setupJaConcluido(dep.env ?? process.env, {
      ...(dep.caminhoSetupConcluido ? { caminhoSetupConcluido: dep.caminhoSetupConcluido } : {}),
    });
  }

  function exigirSetupAberto(): void {
    if (estaEncerrado()) {
      throw new ErroHttp(
        403,
        CS.setupEncerrado,
        'A primeira configuração já foi concluída nesta instalação e não pode ser reaberta.',
      );
    }
  }

  function exigirDbctl(): ClienteDbctl {
    if (!dep.clienteDbctl) {
      throw new ErroHttp(503, CB.controladorIndisponivel, 'Controlador local macuxi-fdv-dbctl não configurado neste servidor.');
    }
    return dep.clienteDbctl;
  }

  function sessaoValida(req: FastifyRequest): boolean {
    const token = extrairTokenSessaoSetup(req);
    if (!token) return false;
    const exp = sessoes.get(token);
    if (!exp) return false;
    if (relogio().getTime() > exp) {
      sessoes.delete(token);
      return false;
    }
    return true;
  }

  function exigirSessaoSetup(req: FastifyRequest): void {
    exigirSetupAberto();
    if (!sessaoValida(req)) {
      throw new ErroHttp(401, CS.setupNaoAutorizado, 'Autorize a sessão com o código temporário da VM antes de continuar.');
    }
  }

  // GET /v1/setup/estado
  app.get(ROTAS_SETUP.estado, async (req, reply) => {
    semCache(reply);
    exigirSetupAberto();
    const dbctl = dep.clienteDbctl;
    let st: RespostaDbctl | null = null;
    if (dbctl) {
      st = await dbctl.chamar({ verbo: 'setup_status', request_id: String(req.id) });
      if (st.ok && st.setup_concluido === true) {
        throw new ErroHttp(403, CS.setupEncerrado, 'A primeira configuração já foi concluída nesta instalação.');
      }
    }
    const bancoAtivo = Boolean(st?.ok && st.banco_ativo === true);
    const smtpAtivo = st?.ok && st.smtp_status === 'ativo';
    return EstadoSetupSchema.parse({
      modo: 'primeira_configuracao',
      sessao_autenticada: sessaoValida(req),
      produto: 'fdv',
      etapas: {
        banco: bancoAtivo ? 'ativo' : 'pendente',
        smtp: smtpAtivo ? 'ativo' : 'pendente',
        superadmin: 'pendente',
      },
      ...(st?.banco_resumo && typeof st.banco_resumo === 'object' ? { banco_resumo: st.banco_resumo } : {}),
      ...(st?.smtp_resumo && typeof st.smtp_resumo === 'object' ? { smtp_resumo: st.smtp_resumo } : {}),
    });
  });

  // POST /v1/setup/autorizar
  app.post(ROTAS_SETUP.autorizar, async (req, reply) => {
    semCache(reply);
    exigirSetupAberto();
    const corpo = validarLocal(AutorizarSetupEntradaSchema, req.body, 'corpo');
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar({
      verbo: 'setup_consumir_codigo',
      codigo: corpo.codigo,
      request_id: String(req.id),
    });
    if (!resp.ok) throw erroDoDbctlSetup(resp, [corpo.codigo]);

    const token = randomBytes(32).toString('hex');
    const expiraEmMs = relogio().getTime() + TTL_SESSAO_SETUP_MS;
    sessoes.set(token, expiraEmMs);
    const expiraEm = new Date(expiraEmMs).toISOString();
    reply.header('set-cookie', `${COOKIE_SETUP}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${Math.floor(TTL_SESSAO_SETUP_MS / 1000)}`);
    return { ok: true, autorizado: true, token, expira_em: expiraEm };
  });

  // POST /v1/setup/banco/testar
  app.post(ROTAS_SETUP.bancoTestar, async (req, reply) => {
    semCache(reply);
    exigirSessaoSetup(req);
    const corpo = validarLocal(BancoTestarSetupSchema, req.body, 'corpo');
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar(
      {
        verbo: 'testar',
        destino: corpo.destino as unknown as Record<string, unknown>,
        modo_preparo: corpo.modo_preparo,
        request_id: String(req.id),
      },
      { timeoutMs: 30_000 },
    );
    if (!resp.ok) throw erroDoDbctlSetup(resp, [corpo.destino.admin_senha, corpo.destino.ca_pem]);
    return resp;
  });

  // POST /v1/setup/banco/preparar
  app.post(ROTAS_SETUP.bancoPreparar, async (req, reply) => {
    semCache(reply);
    exigirSessaoSetup(req);
    const corpo = validarLocal(BancoPrepararSetupSchema, req.body, 'corpo');
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar(
      {
        verbo: 'preparar',
        operacao_id: corpo.operacao_id,
        destino: corpo.destino as unknown as Record<string, unknown>,
        modo_preparo: corpo.modo_preparo,
        confirmar_sobrescrita: corpo.confirmar_sobrescrita,
        request_id: String(req.id),
      },
      { timeoutMs: 180_000 },
    );
    if (!resp.ok) throw erroDoDbctlSetup(resp, [corpo.destino.admin_senha, corpo.destino.ca_pem]);
    return resp;
  });

  // POST /v1/setup/banco/ativar
  app.post(ROTAS_SETUP.bancoAtivar, async (req, reply) => {
    semCache(reply);
    exigirSessaoSetup(req);
    const corpo = validarLocal(BancoAtivarSetupSchema, req.body, 'corpo');
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar(
      {
        verbo: 'ativar',
        operacao_id: corpo.operacao_id,
        destino: corpo.destino as unknown as Record<string, unknown>,
        request_id: String(req.id),
      },
      { timeoutMs: 120_000 },
    );
    if (!resp.ok) throw erroDoDbctlSetup(resp, [corpo.destino.admin_senha, corpo.destino.ca_pem]);
    return resp;
  });

  // GET /v1/setup/banco/operacao/:id
  app.get(ROTAS_SETUP.bancoOperacao, async (req, reply) => {
    semCache(reply);
    exigirSessaoSetup(req);
    const params = validarLocal(ParamsOperacaoSchema, req.params, 'params');
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar({ verbo: 'operacao', operacao_id: params.id, request_id: String(req.id) });
    if (!resp.ok) throw erroDoDbctlSetup(resp);
    return resp;
  });

  // GET /v1/setup/smtp
  app.get(ROTAS_SETUP.smtp, async (req, reply) => {
    semCache(reply);
    exigirSessaoSetup(req);
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar({ verbo: 'email_status', request_id: String(req.id) });
    if (!resp.ok) throw erroDoDbctlSetup(resp);
    return normalizarStatusSmtp(resp);
  });

  // POST /v1/setup/smtp/testar-conexao
  app.post(ROTAS_SETUP.smtpTestarConexao, async (req, reply) => {
    semCache(reply);
    exigirSessaoSetup(req);
    const corpo = validarLocal(ConfigSmtpEntradaSchema, req.body, 'corpo');
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar(
      { verbo: 'email_testar_conexao', smtp: corpo as unknown as Record<string, unknown>, request_id: String(req.id) },
      { timeoutMs: 30_000 },
    );
    if (!resp.ok && typeof resp.categoria !== 'string') throw erroDoDbctlSetup(resp, [corpo.senha]);
    return TestarConexaoSmtpRespostaSchema.parse({
      ok: Boolean(resp.ok),
      categoria: resp.categoria ?? 'rede_porta',
      mensagem: String(resp.mensagem ?? ''),
      latencia_ms: Math.max(0, Number(resp.latencia_ms ?? 0)),
    });
  });

  // POST /v1/setup/smtp/enviar-teste
  app.post(ROTAS_SETUP.smtpEnviarTeste, async (req, reply) => {
    semCache(reply);
    exigirSessaoSetup(req);
    const corpo = validarLocal(EnviarTesteSmtpEntradaSchema, req.body, 'corpo');
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar(
      {
        verbo: 'email_enviar_teste',
        smtp: corpo as unknown as Record<string, unknown>,
        destinatario: corpo.destinatario,
        request_id: String(req.id),
      },
      { timeoutMs: 30_000 },
    );
    if (!resp.ok && typeof resp.categoria !== 'string') throw erroDoDbctlSetup(resp, [corpo.senha]);
    return EnviarTesteSmtpRespostaSchema.parse({
      ok: Boolean(resp.ok),
      categoria: resp.categoria ?? 'rede_porta',
      mensagem: String(resp.mensagem ?? ''),
      aceita_pelo_servidor: Boolean(resp.ok && resp.aceita_pelo_servidor === true),
      latencia_ms: Math.max(0, Number(resp.latencia_ms ?? 0)),
    });
  });

  // POST /v1/setup/smtp/salvar
  app.post(ROTAS_SETUP.smtpSalvar, async (req, reply) => {
    semCache(reply);
    exigirSessaoSetup(req);
    const corpo = validarLocal(ConfigSmtpEntradaSchema, req.body, 'corpo');
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar(
      {
        verbo: 'email_salvar',
        smtp: corpo as unknown as Record<string, unknown>,
        aplicar_servicos: false,
        request_id: String(req.id),
      },
      { timeoutMs: 60_000 },
    );
    if (!resp.ok) throw erroDoDbctlSetup(resp, [corpo.senha]);
    return normalizarStatusSmtp(resp);
  });

  // POST /v1/setup/smtp/pendente
  app.post(ROTAS_SETUP.smtpPendente, async (req, reply) => {
    semCache(reply);
    exigirSessaoSetup(req);
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar({
      verbo: 'email_pendente',
      aplicar_servicos: false,
      request_id: String(req.id),
    });
    if (!resp.ok) throw erroDoDbctlSetup(resp);
    return normalizarStatusSmtp(resp);
  });

  // POST /v1/setup/concluir
  app.post(ROTAS_SETUP.concluir, async (req, reply) => {
    semCache(reply);
    exigirSessaoSetup(req);
    const corpo = validarLocal(ConcluirSetupEntradaSchema, req.body, 'corpo');
    const dbctl = exigirDbctl();

    const st = await dbctl.chamar({ verbo: 'setup_status', request_id: String(req.id) });
    if (!st.ok) throw erroDoDbctlSetup(st);
    if (st.setup_concluido === true) {
      throw new ErroHttp(403, CS.setupEncerrado, 'A primeira configuração já foi concluída.');
    }
    if (st.banco_ativo !== true) {
      throw new ErroHttp(409, CS.bancoPendente, 'Configure e ative o banco de dados antes de concluir a primeira configuração.');
    }

    let saRes: { super_admin_id: string | null; resultado: string };
    if (dep.criarPrimeiroSuperAdmin) {
      saRes = await dep.criarPrimeiroSuperAdmin({ nome: corpo.nome, email: corpo.email, senha: corpo.senha });
    } else {
      const senhaHash = await hashSenha(corpo.senha);
      const rSa = await dbctl.chamar(
        {
          verbo: 'setup_criar_superadmin',
          nome: corpo.nome.trim(),
          email: corpo.email.trim().toLowerCase(),
          senha_hash: senhaHash,
          request_id: String(req.id),
        },
        { timeoutMs: 30_000 },
      );
      if (rSa.ok) {
        saRes = {
          resultado: typeof rSa.resultado === 'string' ? rSa.resultado : 'criado',
          super_admin_id: typeof rSa.super_admin_id === 'string' ? rSa.super_admin_id : null,
        };
      } else if (rSa.codigo === 'VERBO_INVALIDO') {
        saRes = await criarPrimeiroSuperAdminNoBanco({ nome: corpo.nome, email: corpo.email, senha: corpo.senha }, { env: dep.env });
      } else {
        throw erroDoDbctlSetup(rSa, [corpo.senha, senhaHash]);
      }
    }

    const concl = await dbctl.chamar(
      {
        verbo: 'setup_concluir',
        superadmin_email_mascarado: mascararEmail(corpo.email),
        recriar_servicos: dep.recriarServicosAoConcluir ?? false,
        request_id: String(req.id),
      },
      { timeoutMs: 90_000 },
    );
    if (!concl.ok) throw erroDoDbctlSetup(concl, [corpo.senha]);

    sessoes.clear();
    reply.header('set-cookie', `${COOKIE_SETUP}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0`);
    return {
      ok: true,
      produto: 'fdv',
      concluido_em: concl.concluido_em,
      super_admin_id: saRes.super_admin_id,
    };
  });
}

/**
 * Registra guarda definitiva `/v1/setup/*` retornando `403 SETUP_ENCERRADO` quando a API está em modo `operacao`.
 */
export function registrarRotasSetupBloqueado(app: FastifyInstance): void {
  const bloquear = async (_req: FastifyRequest, reply: FastifyReply) => {
    semCache(reply);
    return reply.code(403).send({
      codigo: CS.setupEncerrado,
      mensagem: 'A primeira configuração já foi concluída nesta instalação e não pode ser reaberta.',
    });
  };
  app.all('/v1/setup', bloquear);
  app.all('/v1/setup/*', bloquear);
}

export interface OpcoesAppSetup extends DepsRotasSetup {
  versao?: string;
  trustProxy?: FastifyServerOptions['trustProxy'];
  logger?: FastifyServerOptions['logger'];
}

/**
 * Sobe uma instância Fastify enxuta em modo `primeira_configuracao` (ou `manutencao_banco`),
 * sem chamar `lerConfigApp()` nem abrir conexões PostgreSQL.
 */
export function criarAppSetup(op: OpcoesAppSetup): FastifyInstance {
  const app = Fastify({
    logger: op.logger ?? false,
    trustProxy: op.trustProxy ?? false,
    genReqId: (req) => {
      const h = req.headers['x-request-id'];
      return typeof h === 'string' && /^[0-9a-f-]{36}$/i.test(h) ? h : randomUUID();
    },
  });

  app.setErrorHandler((erro, req, reply) => {
    if (erro instanceof ErroHttp) return reply.code(erro.status).send(erro.corpo());
    if (erro instanceof ZodError) return reply.code(400).send({ codigo: 'VALIDACAO', mensagem: 'Dados inválidos.' });
    req.log.error({ err: erro }, 'erro no servidor de setup');
    return reply.code(500).send({ codigo: 'ERRO_INTERNO', mensagem: 'Erro interno na primeira configuração.' });
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ codigo: 'NAO_ENCONTRADO', mensagem: 'Rota não encontrada.' }));

  const versao = op.versao ?? (process.env.MACUXI_VERSAO || '0.0.0');
  app.get('/v1/saude', async (_req, reply) => {
    semCache(reply);
    const modoEfetivo: ModoServidor =
      op.modo === 'primeira_configuracao' &&
      !setupJaConcluido(op.env ?? process.env, {
        ...(op.caminhoSetupConcluido ? { caminhoSetupConcluido: op.caminhoSetupConcluido } : {}),
      })
        ? 'primeira_configuracao'
        : 'manutencao_banco';
    return {
      ok: true,
      servico: SERVICO_API_MACUXI,
      versao,
      modo: modoEfetivo,
      dependencias: {
        banco: modoEfetivo === 'primeira_configuracao' ? 'pendente' : 'falha',
      },
    };
  });

  registrarRotasSetup(app, op);
  return app;
}

// ---------- Rotas pós-setup `/v1/plataforma/smtp/*` (Painel E-mail SMTP) ----------

export interface DepsSmtpPlataforma {
  autenticar: AutenticarPortal;
  acessoPortal: AcessoBanco;
  fontePlataforma: FontePlataforma;
  validar(schema: z.ZodTypeAny, valor: unknown, onde: string): unknown;
  clienteDbctl: ClienteDbctl | null;
  chaveTotp?: () => string | undefined;
  lerTotpSuperAdmin?: (quem: AcessoPortalAutenticado & { tipo: 'super_admin' }) => Promise<EstadoTotpSuperAdmin>;
  registrarPassoTotp?: (superAdminId: string, passo: number) => Promise<void>;
  relogio?: () => Date;
}

/**
 * Registra as rotas pós-setup `/v1/plataforma/smtp/*` exigindo Superadmin Master autenticado
 * (+ 2FA TOTP quando ativo na conta para alterações `salvar` e `pendente`), sem nunca devolver a senha.
 */
export function registrarRotasSmtpPlataforma(app: FastifyInstance, dep: DepsSmtpPlataforma): void {
  const relogio = dep.relogio ?? (() => new Date());
  const passosTotpMemoria = new Map<string, number>();

  async function exigirMaster(req: FastifyRequest): Promise<AcessoPortalAutenticado & { tipo: 'super_admin' }> {
    const quem = await exigirSuperAdmin(dep.autenticar, req, null, MENSAGEM_SO_MASTER_SMTP);
    if (dep.fontePlataforma.perfilDaSessao) {
      const perfil = await dep.fontePlataforma.perfilDaSessao(quem, dep.acessoPortal);
      if (perfil && perfil.perfil !== 'superadmin') {
        throw new ErroHttp(403, CB.perfilSemAcesso, MENSAGEM_SO_MASTER_SMTP);
      }
    }
    return quem;
  }

  async function exigirTotpSeAtivo(
    quem: AcessoPortalAutenticado & { tipo: 'super_admin' },
    codigoTotp: string | null | undefined,
  ): Promise<void> {
    if (!dep.lerTotpSuperAdmin) return;
    const totp = await dep.lerTotpSuperAdmin(quem);
    if (!totp.ativo) return;
    const codigoLimpo = codigoTotp?.trim() ?? '';
    if (!codigoLimpo) {
      throw new ErroHttp(403, CB.totpObrigatorio, 'Informe o código 2FA (6 dígitos) da sua conta Master.');
    }
    let segredoBase32 = totp.segredoBase32 ?? null;
    if (!segredoBase32 && totp.segredoCifrado) {
      const chave = dep.chaveTotp?.();
      if (!chave) throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Chave de verificação 2FA ausente neste servidor.');
      try {
        segredoBase32 = decifrarSegredoTotp(totp.segredoCifrado, chave, quem.id);
      } catch {
        throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Não foi possível validar o 2FA da conta.');
      }
    }
    if (!segredoBase32) throw new ErroHttp(503, 'PORTAL_INDISPONIVEL', 'Segredo 2FA indisponível.');
    const ultimoPasso = Math.max(totp.ultimoPasso ?? -1, passosTotpMemoria.get(quem.id) ?? -1);
    const passoAceito = verificarCodigoTotp(segredoBase32, codigoLimpo, {
      agora: relogio(),
      ultimoPasso: ultimoPasso >= 0 ? ultimoPasso : null,
    });
    if (passoAceito === null) {
      throw new ErroHttp(403, CB.totpInvalido, 'Código 2FA inválido, expirado ou já utilizado.');
    }
    passosTotpMemoria.set(quem.id, passoAceito);
    if (dep.registrarPassoTotp) await dep.registrarPassoTotp(quem.id, passoAceito);
  }

  function exigirDbctl(): ClienteDbctl {
    if (!dep.clienteDbctl) {
      throw new ErroHttp(503, CB.controladorIndisponivel, 'Controlador local macuxi-fdv-dbctl não configurado neste servidor.');
    }
    return dep.clienteDbctl;
  }

  async function auditarSmtp(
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
          rota: req.routeOptions?.url ?? req.url.split('?')[0] ?? ROTAS_SMTP_PLATAFORMA.status,
          status,
          request_id: String(req.id),
          ip_prefixo: prefixoDoIp(req.ip),
        },
        dep.acessoPortal,
      );
    } catch {
      // auditoria não mascara resultado já aplicado no dbctl
    }
  }

  app.get(ROTAS_SMTP_PLATAFORMA.status, async (req, reply) => {
    semCache(reply);
    await exigirMaster(req);
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar({ verbo: 'email_status', request_id: String(req.id) });
    if (!resp.ok) throw erroDoDbctlSetup(resp);
    return normalizarStatusSmtp(resp);
  });

  app.post(ROTAS_SMTP_PLATAFORMA.testarConexao, async (req, reply) => {
    semCache(reply);
    const quem = await exigirMaster(req);
    const corpo = dep.validar(ConfigSmtpEntradaSchema, req.body, 'corpo') as z.infer<typeof ConfigSmtpEntradaSchema>;
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar(
      {
        verbo: 'email_testar_conexao',
        smtp: corpo as unknown as Record<string, unknown>,
        ator_id: quem.id,
        request_id: String(req.id),
      },
      { timeoutMs: 30_000 },
    );
    if (!resp.ok && typeof resp.categoria !== 'string') throw erroDoDbctlSetup(resp, [corpo.senha]);
    await auditarSmtp(req, quem, 'sa.smtp.testar_conexao', 200);
    return TestarConexaoSmtpRespostaSchema.parse({
      ok: Boolean(resp.ok),
      categoria: resp.categoria ?? 'rede_porta',
      mensagem: String(resp.mensagem ?? ''),
      latencia_ms: Math.max(0, Number(resp.latencia_ms ?? 0)),
    });
  });

  app.post(ROTAS_SMTP_PLATAFORMA.enviarTeste, async (req, reply) => {
    semCache(reply);
    const quem = await exigirMaster(req);
    const corpo = dep.validar(EnviarTesteSmtpEntradaSchema, req.body, 'corpo') as z.infer<typeof EnviarTesteSmtpEntradaSchema>;
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar(
      {
        verbo: 'email_enviar_teste',
        smtp: corpo as unknown as Record<string, unknown>,
        destinatario: corpo.destinatario,
        ator_id: quem.id,
        request_id: String(req.id),
      },
      { timeoutMs: 30_000 },
    );
    if (!resp.ok && typeof resp.categoria !== 'string') throw erroDoDbctlSetup(resp, [corpo.senha]);
    await auditarSmtp(req, quem, 'sa.smtp.enviar_teste', 200);
    return EnviarTesteSmtpRespostaSchema.parse({
      ok: Boolean(resp.ok),
      categoria: resp.categoria ?? 'rede_porta',
      mensagem: String(resp.mensagem ?? ''),
      aceita_pelo_servidor: Boolean(resp.ok && resp.aceita_pelo_servidor === true),
      latencia_ms: Math.max(0, Number(resp.latencia_ms ?? 0)),
    });
  });

  app.post(ROTAS_SMTP_PLATAFORMA.salvar, async (req, reply) => {
    semCache(reply);
    const quem = await exigirMaster(req);
    const corpo = dep.validar(ConfigSmtpPlataformaEntradaSchema, req.body, 'corpo') as z.infer<typeof ConfigSmtpPlataformaEntradaSchema>;
    await exigirTotpSeAtivo(quem, corpo.codigo_totp);
    const { codigo_totp: _omit, ...smtp } = corpo;
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar(
      {
        verbo: 'email_salvar',
        smtp: smtp as unknown as Record<string, unknown>,
        aplicar_servicos: true,
        ator_id: quem.id,
        request_id: String(req.id),
      },
      { timeoutMs: 120_000 },
    );
    if (!resp.ok) throw erroDoDbctlSetup(resp, [smtp.senha]);
    await auditarSmtp(req, quem, 'sa.smtp.salvar', 200);
    return normalizarStatusSmtp(resp);
  });

  app.post(ROTAS_SMTP_PLATAFORMA.pendente, async (req, reply) => {
    semCache(reply);
    const quem = await exigirMaster(req);
    const corpo = dep.validar(PendenteSmtpPlataformaSchema, req.body, 'corpo') as z.infer<typeof PendenteSmtpPlataformaSchema>;
    await exigirTotpSeAtivo(quem, corpo?.codigo_totp);
    const dbctl = exigirDbctl();
    const resp = await dbctl.chamar(
      {
        verbo: 'email_pendente',
        aplicar_servicos: true,
        ator_id: quem.id,
        request_id: String(req.id),
      },
      { timeoutMs: 120_000 },
    );
    if (!resp.ok) throw erroDoDbctlSetup(resp);
    await auditarSmtp(req, quem, 'sa.smtp.pendente', 200);
    return normalizarStatusSmtp(resp);
  });
}
