/**
 * API do módulo Integracao.
 *  - Hub `/integracao/v1` (chamado pelo Conector, chave de API por Conector, sem JWT): `conector` do `ModuloApi` (ADR 0013), ids e
 *    caminhos de `ROTAS_HUB`. Cada rota tem a regra no `domain`; aqui só SQL no schema `integracao`, transação e evento.
 *  - BKO `/v1/integracao/*` (JWT, perfil por ação do manifesto): monitor, Conectores, decisão da inativação em massa e consulta de lotes.
 * O pepper da chave (`MACUXI_HUB_CHAVE_PEPPER`) é lido a cada chamada; ausente ou curto = 503 (falha fechada).
 */
import { definirApiConector, definirModuloApi, type ContextoConector, type ModuloApi, type RotaConector } from '@macuxi/platform-sdk';
import type { z } from 'zod';
import manifest from '../manifest';
import { CabecalhosConector, ParamsCliente, ParamsLote, ParamsPedido, ParamsProdutoHub, QueryClientesPendentes, QueryConsultaLote, QueryPedidosPendentes, ReconciliacaoEnvio, ROTAS_HUB, RetornoCliente, RetornoErp, SimularImpostosEntrada, SinalConector } from '../contracts';
import { consumidorLoteConcluido, consumidorLoteRecebido } from './aplicar-lote';
import { consumidorMarcaDesconhecida } from './consumidor-marca-desconhecida';
import { rotaApagarMapeamento, rotaGravarMapeamento, rotaListarMapeamentos, rotaReprocessarRetidos } from './bko-mapeamento';
import { consumidorPedidoAprovado, consumidorPedidoCancelado, consumidorPedidoStatusAlterado } from './consumidores-pedido';
import { consumidorClientePreCadastrado, consumidorClientePreCadastroRevisado } from './consumidores-cliente';
import { consultaCancelamentoErp } from './consulta-cancelamento';
import { criarAutenticacaoHub, type ConectorHub } from './autenticacao';
import { rotaErrosLote, rotaLote } from './bko-lotes-consulta';
import { rotaDecidirInativacao } from './bko-inativacao';
import { criarLimiteTentativas, criarRotaReprocessarLote, rotaCancelarLote, rotaCodigosMacuxi, rotaListarAutorizadores, verificadorSenhaIndisponivel, type VerificadorSenha } from './bko-lotes-acoes';
import { criarRotasConectores, type ReautenticarAdmin } from './bko-conectores';
import { rotaDownloadConector } from './conector-download';
import { rotaMonitor, rotaMonitorDetalhes } from './bko-monitor';
import { rotaAlterarModo, rotaLerModo } from './bko-modo';
import { criarRotasConexaoErp, type OpcoesConexaoErp } from './bko-conexao-erp';
import {
  CAMINHO_BASE_COMPAT_MAXPEDIDO,
  criarRotasBkoCompat,
  criarServicoCompatMaxPedido,
  MAX_REGISTROS_LOTE_COMPAT,
  type BancoServicoCompat,
  type ContextoAutenticadoCompat,
  type LogCompat,
  type OpcoesServicoCompat,
  type RespostaHttpCompat,
  type ServicoCompatMaxPedido,
} from '../compat/maxpedido';
import { documentoOpenApiPublico } from './openapi/publico';
import { rotaGuiaConectorPdf } from './guia-conector-pdf-rota';
import { rotaGuiaPdf } from './guia-pdf-rota';
import { rotaGravarPolitica, rotaLerPolitica } from './bko-politica';
import { consultarCursor, consultarLote, enviarLote, enviarReconciliacao } from './rotas-lotes';
import { clientesPendentes, retornoCliente } from './rotas-clientes';
import { consultarFotosHashHub } from './rotas-fotos-hash';
import { pedidosPendentes, retornoPedido, simularImpostosPedido, sinalDeVida } from './rotas-pedidos';
import type { PortaHttpErp } from './cliente-http-erp';

export { gerarOpenApiHub, openApiHub, type DocumentoOpenApi } from './openapi/gerar';
export { documentoOpenApiRestFdv, gerarOpenApiRestFdv, openApiRestFdv, resumoExtensaoRestFdv } from './openapi/rest-v1';
export { documentoOpenApiPublico } from './openapi/publico';
export { exigirEscopoRest } from './autenticacao';
export { exigirHubPermitidoPorModo, lerModoEmpresa } from './empresa-modo';
export { executarComIdempotenciaApi, hashCorpoIdempotenciaApi, type EntradaExecucaoIdempotenciaApi, type ResultadoExecucaoIdempotenciaApi } from './idempotencia-api';
export { criarRotasConexaoErp, type OpcoesConexaoErp } from './bko-conexao-erp';
export {
  CAMINHO_BASE_COMPAT_MAXPEDIDO,
  criarServicoCompatMaxPedido,
  MAX_REGISTROS_LOTE_COMPAT,
  type BancoServicoCompat,
  type ContextoAutenticadoCompat,
  type LogCompat,
  type OpcoesServicoCompat,
  type RespostaHttpCompat,
  type ServicoCompatMaxPedido,
};
export {
  carregarChavesConexaoErp,
  cifrarSegredoConexaoErp,
  decifrarSegredoConexaoErp,
  gerarSegredoWebhookErp,
  type SegredoConexaoCifrado,
} from './cifra-conexao-erp';
export {
  chamarApiErp,
  criarPortaHttpErpPadrao,
  type PortaHttpErp,
  type RequisicaoHttpErp,
  type RespostaHttpErp,
  type ResultadoChamadaApiErp,
} from './cliente-http-erp';
export {
  CAMINHO_WEBHOOK_ERP,
  CAMINHO_WEBHOOK_ERP_LEGADO,
  criarReceptorWebhookErp,
  type BancoReceptorWebhookErp,
  type EntradaReceptorWebhookErp,
  type OpcoesReceptorWebhookErp,
  type ReceptorWebhookErp,
  type ResultadoHttpWebhookErp,
} from './webhook-erp';
export {
  criarConsumidorErp,
  IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP,
  type ConsumidorErp,
  type ContextoConsumidorErp,
  type OpcoesConsumidorErp,
  type ResultadoConsultaRetornoPedido,
  type ResultadoConsultaRetornoPreCadastro,
  type ResultadoDeltaRecursoErp,
  type ResultadoEnvioPedidosErp,
  type ResultadoEnvioPreCadastrosErp,
  type ResultadoProcessamentoWebhooks,
} from './consumidor-erp';
export type { VerificadorSenha } from './bko-lotes-acoes';
export type { ReautenticarAdmin, ResultadoReautenticacao } from './bko-conectores';

const LIMITE_CORPO_LOTE = 8 * 1024 * 1024;
const MAX_ELEMENTOS_LOTE = 1_000_000;

/** Caminho e método das rotas vêm do contrato (`ROTAS_HUB`): mudou lá, muda aqui. */
function doContrato(id: string): { id: string; metodo: 'GET' | 'POST'; caminho: string; cabecalhos: z.ZodTypeAny } {
  const r = ROTAS_HUB.find((x) => x.id === id);
  if (!r) throw new Error(`rota ${id} não existe em ROTAS_HUB`);
  return { id: r.id, metodo: r.metodo, caminho: r.caminho, cabecalhos: r.cabecalhos };
}

// as rotas têm tipos de corpo/query/params próprios; o array é homogêneo para a plataforma
const rota = (r: unknown) => r as RotaConector<ConectorHub>;

/** `verificarSenha`: conferência da senha do autorizador do reprocessamento (RN-INT-16); sem ela, a autorização por senha responde 503. */
export function criarModuloApiIntegracao(o: {
  pepper: () => string | undefined;
  cifra?: () => string | undefined;
  envSegredos?: OpcoesConexaoErp['envSegredos'];
  portaHttpErp?: PortaHttpErp;
  lerCodigoTenant?: OpcoesConexaoErp['lerCodigoTenant'];
  reautenticar?: ReautenticarAdmin;
  verificarSenha?: VerificadorSenha;
  aoInvalidarCompatTenant?: (tenantId: string) => void;
}): ModuloApi {
  const auth = criarAutenticacaoHub(o);
  const rotasConector: RotaConector<ConectorHub>[] = [
    // sem `corpo` e com cabeçalhos base: o envelope e a Idempotency-Key são validados no módulo (400 chave_idempotencia_invalida /
    // envelope_invalido, 422 com `erros[]`, que o Conector lê)
    rota({ ...doContrato('enviar_lote'), cabecalhos: CabecalhosConector, status: 202, limiteCorpoBytes: LIMITE_CORPO_LOTE, maxElementosCorpo: MAX_ELEMENTOS_LOTE, executar: enviarLote }),
    rota({ ...doContrato('consultar_lote'), params: ParamsLote, query: QueryConsultaLote, executar: consultarLote }),
    // entidade desconhecida é 404 `entidade_desconhecida` (ROTAS_HUB), não 400: o módulo valida o parâmetro
    rota({ ...doContrato('consultar_cursor'), executar: consultarCursor }),
    rota({ ...doContrato('consultar_fotos_hash'), params: ParamsProdutoHub, executar: consultarFotosHashHub }),
    rota({ ...doContrato('enviar_reconciliacao'), corpo: ReconciliacaoEnvio, executar: enviarReconciliacao }),
    rota({ ...doContrato('pedidos_pendentes'), query: QueryPedidosPendentes, executar: pedidosPendentes }),
    rota({ ...doContrato('retorno_pedido'), params: ParamsPedido, corpo: RetornoErp, executar: retornoPedido }),
    rota({ ...doContrato('simular_impostos'), corpo: SimularImpostosEntrada, executar: simularImpostosPedido }),
    rota({ ...doContrato('clientes_pendentes'), query: QueryClientesPendentes, executar: clientesPendentes }),
    rota({ ...doContrato('retorno_cliente'), params: ParamsCliente, corpo: RetornoCliente, executar: retornoCliente }),
    rota({ ...doContrato('sinal'), corpo: SinalConector, executar: (ctx: ContextoConector<ConectorHub, SinalConector>) => sinalDeVida(ctx, auth.politicaDaRequisicao(ctx as ContextoConector<ConectorHub>)) }),
  ];

  return definirModuloApi({
    manifesto: manifest,
    // A7 (aplica o lote recebido) e A8 (pedido aprovado entra na fila do ERP; saída de aprovado a retira): ADR 0007, hub-api.md §7/§11
    consumidores: [consumidorLoteRecebido, consumidorLoteConcluido, consumidorPedidoAprovado, consumidorPedidoStatusAlterado, consumidorPedidoCancelado, consumidorMarcaDesconhecida, consumidorClientePreCadastrado, consumidorClientePreCadastroRevisado],
    consultas: [consultaCancelamentoErp],
    rotas: [
      rotaMonitor,
      rotaMonitorDetalhes,
      ...criarRotasConectores(o),
      rotaLerModo,
      rotaAlterarModo,
      ...criarRotasConexaoErp({ envSegredos: o.envSegredos, portaHttp: o.portaHttpErp, lerCodigoTenant: o.lerCodigoTenant }),
      ...criarRotasBkoCompat({ envSegredos: o.envSegredos, aoInvalidarTenant: o.aoInvalidarCompatTenant }),
      rotaLerPolitica,
      rotaGravarPolitica,
      rotaDecidirInativacao,
      rotaListarMapeamentos,
      rotaGravarMapeamento,
      rotaApagarMapeamento,
      rotaReprocessarRetidos,
      rotaCodigosMacuxi,
      rotaListarAutorizadores,
      rotaCancelarLote,
      criarRotaReprocessarLote({ verificarSenha: o.verificarSenha ?? verificadorSenhaIndisponivel, limite: criarLimiteTentativas() }),
      rotaLote,
      rotaErrosLote,
      rotaDownloadConector,
    ],
    // T-0092 / T-0235: especificação e guias em PDF públicos (sem token); ETag, 304 e Cache-Control são da plataforma
    rotasPublicas: [{ metodo: 'GET', caminho: 'openapi.json', limite: { max: 60, janelaMs: 60_000 }, cache: { maxAgeSegundos: 3600 }, executar: async () => documentoOpenApiPublico() }, rotaGuiaPdf, rotaGuiaConectorPdf],
    conector: definirApiConector<ConectorHub>({ autenticar: auth.autenticar, antes: auth.antes, rotas: rotasConector }),
  });
}

export const moduloApi: ModuloApi = criarModuloApiIntegracao({ pepper: () => process.env.MACUXI_HUB_CHAVE_PEPPER, cifra: () => process.env.MACUXI_HUB_CHAVE_CIFRA });
export default moduloApi;

