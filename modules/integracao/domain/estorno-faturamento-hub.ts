/**
 * RN-INT-38 (Benchmark Mercos, migração 0134): estorno reversível de faturamento de uma NF específica no Hub.
 *
 * Função pura:
 *  - Identifica a NF por `(numero_nf, serie_nf)` entre as notas gravadas em `integracao.pedido_faturamento_nota`;
 *  - Se já cancelada -> idempotente (`repetido: true`, `publicar: false`);
 *  - Se ativa -> remove a NF de `notas_aplicadas`, recalcula `itens_faturados_acumulados` somando apenas as demais NFs
 *    ativas (com `somarQuantidades`, precisão exata), recalcula automaticamente `estado` (`faturado_total`, `faturado_parcial`,
 *    ou `integrado`) e `posicao_operacional` (`faturado`, `faturado_parcial`, `liberado`), e monta o evento
 *    `integracao.pedido.faturamento_estornado@1`.
 */
import { somarQuantidades } from '@macuxi/comum/quantidade';
import type {
  EstadoPedidoErp,
  PedidoFaturamentoEstornadoEvento,
  PosicaoOperacionalPedido,
  RetornoEstornoFaturamento,
} from '../contracts';
import type { ItemFaturadoAcumulado, PedidoNaFila } from './pedido-fila';

type NotaChave = PedidoNaFila['notas_aplicadas'][number];

export interface ItemNotaRegistradaHub {
  readonly sequencia: number;
  readonly produto_external_id: string;
  readonly quantidade: number;
  readonly valor_cents: number;
}

export interface NotaRegistradaHub {
  readonly id: string;
  readonly numero_nf: string;
  readonly serie_nf: string;
  readonly itens_json: readonly ItemNotaRegistradaHub[];
  readonly cancelada_em: string | null;
}

export type ResultadoEstornoHub =
  | {
      readonly ok: false;
      readonly codigo: string;
      readonly mensagem: string;
      readonly erros: readonly { readonly codigo: string; readonly campo: string | null; readonly mensagem: string }[];
    }
  | {
      readonly ok: true;
      readonly repetido: boolean;
      readonly publicar: boolean;
      readonly notaCanceladaId: string;
      readonly numeroNf: string;
      readonly serieNf: string;
      readonly canceladaEm: string;
      readonly motivo: string | null;
      readonly atualizacao: {
        readonly estado: EstadoPedidoErp;
        readonly notas_aplicadas: NotaChave[];
        readonly itens_faturados_acumulados: Record<number, ItemFaturadoAcumulado>;
        readonly posicao_operacional: PosicaoOperacionalPedido;
        readonly ultimo_retorno_em: string;
      };
      readonly evento: PedidoFaturamentoEstornadoEvento;
    };

const norm = (s: string | null | undefined): string => (s ?? '').trim();

export function aplicarEstornoFaturamentoHub(
  pedido: PedidoNaFila | null,
  notasRegistradas: readonly NotaRegistradaHub[],
  retorno: RetornoEstornoFaturamento,
): ResultadoEstornoHub {
  if (!pedido || pedido.removido_em) {
    return {
      ok: false,
      codigo: 'pedido_desconhecido',
      mensagem: 'O Hub não conhece este pedido. Só pedidos aprovados e entregues ao Conector recebem estorno.',
      erros: [{ codigo: 'pedido_desconhecido', campo: null, mensagem: 'pedido não encontrado na fila do ERP' }],
    };
  }
  if (pedido.estado === 'cancelado' || pedido.estado === 'rejeitado_erp') {
    return {
      ok: false,
      codigo: 'transicao_invalida',
      mensagem: `Não é possível estornar faturamento de um pedido no estado ${pedido.estado}.`,
      erros: [{ codigo: 'transicao_invalida', campo: 'status', mensagem: `estado ${pedido.estado} não aceita estorno` }],
    };
  }

  const numeroNf = norm(retorno.estorno_nota?.numero_nf ?? retorno.nota?.numero);
  const serieNf = norm(retorno.estorno_nota?.serie_nf ?? retorno.nota?.serie ?? '');
  const canceladaEm = retorno.estorno_nota?.cancelada_em ?? retorno.ocorrido_em;
  const motivo = norm(retorno.estorno_nota?.motivo ?? retorno.motivo) || null;

  const notaAlvo = notasRegistradas.find(
    (n) => norm(n.numero_nf) === numeroNf && norm(n.serie_nf) === serieNf,
  );

  if (!notaAlvo) {
    return {
      ok: false,
      codigo: 'nota_nao_encontrada',
      mensagem: `Nota fiscal ${numeroNf}${serieNf ? `/${serieNf}` : ''} não encontrada neste pedido para estorno.`,
      erros: [{ codigo: 'nota_nao_encontrada', campo: 'estorno_nota', mensagem: 'nota fiscal não vinculada ao pedido' }],
    };
  }

  if (notaAlvo.cancelada_em) {
    const posAtual: PosicaoOperacionalPedido =
      pedido.posicao_operacional ??
      (pedido.estado === 'faturado_total'
        ? 'faturado'
        : pedido.estado === 'faturado_parcial'
          ? 'faturado_parcial'
          : 'liberado');
    return {
      ok: true,
      repetido: true,
      publicar: false,
      notaCanceladaId: notaAlvo.id,
      numeroNf,
      serieNf,
      canceladaEm: notaAlvo.cancelada_em,
      motivo,
      atualizacao: {
        estado: pedido.estado,
        notas_aplicadas: pedido.notas_aplicadas,
        itens_faturados_acumulados: pedido.itens_faturados_acumulados,
        posicao_operacional: posAtual,
        ultimo_retorno_em: retorno.ocorrido_em,
      },
      evento: {
        pedido_uuid: pedido.pedido_uuid,
        numero_nf: numeroNf,
        serie_nf: serieNf,
        motivo,
        cancelada_em: notaAlvo.cancelada_em,
        estado_recalculado: pedido.estado,
        posicao_operacional: posAtual,
        notas_ativas_restantes: notasRegistradas.filter((n) => !n.cancelada_em).length,
        itens_faturados_acumulados: Object.fromEntries(
          Object.entries(pedido.itens_faturados_acumulados).map(([k, v]) => [String(k), v]),
        ),
        ocorrido_em: retorno.ocorrido_em,
      },
    };
  }

  const notasAtivasRestantes = notasRegistradas.filter((n) => n.id !== notaAlvo.id && !n.cancelada_em);
  const acumulado: Record<number, ItemFaturadoAcumulado> = {};

  for (const nf of notasAtivasRestantes) {
    for (const item of nf.itens_json) {
      const antes = acumulado[item.sequencia];
      acumulado[item.sequencia] = {
        quantidade: somarQuantidades(antes?.quantidade ?? 0, item.quantidade),
        valor_cents: (antes?.valor_cents ?? 0) + Math.max(0, Math.trunc(item.valor_cents)),
      };
    }
  }

  const notasAplicadas: NotaChave[] = notasAtivasRestantes.map((n) => ({
    numero: norm(n.numero_nf),
    serie: norm(n.serie_nf) || null,
  }));

  const itensDoPedido = pedido.payload?.itens ?? [];
  const algumFaturado = Object.values(acumulado).some((v) => v.quantidade > 0);
  const todosCompletos =
    itensDoPedido.length > 0 &&
    itensDoPedido.every((it) => (acumulado[it.sequencia]?.quantidade ?? 0) >= it.quantidade);

  let estadoNovo: EstadoPedidoErp;
  let posicaoNova: PosicaoOperacionalPedido;

  if (notasAtivasRestantes.length === 0 || !algumFaturado) {
    estadoNovo = 'integrado';
    posicaoNova = 'liberado';
  } else if (todosCompletos) {
    estadoNovo = 'faturado_total';
    posicaoNova = 'faturado';
  } else {
    estadoNovo = 'faturado_parcial';
    posicaoNova = 'faturado_parcial';
  }

  const acumuladoStr: Record<string, { quantidade: number; valor_cents: number }> = Object.fromEntries(
    Object.entries(acumulado).map(([k, v]) => [String(k), v]),
  );

  return {
    ok: true,
    repetido: false,
    publicar: true,
    notaCanceladaId: notaAlvo.id,
    numeroNf,
    serieNf,
    canceladaEm,
    motivo,
    atualizacao: {
      estado: estadoNovo,
      notas_aplicadas: notasAplicadas,
      itens_faturados_acumulados: acumulado,
      posicao_operacional: posicaoNova,
      ultimo_retorno_em: retorno.ocorrido_em,
    },
    evento: {
      pedido_uuid: pedido.pedido_uuid,
      numero_nf: numeroNf,
      serie_nf: serieNf,
      motivo,
      cancelada_em: canceladaEm,
      estado_recalculado: estadoNovo,
      posicao_operacional: posicaoNova,
      notas_ativas_restantes: notasAtivasRestantes.length,
      itens_faturados_acumulados: acumuladoStr,
      ocorrido_em: retorno.ocorrido_em,
    },
  };
}
