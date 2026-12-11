/**
 * Integração do Receptor e Processador de Webhooks do Macuxi ERP × Postgres real com RLS
 * (T-0227 Fase 3, ADR 0089 §3.3, RN-INT-28, RN-INT-30):
 * - `integracao.autenticar_webhook_erp(tenant_codigo)` (`0124`) retorna `404` neutro quando a empresa está em
 *   `hub_proprio`, inativa ou sem webhook ativo, e `403` neutro quando pausada;
 * - Decifra segredo atual e anterior via HKDF `erp_rest.webhook_segredo@v1` + AAD `montarAadConexaoErp`;
 * - Valida cabeçalhos `X-Macuxi-Webhook-*`, janela anti-replay ±5 min (`401 ASSINATURA_EXPIRADA`) e rotação dupla 24 h;
 * - Grava de forma idempotente em `integracao.webhook_recebido` (`ON CONFLICT (tenant_id, webhook_id) DO NOTHING`),
 *   respondendo `202 Accepted` sem duplicar efeitos;
 * - Processa a fila (`recebido -> processando -> concluido | falhou`) disparando sincronização incremental no pipeline do Hub.
 *
 * Pula sem Postgres; com MACUXI_PG_EXIGIR=1 falha.
 */
import { randomUUID } from 'node:crypto';
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import { assinarWebhookErp } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ConexaoErpRestEntrada,
  ConexaoErpRestRotacionarWebhookEntrada,
  EmpresaModoAlterarEntrada,
  type ConexaoErpRestRotacaoWebhookResposta,
  type ConexaoErpRestSalvarResposta,
} from '../contracts';
import { criarRotasConexaoErp } from './bko-conexao-erp';
import { rotaAlterarModo } from './bko-modo';
import { carregarChavesConexaoErp } from './cifra-conexao-erp';
import type { PortaHttpErp } from './cliente-http-erp';
import { criarConsumidorErp, IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP } from './consumidor-erp';
import { criarReceptorWebhookErp, type BancoReceptorWebhookErp } from './webhook-erp';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const P = `wh3${randomUUID().slice(0, 6)}`;
const CHAVE_MESTRA_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const CHAVES = carregarChavesConexaoErp({ MACUXI_CHAVE_SEGREDOS_V1: CHAVE_MESTRA_V1 })!;
const AGORA = new Date('2026-12-04T15:00:00.000Z');
const AGORA_S = Math.floor(AGORA.getTime() / 1000);
const SEGREDO_INICIAL = 'whsec_inicial_fase3_0123456789abcdef';

describe.skipIf(semBanco())('T-0227 Fase 3: Receptor e Processador de Webhooks Macuxi ERP × Postgres (RN-INT-30)', () => {
  let pool: pg.Pool;
  let admin: pg.Client;
  const rotasConexao = criarRotasConexaoErp({
    chaves: CHAVES,
    lerCodigoTenant: async (_db, tenantId) => (tenantId === A.tenantId ? A.codigo : B.codigo),
  });
  const rotaConexao = (metodo: string, caminho: string) =>
    rotasConexao.find((r) => r.metodo === metodo && r.caminho === caminho)!;
  const receptor = criarReceptorWebhookErp({ chaves: CHAVES });

  const bancoReceptor = (): BancoReceptorWebhookErp => ({
    semTenant: async (fn) => {
      const client = await pool.connect();
      try {
        return await fn(client as never);
      } finally {
        client.release();
      }
    },
    comTenant: (tenantId, fn) => comTenant(pool, tenantId, (db) => fn(db as never)),
  });

  const ctxBko = (tenantId: string, extra: Record<string, unknown> = {}) =>
    ({
      usuario: { id: tenantId === A.tenantId ? A.usuarios.admin : B.usuarios.admin, tenant_id: tenantId, perfil: 'admin' },
      parametros: () => ({}),
      agora: () => AGORA,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      comTenant: (fn: (db: pg.PoolClient, t: unknown) => Promise<unknown>) =>
        comTenant(pool, tenantId, (db) => fn(db, { auditar: vi.fn(async () => undefined) })),
      ...extra,
    }) as never;

  const limpar = async () => {
    const tenants = [A.tenantId, B.tenantId];
    await admin.query('delete from integracao.webhook_recebido where tenant_id = any($1)', [tenants]);
    await admin.query('delete from integracao.erp_cursor where tenant_id = any($1)', [tenants]);
    await admin.query('delete from integracao.conexao_erp_rest where tenant_id = any($1)', [tenants]);
    await admin.query('delete from integracao.empresa_modo where tenant_id = any($1)', [tenants]);
    await admin.query(
      `delete from integracao.lote_linha_erro where lote_id in (
         select id from integracao.lote where tenant_id = any($1) and conector_id in (
           select id from integracao.conector where tenant_id = any($1) and identificador = $2
         )
       )`,
      [tenants, IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP],
    );
    await admin.query(
      `delete from integracao.lote_staging where lote_id in (
         select id from integracao.lote where tenant_id = any($1) and conector_id in (
           select id from integracao.conector where tenant_id = any($1) and identificador = $2
         )
       )`,
      [tenants, IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP],
    );
    await admin.query(
      `delete from integracao.registro_atual where tenant_id = any($1) and conector_id in (
         select id from integracao.conector where tenant_id = any($1) and identificador = $2
       )`,
      [tenants, IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP],
    );
    await admin.query(
      `delete from integracao.cursor_entidade where tenant_id = any($1) and conector_id in (
         select id from integracao.conector where tenant_id = any($1) and identificador = $2
       )`,
      [tenants, IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP],
    );
    await admin.query(
      `delete from integracao.lote where tenant_id = any($1) and conector_id in (
         select id from integracao.conector where tenant_id = any($1) and identificador = $2
       )`,
      [tenants, IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP],
    );
    await admin.query(
      'delete from integracao.conector where tenant_id = any($1) and identificador = $2',
      [tenants, IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP],
    );
  };

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
    await limpar();
  });

  afterAll(async () => {
    if (admin) await limpar();
    await admin?.end();
    await pool?.end();
  });

  it('RN-INT-30: responde 404 neutro em hub_proprio e 202 Accepted idempotente em em_virada_validacao/consumidor_erp_rest com rotação dupla 24 h', async () => {
    // 1) Configura conexão em A, ainda em modo padrão `hub_proprio`
    const salva = (await rotaConexao('PUT', 'conexao-erp').executar(
      ctxBko(A.tenantId, {
        corpo: ConexaoErpRestEntrada.parse({
          url_base: 'https://erp.macuxifdv.com.br',
          conector_id: `${P}-erp`,
          chave_api: 'mxe_chave_erp_teste_0123456789abcdef',
          webhook_segredo: SEGREDO_INICIAL,
          cadencia_delta_min: 15,
          webhook_ativo: true,
        }),
      }),
    )) as ConexaoErpRestSalvarResposta;
    expect(salva.conexao.webhook_url).toBe(`/integracao/v1/webhooks/erp/${A.codigo}`);

    const corpoTeste = JSON.stringify({
      id: `${P}-wh-1`,
      evento: 'plataforma.webhook.teste@v1',
      tenant_codigo: A.codigo,
      ocorrido_em: AGORA.toISOString(),
      dados: { teste: true },
    });
    const assinar = (segredo: string, ts = AGORA_S, corpo = corpoTeste, id = `${P}-wh-1`, ev = 'plataforma.webhook.teste@v1') => ({
      'x-macuxi-webhook-id': id,
      'x-macuxi-webhook-event': ev,
      'x-macuxi-webhook-timestamp': String(ts),
      'x-macuxi-webhook-signature': assinarWebhookErp({ segredo, timestampS: ts, corpoUtf8: corpo }),
    });

    // Enquanto em `hub_proprio`, `autenticar_webhook_erp` não libera → 404 neutro
    const rHub = await receptor.receber({
      tenantCodigo: A.codigo,
      cabecalhos: assinar(SEGREDO_INICIAL),
      corpoBrutoUtf8: corpoTeste,
      banco: bancoReceptor(),
      agora: () => AGORA,
    });
    expect(rHub.status).toBe(404);

    // 2) Muda empresa A para `em_virada_validacao` → libera recepção de webhooks
    await rotaAlterarModo.executar(
      ctxBko(A.tenantId, {
        corpo: EmpresaModoAlterarEntrada.parse({ modo: 'em_virada_validacao', motivo: 'Teste webhook Fase 3' }),
      }),
    );

    // 3) Rejeita timestamp fora de ±5 min com 401 ASSINATURA_EXPIRADA
    const rExpirado = await receptor.receber({
      tenantCodigo: A.codigo,
      cabecalhos: assinar(SEGREDO_INICIAL, AGORA_S - 305),
      corpoBrutoUtf8: corpoTeste,
      banco: bancoReceptor(),
      agora: () => AGORA,
    });
    expect(rExpirado).toMatchObject({ status: 401, corpo: { codigo: 'ASSINATURA_EXPIRADA' } });

    // 4) Primeira entrega válida → 202 Accepted (`duplicado: false`)
    const r1 = await receptor.receber({
      tenantCodigo: A.codigo,
      cabecalhos: assinar(SEGREDO_INICIAL),
      corpoBrutoUtf8: corpoTeste,
      banco: bancoReceptor(),
      agora: () => AGORA,
    });
    expect(r1).toEqual({
      status: 202,
      corpo: { aceito: true, webhook_id: `${P}-wh-1`, duplicado: false, status: 'recebido' },
    });

    // 5) Reenvio com o mesmo `X-Macuxi-Webhook-Id` → 202 Accepted (`duplicado: true`), 1 única linha no banco
    const r2 = await receptor.receber({
      tenantCodigo: A.codigo,
      cabecalhos: assinar(SEGREDO_INICIAL),
      corpoBrutoUtf8: corpoTeste,
      banco: bancoReceptor(),
      agora: () => AGORA,
    });
    expect(r2).toEqual({
      status: 202,
      corpo: { aceito: true, webhook_id: `${P}-wh-1`, duplicado: true, status: 'ja_recebido' },
    });

    const { rows: linhas } = await admin.query<{ total: string }>(
      'select count(*)::text as total from integracao.webhook_recebido where tenant_id = $1 and webhook_id = $2',
      [A.tenantId, `${P}-wh-1`],
    );
    expect(Number(linhas[0]!.total)).toBe(1);

    // 6) Rotaciona segredo de webhook (24 h de janela dupla) e aceita assinatura feita com segredo ANTERIOR
    const rot = (await rotaConexao('POST', 'conexao-erp/rotacionar-webhook').executar(
      ctxBko(A.tenantId, { corpo: ConexaoErpRestRotacionarWebhookEntrada.parse({}) }),
    )) as ConexaoErpRestRotacaoWebhookResposta;
    expect(rot.webhook_segredo_gerado).toMatch(/^whsec_/);
    expect(rot.rotacao_expira_em).toBe('2026-12-05T15:00:00.000Z');

    const corpoAntigo = JSON.stringify({
      id: `${P}-wh-antigo`,
      evento: 'cadastros.cliente.alterado@v1',
      tenant_codigo: A.codigo,
      ocorrido_em: AGORA.toISOString(),
      dados: { id: '11111111-1111-4111-8111-111111111111', external_id: `${P}-CLI-THIN` },
    });
    const rJanelaAntiga = await receptor.receber({
      tenantCodigo: A.codigo,
      cabecalhos: assinar(SEGREDO_INICIAL, AGORA_S, corpoAntigo, `${P}-wh-antigo`, 'cadastros.cliente.alterado@v1'),
      corpoBrutoUtf8: corpoAntigo,
      banco: bancoReceptor(),
      agora: () => AGORA,
    });
    expect(rJanelaAntiga).toEqual({
      status: 202,
      corpo: { aceito: true, webhook_id: `${P}-wh-antigo`, duplicado: false, status: 'recebido' },
    });

    // Após 25 h da rotação, segredo anterior não é mais aceito (401 ASSINATURA_INVALIDA)
    const depois25h = new Date(AGORA.getTime() + 25 * 60 * 60 * 1000);
    const depois25hS = Math.floor(depois25h.getTime() / 1000);
    const rAposJanela = await receptor.receber({
      tenantCodigo: A.codigo,
      cabecalhos: assinar(SEGREDO_INICIAL, depois25hS, corpoAntigo, `${P}-wh-exp`, 'cadastros.cliente.alterado@v1'),
      corpoBrutoUtf8: corpoAntigo,
      banco: bancoReceptor(),
      agora: () => depois25h,
    });
    expect(rAposJanela).toMatchObject({ status: 401, corpo: { codigo: 'ASSINATURA_INVALIDA' } });
  });

  it('RN-INT-30 / RN-INT-29: processa fila de webhooks (recebido -> processando -> concluido/falhou) e injeta thin event no pipeline do Hub', async () => {
    const publicados: unknown[] = [];
    const portaMock = vi.fn<PortaHttpErp>().mockImplementation(async (req) => {
      if (req.url.includes('/v1/clientes/11111111-1111-4111-8111-111111111111')) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            id: '11111111-1111-4111-8111-111111111111',
            external_id: `${P}-CLI-THIN`,
            razao_social: 'Cliente Thin Webhook Ltda',
            ativo: true,
            updated_at: AGORA.toISOString(),
          }),
        };
      }
      return { status: 500, cabecalhos: {}, corpoTexto: JSON.stringify({ codigo: 'ERRO_INTERNO' }) };
    });

    // Enfileira também um webhook cujo fetch vai falhar (500) para validar transição -> `falhou`
    await comTenant(pool, A.tenantId, async (db) => {
      await db.query(
        `insert into integracao.webhook_recebido (tenant_id, conexao_id, webhook_id, evento_nome, timestamp_s, status, payload, recebido_em)
         select $1, id, $2, 'cadastros.produto.alterado@v1', $3, 'recebido', $4::jsonb, $5::timestamptz
           from integracao.conexao_erp_rest where tenant_id = $1 and ativo and deleted_at is null`,
        [A.tenantId, `${P}-wh-falha`, AGORA_S, JSON.stringify({ dados: { id: 'erro-500' } }), AGORA.toISOString()],
      );
    });

    const consumidor = criarConsumidorErp({ chaves: CHAVES, portaHttp: portaMock });
    const resumo = await consumidor.processarWebhooksPendentes({
      tenantId: A.tenantId,
      agora: () => AGORA,
      aplicarImediatamente: true,
      comTenant: (fn) =>
        comTenant(pool, A.tenantId, (db) =>
          fn(db as never, {
            publicar: async (evento: string | { nome: string }, payload: unknown) => {
              publicados.push({ nome: typeof evento === 'string' ? evento : evento.nome, payload });
            },
            consultar: vi.fn(),
            auditar: vi.fn(),
          } as never),
        ),
    });

    // 3 webhooks na fila: wh-1 (teste -> concluido), wh-antigo (thin cliente -> concluido), wh-falha (500 -> falhou)
    expect(resumo).toEqual({ processados: 3, concluidos: 2, falharam: 1 });

    const { rows: estados } = await admin.query<{ webhook_id: string; status: string; tentativas: number; erro: string | null }>(
      'select webhook_id, status, tentativas, erro from integracao.webhook_recebido where tenant_id = $1 order by webhook_id',
      [A.tenantId],
    );
    const porId = new Map(estados.map((e) => [e.webhook_id, e]));
    expect(porId.get(`${P}-wh-1`)?.status).toBe('concluido');
    expect(porId.get(`${P}-wh-antigo`)?.status).toBe('concluido');
    expect(porId.get(`${P}-wh-falha`)?.status).toBe('falhou');
    expect(porId.get(`${P}-wh-falha`)?.erro).toContain('ERRO_INTERNO');

    // Confirma que o cliente do thin event foi aplicado em `integracao.registro_atual` pelo mesmo pipeline do Hub
    const { rows: reg } = await admin.query<{ external_id: string; ativo: boolean }>(
      `select external_id, ativo from integracao.registro_atual
        where tenant_id = $1 and entidade = 'cliente' and external_id = $2 and deleted_at is null`,
      [A.tenantId, `${P}-CLI-THIN`],
    );
    expect(reg).toEqual([{ external_id: `${P}-CLI-THIN`, ativo: true }]);
    expect(publicados.some((p) => (p as { nome: string }).nome === 'integracao.cliente.atualizado@1')).toBe(true);
  });
});
