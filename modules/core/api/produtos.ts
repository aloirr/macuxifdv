/**
 * Preço e custo do produto no BKO (`/v1/core/produtos`; RN-CORE-18, RN-VEN-11; T-0062). Margem, markup, lucro e preço mínimo
 * vêm do domínio (`produto-preco`), a mesma regra do app e da API de pedido. O CUSTO só sai aqui (ação `produto.editar_preco`);
 * o pull do app e o `cadastro_resumo` não o levam. Toda edição é auditada.
 */
import { quantidadeDoBanco } from '@macuxi/comum/quantidade';
import { ErroNaoEncontrado, ErroRegraNegocio, type ClienteBanco, type RotaModulo } from '@macuxi/platform-sdk';
import { z } from 'zod';
import { ProdutoMedidasPutSchema, ProdutoParametrosSchema, ProdutoPrecoPutSchema, ProdutosPrecoListaSchema, ProdutosPrecoQuerySchema, type ProdutoPreco, type UnidadeProdutoResumo } from '../contracts';
import {
  custoNaoInformado,
  DESCONTO_MAXIMO_PRODUTO_PADRAO_PCT,
  descontoMaximoAplicavel,
  lucroCents,
  margemNoMinimoPct,
  margemPct,
  markupPct,
  precoMinimoCents,
  produtoVendavel,
  validarMedidasDoProduto,
  unidadesDoProduto,
  type UnidadeLinha,
} from '../domain';
import { auditar } from './auditoria';
import { comErroDeMedida, medidasDoTenant } from './medidas';

const CHAVE = 'desconto_maximo_produto_pct';

interface Linha {
  id: string;
  sku: string;
  nome: string;
  unidade: string;
  ean?: string | null;
  embalagem_medida?: string | null;
  embalagem_quantidade?: number | null;
  caixa_master_unidade?: string | null;
  caixa_master_quantidade?: number | null;
  caixa_master_ean?: string | null;
  ativo: boolean;
  custo_cents: number | null;
  preco_venda_cents: number | null;
  desconto_maximo_pct: number | null;
}

const COLUNAS = 'id, sku, nome, unidade, ean, embalagem_medida, embalagem_quantidade, caixa_master_unidade, caixa_master_quantidade::float8 as caixa_master_quantidade, caixa_master_ean, ativo, custo_cents::float8 as custo_cents, preco_venda_cents::float8 as preco_venda_cents, desconto_maximo_pct::float8 as desconto_maximo_pct';

const REGEX_CAIXA_MASTER_UNIDADE = /^[A-Z0-9]{1,10}$/;
const REGEX_EAN = /^[0-9]{8,14}$/;

export async function padraoDeDesconto(db: ClienteBanco): Promise<number> {
  const r = await db.query<{ valor: unknown }>("select valor from plataforma.parametro where modulo = 'core' and chave = $1 and deleted_at is null limit 1", [CHAVE]);
  const v = r.rows[0]?.valor;
  return typeof v === 'number' && v >= 0 && v <= 100 ? v : DESCONTO_MAXIMO_PRODUTO_PADRAO_PCT;
}

/**
 * Unidades de venda ativas do produto (RN-VEN-15) para o BKO: a padrão marcada primeiro, rótulo "UN" / "CX c/ 12".
 * Deriva da unidade base + Caixa Master em `core.produto` (0127), complementada por `core.produto_unidade` quando houver.
 */
export async function unidadesDosProdutos(
  db: ClienteBanco,
  produtos: ReadonlyArray<{
    id: string;
    unidade: string;
    ean?: string | null;
    caixa_master_unidade?: string | null;
    caixa_master_quantidade?: number | null;
    caixa_master_ean?: string | null;
  }>,
): Promise<Map<string, UnidadeProdutoResumo[]>> {
  const mapa = new Map<string, UnidadeProdutoResumo[]>();
  if (produtos.length === 0) return mapa;
  const r = await db.query<UnidadeLinha & { ean: string | null }>(
    'select id, produto_id, unidade, fator, ean, padrao, ativo, deleted_at::text as deleted_at from core.produto_unidade where deleted_at is null and ativo and produto_id = any($1::uuid[])',
    [produtos.map((p) => p.id)],
  );
  const porProduto = new Map<string, Array<UnidadeLinha & { ean: string | null }>>();
  for (const u of r.rows) porProduto.set(u.produto_id, [...(porProduto.get(u.produto_id) ?? []), { ...u, fator: quantidadeDoBanco(u.fator) }]);
  for (const p of produtos) {
    const linhas = [...(porProduto.get(p.id) ?? [])];
    if (p.caixa_master_unidade && p.caixa_master_quantidade && p.caixa_master_quantidade > 0) {
      if (!linhas.some((u) => u.unidade === p.unidade)) {
        linhas.push({ id: `base:${p.id}`, produto_id: p.id, unidade: p.unidade, fator: 1, ean: p.ean ?? null, padrao: linhas.length === 0, ativo: true, deleted_at: null });
      }
      if (!linhas.some((u) => u.unidade === p.caixa_master_unidade)) {
        linhas.push({ id: `cm:${p.id}`, produto_id: p.id, unidade: p.caixa_master_unidade, fator: p.caixa_master_quantidade, ean: p.caixa_master_ean ?? null, padrao: false, ativo: true, deleted_at: null });
      }
    }
    const ean = new Map(linhas.map((u) => [`${u.unidade}|${u.fator}`, u.ean]));
    mapa.set(
      p.id,
      unidadesDoProduto(linhas, p.id, p.unidade).map((u) => ({ unidade: u.unidade, fator: u.fator, padrao: u.padrao, ativo: u.ativo, ean: ean.get(`${u.unidade}|${u.fator}`) ?? (u.unidade === p.unidade ? (p.ean ?? null) : null), rotulo: u.rotulo })),
    );
  }
  return mapa;
}

export function montarProdutoPreco(l: Linha, padrao: number, unidades?: UnidadeProdutoResumo[]): ProdutoPreco {
  const preco = l.preco_venda_cents;
  return {
    ...l,
    ...(unidades ? { unidades } : {}),
    vendavel: produtoVendavel(l),
    custo_nao_informado: custoNaoInformado(l),
    margem_pct: margemPct(preco, l.custo_cents),
    markup_pct: markupPct(preco, l.custo_cents),
    lucro_cents: lucroCents(preco, l.custo_cents),
    desconto_maximo_aplicavel_pct: descontoMaximoAplicavel(l.desconto_maximo_pct, padrao),
    preco_minimo_cents: preco === null ? null : precoMinimoCents(preco, l.desconto_maximo_pct, padrao),
    margem_no_minimo_pct: preco === null ? null : margemNoMinimoPct(preco, l.custo_cents, l.desconto_maximo_pct, padrao),
  };
}

const IdParam = z.object({ id: z.string().uuid() });

export const rotasDeProdutos: RotaModulo[] = [
  {
    metodo: 'GET',
    caminho: 'produtos',
    acao: 'produto.editar_preco',
    carteira: 'nao_se_aplica',
    query: ProdutosPrecoQuerySchema,
    executar: (ctx) =>
      ctx.comTenant(async (db) => {
        const q = ctx.query as z.infer<typeof ProdutosPrecoQuerySchema>;
        const padrao = await padraoDeDesconto(db);
        const busca = q.q ? `%${q.q.replace(/[%_\\]/g, '\\$&')}%` : null;
        const r = await db.query<Linha>(
          `select ${COLUNAS} from core.produto where deleted_at is null and ($1::text is null or sku ilike $1 or nome ilike $1) order by nome, id limit $2`,
          [busca, q.limite],
        );
        const unidades = await unidadesDosProdutos(db, r.rows);
        return ProdutosPrecoListaSchema.parse({ padrao_desconto_pct: padrao, itens: r.rows.map((l) => montarProdutoPreco(l, padrao, unidades.get(l.id))) });
      }),
  },
  {
    metodo: 'PUT',
    caminho: 'produtos/:id/preco',
    acao: 'produto.editar_preco',
    carteira: 'nao_se_aplica',
    params: IdParam,
    corpo: ProdutoPrecoPutSchema,
    executar: (ctx) =>
      ctx.comTenant(async (db) => {
        const c = ctx.corpo as z.infer<typeof ProdutoPrecoPutSchema>;
        const id = (ctx.params as z.infer<typeof IdParam>).id;
        const antes = (await db.query<Linha>(`select ${COLUNAS} from core.produto where id = $1 and deleted_at is null`, [id])).rows[0];
        if (!antes) throw new ErroNaoEncontrado('PRODUTO_NAO_ENCONTRADO', 'Produto não encontrado. Atualize a lista e tente de novo.');
        await db.query('update core.produto set custo_cents = $2, preco_venda_cents = $3, desconto_maximo_pct = $4 where id = $1', [id, c.custo_cents, c.preco_venda_cents, c.desconto_maximo_pct]);
        await auditar(db, ctx, {
          acao: 'produto.editar_preco',
          entidade: 'produto',
          entidadeId: id,
          antes: { custo_cents: antes.custo_cents, preco_venda_cents: antes.preco_venda_cents, desconto_maximo_pct: antes.desconto_maximo_pct },
          depois: c,
        });
        const unidades = await unidadesDosProdutos(db, [antes]);
        return montarProdutoPreco({ ...antes, ...c }, await padraoDeDesconto(db), unidades.get(id));
      }),
  },
  {
    // RN-CORE-19 + Frente B (0127): unidade base (+ EAN opcional) e Caixa Master opcional (unidade + quantidade > 0 + EAN opcional).
    metodo: 'PUT',
    caminho: 'produtos/:id/medidas',
    acao: 'medida.gerenciar',
    carteira: 'nao_se_aplica',
    params: IdParam,
    corpo: ProdutoMedidasPutSchema,
    executar: (ctx) =>
      ctx.comTenant(async (db) => {
        const c = ctx.corpo as z.infer<typeof ProdutoMedidasPutSchema>;
        const id = (ctx.params as z.infer<typeof IdParam>).id;
        const antes = (await db.query<Linha>(`select ${COLUNAS} from core.produto where id = $1 and deleted_at is null`, [id])).rows[0];
        if (!antes) throw new ErroNaoEncontrado('PRODUTO_NAO_ENCONTRADO', 'Produto não encontrado. Atualize a lista e tente de novo.');
        // RN-VEN-15: unidades de venda vivas do ERP (sigla -> fator); se a sigla da embalagem está aí, a quantidade tem de ser o fator.
        const vendas = (await db.query<{ unidade: string; fator: string | number }>('select unidade, fator from core.produto_unidade where produto_id = $1 and deleted_at is null', [id])).rows;
        const v = validarMedidasDoProduto(c, await medidasDoTenant(db), antes, new Map(vendas.map((u) => [u.unidade, quantidadeDoBanco(u.fator)])));
        if (!v.ok) throw new ErroRegraNegocio(v.codigo, v.mensagem);
        const m = v.valor;

        // EAN da unidade base (quando informado no payload)
        const eanInformado = c.ean !== undefined;
        const eanLimpo = eanInformado ? (c.ean?.trim().replace(/\D/g, '') || null) : (antes.ean ?? null);
        if (eanLimpo !== null && !REGEX_EAN.test(eanLimpo)) {
          throw new ErroRegraNegocio('EAN_INVALIDO', 'O EAN da unidade base deve ter entre 8 e 14 dígitos.');
        }

        // Caixa Master (unidade + quantidade > 0 + EAN opcional); se o chamador não enviou caixa_master_*, sincroniza com embalagem_*
        const temCaixaNoPayload = c.caixa_master_unidade !== undefined || c.caixa_master_quantidade !== undefined || c.caixa_master_ean !== undefined;
        let cmUnidade = temCaixaNoPayload ? (c.caixa_master_unidade?.trim().toUpperCase() || null) : (m.embalagem_medida ?? antes.caixa_master_unidade ?? null);
        let cmQtd = temCaixaNoPayload ? (c.caixa_master_quantidade ?? null) : (m.embalagem_quantidade ?? antes.caixa_master_quantidade ?? null);
        let cmEan = temCaixaNoPayload ? (c.caixa_master_ean?.trim().replace(/\D/g, '') || null) : (antes.caixa_master_ean ?? null);
        if (!temCaixaNoPayload && m.embalagem_medida === null && c.embalagem_medida === null) {
          cmUnidade = null;
          cmQtd = null;
          cmEan = null;
        }
        if ((cmUnidade === null) !== (cmQtd === null)) {
          throw new ErroRegraNegocio('CAIXA_MASTER_INCOMPLETA', 'Informe a unidade e a quantidade da Caixa Master juntas.');
        }
        if (cmUnidade !== null) {
          if (!REGEX_CAIXA_MASTER_UNIDADE.test(cmUnidade)) {
            throw new ErroRegraNegocio('CAIXA_MASTER_INVALIDA', 'A unidade da Caixa Master deve ter de 1 a 10 letras ou números (ex.: CX, CAIXA, FD, FARDO).');
          }
          if (cmUnidade === m.unidade) {
            throw new ErroRegraNegocio('CAIXA_MASTER_INVALIDA', 'A unidade da Caixa Master deve ser diferente da unidade base.');
          }
          if (cmQtd === null || !Number.isFinite(cmQtd) || cmQtd <= 0) {
            throw new ErroRegraNegocio('CAIXA_MASTER_INVALIDA', 'A quantidade por Caixa Master deve ser maior que zero.');
          }
          if (cmEan !== null && !REGEX_EAN.test(cmEan)) {
            throw new ErroRegraNegocio('EAN_INVALIDO', 'O EAN da Caixa Master deve ter entre 8 e 14 dígitos.');
          }
        } else {
          cmEan = null;
        }

        const mudou =
          m.unidade !== antes.unidade ||
          eanLimpo !== (antes.ean ?? null) ||
          m.embalagem_medida !== (antes.embalagem_medida ?? null) ||
          m.embalagem_quantidade !== (antes.embalagem_quantidade ?? null) ||
          cmUnidade !== (antes.caixa_master_unidade ?? null) ||
          cmQtd !== (antes.caixa_master_quantidade ?? null) ||
          cmEan !== (antes.caixa_master_ean ?? null);

        if (mudou) {
          await comErroDeMedida(() =>
            db.query(
              `update core.produto
                  set unidade = $2, ean = $3, embalagem_medida = $4, embalagem_quantidade = $5,
                      caixa_master_unidade = $6, caixa_master_quantidade = $7, caixa_master_ean = $8
                where id = $1`,
              [id, m.unidade, eanLimpo, m.embalagem_medida, m.embalagem_quantidade, cmUnidade, cmQtd, cmEan],
            ),
          );
          await auditar(db, ctx, {
            acao: 'produto.editar_medida',
            entidade: 'produto',
            entidadeId: id,
            antes: {
              unidade: antes.unidade,
              ean: antes.ean ?? null,
              embalagem_medida: antes.embalagem_medida ?? null,
              embalagem_quantidade: antes.embalagem_quantidade ?? null,
              caixa_master_unidade: antes.caixa_master_unidade ?? null,
              caixa_master_quantidade: antes.caixa_master_quantidade ?? null,
              caixa_master_ean: antes.caixa_master_ean ?? null,
            },
            depois: {
              ...m,
              ean: eanLimpo,
              caixa_master_unidade: cmUnidade,
              caixa_master_quantidade: cmQtd,
              caixa_master_ean: cmEan,
            },
          });
        }
        const atualizado: Linha = {
          ...antes,
          ...m,
          ean: eanLimpo,
          caixa_master_unidade: cmUnidade,
          caixa_master_quantidade: cmQtd,
          caixa_master_ean: cmEan,
        };
        const unidades = await unidadesDosProdutos(db, [atualizado]);
        return montarProdutoPreco(atualizado, await padraoDeDesconto(db), unidades.get(id));
      }),
  },
  {
    metodo: 'GET',
    caminho: 'produtos/parametros',
    acao: 'produto.parametros',
    carteira: 'nao_se_aplica',
    executar: (ctx) => ctx.comTenant(async (db) => ({ desconto_maximo_produto_pct: await padraoDeDesconto(db) })),
  },
  {
    metodo: 'PUT',
    caminho: 'produtos/parametros',
    acao: 'produto.parametros',
    carteira: 'nao_se_aplica',
    corpo: ProdutoParametrosSchema,
    executar: (ctx) =>
      ctx.comTenant(async (db) => {
        const c = ctx.corpo as z.infer<typeof ProdutoParametrosSchema>;
        const antes = await padraoDeDesconto(db);
        await db.query(
          `insert into plataforma.parametro (tenant_id, modulo, chave, valor) values (plataforma.tenant_atual(), 'core', $1, $2::jsonb)
           on conflict (tenant_id, modulo, chave) where deleted_at is null do update set valor = excluded.valor`,
          [CHAVE, JSON.stringify(c.desconto_maximo_produto_pct)],
        );
        // T-0151: o pull do produto leva o desconto efetivo; mudou o padrão, os produtos sem desconto próprio voltam ao aparelho
        if (antes !== c.desconto_maximo_produto_pct) await db.query('update core.produto set updated_at = now() where deleted_at is null and desconto_maximo_pct is null');
        await auditar(db, ctx, { acao: 'produto.parametros', entidade: 'parametro', entidadeId: null, antes: { [CHAVE]: antes }, depois: c });
        return c;
      }),
  },
];
