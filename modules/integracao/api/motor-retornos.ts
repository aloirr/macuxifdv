/**
 * Motor transacional compartilhado para aplicação de retornos de pedido e pré-cadastro (RD-1 / 🟡 4).
 *
 * Única fonte SQL + domínio usada tanto pelas rotas HTTP do Hub (`/integracao/v1/pedidos/:uuid/retorno` e
 * `/integracao/v1/clientes/:uuid/retorno`) quanto pelo Consumidor REST do Macuxi ERP (`consumidor-erp.ts`),
 * garantindo 100% de paridade em:
 * - atualização de `conector_id` inclusive em `cancelamento_recusado`;
 * - trava de quantidade fracionária (`ADR 0076 D6`, `avaliarFracaoRetorno`);
 * - trilha `pedido_retorno`, descarte parcial em `pedido_retorno_erro`, revisão de pré-cadastro e eventos de domínio.
 */
import type { ClienteBanco, TransacaoTenant } from '@macuxi/platform-sdk';
import {
  ehCancelamentoRecusado,
  ehEstornoFaturamento,
  type ErroCampoRetornoCliente,
  type ItemFaturadoDescartado,
  type RetornoCancelamentoRecusado,
  type RetornoCliente,
  type RetornoErp,
  type RetornoEstornoFaturamento,
} from '../contracts';
import {
  aplicarCancelamentoRecusado,
  aplicarEstornoFaturamentoHub,
  aplicarRetornoCliente,
  aplicarRetornoPedido,
  type ClienteNaFila,
  type ItemNotaRegistradaHub,
  type NotaRegistradaHub,
  type PedidoNaFila,
  type PedidoParaCancelar,
} from '../domain';
import { iso } from './bko-comum';
import {
  EVENTO_CLIENTE_RETORNO_ERP,
  EVENTO_PEDIDO_CANCELAMENTO_RECUSADO,
  EVENTO_PEDIDO_FATURAMENTO_ESTORNADO,
  EVENTO_PEDIDO_RETORNO_ERP,
} from './eventos';

export interface LinhaFila {
  pedido_uuid: string;
  estado: PedidoNaFila['estado'];
  payload: PedidoNaFila['payload'];
  enviado_em: Date | null;
  tentativas: number;
  numero_erp: string | null;
  motivo: string | null;
  notas_aplicadas: PedidoNaFila['notas_aplicadas'];
  itens_faturados_acumulados: PedidoNaFila['itens_faturados_acumulados'];
  retencao_codigo: PedidoNaFila['retencao_codigo'];
  retencao_mensagem?: string | null;
  posicao_operacional?: PedidoNaFila['posicao_operacional'];
  criticas?: PedidoNaFila['criticas'];
  itens_cortados?: PedidoNaFila['itens_cortados'];
  deleted_at: Date | null;
}

export const naFila = (l: LinhaFila): PedidoNaFila => ({
  pedido_uuid: l.pedido_uuid,
  estado: l.estado,
  payload: l.payload,
  retencao_codigo: l.retencao_codigo,
  ...(l.retencao_mensagem !== undefined ? { retencao_mensagem: l.retencao_mensagem } : {}),
  enviado_em: iso(l.enviado_em),
  tentativas: l.tentativas,
  numero_erp: l.numero_erp,
  motivo: l.motivo,
  notas_aplicadas: l.notas_aplicadas ?? [],
  itens_faturados_acumulados: l.itens_faturados_acumulados ?? {},
  ...(l.posicao_operacional !== undefined ? { posicao_operacional: l.posicao_operacional } : {}),
  ...(l.criticas !== undefined ? { criticas: l.criticas } : {}),
  ...(l.itens_cortados !== undefined ? { itens_cortados: l.itens_cortados } : {}),
  removido_em: iso(l.deleted_at),
});

export interface LinhaCancelamento {
  pedido_uuid: string;
  estado: PedidoParaCancelar['estado'];
  tentativas: number;
  numero_erp: string | null;
  deleted_at: Date | null;
  cancelamento_estado: PedidoParaCancelar['cancelamento_estado'];
  cancelamento_motivo: string | null;
  cancelamento_solicitado_em: Date | string | null;
  cancelamento_enviado_em: Date | string | null;
  cancelamento_tentativas: number;
}

export const paraCancelar = (l: LinhaCancelamento): PedidoParaCancelar => ({
  pedido_uuid: l.pedido_uuid,
  estado: l.estado,
  tentativas: l.tentativas,
  numero_erp: l.numero_erp,
  removido_em: iso(l.deleted_at),
  cancelamento_estado: l.cancelamento_estado,
  cancelamento_motivo: l.cancelamento_motivo,
  cancelamento_solicitado_em: iso(l.cancelamento_solicitado_em),
  cancelamento_enviado_em: iso(l.cancelamento_enviado_em),
  cancelamento_tentativas: l.cancelamento_tentativas,
});

export const COLUNAS_CANCELAMENTO =
  'pedido_uuid, estado, tentativas, numero_erp, deleted_at, cancelamento_estado, cancelamento_motivo, cancelamento_solicitado_em, cancelamento_enviado_em, cancelamento_tentativas';

export interface LinhaClienteFila {
  cliente_uuid: string;
  estado: ClienteNaFila['estado'];
  payload: Record<string, unknown>;
  recebido_em: Date | string;
  enviado_em: Date | string | null;
  tentativas: number;
  external_id: string | null;
  motivo: string | null;
  deleted_at: Date | string | null;
  revisao: number;
  hash: string | null;
  erros: ErroCampoRetornoCliente[] | null;
}

export const COLUNAS_CLIENTE_FILA =
  'cliente_uuid, estado, payload, recebido_em, enviado_em, tentativas, external_id, motivo, deleted_at, revisao, hash, erros';

export const clienteNaFila = (l: LinhaClienteFila): ClienteNaFila => ({
  cliente_uuid: l.cliente_uuid,
  estado: l.estado,
  payload: l.payload,
  recebido_em: iso(l.recebido_em)!,
  enviado_em: iso(l.enviado_em),
  tentativas: l.tentativas,
  external_id: l.external_id,
  motivo: l.motivo,
  removido_em: iso(l.deleted_at),
  revisao: l.revisao,
  hash: l.hash,
  erros: l.erros,
});

export interface ErroMotorRetorno {
  readonly ok: false;
  readonly codigo: string;
  readonly mensagem: string;
  readonly erros: readonly { readonly codigo: string; readonly campo: string | null; readonly mensagem: string }[];
}

export type ResultadoMotorRetornoPedido =
  | {
      readonly ok: true;
      readonly repetido: boolean;
      readonly estadoAtual: PedidoNaFila['estado'];
      readonly itensDescartados: readonly ItemFaturadoDescartado[];
      readonly cancelamentoRecusado: boolean;
    }
  | ErroMotorRetorno;

export type ResultadoMotorRetornoCliente =
  | {
      readonly ok: true;
      readonly repetido: boolean;
      readonly obsoleto: boolean;
      readonly revisao: number;
      readonly eventoRevisao: number;
      readonly estadoAtual: ClienteNaFila['estado'];
    }
  | ErroMotorRetorno;

async function executarCancelamentoRecusadoTx(
  db: ClienteBanco,
  tx: TransacaoTenant,
  entrada: { tenantId: string; conectorId: string; retorno: RetornoCancelamentoRecusado },
): Promise<ResultadoMotorRetornoPedido> {
  const { tenantId, conectorId, retorno } = entrada;
  const { rows } = await db.query<LinhaCancelamento & { cancelamento_recusa_motivo: string | null }>(
    `select ${COLUNAS_CANCELAMENTO}, cancelamento_recusa_motivo
       from integracao.pedido_fila_erp where tenant_id = $1 and pedido_uuid = $2 for update`,
    [tenantId, retorno.pedido_uuid],
  );
  const linha = rows[0];
  const r = aplicarCancelamentoRecusado(
    linha ? { ...paraCancelar(linha), cancelamento_recusa_motivo: linha.cancelamento_recusa_motivo } : null,
    { motivo: retorno.motivo, ocorrido_em: retorno.ocorrido_em },
  );
  if (!r.ok) {
    return {
      ok: false,
      codigo: r.codigo,
      mensagem: r.mensagem,
      erros: [{ codigo: r.codigo, campo: null, mensagem: r.mensagem }],
    };
  }
  if (!r.repetido) {
    await db.query(
      `update integracao.pedido_fila_erp
          set cancelamento_estado = 'recusado', cancelamento_recusa_motivo = $3,
              cancelamento_recusado_em = $4::timestamptz, conector_id = $5
        where tenant_id = $1 and pedido_uuid = $2`,
      [tenantId, retorno.pedido_uuid, r.atualizacao.cancelamento_recusa_motivo, r.atualizacao.cancelamento_recusado_em, conectorId],
    );
    await tx.publicar(EVENTO_PEDIDO_CANCELAMENTO_RECUSADO, r.evento, retorno.pedido_uuid);
  }
  return {
    ok: true,
    repetido: r.repetido,
    estadoAtual: linha?.estado ?? 'integrado',
    itensDescartados: [],
    cancelamentoRecusado: true,
  };
}

interface LinhaNotaFaturamentoHub {
  id: string;
  numero_nf: string;
  serie_nf: string;
  itens_json: ItemNotaRegistradaHub[];
  cancelada_em: Date | string | null;
}

async function executarEstornoFaturamentoTx(
  db: ClienteBanco,
  tx: TransacaoTenant,
  entrada: { tenantId: string; conectorId: string; retorno: RetornoEstornoFaturamento },
): Promise<ResultadoMotorRetornoPedido> {
  const { tenantId, conectorId, retorno } = entrada;
  const { rows: filaRows } = await db.query<LinhaFila>(
    `select pedido_uuid, estado, payload, enviado_em, tentativas, numero_erp, motivo, notas_aplicadas, itens_faturados_acumulados, retencao_codigo,
            posicao_operacional, criticas, itens_cortados, deleted_at
       from integracao.pedido_fila_erp where tenant_id = $1 and pedido_uuid = $2 for update`,
    [tenantId, retorno.pedido_uuid],
  );
  const { rows: notasRows } = await db.query<LinhaNotaFaturamentoHub>(
    `select id, numero_nf, serie_nf, itens_json, cancelada_em
       from integracao.pedido_faturamento_nota
      where tenant_id = $1 and pedido_uuid = $2 and deleted_at is null
      order by faturada_em, id`,
    [tenantId, retorno.pedido_uuid],
  );
  const notasRegistradas: NotaRegistradaHub[] = notasRows.map((n) => ({
    id: n.id,
    numero_nf: n.numero_nf,
    serie_nf: n.serie_nf ?? '',
    itens_json: n.itens_json ?? [],
    cancelada_em: iso(n.cancelada_em),
  }));

  const r = aplicarEstornoFaturamentoHub(filaRows[0] ? naFila(filaRows[0]) : null, notasRegistradas, retorno);
  if (!r.ok) {
    return { ok: false, codigo: r.codigo, mensagem: r.mensagem, erros: r.erros };
  }

  if (!r.repetido) {
    await db.query(
      `update integracao.pedido_faturamento_nota
          set cancelada_em = $3::timestamptz, cancelamento_motivo = $4
        where tenant_id = $1 and id = $2`,
      [tenantId, r.notaCanceladaId, r.canceladaEm, r.motivo],
    );
    await db.query(
      `update integracao.pedido_fila_erp
          set estado = $3, notas_aplicadas = $4::jsonb, itens_faturados_acumulados = $5::jsonb,
              posicao_operacional = $6, ultimo_retorno_em = $7, conector_id = $8
        where tenant_id = $1 and pedido_uuid = $2`,
      [
        tenantId,
        retorno.pedido_uuid,
        r.atualizacao.estado,
        JSON.stringify(r.atualizacao.notas_aplicadas),
        JSON.stringify(r.atualizacao.itens_faturados_acumulados),
        r.atualizacao.posicao_operacional,
        r.atualizacao.ultimo_retorno_em,
        conectorId,
      ],
    );
  }
  if (r.publicar) {
    await tx.publicar(EVENTO_PEDIDO_FATURAMENTO_ESTORNADO, r.evento, retorno.pedido_uuid);
  }
  return {
    ok: true,
    repetido: r.repetido,
    estadoAtual: r.atualizacao.estado,
    itensDescartados: [],
    cancelamentoRecusado: false,
  };
}

/**
 * Aplica um `RetornoErp` (inclusive `cancelamento_recusado` e `faturamento_estornado`) dentro da transação ativa do tenant,
 * gravando `pedido_fila_erp`, `pedido_faturamento_nota`, trilha `pedido_retorno`, erros de itens descartados e publicando o evento de domínio.
 */
export async function executarRetornoPedidoTx(
  db: ClienteBanco,
  tx: TransacaoTenant,
  entrada: { tenantId: string; conectorId: string; retorno: RetornoErp },
): Promise<ResultadoMotorRetornoPedido> {
  if (ehCancelamentoRecusado(entrada.retorno)) {
    return executarCancelamentoRecusadoTx(db, tx, {
      tenantId: entrada.tenantId,
      conectorId: entrada.conectorId,
      retorno: entrada.retorno,
    });
  }
  if (ehEstornoFaturamento(entrada.retorno)) {
    return executarEstornoFaturamentoTx(db, tx, {
      tenantId: entrada.tenantId,
      conectorId: entrada.conectorId,
      retorno: entrada.retorno,
    });
  }

  const { tenantId, conectorId, retorno } = entrada;
  const { rows } = await db.query<LinhaFila>(
    `select pedido_uuid, estado, payload, enviado_em, tentativas, numero_erp, motivo, notas_aplicadas, itens_faturados_acumulados, retencao_codigo,
            posicao_operacional, criticas, itens_cortados, deleted_at
       from integracao.pedido_fila_erp where tenant_id = $1 and pedido_uuid = $2 for update`,
    [tenantId, retorno.pedido_uuid],
  );
  const r = aplicarRetornoPedido(rows[0] ? naFila(rows[0]) : null, retorno);
  if (!r.ok) {
    return { ok: false, codigo: r.codigo, mensagem: r.mensagem, erros: r.erros };
  }

  const nota = retorno.nota ?? null;
  const notaNumero = nota?.numero.trim() ?? null;
  const notaSerie = nota?.serie?.trim() || null;

  let retornoId: string | null = null;
  if (!r.repetido) {
    const a = r.atualizacao;
    const atualizaOp = a.posicao_operacional !== undefined || a.criticas !== undefined || a.itens_cortados !== undefined;
    await db.query(
      `update integracao.pedido_fila_erp set
         cancelamento_estado = case when $3 = 'cancelado' and cancelamento_estado is not null then 'confirmado' else cancelamento_estado end,
         estado = $3, numero_erp = $4, motivo = $5, notas_aplicadas = $6::jsonb, itens_faturados_acumulados = $7::jsonb,
         ultimo_retorno_em = $8, conector_id = $9,
         nota_numero = case when $10::boolean then $11 else nota_numero end,
         nota_serie = case when $10::boolean then $12 else nota_serie end,
         nota_emitida_em = case when $10::boolean then $13::timestamptz else nota_emitida_em end,
         nota_total_cents = case when $10::boolean then $14::bigint else nota_total_cents end,
         posicao_operacional = case when $15::boolean then $16 else posicao_operacional end,
         criticas = case when $15::boolean then $17::jsonb else criticas end,
         itens_cortados = case when $15::boolean then $18::jsonb else itens_cortados end
       where tenant_id = $1 and pedido_uuid = $2`,
      [
        tenantId,
        retorno.pedido_uuid,
        a.estado,
        a.numero_erp,
        a.motivo,
        JSON.stringify(a.notas_aplicadas),
        JSON.stringify(a.itens_faturados_acumulados),
        a.ultimo_retorno_em,
        conectorId,
        nota !== null,
        notaNumero,
        notaSerie,
        nota?.emitida_em ?? null,
        nota?.total_cents ?? null,
        atualizaOp,
        a.posicao_operacional ?? null,
        a.criticas != null ? JSON.stringify(a.criticas) : null,
        a.itens_cortados != null ? JSON.stringify(a.itens_cortados) : null,
      ],
    );

    if ((retorno.status === 'faturado_parcial' || retorno.status === 'faturado_total') && notaNumero) {
      await db.query(
        `insert into integracao.pedido_faturamento_nota
           (tenant_id, pedido_uuid, numero_nf, serie_nf, emitida_em, total_cents, itens_json, faturada_em)
         values ($1, $2, $3, $4, $5::timestamptz, $6::bigint, $7::jsonb, $8::timestamptz)
         on conflict do nothing`,
        [
          tenantId,
          retorno.pedido_uuid,
          notaNumero,
          notaSerie ?? '',
          nota?.emitida_em ?? null,
          nota?.total_cents ?? null,
          JSON.stringify(r.evento.itens_faturados ?? []),
          retorno.ocorrido_em,
        ],
      );
    }

    const { rows: trilha } = await db.query<{ id: string }>(
      `insert into integracao.pedido_retorno
         (tenant_id, pedido_uuid, status, numero_erp, motivo, nota_numero, nota_serie, nota_emitida_em, nota_total_cents, itens_faturados,
          posicao_operacional, criticas, itens_cortados, ocorrido_em, conector_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12::jsonb, $13::jsonb, $14, $15)
       on conflict do nothing
       returning id`,
      [
        tenantId,
        retorno.pedido_uuid,
        retorno.status,
        a.numero_erp,
        retorno.motivo?.trim() || null,
        notaNumero,
        notaSerie,
        nota?.emitida_em ?? null,
        nota?.total_cents ?? null,
        r.evento.itens_faturados ? JSON.stringify(r.evento.itens_faturados) : null,
        retorno.posicao_operacional ?? null,
        retorno.criticas != null ? JSON.stringify(retorno.criticas) : null,
        retorno.itens_cortados != null ? JSON.stringify(retorno.itens_cortados) : null,
        retorno.ocorrido_em,
        conectorId,
      ],
    );
    retornoId = trilha[0]?.id ?? null;

    for (const e of r.erros_monitor) {
      await db.query(
        `insert into integracao.pedido_retorno_erro
           (tenant_id, pedido_uuid, pedido_retorno_id, status, numero_erp, nota_numero, nota_serie, ocorrido_em, indice, sequencia,
            produto_external_id, quantidade, codigo, codigos, campo, motivo, conector_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::text[], $15, $16, $17)`,
        [
          tenantId,
          e.pedido_uuid,
          retornoId,
          e.status,
          e.numero_erp,
          e.nota_numero,
          e.nota_serie,
          e.ocorrido_em,
          e.indice,
          e.sequencia,
          e.produto_external_id,
          e.quantidade,
          e.codigo,
          e.codigos,
          e.campo.slice(0, 200),
          e.motivo.slice(0, 1000),
          conectorId,
        ],
      );
    }
  }

  if (r.publicar) await tx.publicar(EVENTO_PEDIDO_RETORNO_ERP, r.evento, retorno.pedido_uuid);

  return {
    ok: true,
    repetido: r.repetido,
    estadoAtual: r.atualizacao.estado,
    itensDescartados: r.itens_descartados,
    cancelamentoRecusado: false,
  };
}

/**
 * Aplica um `RetornoCliente` dentro da transação ativa do tenant,
 * gravando `cliente_fila_erp` e publicando `integracao.cliente.retorno_erp@1` quando devido.
 */
export async function executarRetornoClienteTx(
  db: ClienteBanco,
  tx: TransacaoTenant,
  entrada: { tenantId: string; conectorId: string; retorno: RetornoCliente },
): Promise<ResultadoMotorRetornoCliente> {
  const { tenantId, conectorId, retorno } = entrada;
  const { rows } = await db.query<LinhaClienteFila>(
    `select ${COLUNAS_CLIENTE_FILA} from integracao.cliente_fila_erp where tenant_id = $1 and cliente_uuid = $2 for update`,
    [tenantId, retorno.cliente_uuid],
  );
  const linha = rows[0] ? clienteNaFila(rows[0]) : null;
  const r = aplicarRetornoCliente(linha, retorno);
  if (!r.ok) {
    return { ok: false, codigo: r.codigo, mensagem: r.mensagem, erros: r.erros };
  }
  if (r.gravar) {
    await db.query(
      'update integracao.cliente_fila_erp set estado = $3, external_id = $4, motivo = $5, erros = $6::jsonb, conector_id = $7 where tenant_id = $1 and cliente_uuid = $2',
      [
        tenantId,
        retorno.cliente_uuid,
        r.atualizacao.estado,
        r.atualizacao.external_id,
        r.atualizacao.motivo,
        r.atualizacao.erros ? JSON.stringify(r.atualizacao.erros) : null,
        conectorId,
      ],
    );
  }
  if (r.publicar) await tx.publicar(EVENTO_CLIENTE_RETORNO_ERP, r.evento, retorno.cliente_uuid);

  return {
    ok: true,
    repetido: r.repetido,
    obsoleto: r.obsoleto,
    revisao: r.revisao,
    eventoRevisao: r.evento.revisao,
    estadoAtual: r.gravar ? r.atualizacao.estado : linha!.estado,
  };
}
