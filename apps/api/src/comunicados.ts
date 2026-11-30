/**
 * T-0217: comunicados do sino do BKO no portal `config.` (só super-admin, RN-CORE-95). Rotas, funções da 0119 e respostas:
 * docs/desenho/T-0217.md §6.2. O `:id` é o `publicacao_id` (o mesmo em todas as empresas). A auditoria da requisição é a do
 * portal (`onResponse`) e a das `sa_*`; o log não leva título, texto nem link.
 */
import { randomUUID } from 'node:crypto';
import {
  ComunicadoAlteracaoSchema,
  ComunicadoEntradaSchema,
  ComunicadoPortalSchema,
  ComunicadosPortalListaSchema,
  ROTA_PORTAL_COMUNICADOS,
  type AcessoBanco,
  type ComunicadoAlteracao,
  type ComunicadoEntrada,
  type ComunicadoPortal,
} from '@macuxi/platform-sdk';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ErroHttp } from './erros';
import { conferirRetorno, exigirSuperAdmin as exigirSuperAdminDoPortal, traduzirErroSa, type AutenticarPortal } from './portal-comum';

/** Entrada da `sa_publicar_comunicado` (textos já pelo contrato do SDK: trim e limites). */
export interface PublicacaoComunicado {
  publicacao_id: string;
  tipo: ComunicadoEntrada['tipo'];
  titulo: string;
  texto: string;
  link: string | null;
  tenant_alvo_id: string | null;
}

/** Acesso às funções da 0119 (testes injetam a sua). Devolvem o jsonb cru; a rota confere pelo contrato do SDK. */
export interface FonteComunicados {
  /** `{ itens: ComunicadoPortal[] }`. */
  listar(sid: string, banco: AcessoBanco): Promise<unknown>;
  /** A publicação gravada (ou a já existente com o mesmo `publicacao_id` e o mesmo conteúdo). */
  publicar(sid: string, p: PublicacaoComunicado, banco: AcessoBanco): Promise<unknown>;
  /** A publicação depois da mudança; `mudancas` só com as chaves presentes (`link: null` apaga). */
  editar(sid: string, publicacaoId: string, mudancas: ComunicadoAlteracao, banco: AcessoBanco): Promise<unknown>;
  /** `{ id, removido: true }`, idempotente. */
  remover(sid: string, publicacaoId: string, banco: AcessoBanco): Promise<unknown>;
}

const primeira = async (banco: AcessoBanco, sql: string, params: unknown[]): Promise<unknown> =>
  banco.semTenant(async (db) => (await db.query<{ r: unknown }>(sql, params)).rows[0]?.r);

export const fonteComunicadosNoBanco: FonteComunicados = {
  listar: (sid, banco) => primeira(banco, 'select plataforma.sa_listar_comunicados($1) as r', [sid]),
  publicar: (sid, p, banco) =>
    primeira(banco, 'select plataforma.sa_publicar_comunicado($1, $2, $3, $4, $5, $6, $7) as r', [
      sid,
      p.publicacao_id,
      p.tipo,
      p.titulo,
      p.texto,
      p.link,
      p.tenant_alvo_id,
    ]),
  editar: (sid, id, mudancas, banco) =>
    primeira(banco, 'select plataforma.sa_editar_comunicado($1, $2, $3::jsonb) as r', [sid, id, JSON.stringify(mudancas)]),
  remover: (sid, id, banco) => primeira(banco, 'select plataforma.sa_remover_comunicado($1, $2) as r', [sid, id]),
};

export interface DepsComunicados {
  /** Conexão do portal (`macuxi_portal`). */
  acessoPortal: AcessoBanco;
  fonte?: FonteComunicados;
  /** Quem entrou pelo portal; `null` = 401 (sem o banco do portal, lança 503 `PORTAL_INDISPONIVEL`). */
  autenticar: AutenticarPortal;
  validar(schema: z.ZodTypeAny, valor: unknown, onde: string): unknown;
}

const SO_A_MACUXI = 'Só o time da Macuxi publica comunicados.';
const Params = z.object({ id: z.string().uuid() }).strict();
const RemovidoSchema = z.object({ id: z.string().uuid(), removido: z.literal(true) }).strict();

const semCache = (reply: FastifyReply): FastifyReply => reply.header('cache-control', 'private, no-store');

/** SQLSTATE das `sa_*` da 0119 → HTTP (desenho §6.2); 28000, 42501 e 22023 caem nos comuns. */
const traduzir = (e: unknown): never =>
  traduzirErroSa(e, (c) => {
    if (c === '42501') throw new ErroHttp(403, 'PERFIL_SEM_ACESSO', SO_A_MACUXI);
    if (c === 'P0002') throw new ErroHttp(404, 'COMUNICADO_NAO_ENCONTRADO', 'Comunicado não encontrado.');
    if (c === '23505') throw new ErroHttp(409, 'COMUNICADO_ID_REPETIDO', 'Já existe outro comunicado com esse identificador.');
    if (c === '23503') throw new ErroHttp(422, 'EMPRESA_NAO_ENCONTRADA', 'Empresa não encontrada ou não está ativa.');
    if (c === '23514') throw new ErroHttp(400, 'VALIDACAO', 'Comunicado inválido.');
    if (c === '42883' || c === '42P01')
      throw new ErroHttp(503, 'COMUNICADOS_INDISPONIVEIS', 'Comunicados indisponíveis no momento. Tente de novo em instantes.');
  });

/** O jsonb do Postgres pode trazer `+00:00`; o contrato quer ISO UTC com `Z`. */
function publicadoEmUtc(bruto: unknown): unknown {
  if (!bruto || typeof bruto !== 'object') return bruto;
  const p = (bruto as { publicado_em?: unknown }).publicado_em;
  if (typeof p !== 'string') return bruto;
  const d = new Date(p);
  return Number.isNaN(d.getTime()) ? bruto : { ...bruto, publicado_em: d.toISOString() };
}

const conferirComunicado = (bruto: unknown, funcao: string): ComunicadoPortal =>
  conferirRetorno(ComunicadoPortalSchema, publicadoEmUtc(bruto), funcao);

export function registrarRotasComunicados(app: FastifyInstance, dep: DepsComunicados): void {
  const fonte = dep.fonte ?? fonteComunicadosNoBanco;
  const exigirSuperAdmin = (req: FastifyRequest) => exigirSuperAdminDoPortal(dep.autenticar, req, null, SO_A_MACUXI);
  const chamar = async (f: () => Promise<unknown>): Promise<unknown> => {
    try {
      return await f();
    } catch (e) {
      return traduzir(e);
    }
  };
  const idDaRota = (req: FastifyRequest): string => (dep.validar(Params, req.params, 'params') as z.output<typeof Params>).id.toLowerCase();

  app.get(ROTA_PORTAL_COMUNICADOS, async (req, reply) => {
    const quem = await exigirSuperAdmin(req);
    const bruto = (await chamar(() => fonte.listar(quem.sessao_id, dep.acessoPortal))) as { itens?: unknown } | null;
    const itens = Array.isArray(bruto?.itens) ? bruto.itens.map(publicadoEmUtc) : bruto?.itens;
    const lista = conferirRetorno(ComunicadosPortalListaSchema, { ...bruto, itens }, 'sa_listar_comunicados');
    return semCache(reply).send({ itens: lista.itens });
  });

  // Idempotente pelo `id` (= publicacao_id): o reenvio com o mesmo conteúdo devolve o já gravado (RN-CORE-95).
  app.post(ROTA_PORTAL_COMUNICADOS, async (req, reply) => {
    const quem = await exigirSuperAdmin(req);
    const c = dep.validar(ComunicadoEntradaSchema, req.body, 'corpo') as ComunicadoEntrada;
    const publicacao: PublicacaoComunicado = {
      publicacao_id: (c.id ?? randomUUID()).toLowerCase(),
      tipo: c.tipo,
      titulo: c.titulo,
      texto: c.texto,
      link: c.link ?? null,
      tenant_alvo_id: c.tenant_alvo_id?.toLowerCase() ?? null,
    };
    const feito = conferirComunicado(await chamar(() => fonte.publicar(quem.sessao_id, publicacao, dep.acessoPortal)), 'sa_publicar_comunicado');
    req.log.info({ publicacao_id: feito.id, tipo: feito.tipo, empresas: feito.empresas }, 'comunicado publicado');
    return semCache(reply.code(201)).send(feito);
  });

  app.patch(`${ROTA_PORTAL_COMUNICADOS}/:id`, async (req, reply) => {
    const id = idDaRota(req);
    const quem = await exigirSuperAdmin(req);
    const alt = dep.validar(ComunicadoAlteracaoSchema, req.body, 'corpo') as ComunicadoAlteracao;
    const feito = conferirComunicado(await chamar(() => fonte.editar(quem.sessao_id, id, alt, dep.acessoPortal)), 'sa_editar_comunicado');
    req.log.info({ publicacao_id: id, campos: Object.keys(alt) }, 'comunicado editado');
    return semCache(reply).send(feito);
  });

  app.delete(`${ROTA_PORTAL_COMUNICADOS}/:id`, async (req, reply) => {
    const id = idDaRota(req);
    const quem = await exigirSuperAdmin(req);
    conferirRetorno(RemovidoSchema, await chamar(() => fonte.remover(quem.sessao_id, id, dep.acessoPortal)), 'sa_remover_comunicado');
    req.log.info({ publicacao_id: id }, 'comunicado retirado');
    return semCache(reply.code(204)).send();
  });
}
