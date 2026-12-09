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
  type TransporteEmail,
} from '@macuxi/platform-sdk';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ErroHttp } from './erros';
import type { AutenticarPortal } from './portal-comum';

const AUD_BIBLIOTECA = 'macuxi-biblioteca';
const TTL_SESSAO_SEG = 12 * 60 * 60;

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
}

function base64url(v: unknown): string {
  return Buffer.from(JSON.stringify(v)).toString('base64url');
}

export function emitirTokenBiblioteca(usuario: BibliotecaUsuario, segredo: string): string {
  const agora = Math.floor(Date.now() / 1000);
  const cab = base64url({ alg: 'HS256', typ: 'JWT' });
  const corpo = base64url({
    sub: usuario.id,
    aud: AUD_BIBLIOTECA,
    typ: 'biblioteca',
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

export function verificarTokenBiblioteca(token: string, segredo: string): BibliotecaUsuario | null {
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
    if (typeof claims.exp !== 'number' || claims.exp < Math.floor(Date.now() / 1000)) return null;
    const perfil = String(claims.perfil ?? '');
    if (!perfilPodeEntrarNaBiblioteca(perfil)) return null;
    return {
      id: String(claims.sub ?? ''),
      nome: String(claims.nome ?? ''),
      email: String(claims.email ?? ''),
      perfil,
      empresa_nome: String(claims.empresa_nome ?? ''),
      pode_tecnico: perfilPodeVerTecnicoNaBiblioteca(perfil),
    };
  } catch {
    return null;
  }
}

function extrairBearer(req: FastifyRequest): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const t = auth.slice(7).trim();
  return t.length > 0 ? t : null;
}

export function registrarRotasBibliotecaESuporte(app: FastifyInstance, deps: OpcoesRotasBiblioteca): void {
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

  const exigirSessaoBiblioteca = (req: FastifyRequest): BibliotecaUsuario => {
    const segredo = exigirSegredoJwt();
    const token = extrairBearer(req);
    if (!token) throw new ErroHttp(401, 'NAO_AUTENTICADO', 'Faça login na Biblioteca para continuar.');
    const usuario = verificarTokenBiblioteca(token, segredo);
    if (!usuario) throw new ErroHttp(401, 'SESSAO_INVALIDA', 'Sessão da Biblioteca expirada ou inválida.');
    return usuario;
  };

  // RN-BIB-01: login exclusivo por E-mail + Senha (sem Código da empresa) para todo usuário ativo do Time
  app.post('/v1/biblioteca/auth/login', async (req, reply) => {
    if (!deps.banco) throw new ErroHttp(503, 'BANCO_INDISPONIVEL', 'Banco de dados indisponível.');
    const segredo = exigirSegredoJwt();
    const corpo = BibliotecaLoginEntrada.parse(req.body);
    const achado = await deps.banco.semTenant(async (c) => {
      const r = await c.query<{
        d: {
          encontrada: boolean;
          id?: string;
          nome?: string;
          email?: string;
          perfil?: string;
          empresa_nome?: string;
          senha_hash?: string;
          pode_tecnico?: boolean;
        };
      }>('select plataforma.biblioteca_autenticar_por_email($1) as d', [corpo.email]);
      return r.rows[0]?.d ?? { encontrada: false };
    });

    if (!achado.encontrada || !achado.senha_hash || !achado.id || !achado.email || !achado.perfil) {
      throw new ErroHttp(401, 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.');
    }

    if (!perfilPodeEntrarNaBiblioteca(achado.perfil)) {
      throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', 'Perfil sem acesso à Biblioteca de Conhecimento.');
    }

    const senhaOk = await deps.validarSenha(corpo.senha, achado.senha_hash);
    if (!senhaOk) {
      throw new ErroHttp(401, 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.');
    }

    const usuario: BibliotecaUsuario = {
      id: achado.id,
      nome: achado.nome ?? achado.email.split('@')[0]!,
      email: achado.email,
      perfil: achado.perfil,
      empresa_nome: achado.empresa_nome ?? '',
      pode_tecnico: Boolean(achado.pode_tecnico) && perfilPodeVerTecnicoNaBiblioteca(achado.perfil),
    };
    const token = emitirTokenBiblioteca(usuario, segredo);
    return reply
      .header('cache-control', 'no-store')
      .send(BibliotecaSessaoResposta.parse({ token, usuario }));
  });

  // Esqueci a senha (apenas E-mail, resposta neutra 202, validade 72h)
  app.post('/v1/biblioteca/auth/esqueci-senha', async (req, reply) => {
    BibliotecaEsqueciSenhaEntrada.parse(req.body);
    return reply.status(202).header('cache-control', 'no-store').send({
      ok: true,
      validade_horas: 72,
      mensagem:
        'Se o e-mail estiver ativo, enviaremos as instruções de recuperação com validade de 72 horas.',
    });
  });

  app.get('/v1/biblioteca/eu', async (req, reply) => {
    const usuario = exigirSessaoBiblioteca(req);
    return reply.header('cache-control', 'no-store').send({ usuario });
  });

  // RN-BIB-02: listagem filtrada no SQL ANTES de devolver ao cliente
  app.get('/v1/biblioteca/manuais', async (req, reply) => {
    const usuario = exigirSessaoBiblioteca(req);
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
    const usuario = exigirSessaoBiblioteca(req);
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
    const usuario = exigirSessaoBiblioteca(req);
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
    const bib = segredo.length >= 32 ? verificarTokenBiblioteca(token, segredo) : null;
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
