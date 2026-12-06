/**
 * Rotas do Conector para pedidos e sinal de vida (desenho T-0032 §4: A5, A6).
 *  - A5 `GET /pedidos/pendentes` (RN-INT-08): `for update skip locked`, `pendente → enviado`; só o Conector que recebe pedidos (P-7).
 *  - A5 `POST /pedidos/{uuid}/retorno` (RN-INT-08, P-4): uma transação; item faturado inválido NÃO recusa (200 + `itens_descartados`
 *    + `pedido_retorno_erro`); recusa só de pedido/estado/número (422). Evento `integracao.pedido.retorno_erp@1` na mesma transação.
 *  - A6 `POST /sinal` (RN-INT-11): grava o sinal e responde com a política de versão do tenant; liberada abaixo da mínima.
 */
import { ErroConector, type ContextoConector } from '@macuxi/platform-sdk';
import {
  CABECALHO_CONECTOR_VERSAO,
  ehCancelamentoRecusado,
  ehEstornoFaturamento,
  ParamsPedido,
  QueryPedidosPendentes,
  RetornoErp,
  type PedidosPendentes,
  type PoliticaVersaoConector,
  type RespostaSinal,
  type RetornoAceito,
  type SimularImpostosEntrada,
  type SimularImpostosResposta,
  type SinalConector,
} from '../contracts';
import { avaliarFracaoRetorno, conectorAtendePedido, selecionarCancelamentos, selecionarPendentes, simularImpostosPorForaHub, versaoInformada } from '../domain';
import { exigirEscopoRest, type ConectorHub } from './autenticacao';
import { exigirHubPermitidoPorModo } from './empresa-modo';
import {
  COLUNAS_CANCELAMENTO,
  executarRetornoPedidoTx,
  naFila,
  paraCancelar,
  type LinhaCancelamento,
  type LinhaFila,
} from './motor-retornos';
import { lerParametrosHub } from './parametros';
import { exigirFracaoLiberada } from './trava-fracao';

type Ctx<C = unknown, Q = unknown, P = unknown> = ContextoConector<ConectorHub, C, Q, P>;

const acessoNegadoSemPedidos = () =>
  new ErroConector(403, { codigo: 'acesso_negado', mensagem: 'Este Conector não recebe pedidos (na v1 só um Conector por empresa recebe os pedidos aprovados). Ajuste em Integração ERP > Conectores.' });

// ---------------------------------------------------------------------------------------------------------------- GET /pedidos/pendentes

export async function pedidosPendentes(ctx: Ctx<unknown, ReturnType<typeof QueryPedidosPendentes.parse>>): Promise<PedidosPendentes> {
  if (!ctx.conector.recebe_pedidos) throw acessoNegadoSemPedidos();
  exigirEscopoRest(ctx, 'pedidos', 'ler');
  const parametros = lerParametrosHub(ctx.parametros(), ctx.log);
  const limite = Math.min(ctx.query.limite, parametros.pedidosPorConsulta);
  const agora = ctx.agora().toISOString();
  const versaoConector = versaoInformada(ctx.cabecalhos?.[CABECALHO_CONECTOR_VERSAO.toLowerCase()], null);
  return ctx.comTenant(async (db) => {
    // ADR 0016: pedido que exige Conector mais novo fica na fila (sem travar os demais do `limit`); o alerta do monitor avisa
    const { rows: exigencias } = await db.query<{ exige_conector: string }>(
      "select distinct exige_conector from integracao.pedido_fila_erp where tenant_id = $1 and deleted_at is null and estado in ('pendente', 'enviado') and exige_conector is not null",
      [ctx.tenantId],
    );
    const bloqueadas = exigencias.map((e) => e.exige_conector).filter((e) => !conectorAtendePedido(versaoConector, e));
    // pendentes + enviados vencidos (reentrega por timeout); quem outra consulta já travou fica de fora (skip locked)
    const { rows } = await db.query<LinhaFila>(
      `select pedido_uuid, estado, payload, enviado_em, tentativas, numero_erp, motivo, notas_aplicadas, itens_faturados_acumulados, retencao_codigo, deleted_at
         from integracao.pedido_fila_erp
        where tenant_id = $1 and deleted_at is null and retencao_codigo is null and payload is not null
          and (exige_conector is null or not (exige_conector = any($5::text[])))
          and (estado = 'pendente' or (estado = 'enviado' and enviado_em <= $2::timestamptz - ($3::float8 * interval '1 minute')))
        order by aprovado_em, pedido_uuid
        limit $4
        for update skip locked`,
      [ctx.tenantId, agora, parametros.timeoutEnvioMin, limite, bloqueadas],
    );
    // o domain repete o filtro pelo conteúdo do payload (linha antiga sem `exige_conector` gravado)
    const sel = selecionarPendentes(rows.map(naFila), agora, { limite, timeoutMin: parametros.timeoutEnvioMin, versaoConector });
    for (const a of sel.atualizacoes) {
      await db.query(
        `update integracao.pedido_fila_erp set estado = $3, enviado_em = $4, tentativas = $5, conector_id = $6 where tenant_id = $1 and pedido_uuid = $2`,
        [ctx.tenantId, a.pedido_uuid, a.estado, a.enviado_em, a.tentativas, ctx.conector.id],
      );
    }
    if (sel.entregar.length > 0) ctx.log.info({ entregues: sel.entregar.length, reenviados: sel.reenviados.length }, 'pedidos entregues ao Conector');
    // T-0114: cancelamentos so para o Conector que aceita (nada muda para os demais; o campo nem aparece)
    const { rows: cfg } = await db.query<{ aceita_cancelamento: boolean }>('select aceita_cancelamento from integracao.conector where tenant_id = $1 and id = $2', [ctx.tenantId, ctx.conector.id]);
    if (cfg[0]?.aceita_cancelamento !== true) return { pedidos: sel.entregar };
    const { rows: pend } = await db.query<LinhaCancelamento>(
      `select ${COLUNAS_CANCELAMENTO} from integracao.pedido_fila_erp
        where tenant_id = $1 and deleted_at is null and estado <> 'cancelado' and cancelamento_estado in ('pendente', 'enviado')
        order by cancelamento_solicitado_em, pedido_uuid limit $2 for update skip locked`,
      [ctx.tenantId, limite],
    );
    const canc = selecionarCancelamentos(pend.map(paraCancelar), agora, { limite, timeoutMin: parametros.timeoutEnvioMin });
    for (const a of canc.atualizacoes) {
      await db.query(
        `update integracao.pedido_fila_erp set cancelamento_estado = 'enviado', cancelamento_enviado_em = $3, cancelamento_tentativas = $4 where tenant_id = $1 and pedido_uuid = $2`,
        [ctx.tenantId, a.pedido_uuid, a.cancelamento_enviado_em, a.cancelamento_tentativas],
      );
    }
    if (canc.entregar.length > 0) ctx.log.info({ cancelamentos: canc.entregar.length }, 'cancelamentos entregues ao Conector');
    return canc.entregar.length > 0 ? { pedidos: sel.entregar, cancelamentos: canc.entregar } : { pedidos: sel.entregar };
  });
}

// ---------------------------------------------------------------------------------------------------------------- POST /pedidos/{uuid}/retorno

export async function retornoPedido(ctx: Ctx<RetornoErp, unknown, ReturnType<typeof ParamsPedido.parse>>): Promise<RetornoAceito> {
  const retorno = ctx.corpo;
  if (retorno.pedido_uuid !== ctx.params.pedido_uuid) {
    throw new ErroConector(400, {
      codigo: 'requisicao_invalida',
      mensagem: 'O pedido_uuid do corpo não é o da URL. Envie o retorno em /pedidos/{pedido_uuid}/retorno com o mesmo pedido.',
      erros: [{ codigo: 'pedido_uuid_divergente', campo: 'pedido_uuid', mensagem: 'pedido_uuid do corpo diferente do da URL' }],
    });
  }
  if (!ctx.conector.recebe_pedidos) throw acessoNegadoSemPedidos();
  exigirEscopoRest(ctx, 'pedidos', 'escrever');

  if (!ehCancelamentoRecusado(retorno) && !ehEstornoFaturamento(retorno)) {
    // ADR 0076 D6: quantidade faturada com casas decimais só com a trava aberta; mais de 4 casas é sempre inválido (422)
    await exigirFracaoLiberada(ctx, (liberada) => avaliarFracaoRetorno(retorno.itens_faturados, liberada));
  }

  return ctx.comTenant(async (db, tx) => {
    // RN-INT-24: trava anti-duplicidade 409 quando a empresa está em `em_virada_validacao` ou `consumidor_erp_rest`
    await exigirHubPermitidoPorModo(db, ctx.tenantId, 'pedidos');
    const r = await executarRetornoPedidoTx(db, tx, {
      tenantId: ctx.tenantId,
      conectorId: ctx.conector.id,
      retorno,
    });
    if (!r.ok) {
      throw new ErroConector(422, { codigo: r.codigo, mensagem: r.mensagem, erros: [...r.erros] });
    }
    if (r.cancelamentoRecusado && !r.repetido) {
      ctx.log.warn({ pedido_uuid: retorno.pedido_uuid }, 'o ERP recusou o cancelamento do pedido');
    } else if (r.itensDescartados.length > 0) {
      ctx.log.warn({ pedido_uuid: retorno.pedido_uuid, descartados: r.itensDescartados.length }, 'retorno aceito com itens faturados descartados');
    }

    return {
      pedido_uuid: retorno.pedido_uuid,
      status: r.estadoAtual,
      repetido: r.repetido,
      ...(r.itensDescartados.length > 0 ? { itens_descartados: [...r.itensDescartados] } : {}),
    } as RetornoAceito;
  });
}

// ---------------------------------------------------------------------------------------------------------------- POST /sinal

export async function sinalDeVida(ctx: Ctx<SinalConector>, politica: PoliticaVersaoConector | null | undefined): Promise<RespostaSinal> {
  const s = ctx.corpo;
  const agora = ctx.agora();
  const deriva = Math.round((agora.getTime() - Date.parse(s.em)) / 1000);
  await ctx.comTenant((db) =>
    db.query(
      `update integracao.conector set versao_conector = $3, versao_contrato = $4, ultimo_sinal_em = $5, parado_por_versao = $6,
              sinal_resumo = $7::jsonb, deriva_relogio_s = $8
        where tenant_id = $1 and id = $2`,
      [
        ctx.tenantId,
        ctx.conector.id,
        s.versao_conector.slice(0, 40),
        s.versao_contrato.slice(0, 10),
        agora.toISOString(),
        s.parado_por_versao === true,
        // só o que passou pelo schema vai ao jsonb; sinal sem `atualizacao` = sem informação (o Conector reenvia a última a cada sinal)
        JSON.stringify({ fila: s.fila, entidades: s.entidades, ...(s.atualizacao ? { atualizacao: s.atualizacao } : {}) }),
        Number.isSafeInteger(deriva) && Math.abs(deriva) < 2_000_000_000 ? deriva : null,
      ],
    ),
  );
  return {
    ...(politica ? { politica_versao: politica } : {}),
    conector_id: ctx.conector.identificador,
    recebido_em: agora.toISOString(),
  };
}

// ---------------------------------------------------------------------------------------------------------------- POST /pedidos/simular-impostos

/** T-0246: simulação fiscal determinística por fora (ICMS-ST, IPI e Desconto SUFRAMA ZFM) em centavos inteiros. */
export async function simularImpostosPedido(ctx: Ctx<SimularImpostosEntrada>): Promise<SimularImpostosResposta> {
  exigirEscopoRest(ctx, 'pedidos', 'ler');
  return simularImpostosPorForaHub(ctx.corpo, 'local');
}
