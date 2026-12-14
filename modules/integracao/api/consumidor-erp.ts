/**
 * Consumidor REST do Macuxi ERP, Processador de Webhooks e Envio Ativo de Saída
 * (ADR 0089 §§3.2–3.3, ADR 0027; RN-INT-28, RN-INT-29, RN-INT-30, RN-INT-31, RN-INT-32).
 *
 * Princípios inegociáveis:
 * - Zero duplicação de regras: toda ingestão ERP → FDV passa pelo tradutor canônico (`traduzirRegistroErpRestParaHub`)
 *   e entra no MESMO pipeline interno do Hub (`gravarLote` / `aplicarLote`, fatiado em até `LIMITE_REGISTROS_LOTE`), e
 *   todo retorno de pedido/pré-cadastro entra no MESMO motor transacional (`motor-retornos.ts`), sem nunca ler/gravar
 *   tabelas de outros schemas;
 * - Toda chamada HTTP de saída usa `PortaHttpErp` memoizada (por padrão `@macuxi/platform-sdk/http-saida`, anti-SSRF);
 * - Só executa para empresas fora de `hub_proprio` (`em_virada_validacao` ou `consumidor_erp_rest`) com conexão ativa.
 */
import { randomUUID } from 'node:crypto';
import {
  ConsultaIndisponivel,
  ehRecursoExclusivoFdv,
  HKDF_ERP_REST_CHAVE_API,
  LIMITE_LISTA_DELTA_MAX,
  type ClienteBanco,
  type ContextoConector,
  type ContextoConsumo,
  type LogRota,
  type ModoIntegracaoEmpresa,
  type RecursoAlinhadoErp,
  type TransacaoTenant,
} from '@macuxi/platform-sdk';
import type { ChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';
import {
  ehCancelamentoRecusado,
  IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP,
  LIMITE_REGISTROS_LOTE,
  ORDEM_CARGA_ENTIDADES,
  RespostaListaDeltaErp,
  RetornoCliente,
  RetornoErp,
  Uuid,
  VERSAO_CONTRATO,
  type ClienteParaErp,
  type Entidade,
  type EstadoWebhookRecebidoErp,
  type LoteEnvelopeValido,
  type PedidoParaErp,
} from '../contracts';
import {
  avaliarElegibilidadeDeltaErp,
  avaliarFracaoRetorno,
  calcularBackoffConsumidorErp,
  calcularProximoWatermarkErp,
  classificarErroHttpErp,
  externalIdPreCadastroErp,
  extrairClienteUuidPreCadastro,
  conteudoCanonicoLote,
  montarIdempotencyKeyCancelarPedidoErp,
  montarRequisicaoEnvioPedidoErp,
  montarRequisicaoEnvioPreCadastroErp,
  resolverAcaoWebhookErp,
  sanitizarErroWebhookErp,
  sha256Hex,
  traduzirRegistroErpRestParaHub,
  traduzirRetornoPedidoRestParaHub,
  traduzirRetornoPreCadastroRestParaHub,
  transicaoEstadoWebhookPermitida,
  type RecursoDeltaCargaErp,
} from '../domain';
import { aplicarLote } from './aplicar-lote';
import { iso } from './bko-comum';
import { carregarChavesConexaoErp, decifrarSegredoConexaoErp } from './cifra-conexao-erp';
import { chamarApiErp, criarPortaHttpErpPadrao, type PortaHttpErp } from './cliente-http-erp';
import { lerModoEmpresa } from './empresa-modo';
import { executarRetornoClienteTx, executarRetornoPedidoTx } from './motor-retornos';
import { gravarLote } from './rotas-lotes';
import { avaliarFracaoComPorta } from './trava-fracao';

export { IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP };

/** Fonte única (RD-5): todas as entidades de carga do Hub exceto os 3 recursos exclusivos do FDV. */
const ENTIDADES_CONECTOR_CONSUMIDOR_ERP: readonly Entidade[] = Object.freeze(
  ORDEM_CARGA_ENTIDADES.filter((e) => !ehRecursoExclusivoFdv(e)),
);

/** Duração do lease em voo ao reivindicar filas de saída sem prender conexão PG durante chamadas HTTP. */
const LEASE_ENVIO_EM_VOO_MIN = 5;

export interface OpcoesConsumidorErp {
  readonly envSegredos?: () => Readonly<Record<string, string | undefined>>;
  readonly chaves?: ChavesSegredos;
  readonly portaHttp?: PortaHttpErp;
  /** Gerador de jitter em `[0, 1]` para backoff (injetável em testes; padrão `Math.random`). */
  readonly jitter?: () => number;
}

/** Contexto transacional por empresa entregue ao consumidor REST (compatível com API, worker e testes). */
export interface ContextoConsumidorErp {
  readonly tenantId: string;
  /** Webhooks só podem consultar a conexão que os recebeu. */
  readonly conexaoEsperada?: string;
  readonly agora?: () => Date;
  readonly log?: Pick<LogRota, 'info' | 'warn' | 'error'>;
  comTenant<T>(fn: (db: ClienteBanco, tx: TransacaoTenant) => Promise<T>): Promise<T>;
  /**
   * Quando `true`, além de gravar o lote via `gravarLote` (publicando `integracao.lote.recebido@1`),
   * executa `aplicarLote` imediatamente na mesma transação. Por padrão, apenas formas e prazos
   * são síncronos para detectar rejeições antes de salvar o cursor.
   */
  readonly aplicarImediatamente?: boolean;
  readonly consultar?: ContextoConsumo['consultar'];
  readonly parametros?: () => Record<string, unknown>;
  /** Porta opcional de versões publicadas do app para avaliar a trava de quantidade fracionária (ADR 0076 D6). */
  readonly versaoApp?: ContextoConector['versaoApp'];
}

interface ConexaoDecifrada {
  readonly id: string;
  readonly urlBase: string;
  readonly conectorIdErp: string;
  readonly chaveApi: string;
  readonly cadenciaDeltaMin: number;
  readonly modo: ModoIntegracaoEmpresa;
}

interface LinhaConexaoLeitura {
  id: string;
  url_base: string;
  conector_id: string;
  chave_api_cifrada: Buffer | null;
  chave_api_iv: Buffer | null;
  chave_api_tag: Buffer | null;
  chave_versao: number | null;
  cadencia_delta_min: number;
  pausado_em: Date | string | null;
}

interface LinhaErpCursor {
  cursor_opaco: string | null;
  servidor_em: Date | string | null;
  ultimo_sucesso_em: Date | string | null;
  tentativas_falha: number;
  proxima_tentativa_em: Date | string | null;
}

interface LinhaWebhookFila {
  id: string;
  webhook_id: string;
  evento_nome: string;
  status: EstadoWebhookRecebidoErp;
  payload: unknown;
  tentativas: number;
}

export interface ResultadoDeltaRecursoErp {
  readonly status: 'sincronizado' | 'enfileirado' | 'com_rejeicoes' | 'ignorado_modo' | 'ignorado_pausado' | 'ignorado_cadencia' | 'erro_pausado' | 'erro_backoff';
  readonly recurso: RecursoDeltaCargaErp;
  readonly paginas: number;
  readonly itensLidos: number;
  readonly lotesCriados: string[];
  readonly cursorFinal: string | null;
  readonly servidorEm: string | null;
  readonly codigoErro?: string;
}

export interface ResultadoProcessamentoWebhooks {
  readonly processados: number;
  readonly concluidos: number;
  readonly falharam: number;
}

export interface ResultadoEnvioPedidosErp {
  readonly enviados: number;
  readonly integradosImediatos: number;
  readonly rejeitados: number;
  readonly errosTransitorios: number;
  readonly pausouConexao: boolean;
}

export interface ResultadoEnvioPreCadastrosErp {
  readonly enviados: number;
  readonly decididosImediatos: number;
  readonly rejeitados: number;
  readonly errosTransitorios: number;
  readonly pausouConexao: boolean;
}

export interface ResultadoConsultaRetornoPedido {
  readonly status: 'aplicado' | 'sem_novidade' | 'repetido' | 'erro';
  readonly estadoAtual?: string;
  readonly codigoErro?: string;
}

export interface ResultadoConsultaRetornoPreCadastro {
  readonly status: 'aplicado' | 'sem_novidade' | 'repetido' | 'obsoleto' | 'erro';
  readonly estadoAtual?: string;
  readonly codigoErro?: string;
}

const LOG_NULO: Pick<LogRota, 'info' | 'warn' | 'error'> = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function lerCabecalhoCaseInsensitive(
  cabecalhos: Readonly<Record<string, string | string[] | undefined>>,
  nomeLower: string,
): string | string[] | undefined {
  return Object.entries(cabecalhos).find(([k]) => k.toLowerCase() === nomeLower)?.[1];
}

async function lerCursorRecursoErp(
  db: ClienteBanco,
  tenantId: string,
  recurso: RecursoAlinhadoErp,
  conexaoId: string,
): Promise<LinhaErpCursor | null> {
  const { rows } = await db.query<LinhaErpCursor>(
    `select cursor_opaco, servidor_em, ultimo_sucesso_em, tentativas_falha, proxima_tentativa_em
       from integracao.erp_cursor
      where tenant_id = $1 and recurso = $2 and conexao_id = $3 and deleted_at is null limit 1`,
    [tenantId, recurso, conexaoId],
  );
  return rows[0] ?? null;
}

/** Serializa a aplicação de uma resposta com a substituição da conexão no BKO. */
async function travarConexaoAtiva(db: ClienteBanco, tenantId: string, conexaoId: string): Promise<boolean> {
  const { rows } = await db.query(
    `select id from integracao.conexao_erp_rest
      where tenant_id = $1 and id = $2 and ativo and deleted_at is null for update`,
    [tenantId, conexaoId],
  );
  return rows.length > 0;
}

function cursorEmBackoff(cursor: LinhaErpCursor | null, agoraMs: number): boolean {
  const proxIso = iso(cursor?.proxima_tentativa_em);
  if (!proxIso) return false;
  const proxMs = Date.parse(proxIso);
  return Number.isFinite(proxMs) && proxMs > agoraMs;
}

async function tentarLockReivindicacaoSaida(db: ClienteBanco, tenantId: string, chaveFila: string): Promise<boolean> {
  const { rows } = await db.query<{ obtido: boolean }>(
    `select pg_try_advisory_xact_lock(hashtextextended('integracao.erp_saida:' || $1::text || ':' || $2::text, 0)) as obtido`,
    [tenantId, chaveFila],
  );
  return rows[0]?.obtido === true;
}

async function garantirConectorConsumidorErp(
  db: ClienteBanco,
  tenantId: string,
): Promise<{ id: string; identificador: string }> {
  const { rows: existentes } = await db.query<{ id: string; identificador: string }>(
    `select id, identificador from integracao.conector
      where tenant_id = $1 and identificador = $2 and deleted_at is null limit 1`,
    [tenantId, IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP],
  );
  if (existentes[0]) return existentes[0];

  const { rows: inseridos } = await db.query<{ id: string; identificador: string }>(
    `insert into integracao.conector (tenant_id, identificador, nome, tipo, ativo, recebe_pedidos, entidades)
     values ($1, $2, 'Macuxi ERP (Consumidor REST)', 'nuvem', false, false, $3::text[])
     on conflict (tenant_id, identificador) where deleted_at is null do update
       set updated_at = integracao.conector.updated_at
     returning id, identificador`,
    [tenantId, IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP, [...ENTIDADES_CONECTOR_CONSUMIDOR_ERP]],
  );
  return inseridos[0]!;
}

async function injetarRegistrosNoPipelineHub(
  db: ClienteBanco,
  tx: TransacaoTenant,
  ctx: ContextoConsumidorErp,
  entrada: {
    agora: Date;
    registrosPorEntidade: Map<Entidade, Record<string, unknown>[]>;
    chavePrefixo: string;
  },
): Promise<string[]> {
  if (entrada.registrosPorEntidade.size === 0) return [];
  const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
  const log = ctx.log ?? LOG_NULO;
  const lotesCriados: string[] = [];

  const entidadesOrdenadas = [...entrada.registrosPorEntidade.entries()].sort(
    ([a], [b]) => ORDEM_CARGA_ENTIDADES.indexOf(a) - ORDEM_CARGA_ENTIDADES.indexOf(b),
  );

  for (const [entidade, registros] of entidadesOrdenadas) {
    if (registros.length === 0) continue;
    const versaoContrato = entidade === 'prazo_pagamento' ? 'v2' : VERSAO_CONTRATO;

    // Fatiamento obrigatório em chunks de até LIMITE_REGISTROS_LOTE (5.000) para respeitar o teto do pipeline do Hub
    for (let inicio = 0; inicio < registros.length; inicio += LIMITE_REGISTROS_LOTE) {
      const fatia = registros.slice(inicio, inicio + LIMITE_REGISTROS_LOTE);
      const env: LoteEnvelopeValido = {
        versao_contrato: versaoContrato,
        entidade,
        modo: 'delta',
        enviado_em: entrada.agora.toISOString(),
        registros: fatia,
        linhas_invalidas: [],
        linhas_invalidas_omitidas: 0,
      };
      const jsonCorpo = JSON.stringify(env);
      const hashConteudo = sha256Hex(conteudoCanonicoLote(env));
      const chave = `${entrada.chavePrefixo}:${entidade}:${randomUUID().replaceAll('-', '').slice(0, 16)}`.slice(0, 128);

      const gravado = await gravarLote(db, tx, {
        tenantId: ctx.tenantId,
        conector,
        env,
        chave,
        hashConteudo,
        recebidas: fatia.length,
        versaoConector: 'consumidor-erp-rest/1.0',
        bytes: Buffer.byteLength(jsonCorpo, 'utf8'),
        agora: entrada.agora,
        log,
      });
      if (gravado.tipo === 'aceito') {
        lotesCriados.push(gravado.lote.lote_id);
        // Valide forma e prazo antes de avançar a marca do consumidor periódico.
        const pagamento = entidade === 'forma_pagamento' || entidade === 'prazo_pagamento';
        if ((ctx.aplicarImediatamente ?? pagamento) && !gravado.repetido) {
          const consumoCtx: ContextoConsumo = {
            db,
            envelope: {
              evento_id: randomUUID(),
              nome: 'integracao.lote.recebido@1',
              origem: 'integracao',
              tenant_id: ctx.tenantId,
              usuario_id: null,
              request_id: null,
              ocorrido_em: entrada.agora.toISOString(),
              payload: {},
            },
            publicar: (nome, payload, agregadoId) => tx.publicar(nome, payload, agregadoId),
            consultar:
              ctx.consultar
              ?? (pagamento ? tx.consultar : undefined)
              ?? ((async (def: { nome?: string }) => {
                throw new ConsultaIndisponivel(def?.nome ?? 'consulta', 'core');
              }) as ContextoConsumo['consultar']),
            agora: () => entrada.agora,
            fuso: () => 'America/Manaus',
            parametros: ctx.parametros ?? (() => ({})),
            aposConfirmar: () => undefined,
            log: log as LogRota,
          };
          await aplicarLote(
            {
              lote_id: gravado.lote.lote_id,
              conector_id: conector.identificador,
              entidade,
              modo: 'delta',
              recebidas: fatia.length,
              recebido_em: entrada.agora.toISOString(),
            },
            consumoCtx,
          );
        }
      }
    }
  }

  return lotesCriados;
}

async function aplicarRetornoPedidoNoMotor(
  db: ClienteBanco,
  tx: TransacaoTenant,
  ctx: ContextoConsumidorErp,
  agora: Date,
  conectorId: string,
  retorno: RetornoErp,
): Promise<ResultadoConsultaRetornoPedido> {
  if (!ehCancelamentoRecusado(retorno)) {
    // ADR 0076 D6: mesma trava de quantidade fracionária aplicada na rota `/pedidos/{uuid}/retorno`
    const fracao = await avaliarFracaoComPorta(
      { agora: () => agora, versaoApp: ctx.versaoApp },
      (liberada) => avaliarFracaoRetorno(retorno.itens_faturados, liberada),
    );
    if (!fracao.ok) {
      return { status: 'erro', codigoErro: fracao.codigo };
    }
  }

  const r = await executarRetornoPedidoTx(db, tx, {
    tenantId: ctx.tenantId,
    conectorId,
    retorno,
  });
  if (!r.ok) return { status: 'erro', codigoErro: r.codigo };
  return { status: r.repetido ? 'repetido' : 'aplicado', estadoAtual: r.estadoAtual };
}

/** O ERP entrega os fatos fiscais em ordem, inclusive autorizações seguidas de estorno. */
async function aplicarRespostaPedidoRest(
  db: ClienteBanco, tx: TransacaoTenant, ctx: ContextoConsumidorErp, agora: Date,
  conectorId: string, pedidoUuid: string, resposta: Record<string, unknown>,
): Promise<ResultadoConsultaRetornoPedido> {
  const traduzir = (fato: Record<string, unknown>) => traduzirRetornoPedidoRestParaHub(pedidoUuid, fato, agora.toISOString());
  const historico = resposta.retornos_fiscais;
  const atual = traduzir(resposta);
  if (historico === undefined || (Array.isArray(historico) && !historico.length)) {
    if (atual) return aplicarRetornoPedidoNoMotor(db, tx, ctx, agora, conectorId, atual);
    if (historico === undefined && ['faturado', 'faturado_total', 'faturado_parcial'].includes(String(resposta.status))) {
      return { status: 'erro', codigoErro: 'RETORNO_FISCAL_INCOMPLETO' };
    }
    return { status: 'sem_novidade' };
  }
  if (!Array.isArray(historico)) return { status: 'erro', codigoErro: 'FORMATO_RESPOSTA_INVALIDO' };
  const fatos: RetornoErp[] = [];
  for (const [indice, evento] of historico.entries()) {
    if (!evento || typeof evento !== 'object') return { status: 'erro', codigoErro: 'FORMATO_RESPOSTA_INVALIDO' };
    const ultimo = indice === historico.length - 1;
    const posicaoFiscal = evento.status === 'faturado_total' ? 'faturado' : 'faturado_parcial';
    const fato = traduzir({
      ...evento,
      ...(evento.status !== 'faturamento_estornado' ? {
        posicao_operacional: ultimo ? resposta.posicao_operacional ?? posicaoFiscal : posicaoFiscal,
        criticas: ultimo ? resposta.criticas : undefined,
        itens_cortados: ultimo ? resposta.itens_cortados : undefined,
      } : {}),
    });
    if (!fato || !['faturado_parcial', 'faturado_total', 'faturamento_estornado'].includes(fato.status)) {
      return { status: 'erro', codigoErro: 'RETORNO_FISCAL_INCOMPLETO' };
    }
    fatos.push(fato);
  }

  // Serializa também as consultas concorrentes por delta e webhook antes de comparar o histórico.
  const { rows: fila } = await db.query<{ estado: string; tentativas: number }>(
    `select estado, tentativas from integracao.pedido_fila_erp
      where tenant_id = $1 and pedido_uuid = $2 and deleted_at is null for update`, [ctx.tenantId, pedidoUuid],
  );
  const pedido = fila[0];
  if (!pedido) return { status: 'erro', codigoErro: 'pedido_desconhecido' };
  if (pedido.estado === 'enviado' || (pedido.estado === 'pendente' && pedido.tentativas > 0)) {
    const integrado = traduzir({ status: 'integrado', numero_erp: resposta.numero_erp, ocorrido_em: fatos[0]!.ocorrido_em });
    if (!integrado) return { status: 'erro', codigoErro: 'FORMATO_RESPOSTA_INVALIDO' };
    const confirmado = await aplicarRetornoPedidoNoMotor(db, tx, ctx, agora, conectorId, integrado);
    if (confirmado.status === 'erro') return confirmado;
  }
  const { rows: notas } = await db.query<{ numero_nf: string; serie_nf: string; cancelada_em: unknown }>(
    `select numero_nf, serie_nf, cancelada_em from integracao.pedido_faturamento_nota
      where tenant_id = $1 and pedido_uuid = $2 and deleted_at is null`, [ctx.tenantId, pedidoUuid],
  );
  let resultado: ResultadoConsultaRetornoPedido = { status: 'repetido', estadoAtual: pedido.estado };
  for (const fato of fatos) {
    const estorno = fato.status === 'faturamento_estornado';
    const numero = fato.estorno_nota?.numero_nf ?? fato.nota?.numero;
    const serie = fato.estorno_nota?.serie_nf ?? fato.nota?.serie ?? '';
    const registrada = notas.find(n => n.numero_nf === numero && n.serie_nf === serie);
    if (registrada && (!estorno || registrada.cancelada_em != null)) {
      // O retorno total aceita atualização operacional. Reemitir uma parcial criaria outra parcela no Vendedor.
      const atualizarPosicao = fato === fatos.at(-1) && fato.status === 'faturado_total' && registrada.cancelada_em == null
        && resultado.estadoAtual === fato.status;
      if (!atualizarPosicao) continue;
    }
    resultado = await aplicarRetornoPedidoNoMotor(db, tx, ctx, agora, conectorId, fato);
    if (resultado.status === 'erro') return resultado;
  }
  if (atual?.status === 'cancelado' || (atual?.status === 'integrado' && resultado.estadoAtual === 'integrado')) {
    const operacional = await aplicarRetornoPedidoNoMotor(db, tx, ctx, agora, conectorId, atual);
    if (operacional.status !== 'repetido') return operacional;
  }
  return resultado;
}

async function aplicarRetornoPreCadastroNoMotor(
  db: ClienteBanco,
  tx: TransacaoTenant,
  tenantId: string,
  conectorId: string,
  retorno: RetornoCliente,
): Promise<ResultadoConsultaRetornoPreCadastro> {
  const r = await executarRetornoClienteTx(db, tx, { tenantId, conectorId, retorno });
  if (!r.ok) return { status: 'erro', codigoErro: r.codigo };
  return {
    status: r.obsoleto ? 'obsoleto' : r.repetido ? 'repetido' : 'aplicado',
    estadoAtual: r.estadoAtual,
  };
}

export interface ConsumidorErp {
  sincronizarRecursoDelta(
    ctx: ContextoConsumidorErp,
    recurso: RecursoDeltaCargaErp,
    opcoes?: { readonly forcar?: boolean; readonly limite?: number; readonly maxPaginas?: number },
  ): Promise<ResultadoDeltaRecursoErp>;
  sincronizarRegistroUnitario(
    ctx: ContextoConsumidorErp,
    recurso: RecursoDeltaCargaErp,
    identificador: { readonly id?: string | null; readonly externalId?: string | null },
  ): Promise<{ readonly ok: boolean; readonly lotesCriados: string[]; readonly codigoErro?: string }>;
  processarWebhooksPendentes(
    ctx: ContextoConsumidorErp,
    opcoes?: { readonly limite?: number },
  ): Promise<ResultadoProcessamentoWebhooks>;
  enviarPedidosPendentes(
    ctx: ContextoConsumidorErp,
    opcoes?: { readonly limite?: number; readonly permitirEmVirada?: boolean },
  ): Promise<ResultadoEnvioPedidosErp>;
  enviarCancelamentosPendentes(
    ctx: ContextoConsumidorErp,
    opcoes?: { readonly limite?: number; readonly permitirEmVirada?: boolean },
  ): Promise<{ readonly enviados: number; readonly recusados: number; readonly errosTransitorios: number }>;
  enviarPreCadastrosPendentes(
    ctx: ContextoConsumidorErp,
    opcoes?: { readonly limite?: number; readonly permitirEmVirada?: boolean },
  ): Promise<ResultadoEnvioPreCadastrosErp>;
  consultarRetornoPedido(
    ctx: ContextoConsumidorErp,
    entrada: { readonly pedidoUuid: string; readonly pedidoErpId?: string | null },
  ): Promise<ResultadoConsultaRetornoPedido>;
  consultarRetornoPreCadastro(
    ctx: ContextoConsumidorErp,
    entrada: { readonly clienteUuid?: string | null; readonly preCadastroErpId?: string | null },
  ): Promise<ResultadoConsultaRetornoPreCadastro>;
  consultarNotasFiscais(
    ctx: ContextoConsumidorErp,
    opcoes?: { readonly forcar?: boolean; readonly limite?: number; readonly maxPaginas?: number },
  ): Promise<ResultadoDeltaRecursoErp>;
}

/** Cria o consumidor REST completo do Macuxi ERP com porta HTTP memoizada e cofre injetáveis. */
export function criarConsumidorErp(opcoes: OpcoesConsumidorErp = {}): ConsumidorErp {
  let portaPadrao: PortaHttpErp | null = null;
  const obterPorta = (): PortaHttpErp => opcoes.portaHttp ?? (portaPadrao ??= criarPortaHttpErpPadrao());
  const obterJitter = (): number => (opcoes.jitter ? opcoes.jitter() : Math.random());

  async function carregarConexaoAtiva(ctx: ContextoConsumidorErp): Promise<
    | { readonly ok: true; readonly conexao: ConexaoDecifrada }
    | { readonly ok: false; readonly motivo: 'ignorado_modo' | 'ignorado_pausado' }
  > {
    const chaves = opcoes.chaves ?? carregarChavesConexaoErp(opcoes.envSegredos ? opcoes.envSegredos() : process.env);
    if (!chaves) return { ok: false, motivo: 'ignorado_pausado' };

    return ctx.comTenant(async (db) => {
      const modo = await lerModoEmpresa(db, ctx.tenantId);
      if (modo === 'hub_proprio') {
        return { ok: false as const, motivo: 'ignorado_modo' as const };
      }
      const { rows } = await db.query<LinhaConexaoLeitura>(
        `select id, url_base, conector_id, chave_api_cifrada, chave_api_iv, chave_api_tag, chave_versao, cadencia_delta_min, pausado_em
           from integracao.conexao_erp_rest
          where tenant_id = $1 and ativo and deleted_at is null
            and ($2::uuid is null or id = $2) limit 1`,
        [ctx.tenantId, ctx.conexaoEsperada ?? null],
      );
      const linha = rows[0];
      if (!linha || linha.pausado_em !== null || !linha.chave_api_cifrada || !linha.chave_api_iv || !linha.chave_api_tag || !linha.chave_versao) {
        return { ok: false as const, motivo: 'ignorado_pausado' as const };
      }
      const chaveApi = decifrarSegredoConexaoErp(chaves, {
        tenantId: ctx.tenantId,
        conexaoId: linha.id,
        finalidade: HKDF_ERP_REST_CHAVE_API,
        cifrado: linha.chave_api_cifrada,
        iv: linha.chave_api_iv,
        tag: linha.chave_api_tag,
        versao: Number(linha.chave_versao),
      });
      if (!chaveApi) return { ok: false as const, motivo: 'ignorado_pausado' as const };
      return {
        ok: true as const,
        conexao: {
          id: linha.id,
          urlBase: linha.url_base,
          conectorIdErp: linha.conector_id,
          chaveApi,
          cadenciaDeltaMin: Number(linha.cadencia_delta_min),
          modo,
        },
      };
    });
  }

  async function pausarConexaoPorAuth(
    ctx: ContextoConsumidorErp,
    conexaoId: string,
    recurso: RecursoAlinhadoErp | null,
    codigo: string,
    mensagem: string,
    agoraIso: string,
  ): Promise<void> {
    await ctx.comTenant(async (db) => {
      if (!(await travarConexaoAtiva(db, ctx.tenantId, conexaoId))) return;
      await db.query(
        `update integracao.conexao_erp_rest
            set pausado_em = coalesce(pausado_em, $3::timestamptz),
                motivo_pausa = $4,
                ultimo_status = $5
          where tenant_id = $1 and id = $2`,
        [ctx.tenantId, conexaoId, agoraIso, mensagem.slice(0, 300), codigo.slice(0, 80)],
      );
      if (recurso) {
        await db.query(
          `insert into integracao.erp_cursor (tenant_id, conexao_id, recurso, ultimo_erro_codigo, tentativas_falha)
           values ($1, $2, $3, $4, 1)
           on conflict (tenant_id, recurso) where deleted_at is null do update set
             conexao_id = excluded.conexao_id,
             ultimo_erro_codigo = excluded.ultimo_erro_codigo,
             tentativas_falha = integracao.erp_cursor.tentativas_falha + 1`,
          [ctx.tenantId, conexaoId, recurso, codigo.slice(0, 100)],
        );
      }
    });
  }

  async function registrarBackoffCursor(
    ctx: ContextoConsumidorErp,
    conexaoId: string,
    recurso: RecursoAlinhadoErp,
    tentativasAtuais: number,
    codigoErro: string,
    retryAfter: string | string[] | undefined,
    agoraIso: string,
  ): Promise<void> {
    const novaTentativa = tentativasAtuais + 1;
    const backoff = calcularBackoffConsumidorErp({
      tentativaFalha: novaTentativa,
      agoraIso,
      retryAfter,
      jitterUnitario: obterJitter(),
    });
    await ctx.comTenant(async (db) => {
      if (!(await travarConexaoAtiva(db, ctx.tenantId, conexaoId))) return;
      await db.query(
        `insert into integracao.erp_cursor
           (tenant_id, conexao_id, recurso, ultimo_erro_codigo, tentativas_falha, proxima_tentativa_em)
         values ($1, $2, $3, $4, $5, $6::timestamptz)
         on conflict (tenant_id, recurso) where deleted_at is null do update set
           conexao_id = excluded.conexao_id,
           ultimo_erro_codigo = excluded.ultimo_erro_codigo,
           tentativas_falha = $5,
           proxima_tentativa_em = $6::timestamptz`,
        [ctx.tenantId, conexaoId, recurso, codigoErro.slice(0, 100), novaTentativa, backoff.proximaTentativaEm],
      );
    });
  }

  async function limparBackoffCursorSaida(
    db: ClienteBanco,
    tenantId: string,
    conexaoId: string,
    recurso: 'pedidos' | 'pre-cadastros',
    agoraIso: string,
  ): Promise<void> {
    if (!(await travarConexaoAtiva(db, tenantId, conexaoId))) return;
    await db.query(
      `insert into integracao.erp_cursor
         (tenant_id, conexao_id, recurso, ultimo_sucesso_em, ultimo_erro_codigo, tentativas_falha, proxima_tentativa_em)
       values ($1, $2, $3, $4::timestamptz, null, 0, null)
       on conflict (tenant_id, recurso) where deleted_at is null do update set
         conexao_id = excluded.conexao_id,
         ultimo_sucesso_em = excluded.ultimo_sucesso_em,
         ultimo_erro_codigo = null,
         tentativas_falha = 0,
         proxima_tentativa_em = null`,
      [tenantId, conexaoId, recurso, agoraIso],
    );
  }

  const sincronizarRecursoDelta: ConsumidorErp['sincronizarRecursoDelta'] = async (ctx, recurso, opts = {}) => {
    const agora = ctx.agora ? ctx.agora() : new Date();
    const agoraIso = agora.toISOString();
    const carregada = await carregarConexaoAtiva(ctx);
    if (!carregada.ok) {
      return {
        status: carregada.motivo,
        recurso,
        paginas: 0,
        itensLidos: 0,
        lotesCriados: [],
        cursorFinal: null,
        servidorEm: null,
      };
    }
    const { conexao } = carregada;

    // 1) Lê cursor atual e checa elegibilidade de cadência >= 15 min / continuação de paginação / backoff (RN-INT-32)
    const cursorAtual = await ctx.comTenant((db) => lerCursorRecursoErp(db, ctx.tenantId, recurso, conexao.id));

    const elegibilidade = avaliarElegibilidadeDeltaErp({
      recurso,
      cadenciaConfigMin: conexao.cadenciaDeltaMin,
      cursor: cursorAtual
        ? {
            cursor_opaco: cursorAtual.cursor_opaco,
            ultimo_sucesso_em: iso(cursorAtual.ultimo_sucesso_em),
            proxima_tentativa_em: iso(cursorAtual.proxima_tentativa_em),
          }
        : null,
      agoraIso,
      forcar: opts.forcar,
    });
    if (!elegibilidade.executar) {
      return {
        status: 'ignorado_cadencia',
        recurso,
        paginas: 0,
        itensLidos: 0,
        lotesCriados: [],
        cursorFinal: cursorAtual?.cursor_opaco ?? null,
        servidorEm: iso(cursorAtual?.servidor_em),
      };
    }

    const limite = Math.min(LIMITE_LISTA_DELTA_MAX, Math.max(1, Math.trunc(opts.limite ?? LIMITE_LISTA_DELTA_MAX)));
    const maxPaginas = Math.max(1, Math.trunc(opts.maxPaginas ?? 50));
    const porta = obterPorta();

    let cursorAtualPaginacao: string | null = cursorAtual?.cursor_opaco ?? null;
    const alteradoDesdeInicial = cursorAtualPaginacao ? null : iso(cursorAtual?.servidor_em);
    let servidorEmPrimeiraPagina: string | null = null;
    let ultimoUpdatedAt: string | null = null;
    let paginas = 0;
    let itensLidos = 0;
    const registrosPorEntidade = new Map<Entidade, Record<string, unknown>[]>();

    for (let p = 0; p < maxPaginas; p++) {
      const res = await chamarApiErp(porta, {
        urlBase: conexao.urlBase,
        caminho: `/v1/${recurso}`,
        query: {
          ...(cursorAtualPaginacao ? { cursor: cursorAtualPaginacao } : {}),
          ...(!cursorAtualPaginacao && alteradoDesdeInicial ? { alterado_desde: alteradoDesdeInicial } : {}),
          incluir_inativos: true,
          ...(recurso === 'notas-fiscais' ? { incluir_itens: true } : {}),
          limite,
        },
        metodo: 'GET',
        chaveApi: conexao.chaveApi,
        conectorId: conexao.conectorIdErp,
        chaveLimite: `${ctx.tenantId}:${conexao.conectorIdErp}`,
      });

      if (!res.ok) {
        const falha = classificarErroHttpErp({
          status: res.status,
          codigoErp: res.codigoErroErp,
          codigoRede: res.codigoErroRede,
        });
        if (falha.acao === 'pausar_conexao') {
          await pausarConexaoPorAuth(ctx, conexao.id, recurso, falha.codigo, falha.mensagem, agoraIso);
          return {
            status: 'erro_pausado',
            recurso,
            paginas,
            itensLidos,
            lotesCriados: [],
            cursorFinal: cursorAtualPaginacao,
            servidorEm: servidorEmPrimeiraPagina ?? iso(cursorAtual?.servidor_em),
            codigoErro: falha.codigo,
          };
        }
        await registrarBackoffCursor(
          ctx,
          conexao.id,
          recurso,
          Number(cursorAtual?.tentativas_falha ?? 0),
          falha.codigo,
          lerCabecalhoCaseInsensitive(res.cabecalhos, 'retry-after'),
          agoraIso,
        );
        return {
          status: 'erro_backoff',
          recurso,
          paginas,
          itensLidos,
          lotesCriados: [],
          cursorFinal: cursorAtualPaginacao,
          servidorEm: servidorEmPrimeiraPagina ?? iso(cursorAtual?.servidor_em),
          codigoErro: falha.codigo,
        };
      }

      const parsed = RespostaListaDeltaErp.safeParse(res.json);
      if (!parsed.success) {
        await registrarBackoffCursor(
          ctx,
          conexao.id,
          recurso,
          Number(cursorAtual?.tentativas_falha ?? 0),
          'FORMATO_RESPOSTA_INVALIDO',
          undefined,
          agoraIso,
        );
        return {
          status: 'erro_backoff',
          recurso,
          paginas,
          itensLidos,
          lotesCriados: [],
          cursorFinal: cursorAtualPaginacao,
          servidorEm: servidorEmPrimeiraPagina ?? iso(cursorAtual?.servidor_em),
          codigoErro: 'FORMATO_RESPOSTA_INVALIDO',
        };
      }

      const pagina = parsed.data;
      paginas += 1;
      if (paginas === 1) servidorEmPrimeiraPagina = pagina.servidor_em;

      for (const item of pagina.itens) {
        itensLidos += 1;
        if (typeof item.updated_at === 'string' && (!ultimoUpdatedAt || item.updated_at > ultimoUpdatedAt)) {
          ultimoUpdatedAt = item.updated_at;
        }
        const traduzidos = traduzirRegistroErpRestParaHub(recurso, item, agoraIso);
        for (const t of traduzidos) {
          const lista = registrosPorEntidade.get(t.entidade) ?? [];
          lista.push(t.registro);
          registrosPorEntidade.set(t.entidade, lista);
        }
      }

      cursorAtualPaginacao = pagina.tem_mais && pagina.proximo_cursor ? pagina.proximo_cursor : null;
      if (cursorAtualPaginacao === null) {
        break;
      }
    }

    // O delta também recupera a posição do pedido quando o webhook está desligado ou se perdeu.
    const notas = registrosPorEntidade.get('nota') ?? [];
    const notasPorPedido = new Map<string, {numero: unknown; serie: unknown; cancelada: unknown}[]>();
    for (const nota of notas) {
      const uuid = Uuid.safeParse(nota.pedido_uuid);
      if (!uuid.success) continue;
      const grupo = notasPorPedido.get(uuid.data.toLowerCase()) ?? [];
      grupo.push({ numero: nota.numero, serie: nota.serie, cancelada: nota.cancelada });
      notasPorPedido.set(uuid.data.toLowerCase(), grupo);
    }
    if (notasPorPedido.size) {
      const { rows } = await ctx.comTenant(db => db.query<{ pedido_uuid: string }>(
        `select pedido_uuid from integracao.pedido_fila_erp
          where tenant_id = $1 and pedido_uuid = any($2::uuid[]) and deleted_at is null`, [ctx.tenantId, [...notasPorPedido.keys()]],
      ));
      for (const { pedido_uuid } of rows) {
        const retorno = await consultarRetornoPedido({ ...ctx, conexaoEsperada: conexao.id }, { pedidoUuid: pedido_uuid });
        let codigoErro = retorno.status === 'erro' ? retorno.codigoErro ?? 'FALHA_RETORNO_PEDIDO' : null;
        if (!codigoErro) {
          // A NF pode ficar visível no ERP antes de o worker de pedidos confirmar o faturamento ou estorno.
          const faltantes = await ctx.comTenant(db => db.query(
            `select 1 from jsonb_to_recordset($3::jsonb) as e(numero text, serie text, cancelada boolean)
              where not exists (select from integracao.pedido_faturamento_nota n
                where n.tenant_id = $1 and n.pedido_uuid = $2 and n.deleted_at is null and n.numero_nf = e.numero
                  and n.serie_nf = coalesce(e.serie, '') and (not e.cancelada or n.cancelada_em is not null)) limit 1`,
            [ctx.tenantId, pedido_uuid, JSON.stringify(notasPorPedido.get(pedido_uuid))],
          ));
          if (faltantes.rows.length) codigoErro = 'AGUARDANDO_RETORNO_FISCAL';
        }
        if (codigoErro) {
          await registrarBackoffCursor(ctx, conexao.id, recurso, Number(cursorAtual?.tentativas_falha ?? 0), codigoErro, undefined, agoraIso);
          return { status: 'erro_backoff', recurso, paginas, itensLidos, lotesCriados: [], cursorFinal: cursorAtual?.cursor_opaco ?? null,
            servidorEm: iso(cursorAtual?.servidor_em), codigoErro };
        }
      }
    }

    const watermarkFinal = calcularProximoWatermarkErp({
      servidorEmPrimeiraPagina,
      ultimoUpdatedAt,
      watermarkAtual: iso(cursorAtual?.servidor_em),
    });
    // Só marca ciclo concluído (`ultimo_sucesso_em = agoraIso`) quando toda a paginação terminou (`cursorAtualPaginacao === null`)
    const ultimoSucessoNovo = cursorAtualPaginacao === null ? agoraIso : null;

    // Injeta os registros traduzidos no mesmo pipeline interno do Hub e salva cursor atomicamente
    const lotesCriados = await ctx.comTenant(async (db, tx) => {
      if (!(await travarConexaoAtiva(db, ctx.tenantId, conexao.id))) return null;
      const lotes = await injetarRegistrosNoPipelineHub(db, tx, ctx, {
        agora,
        registrosPorEntidade,
        chavePrefixo: `erp-delta:${recurso}`,
      });

      let status: ResultadoDeltaRecursoErp['status'] = 'sincronizado';
      if (lotes.length > 0) {
        const { rows: errLotes } = await db.query<{ com_rejeicao: string; pendentes: string }>(
          `select count(*) filter (where status in ('concluido_com_erros', 'falhou', 'cancelado') or com_erro > 0)::text as com_rejeicao,
                  count(*) filter (where status in ('recebido', 'processando'))::text as pendentes
             from integracao.lote
            where tenant_id = $1
              and id = any($2::uuid[])`,
          [ctx.tenantId, lotes],
        );
        if (Number(errLotes[0]?.com_rejeicao ?? 0) > 0) {
          status = 'com_rejeicoes';
        } else if (Number(errLotes[0]?.pendentes) > 0) {
          status = 'enfileirado';
        }
      }

      if (status === 'com_rejeicoes') {
        // O HTTP funcionou. Preserve cursor e marca de sucesso para reler a página após a cadência.
        await db.query(
          `insert into integracao.erp_cursor (tenant_id, conexao_id, recurso, proxima_tentativa_em)
           values ($1, $2, $3, $4::timestamptz)
           on conflict (tenant_id, recurso) where deleted_at is null do update set
             conexao_id = excluded.conexao_id, proxima_tentativa_em = excluded.proxima_tentativa_em,
             tentativas_falha = 0, ultimo_erro_codigo = null`,
          [ctx.tenantId, conexao.id, recurso, new Date(agora.getTime() + Math.max(15, conexao.cadenciaDeltaMin) * 60_000)],
        );
      } else {
        await db.query(
          `insert into integracao.erp_cursor
             (tenant_id, conexao_id, recurso, cursor_opaco, servidor_em, ultimo_sucesso_em, ultimo_erro_codigo, tentativas_falha, proxima_tentativa_em)
           values ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, null, 0, null)
           on conflict (tenant_id, recurso) where deleted_at is null do update set
             conexao_id = excluded.conexao_id,
             cursor_opaco = excluded.cursor_opaco,
             servidor_em = coalesce(excluded.servidor_em, integracao.erp_cursor.servidor_em),
             ultimo_sucesso_em = coalesce(excluded.ultimo_sucesso_em, integracao.erp_cursor.ultimo_sucesso_em),
             ultimo_erro_codigo = null,
             tentativas_falha = 0,
             proxima_tentativa_em = null`,
          [ctx.tenantId, conexao.id, recurso, cursorAtualPaginacao, watermarkFinal, ultimoSucessoNovo],
        );
      }

      await db.query(
        `update integracao.conexao_erp_rest
            set ultimo_sincronismo_em = $3::timestamptz,
                ultimo_status = $4
          where tenant_id = $1 and id = $2`,
        [ctx.tenantId, conexao.id, agoraIso, status === 'com_rejeicoes' ? 'transporte_ok_com_rejeicoes' : 'ok'],
      );

      return { lotes, status };
    });

    return {
      status: lotesCriados?.status ?? 'ignorado_modo',
      ...(lotesCriados?.status === 'com_rejeicoes' ? { codigoErro: 'LOTE_COM_REJEICOES' } : {}),
      recurso,
      paginas,
      itensLidos,
      lotesCriados: lotesCriados?.lotes ?? [],
      cursorFinal: lotesCriados?.status === 'com_rejeicoes' ? cursorAtual?.cursor_opaco ?? null : cursorAtualPaginacao,
      servidorEm: lotesCriados?.status === 'com_rejeicoes' ? iso(cursorAtual?.servidor_em) : watermarkFinal,
    };
  };

  const sincronizarRegistroUnitario: ConsumidorErp['sincronizarRegistroUnitario'] = async (ctx, recurso, identificador) => {
    const agora = ctx.agora ? ctx.agora() : new Date();
    const agoraIso = agora.toISOString();
    const carregada = await carregarConexaoAtiva(ctx);
    if (!carregada.ok) return { ok: false, lotesCriados: [], codigoErro: carregada.motivo.toUpperCase() };
    const { conexao } = carregada;

    const segmento = identificador.id
      ? encodeURIComponent(identificador.id)
      : identificador.externalId
        ? `ext:${encodeURIComponent(identificador.externalId)}`
        : null;
    if (!segmento) {
      const delta = await sincronizarRecursoDelta(ctx, recurso, { forcar: true });
      return {
        ok: delta.status === 'sincronizado' || delta.status === 'enfileirado',
        lotesCriados: delta.lotesCriados,
        ...(delta.codigoErro ? { codigoErro: delta.codigoErro } : {}),
      };
    }

    const res = await chamarApiErp(obterPorta(), {
      urlBase: conexao.urlBase,
      caminho: `/v1/${recurso}/${segmento}`,
      ...(recurso === 'notas-fiscais' ? { query: { incluir_itens: true } } : {}),
      metodo: 'GET',
      chaveApi: conexao.chaveApi,
      conectorId: conexao.conectorIdErp,
      chaveLimite: `${ctx.tenantId}:${conexao.conectorIdErp}`,
    });

    if (!res.ok) {
      const falha = classificarErroHttpErp({ status: res.status, codigoErp: res.codigoErroErp, codigoRede: res.codigoErroRede });
      if (falha.acao === 'pausar_conexao') {
        await pausarConexaoPorAuth(ctx, conexao.id, recurso, falha.codigo, falha.mensagem, agoraIso);
      }
      return { ok: false, lotesCriados: [], codigoErro: falha.codigo };
    }

    if (!res.json || typeof res.json !== 'object' || Array.isArray(res.json)) {
      return { ok: false, lotesCriados: [], codigoErro: 'FORMATO_RESPOSTA_INVALIDO' };
    }

    const traduzidos = traduzirRegistroErpRestParaHub(recurso, res.json as Record<string, unknown>, agoraIso);
    const porEntidade = new Map<Entidade, Record<string, unknown>[]>();
    for (const t of traduzidos) {
      const lista = porEntidade.get(t.entidade) ?? [];
      lista.push(t.registro);
      porEntidade.set(t.entidade, lista);
    }

    const lotesCriados = await ctx.comTenant(async (db, tx) => {
      if (!(await travarConexaoAtiva(db, ctx.tenantId, conexao.id))) return null;
      return injetarRegistrosNoPipelineHub(db, tx, ctx, {
        agora,
        registrosPorEntidade: porEntidade,
        chavePrefixo: `erp-wh:${recurso}`,
      });
    });

    return lotesCriados === null
      ? { ok: false, lotesCriados: [], codigoErro: 'CONEXAO_SUBSTITUIDA' }
      : { ok: true, lotesCriados };
  };

  const consultarRetornoPedido: ConsumidorErp['consultarRetornoPedido'] = async (ctx, entrada) => {
    const agora = ctx.agora ? ctx.agora() : new Date();
    const agoraIso = agora.toISOString();
    const carregada = await carregarConexaoAtiva(ctx);
    if (!carregada.ok) return { status: 'erro', codigoErro: carregada.motivo.toUpperCase() };
    const { conexao } = carregada;

    const caminho = entrada.pedidoErpId
      ? `/v1/pedidos/${encodeURIComponent(entrada.pedidoErpId)}`
      : `/v1/pedidos/ext:${encodeURIComponent(entrada.pedidoUuid)}/retorno`;

    const res = await chamarApiErp(obterPorta(), {
      urlBase: conexao.urlBase,
      caminho,
      metodo: 'GET',
      chaveApi: conexao.chaveApi,
      conectorId: conexao.conectorIdErp,
      chaveLimite: `${ctx.tenantId}:${conexao.conectorIdErp}`,
    });

    if (!res.ok) {
      const falha = classificarErroHttpErp({ status: res.status, codigoErp: res.codigoErroErp, codigoRede: res.codigoErroRede });
      if (falha.acao === 'pausar_conexao') {
        await pausarConexaoPorAuth(ctx, conexao.id, 'pedidos', falha.codigo, falha.mensagem, agoraIso);
      }
      return { status: 'erro', codigoErro: falha.codigo };
    }
    if (!res.json || typeof res.json !== 'object' || Array.isArray(res.json)) {
      return { status: 'erro', codigoErro: 'FORMATO_RESPOSTA_INVALIDO' };
    }

    const resposta = res.json as Record<string, unknown>;
    if (resposta.retornos_fiscais === undefined && !traduzirRetornoPedidoRestParaHub(entrada.pedidoUuid, resposta, agoraIso)) {
      return ['faturado', 'faturado_total', 'faturado_parcial'].includes(String(resposta.status))
        ? { status: 'erro', codigoErro: 'RETORNO_FISCAL_INCOMPLETO' }
        : { status: 'sem_novidade' };
    }
    return ctx.comTenant(async (db, tx) => {
      if (!(await travarConexaoAtiva(db, ctx.tenantId, conexao.id))) {
        return { status: 'erro', codigoErro: 'CONEXAO_SUBSTITUIDA' };
      }
      const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
      return aplicarRespostaPedidoRest(db, tx, ctx, agora, conector.id, entrada.pedidoUuid, resposta);
    });
  };

  const consultarRetornoPreCadastro: ConsumidorErp['consultarRetornoPreCadastro'] = async (ctx, entrada) => {
    const agora = ctx.agora ? ctx.agora() : new Date();
    const agoraIso = agora.toISOString();
    const carregada = await carregarConexaoAtiva(ctx);
    if (!carregada.ok) return { status: 'erro', codigoErro: carregada.motivo.toUpperCase() };
    const { conexao } = carregada;

    let identificador = entrada.preCadastroErpId ? encodeURIComponent(entrada.preCadastroErpId) : null;
    if (!identificador && entrada.clienteUuid) {
      const clienteUuid = entrada.clienteUuid;
      const revisao = await ctx.comTenant(async (db) => {
        const { rows } = await db.query<{ revisao: number }>(
          `select revisao from integracao.cliente_fila_erp
            where tenant_id = $1 and cliente_uuid = $2 and deleted_at is null`,
          [ctx.tenantId, clienteUuid],
        );
        return rows[0]?.revisao ?? 1;
      });
      identificador = `ext:${encodeURIComponent(externalIdPreCadastroErp(clienteUuid, revisao))}`;
    }
    if (!identificador) return { status: 'erro', codigoErro: 'IDENTIFICADOR_PRE_CADASTRO_AUSENTE' };
    const caminho = `/v1/pre-cadastros/${identificador}`;

    const res = await chamarApiErp(obterPorta(), {
      urlBase: conexao.urlBase,
      caminho,
      metodo: 'GET',
      chaveApi: conexao.chaveApi,
      conectorId: conexao.conectorIdErp,
      chaveLimite: `${ctx.tenantId}:${conexao.conectorIdErp}`,
    });

    if (!res.ok) {
      const falha = classificarErroHttpErp({ status: res.status, codigoErp: res.codigoErroErp, codigoRede: res.codigoErroRede });
      if (falha.acao === 'pausar_conexao') {
        await pausarConexaoPorAuth(ctx, conexao.id, 'pre-cadastros', falha.codigo, falha.mensagem, agoraIso);
      }
      return { status: 'erro', codigoErro: falha.codigo };
    }
    if (!res.json || typeof res.json !== 'object' || Array.isArray(res.json)) {
      return { status: 'erro', codigoErro: 'FORMATO_RESPOSTA_INVALIDO' };
    }

    const item = res.json as Record<string, unknown>;
    const clienteUuid =
      extrairClienteUuidPreCadastro(item.cliente_uuid) ??
      extrairClienteUuidPreCadastro(item.external_id) ??
      extrairClienteUuidPreCadastro(entrada.clienteUuid);
    if (!clienteUuid) return { status: 'erro', codigoErro: 'IDENTIFICADOR_PRE_CADASTRO_AUSENTE' };
    const retorno = traduzirRetornoPreCadastroRestParaHub(clienteUuid, item, agoraIso);
    if (!retorno) return { status: 'sem_novidade' };

    return ctx.comTenant(async (db, tx) => {
      if (!(await travarConexaoAtiva(db, ctx.tenantId, conexao.id))) {
        return { status: 'erro', codigoErro: 'CONEXAO_SUBSTITUIDA' };
      }
      const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
      return aplicarRetornoPreCadastroNoMotor(db, tx, ctx.tenantId, conector.id, retorno);
    });
  };

  const processarWebhooksPendentes: ConsumidorErp['processarWebhooksPendentes'] = async (ctx, opts = {}) => {
    const carregada = await carregarConexaoAtiva(ctx);
    if (!carregada.ok) return { processados: 0, concluidos: 0, falharam: 0 };
    const ctxOrigem = { ...ctx, conexaoEsperada: carregada.conexao.id };
    const agora = ctx.agora ? ctx.agora() : new Date();
    const agoraIso = agora.toISOString();
    const limite = Math.min(100, Math.max(1, Math.trunc(opts.limite ?? 20)));

    // 1) Reivindica webhooks com status 'recebido' -> 'processando' (for update skip locked + guarda de máquina de estados)
    const pendentes = await ctx.comTenant(async (db) => {
      const { rows } = await db.query<LinhaWebhookFila>(
        `select id, webhook_id, evento_nome, status, payload, tentativas
           from integracao.webhook_recebido
          where tenant_id = $1 and status = 'recebido' and deleted_at is null and conexao_id = $3
          order by recebido_em asc, id asc
          limit $2
          for update skip locked`,
        [ctx.tenantId, limite, ctxOrigem.conexaoEsperada],
      );
      const reivindicados: LinhaWebhookFila[] = [];
      for (const w of rows) {
        if (!transicaoEstadoWebhookPermitida(w.status, 'processando')) continue;
        await db.query(
          `update integracao.webhook_recebido
              set status = 'processando', tentativas = tentativas + 1, erro = null
            where tenant_id = $1 and id = $2 and status = 'recebido'`,
          [ctx.tenantId, w.id],
        );
        reivindicados.push(w);
      }
      return reivindicados;
    });

    let concluidos = 0;
    let falharam = 0;

    for (const wh of pendentes) {
      const acao = resolverAcaoWebhookErp(wh.evento_nome, wh.payload);
      let sucesso = true;
      let erroTexto: string | null = null;

      try {
        switch (acao.tipo) {
          case 'teste':
          case 'ignorar_desconhecido':
            sucesso = true;
            break;

          case 'sincronizar_recurso':
            if (acao.thin && (acao.registroId || acao.externalId)) {
              const r = await sincronizarRegistroUnitario(ctxOrigem, acao.recurso, {
                id: acao.registroId,
                externalId: acao.externalId,
              });
              sucesso = r.ok;
              if (!r.ok) erroTexto = sanitizarErroWebhookErp(r.codigoErro ?? 'FALHA_SINCRONIZACAO_UNITARIA');
            } else {
              const r = await sincronizarRecursoDelta(ctxOrigem, acao.recurso, { forcar: true });
              sucesso = r.status === 'sincronizado' || r.status === 'enfileirado';
              if (!sucesso) erroTexto = sanitizarErroWebhookErp(r.codigoErro ?? r.status.toUpperCase());
            }
            // RN-INT-31: quando `faturamento.nota.autorizada@v1` informar `pedido_uuid`, consulta também o retorno do pedido
            if (sucesso && acao.pedidoRetorno) {
              const rPed = await consultarRetornoPedido(ctxOrigem, {
                pedidoUuid: acao.pedidoRetorno.pedidoUuid,
                pedidoErpId: acao.pedidoRetorno.pedidoId,
              });
              sucesso = rPed.status !== 'erro';
              if (!sucesso) erroTexto = sanitizarErroWebhookErp(rPed.codigoErro ?? 'FALHA_RETORNO_PEDIDO');
            }
            break;

          case 'sincronizar_condicoes':
            for (const rec of acao.recursos) {
              const r = await sincronizarRecursoDelta(ctxOrigem, rec, { forcar: true });
              if (r.status !== 'sincronizado' && r.status !== 'enfileirado') {
                sucesso = false;
                erroTexto = sanitizarErroWebhookErp(r.codigoErro ?? r.status.toUpperCase());
                break;
              }
            }
            break;

          case 'sincronizar_pedido_retorno':
            if (acao.pedidoUuid) {
              const r = await consultarRetornoPedido(ctxOrigem, {
                pedidoUuid: acao.pedidoUuid,
                pedidoErpId: acao.pedidoId,
              });
              sucesso = r.status !== 'erro';
              if (!sucesso) erroTexto = sanitizarErroWebhookErp(r.codigoErro ?? 'FALHA_RETORNO_PEDIDO');
            } else {
              sucesso = true;
            }
            break;

          case 'sincronizar_pre_cadastro_retorno':
            if (acao.clienteUuid || acao.preCadastroId) {
              const r = await consultarRetornoPreCadastro(ctxOrigem, {
                clienteUuid: acao.clienteUuid,
                preCadastroErpId: acao.preCadastroId,
              });
              sucesso = r.status !== 'erro';
              if (!sucesso) erroTexto = sanitizarErroWebhookErp(r.codigoErro ?? 'FALHA_RETORNO_PRE_CADASTRO');
            } else {
              sucesso = true;
            }
            break;
        }
      } catch (e) {
        sucesso = false;
        erroTexto = sanitizarErroWebhookErp('ERRO_INTERNO_WEBHOOK', e instanceof Error ? e.name : null);
      }

      const destino: EstadoWebhookRecebidoErp = sucesso ? 'concluido' : 'falhou';
      if (transicaoEstadoWebhookPermitida('processando', destino)) {
        await ctx.comTenant(async (db) => {
          await db.query(
            `update integracao.webhook_recebido
                set status = $3, processado_em = $4::timestamptz, erro = $5
              where tenant_id = $1 and id = $2 and status = 'processando'`,
            [ctx.tenantId, wh.id, destino, agoraIso, sucesso ? null : erroTexto],
          );
        });
      }

      if (sucesso) concluidos += 1;
      else falharam += 1;
    }

    return { processados: pendentes.length, concluidos, falharam };
  };

  const enviarPedidosPendentes: ConsumidorErp['enviarPedidosPendentes'] = async (ctx, opts = {}) => {
    const agora = ctx.agora ? ctx.agora() : new Date();
    const agoraIso = agora.toISOString();
    const carregada = await carregarConexaoAtiva(ctx);
    if (!carregada.ok) {
      return { enviados: 0, integradosImediatos: 0, rejeitados: 0, errosTransitorios: 0, pausouConexao: false };
    }
    const { conexao } = carregada;
    if (conexao.modo === 'em_virada_validacao' && opts.permitirEmVirada !== true) {
      return { enviados: 0, integradosImediatos: 0, rejeitados: 0, errosTransitorios: 0, pausouConexao: false };
    }

    const limite = Math.min(100, Math.max(1, Math.trunc(opts.limite ?? 20)));
    // Reivindicação atômica: advisory lock + checagem de backoff em erp_cursor('pedidos') + lease de 5 min em `enviado_em`
    // (mantendo `estado = 'pendente'` para não prender conexão PG durante chamadas HTTP nem permitir envio duplicado).
    const reivindicacao = await ctx.comTenant(async (db) => {
      const obtido = await tentarLockReivindicacaoSaida(db, ctx.tenantId, 'pedidos:envio');
      if (!obtido) return { itens: [] as { pedido_uuid: string; payload: PedidoParaErp; tentativas: number }[], tentativasCursor: 0, tinhaBackoff: false };

      const cursorSaida = await lerCursorRecursoErp(db, ctx.tenantId, 'pedidos', conexao.id);
      if (cursorEmBackoff(cursorSaida, agora.getTime())) {
        return { itens: [] as { pedido_uuid: string; payload: PedidoParaErp; tentativas: number }[], tentativasCursor: Number(cursorSaida?.tentativas_falha ?? 0), tinhaBackoff: true };
      }

      const { rows } = await db.query<{ pedido_uuid: string; payload: PedidoParaErp; tentativas: number }>(
        `select pedido_uuid, payload, tentativas
           from integracao.pedido_fila_erp
          where tenant_id = $1 and deleted_at is null and retencao_codigo is null and payload is not null
            and estado = 'pendente'
            and (enviado_em is null or enviado_em <= $3::timestamptz - ($4::int * interval '1 minute'))
          order by aprovado_em asc, pedido_uuid asc
          limit $2
          for update skip locked`,
        [ctx.tenantId, limite, agoraIso, LEASE_ENVIO_EM_VOO_MIN],
      );
      if (rows.length > 0) {
        await db.query(
          `update integracao.pedido_fila_erp
              set enviado_em = $3::timestamptz
            where tenant_id = $1 and pedido_uuid = any($2::uuid[]) and estado = 'pendente'`,
          [ctx.tenantId, rows.map((r) => r.pedido_uuid), agoraIso],
        );
      }
      return {
        itens: rows,
        tentativasCursor: Number(cursorSaida?.tentativas_falha ?? 0),
        tinhaBackoff: Number(cursorSaida?.tentativas_falha ?? 0) > 0 || cursorSaida?.proxima_tentativa_em !== null,
      };
    });

    const pendentes = reivindicacao.itens;
    const naoFinalizados = new Set(pendentes.map((p) => p.pedido_uuid));
    const liberarLeases = async (uuids: string[]) => {
      if (uuids.length === 0) return;
      await ctx.comTenant(async (db) => {
        await db.query(
          `update integracao.pedido_fila_erp
              set enviado_em = null
            where tenant_id = $1 and pedido_uuid = any($2::uuid[]) and estado = 'pendente'`,
          [ctx.tenantId, uuids],
        );
      });
    };

    const porta = obterPorta();
    let enviados = 0;
    let integradosImediatos = 0;
    let rejeitados = 0;
    let errosTransitorios = 0;
    let pausouConexao = false;
    let limpouBackoff = false;

    try {
      for (const item of pendentes) {
        const req = montarRequisicaoEnvioPedidoErp({
          ...item.payload,
          pedido_uuid: item.payload?.pedido_uuid ?? item.pedido_uuid,
        });
        const res = await chamarApiErp(porta, {
          urlBase: conexao.urlBase,
          caminho: req.caminho,
          metodo: req.metodo,
          chaveApi: conexao.chaveApi,
          conectorId: conexao.conectorIdErp,
          idempotencyKey: req.idempotencyKey,
          corpo: req.corpo,
          chaveLimite: `${ctx.tenantId}:${conexao.conectorIdErp}`,
        });

        if (res.ok) {
          await ctx.comTenant(async (db, tx) => {
            const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
            await db.query(
              `update integracao.pedido_fila_erp
                  set estado = 'enviado', enviado_em = $3::timestamptz, tentativas = tentativas + 1, conector_id = $4
                where tenant_id = $1 and pedido_uuid = $2 and estado = 'pendente'`,
              [ctx.tenantId, item.pedido_uuid, agoraIso, conector.id],
            );
            if (reivindicacao.tinhaBackoff && !limpouBackoff) {
              await limparBackoffCursorSaida(db, ctx.tenantId, conexao.id, 'pedidos', agoraIso);
              limpouBackoff = true;
            }
            if (res.json && typeof res.json === 'object' && !Array.isArray(res.json)) {
              const aplicado = await aplicarRespostaPedidoRest(db, tx, ctx, agora, conector.id, item.pedido_uuid, res.json as Record<string, unknown>);
              if (aplicado.status === 'aplicado') integradosImediatos += 1;
            }
          });
          naoFinalizados.delete(item.pedido_uuid);
          enviados += 1;
          continue;
        }

        const falha = classificarErroHttpErp({ status: res.status, codigoErp: res.codigoErroErp, codigoRede: res.codigoErroRede });
        if (falha.acao === 'pausar_conexao') {
          await pausarConexaoPorAuth(ctx, conexao.id, 'pedidos', falha.codigo, falha.mensagem, agoraIso);
          pausouConexao = true;
          break;
        }
        if (falha.acao === 'rejeitar_sem_retry') {
          // RN-INT-32: 409/422 registra rejeição sem loop infinito usando o mesmo motor do Hub
          const retornoRejeicao = RetornoErp.parse({
            versao_contrato: VERSAO_CONTRATO,
            pedido_uuid: item.pedido_uuid,
            status: 'rejeitado_erp',
            motivo: `${falha.codigo}: ${falha.mensagem}`.slice(0, 300),
            ocorrido_em: agoraIso,
          });
          await ctx.comTenant(async (db, tx) => {
            const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
            await db.query(
              `update integracao.pedido_fila_erp
                  set estado = 'enviado', enviado_em = $3::timestamptz, tentativas = tentativas + 1, conector_id = $4
                where tenant_id = $1 and pedido_uuid = $2 and estado = 'pendente'`,
              [ctx.tenantId, item.pedido_uuid, agoraIso, conector.id],
            );
            await aplicarRetornoPedidoNoMotor(db, tx, ctx, agora, conector.id, retornoRejeicao);
          });
          naoFinalizados.delete(item.pedido_uuid);
          rejeitados += 1;
          continue;
        }

        errosTransitorios += 1;
        await ctx.comTenant(async (db) => {
          await db.query(
            `update integracao.pedido_fila_erp
                set tentativas = tentativas + 1, enviado_em = null
              where tenant_id = $1 and pedido_uuid = $2 and estado = 'pendente'`,
            [ctx.tenantId, item.pedido_uuid],
          );
        });
        naoFinalizados.delete(item.pedido_uuid);
        await registrarBackoffCursor(
          ctx,
          conexao.id,
          'pedidos',
          reivindicacao.tentativasCursor,
          falha.codigo,
          lerCabecalhoCaseInsensitive(res.cabecalhos, 'retry-after'),
          agoraIso,
        );
        break;
      }
    } finally {
      await liberarLeases([...naoFinalizados]);
    }

    return { enviados, integradosImediatos, rejeitados, errosTransitorios, pausouConexao };
  };

  const enviarCancelamentosPendentes: ConsumidorErp['enviarCancelamentosPendentes'] = async (ctx, opts = {}) => {
    const agora = ctx.agora ? ctx.agora() : new Date();
    const agoraIso = agora.toISOString();
    const carregada = await carregarConexaoAtiva(ctx);
    if (!carregada.ok) return { enviados: 0, recusados: 0, errosTransitorios: 0 };
    const { conexao } = carregada;
    if (conexao.modo === 'em_virada_validacao' && opts.permitirEmVirada !== true) {
      return { enviados: 0, recusados: 0, errosTransitorios: 0 };
    }

    const limite = Math.min(100, Math.max(1, Math.trunc(opts.limite ?? 20)));
    const reivindicacao = await ctx.comTenant(async (db) => {
      const obtido = await tentarLockReivindicacaoSaida(db, ctx.tenantId, 'pedidos:cancelamentos');
      if (!obtido) return { itens: [] as { pedido_uuid: string; cancelamento_motivo: string | null }[], tentativasCursor: 0, tinhaBackoff: false };

      const cursorSaida = await lerCursorRecursoErp(db, ctx.tenantId, 'pedidos', conexao.id);
      if (cursorEmBackoff(cursorSaida, agora.getTime())) {
        return { itens: [] as { pedido_uuid: string; cancelamento_motivo: string | null }[], tentativasCursor: Number(cursorSaida?.tentativas_falha ?? 0), tinhaBackoff: true };
      }

      const { rows } = await db.query<{ pedido_uuid: string; cancelamento_motivo: string | null }>(
        `select pedido_uuid, cancelamento_motivo
           from integracao.pedido_fila_erp
          where tenant_id = $1 and deleted_at is null and estado <> 'cancelado' and cancelamento_estado = 'pendente'
            and (cancelamento_enviado_em is null or cancelamento_enviado_em <= $3::timestamptz - ($4::int * interval '1 minute'))
          order by cancelamento_solicitado_em asc, pedido_uuid asc
          limit $2
          for update skip locked`,
        [ctx.tenantId, limite, agoraIso, LEASE_ENVIO_EM_VOO_MIN],
      );
      if (rows.length > 0) {
        await db.query(
          `update integracao.pedido_fila_erp
              set cancelamento_enviado_em = $3::timestamptz
            where tenant_id = $1 and pedido_uuid = any($2::uuid[]) and cancelamento_estado = 'pendente'`,
          [ctx.tenantId, rows.map((r) => r.pedido_uuid), agoraIso],
        );
      }
      return {
        itens: rows,
        tentativasCursor: Number(cursorSaida?.tentativas_falha ?? 0),
        tinhaBackoff: Number(cursorSaida?.tentativas_falha ?? 0) > 0 || cursorSaida?.proxima_tentativa_em !== null,
      };
    });

    const pendentes = reivindicacao.itens;
    const naoFinalizados = new Set(pendentes.map((p) => p.pedido_uuid));
    const liberarLeases = async (uuids: string[]) => {
      if (uuids.length === 0) return;
      await ctx.comTenant(async (db) => {
        await db.query(
          `update integracao.pedido_fila_erp
              set cancelamento_enviado_em = null
            where tenant_id = $1 and pedido_uuid = any($2::uuid[]) and cancelamento_estado = 'pendente'`,
          [ctx.tenantId, uuids],
        );
      });
    };

    const porta = obterPorta();
    let enviados = 0;
    let recusados = 0;
    let errosTransitorios = 0;
    let limpouBackoff = false;

    try {
      for (const item of pendentes) {
        const res = await chamarApiErp(porta, {
          urlBase: conexao.urlBase,
          caminho: `/v1/pedidos/ext:${encodeURIComponent(item.pedido_uuid)}/cancelar`,
          metodo: 'POST',
          chaveApi: conexao.chaveApi,
          conectorId: conexao.conectorIdErp,
          idempotencyKey: montarIdempotencyKeyCancelarPedidoErp(item.pedido_uuid),
          corpo: { motivo: item.cancelamento_motivo ?? 'Cancelado no Macuxi FDV' },
          chaveLimite: `${ctx.tenantId}:${conexao.conectorIdErp}`,
        });

        if (res.ok) {
          const retornoCancelado = RetornoErp.parse({
            versao_contrato: VERSAO_CONTRATO,
            pedido_uuid: item.pedido_uuid,
            status: 'cancelado',
            motivo: item.cancelamento_motivo?.slice(0, 300) || undefined,
            ocorrido_em: agoraIso,
          });
          await ctx.comTenant(async (db, tx) => {
            const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
            await db.query(
              `update integracao.pedido_fila_erp
                  set cancelamento_estado = 'enviado', cancelamento_enviado_em = $3::timestamptz, cancelamento_tentativas = cancelamento_tentativas + 1
                where tenant_id = $1 and pedido_uuid = $2`,
              [ctx.tenantId, item.pedido_uuid, agoraIso],
            );
            if (reivindicacao.tinhaBackoff && !limpouBackoff) {
              await limparBackoffCursorSaida(db, ctx.tenantId, conexao.id, 'pedidos', agoraIso);
              limpouBackoff = true;
            }
            await aplicarRetornoPedidoNoMotor(db, tx, ctx, agora, conector.id, retornoCancelado);
          });
          naoFinalizados.delete(item.pedido_uuid);
          enviados += 1;
          continue;
        }

        const falha = classificarErroHttpErp({ status: res.status, codigoErp: res.codigoErroErp, codigoRede: res.codigoErroRede });
        if (falha.acao === 'pausar_conexao') {
          await pausarConexaoPorAuth(ctx, conexao.id, 'pedidos', falha.codigo, falha.mensagem, agoraIso);
          break;
        }
        if (falha.acao === 'rejeitar_sem_retry') {
          const retornoRecusado = RetornoErp.parse({
            versao_contrato: VERSAO_CONTRATO,
            pedido_uuid: item.pedido_uuid,
            status: 'cancelamento_recusado',
            motivo: `${falha.codigo}: ${falha.mensagem}`.slice(0, 300),
            ocorrido_em: agoraIso,
          });
          await ctx.comTenant(async (db, tx) => {
            const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
            await db.query(
              `update integracao.pedido_fila_erp
                  set cancelamento_estado = 'enviado', cancelamento_enviado_em = $3::timestamptz, cancelamento_tentativas = cancelamento_tentativas + 1
                where tenant_id = $1 and pedido_uuid = $2`,
              [ctx.tenantId, item.pedido_uuid, agoraIso],
            );
            await aplicarRetornoPedidoNoMotor(db, tx, ctx, agora, conector.id, retornoRecusado);
          });
          naoFinalizados.delete(item.pedido_uuid);
          recusados += 1;
          continue;
        }

        errosTransitorios += 1;
        await ctx.comTenant(async (db) => {
          await db.query(
            `update integracao.pedido_fila_erp
                set cancelamento_tentativas = cancelamento_tentativas + 1, cancelamento_enviado_em = null
              where tenant_id = $1 and pedido_uuid = $2 and cancelamento_estado = 'pendente'`,
            [ctx.tenantId, item.pedido_uuid],
          );
        });
        naoFinalizados.delete(item.pedido_uuid);
        await registrarBackoffCursor(
          ctx,
          conexao.id,
          'pedidos',
          reivindicacao.tentativasCursor,
          falha.codigo,
          lerCabecalhoCaseInsensitive(res.cabecalhos, 'retry-after'),
          agoraIso,
        );
        break;
      }
    } finally {
      await liberarLeases([...naoFinalizados]);
    }

    return { enviados, recusados, errosTransitorios };
  };

  const enviarPreCadastrosPendentes: ConsumidorErp['enviarPreCadastrosPendentes'] = async (ctx, opts = {}) => {
    const agora = ctx.agora ? ctx.agora() : new Date();
    const agoraIso = agora.toISOString();
    const carregada = await carregarConexaoAtiva(ctx);
    if (!carregada.ok) {
      return { enviados: 0, decididosImediatos: 0, rejeitados: 0, errosTransitorios: 0, pausouConexao: false };
    }
    const { conexao } = carregada;
    if (conexao.modo === 'em_virada_validacao' && opts.permitirEmVirada !== true) {
      return { enviados: 0, decididosImediatos: 0, rejeitados: 0, errosTransitorios: 0, pausouConexao: false };
    }

    const limite = Math.min(100, Math.max(1, Math.trunc(opts.limite ?? 20)));
    const reivindicacao = await ctx.comTenant(async (db) => {
      const obtido = await tentarLockReivindicacaoSaida(db, ctx.tenantId, 'pre-cadastros:envio');
      if (!obtido) return { itens: [] as { cliente_uuid: string; payload: ClienteParaErp; revisao: number }[], tentativasCursor: 0, tinhaBackoff: false };

      const cursorSaida = await lerCursorRecursoErp(db, ctx.tenantId, 'pre-cadastros', conexao.id);
      if (cursorEmBackoff(cursorSaida, agora.getTime())) {
        return { itens: [] as { cliente_uuid: string; payload: ClienteParaErp; revisao: number }[], tentativasCursor: Number(cursorSaida?.tentativas_falha ?? 0), tinhaBackoff: true };
      }

      const { rows } = await db.query<{ cliente_uuid: string; payload: ClienteParaErp; revisao: number }>(
        `select cliente_uuid, payload, revisao
           from integracao.cliente_fila_erp
          where tenant_id = $1 and deleted_at is null and estado = 'pendente'
            and (enviado_em is null or enviado_em <= $3::timestamptz - ($4::int * interval '1 minute'))
          order by recebido_em asc, cliente_uuid asc
          limit $2
          for update skip locked`,
        [ctx.tenantId, limite, agoraIso, LEASE_ENVIO_EM_VOO_MIN],
      );
      if (rows.length > 0) {
        await db.query(
          `update integracao.cliente_fila_erp
              set enviado_em = $3::timestamptz
            where tenant_id = $1 and cliente_uuid = any($2::uuid[]) and estado = 'pendente'`,
          [ctx.tenantId, rows.map((r) => r.cliente_uuid), agoraIso],
        );
      }
      return {
        itens: rows,
        tentativasCursor: Number(cursorSaida?.tentativas_falha ?? 0),
        tinhaBackoff: Number(cursorSaida?.tentativas_falha ?? 0) > 0 || cursorSaida?.proxima_tentativa_em !== null,
      };
    });

    const pendentes = reivindicacao.itens;
    const naoFinalizados = new Set(pendentes.map((p) => p.cliente_uuid));
    const liberarLeases = async (uuids: string[]) => {
      if (uuids.length === 0) return;
      await ctx.comTenant(async (db) => {
        await db.query(
          `update integracao.cliente_fila_erp
              set enviado_em = null
            where tenant_id = $1 and cliente_uuid = any($2::uuid[]) and estado = 'pendente'`,
          [ctx.tenantId, uuids],
        );
      });
    };

    const porta = obterPorta();
    let enviados = 0;
    let decididosImediatos = 0;
    let rejeitados = 0;
    let errosTransitorios = 0;
    let pausouConexao = false;
    let limpouBackoff = false;

    try {
      for (const item of pendentes) {
        const req = montarRequisicaoEnvioPreCadastroErp(
          { ...item.payload, cliente_uuid: item.payload?.cliente_uuid ?? item.cliente_uuid },
          Number(item.revisao),
        );
        const res = await chamarApiErp(porta, {
          urlBase: conexao.urlBase,
          caminho: req.caminho,
          metodo: req.metodo,
          chaveApi: conexao.chaveApi,
          conectorId: conexao.conectorIdErp,
          idempotencyKey: req.idempotencyKey,
          corpo: req.corpo,
          chaveLimite: `${ctx.tenantId}:${conexao.conectorIdErp}`,
        });

        if (res.ok) {
          await ctx.comTenant(async (db, tx) => {
            const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
            await db.query(
              `update integracao.cliente_fila_erp
                  set estado = 'enviado', enviado_em = $3::timestamptz, tentativas = tentativas + 1, conector_id = $4
                where tenant_id = $1 and cliente_uuid = $2 and estado = 'pendente'`,
              [ctx.tenantId, item.cliente_uuid, agoraIso, conector.id],
            );
            if (reivindicacao.tinhaBackoff && !limpouBackoff) {
              await limparBackoffCursorSaida(db, ctx.tenantId, conexao.id, 'pre-cadastros', agoraIso);
              limpouBackoff = true;
            }
            if (res.json && typeof res.json === 'object' && !Array.isArray(res.json)) {
              const ret = traduzirRetornoPreCadastroRestParaHub(item.cliente_uuid, res.json as Record<string, unknown>, agoraIso);
              if (ret) {
                const aplicado = await aplicarRetornoPreCadastroNoMotor(db, tx, ctx.tenantId, conector.id, ret);
                if (aplicado.status === 'aplicado') decididosImediatos += 1;
              }
            }
          });
          naoFinalizados.delete(item.cliente_uuid);
          enviados += 1;
          continue;
        }

        const falha = classificarErroHttpErp({ status: res.status, codigoErp: res.codigoErroErp, codigoRede: res.codigoErroRede });
        if (falha.acao === 'pausar_conexao') {
          await pausarConexaoPorAuth(ctx, conexao.id, 'pre-cadastros', falha.codigo, falha.mensagem, agoraIso);
          pausouConexao = true;
          break;
        }
        if (falha.acao === 'rejeitar_sem_retry') {
          const retornoRejeicao = RetornoCliente.parse({
            versao_contrato: VERSAO_CONTRATO,
            cliente_uuid: item.cliente_uuid,
            status: 'rejeitado_erp',
            motivo: `${falha.codigo}: ${falha.mensagem}`.slice(0, 1000),
            revisao: Number(item.revisao),
            ocorrido_em: agoraIso,
          });
          await ctx.comTenant(async (db, tx) => {
            const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
            await db.query(
              `update integracao.cliente_fila_erp
                  set estado = 'enviado', enviado_em = $3::timestamptz, tentativas = tentativas + 1, conector_id = $4
                where tenant_id = $1 and cliente_uuid = $2 and estado = 'pendente'`,
              [ctx.tenantId, item.cliente_uuid, agoraIso, conector.id],
            );
            await aplicarRetornoPreCadastroNoMotor(db, tx, ctx.tenantId, conector.id, retornoRejeicao);
          });
          naoFinalizados.delete(item.cliente_uuid);
          rejeitados += 1;
          continue;
        }

        errosTransitorios += 1;
        await ctx.comTenant(async (db) => {
          await db.query(
            `update integracao.cliente_fila_erp
                set tentativas = tentativas + 1, enviado_em = null
              where tenant_id = $1 and cliente_uuid = $2 and estado = 'pendente'`,
            [ctx.tenantId, item.cliente_uuid],
          );
        });
        naoFinalizados.delete(item.cliente_uuid);
        await registrarBackoffCursor(
          ctx,
          conexao.id,
          'pre-cadastros',
          reivindicacao.tentativasCursor,
          falha.codigo,
          lerCabecalhoCaseInsensitive(res.cabecalhos, 'retry-after'),
          agoraIso,
        );
        break;
      }
    } finally {
      await liberarLeases([...naoFinalizados]);
    }

    return { enviados, decididosImediatos, rejeitados, errosTransitorios, pausouConexao };
  };

  const consultarNotasFiscais: ConsumidorErp['consultarNotasFiscais'] = (ctx, opts) =>
    sincronizarRecursoDelta(ctx, 'notas-fiscais', opts);

  return {
    sincronizarRecursoDelta,
    sincronizarRegistroUnitario,
    processarWebhooksPendentes,
    enviarPedidosPendentes,
    enviarCancelamentosPendentes,
    enviarPreCadastrosPendentes,
    consultarRetornoPedido,
    consultarRetornoPreCadastro,
    consultarNotasFiscais,
  };
}
