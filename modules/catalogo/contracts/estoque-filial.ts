/**
 * Regra única "quais depósitos valem e quanto sobra na filial" (RN-VEN-20, RN-CORE-39; RD-0126). Funções puras: a API de
 * `catalogo.estoque_filial@1` e o app do Vendedor usam estas mesmas, sem cópia. Mora em `contracts` para o Vendedor poder
 * importá-la; o `domain` do Catálogo reexporta.
 */

export interface DepositoFilial {
  id: string;
  filial_id: string | null | undefined;
}
export interface SaldoDeposito {
  deposito_id: string;
  produto_id: string;
  quantidade: number;
  previsao_chegada_em?: string | null;
  oc_numero?: string | null;
  oc_quantidade_escala4?: number | null;
}

export interface PrevisaoProdutoFilial {
  previsao_chegada_em: string | null;
  oc_numero: string | null;
  oc_quantidade_escala4: number | null;
}

/**
 * Depósitos que valem para o pedido:
 * - tenant sem nenhum depósito ligado a filial (legado), ou pedido sem filial: todos;
 * - tenant com depósito ligado a filial: só os da filial do pedido (filial sem depósito = conjunto vazio, disponível 0).
 */
export function depositosDaFilial(depositos: readonly DepositoFilial[], filialId: string | null | undefined): ReadonlySet<string> {
  const comFilial = depositos.some((d) => !!d.filial_id);
  if (!filialId || !comFilial) return new Set(depositos.map((d) => d.id));
  return new Set(depositos.filter((d) => d.filial_id === filialId).map((d) => d.id));
}

/**
 * Disponível por produto na unidade base (nunca negativo). Recebe os saldos de TODOS os depósitos do tenant: produto sem
 * nenhuma linha de saldo é sem controle e fica fora da saída; produto com saldo só em outra filial sai com 0.
 */
export function saldoPorProdutoDaFilial(
  produtoIds: readonly string[],
  depositosValidos: ReadonlySet<string>,
  saldos: readonly SaldoDeposito[],
): Array<{ produto_id: string; quantidade_base: number }> {
  const soma = new Map<string, number>();
  for (const s of saldos) {
    const parcela = depositosValidos.has(s.deposito_id) && Number.isFinite(s.quantidade) ? s.quantidade : 0;
    soma.set(s.produto_id, (soma.get(s.produto_id) ?? 0) + parcela);
  }
  return [...new Set(produtoIds)].filter((id) => soma.has(id)).map((id) => ({ produto_id: id, quantidade_base: Math.max(0, soma.get(id)!) }));
}

/**
 * T-0245: escolhe a previsão de chegada mais próxima dentre os depósitos válidos da filial (por produto).
 */
export function previsaoPorProdutoDaFilial(
  depositosValidos: ReadonlySet<string>,
  saldos: readonly SaldoDeposito[],
): Map<string, PrevisaoProdutoFilial> {
  const mapa = new Map<string, PrevisaoProdutoFilial>();
  for (const s of saldos) {
    if (!depositosValidos.has(s.deposito_id)) continue;
    if (!s.previsao_chegada_em && !s.oc_numero && (s.oc_quantidade_escala4 === null || s.oc_quantidade_escala4 === undefined)) continue;
    const atual = mapa.get(s.produto_id);
    if (!atual || (s.previsao_chegada_em && (!atual.previsao_chegada_em || s.previsao_chegada_em < atual.previsao_chegada_em))) {
      mapa.set(s.produto_id, {
        previsao_chegada_em: s.previsao_chegada_em ?? null,
        oc_numero: s.oc_numero ?? null,
        oc_quantidade_escala4: s.oc_quantidade_escala4 ?? null,
      });
    }
  }
  return mapa;
}
