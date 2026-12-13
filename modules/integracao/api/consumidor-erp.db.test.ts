/**
 * Integração da Gestão BKO de Conexão ERP (`/v1/integracao/conexao-erp*`) e do Consumidor REST do Macuxi ERP ×
 * Postgres real com RLS (T-0227 Fase 3, ADR 0089 §§3–5; RN-INT-28, RN-INT-29, RN-INT-31, RN-INT-32):
 * - CRUD `/v1/integracao/conexao-erp*` (GET, PUT com cifra HKDF + AAD, POST /testar incluindo 403 ESCOPO_INSUFICIENTE,
 *   POST /rotacionar-webhook 24 h e DELETE acionando o gatilho da 0123 que zera todas as cifras) + isolamento RLS A/B;
 * - `sincronizarRecursoDelta`: paginação por cursor opaco, respeito à `cadencia_delta_min >= 15`, persistência em
 *   `integracao.erp_cursor`, tradução de `produtos` (sem `custo_cents` + `produto_unidade`), inativação lógica
 *   (`deleted_at`), ingestão no mesmo pipeline do Hub (`integracao.lote` + `integracao.registro_atual`), pausa em 401/403
 *   e backoff em 503;
 * - Saída FDV -> ERP: `enviarPedidosPendentes` (`POST /v1/pedidos` + `Idempotency-Key`), `enviarPreCadastrosPendentes`
 *   (`POST /v1/pre-cadastros` r1 e r2), `consultarRetornoPedido`,
 *   `consultarRetornoPreCadastro` e `consultarNotasFiscais`.
 *
 * Pula sem Postgres; com MACUXI_PG_EXIGIR=1 falha.
 */
import { randomUUID } from 'node:crypto';
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import { codificarCursorDelta } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ConexaoErpRestEntrada,
  EmpresaModoAlterarEntrada,
  VERSAO_CONTRATO,
  type ConexaoErpRestDesativadaResposta,
  type ConexaoErpRestResposta,
  type ConexaoErpRestSalvarResposta,
  type ConexaoErpRestTesteResultado,
} from '../contracts';
import { criarRotasConexaoErp } from './bko-conexao-erp';
import { rotaAlterarModo } from './bko-modo';
import { carregarChavesConexaoErp } from './cifra-conexao-erp';
import type { PortaHttpErp } from './cliente-http-erp';
import { criarConsumidorErp, IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP, type ContextoConsumidorErp } from './consumidor-erp';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const P = `c3${randomUUID().slice(0, 6)}`;
const CHAVE_MESTRA_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const CHAVES = carregarChavesConexaoErp({ MACUXI_CHAVE_SEGREDOS_V1: CHAVE_MESTRA_V1 })!;
const AGORA = new Date('2026-12-04T15:00:00.000Z');
const PEDIDO_UUID = randomUUID();
const CLIENTE_UUID_R1 = randomUUID();
const CLIENTE_UUID_R2 = randomUUID();

describe.skipIf(semBanco())('T-0227 Fase 3: BKO conexao-erp* e Consumidor REST do Macuxi ERP × Postgres (RN-INT-28..32)', () => {
  let pool: pg.Pool;
  let admin: pg.Client;
  const auditorias: unknown[] = [];

  const ctxBko = (tenantId: string, extra: Record<string, unknown> = {}) =>
    ({
      usuario: { id: tenantId === A.tenantId ? A.usuarios.admin : B.usuarios.admin, tenant_id: tenantId, perfil: 'admin' },
      parametros: () => ({}),
      agora: () => AGORA,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      comTenant: (fn: (db: pg.PoolClient, t: unknown) => Promise<unknown>) =>
        comTenant(pool, tenantId, (db) => fn(db, { auditar: async (r: unknown) => void auditorias.push(r) })),
      ...extra,
    }) as never;

  const limpar = async () => {
    const tenants = [A.tenantId, B.tenantId];
    await admin.query('delete from integracao.webhook_recebido where tenant_id = any($1)', [tenants]);
    await admin.query('delete from integracao.erp_cursor where tenant_id = any($1)', [tenants]);
    await admin.query('delete from integracao.conexao_erp_rest where tenant_id = any($1)', [tenants]);
    await admin.query('delete from integracao.empresa_modo where tenant_id = any($1)', [tenants]);
    await admin.query('delete from integracao.pedido_retorno_erro where tenant_id = any($1) and pedido_uuid = $2', [tenants, PEDIDO_UUID]);
    await admin.query('delete from integracao.pedido_retorno where tenant_id = any($1) and pedido_uuid = $2', [tenants, PEDIDO_UUID]);
    await admin.query('delete from integracao.pedido_fila_erp where tenant_id = any($1) and pedido_uuid = $2', [tenants, PEDIDO_UUID]);
    await admin.query('delete from integracao.cliente_fila_erp where tenant_id = any($1) and cliente_uuid = any($2::uuid[])', [
      tenants,
      [CLIENTE_UUID_R1, CLIENTE_UUID_R2],
    ]);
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
    await admin.query("update integracao.lote set status = 'concluido' where id = $1 and status = 'recebido'", [
      A.integracao.lotes.delta,
    ]);
    await admin.query(
      'update integracao.cliente_fila_erp set deleted_at = $3::timestamptz where tenant_id = $1 and cliente_uuid = $2 and deleted_at is null',
      [A.tenantId, A.clientes.c3, AGORA.toISOString()],
    );
  });

  afterAll(async () => {
    if (admin) {
      await limpar();
      await admin.query("update integracao.lote set status = 'recebido' where id = $1 and status = 'concluido'", [
        A.integracao.lotes.delta,
      ]);
      await admin.query(
        "update integracao.cliente_fila_erp set deleted_at = null where tenant_id = $1 and cliente_uuid = $2 and deleted_at is not null",
        [A.tenantId, A.clientes.c3],
      );
    }
    await admin?.end();
    await pool?.end();
  });

  it('RN-INT-28: BKO GET/PUT/POST testar (200 e 403 ESCOPO_INSUFICIENTE)/DELETE conexao-erp com HKDF, isolamento RLS e gatilho zerando cifras', async () => {
    const portaTeste = vi
      .fn<PortaHttpErp>()
      .mockResolvedValueOnce({ status: 200, cabecalhos: {}, corpoTexto: JSON.stringify({ itens: [], tem_mais: false }) })
      .mockResolvedValueOnce({
        status: 403,
        cabecalhos: {},
        corpoTexto: JSON.stringify({ codigo: 'ESCOPO_INSUFICIENTE', mensagem: 'Falta filiais:ler' }),
      });

    const rotas = criarRotasConexaoErp({
      chaves: CHAVES,
      portaHttp: portaTeste,
      lerCodigoTenant: async (_db, tenantId) => (tenantId === A.tenantId ? A.codigo : B.codigo),
    });
    const rota = (m: string, c: string) => rotas.find((r) => r.metodo === m && r.caminho === c)!;

    // 1) GET antes de configurar
    const vazio = (await rota('GET', 'conexao-erp').executar(ctxBko(A.tenantId))) as ConexaoErpRestResposta;
    expect(vazio.conexao).toBeNull();
    expect(vazio.webhook_url).toBe(`/integracao/v1/webhooks/erp/${A.codigo}`);

    // 2) PUT cria conexão com cifra HKDF + AAD (gera whsec_ automaticamente quando webhook_ativo=true)
    const chaveSecreta = 'mxe_chave_erp_producao_9876543210';
    const criada = (await rota('PUT', 'conexao-erp').executar(
      ctxBko(A.tenantId, {
        corpo: ConexaoErpRestEntrada.parse({
          url_base: 'https://erp.macuxifdv.com.br/',
          conector_id: `${P}-erp`,
          chave_api: chaveSecreta,
          cadencia_delta_min: 15,
          webhook_ativo: true,
        }),
      }),
    )) as ConexaoErpRestSalvarResposta;

    expect(criada.conexao.url_base).toBe('https://erp.macuxifdv.com.br');
    expect(criada.conexao.chave_api_prefixo).toBe('mxe_chav');
    expect(criada.conexao.chave_api_mascarada).toBe('mxe_chav••••••••');
    expect(criada.conexao.tem_chave_api).toBe(true);
    expect(criada.conexao.tem_webhook_segredo).toBe(true);
    expect(criada.webhook_segredo_gerado).toMatch(/^whsec_/);
    // Nunca retorna a chave de API em claro
    expect(JSON.stringify(criada)).not.toContain(chaveSecreta);
    // Auditoria nunca contém segredo em claro
    expect(JSON.stringify(auditorias)).not.toContain(chaveSecreta);

    // 3) Tenant B não enxerga conexão do Tenant A (RLS)
    const deB = (await rota('GET', 'conexao-erp').executar(ctxBko(B.tenantId))) as ConexaoErpRestResposta;
    expect(deB.conexao).toBeNull();

    // 4) POST /testar -> 200 OK atualiza ultimo_teste_ok = true
    const testeOk = (await rota('POST', 'conexao-erp/testar').executar(ctxBko(A.tenantId))) as ConexaoErpRestTesteResultado;
    expect(testeOk).toMatchObject({ ok: true, status_http: 200, escopo_insuficiente: false });
    expect(portaTeste).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://erp.macuxifdv.com.br/v1/filiais?limite=1',
        cabecalhos: expect.objectContaining({
          authorization: `Bearer ${chaveSecreta}`,
          'x-macuxi-conector-id': `${P}-erp`,
        }),
      }),
    );

    // 5) POST /testar -> 403 ESCOPO_INSUFICIENTE retorna diagnóstico claro e atualiza ultimo_teste_ok = false
    const teste403 = (await rota('POST', 'conexao-erp/testar').executar(ctxBko(A.tenantId))) as ConexaoErpRestTesteResultado;
    expect(teste403).toMatchObject({
      ok: false,
      status_http: 403,
      codigo_erro: 'ESCOPO_INSUFICIENTE',
      escopo_insuficiente: true,
    });

    // 6) DELETE desativa logicamente e dispara gatilho da 0123 que zera TODAS as cifras no banco
    const desativada = (await rota('DELETE', 'conexao-erp').executar(ctxBko(A.tenantId))) as ConexaoErpRestDesativadaResposta;
    expect(desativada).toEqual({ desativada: true, id: criada.conexao.id });

    const { rows: cif } = await admin.query<{
      ativo: boolean;
      chave_api_cifrada: Buffer | null;
      webhook_segredo_cifrado: Buffer | null;
      chave_versao: number | null;
    }>('select ativo, chave_api_cifrada, webhook_segredo_cifrado, chave_versao from integracao.conexao_erp_rest where id = $1', [
      criada.conexao.id,
    ]);
    expect(cif[0]).toEqual({
      ativo: false,
      chave_api_cifrada: null,
      webhook_segredo_cifrado: null,
      chave_versao: null,
    });
  });

  it('RN-INT-29 / RN-INT-31 / RN-INT-32: delta paginado com cursor, cadência >= 15 min, pipeline único, envio de pedidos/pré-cadastros e retornos', async () => {
    // Reconfigura conexão ativa e promove tenant A para `consumidor_erp_rest`
    const rotas = criarRotasConexaoErp({ chaves: CHAVES });
    await rotas.find((r) => r.metodo === 'PUT' && r.caminho === 'conexao-erp')!.executar(
      ctxBko(A.tenantId, {
        corpo: ConexaoErpRestEntrada.parse({
          url_base: 'https://erp.macuxifdv.com.br',
          conector_id: `${P}-erp-prod`,
          chave_api: 'mxe_chave_erp_consumidor_0123456789',
          cadencia_delta_min: 15,
          webhook_ativo: false,
        }),
      }),
    );

    await rotaAlterarModo.executar(
      ctxBko(A.tenantId, { corpo: EmpresaModoAlterarEntrada.parse({ modo: 'em_virada_validacao', motivo: 'Iniciar virada' }) }),
    );
    await rotaAlterarModo.executar(
      ctxBko(A.tenantId, {
        corpo: EmpresaModoAlterarEntrada.parse({
          modo: 'consumidor_erp_rest',
          motivo: 'Promover para consumidor REST',
          reconciliacao_ok: true,
          pedido_teste_validado: true,
        }),
      }),
    );

    let faturamentoConfirmado = false;
    const canceladas: string[] = [];
    let separarAposEstorno = false;
    let criticas: { codigo: string; severidade: string; mensagem: string; registrado_em: string }[] = [];
    const cursorPag1 = codificarCursorDelta({ updated_at: '2026-12-04T14:55:00.000Z', id: '11111111-1111-4111-8111-111111111111' });
    const chamadasHttp: { metodo: string; url: string; idempotencyKey?: string }[] = [];

    const portaErp: PortaHttpErp = async (req) => {
      chamadasHttp.push({
        metodo: req.metodo,
        url: req.url,
        ...(req.cabecalhos['idempotency-key'] ? { idempotencyKey: req.cabecalhos['idempotency-key'] } : {}),
      });

      // Delta paginado de produtos (2 páginas, inclui custo_cents que deve ser removido + unidades[] + item inativado)
      if (req.metodo === 'GET' && req.url.includes('/v1/produtos')) {
        if (!req.url.includes('cursor=')) {
          return {
            status: 200,
            cabecalhos: {},
            corpoTexto: JSON.stringify({
              itens: [
                {
                  id: '11111111-1111-4111-8111-111111111111',
                  external_id: `${P}-SKU-1`,
                  sku: `${P}-SKU-1`,
                  nome: 'Amortecedor Dianteiro',
                  unidade: 'UN',
                  arvore_catalogo: ['Suspensão', 'Amortecedores'],
                  custo_cents: 8500,
                  preco_venda_cents: 19900,
                  ativo: true,
                  updated_at: '2026-12-04T14:55:00.000Z',
                  unidades: [{ external_id: `${P}-SKU-1:CX`, unidade: 'CX', fator: 6, updated_at: '2026-12-04T14:55:00.000Z' }],
                },
              ],
              proximo_cursor: cursorPag1,
              tem_mais: true,
              servidor_em: '2026-12-04T15:00:00.000Z',
            }),
          };
        }
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: [
              {
                id: '22222222-2222-4222-8222-222222222222',
                external_id: `${P}-SKU-2`,
                sku: `${P}-SKU-2`,
                nome: 'Correia Inativa',
                unidade: 'UN',
                ativo: true,
                deleted_at: '2026-12-04T14:58:00.000Z',
                updated_at: '2026-12-04T14:58:00.000Z',
              },
            ],
            proximo_cursor: null,
            tem_mais: false,
            servidor_em: '2026-12-04T15:00:01.000Z',
          }),
        };
      }

      // Envio de pedido aprovado
      if (req.metodo === 'POST' && req.url.endsWith('/v1/pedidos')) {
        return {
          status: 201,
          cabecalhos: {},
          corpoTexto: JSON.stringify({ id: 'erp-ped-1', external_id: PEDIDO_UUID, status: 'recebido', posicao_operacional: 'em_separacao', numero_erp: 'ERP-001', updated_at: AGORA.toISOString() }),
        };
      }

      // Consulta retorno/faturamento do pedido
      if (req.metodo === 'GET' && req.url.includes(`/v1/pedidos/ext:${PEDIDO_UUID}/retorno`)) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            status: canceladas.length === 2 ? 'aprovado' : canceladas.length ? 'faturado_parcial' : 'faturado',
            numero_erp: 'ERP-001',
            posicao_operacional: separarAposEstorno ? 'em_separacao' : canceladas.length === 2 ? 'liberado' : canceladas.length ? 'faturado_parcial' : 'faturado',
            criticas,
            retornos_fiscais: faturamentoConfirmado ? [
              ...['4400', '4401'].map((numero, idx) => ({
                status: idx ? 'faturado_total' : 'faturado_parcial',
                numero_erp: 'ERP-001',
                nota: { numero, serie: '1', emitida_em: AGORA.toISOString(), total_cents: 9950 },
                itens_faturados: [{ sequencia: 1, produto_external_id: `${P}-SKU-1`, quantidade: 1, valor_cents: 9950 }],
                ocorrido_em: AGORA.toISOString(),
              })),
              ...canceladas.map(numero_nf => ({
                status: 'faturamento_estornado', numero_erp: 'ERP-001', ocorrido_em: AGORA.toISOString(),
                estorno_nota: { numero_nf, serie_nf: '1', cancelada_em: AGORA.toISOString() },
              })),
            ] : [],
            updated_at: AGORA.toISOString(),
          }),
        };
      }

      // Pré-cadastro r1 (POST) e r2 (POST)
      if (req.metodo === 'POST' && req.url.endsWith('/v1/pre-cadastros') && req.cabecalhos['idempotency-key']?.endsWith(':r2')) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({ id: 'erp-pre-2', status: 'vinculado', cliente_external_id: `${P}-CLI-ERP-2`, revisao: 2, updated_at: AGORA.toISOString() }),
        };
      }
      if (req.metodo === 'POST' && req.url.endsWith('/v1/pre-cadastros')) {
        return { status: 201, cabecalhos: {}, corpoTexto: JSON.stringify({ id: 'erp-pre-1', status: 'pendente' }) };
      }
      if (req.metodo === 'GET' && req.url.endsWith(`/v1/pre-cadastros/ext:${CLIENTE_UUID_R1}`)) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({ id: 'erp-pre-1', status: 'aprovado', cliente_external_id: `${P}-CLI-ERP-1`, revisao: 1, updated_at: AGORA.toISOString() }),
        };
      }

      // Notas fiscais (uma de homologação ignorada e uma de produção aceita)
      if (req.metodo === 'GET' && req.url.includes('/v1/notas-fiscais')) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: [
              { id: 'nf-homol', external_id: `${P}-NF-H`, cliente_external_id: `${P}-CLI-ERP-1`, numero: '1', serie: '1', ambiente: 'homologacao', conta_como_real: false, emitida_em: AGORA.toISOString(), total_cents: 1000 },
              {
                id: 'nf-prod',
                external_id: `${P}-NF-P`,
                cliente_external_id: `${P}-CLI-ERP-1`,
                numero: '4401',
                serie: '1',
                ambiente: 'producao',
                pedido_uuid: PEDIDO_UUID,
                emitida_em: AGORA.toISOString(),
                valor_total_cents: 19900,
                itens: [{ sequencia: 1, produto_external_id: `${P}-SKU-1`, produto_codigo: `${P}-SKU-1`, produto_nome: 'Filtro', unidade: 'UN', quantidade: 2, preco_unitario_cents: 9950, total_cents: 19900 }],
              },
            ],
            proximo_cursor: null,
            tem_mais: false,
            servidor_em: AGORA.toISOString(),
          }),
        };
      }

      return { status: 404, cabecalhos: {}, corpoTexto: '{}' };
    };

    const publicados: { nome: string; payload: unknown }[] = [];
    const ctxConsumidor = (agora = AGORA) => ({
      tenantId: A.tenantId,
      agora: () => agora,
      aplicarImediatamente: true,
      comTenant: <T,>(fn: (db: never, tx: never) => Promise<T>) =>
        comTenant(pool, A.tenantId, (db) =>
          fn(
            db as never,
            {
              publicar: async (evento: string | { nome: string }, payload: unknown) => {
                publicados.push({ nome: typeof evento === 'string' ? evento : evento.nome, payload });
              },
              consultar: vi.fn(),
              auditar: vi.fn(),
            } as never,
          ),
        ),
    });

    const consumidor = criarConsumidorErp({ chaves: CHAVES, portaHttp: portaErp, jitter: () => 0.5 });

    // 1) Delta paginado de `produtos`
    const delta = await consumidor.sincronizarRecursoDelta(ctxConsumidor(), 'produtos', { limite: 1 });
    expect(delta).toMatchObject({ status: 'sincronizado', recurso: 'produtos', paginas: 2, itensLidos: 2 });
    expect(delta.lotesCriados.length).toBe(2); // produto + produto_unidade

    // Verifica que produto entrou em `registro_atual` SEM `custo_cents` e SKU-2 inativado
    const { rows: prods } = await admin.query<{ external_id: string; ativo: boolean; payload: Record<string, unknown> }>(
      `select external_id, ativo, payload from integracao.registro_atual
        where tenant_id = $1 and entidade = 'produto' and external_id = any($2::text[]) order by external_id`,
      [A.tenantId, [`${P}-SKU-1`, `${P}-SKU-2`]],
    );
    expect(prods).toHaveLength(2);
    expect(prods[0]!.ativo).toBe(true);
    expect('custo_cents' in prods[0]!.payload).toBe(false);
    expect(prods[0]!.payload.arvore_catalogo).toEqual(['Suspensão', 'Amortecedores']);
    expect(prods[0]!.payload.categoria).toBe('Suspensão');
    expect(prods[1]!.ativo).toBe(false);

    // 2) Segunda chamada dentro da cadência (< 60 min para `produtos`) é respeitada como `ignorado_cadencia`
    const bloqueadoCadencia = await consumidor.sincronizarRecursoDelta(
      ctxConsumidor(new Date(AGORA.getTime() + 10 * 60_000)),
      'produtos',
    );
    expect(bloqueadoCadencia.status).toBe('ignorado_cadencia');

    // 3) Semeia pedido aprovado e dois pré-cadastros (r1 e r2) nas filas existentes
    const payloadPedido = {
      versao_contrato: VERSAO_CONTRATO,
      pedido_uuid: PEDIDO_UUID,
      cliente_external_id: `${P}-CLI-ERP-1`,
      vendedor_external_id: 'VEN-1',
      condicao_pagamento_erp: '30D',
      criado_em: AGORA.toISOString(),
      aprovado_em: AGORA.toISOString(),
      observacao: null,
      desconto_total_cents: 0,
      total_cents: 19900,
      tentativa: 1,
      itens: [
        {
          sequencia: 1,
          produto_external_id: `${P}-SKU-1`,
          quantidade: 2,
          preco_unitario_cents: 9950,
          desconto_cents: 0,
          total_cents: 19900,
        },
      ],
    };
    const payloadPre = (uuid: string, razao: string) => ({
      cliente_uuid: uuid,
      recebido_em: AGORA.toISOString(),
      razao_social: razao,
      nome_fantasia: null,
      documento: '11222333000181',
      inscricao_estadual: null,
      telefone: null,
      email: null,
      logradouro: 'Rua A',
      numero: '10',
      complemento: null,
      bairro: 'Centro',
      cidade: 'Manaus',
      uf: 'AM',
      cep: '69000000',
      latitude: null,
      longitude: null,
      filial_external_id: null,
    });

    await comTenant(pool, A.tenantId, async (db) => {
      await db.query(
        `insert into integracao.pedido_fila_erp (tenant_id, pedido_uuid, estado, payload, payload_origem, aprovado_em)
         values ($1, $2, 'pendente', $3::jsonb, $3::jsonb, $4::timestamptz)`,
        [A.tenantId, PEDIDO_UUID, JSON.stringify(payloadPedido), AGORA.toISOString()],
      );
      await db.query(
        `insert into integracao.cliente_fila_erp (tenant_id, cliente_uuid, estado, payload, recebido_em, revisao)
         values ($1, $2, 'pendente', $3::jsonb, $4::timestamptz, 1),
                ($1, $5, 'pendente', $6::jsonb, $4::timestamptz, 2)`,
        [
          A.tenantId,
          CLIENTE_UUID_R1,
          JSON.stringify(payloadPre(CLIENTE_UUID_R1, 'Oficina R1 Ltda')),
          AGORA.toISOString(),
          CLIENTE_UUID_R2,
          JSON.stringify(payloadPre(CLIENTE_UUID_R2, 'Oficina R2 Ltda')),
        ],
      );
    });

    // 4) Envia pedido aprovado (`POST /v1/pedidos` com `Idempotency-Key`) e consulta retorno faturado
    const envPed = await consumidor.enviarPedidosPendentes(ctxConsumidor());
    expect(envPed).toMatchObject({ enviados: 1, integradosImediatos: 1, rejeitados: 0, pausouConexao: false });
    expect(chamadasHttp.some((c) => c.metodo === 'POST' && c.idempotencyKey === `pedido:${PEDIDO_UUID}`)).toBe(true);

    // 5) Envia pré-cadastros (r1 = POST, r2 = POST) e consulta retorno do r1
    const envPre = await consumidor.enviarPreCadastrosPendentes(ctxConsumidor());
    expect(envPre).toMatchObject({ enviados: 2, decididosImediatos: 1, rejeitados: 0, pausouConexao: false });
    expect(chamadasHttp.some((c) => c.metodo === 'POST' && c.idempotencyKey === `pre-cadastro:${CLIENTE_UUID_R1}:r1`)).toBe(true);
    expect(chamadasHttp.some((c) => c.metodo === 'POST' && c.idempotencyKey === `pre-cadastro:${CLIENTE_UUID_R2}:r2`)).toBe(true);

    const retPre = await consumidor.consultarRetornoPreCadastro(ctxConsumidor(), { clienteUuid: CLIENTE_UUID_R1 });
    expect(retPre).toEqual({ status: 'aplicado', estadoAtual: 'vinculado' });
    expect(publicados.some((e) => e.nome === 'integracao.cliente.retorno_erp@1')).toBe(true);

    // 6) Consulta notas fiscais (homologação sem conta_como_real ignorada; produção gravada no lote)
    await admin.query(`insert into integracao.registro_atual (tenant_id, entidade, conector_id, external_id, hash, alterado_em)
      select tenant_id, 'cliente', id, $3, repeat('c', 64), $4::timestamptz from integracao.conector
       where tenant_id = $1 and identificador = $2`, [A.tenantId, IDENTIFICADOR_CONECTOR_CONSUMIDOR_ERP, `${P}-CLI-ERP-1`, AGORA.toISOString()]);
    expect(await consumidor.consultarNotasFiscais(ctxConsumidor())).toMatchObject({
      status: 'erro_backoff', codigoErro: 'AGUARDANDO_RETORNO_FISCAL', servidorEm: null,
    });
    faturamentoConfirmado = true;
    const nf = await consumidor.sincronizarRecursoDelta(ctxConsumidor(), 'notas-fiscais', { forcar: true });
    const errosNota = await admin.query('select campo,codigo,mensagem from integracao.lote_linha_erro where lote_id = any($1::uuid[])', [nf.lotesCriados]);
    expect(errosNota.rows).toEqual([]);
    expect(nf.status).toBe('sincronizado');
    expect(nf.itensLidos).toBe(2);
    expect(nf.lotesCriados).toHaveLength(1);
    const chamadasNf = chamadasHttp.filter((c) => c.metodo === 'GET' && c.url.includes('/v1/notas-fiscais'));
    expect(chamadasNf.length).toBeGreaterThanOrEqual(1);
    expect(chamadasNf.every((c) => c.url.includes('incluir_itens=true'))).toBe(true);
    const evNota = publicados.find((e) => e.nome === 'integracao.nota.atualizado@1');
    expect(evNota?.payload).toMatchObject({
      registro: {
        external_id: `${P}-NF-P`,
        itens: [{ sequencia: 1, produto_external_id: `${P}-SKU-1`, quantidade: 2, total_cents: 19900 }],
      },
    });
    const retorno = () => consumidor.consultarRetornoPedido(ctxConsumidor(), { pedidoUuid: PEDIDO_UUID });
    expect(await retorno()).toEqual({ status: 'repetido', estadoAtual: 'faturado_total' });
    const notas = await admin.query(`select numero_nf, itens_json from integracao.pedido_faturamento_nota
      where tenant_id = $1 and pedido_uuid = $2 order by numero_nf`, [A.tenantId, PEDIDO_UUID]);
    expect(notas.rows).toMatchObject(['4400', '4401'].map(numero_nf => ({ numero_nf, itens_json: [{ quantidade: 1, valor_cents: 9950 }] })));
    criticas = [{ codigo: 'CONFERENCIA', severidade: 'info', mensagem: 'Conferido', registrado_em: AGORA.toISOString() }];
    expect(await retorno()).toMatchObject({ status: 'aplicado', estadoAtual: 'faturado_total' });
    const posicao = await admin.query(`select posicao_operacional, criticas from integracao.pedido_fila_erp
      where tenant_id = $1 and pedido_uuid = $2`, [A.tenantId, PEDIDO_UUID]);
    expect(posicao.rows[0]).toMatchObject({ posicao_operacional: 'faturado', criticas });
    expect(await retorno()).toMatchObject({ status: 'repetido', estadoAtual: 'faturado_total' });
    canceladas.push('4401');
    expect(await retorno()).toMatchObject({ status: 'aplicado', estadoAtual: 'faturado_parcial' });
    expect(await retorno()).toMatchObject({ status: 'repetido', estadoAtual: 'faturado_parcial' });
    canceladas.push('4400');
    expect(await retorno()).toMatchObject({ status: 'aplicado', estadoAtual: 'integrado' });
    separarAposEstorno = true;
    expect(await retorno()).toMatchObject({ status: 'aplicado', estadoAtual: 'integrado' });
    expect(await retorno()).toMatchObject({ status: 'repetido', estadoAtual: 'integrado' });

  });

  it('troca de origem reinicia paginação, cadência e backoff; rotação da chave preserva o progresso', async () => {
    await limpar();
    const salvar = criarRotasConexaoErp({ chaves: CHAVES }).find((r) => r.metodo === 'PUT' && r.caminho === 'conexao-erp')!;
    const configurar = (origem: string, chave: string) => salvar.executar(ctxBko(A.tenantId, {
      corpo: ConexaoErpRestEntrada.parse({
        url_base: `https://${origem}.example.test`,
        conector_id: origem,
        chave_api: chave,
        cadencia_delta_min: 15,
        webhook_ativo: false,
      }),
    }));
    const origem1 = await configurar('erp-original', 'chave-ficticia-original-00000001') as ConexaoErpRestSalvarResposta;
    await rotaAlterarModo.executar(ctxBko(A.tenantId, {
      corpo: EmpresaModoAlterarEntrada.parse({ modo: 'em_virada_validacao', motivo: 'Configuração de teste' }),
    }));

    const consultas: URL[] = [];
    let responderOriginal: (() => void) | undefined;
    let responderUnitario: (() => void) | undefined;
    const consumidor = criarConsumidorErp({
      chaves: CHAVES,
      portaHttp: async (req) => {
        const url = new URL(req.url);
        consultas.push(url);
        const original = url.hostname === 'erp-original.example.test';
        if (original && url.pathname.endsWith('/ext:produto-antigo')) {
          await new Promise<void>((resolve) => { responderUnitario = resolve; });
          return {
            status: 200,
            cabecalhos: {},
            corpoTexto: JSON.stringify({ external_id: 'produto-antigo', sku: '123', nome: 'Produto antigo', unidade: 'UN' }),
          };
        }
        if (original && url.searchParams.has('cursor')) {
          if (consultas.length > 2) {
            await new Promise<void>((resolve) => { responderOriginal = resolve; });
          }
          return { status: 503, cabecalhos: {}, corpoTexto: '{}' };
        }
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: original ? [] : [{
              id: randomUUID(), external_id: `${P}-SKU-ERP-NOVO`, sku: '123', nome: 'Produto histórico',
              unidade: 'UN', updated_at: '2026-12-01T00:00:00.000Z',
            }],
            tem_mais: original,
            proximo_cursor: original ? 'pagina-do-erp-original' : null,
            servidor_em: AGORA.toISOString(),
          }),
        };
      },
    });
    const ctx = {
      tenantId: A.tenantId,
      agora: () => AGORA,
      comTenant: <T,>(fn: (db: never, tx: never) => Promise<T>) =>
        comTenant(pool, A.tenantId, (db) => fn(db as never, { publicar: vi.fn(), auditar: vi.fn() } as never)),
    };
    expect(await consumidor.sincronizarRecursoDelta(ctx, 'produtos', { maxPaginas: 1 })).toMatchObject({
      status: 'sincronizado', cursorFinal: 'pagina-do-erp-original',
    });
    const rotacionada = await configurar('erp-original', 'chave-ficticia-original-00000002') as ConexaoErpRestSalvarResposta;
    expect(rotacionada.conexao.id).toBe(origem1.conexao.id);
    expect((await consumidor.sincronizarRecursoDelta(ctx, 'produtos')).status).toBe('erro_backoff');
    expect(consultas[1]!.searchParams.get('cursor')).toBe('pagina-do-erp-original');
    expect((await consumidor.sincronizarRecursoDelta(ctx, 'produtos')).status).toBe('ignorado_cadencia');

    const chamadaAntiga = consumidor.sincronizarRecursoDelta(ctx, 'produtos', { forcar: true });
    await vi.waitFor(() => expect(responderOriginal).toBeDefined());
    const consultaUnitaria = consumidor.sincronizarRegistroUnitario(ctx, 'produtos', { externalId: 'produto-antigo' });
    await vi.waitFor(() => expect(responderUnitario).toBeDefined());
    const webhookOriginal = randomUUID();
    await admin.query(
      `insert into integracao.webhook_recebido (tenant_id, conexao_id, webhook_id, evento_nome)
       values ($1, $2, $3, 'plataforma.webhook.teste@v1')`,
      [A.tenantId, origem1.conexao.id, webhookOriginal],
    );
    try {
      const nova = await configurar('erp-novo', 'chave-ficticia-erp-novo-00000001') as ConexaoErpRestSalvarResposta;
      expect(nova.conexao.id).not.toBe(origem1.conexao.id);
      expect(await consumidor.sincronizarRecursoDelta(ctx, 'produtos')).toMatchObject({ status: 'enfileirado', itensLidos: 1 });
      const consultaNova = consultas.at(-1)!;
      expect(consultaNova.hostname).toBe('erp-novo.example.test');
      expect(consultaNova.searchParams.has('cursor')).toBe(false);
      expect(consultaNova.searchParams.has('alterado_desde')).toBe(false);
      expect((await consumidor.processarWebhooksPendentes(ctx)).processados).toBe(0);
    } finally {
      responderOriginal?.();
      responderUnitario?.();
      await chamadaAntiga;
    }
    expect(await consultaUnitaria).toEqual({ ok: false, lotesCriados: [], codigoErro: 'CONEXAO_SUBSTITUIDA' });
    const webhook = await admin.query('select status, erro from integracao.webhook_recebido where webhook_id = $1', [webhookOriginal]);
    expect(webhook.rows).toEqual([{ status: 'falhou', erro: 'CONEXAO_SUBSTITUIDA' }]);
    const estado = await admin.query(
      `select tentativas_falha from integracao.erp_cursor where tenant_id = $1 and recurso = 'produtos' and deleted_at is null`,
      [A.tenantId],
    );
    expect(estado.rows).toEqual([{ tentativas_falha: 0 }]);
  });

  async function prepararMonitor() {
    await limpar();

    const rotas = criarRotasConexaoErp({ chaves: CHAVES });
    const rotaGet = rotas.find((r) => r.metodo === 'GET' && r.caminho === 'conexao-erp')!;
    await rotas.find((r) => r.metodo === 'PUT' && r.caminho === 'conexao-erp')!.executar(
      ctxBko(A.tenantId, {
        corpo: ConexaoErpRestEntrada.parse({
          url_base: 'https://erp.macuxifdv.com.br',
          conector_id: `${P}-erp-monitor`,
          chave_api: 'mxe_chave_erp_monitor_0123456789ab',
          cadencia_delta_min: 15,
          webhook_ativo: false,
        }),
      }),
    );

    await rotaAlterarModo.executar(
      ctxBko(A.tenantId, { corpo: EmpresaModoAlterarEntrada.parse({ modo: 'em_virada_validacao', motivo: 'Iniciar virada' }) }),
    );
    await rotaAlterarModo.executar(
      ctxBko(A.tenantId, {
        corpo: EmpresaModoAlterarEntrada.parse({
          modo: 'consumidor_erp_rest',
          motivo: 'Ativar consumidor REST',
          reconciliacao_ok: true,
          pedido_teste_validado: true,
        }),
      }),
    );

    const ctxMon = {
      tenantId: A.tenantId,
      agora: () => AGORA,
      aplicarImediatamente: true,
      consultar: (async (def: { nome: string }) => {
        if (def.nome === 'core.filiais@1') {
          return {
            filiais: [{ id: randomUUID(), codigo: '0002', external_id: `${P}-FIL-EXISTENTE`, cnpj: '34028316000103' }],
            por_external_id: [],
          };
        }
        return { resultados: [], medidas: [], formas: [] };
      }) as never,
      comTenant: <T,>(fn: (db: never, tx: never) => Promise<T>) =>
        comTenant(pool, A.tenantId, (db) =>
          fn(
            db as never,
            {
              publicar: async () => undefined,
              consultar: vi.fn(),
              auditar: vi.fn(),
            } as never,
          ),
        ),
    };

    return { ctxMon, rotaGet };
  }

  it('RN-INT-32: rejeição antes da página final retém a marca, aguarda e relê sem duplicar a forma válida', async () => {
    const { ctxMon } = await prepararMonitor();
    const anterior = new Date(AGORA.getTime() - 3600_000);
    await admin.query(
      `insert into integracao.erp_cursor (tenant_id, conexao_id, recurso, cursor_opaco, servidor_em, ultimo_sucesso_em)
       select tenant_id, id, 'formas-pagamento', 'inicio', $2, $2 from integracao.conexao_erp_rest
        where tenant_id = $1 and deleted_at is null`,
      [A.tenantId, anterior],
    );
    const chamadas: string[] = [];
    let agora = AGORA;
    const ctx = { ...ctxMon, aplicarImediatamente: undefined, agora: () => agora };
    const portaHttp: PortaHttpErp = async ({ url }) => {
      const cursor = new URL(url).searchParams.get('cursor')!;
      chamadas.push(cursor);
      const primeira = cursor === 'inicio';
      const codigo = primeira ? '911' : '912';
      return {
        status: 200, cabecalhos: {},
        corpoTexto: JSON.stringify({
          itens: [{
            external_id: `${P}-FP-${codigo}`, codigo, ativo: true, updated_at: agora.toISOString(),
            nome: primeira && agora === AGORA ? '' : `Forma ${codigo}`,
          }],
          tem_mais: primeira, proximo_cursor: primeira ? 'fim' : null, servidor_em: agora.toISOString(),
        }),
      };
    };
    const consumidor = criarConsumidorErp({ chaves: CHAVES, portaHttp });
    const rodar = () => consumidor.sincronizarRecursoDelta(ctx, 'formas-pagamento');
    const aplicadas = async () => (await admin.query(
      `select external_id from integracao.registro_atual
        where tenant_id = $1 and entidade = 'forma_pagamento' and external_id like $2 and deleted_at is null order by 1`,
      [A.tenantId, `${P}-FP-%`],
    )).rows.map((r) => r.external_id);
    expect(await rodar()).toMatchObject({
      status: 'com_rejeicoes', paginas: 2, cursorFinal: 'inicio', servidorEm: anterior.toISOString(),
    });
    expect(await aplicadas()).toEqual([`${P}-FP-912`]);
    agora = new Date(AGORA.getTime() + 14 * 60_000);
    expect((await rodar()).status).toBe('ignorado_cadencia');
    expect(chamadas).toEqual(['inicio', 'fim']);
    agora = new Date(AGORA.getTime() + 15 * 60_000);
    expect(await rodar()).toMatchObject({ status: 'sincronizado', paginas: 2, cursorFinal: null, servidorEm: agora.toISOString() });
    expect(chamadas).toEqual(['inicio', 'fim', 'inicio', 'fim']);
    expect(await aplicadas()).toEqual([`${P}-FP-911`, `${P}-FP-912`]);
    expect((await rodar()).status).toBe('ignorado_cadencia');
  });

  it('CICLO-02/03 (Item 2A): transporte HTTP 200 com 3 linhas rejeitadas (filial, vendedor, cliente) separa Transporte HTTP vs Aplicação dos dados em GET /v1/integracao/conexao-erp', async () => {
    const { ctxMon, rotaGet } = await prepararMonitor();
    const portaHttpRejeicoes: PortaHttpErp = async (req) => {
      if (req.metodo === 'GET' && req.url.includes('/v1/filiais')) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: [
              {
                id: 'f-conflito',
                external_id: `${P}-FIL-CONFLITO`,
                codigo: '0002',
                nome: 'Filial 02 Conflito',
                cnpj: '11222333000181',
                logradouro: 'Av. Brasil',
                numero: '100',
                bairro: 'Centro',
                cep: '69000-000',
                cidade: 'Manaus',
                uf: 'AM',
                ativo: true,
                updated_at: AGORA.toISOString(),
              },
            ],
            proximo_cursor: null,
            tem_mais: false,
            servidor_em: AGORA.toISOString(),
          }),
        };
      }
      if (req.metodo === 'GET' && req.url.includes('/v1/vendedores')) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: [
              {
                id: 'v-rejeitado',
                external_id: `${P}-VEN-REJ`,
                nome: 'Vendedor Sem Filial Válida',
                email: `ven.${P}@exemplo.com.br`,
                filial_external_id: `${P}-FIL-CONFLITO`,
                ativo: true,
                updated_at: AGORA.toISOString(),
              },
            ],
            proximo_cursor: null,
            tem_mais: false,
            servidor_em: AGORA.toISOString(),
          }),
        };
      }
      if (req.metodo === 'GET' && req.url.includes('/v1/clientes')) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: [
              {
                id: 'c-rejeitado',
                external_id: `${P}-CLI-REJ`,
                razao_social: 'Cliente Sem Filial Válida Ltda',
                documento: '34028316000103',
                vendedor_external_id: `${P}-VEN-REJ`,
                filial_external_id: `${P}-FIL-CONFLITO`,
                ativo: true,
                updated_at: AGORA.toISOString(),
              },
            ],
            proximo_cursor: null,
            tem_mais: false,
            servidor_em: AGORA.toISOString(),
          }),
        };
      }
      return { status: 404, cabecalhos: {}, corpoTexto: '{}' };
    };

    const consumidor = criarConsumidorErp({ chaves: CHAVES, portaHttp: portaHttpRejeicoes, jitter: () => 0.5 });
    // Todos os 3 recursos retornam HTTP 200, mas cada um gera 1 linha rejeitada na aplicação
    expect((await consumidor.sincronizarRecursoDelta(ctxMon, 'filiais', { forcar: true })).status).toBe('com_rejeicoes');
    expect((await consumidor.sincronizarRecursoDelta(ctxMon, 'vendedores', { forcar: true })).status).toBe('com_rejeicoes');
    expect((await consumidor.sincronizarRecursoDelta(ctxMon, 'clientes', { forcar: true })).status).toBe('com_rejeicoes');

    const marcas = await admin.query(
      `select recurso, servidor_em, cursor_opaco, ultimo_sucesso_em, proxima_tentativa_em
         from integracao.erp_cursor where tenant_id = $1 and recurso = any($2::text[]) and deleted_at is null`,
      [A.tenantId, ['filiais', 'vendedores', 'clientes']],
    );
    expect(marcas.rows).toHaveLength(3);
    for (const marca of marcas.rows) {
      expect(marca).toMatchObject({ servidor_em: null, cursor_opaco: null, ultimo_sucesso_em: null });
      expect(marca.proxima_tentativa_em.getTime()).toBeGreaterThan(AGORA.getTime());
    }
    expect((await consumidor.sincronizarRecursoDelta(ctxMon, 'clientes')).status).toBe('ignorado_cadencia');
    const resGet = (await rotaGet.executar(ctxBko(A.tenantId))) as ConexaoErpRestResposta;
    expect(resGet.conexao).not.toBeNull();
    expect(resGet.conexao!.ultimo_status).toBe('transporte_ok_com_rejeicoes');
    expect(resGet.conexao!.transporte_http).toEqual({
      status: 'ok',
      recursos_com_falha: 0,
      tentativas_falha_total: 0,
      ultimo_erro_codigo: null,
    });
    expect(resGet.conexao!.aplicacao_dados).toBeDefined();
    expect(resGet.conexao!.aplicacao_dados!.status).toBe('com_rejeicoes');
    expect(resGet.conexao!.aplicacao_dados!.lotes_com_erro).toBeGreaterThanOrEqual(1);
    expect(resGet.conexao!.aplicacao_dados!.lotes_com_erro).toBe(3);
    expect(resGet.conexao!.aplicacao_dados!.linhas_rejeitadas).toBe(3);

    const afetados = resGet.conexao!.aplicacao_dados!.registros_afetados;
    expect(afetados).toHaveLength(3);
    expect(afetados).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entidade: 'filial',
          external_id: `${P}-FIL-CONFLITO`,
          campo: 'codigo',
          codigo: 'regra_invalida',
        }),
        expect.objectContaining({
          entidade: 'vendedor',
          external_id: `${P}-VEN-REJ`,
          campo: 'filial_external_id',
          codigo: 'referencia_ausente',
        }),
        expect.objectContaining({
          entidade: 'cliente',
          external_id: `${P}-CLI-REJ`,
          codigo: 'referencia_ausente',
        }),
      ]),
    );
    for (const item of afetados) {
      expect(item.mensagem.length).toBeGreaterThan(0);
      expect(item.ocorrido_em).toBeTruthy();
    }
  });

  it('Regressão 2B-01 (PG16 real): produto com ean "SEM GTIN" é aceito como null e evita rejeição em cascata de preços e estoque', async () => {
    const { ctxMon } = await prepararMonitor();
    const skuSemGtin = `${P}-SKU-SEMGTIN`;
    const filialExt = `${P}-FIL-GTIN`;

    const portaHttp: PortaHttpErp = async (req) => {
      if (req.url.includes('/v1/filiais')) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: [
              {
                id: 'f-gtin',
                external_id: filialExt,
                codigo: `FG${P.slice(-4)}`,
                nome: 'Filial Teste GTIN',
                cnpj: '45723174000110',
                logradouro: 'Rua A',
                numero: '1',
                bairro: 'Centro',
                cep: '69000-000',
                cidade: 'Manaus',
                uf: 'AM',
                ativo: true,
                updated_at: AGORA.toISOString(),
              },
            ],
            proximo_cursor: null,
            tem_mais: false,
            servidor_em: AGORA.toISOString(),
          }),
        };
      }
      if (req.url.includes('/v1/produtos')) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: [
              {
                id: 'p-sem-gtin',
                external_id: skuSemGtin,
                sku: skuSemGtin,
                ean: 'SEM GTIN',
                caixa_master_ean: '  sem gtin ',
                nome: 'Filtro Óleo Sem GTIN',
                unidade: 'UN',
                ativo: true,
                updated_at: AGORA.toISOString(),
              },
            ],
            proximo_cursor: null,
            tem_mais: false,
            servidor_em: AGORA.toISOString(),
          }),
        };
      }
      if (req.url.includes('/v1/precos')) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: [
              {
                id: 'pr-sem-gtin',
                external_id: `${P}-PRC-GTIN`,
                tabela_external_id: `${P}-TAB-1`,
                tabela_nome: 'Tabela Padrão',
                vigencia_inicio: '2026-12-01',
                produto_external_id: skuSemGtin,
                filial_external_id: filialExt,
                preco_cents: 4590,
                unidade: 'UN',
                ativo: true,
                updated_at: AGORA.toISOString(),
              },
            ],
            proximo_cursor: null,
            tem_mais: false,
            servidor_em: AGORA.toISOString(),
          }),
        };
      }
      if (req.url.includes('/v1/estoque')) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: [
              {
                id: 'est-sem-gtin',
                external_id: `${P}-EST-GTIN`,
                filial_external_id: filialExt,
                produto_external_id: skuSemGtin,
                saldo: 25,
                ativo: true,
                updated_at: AGORA.toISOString(),
              },
            ],
            proximo_cursor: null,
            tem_mais: false,
            servidor_em: AGORA.toISOString(),
          }),
        };
      }
      return { status: 200, cabecalhos: {}, corpoTexto: JSON.stringify({ itens: [], proximo_cursor: null, tem_mais: false, servidor_em: AGORA.toISOString() }) };
    };

    const ctxComUnidade: ContextoConsumidorErp = {
      ...ctxMon,
      consultar: (async (def: { nome: string }) => {
        if (def.nome === 'core.medidas@1') return { medidas: [{ sigla: 'UN', ativo: true }] };
        return { resultados: [], filiais: [], por_external_id: [], medidas: [], formas: [] };
      }) as never,
    };

    const consumidor = criarConsumidorErp({ chaves: CHAVES, portaHttp });
    expect((await consumidor.sincronizarRecursoDelta(ctxComUnidade, 'filiais', { forcar: true })).status).toBe('sincronizado');
    expect((await consumidor.sincronizarRecursoDelta(ctxComUnidade, 'produtos', { forcar: true })).status).toBe('sincronizado');
    expect((await consumidor.sincronizarRecursoDelta(ctxComUnidade, 'precos', { forcar: true })).status).toBe('sincronizado');
    expect((await consumidor.sincronizarRecursoDelta(ctxComUnidade, 'estoque', { forcar: true })).status).toBe('sincronizado');

    const { rows: prodRows } = await admin.query<{ external_id: string; payload: { ean: string | null; caixa_master_ean: string | null } }>(
      `select external_id, payload from integracao.registro_atual
        where tenant_id = $1 and entidade = 'produto' and external_id = $2 and deleted_at is null`,
      [A.tenantId, skuSemGtin],
    );
    expect(prodRows).toHaveLength(1);
    expect(prodRows[0]!.payload.ean).toBeNull();
    expect(prodRows[0]!.payload.caixa_master_ean).toBeNull();

    const { rows: dependentes } = await admin.query<{ entidade: string; external_id: string }>(
      `select entidade, external_id from integracao.registro_atual
        where tenant_id = $1 and external_id = any($2::text[]) and deleted_at is null order by entidade`,
      [A.tenantId, [`${P}-PRC-GTIN`, `${P}-EST-GTIN`]],
    );
    expect(dependentes).toEqual([
      { entidade: 'estoque', external_id: `${P}-EST-GTIN` },
      { entidade: 'preco', external_id: `${P}-PRC-GTIN` },
    ]);
  });

  it('Regressão 2B-04 (PG16 real): retorno de pré-cadastro com cliente_external_id grava código externo (não UUID) e delta seguinte de clientes converge para o mesmo external_id sem duplicar', async () => {
    const { ctxMon } = await prepararMonitor();
    const preUuid = randomUUID();
    const erpClienteUuid = randomUUID();
    const cliExternalId = `${P}-CLI-123`;
    const eventosPublicados: Array<{ nome: string; payload: Record<string, unknown> }> = [];

    const ctxComEventos: ContextoConsumidorErp = {
      ...ctxMon,
      comTenant: (fn) =>
        comTenant(pool, A.tenantId, (db) =>
          fn(
            db,
            {
              publicar: async (def: { nome: string }, payload: unknown) => {
                eventosPublicados.push({ nome: def.nome, payload: payload as Record<string, unknown> });
                return {} as never;
              },
              consultar: async () => ({ resultados: [], filiais: [], medidas: [], formas: [] }) as never,
              auditar: async () => undefined,
            } as never,
          ),
        ),
    };

    // Insere pré-cadastro pendente na fila e envia ao ERP (fluxo completo real)
    await comTenant(pool, A.tenantId, async (db) => {
      await db.query(
        `insert into integracao.cliente_fila_erp (tenant_id, cliente_uuid, estado, payload, recebido_em, revisao)
         values ($1, $2, 'pendente', $3::jsonb, $4::timestamptz, 1)`,
        [
          A.tenantId,
          preUuid,
          JSON.stringify({
            cliente_uuid: preUuid,
            recebido_em: AGORA.toISOString(),
            razao_social: 'Auto Peças Convergente Ltda',
            documento: '11222333000181',
            vendedor_external_id: `${P}-VEN-2B04`,
          }),
          AGORA.toISOString(),
        ],
      );
    });

    const portaHttp: PortaHttpErp = async (req) => {
      if (req.metodo === 'POST' && req.url.endsWith('/v1/pre-cadastros')) {
        return {
          status: 201,
          cabecalhos: {},
          corpoTexto: JSON.stringify({ id: 'erp-pre-2b04', external_id: preUuid, status: 'pendente' }),
        };
      }
      if (req.metodo === 'GET' && req.url.includes('/v1/pre-cadastros/erp-pre-2b04')) {
        // Resposta real do ERP após PR #1761: devolve external_id (sem cliente_uuid), cliente_id (UUID) e cliente_external_id
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            id: 'erp-pre-2b04',
            external_id: preUuid,
            status: 'vinculado',
            cliente_id: erpClienteUuid,
            cliente_external_id: cliExternalId,
            updated_at: AGORA.toISOString(),
          }),
        };
      }
      if (req.metodo === 'GET' && req.url.includes('/v1/vendedores')) {
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: [
              {
                id: 'v-2b04',
                external_id: `${P}-VEN-2B04`,
                nome: 'Vendedor 2B04',
                ativo: true,
                updated_at: AGORA.toISOString(),
              },
            ],
            proximo_cursor: null,
            tem_mais: false,
            servidor_em: AGORA.toISOString(),
          }),
        };
      }
      if (req.metodo === 'GET' && req.url.includes('/v1/clientes')) {
        // Delta seguinte de clientes do ERP traz o MESMO cliente com id=UUID e external_id='...-CLI-123'
        return {
          status: 200,
          cabecalhos: {},
          corpoTexto: JSON.stringify({
            itens: [
              {
                id: erpClienteUuid,
                external_id: cliExternalId,
                razao_social: 'Auto Peças Convergente Ltda',
                documento: '11222333000181',
                vendedor_external_id: `${P}-VEN-2B04`,
                ativo: true,
                updated_at: AGORA.toISOString(),
              },
            ],
            proximo_cursor: null,
            tem_mais: false,
            servidor_em: AGORA.toISOString(),
          }),
        };
      }
      return { status: 200, cabecalhos: {}, corpoTexto: JSON.stringify({ itens: [], proximo_cursor: null, tem_mais: false, servidor_em: AGORA.toISOString() }) };
    };

    const consumidor = criarConsumidorErp({ chaves: CHAVES, portaHttp });

    // 1) Envia pré-cadastro pendente ao ERP e depois consulta retorno (via preCadastroErpId, igual webhook fino do ERP)
    const enviado = await consumidor.enviarPreCadastrosPendentes(ctxComEventos);
    expect(enviado).toMatchObject({ enviados: 1, decididosImediatos: 0, rejeitados: 0 });

    const ret = await consumidor.consultarRetornoPreCadastro(ctxComEventos, { preCadastroErpId: 'erp-pre-2b04' });
    expect(ret).toEqual({ status: 'aplicado', estadoAtual: 'vinculado' });

    const { rows: filaRows } = await admin.query<{ estado: string; external_id: string | null }>(
      `select estado, external_id from integracao.cliente_fila_erp where tenant_id = $1 and cliente_uuid = $2`,
      [A.tenantId, preUuid],
    );
    expect(filaRows[0]).toEqual({ estado: 'vinculado', external_id: cliExternalId });
    expect(filaRows[0]!.external_id).not.toBe(erpClienteUuid);

    const evRetorno = eventosPublicados.find((e) => e.nome === 'integracao.cliente.retorno_erp@1');
    expect(evRetorno?.payload).toMatchObject({
      cliente_id: preUuid,
      status: 'vinculado',
      external_id: cliExternalId,
    });

    // 2) Delta seguinte de clientes converge para o MESMO external_id (`cliExternalId`), sem criar registro com UUID
    expect((await consumidor.sincronizarRecursoDelta(ctxComEventos, 'vendedores', { forcar: true })).status).toBe('sincronizado');
    expect((await consumidor.sincronizarRecursoDelta(ctxComEventos, 'clientes', { forcar: true })).status).toBe('sincronizado');

    const { rows: clientesHub } = await admin.query<{ external_id: string }>(
      `select external_id from integracao.registro_atual
        where tenant_id = $1 and entidade = 'cliente' and external_id in ($2, $3) and deleted_at is null`,
      [A.tenantId, cliExternalId, erpClienteUuid],
    );
    expect(clientesHub).toEqual([{ external_id: cliExternalId }]);

    // Limpeza local do registro de cliente_fila_erp criado com UUID aleatório
    await admin.query('delete from integracao.cliente_fila_erp where tenant_id = $1 and cliente_uuid = $2', [A.tenantId, preUuid]);
  });
});
