/**
 * Teste ponta-a-ponta via `app.inject` da rota `POST /integracao/v1/webhooks/macuxi-erp/:tenant_codigo`
 * e da configuração `/v1/integracao/conexao-erp` contra Postgres real com RLS (T-0227 Fase 3B, ADR 0089, RN-INT-28/30):
 * - Configura conexão Macuxi ERP via `PUT /v1/integracao/conexao-erp` usando `envSegredos` (`MACUXI_CHAVE_SEGREDOS_V1`);
 * - Empresa em `hub_proprio` (padrão) → `404` neutro;
 * - Após transição para `em_virada_validacao` via `PUT /v1/integracao/modo`:
 *     - Assinatura HMAC inválida → `401 ASSINATURA_INVALIDA`, nada gravado em `integracao.webhook_recebido`;
 *     - Assinatura HMAC válida sobre JSON não-compacto (raw body exato) → `202 Accepted` + persistência real em
 *       `integracao.webhook_recebido` (`status = 'recebido'`);
 *     - Reenvio idempotente com mesmo `X-Macuxi-Webhook-Id` → `202 Accepted` (`duplicado: true`), 1 única linha no banco.
 *
 * Pula sem Postgres; com `MACUXI_PG_EXIGIR=1` falha.
 */
import { randomUUID } from 'node:crypto';
import { DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import { assinarWebhookErp, type ModuloId, type UsuarioAutenticado } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { criarBancoApp } from '../src/banco';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const P = `wh3b${randomUUID().slice(0, 6)}`;
const CHAVE_MESTRA_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const SEGREDO_WEBHOOK = 'whsec_f3b_db_teste_0123456789abcdef0123';
const AGORA = new Date('2026-12-04T15:30:00.000Z');
const AGORA_S = Math.floor(AGORA.getTime() / 1000);
const MODULOS_ATIVOS: ModuloId[] = ['core', 'integracao'];

const USUARIOS: Record<string, UsuarioAutenticado> = {
  adminA: { id: A.usuarios.admin, tenant_id: A.tenantId, perfil: 'admin' },
  adminB: { id: B.usuarios.admin, tenant_id: B.tenantId, perfil: 'admin' },
};

describe.skipIf(semBanco())('T-0227 Fase 3B: POST /integracao/v1/webhooks/macuxi-erp/:tenant_codigo × Postgres real (RN-INT-30)', () => {
  let pool: pg.Pool;
  let admin: pg.Client;
  let app: ReturnType<typeof createApp>;

  const limpar = async () => {
    const tenants = [A.tenantId, B.tenantId];
    await admin.query('delete from integracao.webhook_recebido where tenant_id = any($1)', [tenants]);
    await admin.query('delete from integracao.erp_cursor where tenant_id = any($1)', [tenants]);
    await admin.query('delete from integracao.conexao_erp_rest where tenant_id = any($1)', [tenants]);
    await admin.query('delete from integracao.empresa_modo where tenant_id = any($1)', [tenants]);
  };

  const cabecalhosWebhook = (corpoUtf8: string, op: { segredo?: string; webhookId?: string; evento?: string; ts?: number } = {}) => {
    const ts = op.ts ?? AGORA_S;
    return {
      'content-type': 'application/json; charset=utf-8',
      'x-macuxi-webhook-id': op.webhookId ?? `${P}-wh-1`,
      'x-macuxi-webhook-event': op.evento ?? 'plataforma.webhook.teste@v1',
      'x-macuxi-webhook-timestamp': String(ts),
      'x-macuxi-webhook-signature': assinarWebhookErp({
        segredo: op.segredo ?? SEGREDO_WEBHOOK,
        timestampS: ts,
        corpoUtf8,
      }),
    };
  };

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
    await limpar();

    app = createApp({
      banco: criarBancoApp(pool),
      envSegredos: () => ({ MACUXI_CHAVE_SEGREDOS_V1: CHAVE_MESTRA_V1 }),
      relogio: () => AGORA,
      autenticar: async (h) => USUARIOS[h['x-teste-usuario'] ?? ''] ?? null,
      licencas: async () => ({
        ativosNoTenant: MODULOS_ATIVOS,
        doPerfil: MODULOS_ATIVOS,
        removidosDoUsuario: [],
        parametros: {},
      }),
    });
  });

  afterAll(async () => {
    await app?.close();
    if (admin) await limpar();
    await admin?.end();
    await pool?.end();
  });

  it('RN-INT-28/30: 404 em hub_proprio, 401 com assinatura inválida e 202 + gravação idempotente com HMAC válido sobre raw body exato', async () => {
    // 1) Salva conexão ERP via rota BKO real (valida repasse de MACUXI_CHAVE_SEGREDOS_V1 em apps/api)
    const rSalvar = await app.inject({
      method: 'PUT',
      url: '/v1/integracao/conexao-erp',
      headers: { 'x-teste-usuario': 'adminA' },
      payload: {
        url_base: 'https://erp.macuxifdv.com.br',
        conector_id: `${P}-erp`,
        chave_api: 'mxe_chave_erp_f3b_0123456789abcdef',
        webhook_segredo: SEGREDO_WEBHOOK,
        cadencia_delta_min: 15,
        webhook_ativo: true,
      },
    });
    expect(rSalvar.statusCode, rSalvar.body).toBe(200);
    expect(rSalvar.json().conexao.webhook_url).toBe(`/integracao/v1/webhooks/macuxi-erp/${A.codigo}`);

    // JSON não-compacto (espaços extras e ordem customizada): prova preservação de raw body exato no Fastify
    const corpoBruto = `{\n  "dados":  { "origem": "erp", "obs": "Ação nº 1" },\n  "id": "${P}-wh-1",\n  "evento": "plataforma.webhook.teste@v1",\n  "tenant_codigo": "${A.codigo}",\n  "ocorrido_em": "${AGORA.toISOString()}"\n}`;

    // 2) Empresa A ainda em `hub_proprio` → 404 neutro
    const rHubA = await app.inject({
      method: 'POST',
      url: `/integracao/v1/webhooks/macuxi-erp/${encodeURIComponent(A.codigo)}`,
      headers: cabecalhosWebhook(corpoBruto),
      payload: corpoBruto,
    });
    expect(rHubA.statusCode, rHubA.body).toBe(404);
    expect(rHubA.json()).toEqual({
      codigo: 'NAO_ENCONTRADO',
      mensagem: 'Endpoint de webhook indisponível.',
    });

    // Empresa B (em `hub_proprio` e sem conexão) → 404 neutro
    const rHubB = await app.inject({
      method: 'POST',
      url: `/integracao/v1/webhooks/macuxi-erp/${encodeURIComponent(B.codigo)}`,
      headers: cabecalhosWebhook(corpoBruto),
      payload: corpoBruto,
    });
    expect(rHubB.statusCode, rHubB.body).toBe(404);

    // 3) Transita empresa A para `em_virada_validacao`
    const rModo = await app.inject({
      method: 'PUT',
      url: '/v1/integracao/modo',
      headers: { 'x-teste-usuario': 'adminA' },
      payload: { modo: 'em_virada_validacao', motivo: 'Teste ponta-a-ponta webhook Fase 3B' },
    });
    expect(rModo.statusCode, rModo.body).toBe(200);

    // 4) Assinatura HMAC inválida → 401 ASSINATURA_INVALIDA e zero linhas gravadas
    const rInvalido = await app.inject({
      method: 'POST',
      url: `/integracao/v1/webhooks/macuxi-erp/${encodeURIComponent(A.codigo)}`,
      headers: cabecalhosWebhook(corpoBruto, { segredo: 'whsec_invalido_000000000000000000000000' }),
      payload: corpoBruto,
    });
    expect(rInvalido.statusCode, rInvalido.body).toBe(401);
    expect(rInvalido.json().codigo).toBe('ASSINATURA_INVALIDA');

    // 5) Assinatura HMAC válida sobre o raw body exato → 202 Accepted + gravação em `integracao.webhook_recebido`
    const rOk = await app.inject({
      method: 'POST',
      url: `/integracao/v1/webhooks/macuxi-erp/${encodeURIComponent(A.codigo)}`,
      headers: cabecalhosWebhook(corpoBruto),
      payload: corpoBruto,
    });
    expect(rOk.statusCode, rOk.body).toBe(202);
    expect(rOk.json()).toEqual({
      aceito: true,
      webhook_id: `${P}-wh-1`,
      duplicado: false,
      status: 'recebido',
    });

    const { rows: gravados } = await admin.query<{ webhook_id: string; evento_nome: string; status: string }>(
      'select webhook_id, evento_nome, status from integracao.webhook_recebido where tenant_id = $1 and webhook_id = $2',
      [A.tenantId, `${P}-wh-1`],
    );
    expect(gravados).toEqual([
      {
        webhook_id: `${P}-wh-1`,
        evento_nome: 'plataforma.webhook.teste@v1',
        status: 'recebido',
      },
    ]);

    // 6) Reenvio com mesmo `X-Macuxi-Webhook-Id` → 202 Accepted idempotente (`duplicado: true`), 1 única linha no banco
    const rReplay = await app.inject({
      method: 'POST',
      url: `/integracao/v1/webhooks/macuxi-erp/${encodeURIComponent(A.codigo)}`,
      headers: cabecalhosWebhook(corpoBruto),
      payload: corpoBruto,
    });
    expect(rReplay.statusCode, rReplay.body).toBe(202);
    expect(rReplay.json()).toEqual({
      aceito: true,
      webhook_id: `${P}-wh-1`,
      duplicado: true,
      status: 'ja_recebido',
    });

    const { rows: contagem } = await admin.query<{ total: string }>(
      'select count(*)::text as total from integracao.webhook_recebido where tenant_id = $1 and webhook_id = $2',
      [A.tenantId, `${P}-wh-1`],
    );
    expect(Number(contagem[0]!.total)).toBe(1);
  });
});
