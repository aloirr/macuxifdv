/**
 * T-0242: funções puras de apresentação do estágio operacional (`posicao_operacional`), críticas estruturadas
 * (`criticas_erp[]`) e cortes por item (`itens_cortados_erp[]`) no detalhe do pedido (BKO Web + App Campo).
 * Regra visual (MENOS É MAIS): zero badge verde; selos só em exceções (`Corte parcial`, `Bloqueado crédito`, `Bloqueado comercial`, `Cancelado`).
 */
import type { ItemCortadoErpPedido, PosicaoOperacionalPedidoVendedor } from './retorno-erp';

export interface EtapaOperacionalUi {
  numero: 1 | 2 | 3 | 4;
  id: 'recebido' | 'liberado' | 'separacao' | 'faturado';
  titulo: string;
  estado: 'concluido' | 'atual' | 'pendente';
  /** Preenchido SOMENTE em exceção (nunca selo verde!). */
  seloExcecao: { texto: string; tom: 'warning' | 'danger' } | null;
  subtitulo: string | null;
}

const INDICE_POSICAO: Record<PosicaoOperacionalPedidoVendedor, number> = {
  pendente: 1,
  bloqueado_credito: 1,
  bloqueado_comercial: 1,
  liberado: 2,
  em_separacao: 3,
  faturado_parcial: 4,
  faturado: 4,
  cancelado: 1,
};

function inferirPosicaoPeloStatus(status: string): PosicaoOperacionalPedidoVendedor {
  switch (status) {
    case 'invoiced':
      return 'faturado';
    case 'invoiced_partial':
      return 'faturado_parcial';
    case 'integrated':
      return 'liberado';
    case 'cancelled':
      return 'cancelado';
    default:
      return 'pendente';
  }
}

/**
 * Monta as 4 etapas horizontais do stepper operacional do pedido (`Recebido → Liberado → Separação → Faturado`).
 */
export function etapasOperacionaisDoPedido(entrada: {
  posicao_operacional?: PosicaoOperacionalPedidoVendedor | null;
  status: string;
  temCorte?: boolean;
}): EtapaOperacionalUi[] {
  const pos = entrada.posicao_operacional ?? inferirPosicaoPeloStatus(entrada.status);
  const idx = INDICE_POSICAO[pos];
  const bloqueioCredito = pos === 'bloqueado_credito';
  const bloqueioComercial = pos === 'bloqueado_comercial';
  const cancelado = pos === 'cancelado';
  const corteParcial = Boolean(entrada.temCorte) || pos === 'faturado_parcial';

  const base: ReadonlyArray<{ numero: 1 | 2 | 3 | 4; id: EtapaOperacionalUi['id']; titulo: string }> = [
    { numero: 1, id: 'recebido', titulo: 'Recebido' },
    { numero: 2, id: 'liberado', titulo: 'Liberado' },
    { numero: 3, id: 'separacao', titulo: 'Separação' },
    { numero: 4, id: 'faturado', titulo: 'Faturado' },
  ];

  return base.map((etapa) => {
    let estado: EtapaOperacionalUi['estado'];
    if (pos === 'faturado') {
      estado = 'concluido';
    } else if (etapa.numero < idx) {
      estado = 'concluido';
    } else if (etapa.numero === idx) {
      estado = 'atual';
    } else {
      estado = 'pendente';
    }

    let seloExcecao: EtapaOperacionalUi['seloExcecao'] = null;
    if (etapa.numero === 1 && cancelado) seloExcecao = { texto: 'Cancelado', tom: 'danger' };
    else if (etapa.numero === 1 && bloqueioCredito) seloExcecao = { texto: 'Bloqueado crédito', tom: 'danger' };
    else if (etapa.numero === 1 && bloqueioComercial) seloExcecao = { texto: 'Bloqueado comercial', tom: 'warning' };
    else if (etapa.numero === idx && corteParcial && (idx === 3 || idx === 4)) seloExcecao = { texto: 'Corte parcial', tom: 'warning' };

    const subtitulo =
      estado === 'pendente'
        ? etapa.numero === 4
          ? 'Aguardando separação'
          : 'Pendente'
        : estado === 'concluido'
          ? 'Concluído'
          : 'Etapa atual';

    return { ...etapa, estado, seloExcecao, subtitulo };
  });
}

export interface ResumoCorteItemUi {
  qtdPedida: number;
  qtdAtendida: number;
  qtdCortada: number;
  motivo: string | null;
  cortado: boolean;
}

/**
 * T-0242: localiza o corte do item pelo número de sequência (1-based) ou pelo código ERP.
 */
export function corteDoItemNoPedido(
  item: { erp_code: string; quantity: number; quantity_invoiced?: number },
  sequencia1Based: number,
  itensCortados?: ReadonlyArray<ItemCortadoErpPedido> | null,
): ResumoCorteItemUi {
  const encontrado = (itensCortados ?? []).find(
    (c) => c.sequencia === sequencia1Based || c.produto_external_id.trim().toUpperCase() === item.erp_code.trim().toUpperCase(),
  );
  if (encontrado) {
    return {
      qtdPedida: encontrado.quantidade_pedida,
      qtdAtendida: encontrado.quantidade_atendida,
      qtdCortada: encontrado.quantidade_cortada,
      motivo: encontrado.motivo,
      cortado: encontrado.quantidade_cortada > 0,
    };
  }
  return {
    qtdPedida: item.quantity,
    qtdAtendida: item.quantity_invoiced ?? item.quantity,
    qtdCortada: 0,
    motivo: null,
    cortado: false,
  };
}
