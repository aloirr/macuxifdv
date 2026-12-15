/**
 * `catalogo.estoque_filial@1` na API (T-0149; RN-VEN-20): só SQL em `catalogo.*`, na transação de quem consulta (RLS do
 * tenant). Quais depósitos valem e a soma são do domain.
 */
import { implementarConsulta } from '@macuxi/platform-sdk';
import { CONSULTA_ESTOQUE_FILIAL } from '../contracts';
import { depositosDaFilial, previsaoPorProdutoDaFilial, saldoPorProdutoDaFilial, type DepositoFilial, type SaldoDeposito } from '../domain/estoque-filial';

export const consultaEstoqueFilial = implementarConsulta(CONSULTA_ESTOQUE_FILIAL, async (entrada, ctx) => {
  const filialId = entrada.filial_id ?? null;
  const d = await ctx.db.query(`select id, filial_id from catalogo.deposito where ativo and deleted_at is null`);
  const validos = depositosDaFilial(d.rows as unknown as DepositoFilial[], filialId);
  // Todos os saldos do tenant para os produtos: "sem controle" depende de não haver linha em depósito nenhum (RN-VEN-20).
  const s = await ctx.db.query(
    `select deposito_id, produto_id, quantidade::float8 as quantidade,
            to_char(previsao_chegada_em, 'YYYY-MM-DD') as previsao_chegada_em,
            oc_numero,
            oc_quantidade_escala4::float8 as oc_quantidade_escala4
       from catalogo.estoque_saldo where produto_id = any($1::uuid[]) and deleted_at is null`,
    [entrada.produto_ids],
  );
  const saldos = s.rows as unknown as SaldoDeposito[];
  const previsoes = previsaoPorProdutoDaFilial(validos, saldos);
  return {
    itens: saldoPorProdutoDaFilial(entrada.produto_ids, validos, saldos).map((it) => {
      const prev = previsoes.get(it.produto_id);
      return prev ? { ...it, ...prev } : it;
    }),
  };
});
