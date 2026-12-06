/**
 * Testes unitários da Fase 3B (T-0227, ADR 0089 §3.1/§3.3, RN-INT-28, RN-INT-30):
 * - Rota pública `POST /integracao/v1/webhooks/macuxi-erp/:tenant_codigo` em `apps/api` com preservação de raw body UTF-8 exato
 *   (espaços, indentação, ordem de chaves e acentos) para validação HMAC-SHA256;
 * - Respostas `202` (aceito/duplicado), `401` (HMAC/cabeçalhos inválidos), `404` (tenant em `hub_proprio`/inexistente),
 *   `413` (> 1 MiB), `415` (`Content-Type` fora de `application/json`) e `503` (sem `MACUXI_CHAVE_SEGREDOS_V*`);
 * - Convivência limpa com o Hub `/integracao/v1/*` e repasse de `envSegredos` (`MACUXI_CHAVE_SEGREDOS_V*`) às rotas
 *   `/v1/integracao/conexao-erp*` sem impedir o boot quando ausente;
 * - Zero vazamento de assinatura HMAC ou segredos da conexão nos logs (`opcoesLogger`).
 */
import { Writable } from 'node:stream';
import {
  carregarChavesConexaoErp,
  cifrarSegredoConexaoErp,
  type EntradaReceptorWebhookErp,
  type ReceptorWebhookErp,
} from '@macuxi/integracao/api';
import {
  assinarWebhookErp,
  HKDF_ERP_REST_WEBHOOK_SEGREDO,
  type ClienteBanco,
  type ModuloId,
  type UsuarioAutenticado,
} from '@macuxi/platform-sdk';
import pino from 'pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import type { BancoApp } from '../src/banco';
import { opcoesLogger } from '../src/config';
import { LIMITE_CORPO_WEBHOOK_ERP } from '../src/webhook-erp';

const CHAVE_MESTRA_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const CHAVES = carregarChavesConexaoErp({ MACUXI_CHAVE_SEGREDOS_V1: CHAVE_MESTRA_V1 })!;
const TENANT_ID = '0a000000-0000-4000-8000-000000000010';
const CONEXAO_ID = '0b000000-0000-4000-8000-000000000020';
const ADMIN_ID = '0c000000-0000-4000-8000-000000000030';
const SEGREDO_WH = 'whsec_teste_unit_f3b_0123456789abcdef';
const AGORA = new Date('2026-12-04T15:00:00.000Z');
const AGORA_S = Math.floor(AGORA.getTime() / 1000);

function bancoWebhookFake(op: { encontrado?: boolean; duplicado?: boolean } = {}): {
  banco: BancoApp;
  inserts: unknown[][];
} {
  const inserts: unknown[][] = [];
  const cifrado = cifrarSegredoConexaoErp(CHAVES, {
    tenantId: TENANT_ID,
    conexaoId: CONEXAO_ID,
    finalidade: HKDF_ERP_REST_WEBHOOK_SEGREDO,
    segredo: SEGREDO_WH,
  });

  const db = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes('integracao.autenticar_webhook_erp')) {
        if (op.encontrado === false) return { rows: [], rowCount: 0 };
        return {
          rows: [
            {
              tenant_id: TENANT_ID,
              conexao_id: CONEXAO_ID,
              modo: 'consumidor_erp_rest',
              pausado_em: null,
              webhook_segredo_cifrado: cifrado.cifrado,
              webhook_segredo_iv: cifrado.iv,
              webhook_segredo_tag: cifrado.tag,
              webhook_segredo_anterior_cifrado: null,
              webhook_segredo_anterior_iv: null,
              webhook_segredo_anterior_tag: null,
              webhook_segredo_anterior_expira_em: null,
              webhook_chave_versao: cifrado.versao,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('insert into integracao.webhook_recebido')) {
        inserts.push(params ?? []);
        if (op.duplicado) return { rows: [], rowCount: 0 };
        return { rows: [{ id: '0d000000-0000-4000-8000-000000000040' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }),
  } as unknown as ClienteBanco;

  const banco: BancoApp = {
    verificar: async () => undefined,
    instanteSync: async () => AGORA,
    horizonteSync: async () => AGORA,
    comTenant: async (_tenantId, fn) => fn(db),
    semTenant: async (fn) => fn(db),
  };

  return { banco, inserts };
}

function cabecalhosAssinados(corpoBruto: string, op: { segredo?: string; webhookId?: string; evento?: string; ts?: number } = {}) {
  const ts = op.ts ?? AGORA_S;
  const assinatura = assinarWebhookErp({
    segredo: op.segredo ?? SEGREDO_WH,
    timestampS: ts,
    corpoUtf8: corpoBruto,
  });
  return {
    'content-type': 'application/json; charset=utf-8',
    'x-macuxi-webhook-id': op.webhookId ?? 'wh_evt_f3b_0001',
    'x-macuxi-webhook-event': op.evento ?? 'pedido.integrado',
    'x-macuxi-webhook-timestamp': String(ts),
    'x-macuxi-webhook-signature': assinatura,
  };
}

describe('T-0227 Fase 3B: receptor POST /integracao/v1/webhooks/macuxi-erp/:tenant_codigo', () => {
  const appsAbertos: ReturnType<typeof createApp>[] = [];
  afterEach(async () => {
    while (appsAbertos.length > 0) await appsAbertos.pop()!.close();
  });

  const registrar = (app: ReturnType<typeof createApp>) => {
    appsAbertos.push(app);
    return app;
  };

  it('RN-INT-30: preserva raw body UTF-8 exato (espaços, quebras, ordem de chaves e acentos) sem re-serializar', async () => {
    const recebidos: EntradaReceptorWebhookErp[] = [];
    const receptorSpy: ReceptorWebhookErp = {
      receber: async (entrada) => {
        recebidos.push(entrada);
        return {
          status: 202,
          corpo: { aceito: true, webhook_id: 'wh_raw_1', duplicado: false, status: 'recebido' },
        };
      },
    };
    const { banco } = bancoWebhookFake();
    const app = registrar(createApp({ banco, relogio: () => AGORA, receptorWebhookErp: receptorSpy }));

    // JSON intencionalmente com espaços extras, ordem não alfabética e acentos UTF-8
    const corpoBrutoExato = '{\n  "z_ordem":   true,\n  "dados":  { "descricao": "Peça Ação — nº 10" },\n  "evento": "produto.atualizado"\n}';
    const res = await app.inject({
      method: 'POST',
      url: '/integracao/v1/webhooks/macuxi-erp/EMPRESA-A',
      headers: cabecalhosAssinados(corpoBrutoExato),
      payload: corpoBrutoExato,
    });

    expect(res.statusCode).toBe(202);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(recebidos).toHaveLength(1);
    expect(recebidos[0]!.tenantCodigo).toBe('EMPRESA-A');
    expect(recebidos[0]!.corpoBrutoUtf8).toBe(corpoBrutoExato);
  });

  it('RN-INT-30: assinatura HMAC válida sobre JSON não-compacto responde 202 Accepted tanto na rota canônica /webhooks/erp quanto no alias legado /webhooks/macuxi-erp', async () => {
    const { banco, inserts } = bancoWebhookFake();
    const app = registrar(
      createApp({
        banco,
        relogio: () => AGORA,
        envSegredos: () => ({ MACUXI_CHAVE_SEGREDOS_V1: CHAVE_MESTRA_V1 }),
      }),
    );

    const corpoBruto = '{  "recurso": "pedidos",   "id": "0f000000-0000-4000-8000-000000000099",  "evento": "pedido.integrado"  }';
    const resCanonico = await app.inject({
      method: 'POST',
      url: '/integracao/v1/webhooks/erp/empresa-a',
      headers: cabecalhosAssinados(corpoBruto, { webhookId: 'wh_202_erp' }),
      payload: corpoBruto,
    });

    expect(resCanonico.statusCode, resCanonico.body).toBe(202);
    expect(resCanonico.json()).toEqual({
      aceito: true,
      webhook_id: 'wh_202_erp',
      duplicado: false,
      status: 'recebido',
    });

    const resLegado = await app.inject({
      method: 'POST',
      url: '/integracao/v1/webhooks/macuxi-erp/empresa-a',
      headers: cabecalhosAssinados(corpoBruto, { webhookId: 'wh_202_ok' }),
      payload: corpoBruto,
    });

    expect(resLegado.statusCode, resLegado.body).toBe(202);
    expect(resLegado.json()).toEqual({
      aceito: true,
      webhook_id: 'wh_202_ok',
      duplicado: false,
      status: 'recebido',
    });
    expect(inserts).toHaveLength(2);
  });

  it('RN-INT-30: assinatura HMAC inválida responde 401 sem gravar webhook', async () => {
    const { banco, inserts } = bancoWebhookFake();
    const app = registrar(createApp({ banco, relogio: () => AGORA, chavesConexaoErp: CHAVES }));

    const corpoBruto = '{"evento":"pedido.integrado","recurso":"pedidos"}';
    const res = await app.inject({
      method: 'POST',
      url: '/integracao/v1/webhooks/macuxi-erp/empresa-a',
      headers: cabecalhosAssinados(corpoBruto, { segredo: 'whsec_errado_000000000000000000000000' }),
      payload: corpoBruto,
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().codigo).toBe('ASSINATURA_INVALIDA');
    expect(inserts).toHaveLength(0);
  });

  it('RN-INT-30: empresa em hub_proprio ou inexistente responde 404 neutro', async () => {
    const { banco } = bancoWebhookFake({ encontrado: false });
    const app = registrar(createApp({ banco, relogio: () => AGORA, chavesConexaoErp: CHAVES }));

    const corpoBruto = '{"evento":"pedido.integrado"}';
    const res = await app.inject({
      method: 'POST',
      url: '/integracao/v1/webhooks/macuxi-erp/empresa-hub',
      headers: cabecalhosAssinados(corpoBruto),
      payload: corpoBruto,
    });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({
      codigo: 'NAO_ENCONTRADO',
      mensagem: 'Endpoint de webhook indisponível.',
    });
  });

  it('rejeita Content-Type diferente de application/json (415) e corpo acima de 1 MiB (413)', async () => {
    const { banco } = bancoWebhookFake();
    const app = registrar(createApp({ banco, relogio: () => AGORA, chavesConexaoErp: CHAVES }));

    const r415 = await app.inject({
      method: 'POST',
      url: '/integracao/v1/webhooks/macuxi-erp/empresa-a',
      headers: { 'content-type': 'text/plain' },
      payload: '{"evento":"pedido.integrado"}',
    });
    expect(r415.statusCode).toBe(415);
    expect(r415.json().codigo).toBe('TIPO_CONTEUDO_NAO_SUPORTADO');

    const grande = `{"evento":"pedido.integrado","pad":"${'a'.repeat(LIMITE_CORPO_WEBHOOK_ERP + 128)}"}`;
    const r413 = await app.inject({
      method: 'POST',
      url: '/integracao/v1/webhooks/macuxi-erp/empresa-a',
      headers: { 'content-type': 'application/json' },
      payload: grande,
    });
    expect(r413.statusCode).toBe(413);
    expect(r413.json().codigo).toBe('CORPO_GRANDE_DEMAIS');
  });

  it('convive limpo com /integracao/v1/* (Hub Conector) e sem chaves MACUXI_CHAVE_SEGREDOS_V* sobe normalmente respondendo 503', async () => {
    const { banco } = bancoWebhookFake();
    const admin: UsuarioAutenticado = { id: ADMIN_ID, tenant_id: TENANT_ID, perfil: 'admin' };
    const TODOS: ModuloId[] = ['core', 'integracao'];
    const app = registrar(
      createApp({
        banco,
        relogio: () => AGORA,
        chavesConexaoErp: null,
        autenticar: async (h) => (h['x-teste-usuario'] === 'admin' ? admin : null),
        licencas: async () => ({ ativosNoTenant: TODOS, doPerfil: TODOS, removidosDoUsuario: [], parametros: {} }),
      }),
    );

    // 1) Webhook sem chaves no ambiente responde 503 com Retry-After (servidor subiu normalmente)
    const corpoBruto = '{"evento":"pedido.integrado"}';
    const rWh = await app.inject({
      method: 'POST',
      url: '/integracao/v1/webhooks/macuxi-erp/empresa-a',
      headers: cabecalhosAssinados(corpoBruto),
      payload: corpoBruto,
    });
    expect(rWh.statusCode).toBe(503);
    expect(rWh.headers['retry-after']).toBe('30');
    expect(rWh.json().codigo).toBe('SERVICO_INDISPONIVEL');

    // 2) Rota BKO PUT /v1/integracao/conexao-erp sem chaves responde 503 COFRE_INDISPONIVEL
    const rBko = await app.inject({
      method: 'PUT',
      url: '/v1/integracao/conexao-erp',
      headers: { 'x-teste-usuario': 'admin' },
      payload: {
        url_base: 'https://erp.exemplo.com.br',
        conector_id: 'erp-principal',
        chave_api: 'mxc_erp_chave_teste_0123456789abcdef',
        cadencia_delta_min: 15,
        webhook_ativo: true,
      },
    });
    expect(rBko.statusCode).toBe(503);
    expect(rBko.json().codigo).toBe('COFRE_INDISPONIVEL');

    // 3) Rota clássica do Hub `/integracao/v1/lotes` continua sob o plugin do Conector (recusa sem credenciais do Hub, com requisicao_id)
    const rHub = await app.inject({
      method: 'POST',
      url: '/integracao/v1/lotes',
      headers: { 'content-type': 'application/json' },
      payload: '{}',
    });
    expect([400, 401, 503]).toContain(rHub.statusCode);
    expect(rHub.json()).toHaveProperty('requisicao_id');
  });

  it('RN-INT-28/30: nunca vaza assinatura HMAC, chave_api ou webhook_segredo nos logs da API', () => {
    let saida = '';
    const stream = new Writable({
      write(chunk, _enc, cb) {
        saida += String(chunk);
        cb();
      },
    });
    const log = pino(opcoesLogger('trace'), stream);
    const assinatura = 't=1796396400,v1=deadbeef0123456789abcdef0123456789abcdef0123456789abcdef01234567';
    const chaveApi = 'mxc_erp_secreta_nao_pode_vazar_123456';
    log.info(
      {
        headers: { 'x-macuxi-webhook-signature': assinatura },
        cabecalhos: { 'x-macuxi-webhook-signature': assinatura },
        corpo: { chave_api: chaveApi, webhook_segredo: SEGREDO_WH },
        chave_api: chaveApi,
        webhook_segredo: SEGREDO_WH,
      },
      'teste redacao webhook',
    );
    expect(saida).not.toContain('deadbeef01234567');
    expect(saida).not.toContain(chaveApi);
    expect(saida).not.toContain(SEGREDO_WH);
    expect(saida).toContain('[omitido]');
  });
});
