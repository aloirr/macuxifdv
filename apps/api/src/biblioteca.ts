/**
 * Rotas da Biblioteca de Conhecimento (`/v1/biblioteca/*`) e do Suporte Técnico (`/v1/suporte/chamados`) — T-0251.
 *
 * - RN-BIB-01: autentica pelo e-mail único todo usuário ativo do Time (vendedor, promotor, supervisor, gerente,
 *   assistente, analista, admin e superadmin), sem Código da empresa, preservando RN-CORE-33 no BKO/Plataforma.
 * - RN-BIB-02: filtra o grupo `Técnico` no SQL e no domínio ANTES da listagem, ranking e síntese; retorna `403`
 *   em leitura direta por URL sem vazar título nem trecho.
 * - Suporte Técnico: registra protocolo e envia e-mail interno para `suporte@macuxifdv.com.br` com os dados
 *   cadastrais do usuário logado e da empresa.
 */
import crypto from 'node:crypto';
import {
  BibliotecaEsqueciSenhaEntrada,
  BibliotecaLoginEntrada,
  BibliotecaManualDetalheSchema,
  BibliotecaManualResumoSchema,
  BibliotecaPesquisaEntrada,
  BibliotecaSessaoResposta,
  EMAIL_SUPORTE_TECNICO,
  SuporteChamadoEntrada,
  SuporteChamadoResposta,
  montarEmailSuporteTecnico,
  perfilPodeEntrarNaBiblioteca,
  perfilPodeVerTecnicoNaBiblioteca,
  sintetizarRespostaBiblioteca,
  type AcessoBanco,
  type BibliotecaUsuario,
  type LogRota,
  type TransporteEmail,
} from '@macuxi/platform-sdk';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ErroHttp } from './erros';
import { criarContadorFalhas, criarLimitador, recusarPorLimite } from './limitador';
import type { AutenticarPortal } from './portal-comum';

const AUD_BIBLIOTECA = 'macuxi-biblioteca';
const TTL_SESSAO_SEG = 12 * 60 * 60;

/**
 * Hash Argon2id PHC válido com os mesmos parâmetros OWASP de `@macuxi/db` (`m=19456, t=2, p=1`).
 * Usado quando o e-mail não existe para manter tempo de verificação constante (elimina oráculo de timing).
 */
export const HASH_DUMMY_BIBLIOTECA =
  '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

const MAX_FALHAS_CONTA_PADRAO = 5;
const JANELA_BLOQUEIO_CONTA_PADRAO_MS = 15 * 60_000;
const TETO_BLOQUEIO_CONTA_MS = 60 * 60_000;
const MAX_FALHAS_IP_PADRAO = 30;
const JANELA_FALHAS_IP_PADRAO_MS = 5 * 60_000;
const MAX_ESQUECI_IP_PADRAO = 5;
const JANELA_ESQUECI_IP_PADRAO_MS = 15 * 60_000;
const MAX_ESQUECI_EMAIL_PADRAO = 3;
const JANELA_ESQUECI_EMAIL_PADRAO_MS = 60 * 60_000;

export type OrigemContaBiblioteca = 'usuario' | 'superadmin';

export interface EntradaRecuperacaoSenhaBiblioteca {
  readonly email: string;
  readonly ip: string;
  readonly requestId: string;
  readonly agora: Date;
  readonly log: LogRota;
}

export interface OpcoesRotasBiblioteca {
  banco: AcessoBanco | null;
  validarSenha: (senha: string, hash: string) => boolean | Promise<boolean>;
  segredoJwt: () => string;
  autenticarPortal?: AutenticarPortal;
  verificarTokenBko?: (token: string) => Promise<{
    usuarioId: string;
    tenantId: string;
    perfil: string;
    email?: string;
    nome?: string;
    empresaNome?: string;
  } | null>;
  transporteEmail?: TransporteEmail | null;
  /** Fluxo real de recuperação de senha (ex.: rota pública `auth/senha/esqueci` do Core). */
  solicitarRecuperacaoSenha?: (entrada: EntradaRecuperacaoSenhaBiblioteca) => Promise<void>;
  /** Relógio injetável (testes). */
  relogio?: () => Date;
  /** Limites configuráveis para testes (padrão: 5 falhas/15 min por conta+IP, 30 falhas/5 min por IP). */
  limiteLoginConta?: { readonly max: number; readonly janelaMs: number };
  limiteLoginIp?: { readonly max: number; readonly janelaMs: number };
  limiteEsqueciIp?: { readonly max: number; readonly janelaMs: number };
  limiteEsqueciEmail?: { readonly max: number; readonly janelaMs: number };
}

interface TokenBibliotecaDecodificado {
  readonly usuario: BibliotecaUsuario;
  readonly jti: string;
  readonly exp: number;
  readonly origem?: OrigemContaBiblioteca;
}

function base64url(v: unknown): string {
  return Buffer.from(JSON.stringify(v)).toString('base64url');
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function emitirTokenBiblioteca(
  usuario: BibliotecaUsuario,
  segredo: string,
  opcoes: { readonly origem?: OrigemContaBiblioteca; readonly jti?: string; readonly agora?: Date } = {},
): string {
  const agora = Math.floor((opcoes.agora ?? new Date()).getTime() / 1000);
  const cab = base64url({ alg: 'HS256', typ: 'JWT' });
  const corpo = base64url({
    jti: opcoes.jti ?? crypto.randomUUID(),
    sub: usuario.id,
    aud: AUD_BIBLIOTECA,
    typ: 'biblioteca',
    ...(opcoes.origem ? { origem: opcoes.origem } : {}),
    nome: usuario.nome,
    email: usuario.email,
    perfil: usuario.perfil,
    empresa_nome: usuario.empresa_nome,
    pode_tecnico: usuario.pode_tecnico,
    iat: agora,
    exp: agora + TTL_SESSAO_SEG,
  });
  const sig = crypto.createHmac('sha256', segredo).update(`${cab}.${corpo}`).digest('base64url');
  return `${cab}.${corpo}.${sig}`;
}

function decodificarTokenBiblioteca(
  token: string,
  segredo: string,
  agoraSeg: number = Math.floor(Date.now() / 1000),
): TokenBibliotecaDecodificado | null {
  if (!segredo || segredo.trim().length < 32) return null;
  const partes = token.split('.');
  if (partes.length !== 3) return null;
  const [cab, corpo, sig] = partes as [string, string, string];
  const esperada = crypto.createHmac('sha256', segredo).update(`${cab}.${corpo}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(esperada);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const claims = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (claims.aud !== AUD_BIBLIOTECA || claims.typ !== 'biblioteca') return null;
    if (typeof claims.exp !== 'number' || claims.exp < agoraSeg) return null;
    const perfil = String(claims.perfil ?? '');
    if (!perfilPodeEntrarNaBiblioteca(perfil)) return null;
    const origem =
      claims.origem === 'usuario' || claims.origem === 'superadmin'
        ? (claims.origem as OrigemContaBiblioteca)
        : undefined;
    const jti = typeof claims.jti === 'string' && claims.jti.trim().length > 0 ? claims.jti : hashToken(token);
    return {
      usuario: {
        id: String(claims.sub ?? ''),
        nome: String(claims.nome ?? ''),
        email: String(claims.email ?? ''),
        perfil,
        empresa_nome: String(claims.empresa_nome ?? ''),
        pode_tecnico: perfilPodeVerTecnicoNaBiblioteca(perfil),
      },
      jti,
      exp: claims.exp,
      ...(origem ? { origem } : {}),
    };
  } catch {
    return null;
  }
}

export function verificarTokenBiblioteca(token: string, segredo: string): BibliotecaUsuario | null {
  return decodificarTokenBiblioteca(token, segredo)?.usuario ?? null;
}

function extrairBearer(req: FastifyRequest): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const t = auth.slice(7).trim();
  return t.length > 0 ? t : null;
}

/**
 * Bloqueio progressivo por falhas consecutivas (resetado no sucesso):
 * após `max` falhas na janela, bloqueia por `janelaBaseMs`, dobrando em rajadas repetidas até `TETO_BLOQUEIO_CONTA_MS`.
 */
function criarBloqueioProgressivo(max: number, janelaBaseMs: number, agora: () => number) {
  interface EstadoBloqueio {
    falhas: number;
    primeiroMs: number;
    bloqueadoAteMs: number;
    nivel: number;
  }
  const estados = new Map<string, EstadoBloqueio>();

  const limpar = (t: number) => {
    if (estados.size < 10_000) return;
    for (const [k, v] of estados) {
      if (v.bloqueadoAteMs <= t && t - v.primeiroMs >= janelaBaseMs) estados.delete(k);
    }
  };

  return {
    bloqueado(chave: string): number | null {
      const t = agora();
      const e = estados.get(chave);
      if (!e) return null;
      if (e.bloqueadoAteMs > t) {
        return Math.max(1, Math.ceil((e.bloqueadoAteMs - t) / 1000));
      }
      if (t - e.primeiroMs >= janelaBaseMs && e.bloqueadoAteMs === 0) {
        estados.delete(chave);
      }
      return null;
    },
    registrarFalha(chave: string): void {
      const t = agora();
      limpar(t);
      const e = estados.get(chave);
      if (!e) {
        const atingiu = 1 >= max;
        estados.set(chave, {
          falhas: atingiu ? 0 : 1,
          primeiroMs: t,
          bloqueadoAteMs: atingiu ? t + janelaBaseMs : 0,
          nivel: atingiu ? 1 : 0,
        });
        return;
      }
      if (e.bloqueadoAteMs > 0 && e.bloqueadoAteMs <= t) {
        // Expirou o bloqueio anterior; mantém o nível para escalar caso falhe de novo
        e.bloqueadoAteMs = 0;
        e.falhas = 0;
        e.primeiroMs = t;
      } else if (e.bloqueadoAteMs === 0 && t - e.primeiroMs >= janelaBaseMs) {
        e.falhas = 0;
        e.primeiroMs = t;
        e.nivel = 0;
      }
      e.falhas += 1;
      if (e.falhas >= max) {
        const duracao = Math.min(janelaBaseMs * 2 ** e.nivel, TETO_BLOQUEIO_CONTA_MS);
        e.bloqueadoAteMs = t + duracao;
        e.nivel = Math.min(e.nivel + 1, 4);
        e.falhas = 0;
      }
    },
    limparChave(chave: string): void {
      estados.delete(chave);
    },
  };
}

export function registrarRotasBibliotecaESuporte(app: FastifyInstance, deps: OpcoesRotasBiblioteca): void {
  const relogio = deps.relogio ?? (() => new Date());
  const agoraMs = () => relogio().getTime();
  const agoraSeg = () => Math.floor(agoraMs() / 1000);

  const limiteConta = deps.limiteLoginConta ?? {
    max: MAX_FALHAS_CONTA_PADRAO,
    janelaMs: JANELA_BLOQUEIO_CONTA_PADRAO_MS,
  };
  const limiteIp = deps.limiteLoginIp ?? {
    max: MAX_FALHAS_IP_PADRAO,
    janelaMs: JANELA_FALHAS_IP_PADRAO_MS,
  };
  const bloqueioConta = criarBloqueioProgressivo(limiteConta.max, limiteConta.janelaMs, agoraMs);
  const falhasPorIp = criarContadorFalhas(limiteIp.max, limiteIp.janelaMs, agoraMs);

  const limEsqueciIp = deps.limiteEsqueciIp ?? {
    max: MAX_ESQUECI_IP_PADRAO,
    janelaMs: JANELA_ESQUECI_IP_PADRAO_MS,
  };
  const limEsqueciEmail = deps.limiteEsqueciEmail ?? {
    max: MAX_ESQUECI_EMAIL_PADRAO,
    janelaMs: JANELA_ESQUECI_EMAIL_PADRAO_MS,
  };
  const limitadorEsqueciIp = criarLimitador(limEsqueciIp.max, limEsqueciIp.janelaMs, agoraMs);
  const limitadorEsqueciEmail = criarLimitador(limEsqueciEmail.max, limEsqueciEmail.janelaMs, agoraMs);

  /** Store de tokens revogados no logout (`jti` / sha256 -> expiração em ms). */
  const tokensRevogados = new Map<string, number>();

  const limparRevogados = (t: number) => {
    if (tokensRevogados.size < 1_000) return;
    for (const [k, expMs] of tokensRevogados) {
      if (expMs <= t) tokensRevogados.delete(k);
    }
  };

  const revogarToken = (decoded: TokenBibliotecaDecodificado, tokenBruto: string): void => {
    const t = agoraMs();
    limparRevogados(t);
    const expMs = Math.max(t + 1_000, decoded.exp * 1000);
    tokensRevogados.set(decoded.jti, expMs);
    tokensRevogados.set(hashToken(tokenBruto), expMs);
  };

  const estaRevogado = (decoded: TokenBibliotecaDecodificado, tokenBruto: string): boolean => {
    const t = agoraMs();
    const expJti = tokensRevogados.get(decoded.jti);
    if (expJti !== undefined) {
      if (expJti > t) return true;
      tokensRevogados.delete(decoded.jti);
    }
    const h = hashToken(tokenBruto);
    const expHash = tokensRevogados.get(h);
    if (expHash !== undefined) {
      if (expHash > t) return true;
      tokensRevogados.delete(h);
    }
    return false;
  };

  const exigirSegredoJwt = (): string => {
    const segredo = (deps.segredoJwt() ?? '').trim();
    if (segredo.length < 32) {
      throw new ErroHttp(
        503,
        'AUTENTICACAO_INDISPONIVEL',
        'Autenticação da Biblioteca indisponível (segredo JWT não configurado).',
      );
    }
    return segredo;
  };

  const verificarContaAtivaNoBanco = async (decoded: TokenBibliotecaDecodificado): Promise<boolean> => {
    if (!deps.banco || !decoded.origem) return true;
    const tipo = decoded.origem === 'superadmin' ? 'super_admin' : 'usuario';
    try {
      const res = await deps.banco.semTenant(async (c) => {
        const r = await c.query<{ d?: { encontrada?: boolean } }>(
          'select plataforma.suporte_identidade_sessao($1, $2::uuid) as d',
          [tipo, decoded.usuario.id],
        );
        return r.rows[0]?.d;
      });
      if (res && typeof res.encontrada === 'boolean') return res.encontrada;
      return true;
    } catch {
      return true;
    }
  };

  const autenticarTokenBiblioteca = async (token: string, segredo: string): Promise<BibliotecaUsuario | null> => {
    const decoded = decodificarTokenBiblioteca(token, segredo, agoraSeg());
    if (!decoded) return null;
    if (estaRevogado(decoded, token)) return null;
    if (!(await verificarContaAtivaNoBanco(decoded))) return null;
    return decoded.usuario;
  };

  const exigirSessaoBiblioteca = async (req: FastifyRequest): Promise<BibliotecaUsuario> => {
    const segredo = exigirSegredoJwt();
    const token = extrairBearer(req);
    if (!token) throw new ErroHttp(401, 'NAO_AUTENTICADO', 'Faça login na Biblioteca para continuar.');
    const usuario = await autenticarTokenBiblioteca(token, segredo);
    if (!usuario) throw new ErroHttp(401, 'SESSAO_INVALIDA', 'Sessão da Biblioteca expirada ou inválida.');
    return usuario;
  };

  // RN-BIB-01: login exclusivo por E-mail + Senha (sem Código da empresa) para todo usuário ativo do Time
  app.post('/v1/biblioteca/auth/login', async (req, reply) => {
    if (!deps.banco) throw new ErroHttp(503, 'BANCO_INDISPONIVEL', 'Banco de dados indisponível.');
    const segredo = exigirSegredoJwt();
    const corpo = BibliotecaLoginEntrada.parse(req.body);
    const emailNorm = corpo.email.trim().toLowerCase();
    const ip = req.ip || 'desconhecido';
    const chaveIpEmail = `${ip}|${emailNorm}`;
    const chaveEmail = `email|${emailNorm}`;

    // 1. Rate-limit / bloqueio progressivo antes de consultar banco ou validar senha (não cria oráculo)
    const espera = Math.max(
      bloqueioConta.bloqueado(chaveIpEmail) ?? 0,
      bloqueioConta.bloqueado(chaveEmail) ?? 0,
      falhasPorIp.bloqueado(ip) ?? 0,
    );
    if (espera > 0) recusarPorLimite(reply, espera);

    const achado = await deps.banco.semTenant(async (c) => {
      const r = await c.query<{
        d: {
          encontrada: boolean;
          origem?: string;
          id?: string;
          nome?: string;
          email?: string;
          perfil?: string;
          empresa_nome?: string;
          senha_hash?: string;
          pode_tecnico?: boolean;
        };
      }>('select plataforma.biblioteca_autenticar_por_email($1) as d', [emailNorm]);
      return r.rows[0]?.d ?? { encontrada: false };
    });

    const temConta = Boolean(
      achado.encontrada && achado.senha_hash && achado.id && achado.email && achado.perfil,
    );

    // 2. SEMPRE executa Argon2 (hash dummy quando e-mail não existe) e SEMPRE antes de checar perfil
    const senhaOk = await deps.validarSenha(corpo.senha, temConta ? achado.senha_hash! : HASH_DUMMY_BIBLIOTECA);
    if (!temConta || !senhaOk) {
      bloqueioConta.registrarFalha(chaveIpEmail);
      bloqueioConta.registrarFalha(chaveEmail);
      falhasPorIp.registrarFalha(ip);
      throw new ErroHttp(401, 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.');
    }

    // 3. Checagem de perfil SOMENTE após provar a senha (elimina oráculo de perfil)
    if (!perfilPodeEntrarNaBiblioteca(achado.perfil!)) {
      bloqueioConta.registrarFalha(chaveIpEmail);
      bloqueioConta.registrarFalha(chaveEmail);
      falhasPorIp.registrarFalha(ip);
      throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Perfil sem acesso à Biblioteca de Conhecimento.');
    }

    bloqueioConta.limparChave(chaveIpEmail);
    bloqueioConta.limparChave(chaveEmail);

    const origem: OrigemContaBiblioteca = achado.origem === 'superadmin' ? 'superadmin' : 'usuario';
    const usuario: BibliotecaUsuario = {
      id: achado.id!,
      nome: achado.nome ?? achado.email!.split('@')[0]!,
      email: achado.email!,
      perfil: achado.perfil!,
      empresa_nome: achado.empresa_nome ?? '',
      pode_tecnico: Boolean(achado.pode_tecnico) && perfilPodeVerTecnicoNaBiblioteca(achado.perfil!),
    };
    const token = emitirTokenBiblioteca(usuario, segredo, { origem, agora: relogio() });
    return reply
      .header('cache-control', 'no-store')
      .send(BibliotecaSessaoResposta.parse({ token, usuario }));
  });

  // Logout explícito da Biblioteca: revoga imediatamente o jti/token para que o JWT não siga válido
  app.post('/v1/biblioteca/auth/logout', async (req, reply) => {
    const segredo = exigirSegredoJwt();
    const token = extrairBearer(req);
    if (!token) throw new ErroHttp(401, 'NAO_AUTENTICADO', 'Faça login na Biblioteca para continuar.');
    const decoded = decodificarTokenBiblioteca(token, segredo, agoraSeg());
    if (!decoded || estaRevogado(decoded, token)) {
      throw new ErroHttp(401, 'SESSAO_INVALIDA', 'Sessão da Biblioteca expirada ou inválida.');
    }
    revogarToken(decoded, token);
    return reply.status(200).header('cache-control', 'no-store').send({ ok: true });
  });

  // Esqueci a senha: aciona o fluxo real de recuperação da plataforma mantendo resposta neutra 202 anti-enumeração
  app.post('/v1/biblioteca/auth/esqueci-senha', async (req, reply) => {
    const corpo = BibliotecaEsqueciSenhaEntrada.parse(req.body);
    const emailNorm = corpo.email.trim().toLowerCase();
    const ip = req.ip || 'desconhecido';

    if (!limitadorEsqueciIp.tentar(ip)) {
      recusarPorLimite(reply, limitadorEsqueciIp.esperaSegundos(ip));
    }
    if (!limitadorEsqueciEmail.tentar(emailNorm)) {
      recusarPorLimite(reply, limitadorEsqueciEmail.esperaSegundos(emailNorm));
    }

    if (deps.solicitarRecuperacaoSenha) {
      const logRota: LogRota = {
        info: (o, m) => req.log.info(o, m),
        warn: (o, m) => req.log.warn(o, m),
        error: (o, m) => req.log.error(o, m),
      };
      try {
        await deps.solicitarRecuperacaoSenha({
          email: emailNorm,
          ip,
          requestId: req.id,
          agora: relogio(),
          log: logRota,
        });
      } catch (e) {
        const err = e as { status?: number; detalhes?: { retry_after_s?: number } };
        if (err?.status === 429) {
          recusarPorLimite(reply, Math.max(1, Number(err.detalhes?.retry_after_s ?? 60)));
        }
        throw e;
      }
    } else {
      await deps.validarSenha('esqueci-senha-dummy', HASH_DUMMY_BIBLIOTECA);
    }

    return reply.status(202).header('cache-control', 'no-store').send({
      ok: true,
      validade_horas: 72,
      mensagem:
        'Se o e-mail estiver ativo, enviaremos as instruções de recuperação com validade de 72 horas.',
    });
  });

  app.get('/v1/biblioteca/eu', async (req, reply) => {
    const usuario = await exigirSessaoBiblioteca(req);
    return reply.header('cache-control', 'no-store').send({ usuario });
  });

  // RN-BIB-02: listagem filtrada no SQL ANTES de devolver ao cliente
  app.get('/v1/biblioteca/manuais', async (req, reply) => {
    const usuario = await exigirSessaoBiblioteca(req);
    if (!deps.banco) throw new ErroHttp(503, 'BANCO_INDISPONIVEL', 'Banco de dados indisponível.');
    const q = (req.query as { categoria?: string } | undefined)?.categoria ?? null;
    const podeTecnico = perfilPodeVerTecnicoNaBiblioteca(usuario.perfil);
    const brutos = await deps.banco.semTenant(async (c) => {
      const r = await c.query<{ d: unknown[] }>(
        'select plataforma.biblioteca_listar_manuais($1, $2) as d',
        [podeTecnico, q],
      );
      return Array.isArray(r.rows[0]?.d) ? r.rows[0]!.d : [];
    });
    const manuais = brutos
      .map((item) => BibliotecaManualResumoSchema.parse(item))
      .filter((m) => podeTecnico || m.grupo === 'sistemas');
    return reply.header('cache-control', 'no-store').send({ manuais, pode_tecnico: podeTecnico });
  });

  // RN-BIB-02: leitura direta por slug devolve 403 sem vazar título nem trecho para perfis não-técnicos
  app.get('/v1/biblioteca/manuais/:slug', async (req, reply) => {
    const usuario = await exigirSessaoBiblioteca(req);
    if (!deps.banco) throw new ErroHttp(503, 'BANCO_INDISPONIVEL', 'Banco de dados indisponível.');
    const slug = String((req.params as { slug?: string }).slug ?? '').trim().toLowerCase();
    const podeTecnico = perfilPodeVerTecnicoNaBiblioteca(usuario.perfil);
    const res = await deps.banco.semTenant(async (c) => {
      const r = await c.query<{ d: { status: string; manual?: unknown } }>(
        'select plataforma.biblioteca_obter_manual($1, $2) as d',
        [slug, podeTecnico],
      );
      return r.rows[0]?.d ?? { status: 'nao_encontrado' };
    });
    if (res.status === 'proibido') {
      throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Este conteúdo é restrito ao grupo Técnico.');
    }
    if (res.status !== 'ok' || !res.manual) {
      throw new ErroHttp(404, 'MANUAL_NAO_ENCONTRADO', 'Manual não encontrado.');
    }
    return reply
      .header('cache-control', 'no-store')
      .send({ manual: BibliotecaManualDetalheSchema.parse(res.manual) });
  });

  // RN-BIB-02: busca em linguagem natural (FTS pt-BR + síntese determinística) com filtro pré-ranking
  app.post('/v1/biblioteca/pesquisar', async (req, reply) => {
    const usuario = await exigirSessaoBiblioteca(req);
    if (!deps.banco) throw new ErroHttp(503, 'BANCO_INDISPONIVEL', 'Banco de dados indisponível.');
    const entrada = BibliotecaPesquisaEntrada.parse(req.body);
    const podeTecnico = perfilPodeVerTecnicoNaBiblioteca(usuario.perfil);
    const candidatos = await deps.banco.semTenant(async (c) => {
      const r = await c.query<{
        d: Array<{
          id: string;
          slug: string;
          grupo: 'sistemas' | 'tecnico';
          categoria: 'E-mail' | 'ERP' | 'FDV' | 'Técnico';
          titulo: string;
          resumo: string;
          conteudo: string;
          pontuacao: number;
        }>;
      }>('select plataforma.biblioteca_pesquisar_manuais($1, $2, $3) as d', [
        entrada.consulta,
        podeTecnico,
        entrada.limite ?? 8,
      ]);
      return Array.isArray(r.rows[0]?.d) ? r.rows[0]!.d : [];
    });

    const resposta = sintetizarRespostaBiblioteca(entrada.consulta, candidatos, podeTecnico);
    return reply.header('cache-control', 'no-store').send(resposta);
  });

  // Formulário de Suporte Técnico: grava protocolo e envia e-mail interno para suporte@macuxifdv.com.br
  app.post('/v1/suporte/chamados', async (req, reply) => {
    if (!deps.banco) throw new ErroHttp(503, 'BANCO_INDISPONIVEL', 'Banco de dados indisponível.');
    const token = extrairBearer(req);
    if (!token) throw new ErroHttp(401, 'NAO_AUTENTICADO', 'Faça login para acionar o suporte técnico.');

    const entrada = SuporteChamadoEntrada.parse(req.body);

    type IdentidadeSessaoBanco = {
      encontrada?: boolean;
      nome?: string;
      email?: string;
      empresa_nome?: string;
      perfil?: string;
    };

    const resolverNoBanco = async (tipo: 'usuario' | 'super_admin', id: string): Promise<IdentidadeSessaoBanco> => {
      try {
        return await deps.banco!.semTenant(async (c) => {
          const r = await c.query<{ d: IdentidadeSessaoBanco }>(
            'select plataforma.suporte_identidade_sessao($1, $2::uuid) as d',
            [tipo, id],
          );
          return r.rows[0]?.d ?? { encontrada: false };
        });
      } catch {
        return { encontrada: false };
      }
    };

    // Resolve identidade autoritativa a partir da sessão autenticada (Biblioteca, BKO ou Portal)
    let usuarioNome = '';
    let usuarioEmail = '';
    let empresaNome = '';
    let perfil = '';

    const segredo = (deps.segredoJwt() ?? '').trim();
    const bib = segredo.length >= 32 ? await autenticarTokenBiblioteca(token, segredo) : null;
    if (bib) {
      usuarioNome = bib.nome;
      usuarioEmail = bib.email;
      empresaNome = bib.empresa_nome;
      perfil = bib.perfil;
    } else {
      const bko = deps.verificarTokenBko ? await deps.verificarTokenBko(token).catch(() => null) : null;
      if (bko) {
        const noBanco = await resolverNoBanco('usuario', bko.usuarioId);
        if (noBanco.encontrada && noBanco.email) {
          usuarioNome = noBanco.nome || noBanco.email.split('@')[0]!;
          usuarioEmail = noBanco.email;
          empresaNome = noBanco.empresa_nome || '';
          perfil = noBanco.perfil || bko.perfil;
        } else {
          usuarioNome = bko.nome || entrada.usuario_nome || 'Usuário FDV';
          usuarioEmail = bko.email || '';
          empresaNome = bko.empresaNome || entrada.empresa_nome || '';
          perfil = bko.perfil || '';
        }
      } else if (deps.autenticarPortal) {
        const portal = await deps.autenticarPortal(req).catch(() => null);
        if (!portal) throw new ErroHttp(401, 'SESSAO_INVALIDA', 'Sessão inválida ou expirada.');
        if (portal.tipo === 'super_admin') {
          const noBanco = await resolverNoBanco('super_admin', portal.id);
          if (noBanco.encontrada && noBanco.email) {
            usuarioNome = noBanco.nome || noBanco.email.split('@')[0]!;
            usuarioEmail = noBanco.email;
            empresaNome = entrada.empresa_nome || noBanco.empresa_nome || 'Plataforma Macuxi';
            perfil = noBanco.perfil || 'superadmin';
          }
        } else if (portal.empresa?.usuario_id) {
          const noBanco = await resolverNoBanco('usuario', portal.empresa.usuario_id);
          if (noBanco.encontrada && noBanco.email) {
            usuarioNome = noBanco.nome || noBanco.email.split('@')[0]!;
            usuarioEmail = noBanco.email;
            empresaNome = noBanco.empresa_nome || '';
            perfil = noBanco.perfil || 'admin';
          }
        }
      } else {
        throw new ErroHttp(401, 'SESSAO_INVALIDA', 'Sessão inválida ou expirada.');
      }
    }

    if (!usuarioEmail) {
      throw new ErroHttp(400, 'EMAIL_SOLICITANTE_AUSENTE', 'Não foi possível identificar o e-mail do solicitante.');
    }

    // Registra protocolo no banco primeiro
    const statusInicial = deps.transporteEmail ? 'enviado' : 'pendente_smtp';
    const gravado = await deps.banco.semTenant(async (c) => {
      const r = await c.query<{ d: unknown }>('select plataforma.suporte_registrar_chamado($1::jsonb) as d', [
        JSON.stringify({
          usuario_email: usuarioEmail,
          usuario_nome: usuarioNome || usuarioEmail.split('@')[0]!,
          empresa_nome: empresaNome,
          perfil,
          sistema: entrada.sistema,
          categoria: entrada.categoria,
          urgencia: entrada.urgencia,
          assunto: entrada.assunto,
          descricao: entrada.descricao,
          status_envio: statusInicial,
        }),
      ]);
      return SuporteChamadoResposta.parse(r.rows[0]?.d);
    });

    // Envia e-mail interno real para suporte@macuxifdv.com.br quando transporte SMTP estiver configurado
    if (deps.transporteEmail) {
      const msg = montarEmailSuporteTecnico({
        protocolo: gravado.protocolo,
        usuario_nome: usuarioNome || usuarioEmail.split('@')[0]!,
        usuario_email: usuarioEmail,
        empresa_nome: empresaNome,
        perfil,
        sistema: entrada.sistema,
        categoria: entrada.categoria,
        urgencia: entrada.urgencia,
        assunto: entrada.assunto,
        descricao: entrada.descricao,
      });
      await deps.transporteEmail.entregar({
        idEnvio: gravado.id,
        modelo: 'acesso_inicial',
        de: { email: process.env.MACUXI_EMAIL_DE || 'nao-responder@macuxifdv.com.br', nome: 'Macuxi Suporte' },
        para: { email: EMAIL_SUPORTE_TECNICO, nome: 'Suporte Técnico Macuxi' },
        assunto: msg.assunto,
        texto: msg.texto,
        html: msg.html,
      });
    }

    return reply.status(201).header('cache-control', 'no-store').send(gravado);
  });
}
