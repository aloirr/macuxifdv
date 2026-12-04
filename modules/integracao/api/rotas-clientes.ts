/**
 * Rotas do Conector para o cliente novo (RN-INT-22; mesmo padrão dos pedidos, RN-INT-08).
 *  - `GET /clientes/pendentes`: `for update skip locked`, `pendente → enviado`, reentrega do `enviado` vencido; só o Conector que recebe pedidos.
 *  - `POST /clientes/{uuid}/retorno`: uma transação; grava o código (`external_id`) ou a rejeição na fila, idempotente, e publica
 *    `integracao.cliente.retorno_erp@1` (o Core consome e grava o código).
 *  - v1.0.30 (ADR 0069): o GET entrega `revisao` e `hash` das colunas; o retorno informa a revisão (recusa de revisão antiga = 200
 *    `obsoleto`, sem gravar; código de revisão antiga vale) e, na recusa, os erros por campo (mascarados no domain). Motivo, erros e hash
 *    nunca vão a log.
 */
import { ErroConector, type ContextoConector } from '@macuxi/platform-sdk';
import { type ClientesPendentes, ParamsCliente, type QueryClientesPendentes, type RetornoCliente, type RetornoClienteAceito } from '../contracts';
import { selecionarClientesPendentes } from '../domain';
import { exigirEscopoRest, type ConectorHub } from './autenticacao';
import { exigirHubPermitidoPorModo } from './empresa-modo';
import {
  clienteNaFila,
  COLUNAS_CLIENTE_FILA,
  executarRetornoClienteTx,
  type LinhaClienteFila,
} from './motor-retornos';
import { lerParametrosHub } from './parametros';

type Ctx<C = unknown, Q = unknown, P = unknown> = ContextoConector<ConectorHub, C, Q, P>;

const acessoNegado = () =>
  new ErroConector(403, { codigo: 'acesso_negado', mensagem: 'Este Conector não recebe clientes novos (na v1 só o Conector que recebe os pedidos aprovados também recebe os clientes). Ajuste em Integração ERP > Conectores.' });

export async function clientesPendentes(ctx: Ctx<unknown, QueryClientesPendentes>): Promise<ClientesPendentes> {
  if (!ctx.conector.recebe_pedidos) throw acessoNegado();
  exigirEscopoRest(ctx, 'pre-cadastros', 'ler');
  const parametros = lerParametrosHub(ctx.parametros(), ctx.log);
  const limite = Math.min(ctx.query.limite, parametros.pedidosPorConsulta);
  const agora = ctx.agora().toISOString();
  return ctx.comTenant(async (db) => {
    // pendentes + enviados vencidos (reentrega por timeout); quem outra consulta já travou fica de fora (skip locked)
    const { rows } = await db.query<LinhaClienteFila>(
      `select ${COLUNAS_CLIENTE_FILA} from integracao.cliente_fila_erp
        where tenant_id = $1 and deleted_at is null
          and (estado = 'pendente' or (estado = 'enviado' and enviado_em <= $2::timestamptz - ($3::float8 * interval '1 minute')))
        order by recebido_em, cliente_uuid
        limit $4
        for update skip locked`,
      [ctx.tenantId, agora, parametros.timeoutEnvioMin, limite],
    );
    const sel = selecionarClientesPendentes(rows.map(clienteNaFila), agora, { limite, timeoutMin: parametros.timeoutEnvioMin });
    for (const a of sel.atualizacoes) {
      await db.query(
        'update integracao.cliente_fila_erp set estado = $3, enviado_em = $4, tentativas = $5, conector_id = $6 where tenant_id = $1 and cliente_uuid = $2',
        [ctx.tenantId, a.cliente_uuid, a.estado, a.enviado_em, a.tentativas, ctx.conector.id],
      );
    }
    if (sel.entregar.length > 0) ctx.log.info({ entregues: sel.entregar.length, reenviados: sel.reenviados.length }, 'clientes entregues ao Conector');
    return { clientes: sel.entregar } as ClientesPendentes;
  });
}

export async function retornoCliente(ctx: Ctx<RetornoCliente, unknown, ReturnType<typeof ParamsCliente.parse>>): Promise<RetornoClienteAceito> {
  const retorno = ctx.corpo;
  if (retorno.cliente_uuid !== ctx.params.cliente_uuid) {
    throw new ErroConector(400, {
      codigo: 'requisicao_invalida',
      mensagem: 'O cliente_uuid do corpo não é o da URL. Envie o retorno em /clientes/{cliente_uuid}/retorno com o mesmo cliente.',
      erros: [{ codigo: 'cliente_uuid_divergente', campo: 'cliente_uuid', mensagem: 'cliente_uuid do corpo diferente do da URL' }],
    });
  }
  if (!ctx.conector.recebe_pedidos) throw acessoNegado();
  exigirEscopoRest(ctx, 'pre-cadastros', 'escrever');

  return ctx.comTenant(async (db, tx) => {
    // RN-INT-24: trava anti-duplicidade 409 quando a empresa está em `em_virada_validacao` ou `consumidor_erp_rest`
    await exigirHubPermitidoPorModo(db, ctx.tenantId, 'pre-cadastros');
    const r = await executarRetornoClienteTx(db, tx, {
      tenantId: ctx.tenantId,
      conectorId: ctx.conector.id,
      retorno,
    });
    if (!r.ok) throw new ErroConector(422, { codigo: r.codigo, mensagem: r.mensagem, erros: [...r.erros] });
    // sem motivo, erros nem hash (regra 8)
    ctx.log.info({ cliente_uuid: retorno.cliente_uuid, revisao: r.eventoRevisao, status: retorno.status, repetido: r.repetido, obsoleto: r.obsoleto }, 'retorno do cliente aplicado');
    return {
      cliente_uuid: retorno.cliente_uuid,
      estado: r.estadoAtual,
      repetido: r.repetido,
      revisao: r.revisao,
      ...(r.obsoleto ? { obsoleto: true as const } : {}),
    };
  });
}
