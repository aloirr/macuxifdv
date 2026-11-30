/**
 * Operações e histórico da carteira (T-0214, ADR 0081; RN-CORE-86, 87, 89, 90).
 * - `POST carteira/movimentos/previa`: o plano da operação (`planoDaOperacao`), sem gravar;
 * - `POST carteira/movimentos`: o mesmo plano numa transação, com os movimentos imutáveis, o evento `core.carteira.transferida@1` e
 *   `core.cliente.atualizado@1` (`campos: ['carteira']`) por cliente; idempotente pelo `id` da operação (reenvio devolve o mesmo
 *   resultado e não grava de novo);
 * - `GET carteira/movimentos`: histórico paginado por cursor `(ocorrido_em, id)`, recortado pela carteira e pelos usuários visíveis.
 * `registrarMovimentos` é a função única de gravação do histórico (também usada por `PUT/DELETE carteira`, CSV e carga do ERP).
 */
import { ErroRegraNegocio, type ClienteBanco, type RotaModulo, type TransacaoTenant } from '@macuxi/platform-sdk';
import { z } from 'zod';
import {
  EVENTO_CARTEIRA_TRANSFERIDA,
  EVENTO_CLIENTE_ATUALIZADO,
  HistoricoCarteiraQuerySchema,
  OperacaoCarteiraSchema,
  type HistoricoCarteiraItem,
  type OperacaoCarteira,
  type ResultadoOperacaoCarteira,
} from '../contracts';
import { dataLocal, movimentosDoPlano, planoDaOperacao, validarOperacao, type MovimentoCarteira, type OperacaoDominio, type PlanoDeCarteira, type VinculoVigente } from '../domain';
import { auditar } from './auditoria';
import { lerPessoas, solicitanteDe } from './hierarquia-superior';
import { carteiraDoEvento } from './rotas';

/** Grava os movimentos (só acréscimo; a chave única torna o reenvio inofensivo). */
export async function registrarMovimentos(db: ClienteBanco, movimentos: readonly MovimentoCarteira[]): Promise<void> {
  if (movimentos.length === 0) return;
  const col = <T>(f: (m: MovimentoCarteira) => T): T[] => movimentos.map(f);
  await db.query(
    `insert into core.carteira_movimento (tenant_id, operacao_id, operacao, origem, cliente_id, usuario_id, papel, efeito, ocorrido_em, autor_id, motivo)
     select plataforma.tenant_atual(), x.operacao_id, x.operacao, x.origem, x.cliente_id, x.usuario_id, x.papel, x.efeito, x.ocorrido_em, x.autor_id, x.motivo
       from unnest($1::uuid[], $2::text[], $3::text[], $4::uuid[], $5::uuid[], $6::text[], $7::text[], $8::timestamptz[], $9::uuid[], $10::text[])
            as x (operacao_id, operacao, origem, cliente_id, usuario_id, papel, efeito, ocorrido_em, autor_id, motivo)
     on conflict do nothing`,
    [
      col((m) => m.operacao_id),
      col((m) => m.operacao),
      col((m) => m.origem),
      col((m) => m.cliente_id),
      col((m) => m.usuario_id),
      col((m) => m.papel),
      col((m) => m.efeito),
      col((m) => m.ocorrido_em),
      col((m) => m.autor_id),
      col((m) => m.motivo),
    ],
  );
}

/** Aplica o plano em `core.carteira`: encerra (`fim` = hoje, `deleted_at` = agora) e cria os vínculos novos. */
export async function aplicarPlano(db: ClienteBanco, plano: PlanoDeCarteira): Promise<void> {
  if (plano.encerrar.length > 0) {
    await db.query('update core.carteira set deleted_at = now(), fim = $2::date where id = any($1::uuid[]) and deleted_at is null', [plano.encerrar.map((e) => e.vinculo_id), plano.encerrar[0]!.fim]);
  }
  if (plano.criar.length > 0) {
    await db.query(
      `insert into core.carteira (tenant_id, cliente_id, usuario_id, papel, inicio, frequencia_semanas, dia_semana)
       select plataforma.tenant_atual(), x.cliente_id, x.usuario_id, x.papel, x.inicio::date, x.frequencia_semanas, x.dia_semana
         from unnest($1::uuid[], $2::uuid[], $3::text[], $4::text[], $5::int[], $6::int[]) as x (cliente_id, usuario_id, papel, inicio, frequencia_semanas, dia_semana)
       on conflict (tenant_id, cliente_id, usuario_id, papel) where deleted_at is null do nothing`,
      [plano.criar.map((c) => c.cliente_id), plano.criar.map((c) => c.usuario_id), plano.criar.map((c) => c.papel), plano.criar.map((c) => c.inicio), plano.criar.map((c) => c.frequencia_semanas), plano.criar.map((c) => c.dia_semana)],
    );
  }
}

const afetadosDe = (plano: PlanoDeCarteira): string[] => [...new Set([...plano.encerrar.map((e) => e.cliente_id), ...plano.criar.map((c) => c.cliente_id)])];

const dominioDe = (op: OperacaoCarteira): OperacaoDominio => op as OperacaoDominio;
const regraDoCodigo = (codigo: string): string => (codigo === 'CARTEIRA_FORA_DA_EQUIPE' || codigo === 'CARTEIRA_SEM_PERMISSAO' ? 'RN-CORE-90' : 'RN-CORE-86');

interface ContextoOperacao {
  usuario: { id: string; perfil: Parameters<typeof solicitanteDe>[0]['perfil'] };
  requestId: string;
  agora: () => Date;
  fuso: () => string;
  carteira: () => Promise<ReadonlySet<string> | 'tenant'>;
}

/** Valida (RN-CORE-86/90) e planeja a operação; lança 422 no primeiro erro. */
async function planejar(ctx: ContextoOperacao, db: ClienteBanco, op: OperacaoCarteira): Promise<PlanoDeCarteira> {
  const pessoas = await lerPessoas(db);
  const erros = validarOperacao(dominioDe(op), { operador: solicitanteDe(ctx.usuario, pessoas), pessoas });
  if (erros[0]) throw new ErroRegraNegocio(regraDoCodigo(erros[0].codigo), erros[0].mensagem, { erro: erros[0].codigo, regra: regraDoCodigo(erros[0].codigo) });
  const de = 'de_usuario_id' in op ? op.de_usuario_id : null;
  const para = 'para_usuario_id' in op ? op.para_usuario_id : null;
  const hoje = dataLocal(ctx.agora(), ctx.fuso());
  const r = await db.query<VinculoVigente>(
    `select id, cliente_id, usuario_id, papel, external_id, frequencia_semanas, dia_semana
       from core.carteira
      where deleted_at is null and papel = $1 and usuario_id = any($2::uuid[]) and (fim is null or fim >= $3::date)`,
    [op.papel, [de, para].filter((x): x is string => x !== null), hoje],
  );
  const escopo = await ctx.carteira();
  return planoDaOperacao(dominioDe(op), r.rows, hoje, escopo === 'tenant' ? {} : { clientesNoEscopo: escopo });
}

const resultadoDe = (id: string, plano: PlanoDeCarteira): ResultadoOperacaoCarteira => ({ id, afetados: afetadosDe(plano).length, ignorados: plano.ignorados });

async function executar(ctx: ContextoOperacao, db: ClienteBanco, tx: TransacaoTenant, op: OperacaoCarteira): Promise<ResultadoOperacaoCarteira> {
  // reenvio com o mesmo id: serializa e devolve o resultado gravado na primeira vez, sem gravar de novo
  await db.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`carteira-operacao:${op.id}`]);
  const antes = await db.query<{ depois: ResultadoOperacaoCarteira }>("select depois from plataforma.auditoria where modulo = 'core' and acao = 'carteira.operacao' and entidade_id = $1 order by created_at limit 1", [op.id]);
  if (antes.rows[0]) return antes.rows[0].depois;
  const plano = await planejar(ctx, db, op);
  const agora = ctx.agora();
  await aplicarPlano(db, plano);
  await registrarMovimentos(
    db,
    movimentosDoPlano(plano, { operacao_id: op.id, operacao: op.tipo, origem: 'bko', autor_id: ctx.usuario.id, motivo: op.motivo ?? null, papel: op.papel, ocorrido_em: agora.toISOString() }),
  );
  const resultado = resultadoDe(op.id, plano);
  const clientes = afetadosDe(plano);
  for (const cliente_id of clientes) await tx.publicar(EVENTO_CLIENTE_ATUALIZADO, { cliente_id, campos: ['carteira'], origem: 'bko', ...(await carteiraDoEvento(db, cliente_id)) }, cliente_id);
  if (clientes.length > 0)
    await tx.publicar(
      EVENTO_CARTEIRA_TRANSFERIDA,
      { operacao_id: op.id, tipo: op.tipo, papel: op.papel, de_usuario_id: 'de_usuario_id' in op ? op.de_usuario_id : null, para_usuario_id: 'para_usuario_id' in op ? op.para_usuario_id : null, cliente_ids: clientes, origem: 'bko', ocorrida_em: agora.toISOString() },
      op.id,
    );
  await auditar(db, ctx, { acao: 'carteira.operacao', entidade: 'carteira_operacao', entidadeId: op.id, antes: null, depois: resultado });
  return resultado;
}

const cursorDe = (i: { ocorrido_em: string; id: string }): string => Buffer.from(JSON.stringify([i.ocorrido_em, i.id])).toString('base64url');
function lerCursor(c: string): [string, string] {
  try {
    const v = JSON.parse(Buffer.from(c, 'base64url').toString('utf8')) as unknown;
    if (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'string' && z.string().datetime().safeParse(v[0]).success && z.string().uuid().safeParse(v[1]).success) return [v[0], v[1]];
  } catch {
    /* cai no erro abaixo */
  }
  throw new ErroRegraNegocio('CURSOR_INVALIDO', 'A página pedida não existe mais. Volte ao início da lista.');
}

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;

export const rotasDeCarteiraMovimentos: readonly RotaModulo[] = [
  {
    metodo: 'POST',
    caminho: 'carteira/movimentos/previa',
    // T-0214 (R-H5): sem `superficie` = BKO e app Gestão (supervisor/gerente); perfil + escopo (RN-CORE-89/90) + licença seguem na API
    acao: 'carteira.editar',
    carteira: 'nao_se_aplica',
    status: 200,
    corpo: OperacaoCarteiraSchema,
    executar: (ctx) => ctx.comTenant(async (db) => resultadoDe(ctx.corpo.id, await planejar(ctx as unknown as ContextoOperacao, db, ctx.corpo))),
  },
  {
    metodo: 'POST',
    caminho: 'carteira/movimentos',
    // T-0214 (R-H5): sem `superficie` = BKO e app Gestão (supervisor/gerente); perfil + escopo (RN-CORE-89/90) + licença seguem na API
    acao: 'carteira.editar',
    carteira: 'nao_se_aplica',
    status: 200,
    corpo: OperacaoCarteiraSchema,
    executar: (ctx) => ctx.comTenant((db, tx) => executar(ctx as unknown as ContextoOperacao, db, tx, ctx.corpo)),
  },
  {
    metodo: 'GET',
    caminho: 'carteira/movimentos',
    // T-0214 (R-H5): sem `superficie` = BKO e app Gestão (supervisor/gerente); perfil + escopo (RN-CORE-89/90) + licença seguem na API
    acao: 'carteira.ver',
    carteira: 'nao_se_aplica',
    query: HistoricoCarteiraQuerySchema,
    executar: async (ctx) => {
      const clientes = await ctx.carteira();
      const usuarios = await ctx.usuariosVisiveis();
      const q = ctx.query;
      const valores: unknown[] = [];
      const param = (v: unknown) => `$${valores.push(v)}`;
      const onde = ['m.deleted_at is null'];
      if (clientes !== 'tenant') onde.push(`m.cliente_id = any(${param([...clientes])}::uuid[])`);
      if (usuarios !== 'tenant') onde.push(`(m.usuario_id = any(${param([...usuarios])}::uuid[]) or m.autor_id = any(${param([...usuarios])}::uuid[]))`);
      if (q.usuario_id) onde.push(`m.usuario_id = ${param(q.usuario_id)}`);
      if (q.cliente_id) onde.push(`m.cliente_id = ${param(q.cliente_id)}`);
      if (q.de) onde.push(`m.ocorrido_em >= (${param(q.de)}::date)::timestamp at time zone ${param(ctx.fuso())}`);
      if (q.ate) onde.push(`m.ocorrido_em < ((${param(q.ate)}::date + 1)::timestamp at time zone ${param(ctx.fuso())})`);
      if (q.cursor) {
        const [em, id] = lerCursor(q.cursor);
        onde.push(`(m.ocorrido_em, m.id) < (${param(em)}::timestamptz, ${param(id)}::uuid)`);
      }
      const limite = q.limite;
      return ctx.comTenant(async (db) => {
        const r = await db.query<HistoricoCarteiraItem>(
          `select m.id, m.operacao_id, m.operacao, m.origem, to_char(m.ocorrido_em at time zone 'UTC', ${ISO}) as ocorrido_em, m.cliente_id,
                  coalesce(c.nome_fantasia, c.razao_social) as cliente_nome, m.papel, m.usuario_id, u.nome as usuario_nome, m.efeito,
                  m.autor_id, a.nome as autor_nome, m.motivo, o.usuario_id as outro_usuario_id, ou.nome as outro_usuario_nome
             from core.carteira_movimento m
             left join lateral (
               select x.usuario_id from core.carteira_movimento x
                where x.operacao_id = m.operacao_id and x.cliente_id = m.cliente_id and x.papel = m.papel and x.efeito <> m.efeito and x.deleted_at is null
                order by x.ocorrido_em desc, x.id limit 1
             ) o on true
             left join core.usuario ou on ou.id = o.usuario_id
             left join core.cliente c on c.id = m.cliente_id
             left join core.usuario u on u.id = m.usuario_id
             left join core.usuario a on a.id = m.autor_id
            where ${onde.join(' and ')}
            order by m.ocorrido_em desc, m.id desc
            limit ${limite + 1}`,
          valores,
        );
        const itens = r.rows.slice(0, limite);
        return { itens, proximo_cursor: r.rows.length > limite ? cursorDe(itens[itens.length - 1]!) : null };
      });
    },
  },
];
