/**
 * Sino de notificações do BKO (T-0217; ADR 0084; RN-CORE-93 a RN-CORE-96). Lê `core.comunicado` (uma linha por empresa, escrita só pelas
 * funções `sa_*` do portal) e grava o lido por usuário em `core.comunicado_leitura` (ADR 0009: a primeira hora vale). Nada de
 * `core.notificacao`: a recusa do ERP e as demais pendências não vão ao sino (RN-CORE-96). Sem auditoria nem evento: ler não muda dado
 * de negócio. Comunicado de outra empresa, retirado ou inexistente responde 404, igual nos três casos (a RLS esconde o de outra empresa).
 */
import {
  CAMINHO_NOTIFICACOES_BKO,
  decodificarCursorNotificacoes,
  ErroHttpModulo,
  ErroNaoEncontrado,
  ItemNotificacaoSchema,
  NotificacaoBkoLidaSchema,
  NotificacoesBkoQuerySchema,
  NotificacoesBkoTodasLidasSchema,
  PaginaNotificacoesSchema,
  type ContextoRota,
  type NotificacoesBkoQuery,
  type PaginaNotificacoes,
  type RotaModulo,
} from '@macuxi/platform-sdk';
import { z } from 'zod';
import { paginaDeNotificacoes } from '../domain/comunicados';

const IdParam = z.object({ id: z.string().uuid() });
const CorpoVazio = z.object({}).strict();

const UTC = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const COMUM = { superficie: 'bko', acao: 'notificacao.ler', carteira: 'nao_se_aplica', semCache: true, superAdmin: 'aceita' } as const;

const naoEncontrada = () => new ErroNaoEncontrado('NOTIFICACAO_NAO_ENCONTRADA', 'Notificação não encontrada. Atualize a lista e tente de novo.');

/** Tabela ainda sem a migração 0117 (42P01): 503 com a ação seguinte, em vez de 500. */
async function comTabela<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if ((e as { code?: string }).code === '42P01') throw new ErroHttpModulo(503, 'NOTIFICACOES_INDISPONIVEIS', 'As notificações ainda não estão disponíveis. Tente de novo em alguns minutos.');
    throw e;
  }
}

const DE = `from core.comunicado c
  join core.usuario u on u.id = $1
  left join core.comunicado_leitura l on l.comunicado_id = c.id and l.usuario_id = $1 and l.deleted_at is null
 where c.deleted_at is null`;
const LIDA = '(l.id is not null or c.publicado_em < u.created_at)';

export const rotasDeNotificacoesBko: readonly RotaModulo[] = [
  {
    // RN-CORE-93: do mais novo para o mais antigo, por cursor; `nao_lidas` conta todas, não só as da página
    metodo: 'GET',
    caminho: CAMINHO_NOTIFICACOES_BKO,
    ...COMUM,
    query: NotificacoesBkoQuerySchema,
    executar: async (ctx: ContextoRota): Promise<PaginaNotificacoes> => {
      if (ctx.superAdmin) {
        return PaginaNotificacoesSchema.parse({ itens: [], nao_lidas: 0, proximo_cursor: null });
      }
      const q = ctx.query as NotificacoesBkoQuery;
      const limite = q.limite;
      const cursor = q.cursor ? decodificarCursorNotificacoes(q.cursor) : null;
      return comTabela(() =>
        ctx.comTenant(async (db) => {
          const linhas = await db.query(
            `select c.id, c.tipo, c.titulo, c.texto, c.link, to_char(c.publicado_em at time zone 'UTC', ${UTC}) as publicado_em, ${LIDA} as lida
               ${DE}
                and ($2::timestamptz is null or (c.publicado_em, c.id) < ($2::timestamptz, $3::uuid))
              order by c.publicado_em desc, c.id desc
              limit $4`,
            [ctx.usuario.id, cursor?.publicado_em ?? null, cursor?.id ?? null, limite + 1],
          );
          const naoLidas = await db.query<{ n: string }>(`select count(*)::text as n ${DE} and not ${LIDA}`, [ctx.usuario.id]);
          const pagina = paginaDeNotificacoes(linhas.rows as Array<{ id: string; publicado_em: string }>, limite);
          return PaginaNotificacoesSchema.parse({
            itens: pagina.itens.map((i) => ItemNotificacaoSchema.parse(i)),
            nao_lidas: Number(naoLidas.rows[0]?.n ?? 0),
            proximo_cursor: pagina.proximo_cursor,
          });
        }),
      );
    },
  },
  {
    // RN-CORE-94: "marcar todas" grava, para o usuário da sessão, as visíveis ainda sem leitura (as anteriores à conta já contam como lidas)
    metodo: 'POST',
    caminho: `${CAMINHO_NOTIFICACOES_BKO}/lidas`,
    ...COMUM,
    status: 200,
    corpo: CorpoVazio,
    executar: async (ctx: ContextoRota) => {
      if (ctx.superAdmin) {
        return NotificacoesBkoTodasLidasSchema.parse({ marcadas: 0, nao_lidas: 0 });
      }
      return comTabela(() =>
        ctx.comTenant(async (db) => {
          const r = await db.query(
            `insert into core.comunicado_leitura (tenant_id, usuario_id, comunicado_id)
             select c.tenant_id, $1, c.id from core.comunicado c join core.usuario u on u.id = $1
              where c.deleted_at is null and c.publicado_em >= u.created_at
             on conflict do nothing`,
            [ctx.usuario.id],
          );
          return NotificacoesBkoTodasLidasSchema.parse({ marcadas: r.rowCount ?? 0, nao_lidas: 0 });
        }),
      );
    },
  },
  {
    // RN-CORE-94: idempotente; ler de novo mantém a primeira hora (`on conflict do nothing`)
    metodo: 'POST',
    caminho: `${CAMINHO_NOTIFICACOES_BKO}/:id/lida`,
    ...COMUM,
    status: 200,
    params: IdParam,
    executar: async (ctx: ContextoRota) => {
      const { id } = ctx.params as z.infer<typeof IdParam>;
      if (ctx.superAdmin) {
        return NotificacaoBkoLidaSchema.parse({ id, lida: true });
      }
      return comTabela(() =>
        ctx.comTenant(async (db) => {
          const vivo = await db.query<{ tenant_id: string }>('select tenant_id from core.comunicado where id = $1 and deleted_at is null', [id]);
          const linha = vivo.rows[0];
          if (!linha) throw naoEncontrada();
          await db.query('insert into core.comunicado_leitura (tenant_id, usuario_id, comunicado_id) values ($1, $2, $3) on conflict do nothing', [linha.tenant_id, ctx.usuario.id, id]);
          return NotificacaoBkoLidaSchema.parse({ id, lida: true });
        }),
      );
    },
  },
];
