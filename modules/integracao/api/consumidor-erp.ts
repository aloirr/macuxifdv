/**
 * Consumidor REST do Macuxi ERP, Processador de Webhooks e Envio Ativo de Saída
 * (ADR 0089 §§3.2–3.3, ADR 0027; RN-INT-28, RN-INT-29, RN-INT-30, RN-INT-31, RN-INT-32).
 *
 * Princípios inegociáveis:
 * - Zero duplicação de regras: toda ingestão ERP → FDV passa pelo tradutor canônico (`traduzirRegistroErpRestParaHub`)
 *   e entra no MESMO pipeline interno do Hub (`gravarLote` / `aplicarLote`), e todo retorno de pedido/pré-cadastro entra
 *   no MESMO motor (`aplicarRetornoPedido` / `aplicarRetornoCliente`), sem nunca ler/gravar tabelas de outros schemas;
 * - Toda chamada HTTP de saída usa `PortaHttpErp` (por padrão `@macuxi/platform-sdk/http-saida`, anti-SSRF);
 * - Só executa para empresas fora de `hub_proprio` (`em_virada_validacao` ou `consumidor_erp_rest`) com conexão ativa.
 */
import { randomUUID } from 'node:crypto';
import {
  ConsultaIndisponivel,
  LIMITE_LISTA_DELTA_MAX,
  type ClienteBanco,
  type ContextoConsumo,
  type LogRota,
  type ModoIntegracaoEmpresa,
  type RecursoAlinhadoErp,
  type TransacaoTenant,
} from '@macuxi/platform-sdk';
import type { ChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';
import {
  ORDEM_CARGA_ENTIDADES,
  RespostaListaDeltaErp,
  VERSAO_CONTRATO,
  type ClienteParaErp,
  type Entidade,
  type LoteEnvelopeValido,
  type PedidoParaErp,
  type RetornoCliente,
  type RetornoErp,
} from '../contracts';
import {
  aplicarCancelamentoRecusado,
  aplicarRetornoCliente,
  aplicarRetornoPedido,
  avaliarElegibilidadeDeltaErp,
  calcularBackoffConsumidorErp,
  calcularProximoWatermarkErp,
  classificarErroHttpErp,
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
  type RecursoDeltaCargaErp,
} from '../domain';
import { aplicarLote } from './aplicar-lote';
import { iso } from './bko-comum';
import {
  carregarChavesConexaoErp,
  decifrarSegredoConexaoErp,
  HKDF_ERP_REST_CHAVE_API,
} from './cifra-conexao-erp';
import { chamarApiErp, criarPortaHttpErpPadrao, type PortaHttpErp } from './cliente-http-erp';
import { lerModoEmpresa } from './empresa-modo';
import { EVENTO_CLIENTE_RETORNO_ERP, EVENTO_PEDIDO_CANCELAMENTO_RECUSADO, EVENTO_PEDIDO_RETORNO_ERP } from './eventos';
import { clienteNaFila, type LinhaClienteFila } from './rotas-clientes';
import { gravarLote } from './rotas-lotes';
import { naFila, type LinhaFila } from './rotas-pedidos';

/** Identificador do conector técnico interno em `integracao.conector` (ativo=false, recebe_pedidos=false: zero conflito com topologia). */
export const IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP = 'macuxi-erp-rest' as const;

const ENTIDADES_CONECTOR_CONSUMIDOR_ERP: readonly Entidade[] = [
  'filial',
  'vendedor',
  'catalogo_no',
  'forma_pagamento',
  'prazo_pagamento',
  'produto',
  'produto_unidade',
  'preco',
  'estoque',
  'cliente',
  'cliente_endereco',
  'titulo',
  'nota',
];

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
  readonly agora?: () => Date;
  readonly log?: Pick<LogRota, 'info' | 'warn' | 'error'>;
  comTenant<T>(fn: (db: ClienteBanco, tx: TransacaoTenant) => Promise<T>): Promise<T>;
  /**
   * Quando `true`, além de gravar o lote via `gravarLote` (publicando `integracao.lote.recebido@1`),
   * executa `aplicarLote` imediatamente na mesma transação (útil em testes e ciclos síncronos).
   */
  readonly aplicarImediatamente?: boolean;
  readonly consultar?: ContextoConsumo['consultar'];
  readonly parametros?: () => Record<string, unknown>;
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
  payload: unknown;
  tentativas: number;
}

export interface ResultadoDeltaRecursoErp {
  readonly status: 'sincronizado' | 'ignorado_modo' | 'ignorado_pausado' | 'ignorado_cadencia' | 'erro_pausado' | 'erro_backoff';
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
    recurso: string;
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
    const env: LoteEnvelopeValido = {
      versao_contrato: versaoContrato,
      entidade,
      modo: 'delta',
      enviado_em: entrada.agora.toISOString(),
      registros,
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
      recebidas: registros.length,
      versaoConector: 'consumidor-erp-rest/1.0',
      bytes: Buffer.byteLength(jsonCorpo, 'utf8'),
      agora: entrada.agora,
      log,
    });
    if (gravado.tipo === 'aceito') {
      lotesCriados.push(gravado.lote.lote_id);
      if (ctx.aplicarImediatamente && !gravado.repetido) {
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
            recebidas: registros.length,
            recebido_em: entrada.agora.toISOString(),
          },
          consumoCtx,
        );
      }
    }
  }

  return lotesCriados;
}

async function aplicarRetornoPedidoNoMotor(
  db: ClienteBanco,
  tx: TransacaoTenant,
  tenantId: string,
  conectorId: string,
  retorno: RetornoErp,
): Promise<ResultadoConsultaRetornoPedido> {
  if (retorno.status === 'cancelamento_recusado') {
    const { rows } = await db.query<{
      pedido_uuid: string;
      estado: LinhaFila['estado'];
      cancelamento_estado: 'pendente' | 'enviado' | 'confirmado' | 'recusado' | null;
      cancelamento_recusa_motivo: string | null;
      numero_erp: string | null;
      deleted_at: Date | null;
    }>(
      `select pedido_uuid, estado, cancelamento_estado, cancelamento_recusa_motivo, numero_erp, deleted_at
         from integracao.pedido_fila_erp where tenant_id = $1 and pedido_uuid = $2 for update`,
      [tenantId, retorno.pedido_uuid],
    );
    const linha = rows[0];
    const r = aplicarCancelamentoRecusado(
      linha
        ? {
            pedido_uuid: linha.pedido_uuid,
            cancelamento_estado: linha.cancelamento_estado,
            cancelamento_recusa_motivo: linha.cancelamento_recusa_motivo,
            numero_erp: linha.numero_erp,
            removido_em: iso(linha.deleted_at),
          }
        : null,
      retorno as Extract<RetornoErp, { status: 'cancelamento_recusado' }>,
    );
    if (!r.ok) return { status: 'erro', codigoErro: r.codigo };
    if (!r.repetido) {
      await db.query(
        `update integracao.pedido_fila_erp
            set cancelamento_estado = 'recusado', cancelamento_recusado_em = $3::timestamptz, cancelamento_recusa_motivo = $4
          where tenant_id = $1 and pedido_uuid = $2`,
        [tenantId, retorno.pedido_uuid, r.atualizacao.cancelamento_recusado_em, r.atualizacao.cancelamento_recusa_motivo],
      );
      await tx.publicar(EVENTO_PEDIDO_CANCELAMENTO_RECUSADO, r.evento, retorno.pedido_uuid);
    }
    return { status: r.repetido ? 'repetido' : 'aplicado', estadoAtual: linha?.estado };
  }

  const { rows } = await db.query<LinhaFila>(
    `select pedido_uuid, estado, payload, enviado_em, tentativas, numero_erp, motivo, notas_aplicadas, itens_faturados_acumulados, retencao_codigo, deleted_at
       from integracao.pedido_fila_erp where tenant_id = $1 and pedido_uuid = $2 for update`,
    [tenantId, retorno.pedido_uuid],
  );
  const r = aplicarRetornoPedido(rows[0] ? naFila(rows[0]) : null, retorno);
  if (!r.ok) return { status: 'erro', codigoErro: r.codigo };

  const nota = retorno.nota ?? null;
  const notaNumero = nota?.numero.trim() ?? null;
  const notaSerie = nota?.serie?.trim() || null;

  if (!r.repetido) {
    const a = r.atualizacao;
    await db.query(
      `update integracao.pedido_fila_erp set
         cancelamento_estado = case when $3 = 'cancelado' and cancelamento_estado is not null then 'confirmado' else cancelamento_estado end,
         estado = $3, numero_erp = $4, motivo = $5, notas_aplicadas = $6::jsonb, itens_faturados_acumulados = $7::jsonb,
         ultimo_retorno_em = $8, conector_id = $9,
         nota_numero = case when $10::boolean then $11 else nota_numero end,
         nota_serie = case when $10::boolean then $12 else nota_serie end,
         nota_emitida_em = case when $10::boolean then $13::timestamptz else nota_emitida_em end,
         nota_total_cents = case when $10::boolean then $14::bigint else nota_total_cents end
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
      ],
    );

    const { rows: trilha } = await db.query<{ id: string }>(
      `insert into integracao.pedido_retorno
         (tenant_id, pedido_uuid, status, numero_erp, motivo, nota_numero, nota_serie, nota_emitida_em, nota_total_cents, itens_faturados, ocorrido_em, conector_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12)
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
        retorno.ocorrido_em,
        conectorId,
      ],
    );
    const retornoId = trilha[0]?.id ?? null;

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
  return { status: r.repetido ? 'repetido' : 'aplicado', estadoAtual: r.atualizacao.estado };
}

async function aplicarRetornoPreCadastroNoMotor(
  db: ClienteBanco,
  tx: TransacaoTenant,
  tenantId: string,
  conectorId: string,
  retorno: RetornoCliente,
): Promise<ResultadoConsultaRetornoPreCadastro> {
  const { rows } = await db.query<LinhaClienteFila>(
    `select cliente_uuid, estado, payload, recebido_em, enviado_em, tentativas, external_id, motivo, deleted_at, revisao, hash, erros
       from integracao.cliente_fila_erp where tenant_id = $1 and cliente_uuid = $2 for update`,
    [tenantId, retorno.cliente_uuid],
  );
  const linha = rows[0] ? clienteNaFila(rows[0]) : null;
  const r = aplicarRetornoCliente(linha, retorno);
  if (!r.ok) return { status: 'erro', codigoErro: r.codigo };

  if (r.gravar) {
    await db.query(
      `update integracao.cliente_fila_erp
          set estado = $3, external_id = $4, motivo = $5, erros = $6::jsonb, conector_id = $7
        where tenant_id = $1 and cliente_uuid = $2`,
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
    status: r.obsoleto ? 'obsoleto' : r.repetido ? 'repetido' : 'aplicado',
    estadoAtual: r.gravar ? r.atualizacao.estado : linha?.estado,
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
    entrada: { readonly clienteUuid: string; readonly preCadastroErpId?: string | null },
  ): Promise<ResultadoConsultaRetornoPreCadastro>;
  consultarNotasFiscais(
    ctx: ContextoConsumidorErp,
    opcoes?: { readonly forcar?: boolean; readonly limite?: number; readonly maxPaginas?: number },
  ): Promise<ResultadoDeltaRecursoErp>;
}

/** Cria o consumidor REST completo do Macuxi ERP com porta HTTP e cofre injetáveis. */
export function criarConsumidorErp(opcoes: OpcoesConsumidorErp = {}): ConsumidorErp {
  const obterPorta = (): PortaHttpErp => opcoes.portaHttp ?? criarPortaHttpErpPadrao();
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
          where tenant_id = $1 and ativo and deleted_at is null limit 1`,
        [ctx.tenantId],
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

    // 1) Lê cursor atual e checa elegibilidade de cadência >= 15 min / backoff (RN-INT-32)
    const cursorAtual = await ctx.comTenant(async (db) => {
      const { rows } = await db.query<LinhaErpCursor>(
        `select cursor_opaco, servidor_em, ultimo_sucesso_em, tentativas_falha, proxima_tentativa_em
           from integracao.erp_cursor
          where tenant_id = $1 and recurso = $2 and deleted_at is null limit 1`,
        [ctx.tenantId, recurso],
      );
      return rows[0] ?? null;
    });

    const elegibilidade = avaliarElegibilidadeDeltaErp({
      recurso,
      cadenciaConfigMin: conexao.cadenciaDeltaMin,
      cursor: cursorAtual
        ? {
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
          res.cabecalhos['retry-after'],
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

      cursorAtualPaginacao = pagina.proximo_cursor;
      if (!pagina.tem_mais || !pagina.proximo_cursor) {
        break;
      }
    }

    const watermarkFinal = calcularProximoWatermarkErp({
      servidorEmPrimeiraPagina,
      ultimoUpdatedAt,
      watermarkAtual: iso(cursorAtual?.servidor_em),
    });

    // Injeta os registros traduzidos no mesmo pipeline interno do Hub e salva cursor atomicamente
    const lotesCriados = await ctx.comTenant(async (db, tx) => {
      const lotes = await injetarRegistrosNoPipelineHub(db, tx, ctx, {
        recurso,
        agora,
        registrosPorEntidade,
        chavePrefixo: `erp-delta:${recurso}`,
      });

      await db.query(
        `insert into integracao.erp_cursor
           (tenant_id, conexao_id, recurso, cursor_opaco, servidor_em, ultimo_sucesso_em, ultimo_erro_codigo, tentativas_falha, proxima_tentativa_em)
         values ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, null, 0, null)
         on conflict (tenant_id, recurso) where deleted_at is null do update set
           conexao_id = excluded.conexao_id,
           cursor_opaco = excluded.cursor_opaco,
           servidor_em = coalesce(excluded.servidor_em, integracao.erp_cursor.servidor_em),
           ultimo_sucesso_em = excluded.ultimo_sucesso_em,
           ultimo_erro_codigo = null,
           tentativas_falha = 0,
           proxima_tentativa_em = null`,
        [ctx.tenantId, conexao.id, recurso, cursorAtualPaginacao, watermarkFinal, agoraIso],
      );

      await db.query(
        `update integracao.conexao_erp_rest
            set ultimo_sincronismo_em = $3::timestamptz,
                ultimo_status = 'ok'
          where tenant_id = $1 and id = $2`,
        [ctx.tenantId, conexao.id, agoraIso],
      );

      return lotes;
    });

    return {
      status: 'sincronizado',
      recurso,
      paginas,
      itensLidos,
      lotesCriados,
      cursorFinal: cursorAtualPaginacao,
      servidorEm: watermarkFinal,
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
        ok: delta.status === 'sincronizado',
        lotesCriados: delta.lotesCriados,
        ...(delta.codigoErro ? { codigoErro: delta.codigoErro } : {}),
      };
    }

    const res = await chamarApiErp(obterPorta(), {
      urlBase: conexao.urlBase,
      caminho: `/v1/${recurso}/${segmento}`,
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

    const lotesCriados = await ctx.comTenant(async (db, tx) =>
      injetarRegistrosNoPipelineHub(db, tx, ctx, {
        recurso,
        agora,
        registrosPorEntidade: porEntidade,
        chavePrefixo: `erp-wh:${recurso}`,
      }),
    );

    return { ok: true, lotesCriados };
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

    const retorno = traduzirRetornoPedidoRestParaHub(entrada.pedidoUuid, res.json as Record<string, unknown>, agoraIso);
    if (!retorno) return { status: 'sem_novidade' };

    return ctx.comTenant(async (db, tx) => {
      const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
      return aplicarRetornoPedidoNoMotor(db, tx, ctx.tenantId, conector.id, retorno);
    });
  };

  const consultarRetornoPreCadastro: ConsumidorErp['consultarRetornoPreCadastro'] = async (ctx, entrada) => {
    const agora = ctx.agora ? ctx.agora() : new Date();
    const agoraIso = agora.toISOString();
    const carregada = await carregarConexaoAtiva(ctx);
    if (!carregada.ok) return { status: 'erro', codigoErro: carregada.motivo.toUpperCase() };
    const { conexao } = carregada;

    const caminho = entrada.preCadastroErpId
      ? `/v1/pre-cadastros/${encodeURIComponent(entrada.preCadastroErpId)}`
      : `/v1/pre-cadastros/ext:${encodeURIComponent(entrada.clienteUuid)}`;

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

    const retorno = traduzirRetornoPreCadastroRestParaHub(entrada.clienteUuid, res.json as Record<string, unknown>, agoraIso);
    if (!retorno) return { status: 'sem_novidade' };

    return ctx.comTenant(async (db, tx) => {
      const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
      return aplicarRetornoPreCadastroNoMotor(db, tx, ctx.tenantId, conector.id, retorno);
    });
  };

  const processarWebhooksPendentes: ConsumidorErp['processarWebhooksPendentes'] = async (ctx, opts = {}) => {
    const agora = ctx.agora ? ctx.agora() : new Date();
    const agoraIso = agora.toISOString();
    const limite = Math.min(100, Math.max(1, Math.trunc(opts.limite ?? 20)));

    // 1) Reivindica webhooks com status 'recebido' -> 'processando' (for update skip locked)
    const pendentes = await ctx.comTenant(async (db) => {
      const { rows } = await db.query<LinhaWebhookFila>(
        `select id, webhook_id, evento_nome, payload, tentativas
           from integracao.webhook_recebido
          where tenant_id = $1 and status = 'recebido' and deleted_at is null
          order by recebido_em asc, id asc
          limit $2
          for update skip locked`,
        [ctx.tenantId, limite],
      );
      for (const w of rows) {
        await db.query(
          `update integracao.webhook_recebido
              set status = 'processando', tentativas = tentativas + 1, erro = null
            where tenant_id = $1 and id = $2`,
          [ctx.tenantId, w.id],
        );
      }
      return rows;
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
              const r = await sincronizarRegistroUnitario(ctx, acao.recurso, {
                id: acao.registroId,
                externalId: acao.externalId,
              });
              sucesso = r.ok;
              if (!r.ok) erroTexto = sanitizarErroWebhookErp(r.codigoErro ?? 'FALHA_SINCRONIZACAO_UNITARIA');
            } else {
              const r = await sincronizarRecursoDelta(ctx, acao.recurso, { forcar: true });
              sucesso = r.status === 'sincronizado';
              if (!sucesso) erroTexto = sanitizarErroWebhookErp(r.codigoErro ?? r.status.toUpperCase());
            }
            break;

          case 'sincronizar_condicoes':
            for (const rec of acao.recursos) {
              const r = await sincronizarRecursoDelta(ctx, rec, { forcar: true });
              if (r.status !== 'sincronizado') {
                sucesso = false;
                erroTexto = sanitizarErroWebhookErp(r.codigoErro ?? r.status.toUpperCase());
                break;
              }
            }
            break;

          case 'sincronizar_pedido_retorno':
            if (acao.pedidoUuid) {
              const r = await consultarRetornoPedido(ctx, {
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
            if (acao.clienteUuid) {
              const r = await consultarRetornoPreCadastro(ctx, {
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

      await ctx.comTenant(async (db) => {
        await db.query(
          `update integracao.webhook_recebido
              set status = $3, processado_em = $4::timestamptz, erro = $5
            where tenant_id = $1 and id = $2`,
          [ctx.tenantId, wh.id, sucesso ? 'concluido' : 'falhou', agoraIso, sucesso ? null : erroTexto],
        );
      });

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
    const pendentes = await ctx.comTenant(async (db) => {
      const { rows } = await db.query<{ pedido_uuid: string; payload: PedidoParaErp; tentativas: number }>(
        `select pedido_uuid, payload, tentativas
           from integracao.pedido_fila_erp
          where tenant_id = $1 and deleted_at is null and retencao_codigo is null and payload is not null
            and estado = 'pendente'
          order by aprovado_em asc, pedido_uuid asc
          limit $2
          for update skip locked`,
        [ctx.tenantId, limite],
      );
      return rows;
    });

    const porta = obterPorta();
    let enviados = 0;
    let integradosImediatos = 0;
    let rejeitados = 0;
    let errosTransitorios = 0;
    let pausouConexao = false;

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
          if (res.json && typeof res.json === 'object' && !Array.isArray(res.json)) {
            const ret = traduzirRetornoPedidoRestParaHub(item.pedido_uuid, res.json as Record<string, unknown>, agoraIso);
            if (ret) {
              const aplicado = await aplicarRetornoPedidoNoMotor(db, tx, ctx.tenantId, conector.id, ret);
              if (aplicado.status === 'aplicado') integradosImediatos += 1;
            }
          }
        });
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
        await ctx.comTenant(async (db, tx) => {
          const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
          await db.query(
            `update integracao.pedido_fila_erp
                set estado = 'enviado', enviado_em = $3::timestamptz, tentativas = tentativas + 1, conector_id = $4
              where tenant_id = $1 and pedido_uuid = $2 and estado = 'pendente'`,
            [ctx.tenantId, item.pedido_uuid, agoraIso, conector.id],
          );
          await aplicarRetornoPedidoNoMotor(db, tx, ctx.tenantId, conector.id, {
            versao_contrato: VERSAO_CONTRATO,
            pedido_uuid: item.pedido_uuid,
            status: 'rejeitado_erp',
            motivo: `${falha.codigo}: ${falha.mensagem}`.slice(0, 500),
            ocorrido_em: agoraIso,
          } as RetornoErp);
        });
        rejeitados += 1;
        continue;
      }

      errosTransitorios += 1;
      await ctx.comTenant(async (db) => {
        await db.query(
          `update integracao.pedido_fila_erp set tentativas = tentativas + 1 where tenant_id = $1 and pedido_uuid = $2`,
          [ctx.tenantId, item.pedido_uuid],
        );
      });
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
    const pendentes = await ctx.comTenant(async (db) => {
      const { rows } = await db.query<{ pedido_uuid: string; cancelamento_motivo: string | null }>(
        `select pedido_uuid, cancelamento_motivo
           from integracao.pedido_fila_erp
          where tenant_id = $1 and deleted_at is null and estado <> 'cancelado' and cancelamento_estado = 'pendente'
          order by cancelamento_solicitado_em asc, pedido_uuid asc
          limit $2
          for update skip locked`,
        [ctx.tenantId, limite],
      );
      return rows;
    });

    const porta = obterPorta();
    let enviados = 0;
    let recusados = 0;
    let errosTransitorios = 0;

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
        await ctx.comTenant(async (db, tx) => {
          const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
          await db.query(
            `update integracao.pedido_fila_erp
                set cancelamento_estado = 'enviado', cancelamento_enviado_em = $3::timestamptz, cancelamento_tentativas = cancelamento_tentativas + 1
              where tenant_id = $1 and pedido_uuid = $2`,
            [ctx.tenantId, item.pedido_uuid, agoraIso],
          );
          await aplicarRetornoPedidoNoMotor(db, tx, ctx.tenantId, conector.id, {
            versao_contrato: VERSAO_CONTRATO,
            pedido_uuid: item.pedido_uuid,
            status: 'cancelado',
            motivo: item.cancelamento_motivo ?? undefined,
            ocorrido_em: agoraIso,
          } as RetornoErp);
        });
        enviados += 1;
        continue;
      }

      const falha = classificarErroHttpErp({ status: res.status, codigoErp: res.codigoErroErp, codigoRede: res.codigoErroRede });
      if (falha.acao === 'pausar_conexao') {
        await pausarConexaoPorAuth(ctx, conexao.id, 'pedidos', falha.codigo, falha.mensagem, agoraIso);
        break;
      }
      if (falha.acao === 'rejeitar_sem_retry') {
        await ctx.comTenant(async (db, tx) => {
          const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
          await db.query(
            `update integracao.pedido_fila_erp
                set cancelamento_estado = 'enviado', cancelamento_enviado_em = $3::timestamptz, cancelamento_tentativas = cancelamento_tentativas + 1
              where tenant_id = $1 and pedido_uuid = $2`,
            [ctx.tenantId, item.pedido_uuid, agoraIso],
          );
          await aplicarRetornoPedidoNoMotor(db, tx, ctx.tenantId, conector.id, {
            versao_contrato: VERSAO_CONTRATO,
            pedido_uuid: item.pedido_uuid,
            status: 'cancelamento_recusado',
            motivo: `${falha.codigo}: ${falha.mensagem}`.slice(0, 300),
            ocorrido_em: agoraIso,
          } as RetornoErp);
        });
        recusados += 1;
        continue;
      }
      errosTransitorios += 1;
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
    const pendentes = await ctx.comTenant(async (db) => {
      const { rows } = await db.query<{ cliente_uuid: string; payload: ClienteParaErp; revisao: number }>(
        `select cliente_uuid, payload, revisao
           from integracao.cliente_fila_erp
          where tenant_id = $1 and deleted_at is null and estado = 'pendente'
          order by recebido_em asc, cliente_uuid asc
          limit $2
          for update skip locked`,
        [ctx.tenantId, limite],
      );
      return rows;
    });

    const porta = obterPorta();
    let enviados = 0;
    let decididosImediatos = 0;
    let rejeitados = 0;
    let errosTransitorios = 0;
    let pausouConexao = false;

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
          if (res.json && typeof res.json === 'object' && !Array.isArray(res.json)) {
            const ret = traduzirRetornoPreCadastroRestParaHub(item.cliente_uuid, res.json as Record<string, unknown>, agoraIso);
            if (ret) {
              const aplicado = await aplicarRetornoPreCadastroNoMotor(db, tx, ctx.tenantId, conector.id, ret);
              if (aplicado.status === 'aplicado') decididosImediatos += 1;
            }
          }
        });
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
        await ctx.comTenant(async (db, tx) => {
          const conector = await garantirConectorConsumidorErp(db, ctx.tenantId);
          await db.query(
            `update integracao.cliente_fila_erp
                set estado = 'enviado', enviado_em = $3::timestamptz, tentativas = tentativas + 1, conector_id = $4
              where tenant_id = $1 and cliente_uuid = $2 and estado = 'pendente'`,
            [ctx.tenantId, item.cliente_uuid, agoraIso, conector.id],
          );
          await aplicarRetornoPreCadastroNoMotor(db, tx, ctx.tenantId, conector.id, {
            versao_contrato: VERSAO_CONTRATO,
            cliente_uuid: item.cliente_uuid,
            status: 'rejeitado_erp',
            motivo: `${falha.codigo}: ${falha.mensagem}`.slice(0, 1000),
            revisao: Number(item.revisao),
            ocorrido_em: agoraIso,
          } as RetornoCliente);
        });
        rejeitados += 1;
        continue;
      }

      errosTransitorios += 1;
      await ctx.comTenant(async (db) => {
        await db.query(
          `update integracao.cliente_fila_erp set tentativas = tentativas + 1 where tenant_id = $1 and cliente_uuid = $2`,
          [ctx.tenantId, item.cliente_uuid],
        );
      });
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
