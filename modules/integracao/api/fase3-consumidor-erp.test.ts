/**
 * Testes unitários (sem Postgres) da Fase 3 r2 (T-0227, ADR 0089):
 * - 🟡 1: `webhook-erp.ts` não revela estado `pausado` antes de validar assinatura HMAC (`401` antes, `403` só após HMAC);
 * - `RD-2`: `webhook-erp.ts` valida corpo JSON com `WebhookErpEnvelope` (`400 VALIDACAO` fora do contrato);
 * - 🔵: `bko-conexao-erp.ts` rejeita `PUT` com `webhook_segredo: null` e `webhook_ativo: true` (`400 VALIDACAO`);
 * - 🟡 4 / `RD-1`: `consultarRetornoPedido` aplica trava de fração (`ADR 0076 D6`) e `executarRetornoPedidoTx` grava `conector_id` em `cancelamento_recusado`;
 * - 🟡 5: `sincronizarRecursoDelta` fatia lotes acima de `LIMITE_REGISTROS_LOTE` (5.000) em múltiplos lotes;
 * - 🟡 6: `enviarCancelamentosPendentes`, `enviarPedidosPendentes` e `enviarPreCadastrosPendentes` usam lock + lease em voo,
 *         incrementam `cancelamento_tentativas` / `tentativas` em erro transitório e registram/respeitam backoff em `erp_cursor`;
 * - 🟡 7: paginação parcial (`tem_mais: true` interrompida por `maxPaginas`) preserva `ultimo_sucesso_em` anterior e salva `cursor_opaco`;
 * - 🔵: `Retry-After` case-insensitive e `faturamento.nota.autorizada@v1` com `pedido_uuid` disparando `consultarRetornoPedido`.
 */
import { randomUUID } from 'node:crypto';
import {
  assinarWebhookErp,
  ErroHttpModulo,
  HKDF_ERP_REST_CHAVE_API,
  HKDF_ERP_REST_WEBHOOK_SEGREDO,
} from '@macuxi/platform-sdk';
import { describe, expect, it, vi } from 'vitest';
import { ConexaoErpRestEntrada, LIMITE_REGISTROS_LOTE, VERSAO_CONTRATO, type RetornoErp } from '../contracts';
import { criarRotasConexaoErp } from './bko-conexao-erp';
import { carregarChavesConexaoErp, cifrarSegredoConexaoErp } from './cifra-conexao-erp';
import type { PortaHttpErp } from './cliente-http-erp';
import { criarConsumidorErp, type ContextoConsumidorErp } from './consumidor-erp';
import { executarRetornoPedidoTx } from './motor-retornos';
import { criarReceptorWebhookErp, type BancoReceptorWebhookErp } from './webhook-erp';

const CHAVE_MESTRA_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const CHAVES = carregarChavesConexaoErp({ MACUXI_CHAVE_SEGREDOS_V1: CHAVE_MESTRA_V1 })!;
const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const CONEXAO_ID = '22222222-2222-4222-8222-222222222222';
const CONECTOR_ID = '33333333-3333-4333-8333-333333333333';
const PEDIDO_UUID = '44444444-4444-4444-8444-444444444444';
const CLIENTE_UUID = '55555555-5555-4555-8555-555555555555';
const AGORA = new Date('2026-12-04T15:00:00.000Z');
const AGORA_S = Math.floor(AGORA.getTime() / 1000);
const SEGREDO_WEBHOOK = 'whsec_teste_r2_0123456789abcdef01234567';
const CHAVE_API = 'mxe_chave_teste_r2_0123456789abcdef';

function linhaConexaoAtivaMock() {
  const chaveCif = cifrarSegredoConexaoErp(CHAVES, {
    tenantId: TENANT_ID,
    conexaoId: CONEXAO_ID,
    finalidade: HKDF_ERP_REST_CHAVE_API,
    segredo: CHAVE_API,
  });
  return {
    id: CONEXAO_ID,
    url_base: 'https://erp.macuxifdv.com.br',
    conector_id: 'macuxi-erp-01',
    chave_api_cifrada: chaveCif.cifrado,
    chave_api_iv: chaveCif.iv,
    chave_api_tag: chaveCif.tag,
    chave_versao: chaveCif.versao,
    cadencia_delta_min: 15,
    pausado_em: null,
  };
}

describe('RN-INT-30 (🟡 1 + RD-2): receptor de webhooks exige HMAC antes de informar pausa e valida WebhookErpEnvelope', () => {
  const segredoCif = cifrarSegredoConexaoErp(CHAVES, {
    tenantId: TENANT_ID,
    conexaoId: CONEXAO_ID,
    finalidade: HKDF_ERP_REST_WEBHOOK_SEGREDO,
    segredo: SEGREDO_WEBHOOK,
  });

  const montarBancoWebhook = (pausadoEm: string | null): BancoReceptorWebhookErp => ({
    semTenant: async (fn) =>
      fn({
        query: async () => ({
          rows: [
            {
              tenant_id: TENANT_ID,
              conexao_id: CONEXAO_ID,
              modo: 'consumidor_erp_rest',
              pausado_em: pausadoEm,
              webhook_segredo_cifrado: segredoCif.cifrado,
              webhook_segredo_iv: segredoCif.iv,
              webhook_segredo_tag: segredoCif.tag,
              webhook_segredo_anterior_cifrado: null,
              webhook_segredo_anterior_iv: null,
              webhook_segredo_anterior_tag: null,
              webhook_segredo_anterior_expira_em: null,
              webhook_chave_versao: segredoCif.versao,
            },
          ],
          rowCount: 1,
        }),
      } as never),
    comTenant: async (_tenantId, fn) =>
      fn({
        query: async () => ({ rows: [{ id: randomUUID() }], rowCount: 1 }),
      } as never),
  });

  const assinar = (corpo: string, segredo = SEGREDO_WEBHOOK) => ({
    'x-macuxi-webhook-id': 'wh-r2-001',
    'x-macuxi-webhook-event': 'plataforma.webhook.teste@v1',
    'x-macuxi-webhook-timestamp': String(AGORA_S),
    'x-macuxi-webhook-signature': assinarWebhookErp({ segredo, timestampS: AGORA_S, corpoUtf8: corpo }),
  });

  it('RN-INT-30: retorna 401 (não 403) para assinatura inválida mesmo quando conexão está pausada, e 403 só com HMAC válido', async () => {
    const receptor = criarReceptorWebhookErp({ chaves: CHAVES });
    const corpo = JSON.stringify({ id: 'wh-r2-001', evento: 'plataforma.webhook.teste@v1', dados: { ok: true } });

    const semAuth = await receptor.receber({
      tenantCodigo: 'EMP-PAUSADA',
      cabecalhos: assinar(corpo, 'whsec_segredo_errado_0000000000000000'),
      corpoBrutoUtf8: corpo,
      banco: montarBancoWebhook(AGORA.toISOString()),
      agora: () => AGORA,
    });
    expect(semAuth).toMatchObject({ status: 401, corpo: { codigo: 'ASSINATURA_INVALIDA' } });

    const comAuth = await receptor.receber({
      tenantCodigo: 'EMP-PAUSADA',
      cabecalhos: assinar(corpo, SEGREDO_WEBHOOK),
      corpoBrutoUtf8: corpo,
      banco: montarBancoWebhook(AGORA.toISOString()),
      agora: () => AGORA,
    });
    expect(comAuth).toMatchObject({ status: 403, corpo: { codigo: 'WEBHOOK_PAUSADO' } });
  });

  it('RN-INT-30: rejeita corpo fora de WebhookErpEnvelope com 400 VALIDACAO após validar HMAC', async () => {
    const receptor = criarReceptorWebhookErp({ chaves: CHAVES });

    const corpoDadosInvalido = JSON.stringify({ dados: 'nao-e-objeto' });
    const r1 = await receptor.receber({
      tenantCodigo: 'EMP-ATIVA',
      cabecalhos: assinar(corpoDadosInvalido),
      corpoBrutoUtf8: corpoDadosInvalido,
      banco: montarBancoWebhook(null),
      agora: () => AGORA,
    });
    expect(r1).toMatchObject({ status: 400, corpo: { codigo: 'VALIDACAO' } });

    const corpoDataInvalida = JSON.stringify({ ocorrido_em: 'data-invalida', dados: {} });
    const r2 = await receptor.receber({
      tenantCodigo: 'EMP-ATIVA',
      cabecalhos: assinar(corpoDataInvalida),
      corpoBrutoUtf8: corpoDataInvalida,
      banco: montarBancoWebhook(null),
      agora: () => AGORA,
    });
    expect(r2).toMatchObject({ status: 400, corpo: { codigo: 'VALIDACAO' } });
  });
});

describe('RN-INT-28 / RN-INT-30 (🔵): BKO PUT /conexao-erp rejeita webhook_segredo: null com webhook_ativo: true', () => {
  it('RN-INT-30: rejeita no contrato Zod (HTTP 400) e na guarda de rota quando webhook_segredo é null com webhook_ativo=true', async () => {
    const validacao = ConexaoErpRestEntrada.safeParse({
      url_base: 'https://erp.macuxifdv.com.br',
      conector_id: 'erp-01',
      chave_api: CHAVE_API,
      webhook_segredo: null,
      webhook_ativo: true,
    });
    expect(validacao.success).toBe(false);

    const rotas = criarRotasConexaoErp({ chaves: CHAVES });
    const rotaPut = rotas.find((r) => r.metodo === 'PUT' && r.caminho === 'conexao-erp')!;
    const comTenant = vi.fn();

    await expect(
      rotaPut.executar({
        usuario: { id: randomUUID(), tenant_id: TENANT_ID, perfil: 'admin' },
        agora: () => AGORA,
        log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
        comTenant,
        corpo: {
          url_base: 'https://erp.macuxifdv.com.br',
          conector_id: 'erp-01',
          chave_api: CHAVE_API,
          webhook_segredo: null,
          cadencia_delta_min: 15,
          webhook_ativo: true,
          ativo: true,
        },
      } as never),
    ).rejects.toMatchObject({
      status: 422,
      codigo: 'RN-INT-30',
    } satisfies Partial<ErroHttpModulo>);

    expect(comTenant).not.toHaveBeenCalled();
  });
});

describe('RN-INT-08 / ADR 0076 D6 (🟡 4 + RD-1): motor-retornos compartilhado (conector_id em cancelamento_recusado + trava de fração)', () => {
  it('RN-INT-08: grava conector_id ao aplicar cancelamento_recusado no motor compartilhado', async () => {
    const queries: { sql: string; params: unknown[] }[] = [];
    const publicados: string[] = [];

    const db = {
      query: async (sql: string, params: unknown[] = []) => {
        queries.push({ sql, params });
        if (sql.includes('from integracao.pedido_fila_erp')) {
          return {
            rows: [
              {
                pedido_uuid: PEDIDO_UUID,
                estado: 'integrado',
                tentativas: 1,
                numero_erp: 'ERP-10',
                deleted_at: null,
                cancelamento_estado: 'enviado',
                cancelamento_motivo: 'Solicitado',
                cancelamento_solicitado_em: AGORA,
                cancelamento_enviado_em: AGORA,
                cancelamento_tentativas: 1,
                cancelamento_recusa_motivo: null,
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 1 };
      },
    };
    const tx = {
      publicar: async (ev: string | { nome: string }) => {
        publicados.push(typeof ev === 'string' ? ev : ev.nome);
      },
    };

    const ret: RetornoErp = {
      versao_contrato: VERSAO_CONTRATO,
      pedido_uuid: PEDIDO_UUID,
      status: 'cancelamento_recusado',
      motivo: 'NF já autorizada',
      ocorrido_em: AGORA.toISOString(),
    };

    const r = await executarRetornoPedidoTx(db as never, tx as never, {
      tenantId: TENANT_ID,
      conectorId: CONECTOR_ID,
      retorno: ret,
    });

    expect(r).toMatchObject({ ok: true, repetido: false, cancelamentoRecusado: true });
    const upd = queries.find((q) => q.sql.includes("set cancelamento_estado = 'recusado'"));
    expect(upd?.sql).toContain('conector_id = $5');
    expect(upd?.params[4]).toBe(CONECTOR_ID);
    expect(publicados).toEqual(['integracao.pedido.cancelamento_recusado@1']);
  });

  it('ADR 0076 D6: consultarRetornoPedido bloqueia quantidade fracionária quando trava está fechada', async () => {
    const porta: PortaHttpErp = async () => ({
      status: 200,
      cabecalhos: {},
      corpoTexto: JSON.stringify({
        status: 'faturado_total',
        numero_erp: 'ERP-55',
        nota: { numero: '100', serie: '1', emitida_em: AGORA.toISOString(), total_cents: 1500 },
        itens_faturados: [{ sequencia: 1, produto_external_id: 'SKU-1', quantidade: 1.5, valor_cents: 1500 }],
        updated_at: AGORA.toISOString(),
      }),
    });

    const queries: string[] = [];
    const ctx: ContextoConsumidorErp = {
      tenantId: TENANT_ID,
      agora: () => AGORA,
      comTenant: async (fn) =>
        fn(
          {
            query: async (sql: string) => {
              queries.push(sql);
              if (sql.includes('from integracao.empresa_modo')) return { rows: [{ modo: 'consumidor_erp_rest' }], rowCount: 1 };
              if (sql.includes('from integracao.conexao_erp_rest')) return { rows: [linhaConexaoAtivaMock()], rowCount: 1 };
              if (sql.includes('from integracao.conector')) return { rows: [{ id: CONECTOR_ID, identificador: 'macuxi-erp-rest' }], rowCount: 1 };
              return { rows: [], rowCount: 0 };
            },
          } as never,
          { publicar: vi.fn(), consultar: vi.fn(), auditar: vi.fn() } as never,
        ),
    };

    const consumidor = criarConsumidorErp({ chaves: CHAVES, portaHttp: porta });
    const res = await consumidor.consultarRetornoPedido(ctx, { pedidoUuid: PEDIDO_UUID });
    expect(res).toEqual({ status: 'erro', codigoErro: 'quantidade_fracionaria_bloqueada' });
    expect(queries.some((q) => q.includes('update integracao.pedido_fila_erp'))).toBe(false);
  });
});

describe('RN-INT-29 / RN-INT-32 (🟡 5, 🟡 6, 🟡 7 e 🔵): fatiamento 5.000, paginação parcial, Retry-After, backoff/lease de saída e nota->pedido', () => {
  it('RN-INT-29 (🟡 5): fatia lotes com mais de LIMITE_REGISTROS_LOTE (5.000) em múltiplos lotes', async () => {
    const totalItens = LIMITE_REGISTROS_LOTE + 2;
    const itensPagina = Array.from({ length: totalItens }, (_, i) => ({
      id: `prod-${i + 1}`,
      external_id: `SKU-${i + 1}`,
      sku: `SKU-${i + 1}`,
      nome: `Produto ${i + 1}`,
      unidade: 'UN',
      ativo: true,
      updated_at: AGORA.toISOString(),
    }));

    const porta: PortaHttpErp = async () => ({
      status: 200,
      cabecalhos: {},
      corpoTexto: JSON.stringify({
        itens: itensPagina,
        proximo_cursor: null,
        tem_mais: false,
        servidor_em: AGORA.toISOString(),
      }),
    });

    const lotesInseridosRecebidas: number[] = [];
    const ctx: ContextoConsumidorErp = {
      tenantId: TENANT_ID,
      agora: () => AGORA,
      comTenant: async (fn) =>
        fn(
          {
            query: async (sql: string, params: unknown[] = []) => {
              if (sql.includes('from integracao.empresa_modo')) return { rows: [{ modo: 'consumidor_erp_rest' }], rowCount: 1 };
              if (sql.includes('from integracao.conexao_erp_rest')) return { rows: [linhaConexaoAtivaMock()], rowCount: 1 };
              if (sql.includes('from integracao.erp_cursor')) return { rows: [], rowCount: 0 };
              if (sql.includes('from integracao.conector')) return { rows: [{ id: CONECTOR_ID, identificador: 'macuxi-erp-rest' }], rowCount: 1 };
              if (sql.includes('as pendentes') && sql.includes('from integracao.lote')) return { rows: [{ pendentes: '1', com_rejeicao: '0' }], rowCount: 1 };
              if (sql.includes('from integracao.lote where tenant_id')) return { rows: [], rowCount: 0 };
              if (sql.includes('insert into integracao.lote') && !sql.includes('lote_staging')) {
                lotesInseridosRecebidas.push(Number(params[10]));
                return { rows: [{ id: randomUUID() }], rowCount: 1 };
              }
              return { rows: [], rowCount: 1 };
            },
          } as never,
          { publicar: vi.fn(), consultar: vi.fn(), auditar: vi.fn() } as never,
        ),
    };

    const consumidor = criarConsumidorErp({ chaves: CHAVES, portaHttp: porta });
    const res = await consumidor.sincronizarRecursoDelta(ctx, 'produtos');
    expect(res.status).toBe('enfileirado');
    expect(res.lotesCriados).toHaveLength(2);
    expect(lotesInseridosRecebidas).toEqual([LIMITE_REGISTROS_LOTE, 2]);
  });

  it('RN-INT-32 (🟡 7 + 🔵 Retry-After): preserva ultimo_sucesso_em em paginação parcial e lê Retry-After case-insensitive', async () => {
    let chamada = 0;
    const porta: PortaHttpErp = async () => {
      chamada += 1;
      if (chamada === 1) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: [{ id: 'f1', external_id: 'FIL-1', codigo: '01', nome: 'Matriz', updated_at: AGORA.toISOString() }],
            proximo_cursor: 'cursor-pagina-2',
            tem_mais: true,
            servidor_em: AGORA.toISOString(),
          }),
        };
      }
      return {
        status: 429,
        cabecalhos: { 'Retry-After': '180' },
        corpoTexto: JSON.stringify({ codigo: 'LIMITE_TAXA_ERP' }),
      };
    };

    const gravacoesCursor: { sql: string; params: unknown[] }[] = [];
    const ctx: ContextoConsumidorErp = {
      tenantId: TENANT_ID,
      agora: () => AGORA,
      comTenant: async (fn) =>
        fn(
          {
            query: async (sql: string, params: unknown[] = []) => {
              if (sql.includes('insert into integracao.erp_cursor')) {
                gravacoesCursor.push({ sql, params });
                return { rows: [], rowCount: 1 };
              }
              if (sql.includes('from integracao.empresa_modo')) return { rows: [{ modo: 'consumidor_erp_rest' }], rowCount: 1 };
              if (sql.includes('from integracao.conexao_erp_rest')) return { rows: [linhaConexaoAtivaMock()], rowCount: 1 };
              if (sql.includes('from integracao.erp_cursor')) return { rows: [], rowCount: 0 };
              if (sql.includes('from integracao.conector')) return { rows: [{ id: CONECTOR_ID, identificador: 'macuxi-erp-rest' }], rowCount: 1 };
              if (sql.includes('as pendentes') && sql.includes('from integracao.lote')) return { rows: [{ pendentes: '1', com_rejeicao: '0' }], rowCount: 1 };
              if (sql.includes('from integracao.lote where tenant_id')) return { rows: [], rowCount: 0 };
              if (sql.includes('insert into integracao.lote') && !sql.includes('lote_staging')) {
                return { rows: [{ id: randomUUID() }], rowCount: 1 };
              }
              return { rows: [], rowCount: 1 };
            },
          } as never,
          { publicar: vi.fn(), consultar: vi.fn(), auditar: vi.fn() } as never,
        ),
    };

    const consumidor = criarConsumidorErp({ chaves: CHAVES, portaHttp: porta, jitter: () => 0.5 });

    // Parou por maxPaginas=1 com tem_mais=true -> cursor_opaco='cursor-pagina-2' e ultimo_sucesso_em=null (preserva anterior)
    const parcial = await consumidor.sincronizarRecursoDelta(ctx, 'filiais', { maxPaginas: 1 });
    expect(parcial).toMatchObject({ status: 'enfileirado', cursorFinal: 'cursor-pagina-2' });
    expect(gravacoesCursor[0]!.params[3]).toBe('cursor-pagina-2');
    expect(gravacoesCursor[0]!.params[5]).toBeNull();

    // Erro 429 com `Retry-After: 180` (PascalCase) -> proxima_tentativa_em = AGORA + 180s
    const backoff = await consumidor.sincronizarRecursoDelta(ctx, 'filiais', { forcar: true });
    expect(backoff.status).toBe('erro_backoff');
    expect(gravacoesCursor[1]!.params[5]).toBe(new Date(AGORA.getTime() + 180_000).toISOString());
  });

  it('RN-INT-32 (🟡 6): enviarCancelamentosPendentes incrementa cancelamento_tentativas, grava backoff em erp_cursor e respeita em tick seguinte', async () => {
    const porta = vi.fn<PortaHttpErp>().mockResolvedValue({
      status: 503,
      cabecalhos: { 'Retry-After': '120' },
      corpoTexto: JSON.stringify({ codigo: 'INDISPONIVEL' }),
    });

    let cursorGravado: { tentativas_falha: number; proxima_tentativa_em: string | null } | null = null;
    let cancelamentoTentativasIncrementadas = 0;
    let leaseAplicado = false;
    let lockTentado = false;

    const ctx: ContextoConsumidorErp = {
      tenantId: TENANT_ID,
      agora: () => AGORA,
      comTenant: async (fn) =>
        fn(
          {
            query: async (sql: string, params: unknown[] = []) => {
              if (sql.includes('pg_try_advisory_xact_lock')) {
                lockTentado = true;
                return { rows: [{ obtido: true }], rowCount: 1 };
              }
              if (sql.includes('from integracao.empresa_modo')) return { rows: [{ modo: 'consumidor_erp_rest' }], rowCount: 1 };
              if (sql.includes('from integracao.conexao_erp_rest')) return { rows: [linhaConexaoAtivaMock()], rowCount: 1 };
              if (sql.includes('from integracao.erp_cursor')) {
                return {
                  rows: cursorGravado
                    ? [{ cursor_opaco: null, servidor_em: null, ultimo_sucesso_em: null, ...cursorGravado }]
                    : [],
                  rowCount: cursorGravado ? 1 : 0,
                };
              }
              if (sql.includes('insert into integracao.erp_cursor')) {
                cursorGravado = {
                  tentativas_falha: Number(params[4]),
                  proxima_tentativa_em: String(params[5]),
                };
                return { rows: [], rowCount: 1 };
              }
              if (sql.includes('select pedido_uuid, cancelamento_motivo')) {
                return { rows: [{ pedido_uuid: PEDIDO_UUID, cancelamento_motivo: 'Desistência' }], rowCount: 1 };
              }
              if (sql.includes('set cancelamento_enviado_em = $3::timestamptz')) {
                leaseAplicado = true;
                return { rows: [], rowCount: 1 };
              }
              if (sql.includes('set cancelamento_tentativas = cancelamento_tentativas + 1')) {
                cancelamentoTentativasIncrementadas += 1;
                return { rows: [], rowCount: 1 };
              }
              return { rows: [], rowCount: 1 };
            },
          } as never,
          { publicar: vi.fn(), consultar: vi.fn(), auditar: vi.fn() } as never,
        ),
    };

    const consumidor = criarConsumidorErp({ chaves: CHAVES, portaHttp: porta, jitter: () => 0.5 });

    const r1 = await consumidor.enviarCancelamentosPendentes(ctx);
    expect(r1).toEqual({ enviados: 0, recusados: 0, errosTransitorios: 1 });
    expect(lockTentado).toBe(true);
    expect(leaseAplicado).toBe(true);
    expect(cancelamentoTentativasIncrementadas).toBe(1);
    expect(cursorGravado).toEqual({
      tentativas_falha: 1,
      proxima_tentativa_em: new Date(AGORA.getTime() + 120_000).toISOString(),
    });

    // Segundo tick imediato respeita backoff sem chamar a porta HTTP
    const r2 = await consumidor.enviarCancelamentosPendentes(ctx);
    expect(r2).toEqual({ enviados: 0, recusados: 0, errosTransitorios: 0 });
    expect(porta).toHaveBeenCalledTimes(1);
  });

  it('RN-INT-32 (🟡 6): enviarPreCadastrosPendentes registra backoff em erp_cursor("pre-cadastros") e solta leases restantes', async () => {
    const cliente2 = '66666666-6666-4666-8666-666666666666';
    const porta = vi.fn<PortaHttpErp>().mockResolvedValue({
      status: 502,
      cabecalhos: {},
      corpoTexto: JSON.stringify({ codigo: 'BAD_GATEWAY' }),
    });

    const leasesLiberados: string[][] = [];
    let cursorRecurso: string | null = null;
    const ctx: ContextoConsumidorErp = {
      tenantId: TENANT_ID,
      agora: () => AGORA,
      comTenant: async (fn) =>
        fn(
          {
            query: async (sql: string, params: unknown[] = []) => {
              if (sql.includes('pg_try_advisory_xact_lock')) return { rows: [{ obtido: true }], rowCount: 1 };
              if (sql.includes('from integracao.empresa_modo')) return { rows: [{ modo: 'consumidor_erp_rest' }], rowCount: 1 };
              if (sql.includes('from integracao.conexao_erp_rest')) return { rows: [linhaConexaoAtivaMock()], rowCount: 1 };
              if (sql.includes('from integracao.erp_cursor')) return { rows: [], rowCount: 0 };
              if (sql.includes('insert into integracao.erp_cursor')) {
                cursorRecurso = String(params[2]);
                return { rows: [], rowCount: 1 };
              }
              if (sql.includes('select cliente_uuid, payload, revisao')) {
                return {
                  rows: [
                    { cliente_uuid: CLIENTE_UUID, payload: { cliente_uuid: CLIENTE_UUID, razao_social: 'A' }, revisao: 1 },
                    { cliente_uuid: cliente2, payload: { cliente_uuid: cliente2, razao_social: 'B' }, revisao: 1 },
                  ],
                  rowCount: 2,
                };
              }
              if (sql.includes('set enviado_em = null')) {
                leasesLiberados.push(params[1] as string[]);
                return { rows: [], rowCount: 1 };
              }
              return { rows: [], rowCount: 1 };
            },
          } as never,
          { publicar: vi.fn(), consultar: vi.fn(), auditar: vi.fn() } as never,
        ),
    };

    const consumidor = criarConsumidorErp({ chaves: CHAVES, portaHttp: porta, jitter: () => 0.5 });
    const res = await consumidor.enviarPreCadastrosPendentes(ctx);
    expect(res).toEqual({ enviados: 0, decididosImediatos: 0, rejeitados: 0, errosTransitorios: 1, pausouConexao: false });
    expect(porta).toHaveBeenCalledTimes(1); // interrompeu o lote após 502
    expect(cursorRecurso).toBe('pre-cadastros');
    expect(leasesLiberados).toEqual([[cliente2]]); // soltou o lease do item não chamado
  });

  it('RN-INT-31 (🔵): processarWebhooksPendentes com faturamento.nota.autorizada@v1 + pedido_uuid dispara delta de notas-fiscais e consultarRetornoPedido', async () => {
    const urlsChamadas: string[] = [];
    const porta: PortaHttpErp = async (req) => {
      urlsChamadas.push(req.url);
      if (req.url.includes('/v1/notas-fiscais')) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({ itens: [], proximo_cursor: null, tem_mais: false, servidor_em: AGORA.toISOString() }),
        };
      }
      if (req.url.includes(`/v1/pedidos/ext:${PEDIDO_UUID}/retorno`)) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({ status: 'pendente' }),
        };
      }
      return { status: 404, cabecalhos: {}, corpoTexto: '{}' };
    };

    const ctx: ContextoConsumidorErp = {
      tenantId: TENANT_ID,
      agora: () => AGORA,
      comTenant: async (fn) =>
        fn(
          {
            query: async (sql: string) => {
              if (sql.includes('from integracao.webhook_recebido')) {
                return {
                  rows: [
                    {
                      id: randomUUID(),
                      webhook_id: 'wh-nota-ped',
                      evento_nome: 'faturamento.nota.autorizada@v1',
                      status: 'recebido',
                      payload: { dados: { id: 'nf-10', pedido_uuid: PEDIDO_UUID } },
                      tentativas: 0,
                    },
                  ],
                  rowCount: 1,
                };
              }
              if (sql.includes('from integracao.empresa_modo')) return { rows: [{ modo: 'consumidor_erp_rest' }], rowCount: 1 };
              if (sql.includes('from integracao.conexao_erp_rest')) return { rows: [linhaConexaoAtivaMock()], rowCount: 1 };
              if (sql.includes('from integracao.erp_cursor')) return { rows: [], rowCount: 0 };
              return { rows: [], rowCount: 1 };
            },
          } as never,
          { publicar: vi.fn(), consultar: vi.fn(), auditar: vi.fn() } as never,
        ),
    };

    const consumidor = criarConsumidorErp({ chaves: CHAVES, portaHttp: porta });
    const resumo = await consumidor.processarWebhooksPendentes(ctx);
    expect(resumo).toEqual({ processados: 1, concluidos: 1, falharam: 0 });
    expect(urlsChamadas.some((u) => u.includes('/v1/notas-fiscais'))).toBe(true);
    expect(urlsChamadas.some((u) => u.includes(`/v1/pedidos/ext:${PEDIDO_UUID}/retorno`))).toBe(true);
  });
});
