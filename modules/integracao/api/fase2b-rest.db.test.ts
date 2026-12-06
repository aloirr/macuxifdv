/**
 * Integração da Fase 2B (`T-0227`, ADR 0089) × Postgres real com RLS:
 * - `RN-INT-24` / `RN-INT-33`: `GET/PUT /v1/integracao/modo`, máquina de estados, auditoria, isolamento por tenant e
 *   trava anti-duplicidade `409 Conflict` (`EM_VIRADA_VALIDACAO` / `MODO_CONSUMIDOR_ERP_ATIVO`) nas escritas do Hub
 *   (`POST /lotes`, `POST /reconciliacoes`, `POST /pedidos/:uuid/retorno`, `POST /clientes/:uuid/retorno`), mantendo
 *   liberados os 3 recursos exclusivos do FDV (`rota`, `transportadora`, `tabela_escalonada`) e `POST /sinal`.
 * - `RN-INT-26` / `RN-INT-27`: criação, listagem, edição e rotação de credenciais com `nome` e `escopos[]`, preservação
 *   de chaves legadas `['integracao.v1']` e bloqueio `403 ESCOPO_INSUFICIENTE` em escrita sem permissão.
 * - `RN-INT-25`: helper `executarComIdempotenciaApi` na tabela `integracao.idempotencia_api` (retenção 24 h, replay com
 *   `Idempotency-Replayed: true`, `409 CONFLITO` em divergência e renovação após expiração).
 *
 * Pula sem Postgres; com MACUXI_PG_EXIGIR=1 falha.
 */
import { randomUUID } from 'node:crypto';
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ConectorAtualizar,
  ConectorCriar,
  EmpresaModoAlterarEntrada,
  QueryConsultaLote,
  ReconciliacaoEnvio,
  RetornoCliente,
  RetornoErp,
  SinalConector,
  VERSAO_CONTRATO,
  type ConectorCriado,
  type ConectorResumo,
  type EmpresaModoResumo,
} from '../contracts';
import { criarAutenticacaoHub } from './autenticacao';
import { criarRotasConectores } from './bko-conectores';
import { rotaAlterarModo, rotaLerModo } from './bko-modo';
import { executarComIdempotenciaApi } from './idempotencia-api';
import { retornoCliente } from './rotas-clientes';
import { consultarLote, enviarLote, enviarReconciliacao } from './rotas-lotes';
import { retornoPedido, sinalDeVida } from './rotas-pedidos';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const P = `f2b${randomUUID().slice(0, 6)}`;
const PEPPER = 'pepper-ficticio-fase2b-0123456789abcdef0123456789';
const AGORA = new Date('2026-12-04T15:00:00.000Z');

const rotasConectores = criarRotasConectores({ pepper: () => PEPPER });
const rotaConector = (metodo: string, caminho: string) => rotasConectores.find((r) => r.metodo === metodo && r.caminho === caminho)!;

describe.skipIf(semBanco())('T-0227 Fase 2B × Postgres (RN-INT-24, RN-INT-25, RN-INT-26, RN-INT-33)', () => {
  let pool: pg.Pool;
  let admin: pg.Client;
  const auditorias: unknown[] = [];
  const desativados: string[] = [];
  let conectorGranular: ConectorCriado;
  let conectorLegado: ConectorCriado;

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

  const lerModo = (tenantId: string) => rotaLerModo.executar(ctxBko(tenantId)) as Promise<EmpresaModoResumo>;
  const alterarModo = (tenantId: string, corpo: Record<string, unknown>) =>
    rotaAlterarModo.executar(ctxBko(tenantId, { corpo: EmpresaModoAlterarEntrada.parse(corpo) })) as Promise<EmpresaModoResumo>;

  const ctxHub = (tenantId: string, conector: { id: string; identificador: string; entidades: string[]; recebe_pedidos: boolean; escopos?: string[] }, extra: Record<string, unknown> = {}) =>
    ({
      tenantId,
      conector: { ...conector, credencial_id: randomUUID(), situacao_chave: 'ativa' },
      cabecalhos: { 'idempotency-key': `chave-idemp-${randomUUID().replaceAll('-', '')}` },
      corpo: {},
      query: {},
      params: {},
      bytesCorpo: 256,
      parametros: () => ({}),
      agora: () => AGORA,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      comTenant: (fn: (db: pg.PoolClient, tx: unknown) => Promise<unknown>) =>
        comTenant(pool, tenantId, (db) => fn(db, { publicar: vi.fn(async () => undefined) })),
      ...extra,
    }) as never;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();

    // Limpa modo prévio dos tenants de teste (ausência de linha = hub_proprio)
    await admin.query('delete from integracao.empresa_modo where tenant_id = any($1)', [[A.tenantId, B.tenantId]]);
    // Libera topologia de entidades nos tenants de teste durante o arquivo
    const { rows: semeados } = await admin.query<{ id: string }>(
      'update integracao.conector set ativo = false where tenant_id = any($1) and ativo and deleted_at is null returning id',
      [[A.tenantId, B.tenantId]],
    );
    desativados.push(...semeados.map((r) => r.id));

    conectorGranular = (await rotaConector('POST', 'conectores').executar(
      ctxBko(A.tenantId, {
        corpo: ConectorCriar.parse({
          conector_id: `${P}-rest`,
          nome: 'ERP REST Granular',
          tipo: 'nuvem',
          recebe_pedidos: false,
          entidades: ['produto', 'cliente'],
          escopos: ['produtos:ler', 'produtos:lote'],
          nome_credencial: 'Chave Produtos ERP',
        }),
      }),
    )) as ConectorCriado;

    conectorLegado = (await rotaConector('POST', 'conectores').executar(
      ctxBko(A.tenantId, {
        corpo: ConectorCriar.parse({
          conector_id: `${P}-legado`,
          nome: 'Conector Clássico',
          tipo: 'conector',
          recebe_pedidos: true,
          entidades: ['vendedor', 'rota'],
        }),
      }),
    )) as ConectorCriado;
  });

  afterAll(async () => {
    if (admin) {
      await admin.query('delete from integracao.empresa_modo where tenant_id = any($1)', [[A.tenantId, B.tenantId]]);
      await admin.query('delete from integracao.idempotencia_api where tenant_id = any($1) and chave like $2', [[A.tenantId, B.tenantId], `${P}%`]);
      await admin.query('delete from integracao.lote_staging where lote_id in (select id from integracao.lote where conector_id in (select id from integracao.conector where identificador like $1))', [`${P}%`]);
      await admin.query('delete from integracao.lote where conector_id in (select id from integracao.conector where identificador like $1)', [`${P}%`]);
      await admin.query('delete from integracao.credencial where conector_id in (select id from integracao.conector where identificador like $1)', [`${P}%`]);
      await admin.query('delete from integracao.conector where identificador like $1', [`${P}%`]);
      if (desativados.length > 0) {
        await admin.query('update integracao.conector set ativo = true where id = any($1)', [desativados]);
      }
    }
    await admin?.end();
    await pool?.end();
  });

  it('RN-INT-26 / RN-INT-27: persiste nome e escopos[] na criação, expõe na listagem, permite edição e herda na rotação mantendo legado integracao.v1', async () => {
    expect(conectorGranular.chave.escopos).toEqual(['produtos:ler', 'produtos:lote']);
    expect(conectorGranular.chave.nome).toBe('Chave Produtos ERP');
    expect(conectorGranular.conector.chave?.escopos).toEqual(['produtos:ler', 'produtos:lote']);
    expect(conectorGranular.conector.chave?.nome).toBe('Chave Produtos ERP');

    // Legado sem escopos explícitos nasce com ['integracao.v1']
    expect(conectorLegado.chave.escopos).toEqual(['integracao.v1']);
    expect(conectorLegado.conector.chave?.escopos).toEqual(['integracao.v1']);

    // Listagem devolve nome e escopos[]
    const lista = (await rotaConector('GET', 'conectores').executar(ctxBko(A.tenantId, { query: {} }))) as { itens: ConectorResumo[] };
    const achado = lista.itens.find((x) => x.id === conectorGranular.conector.id);
    expect(achado?.chave?.nome).toBe('Chave Produtos ERP');
    expect(achado?.chave?.escopos).toEqual(['produtos:ler', 'produtos:lote']);

    // PATCH atualiza escopos[] e nome sem rotacionar a chave
    const atualizado = (await rotaConector('PATCH', 'conectores/:id').executar(
      ctxBko(A.tenantId, {
        params: { id: conectorGranular.conector.id },
        corpo: ConectorAtualizar.parse({
          escopos: ['produtos:ler', 'produtos:lote', 'clientes:ler'],
          nome_credencial: 'Chave Produtos e Clientes',
        }),
      }),
    )) as ConectorResumo;
    expect(atualizado.chave?.escopos).toEqual(['produtos:ler', 'produtos:lote', 'clientes:ler']);
    expect(atualizado.chave?.nome).toBe('Chave Produtos e Clientes');

    // Rotação sem escopos/nome no corpo herda da chave atual anterior
    const rotacionada = await rotaConector('POST', 'conectores/:id/chave').executar(
      ctxBko(A.tenantId, { params: { id: conectorGranular.conector.id }, corpo: { convivencia_min: 60 } }),
    );
    expect(rotacionada).toMatchObject({
      escopos: ['produtos:ler', 'produtos:lote', 'clientes:ler'],
      nome: 'Chave Produtos e Clientes',
    });
  });

  it('RN-INT-26: enviarLote exige escopo <recurso>:lote para credencial granular (403 ESCOPO_INSUFICIENTE) e aceita legado integracao.v1', async () => {
    const envelopeCliente = {
      versao_contrato: VERSAO_CONTRATO,
      entidade: 'cliente',
      modo: 'delta',
      enviado_em: AGORA.toISOString(),
      registros: [{ external_id: 'CLI-1', alterado_em: AGORA.toISOString(), razao_social: 'Cliente Teste' }],
    };

    // Credencial granular tem apenas clientes:ler (sem clientes:lote) -> 403 ESCOPO_INSUFICIENTE
    await expect(
      enviarLote(
        ctxHub(
          A.tenantId,
          { id: conectorGranular.conector.id, identificador: conectorGranular.conector.conector_id, entidades: ['produto', 'cliente'], recebe_pedidos: false, escopos: ['produtos:ler', 'produtos:lote', 'clientes:ler'] },
          { corpo: envelopeCliente },
        ),
      ),
    ).rejects.toMatchObject({ status: 403, corpo: { codigo: 'ESCOPO_INSUFICIENTE' } });
  });

  it('RN-INT-24 / RN-INT-33: gestão do modo da empresa + trava anti-duplicidade 409 nas escritas do Hub mantendo exclusivos FDV e /sinal liberados', async () => {
    // Sem linha em integracao.empresa_modo => hub_proprio (retrocompatível)
    const inicialA = await lerModo(A.tenantId);
    expect(inicialA).toMatchObject({
      modo: 'hub_proprio',
      origem: 'padrao',
      transicoes_permitidas: ['em_virada_validacao', 'compatibilidade_maxpedido'],
    });

    // Salto direto hub_proprio -> consumidor_erp_rest recusado com 409
    await expect(alterarModo(A.tenantId, { modo: 'consumidor_erp_rest' })).rejects.toMatchObject({
      status: 409,
      codigo: 'transicao_nao_permitida',
    });

    // Inicia virada: hub_proprio -> em_virada_validacao
    const emVirada = await alterarModo(A.tenantId, { modo: 'em_virada_validacao', motivo: 'Início da virada piloto' });
    expect(emVirada).toMatchObject({
      modo: 'em_virada_validacao',
      origem: 'configurado',
      motivo: 'Início da virada piloto',
      reconciliacao_ok: false,
      transicoes_permitidas: ['consumidor_erp_rest', 'hub_proprio'],
    });
    expect(emVirada.virada_iniciada_em).toBeTruthy();

    // Multi-tenant RLS: tenant B continua em hub_proprio
    expect((await lerModo(B.tenantId)).modo).toBe('hub_proprio');

    const envelopeVendedor = {
      versao_contrato: VERSAO_CONTRATO,
      entidade: 'vendedor',
      modo: 'delta',
      enviado_em: AGORA.toISOString(),
      registros: [{ external_id: 'V-1', alterado_em: AGORA.toISOString(), nome: 'Vendedor 1' }],
    };
    const envelopeRota = {
      versao_contrato: VERSAO_CONTRATO,
      entidade: 'rota',
      modo: 'delta',
      enviado_em: AGORA.toISOString(),
      registros: [{ external_id: 'R-1', alterado_em: AGORA.toISOString(), vendedor_external_id: 'V-1', nome: 'Rota Centro', paradas: [] }],
    };

    const conectorA = { id: conectorLegado.conector.id, identificador: conectorLegado.conector.conector_id, entidades: ['vendedor', 'rota'], recebe_pedidos: true, escopos: ['integracao.v1'] };

    // Em em_virada_validacao: escrita de entidade alinhada ao ERP -> 409 EM_VIRADA_VALIDACAO
    await expect(enviarLote(ctxHub(A.tenantId, conectorA, { corpo: envelopeVendedor }))).rejects.toMatchObject({
      status: 409,
      corpo: { codigo: 'EM_VIRADA_VALIDACAO', detalhes: { modo_atual: 'em_virada_validacao', entidade: 'vendedor' } },
    });

    // Promoção sem reconciliacao_ok / pedido_teste_validado -> 409
    await expect(alterarModo(A.tenantId, { modo: 'consumidor_erp_rest', reconciliacao_ok: false, pedido_teste_validado: true })).rejects.toMatchObject({
      status: 409,
      codigo: 'reconciliacao_pendente',
    });
    await expect(alterarModo(A.tenantId, { modo: 'consumidor_erp_rest', reconciliacao_ok: true, pedido_teste_validado: false })).rejects.toMatchObject({
      status: 409,
      codigo: 'pedido_teste_pendente',
    });

    // Promove para consumidor_erp_rest com ambas pré-condições válidas
    const consumidor = await alterarModo(A.tenantId, {
      modo: 'consumidor_erp_rest',
      motivo: 'Paridade 100% validada',
      reconciliacao_ok: true,
      pedido_teste_validado: true,
    });
    expect(consumidor).toMatchObject({
      modo: 'consumidor_erp_rest',
      reconciliacao_ok: true,
      transicoes_permitidas: ['hub_proprio'],
    });
    expect(consumidor.virada_concluida_em).toBeTruthy();

    // Em consumidor_erp_rest: lote de entidade alinhada -> 409 MODO_CONSUMIDOR_ERP_ATIVO
    await expect(enviarLote(ctxHub(A.tenantId, conectorA, { corpo: envelopeVendedor }))).rejects.toMatchObject({
      status: 409,
      corpo: { codigo: 'MODO_CONSUMIDOR_ERP_ATIVO', detalhes: { modo_atual: 'consumidor_erp_rest', entidade: 'vendedor' } },
    });

    // Reconciliação de entidade alinhada -> 409 MODO_CONSUMIDOR_ERP_ATIVO
    await expect(
      enviarReconciliacao(
        ctxHub(A.tenantId, conectorA, {
          corpo: ReconciliacaoEnvio.parse({ versao_contrato: VERSAO_CONTRATO, entidade: 'vendedor', data_referencia: '2026-12-04', contagem: 1, soma: null }),
        }),
      ),
    ).rejects.toMatchObject({ status: 409, corpo: { codigo: 'MODO_CONSUMIDOR_ERP_ATIVO' } });

    // Retorno de pedido e retorno de cliente -> 409 MODO_CONSUMIDOR_ERP_ATIVO
    const pedUuid = randomUUID();
    await expect(
      retornoPedido(
        ctxHub(A.tenantId, conectorA, {
          params: { pedido_uuid: pedUuid },
          corpo: RetornoErp.parse({ versao_contrato: VERSAO_CONTRATO, pedido_uuid: pedUuid, status: 'integrado', numero_erp: 'PV-1', ocorrido_em: AGORA.toISOString() }),
        }),
      ),
    ).rejects.toMatchObject({ status: 409, corpo: { codigo: 'MODO_CONSUMIDOR_ERP_ATIVO' } });

    const cliUuid = randomUUID();
    await expect(
      retornoCliente(
        ctxHub(A.tenantId, conectorA, {
          params: { cliente_uuid: cliUuid },
          corpo: RetornoCliente.parse({ versao_contrato: VERSAO_CONTRATO, cliente_uuid: cliUuid, status: 'vinculado', external_id: 'C-1', ocorrido_em: AGORA.toISOString() }),
        }),
      ),
    ).rejects.toMatchObject({ status: 409, corpo: { codigo: 'MODO_CONSUMIDOR_ERP_ATIVO' } });

    // Recurso exclusivo do FDV (`rota`) CONTINUA liberado (202) mesmo em consumidor_erp_rest!
    const respRota = await enviarLote(ctxHub(A.tenantId, conectorA, { corpo: envelopeRota }));
    expect(respRota.opcoes.status).toBe(202);

    // POST /sinal CONTINUA liberado mesmo em consumidor_erp_rest!
    const respSinal = await sinalDeVida(
      ctxHub(A.tenantId, conectorA, {
        corpo: SinalConector.parse({
          conector_id: conectorA.identificador,
          versao_conector: '1.6.0',
          versao_contrato: VERSAO_CONTRATO,
          em: AGORA.toISOString(),
          fila: [],
          entidades: [],
        }),
      }),
      null,
    );
    expect(respSinal.conector_id).toBe(conectorA.identificador);

    // Rollback controlado para hub_proprio exige worker_erp_pausado !== false
    await expect(alterarModo(A.tenantId, { modo: 'hub_proprio', worker_erp_pausado: false })).rejects.toMatchObject({
      status: 409,
      codigo: 'worker_erp_ativo',
    });
    const revertido = await alterarModo(A.tenantId, { modo: 'hub_proprio', worker_erp_pausado: true, motivo: 'Rollback controlado' });
    expect(revertido.modo).toBe('hub_proprio');

    // Após rollback para hub_proprio, lote alinhado volta a ser aceito (202)
    const respVendedor = await enviarLote(ctxHub(A.tenantId, conectorA, { corpo: envelopeVendedor }));
    expect(respVendedor.opcoes.status).toBe(202);

    // Auditorias gravadas nas transições
    const audModos = auditorias.filter((a) => (a as { acao?: string }).acao === 'integracao.empresa_modo.alterar');
    expect(audModos.length).toBeGreaterThanOrEqual(3);
  });

  it('RN-INT-25: executarComIdempotenciaApi garante retenção 24 h, replay com Idempotency-Replayed, 409 CONFLITO e renovação após expiração', async () => {
    const chave = `${P}-idemp-unitaria-0001`;
    let execucoes = 0;

    // 1ª execução: grava e devolve resposta nova
    const r1 = await comTenant(pool, A.tenantId, (db) =>
      executarComIdempotenciaApi(db, {
        tenantId: A.tenantId,
        conectorId: conectorGranular.conector.id,
        chave,
        metodo: 'POST',
        caminho: '/integracao/v1/produtos',
        corpo: { external_id: 'SKU-1', nome: 'Filtro de Óleo' },
        agora: AGORA,
        executar: async () => {
          execucoes += 1;
          return { status: 201, resposta: { id: 'prod-1', external_id: 'SKU-1' } };
        },
      }),
    );
    expect(r1).toEqual({ repetido: false, status: 201, resposta: { id: 'prod-1', external_id: 'SKU-1' }, cabecalhos: {} });
    expect(execucoes).toBe(1);

    // 2ª execução com mesma chave e corpo equivalente (ordem diferente das chaves) -> replay sem reexecutar
    const r2 = await comTenant(pool, A.tenantId, (db) =>
      executarComIdempotenciaApi(db, {
        tenantId: A.tenantId,
        conectorId: conectorGranular.conector.id,
        chave,
        metodo: 'POST',
        caminho: '/integracao/v1/produtos',
        corpo: { nome: 'Filtro de Óleo', external_id: 'SKU-1' },
        agora: new Date(AGORA.getTime() + 60_000),
        executar: async () => {
          execucoes += 1;
          return { status: 201, resposta: { id: 'nao-deve-rodar' } };
        },
      }),
    );
    expect(r2).toEqual({
      repetido: true,
      status: 201,
      resposta: { id: 'prod-1', external_id: 'SKU-1' },
      cabecalhos: { 'idempotency-replayed': 'true' },
    });
    expect(execucoes).toBe(1);

    // 3ª execução com mesma chave e corpo diferente dentro das 24 h -> 409 CONFLITO
    await expect(
      comTenant(pool, A.tenantId, (db) =>
        executarComIdempotenciaApi(db, {
          tenantId: A.tenantId,
          conectorId: conectorGranular.conector.id,
          chave,
          metodo: 'POST',
          caminho: '/integracao/v1/produtos',
          corpo: { external_id: 'SKU-1', nome: 'Outro Produto' },
          agora: new Date(AGORA.getTime() + 120_000),
          executar: async () => ({ status: 201, resposta: {} }),
        }),
      ),
    ).rejects.toMatchObject({ status: 409, corpo: { codigo: 'CONFLITO' } });

    // 4ª execução após 24 h (expirada) -> substitui registro e executa novamente
    const apos24h = new Date(AGORA.getTime() + 24 * 3_600_000 + 1000);
    const r4 = await comTenant(pool, A.tenantId, (db) =>
      executarComIdempotenciaApi(db, {
        tenantId: A.tenantId,
        conectorId: conectorGranular.conector.id,
        chave,
        metodo: 'POST',
        caminho: '/integracao/v1/produtos',
        corpo: { external_id: 'SKU-1', nome: 'Produto Renovado' },
        agora: apos24h,
        executar: async () => {
          execucoes += 1;
          return { status: 200, resposta: { id: 'prod-1', renovado: true } };
        },
      }),
    );
    expect(r4).toEqual({ repetido: false, status: 200, resposta: { id: 'prod-1', renovado: true }, cabecalhos: {} });
    expect(execucoes).toBe(2);
  });

  it('RN-INT-26 (0124): autenticar() lê escopos e nome direto de integracao.autenticar_chave($1) no Postgres real', async () => {
    const auth = criarAutenticacaoHub({ pepper: () => PEPPER });
    const semTenant = async <T>(fn: (db: pg.PoolClient) => Promise<T>): Promise<T> => {
      const cli = await pool.connect();
      try {
        return await fn(cli);
      } finally {
        cli.release();
      }
    };

    const resGranular = await auth.autenticar({
      cabecalhos: {
        authorization: `Bearer ${conectorGranular.chave.chave}`,
        'x-macuxi-conector-id': conectorGranular.conector.conector_id,
      },
      ip: '198.51.100.10',
      rota: 'enviar_lote',
      agora: () => AGORA,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      semTenant: semTenant as never,
    });
    expect(resGranular).toMatchObject({
      ok: true,
      tenantId: A.tenantId,
      conector: {
        id: conectorGranular.conector.id,
        escopos: ['produtos:ler', 'produtos:lote', 'clientes:ler'],
      },
    });

    const resLegado = await auth.autenticar({
      cabecalhos: {
        authorization: `Bearer ${conectorLegado.chave.chave}`,
        'x-macuxi-conector-id': conectorLegado.conector.conector_id,
      },
      ip: '198.51.100.10',
      rota: 'enviar_lote',
      agora: () => AGORA,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      semTenant: semTenant as never,
    });
    expect(resLegado).toMatchObject({
      ok: true,
      tenantId: A.tenantId,
      conector: {
        id: conectorLegado.conector.id,
        escopos: ['integracao.v1'],
      },
    });
  });

  it('RN-INT-26: consultarLote exige <recurso>:ler para credencial granular (403 ESCOPO_INSUFICIENTE) e libera com escopo ou legado', async () => {
    const envelopeProduto = {
      versao_contrato: VERSAO_CONTRATO,
      entidade: 'produto',
      modo: 'delta',
      enviado_em: AGORA.toISOString(),
      registros: [{ external_id: `${P}-PROD-1`, alterado_em: AGORA.toISOString(), nome: 'Filtro de Ar', sku: `${P}-SKU-1`, unidade_padrao: 'UN' }],
    };

    // Envia lote de produto com credencial que possui `produtos:lote`
    const aceito = await enviarLote(
      ctxHub(
        A.tenantId,
        { id: conectorGranular.conector.id, identificador: conectorGranular.conector.conector_id, entidades: ['produto', 'cliente'], recebe_pedidos: false, escopos: ['produtos:lote'] },
        { corpo: envelopeProduto },
      ),
    );
    const loteId = (aceito.corpo as { lote_id: string }).lote_id;
    const query = QueryConsultaLote.parse({});

    // Credencial granular com apenas `produtos:lote` (sem `produtos:ler`) -> 403 ESCOPO_INSUFICIENTE
    await expect(
      consultarLote(
        ctxHub(
          A.tenantId,
          { id: conectorGranular.conector.id, identificador: conectorGranular.conector.conector_id, entidades: ['produto', 'cliente'], recebe_pedidos: false, escopos: ['produtos:lote'] },
          { params: { id: loteId }, query },
        ),
      ),
    ).rejects.toMatchObject({ status: 403, corpo: { codigo: 'ESCOPO_INSUFICIENTE' } });

    // Com `produtos:ler` -> 200 OK
    const rGranular = await consultarLote(
      ctxHub(
        A.tenantId,
        { id: conectorGranular.conector.id, identificador: conectorGranular.conector.conector_id, entidades: ['produto', 'cliente'], recebe_pedidos: false, escopos: ['produtos:ler'] },
        { params: { id: loteId }, query },
      ),
    );
    expect(rGranular.lote_id).toBe(loteId);
    expect(rGranular.entidade).toBe('produto');

    // Com legado `['integracao.v1']` -> 200 OK (compatibilidade 100%)
    const rLegado = await consultarLote(
      ctxHub(
        A.tenantId,
        { id: conectorGranular.conector.id, identificador: conectorGranular.conector.conector_id, entidades: ['produto', 'cliente'], recebe_pedidos: false, escopos: ['integracao.v1'] },
        { params: { id: loteId }, query },
      ),
    );
    expect(rLegado.lote_id).toBe(loteId);
  });

  it('RN-INT-25: corrida simultânea em executarComIdempotenciaApi serializa por advisory lock, executa efeito colateral 1 vez e devolve Idempotency-Replayed: true', async () => {
    const chaveConcorrente = `${P}-idemp-concorrente-0001`;
    let execucoes = 0;

    const disparar = () =>
      comTenant(pool, A.tenantId, (db) =>
        executarComIdempotenciaApi(db, {
          tenantId: A.tenantId,
          conectorId: conectorGranular.conector.id,
          chave: chaveConcorrente,
          metodo: 'POST',
          caminho: '/integracao/v1/produtos',
          corpo: { external_id: 'SKU-CONC', nome: 'Pastilha de Freio' },
          agora: AGORA,
          executar: async () => {
            execucoes += 1;
            await new Promise((resolve) => setTimeout(resolve, 80));
            return { status: 201, resposta: { id: 'prod-conc-1', chamada: execucoes } };
          },
        }),
      );

    const [a, b] = await Promise.all([disparar(), disparar()]);
    expect(execucoes).toBe(1);

    const resultados = [a, b];
    const original = resultados.find((r) => !r.repetido);
    const replay = resultados.find((r) => r.repetido);
    expect(original).toEqual({
      repetido: false,
      status: 201,
      resposta: { id: 'prod-conc-1', chamada: 1 },
      cabecalhos: {},
    });
    expect(replay).toEqual({
      repetido: true,
      status: 201,
      resposta: { id: 'prod-conc-1', chamada: 1 },
      cabecalhos: { 'idempotency-replayed': 'true' },
    });
  });
});
