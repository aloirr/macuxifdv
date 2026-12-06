/**
 * T-0245: consulta `catalogo.similares_produto@1` e rota `GET /v1/catalogo/produtos/:id/similares`.
 * Devolve o saldo e a previsão de chegada do produto consultado na filial, junto com os substitutos diretos
 * cadastrados em `catalogo.produto_similar` enriquecidos com saldo da filial, metadados de produto (via
 * `core.cadastro_resumo@1`, sem ler `core.produto`, Regra 1) e preço (respeitando `verPrecoDoPerfil`, RN-CAT-05).
 */
import { CONSULTA_CADASTRO_RESUMO } from '@macuxi/core/contracts';
import { implementarConsulta, type ClienteBanco, type RotaModulo, type TransacaoTenant } from '@macuxi/platform-sdk';
import { z } from 'zod';
import {
  CONSULTA_SIMILARES_PRODUTO,
  SimilaresProdutoSaidaSchema,
  type SimilarProdutoItem,
  type SimilaresProdutoEntrada,
  type SimilaresProdutoSaida,
} from '../contracts';
import { depositosDaFilial, previsaoPorProdutoDaFilial, saldoPorProdutoDaFilial, type DepositoFilial, type SaldoDeposito } from '../domain/estoque-filial';
import { verPrecoDoPerfil } from '../domain/visibilidade';

interface LinhaSimilar {
  similar_produto_id: string;
  ordem: number;
  motivo: string | null;
}

type ConsultarCore = TransacaoTenant['consultar'] | undefined;

async function lerSimilares(
  db: ClienteBanco,
  consultar: ConsultarCore,
  entrada: SimilaresProdutoEntrada,
  podeVerPreco: boolean,
): Promise<SimilaresProdutoSaida> {
  const [similaresRes, depRes] = await Promise.all([
    db.query<LinhaSimilar>(
      `select similar_produto_id, ordem::int as ordem, motivo
         from catalogo.produto_similar
        where produto_id = $1::uuid and ativo and deleted_at is null
        order by ordem, similar_produto_id`,
      [entrada.produto_id],
    ),
    db.query<DepositoFilial>(`select id, filial_id from catalogo.deposito where deleted_at is null`),
  ]);

  const validos = depositosDaFilial(depRes.rows, entrada.filial_id ?? null);
  const similarIds = similaresRes.rows.map((r) => r.similar_produto_id);
  const todosIds = [entrada.produto_id, ...similarIds];

  const saldosRes = await db.query<SaldoDeposito>(
    `select deposito_id, produto_id, quantidade::float8 as quantidade,
            to_char(previsao_chegada_em, 'YYYY-MM-DD') as previsao_chegada_em,
            oc_numero,
            oc_quantidade_escala4::float8 as oc_quantidade_escala4
       from catalogo.estoque_saldo
      where produto_id = any($1::uuid[]) and deleted_at is null`,
    [todosIds],
  );

  const saldosLista = saldoPorProdutoDaFilial(todosIds, validos, saldosRes.rows);
  const saldoMapa = new Map(saldosLista.map((s) => [s.produto_id, s.quantidade_base]));
  const previsaoPrincipal = previsaoPorProdutoDaFilial(validos, saldosRes.rows).get(entrada.produto_id);

  const similares: SimilarProdutoItem[] = [];
  if (similarIds.length > 0 && consultar) {
    const cadastro = await consultar(CONSULTA_CADASTRO_RESUMO, {
      cliente_ids: [],
      usuario_ids: [],
      produto_ids: similarIds,
      produto_external_ids: [],
    });
    const prodPorId = new Map(cadastro.produtos.map((p) => [p.id, p]));

    const precoPorId = new Map<string, number>();
    if (podeVerPreco) {
      let tabelaId: string | null = null;
      if (entrada.cliente_id) {
        tabelaId =
          (
            await db.query<{ tabela_preco_id: string }>(
              `select tabela_preco_id from catalogo.cliente_tabela_preco where cliente_id = $1::uuid and deleted_at is null limit 1`,
              [entrada.cliente_id],
            )
          ).rows[0]?.tabela_preco_id ?? null;
      }
      if (tabelaId) {
        const precos = await db.query<{ produto_id: string; preco_cents: number }>(
          `select distinct on (produto_id) produto_id, preco_cents::float8 as preco_cents
             from catalogo.tabela_preco_item
            where tabela_preco_id = $1::uuid and produto_id = any($2::uuid[]) and deleted_at is null
              and ($3::uuid is null or filial_id = $3::uuid)
            order by produto_id, updated_at desc`,
          [tabelaId, similarIds, entrada.filial_id ?? null],
        );
        for (const pr of precos.rows) precoPorId.set(pr.produto_id, Math.round(pr.preco_cents));
      }
    }

    for (const s of similaresRes.rows) {
      const pr = prodPorId.get(s.similar_produto_id);
      if (!pr || pr.ativo === false) continue;
      const precoTabela = podeVerPreco ? (precoPorId.get(s.similar_produto_id) ?? null) : null;
      const precoFallback = podeVerPreco ? ((pr as { preco_venda_cents?: number | null }).preco_venda_cents ?? null) : null;
      similares.push({
        produto_id: s.similar_produto_id,
        sku: pr.sku,
        nome: pr.nome,
        marca: (pr as { marca?: string | null }).marca ?? null,
        unidade: pr.unidade,
        caixa_master_unidade: (pr as { caixa_master_unidade?: string | null }).caixa_master_unidade ?? null,
        caixa_master_quantidade: (pr as { caixa_master_quantidade?: number | null }).caixa_master_quantidade ?? null,
        quantidade_base: saldoMapa.get(s.similar_produto_id) ?? 0,
        preco_cents: precoTabela ?? precoFallback,
        ordem: s.ordem,
        motivo: s.motivo,
      });
    }
  }

  return SimilaresProdutoSaidaSchema.parse({
    produto_id: entrada.produto_id,
    quantidade_base: saldoMapa.has(entrada.produto_id) ? saldoMapa.get(entrada.produto_id)! : null,
    previsao_chegada_em: previsaoPrincipal?.previsao_chegada_em ?? null,
    oc_numero: previsaoPrincipal?.oc_numero ?? null,
    oc_quantidade_escala4: previsaoPrincipal?.oc_quantidade_escala4 ?? null,
    similares,
  });
}

export const consultaSimilaresProduto = implementarConsulta(CONSULTA_SIMILARES_PRODUTO, async (entrada, ctx) => {
  const podeVerPreco = verPrecoDoPerfil(ctx.usuario.perfil, ctx.parametros());
  return lerSimilares(ctx.db, ctx.consultar, entrada, podeVerPreco);
});

const ParamsProduto = z.object({ id: z.string().uuid() });
const QuerySimilares = z.object({
  filial_id: z.string().uuid().optional(),
  cliente_id: z.string().uuid().optional(),
});

export const rotaSimilaresProduto: RotaModulo = {
  metodo: 'GET',
  caminho: 'produtos/:id/similares',
  acao: 'produto.consultar',
  carteira: 'nao_se_aplica',
  params: ParamsProduto,
  query: QuerySimilares,
  executar: (ctx) =>
    ctx.comTenant(async (db, tx) => {
      const { id } = ctx.params as z.infer<typeof ParamsProduto>;
      const q = ctx.query as z.infer<typeof QuerySimilares>;
      const podeVerPreco = verPrecoDoPerfil(ctx.usuario.perfil, ctx.parametros());
      return lerSimilares(db, tx.consultar, { produto_id: id, filial_id: q.filial_id ?? null, cliente_id: q.cliente_id ?? null }, podeVerPreco);
    }),
};
