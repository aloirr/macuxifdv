/**
 * Agendador periódico do Consumidor REST do Macuxi ERP (`worker.ts`, T-0227 Fase 3B, ADR 0089 §§3.2–3.3,
 * RN-INT-28 a RN-INT-32).
 *
 * - Segue o mesmo modelo de `agendador.ts` e `laco.ts`: roda no processo do worker, sem sobreposição de ciclos,
 *   com parada limpa no `parar()` (`SIGINT`/`SIGTERM`), e nunca derruba outros tenants nem o processo se um tenant falhar;
 * - Fica inativo automaticamente quando `MACUXI_CHAVE_SEGREDOS_V*` está ausente/inválida (`carregarChavesConexaoErp === null`)
 *   ou quando o intervalo configurado (`MACUXI_CONSUMIDOR_ERP_INTERVALO_MS`) é `0`;
 * - A cada ciclo, para cada tenant ativo (`plataforma.tenants_ativos()`, papel `macuxi_worker`) que possua:
 *     1. `integracao.empresa_modo` em `consumidor_erp_rest` ou `em_virada_validacao` (`deleted_at IS NULL`),
 *     2. `integracao.conexao_erp_rest` ativa e não pausada (`ativo = true AND pausado_em IS NULL AND deleted_at IS NULL`), e
 *     3. módulo `integracao` licenciado e efetivo (`RN-CORE-02/03`),
 *   executa em sequência sob `comTenant` (`macuxi_app`, RLS):
 *     - `processarWebhooksPendentes` (drena a fila de webhooks HMAC recebidos);
 *     - `sincronizarRecursoDelta` na ordem canônica `ORDEM_DELTA_RECURSOS_ERP` (a própria função já aplica cadência >= 15 min e backoff);
 *     - `enviarPedidosPendentes`, `enviarCancelamentosPendentes` e `enviarPreCadastrosPendentes` (proteção de virada, lease e backoff).
 * - Logs: apenas `tenant_id`, `request_id`, contagens e erros sanitizados (`mensagemSegura`); nunca segredos ou payloads.
 */
import { randomUUID } from 'node:crypto';
import {
  carregarChavesConexaoErp,
  criarConsumidorErp,
  type ConsumidorErp,
  type ContextoConsumidorErp,
  type PortaHttpErp,
} from '@macuxi/integracao/api';
import {
  fusoDoTenantOuPadrao,
  modulosEfetivos,
  ORDEM_DELTA_RECURSOS_ERP,
  USUARIO_SISTEMA_ID,
  type AcessoBanco,
  type LogRota,
  type ModuloApi,
  type ModuloId,
  type RecursoAlinhadoErp,
  type UsuarioDaRequisicao,
} from '@macuxi/platform-sdk';
import type { ChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';
import { iniciarLaco } from './laco';
import { licencasDoTenantNoBanco, type LicencasTenant } from './licencas';
import { mensagemSegura } from './log-seguro';
import { registroDeConsultas, transacaoTenant } from './outbox';

/** Intervalo padrão entre ciclos do consumidor REST do Macuxi ERP (30 s; deltas respeitam internamente >= 15 min). */
export const INTERVALO_CONSUMIDOR_ERP_PADRAO_MS = 30_000;

/** Confere se as funções e tabelas mínimas (`0027` e `0123`) existem antes de ligar o laço no worker. */
export const SQL_EXISTE_CONSUMIDOR_ERP = `
  select (
    to_regprocedure('plataforma.tenants_ativos()') is not null
    and to_regclass('integracao.empresa_modo') is not null
    and to_regclass('integracao.conexao_erp_rest') is not null
  ) as ok
`;

/** Limite padrão de pré-cadastros e pedidos consultados por ciclo de polling de retornos (`2B-03`). */
export const LIMITE_POLLING_RETORNOS_PADRAO = 50;

/** Confere no escopo RLS do tenant se há modo consumidor/virada e conexão REST ativa não pausada. */
const SQL_TENANT_CONSUMIDOR_ELEGIVEL = `
  select m.modo, c.webhook_ativo
    from integracao.empresa_modo m
    join integracao.conexao_erp_rest c
      on c.tenant_id = m.tenant_id
     and c.ativo = true
     and c.pausado_em is null
     and c.deleted_at is null
   where m.tenant_id = $1
     and m.deleted_at is null
     and m.modo in ('consumidor_erp_rest', 'em_virada_validacao')
   limit 1
`;

/** Pré-cadastros já enviados ao ERP aguardando decisão (aprovação/vínculo ou recusa) quando `webhook_ativo = false`. */
const SQL_PRE_CADASTROS_AGUARDANDO_RETORNO = `
  select cliente_uuid
    from integracao.cliente_fila_erp
   where tenant_id = $1
     and deleted_at is null
     and estado = 'enviado'
   order by coalesce(enviado_em, updated_at, created_at) asc, cliente_uuid asc
   limit $2
`;

/** Pedidos enviados ao ERP em estados não terminais aguardando posição operacional, faturamento ou cancelamento. */
const SQL_PEDIDOS_AGUARDANDO_RETORNO = `
  select pedido_uuid
    from integracao.pedido_fila_erp
   where tenant_id = $1
     and deleted_at is null
     and estado in ('enviado', 'integrado', 'faturado_parcial')
   order by coalesce(ultimo_retorno_em, enviado_em, updated_at, created_at) asc, pedido_uuid asc
   limit $2
`;

const CODIGOS_PAUSA_CONEXAO = new Set([
  'HTTP_401',
  'HTTP_403',
  'IGNORADO_PAUSADO',
  'IGNORADO_MODO',
  'CONEXAO_SUBSTITUIDA',
]);

function deveInterromperPollingRetorno(codigoErro?: string): boolean {
  if (!codigoErro) return false;
  if (CODIGOS_PAUSA_CONEXAO.has(codigoErro)) return true;
  if (codigoErro === 'HTTP_429' || codigoErro.startsWith('HTTP_5')) return true;
  return codigoErro === 'TIMEOUT' || codigoErro === 'ERRO_REDE' || codigoErro.startsWith('REDE');
}

type RecursoDeltaErp = Exclude<RecursoAlinhadoErp, 'pedidos' | 'pre-cadastros' | 'enderecos'>;
const ehRecursoDelta = (r: RecursoAlinhadoErp): r is RecursoDeltaErp =>
  r !== 'pedidos' && r !== 'pre-cadastros' && r !== 'enderecos';

/** Recursos delta ativos na ordem canônica da ADR 0027 / ADR 0089 (sem `enderecos`, embutidos em `clientes` na Frente B). */
export const RECURSOS_DELTA_CONSUMIDOR_ERP: readonly RecursoDeltaErp[] = Object.freeze(
  ORDEM_DELTA_RECURSOS_ERP.filter(ehRecursoDelta),
);

const semLog: LogRota = { info: () => undefined, warn: () => undefined, error: () => undefined };

/**
 * Lê `MACUXI_CONSUMIDOR_ERP_INTERVALO_MS` (padrão `30000` ms; `0` desliga).
 * Valor inválido (não inteiro ou entre 1 e 999 ms) lança erro nomeando a variável (falha fechada).
 */
export function lerIntervaloConsumidorErpMs(env: Readonly<Record<string, string | undefined>>): number {
  const bruto = env.MACUXI_CONSUMIDOR_ERP_INTERVALO_MS?.trim();
  if (!bruto) return INTERVALO_CONSUMIDOR_ERP_PADRAO_MS;
  if (!/^\d+$/.test(bruto)) {
    throw new Error('MACUXI_CONSUMIDOR_ERP_INTERVALO_MS inválido: use 0 (desligado) ou um inteiro >= 1000 ms');
  }
  const n = Number(bruto);
  if (n === 0) return 0;
  if (n < 1000) {
    throw new Error('MACUXI_CONSUMIDOR_ERP_INTERVALO_MS abaixo de 1000 ms (use 0 para desligar)');
  }
  return n;
}

export interface OpcoesAgendadorConsumidorErp {
  /** Banco com o papel `macuxi_app` (`criarBancoApp`): sempre em `comTenant`. */
  app: AcessoBanco;
  /** Módulos instalados (licenças efetivas, `transacaoTenant` e `consultas`). */
  modulos: readonly ModuloApi[];
  /** Ids dos tenants ativos (no worker: `plataforma.tenants_ativos()` com o `macuxi_worker`). */
  tenantsAtivos: () => Promise<readonly string[]>;
  /** Licenças do tenant (padrão: `licencasDoTenantNoBanco`). */
  licencasNoTenant?: (tenantId: string) => Promise<LicencasTenant>;
  /** Fonte das variáveis `MACUXI_CHAVE_SEGREDOS_V<n>` (padrão: `() => process.env`). */
  envSegredos?: () => Readonly<Record<string, string | undefined>>;
  /** Chaves já carregadas (atalho de teste; `null` força inativo mesmo com env configurada). */
  chaves?: ChavesSegredos | null;
  /** Porta HTTP injetável (padrão: anti-SSRF em `criarConsumidorErp`). */
  portaHttp?: PortaHttpErp;
  /** Consumidor injetável em testes unitários. */
  consumidor?: ConsumidorErp;
  /** Intervalo entre ciclos em ms (padrão: `INTERVALO_CONSUMIDOR_ERP_PADRAO_MS`; `0` desliga). */
  intervaloMs?: number;
  /** Limite de itens por fila no polling de retornos quando `webhook_ativo = false` (padrão: 50). */
  limitePollingRetornos?: number;
  agora?: () => Date;
  log?: LogRota;
}

export interface ResumoCicloConsumidorErp {
  readonly semChave: boolean;
  readonly sobreposto: boolean;
  readonly tenantsVerificados: number;
  readonly tenantsElegiveis: number;
  readonly tenantsProcessados: number;
  readonly webhooksConcluidos: number;
  readonly recursosSincronizados: number;
  readonly pedidosEnviados: number;
  readonly cancelamentosEnviados: number;
  readonly preCadastrosEnviados: number;
  readonly preCadastrosRetornosAplicados: number;
  readonly pedidosRetornosAplicados: number;
  readonly falhas: number;
}

const RESUMO_BASE: ResumoCicloConsumidorErp = Object.freeze({
  semChave: false,
  sobreposto: false,
  tenantsVerificados: 0,
  tenantsElegiveis: 0,
  tenantsProcessados: 0,
  webhooksConcluidos: 0,
  recursosSincronizados: 0,
  pedidosEnviados: 0,
  cancelamentosEnviados: 0,
  preCadastrosEnviados: 0,
  preCadastrosRetornosAplicados: 0,
  pedidosRetornosAplicados: 0,
  falhas: 0,
});

export function criarAgendadorConsumidorErp(op: OpcoesAgendadorConsumidorErp) {
  const relogio = op.agora ?? (() => new Date());
  const log = op.log ?? semLog;
  const manifestos = op.modulos.map((m) => m.manifesto);
  const instalados = manifestos.map((m) => m.id);
  const consultas = registroDeConsultas(op.modulos);
  const fonteLicencas = op.licencasNoTenant ?? ((tenantId: string) => licencasDoTenantNoBanco(tenantId, op.app));
  const envSegredos = op.envSegredos ?? (() => process.env);
  const intervaloPadrao = op.intervaloMs ?? INTERVALO_CONSUMIDOR_ERP_PADRAO_MS;
  const limiteRetornos = Number.isFinite(op.limitePollingRetornos)
    ? Math.max(1, Math.trunc(op.limitePollingRetornos!))
    : LIMITE_POLLING_RETORNOS_PADRAO;

  const resolverChaves = (): ChavesSegredos | null => {
    if (op.chaves === null) return null;
    if (op.chaves !== undefined) return op.chaves;
    return carregarChavesConexaoErp(envSegredos());
  };

  let consumidorMemo: ConsumidorErp | null = op.consumidor ?? null;
  const obterConsumidor = (): ConsumidorErp =>
    (consumidorMemo ??= criarConsumidorErp({
      ...(op.chaves ? { chaves: op.chaves } : { envSegredos }),
      ...(op.portaHttp ? { portaHttp: op.portaHttp } : {}),
    }));

  let rodando = false;

  async function processarTenant(
    consumidor: ConsumidorErp,
    tenantId: string,
    l: LicencasTenant,
    efetivos: ModuloId[],
    webhookAtivo: boolean,
  ): Promise<{
    webhooksConcluidos: number;
    recursosSincronizados: number;
    pedidosEnviados: number;
    cancelamentosEnviados: number;
    preCadastrosEnviados: number;
    preCadastrosRetornosAplicados: number;
    pedidosRetornosAplicados: number;
  }> {
    const requestId = randomUUID();
    const campos = { tipo: 'consumidor_erp', tenant_id: tenantId, request_id: requestId };
    const logTenant: LogRota = {
      info: (o, msg) => log.info({ ...campos, ...o }, msg),
      warn: (o, msg) => log.warn({ ...campos, ...o }, msg),
      error: (o, msg) => log.error({ ...campos, ...o }, msg),
    };
    const fuso = fusoDoTenantOuPadrao(l.fuso);
    const parametros = (m: ModuloId) => l.parametros[m] ?? {};
    const sistema: UsuarioDaRequisicao = { id: USUARIO_SISTEMA_ID, tenant_id: tenantId, perfil: 'admin', modulos: efetivos };

    const ctx: ContextoConsumidorErp = {
      tenantId,
      agora: relogio,
      log: logTenant,
      parametros: () => ({ ...parametros('integracao') }),
      comTenant: (fn) =>
        op.app.comTenant(tenantId, (db) =>
          fn(
            db,
            transacaoTenant(db, {
              manifestos,
              modulo: 'integracao',
              tenantId,
              usuarioId: null,
              requestId,
              agora: relogio,
              usuario: sistema,
              modulosDoTenant: efetivos,
              consultas,
              parametros,
              fuso: () => fuso,
              log: logTenant,
            }),
          ),
        ),
    };

    // 1) Drena webhooks HMAC recebidos antes dos deltas periódicos
    const wh = await consumidor.processarWebhooksPendentes(ctx);

    // 2) Sincroniza recursos delta na ordem canônica (cada recurso aplica cadência >= 15 min e backoff)
    let recursosSincronizados = 0;
    let interromperTenant = false;
    for (const recurso of RECURSOS_DELTA_CONSUMIDOR_ERP) {
      const delta = await consumidor.sincronizarRecursoDelta(ctx, recurso);
      if (delta.status === 'sincronizado') {
        recursosSincronizados += 1;
      } else if (delta.status === 'erro_pausado' || delta.status === 'ignorado_pausado' || delta.status === 'ignorado_modo') {
        interromperTenant = true;
        break;
      }
    }

    // 3) Envia filas de saída (pedidos aprovados, cancelamentos e pré-cadastros)
    let pedidosEnviados = 0;
    let cancelamentosEnviados = 0;
    let preCadastrosEnviados = 0;
    if (!interromperTenant) {
      const ped = await consumidor.enviarPedidosPendentes(ctx);
      pedidosEnviados = ped.enviados;
      if (ped.pausouConexao) interromperTenant = true;
    }
    if (!interromperTenant) {
      const canc = await consumidor.enviarCancelamentosPendentes(ctx);
      cancelamentosEnviados = canc.enviados;
    }
    if (!interromperTenant) {
      const pre = await consumidor.enviarPreCadastrosPendentes(ctx);
      preCadastrosEnviados = pre.enviados;
      if (pre.pausouConexao) interromperTenant = true;
    }

    // 4) Polling de retornos quando `webhook_ativo = false` (2B-03):
    //    garante que recusas/aprovações de pré-cadastros e posições operacionais/fiscais de pedidos cheguem sem webhook.
    let preCadastrosRetornosAplicados = 0;
    let pedidosRetornosAplicados = 0;
    if (!interromperTenant && !webhookAtivo) {
      const { preCadastrosPendentes, pedidosPendentes } = await op.app.comTenant(tenantId, async (db) => {
        const preRows = (
          await db.query<{ cliente_uuid: string }>(SQL_PRE_CADASTROS_AGUARDANDO_RETORNO, [tenantId, limiteRetornos])
        ).rows;
        const pedRows = (
          await db.query<{ pedido_uuid: string }>(SQL_PEDIDOS_AGUARDANDO_RETORNO, [tenantId, limiteRetornos])
        ).rows;
        return {
          preCadastrosPendentes: preRows.map((r) => r.cliente_uuid).filter(Boolean),
          pedidosPendentes: pedRows.map((r) => r.pedido_uuid).filter(Boolean),
        };
      });

      const executarPollingRetornos = async (
        recurso: 'pre-cadastros' | 'pedidos',
        ids: readonly string[],
        campoId: 'cliente_uuid' | 'pedido_uuid',
        mensagemErro: string,
        consultar: (id: string) => Promise<{ status: string; codigoErro?: string }>,
      ): Promise<number> => {
        let aplicados = 0;
        for (const id of ids) {
          try {
            const ret = await consultar(id);
            if (ret.status === 'aplicado') {
              aplicados += 1;
            } else if (ret.status === 'erro' && deveInterromperPollingRetorno(ret.codigoErro)) {
              interromperTenant = true;
              break;
            }
          } catch (e) {
            logTenant.warn({ recurso, [campoId]: id, erro: mensagemSegura(e) }, mensagemErro);
            interromperTenant = true;
            break;
          }
        }
        return aplicados;
      };

      preCadastrosRetornosAplicados = await executarPollingRetornos(
        'pre-cadastros',
        preCadastrosPendentes,
        'cliente_uuid',
        'falha ao consultar retorno de pré-cadastro no polling',
        (clienteUuid) => consumidor.consultarRetornoPreCadastro(ctx, { clienteUuid }),
      );

      if (!interromperTenant) {
        pedidosRetornosAplicados = await executarPollingRetornos(
          'pedidos',
          pedidosPendentes,
          'pedido_uuid',
          'falha ao consultar retorno de pedido no polling',
          (pedidoUuid) => consumidor.consultarRetornoPedido(ctx, { pedidoUuid }),
        );
      }
    }

    return {
      webhooksConcluidos: wh.concluidos,
      recursosSincronizados,
      pedidosEnviados,
      cancelamentosEnviados,
      preCadastrosEnviados,
      preCadastrosRetornosAplicados,
      pedidosRetornosAplicados,
    };
  }

  /** Executa um ciclo completo para todos os tenants elegíveis. Nunca sobrepõe ciclos nem propaga falha de um tenant. */
  async function ciclo(): Promise<ResumoCicloConsumidorErp> {
    if (rodando) {
      return { ...RESUMO_BASE, sobreposto: true };
    }
    if (!resolverChaves()) {
      return { ...RESUMO_BASE, semChave: true };
    }

    rodando = true;
    const inicio = Date.now();
    let tenantsVerificados = 0;
    let tenantsElegiveis = 0;
    let tenantsProcessados = 0;
    let webhooksConcluidos = 0;
    let recursosSincronizados = 0;
    let pedidosEnviados = 0;
    let cancelamentosEnviados = 0;
    let preCadastrosEnviados = 0;
    let preCadastrosRetornosAplicados = 0;
    let pedidosRetornosAplicados = 0;
    let falhas = 0;

    try {
      const consumidor = obterConsumidor();
      const tenants = await op.tenantsAtivos();
      tenantsVerificados = tenants.length;

      for (const tenantId of tenants) {
        try {
          const elegivel = await op.app.comTenant(tenantId, async (db) => {
            const { rows } = await db.query<{ modo: string; webhook_ativo?: boolean }>(
              SQL_TENANT_CONSUMIDOR_ELEGIVEL,
              [tenantId],
            );
            return rows[0] ? { webhookAtivo: Boolean(rows[0].webhook_ativo) } : null;
          });
          if (!elegivel) continue;

          const l = await fonteLicencas(tenantId);
          const efetivos = modulosEfetivos({ manifestos, ativosNoTenant: l.ativosNoTenant, doPerfil: instalados });
          if (!efetivos.includes('integracao')) continue;

          tenantsElegiveis += 1;
          const r = await processarTenant(consumidor, tenantId, l, efetivos, elegivel.webhookAtivo);
          webhooksConcluidos += r.webhooksConcluidos;
          recursosSincronizados += r.recursosSincronizados;
          pedidosEnviados += r.pedidosEnviados;
          cancelamentosEnviados += r.cancelamentosEnviados;
          preCadastrosEnviados += r.preCadastrosEnviados;
          preCadastrosRetornosAplicados += r.preCadastrosRetornosAplicados;
          pedidosRetornosAplicados += r.pedidosRetornosAplicados;
          tenantsProcessados += 1;
        } catch (e) {
          falhas += 1;
          log.warn({ tipo: 'consumidor_erp', tenant_id: tenantId, erro: mensagemSegura(e) }, 'consumidor REST do Macuxi ERP falhou no tenant');
        }
      }

      if (
        webhooksConcluidos > 0
        || recursosSincronizados > 0
        || pedidosEnviados > 0
        || cancelamentosEnviados > 0
        || preCadastrosEnviados > 0
        || preCadastrosRetornosAplicados > 0
        || pedidosRetornosAplicados > 0
        || falhas > 0
      ) {
        log.info(
          {
            tipo: 'consumidor_erp',
            tenants_elegiveis: tenantsElegiveis,
            tenants_processados: tenantsProcessados,
            webhooks_concluidos: webhooksConcluidos,
            recursos_sincronizados: recursosSincronizados,
            pedidos_enviados: pedidosEnviados,
            cancelamentos_enviados: cancelamentosEnviados,
            pre_cadastros_enviados: preCadastrosEnviados,
            pre_cadastros_retornos_aplicados: preCadastrosRetornosAplicados,
            pedidos_retornos_aplicados: pedidosRetornosAplicados,
            falhas,
            duracao_ms: Date.now() - inicio,
          },
          'ciclo do consumidor REST do Macuxi ERP concluído',
        );
      }

      return {
        semChave: false,
        sobreposto: false,
        tenantsVerificados,
        tenantsElegiveis,
        tenantsProcessados,
        webhooksConcluidos,
        recursosSincronizados,
        pedidosEnviados,
        cancelamentosEnviados,
        preCadastrosEnviados,
        preCadastrosRetornosAplicados,
        pedidosRetornosAplicados,
        falhas,
      };
    } finally {
      rodando = false;
    }
  }

  return {
    /** Verdadeiro quando o cofre `MACUXI_CHAVE_SEGREDOS_V*` está disponível para o consumidor REST. */
    ativo: (): boolean => resolverChaves() !== null,
    ciclo,
    /**
     * Inicia o laço periódico (ciclo inicial + `intervaloMs`). Inativo quando sem `MACUXI_CHAVE_SEGREDOS_V*` ou
     * `intervaloMs <= 0`. `parar()` cancela o próximo timer e aguarda o ciclo em curso terminar limpo.
     */
    iniciar(opIniciar?: { intervaloMs?: number }): { parar(): Promise<void> } {
      const intervalo = opIniciar?.intervaloMs ?? intervaloPadrao;
      const ligado = intervalo > 0 && resolverChaves() !== null;
      return iniciarLaco({
        ciclo: async () => {
          await ciclo();
        },
        intervaloMs: intervalo > 0 ? intervalo : INTERVALO_CONSUMIDOR_ERP_PADRAO_MS,
        aoFalhar: (e) => log.error({ tipo: 'consumidor_erp', erro: mensagemSegura(e) }, 'ciclo do consumidor REST do Macuxi ERP falhou'),
        ligado,
      });
    },
  };
}

export type AgendadorConsumidorErp = ReturnType<typeof criarAgendadorConsumidorErp>;
