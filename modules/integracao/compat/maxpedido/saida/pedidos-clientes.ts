/**
 * Saída passiva (polling) e retornos do protocolo maxPedido v2026.10.08 (ADR 0092 §6, RN-INT-40):
 * - `GET /StatusPedidos/:listaStatus/:tipoPedido` -> `Objeto_Json.txt` (String JSON) com grafia literal `sucess`/`error`
 * - `PUT /StatusPedidos` e `PUT /StatusCriticas` -> `executarRetornoPedidoTx` (T-0242: `posicao_operacional`, `criticas`, `itens_cortados`)
 * - `GET /StatusClientes/:listaStatus` -> `Objeto_Json_Cli.txt` (String JSON) com chave literal `objeto_Json` (J maiúsculo!)
 * - `PUT /StatusClientes` -> `executarRetornoClienteTx` (ADR 0069: `vinculado` com `Codigo` ou `rejeitado_erp` com `CriticaImportacao`)
 */
import type { ClienteBanco, TransacaoTenant } from '@macuxi/platform-sdk';
import type { CriticaRetornoPedido, ItemCortadoRetornoPedido, RetornoCliente, RetornoErp } from '../../../contracts';
import { executarRetornoClienteTx, executarRetornoPedidoTx } from '../../../api/motor-retornos';
import {
  centavosParaDecimalReais,
  decimalOracleParaQuantidade,
  extrairListaRegistrosMaiusculos,
  normalizarChavesMaiusculas,
  sanitizarTextoSemPii,
  utcParaLocalSemOffset,
} from '../http/normalizador';
import { mapearPosicaoPedidoErp } from '../tradutores/entrada-tradutores';
import {
  garantirIdClienteCompat,
  garantirIdPedidoCompat,
  resolverPedidoUuidPorIdCompat,
  resolverPreCadastroUuidPorIdCompat,
} from './mapa-sequencial';

interface LinhaPedidoFila {
  pedido_uuid: string;
  estado: string;
  payload: Record<string, unknown>;
  created_at: Date | string;
}

interface LinhaClienteFilaSaida {
  cliente_uuid: string;
  estado: string;
  payload: Record<string, unknown>;
  revisao: number;
  created_at: Date | string;
}

const numOuStr = (v: unknown): number | string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s) return null;
  return /^\d+$/.test(s) ? Number(s) : s;
};

/** Serializa um pedido da `integracao.pedido_fila_erp` para o formato `Objeto_Json.txt` (String JSON). */
export function serializarPedidoParaObjetoJson(
  idPedido: number,
  payload: Record<string, unknown>,
  fusoTenant: string,
  criadoEmIso: string,
): string {
  const itensBrutos = Array.isArray(payload.itens) ? (payload.itens as Record<string, unknown>[]) : [];
  const itens = itensBrutos.map((it, idx) => {
    const precoUnitCents = Number(it.preco_unitario_cents ?? it.preco_liquido_cents ?? 0);
    const precoTabCents = Number(it.preco_tabela_cents ?? precoUnitCents);
    const qt = Number(it.quantidade ?? 1);
    const percDesc =
      typeof it.desconto_pct === 'number'
        ? Number(it.desconto_pct.toFixed(2))
        : precoTabCents > 0
          ? Number((((precoTabCents - precoUnitCents) / precoTabCents) * 100).toFixed(2))
          : 0;
    return {
      Numseq: Number(it.sequencia ?? idx + 1),
      Codprod: numOuStr(it.produto_external_id ?? it.sku ?? ''),
      Qt: qt,
      Pvenda: centavosParaDecimalReais(precoUnitCents),
      Ptabela: centavosParaDecimalReais(precoTabCents),
      Percdesc: Math.max(0, percDesc),
      Unidade: String(it.unidade ?? 'UN').toUpperCase(),
      Qtunitcx: Number(it.fator_embalagem ?? it.caixa_master_quantidade ?? 1),
    };
  });

  const totalCents = Number(payload.total_cents ?? payload.valor_total_cents ?? 0);
  const descontoCents = Number(payload.desconto_cents ?? 0);
  const dtIso = typeof payload.criado_em === 'string' ? payload.criado_em : criadoEmIso;
  const tipoVenda = String(payload.tipo ?? '').toLowerCase() === 'bonificacao' ? 5 : 1;

  return JSON.stringify({
    Numpedrca: idPedido,
    Codcli: numOuStr(payload.cliente_external_id),
    Codusur: numOuStr(payload.vendedor_external_id),
    Codfilial: String(payload.filial_external_id ?? '1'),
    Codcob: String(payload.forma_pagamento_codigo ?? payload.forma_pagamento_external_id ?? 'DIN'),
    Codplpag: numOuStr(payload.prazo_pagamento_external_id ?? payload.prazo_pagamento_codigo ?? 1),
    Dtpedido: utcParaLocalSemOffset(dtIso, fusoTenant),
    Vltotal: centavosParaDecimalReais(totalCents),
    Vldesconto: centavosParaDecimalReais(descontoCents),
    Obs: typeof payload.observacao === 'string' ? payload.observacao.slice(0, 500) : '',
    Obs1: typeof payload.observacao_entrega === 'string' ? payload.observacao_entrega.slice(0, 200) : '',
    Obs2: '',
    TipoVenda: tipoVenda,
    Frete: String(payload.tipo_frete ?? 'CIF').toUpperCase(),
    CodTransp: numOuStr(payload.transportadora_external_id),
    CodEndEnt: numOuStr(payload.endereco_entrega_external_id),
    Itens: itens,
  });
}

/** `GET /StatusPedidos/:listaStatus/:tipoPedido` — polling passivo de pedidos aprovados. */
export async function consultarStatusPedidosCompat(
  db: ClienteBanco,
  entrada: { tenantId: string; listaStatus: string; tipoPedido: string; fuso: string; agora: Date },
): Promise<{ sucess: Record<string, unknown>[]; error: Record<string, unknown>[] }> {
  const codigos = new Set(
    entrada.listaStatus
      .split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n)),
  );
  const estadosSql: string[] = [];
  if (codigos.size === 0 || codigos.has(1)) estadosSql.push('pendente', 'enviado');
  if (codigos.has(2)) estadosSql.push('integrado', 'faturado_parcial', 'faturado_total');
  if (codigos.has(4)) estadosSql.push('rejeitado_erp');

  if (estadosSql.length === 0) return { sucess: [], error: [] };

  const { rows } = await db.query<LinhaPedidoFila>(
    `select pedido_uuid, estado, payload, created_at
       from integracao.pedido_fila_erp
      where tenant_id = $1 and deleted_at is null and estado = any($2::text[])
      order by created_at asc
      limit 200`,
    [entrada.tenantId, estadosSql],
  );

  const tipoFiltro = Number.parseInt(entrada.tipoPedido.trim(), 10);
  const itensSaida: Record<string, unknown>[] = [];
  const pendentesParaMarcar: string[] = [];

  for (const row of rows) {
    const tipoVenda = String(row.payload?.tipo ?? '').toLowerCase() === 'bonificacao' ? 5 : 1;
    if (Number.isFinite(tipoFiltro) && tipoFiltro !== 0 && tipoFiltro !== tipoVenda) continue;

    const idPedido = await garantirIdPedidoCompat(db, entrada.tenantId, row.pedido_uuid);
    const criadoEmIso = row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString();
    const statusNum = row.estado === 'pendente' || row.estado === 'enviado' ? 1 : row.estado === 'rejeitado_erp' ? 4 : 2;

    itensSaida.push({
      id: idPedido,
      numpedrca: idPedido,
      status: statusNum,
      tipoPedido: tipoVenda,
      dataInclusao: criadoEmIso,
      objeto_json: serializarPedidoParaObjetoJson(idPedido, row.payload ?? {}, entrada.fuso, criadoEmIso),
    });

    if (row.estado === 'pendente') {
      pendentesParaMarcar.push(row.pedido_uuid);
    }
  }

  if (pendentesParaMarcar.length > 0) {
    await db.query(
      `update integracao.pedido_fila_erp
          set estado = 'enviado',
              enviado_em = $3::timestamptz,
              tentativas = tentativas + 1
        where tenant_id = $1 and pedido_uuid = any($2::uuid[]) and estado = 'pendente'`,
      [entrada.tenantId, pendentesParaMarcar, entrada.agora.toISOString()],
    );
  }

  return { sucess: itensSaida, error: [] };
}

function parseCriticaObjeto(bruto: unknown): Record<string, unknown> {
  if (!bruto) return {};
  if (typeof bruto === 'string') {
    const s = bruto.trim();
    if (!s) return {};
    try {
      const p: unknown = JSON.parse(s);
      if (p && typeof p === 'object' && !Array.isArray(p)) {
        return normalizarChavesMaiusculas(p, 2) as Record<string, unknown>;
      }
    } catch {
      return { CRITICAIMPORTACAO: s };
    }
  }
  if (typeof bruto === 'object' && !Array.isArray(bruto)) {
    return normalizarChavesMaiusculas(bruto, 2) as Record<string, unknown>;
  }
  return {};
}

/** `PUT /StatusPedidos` e `PUT /StatusCriticas` — traduz e aplica via `executarRetornoPedidoTx` (T-0242). */
export async function processarRetornoPedidosCompat(
  db: ClienteBanco,
  tx: TransacaoTenant,
  entrada: { tenantId: string; conectorId: string; corpo: unknown; agora: Date },
): Promise<{ processados: number; ignorados: number }> {
  const registros = extrairListaRegistrosMaiusculos(entrada.corpo);
  let processados = 0;
  let ignorados = 0;
  const agoraIso = entrada.agora.toISOString();

  for (const r of registros) {
    const idRaw = r.NUMPEDRCA ?? r.ID ?? r.IDPEDIDO;
    const idPedido = Number.parseInt(String(idRaw ?? ''), 10);
    if (!Number.isFinite(idPedido) || idPedido < 1) {
      ignorados++;
      continue;
    }

    const pedidoUuid = await resolverPedidoUuidPorIdCompat(db, entrada.tenantId, idPedido);
    if (!pedidoUuid) {
      ignorados++;
      continue;
    }

    const criticaObj = parseCriticaObjeto(r.CRITICA ?? r.OBJETO_JSON ?? r.RETORNO);
    const statusNum = Number.parseInt(String(r.STATUS ?? criticaObj.STATUS ?? ''), 10);
    const numpedErp = String(r.NUMPED ?? criticaObj.NUMPED ?? '').trim() || null;
    const posicaoErp = String(r.POSICAOPEDIDOERP ?? criticaObj.POSICAOPEDIDOERP ?? r.POSICAO ?? criticaObj.POSICAO ?? '').trim() || null;
    const msgBruta = String(
      r.CRITICAIMPORTACAO ?? criticaObj.CRITICAIMPORTACAO ?? r.MOTIVO ?? criticaObj.MOTIVO ?? r.RETORNOIMPORTACAO ?? '',
    ).trim();
    const msgLimpa = msgBruta ? sanitizarTextoSemPii(msgBruta, 500) : null;

    // Itens cortados
    const itensBrutos = Array.isArray(r.ITENS)
      ? (r.ITENS as Record<string, unknown>[])
      : Array.isArray(criticaObj.ITENS)
        ? (criticaObj.ITENS as Record<string, unknown>[])
        : [];
    const itensCortados: ItemCortadoRetornoPedido[] = [];
    for (let idx = 0; idx < itensBrutos.length; idx++) {
      const it = normalizarChavesMaiusculas(itensBrutos[idx], 1) as Record<string, unknown>;
      const qtPedida = decimalOracleParaQuantidade((it.QTPEDIDA ?? it.QT) as string | number) ?? 0;
      const qtAtendida = decimalOracleParaQuantidade((it.QTATENDIDA ?? it.QTATEND) as string | number);
      let qtCortada = decimalOracleParaQuantidade((it.QTCORTADA ?? it.QTCORTE) as string | number) ?? 0;
      if (qtCortada <= 0 && qtAtendida !== null && qtPedida > qtAtendida) {
        qtCortada = Number((qtPedida - qtAtendida).toFixed(4));
      }
      if (qtCortada > 0) {
        itensCortados.push({
          sequencia: Math.max(1, Number.parseInt(String(it.NUMSEQ ?? it.SEQUENCIA ?? idx + 1), 10) || idx + 1),
          produto_external_id: String(it.CODPROD ?? it.PRODUTO_EXTERNAL_ID ?? idx + 1),
          quantidade_pedida: Math.max(qtPedida, qtCortada),
          quantidade_atendida: qtAtendida !== null ? Math.max(0, qtAtendida) : Math.max(0, Number((qtPedida - qtCortada).toFixed(4))),
          quantidade_cortada: qtCortada,
          motivo: sanitizarTextoSemPii(String(it.MOTIVOCORTE ?? it.MOTIVO ?? 'Corte no ERP'), 300),
        });
      }
    }

    const criticas: CriticaRetornoPedido[] = [];
    if (msgLimpa) {
      criticas.push({
        codigo: statusNum === 4 ? 'REJEICAO_IMPORTACAO' : posicaoErp ? `ERP_${posicaoErp.toUpperCase()}` : 'CRITICA_ERP',
        severidade: statusNum === 4 || posicaoErp?.toUpperCase() === 'B' || posicaoErp?.toUpperCase() === 'C' ? 'erro' : 'aviso',
        mensagem: msgLimpa,
        registrado_em: agoraIso,
      });
    }

    let retorno: RetornoErp;
    if (statusNum === 4 && !numpedErp) {
      retorno = {
        versao_contrato: 'v1',
        pedido_uuid: pedidoUuid,
        status: 'rejeitado_erp',
        motivo: msgLimpa ?? 'Pedido rejeitado na importação pelo ERP.',
        ...(criticas.length > 0 ? { criticas } : {}),
        ...(itensCortados.length > 0 ? { itens_cortados: itensCortados } : {}),
        ocorrido_em: agoraIso,
      };
    } else {
      const mapeado = mapearPosicaoPedidoErp(posicaoErp ?? 'P', {
        motivo: msgLimpa,
        temCorte: itensCortados.length > 0,
      });
      const numeroEfetivo = numpedErp ?? String(idPedido);
      if (mapeado.status === 'cancelado') {
        retorno = {
          versao_contrato: 'v1',
          pedido_uuid: pedidoUuid,
          status: 'cancelado',
          numero_erp: numeroEfetivo,
          motivo: msgLimpa ?? 'Pedido cancelado no ERP.',
          posicao_operacional: 'cancelado',
          ...(criticas.length > 0 ? { criticas } : {}),
          ocorrido_em: agoraIso,
        };
      } else {
        retorno = {
          versao_contrato: 'v1',
          pedido_uuid: pedidoUuid,
          status: mapeado.status === 'faturado_parcial' || mapeado.status === 'faturado_total' ? 'integrado' : mapeado.status,
          numero_erp: numeroEfetivo,
          ...(msgLimpa ? { motivo: msgLimpa } : {}),
          posicao_operacional: mapeado.posicao_operacional,
          ...(criticas.length > 0 ? { criticas } : {}),
          ...(itensCortados.length > 0 ? { itens_cortados: itensCortados } : {}),
          ocorrido_em: agoraIso,
        };
      }
    }

    const res = await executarRetornoPedidoTx(db, tx, {
      tenantId: entrada.tenantId,
      conectorId: entrada.conectorId,
      retorno,
    });
    if (res.ok) processados++;
    else ignorados++;
  }

  return { processados, ignorados };
}

/** Serializa um pré-cadastro da `integracao.cliente_fila_erp` para `Objeto_Json_Cli.txt` (String JSON). */
export function serializarClienteParaObjetoJson(idCliente: number, payload: Record<string, unknown>): string {
  const endPrincipal = (payload.endereco_principal ?? payload.endereco ?? {}) as Record<string, unknown>;
  const endCobranca = (payload.endereco_cobranca ?? endPrincipal) as Record<string, unknown>;
  const endEntrega = (payload.endereco_entrega ?? endPrincipal) as Record<string, unknown>;

  return JSON.stringify({
    Id: idCliente,
    Cliente: String(payload.razao_social ?? '').slice(0, 160),
    Fantasia: String(payload.nome_fantasia ?? payload.razao_social ?? '').slice(0, 160),
    Cgcent: String(payload.documento ?? '').replace(/\D+/g, ''),
    Ieent: String(payload.inscricao_estadual ?? ''),
    Telent: String(payload.telefone ?? ''),
    Email: String(payload.email ?? ''),
    Endercom: String(endPrincipal.logradouro ?? ''),
    Numerocom: String(endPrincipal.numero ?? ''),
    Complementocom: String(endPrincipal.complemento ?? ''),
    Bairrocom: String(endPrincipal.bairro ?? ''),
    Municcom: String(endPrincipal.cidade ?? ''),
    Estcom: String(endPrincipal.uf ?? ''),
    Cepcom: String(endPrincipal.cep ?? '').replace(/\D+/g, ''),
    Endercob: String(endCobranca.logradouro ?? ''),
    Numerocob: String(endCobranca.numero ?? ''),
    Complementocob: String(endCobranca.complemento ?? ''),
    Bairrocob: String(endCobranca.bairro ?? ''),
    Municcob: String(endCobranca.cidade ?? ''),
    Estcob: String(endCobranca.uf ?? ''),
    Cepcob: String(endCobranca.cep ?? '').replace(/\D+/g, ''),
    Enderent: String(endEntrega.logradouro ?? ''),
    Numeroent: String(endEntrega.numero ?? ''),
    Complementoent: String(endEntrega.complemento ?? ''),
    Bairroent: String(endEntrega.bairro ?? ''),
    Municent: String(endEntrega.cidade ?? ''),
    Estent: String(endEntrega.uf ?? ''),
    Cepent: String(endEntrega.cep ?? '').replace(/\D+/g, ''),
    Codcidade: String(endEntrega.codigo_municipio ?? endPrincipal.codigo_municipio ?? ''),
    Latitude: payload.latitude ?? null,
    Longitude: payload.longitude ?? null,
    Codusur1: numOuStr(payload.vendedor_external_id),
    Codfilialnf: String(payload.filial_external_id ?? '1'),
    CodigoFdv: String(payload.codigo_fdv ?? ''),
  });
}

/** `GET /StatusClientes/:listaStatus` — polling passivo de pré-cadastros (chave literal `objeto_Json`!). */
export async function consultarStatusClientesCompat(
  db: ClienteBanco,
  entrada: { tenantId: string; listaStatus: string; agora: Date },
): Promise<{ sucess: Record<string, unknown>[]; error: Record<string, unknown>[] }> {
  const codigos = new Set(
    entrada.listaStatus
      .split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n)),
  );
  const estadosSql: string[] = [];
  if (codigos.size === 0 || codigos.has(1)) estadosSql.push('pendente', 'enviado');
  if (codigos.has(2)) estadosSql.push('vinculado');
  if (codigos.has(4)) estadosSql.push('rejeitado');

  if (estadosSql.length === 0) return { sucess: [], error: [] };

  const { rows } = await db.query<LinhaClienteFilaSaida>(
    `select cliente_uuid, estado, payload, revisao, created_at
       from integracao.cliente_fila_erp
      where tenant_id = $1 and deleted_at is null and estado = any($2::text[])
      order by created_at asc
      limit 200`,
    [entrada.tenantId, estadosSql],
  );

  const itens: Record<string, unknown>[] = [];
  const pendentes: string[] = [];
  for (const row of rows) {
    const idCliente = await garantirIdClienteCompat(db, entrada.tenantId, row.cliente_uuid);
    const statusNum = row.estado === 'pendente' || row.estado === 'enviado' ? 1 : row.estado === 'rejeitado' ? 4 : 2;
    itens.push({
      id: idCliente,
      status: statusNum,
      // ATENÇÃO: chave literal `objeto_Json` (J maiúsculo) exigida pelo protocolo MáximaTech v2026.10.08
      objeto_Json: serializarClienteParaObjetoJson(idCliente, row.payload ?? {}),
    });
    if (row.estado === 'pendente') pendentes.push(row.cliente_uuid);
  }

  if (pendentes.length > 0) {
    await db.query(
      `update integracao.cliente_fila_erp
          set estado = 'enviado',
              enviado_em = $3::timestamptz,
              tentativas = tentativas + 1
        where tenant_id = $1 and cliente_uuid = any($2::uuid[]) and estado = 'pendente'`,
      [entrada.tenantId, pendentes, entrada.agora.toISOString()],
    );
  }

  return { sucess: itens, error: [] };
}

/** `PUT /StatusClientes` — aplica vínculo (`Codigo`) ou rejeição (`CriticaImportacao`) via `executarRetornoClienteTx`. */
export async function processarRetornoClientesCompat(
  db: ClienteBanco,
  tx: TransacaoTenant,
  entrada: { tenantId: string; conectorId: string; corpo: unknown; agora: Date },
): Promise<{ processados: number; ignorados: number }> {
  const registros = extrairListaRegistrosMaiusculos(entrada.corpo);
  let processados = 0;
  let ignorados = 0;
  const agoraIso = entrada.agora.toISOString();

  for (const r of registros) {
    const idCliente = Number.parseInt(String(r.ID ?? r.IDCLIENTE ?? ''), 10);
    if (!Number.isFinite(idCliente) || idCliente < 1) {
      ignorados++;
      continue;
    }
    const clienteUuid = await resolverPreCadastroUuidPorIdCompat(db, entrada.tenantId, idCliente);
    if (!clienteUuid) {
      ignorados++;
      continue;
    }

    const fila = await db.query<{ revisao: number }>(
      'select revisao from integracao.cliente_fila_erp where tenant_id = $1 and cliente_uuid = $2 and deleted_at is null limit 1',
      [entrada.tenantId, clienteUuid],
    );
    const revisao = fila.rows[0]?.revisao ?? 1;

    const codigoErp = String(r.CODIGO ?? r.CODCLI ?? '').trim();
    const critica = String(r.CRITICAIMPORTACAO ?? r.RETORNOIMPORTACAO ?? '').trim();

    const retorno: RetornoCliente = codigoErp
      ? {
          versao_contrato: 'v1',
          cliente_uuid: clienteUuid,
          status: 'vinculado',
          external_id: codigoErp,
          revisao,
          ocorrido_em: agoraIso,
        }
      : {
          versao_contrato: 'v1',
          cliente_uuid: clienteUuid,
          status: 'rejeitado_erp',
          motivo: sanitizarTextoSemPii(critica || 'Pré-cadastro rejeitado pelo ERP.', 1000),
          revisao,
          ocorrido_em: agoraIso,
        };

    const res = await executarRetornoClienteTx(db, tx, {
      tenantId: entrada.tenantId,
      conectorId: entrada.conectorId,
      retorno,
    });
    if (res.ok) processados++;
    else ignorados++;
  }

  return { processados, ignorados };
}
