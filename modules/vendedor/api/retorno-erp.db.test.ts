/**
 * Retorno do ERP × Postgres real (fixture dois-tenants, papel macuxi_app, RLS) — T-0054: o repositório Postgres
 * (`repositorioRetornoErpPg`), o pull e o detalhe com as colunas do faturamento.
 *
 * Esquema real da migração 0013 (`pedido_faturamento` com `evento_id`, `pedido.total_faturado_cents`, `pedido_item.quantidade_faturada`
 * na UNIDADE BASE). A devolução (`pedido_devolucao`, 0050) está ligada: `DEVOLUCAO_LIGADA = true`.
 * Pula sem Postgres; com MACUXI_PG_EXIGIR=1 falha. Relógio: o do banco (`select now()`), lido uma vez.
 */
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { ClienteBanco, ContextoConsumo, DefinicaoEvento, EnvelopeEvento } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PedidoItemSyncSchema, PedidoSyncSchema } from '../contracts';
import { lerNotasDoPedido } from './pedidos';
import { paraFaturamento, type LinhaPedido } from './mapeamento';
import { aplicarNotaDevolucao, aplicarRetornoErp, consumidoresVendedor, repositorioRetornoErpPg, type ContextoRetorno } from './retorno-erp';
import { escopoDoPedido, itemComQuantidadeNumerica, sqlPedido, sqlPedidoItem } from './sync';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const id = (n: number) => `0f540000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PED = id(1);
const PED2 = id(2);
const PED3 = id(3);
const PED4 = id(4);
const P1 = id(11);
const P2 = id(12);

describe.skipIf(semBanco())('Vendedor × Postgres: retorno do ERP, faturamento e devolução (T-0054)', () => {
  let pool: pg.Pool;
  let admin: pg.Client;
  /** relógio único do arquivo: o do banco */
  let AGORA!: Date;
  const EM = (min: number) => new Date(AGORA.getTime() + min * 60_000).toISOString();

  interface Registro {
    publicados: Array<{ nome: string; payload: Record<string, unknown> }>;
  }
  const ctx = (eventoId: string, reg: Registro): ContextoRetorno => ({
    evento_id: eventoId,
    agora: () => AGORA,
    publicar: (async (def: DefinicaoEvento, payload: unknown) => {
      reg.publicados.push({ nome: def.nome, payload: def.schema.parse(payload) as Record<string, unknown> });
      return {} as EnvelopeEvento;
    }) as ContextoConsumo['publicar'],
    log: { info() {}, warn() {}, error() {} },
  });
  const noTenant = <T>(tenant: string, fn: (db: ClienteBanco) => Promise<T>) => comTenant(pool, tenant, (c) => fn(c as unknown as ClienteBanco));

  async function limpar() {
    const ids = [PED, PED2, PED3, PED4];
    await admin.query('delete from vendedor.pedido_faturamento where pedido_id = any($1::uuid[])', [ids]);
    await admin.query('delete from vendedor.pedido_evento where pedido_id = any($1::uuid[])', [ids]);
    await admin.query('delete from vendedor.pedido_item where pedido_id = any($1::uuid[])', [ids]);
    await admin.query('delete from vendedor.pedido_aprovacao where pedido_id = any($1::uuid[])', [ids]);
    await admin.query('delete from vendedor.pedido where id = any($1::uuid[])', [ids]);
  }

  async function criarPedido(pedidoId: string, status: string) {
    await noTenant(A.tenantId, async (db) => {
      await db.query(
        `insert into vendedor.pedido (id, tenant_id, cliente_id, vendedor_id, autor_id, status, total_tabela_cents, total_cents, numero)
         values ($1, plataforma.tenant_atual(), $2, $3, $3, $4, 12000, 12000, $5)`,
        [pedidoId, A.clientes.c1, A.usuarios.vendedor1, status, `T54-${pedidoId.slice(-1)}`],
      );
      await db.query(
        `insert into vendedor.pedido_item (tenant_id, pedido_id, sequencia, produto_id, quantidade, preco_tabela_cents, preco_unitario_cents, total_cents)
         values (plataforma.tenant_atual(), $1, 1, $2, 10, 1000, 1000, 10000), (plataforma.tenant_atual(), $1, 2, $3, 4, 500, 500, 2000)`,
        [pedidoId, P1, P2],
      );
    });
  }

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 2 });
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
    AGORA = (await admin.query<{ agora: Date }>('select now() as agora')).rows[0]!.agora;
    await limpar();
  });
  afterAll(async () => {
    await limpar();
    await admin.end();
    await pool.end();
  });

  it('RN-INT-08 / RN-TRE-08: parcial com itens → status, número, linha do tempo, nota, resumo e faturado@1', async () => {
    await criarPedido(PED, 'approved');
    const reg: Registro = { publicados: [] };
    const retorno = {
      pedido_uuid: PED, status: 'faturado_parcial' as const, numero_erp: 'ERP-54', motivo: null,
      nota: { numero: '9001', serie: '1', chave_acesso: '35261112345678000195550010000090011000090019', emitida_em: EM(-5), total_cents: 6_500 },
      itens_faturados: [{ sequencia: 1, produto_external_id: 'E1', quantidade: 6, valor_cents: 6_000 }, { sequencia: 9, produto_external_id: 'E9', quantidade: 1, valor_cents: 1 }],
      ocorrido_em: EM(-5),
    };
    const r = await noTenant(A.tenantId, (db) => aplicarRetornoErp(repositorioRetornoErpPg(db), retorno, ctx('0f540000-0000-4000-8000-0000000000e1', reg)));
    expect(r).toEqual({ aplicado: true, de: 'approved', para: 'invoiced_partial', faturado_publicado: true });
    const p = (await admin.query('select status, numero_erp, total_faturado_cents::int as faturado_cents from vendedor.pedido where id = $1', [PED])).rows[0];
    expect(p).toEqual({ status: 'invoiced_partial', numero_erp: 'ERP-54', faturado_cents: 6_000 });
    const fat = (await admin.query('select parcial, numero_erp, nota_numero, nota_chave_acesso, itens from vendedor.pedido_faturamento where pedido_id = $1', [PED])).rows;
    expect(fat).toEqual([{ parcial: true, numero_erp: 'ERP-54', nota_numero: '9001', nota_chave_acesso: '35261112345678000195550010000090011000090019', itens: [{ sequencia: 1, produto_id: P1, quantidade: 6, total_cents: 6_000 }] }]);
    const itens = (await admin.query('select sequencia, quantidade_faturada::int as quantidade_faturada from vendedor.pedido_item where pedido_id = $1 order by sequencia', [PED])).rows;
    expect(itens).toEqual([{ sequencia: 1, quantidade_faturada: 6 }, { sequencia: 2, quantidade_faturada: 0 }]);
    const ev = (await admin.query("select de, para, autor_nome, autor_id from vendedor.pedido_evento where pedido_id = $1", [PED])).rows;
    expect(ev).toEqual([{ de: 'approved', para: 'invoiced_partial', autor_nome: 'ERP', autor_id: null }]);
    expect(reg.publicados.map((x) => x.nome)).toEqual(['vendedor.pedido.status_alterado@1', 'vendedor.pedido.faturado@1']);
    expect(reg.publicados[1]!.payload).toMatchObject({ pedido_id: PED, vendedor_id: A.usuarios.vendedor1, parcial: true, itens: [{ produto_id: P1, quantidade: 6 }] });
  });

  it('RN-INT-08: a mesma entrega (evento_id) não grava a nota de novo nem republica', async () => {
    const reg: Registro = { publicados: [] };
    const retorno = { pedido_uuid: PED, status: 'faturado_parcial' as const, numero_erp: 'ERP-54', motivo: null, nota: { numero: '9001', emitida_em: EM(-5), total_cents: 6_500 }, itens_faturados: [{ sequencia: 1, produto_external_id: 'E1', quantidade: 6, valor_cents: 6_000 }], ocorrido_em: EM(-5) };
    await noTenant(A.tenantId, (db) => aplicarRetornoErp(repositorioRetornoErpPg(db), retorno, ctx('0f540000-0000-4000-8000-0000000000e1', reg)));
    expect(reg.publicados).toEqual([]);
    expect((await admin.query('select count(*)::int as n from vendedor.pedido_faturamento where pedido_id = $1', [PED])).rows[0]!.n).toBe(1);
  });

  it('RN-TRE-08: faturado_total sem itens fatura o saldo e fecha o pedido; o detalhe lista as notas', async () => {
    const reg: Registro = { publicados: [] };
    const retorno = { pedido_uuid: PED, status: 'faturado_total' as const, numero_erp: 'ERP-54', motivo: null, nota: { numero: '9002', serie: null, emitida_em: EM(-2), total_cents: 6_000 }, itens_faturados: null, ocorrido_em: EM(-2) };
    await noTenant(A.tenantId, (db) => aplicarRetornoErp(repositorioRetornoErpPg(db), retorno, ctx('0f540000-0000-4000-8000-0000000000e2', reg)));
    expect(reg.publicados[1]!.payload).toMatchObject({ parcial: false, itens: [{ produto_id: P1, quantidade: 4 }, { produto_id: P2, quantidade: 4 }] });
    const p = (await admin.query('select status, total_faturado_cents::int as faturado_cents, faturado_em is not null as tem_data from vendedor.pedido where id = $1', [PED])).rows[0];
    expect(p).toEqual({ status: 'invoiced', faturado_cents: 12_000, tem_data: true });
    const notas = await noTenant(A.tenantId, (db) => lerNotasDoPedido(db, PED));
    expect(notas.notas.map((n) => [n.nota_numero, n.parcial, n.unidades])).toEqual([['9001', true, 6], ['9002', false, 8]]);
    // retorno com chave grava; sem chave fica nulo; o detalhe leva a chave por nota
    expect(notas.notas.map((n) => n.nota_chave_acesso)).toEqual(['35261112345678000195550010000090011000090019', null]);
    const f = paraFaturamento({ faturado_cents: 12_000, devolvido_cents: 0 } as LinhaPedido, notas.notas, notas.devolucoes);
    expect(f.notas.map((n) => n.chave_acesso)).toEqual(['35261112345678000195550010000090011000090019', null]);
    // multi-tenant (RLS): o tenant B não lê nota do A
    expect((await noTenant(B.tenantId, (db) => lerNotasDoPedido(db, PED))).notas).toEqual([]);
    expect(f).toMatchObject({ faturado_cents: 12_000, devolucao: 'nenhuma', notas: [{ numero: '9001', total_cents: 6_500 }, { numero: '9002', serie: null }] });
  });

  it('RN-VEN-37: com `devolucao: false` no repositório, a nota de devolução não altera o pedido nem falha', async () => {
    const reg: Registro = { publicados: [] };
    const nota = { acao: 'criado', external_id: 'NF-D-54', registro: { tipo: 'devolucao', pedido_uuid: PED, numero: 'D54', serie: '1', emitida_em: EM(-1), total_cents: 3_000, cancelada: false } };
    expect(await noTenant(A.tenantId, (db) => aplicarNotaDevolucao(repositorioRetornoErpPg(db, { devolucao: false }), nota, ctx('x', reg)))).toEqual({ pedidos: [] });
    expect((await admin.query('select total_faturado_cents::int as t from vendedor.pedido where id = $1', [PED])).rows[0]!.t).toBe(12_000);
  });

  it('RN-VEN-49: o evento de estorno mantém a outra parcela no detalhe e no pull e pode ser reentregue', async () => {
    await criarPedido(PED4, 'integrated');
    const reg: Registro = { publicados: [] };
    const enviar = (eventoId: string, numero: string, status: 'faturado_parcial' | 'faturado_total', posicao_operacional?: 'em_separacao') => noTenant(A.tenantId, (db) =>
      aplicarRetornoErp(repositorioRetornoErpPg(db), {
        pedido_uuid: PED4, status, numero_erp: 'ERP-ESTORNO', motivo: null,
        nota: { numero, serie: '1', emitida_em: EM(-5), total_cents: 6000 },
        itens_faturados: status === 'faturado_total' ? null : [{ sequencia: 1, produto_external_id: 'E1', quantidade: 6, valor_cents: 6000 }],
        ...(posicao_operacional ? { posicao_operacional } : {}),
        ocorrido_em: EM(-5),
      }, ctx(eventoId, reg)));

    const estornar = (eventoId: string, numero_nf: string, estado_recalculado: string, tenant = A.tenantId) => noTenant(tenant, async (db) => {
      const consumidor = consumidoresVendedor.find((c) => c.evento.nome === 'integracao.pedido.faturamento_estornado@1');
      expect(consumidor).toBeDefined();
      if (!consumidor) throw new Error('Consumidor de estorno não registrado');
      const payload = consumidor.evento.schema.parse({
        pedido_uuid: PED4, numero_nf, serie_nf: '1', motivo: 'NF cancelada', cancelada_em: EM(1), ocorrido_em: EM(1),
        estado_recalculado, posicao_operacional: estado_recalculado === 'integrado' ? 'liberado' : 'faturado_parcial',
        notas_ativas_restantes: estado_recalculado === 'integrado' ? 0 : 1, itens_faturados_acumulados: {},
      });
      await consumidor.executar(payload, {
        ...ctx(eventoId, reg), db,
        envelope: {
          evento_id: eventoId, nome: consumidor.evento.nome, origem: 'integracao', tenant_id: tenant,
          ocorrido_em: EM(1), request_id: null, usuario_id: null, payload,
        },
        consultar: async () => { throw new Error('Estorno não consulta outros módulos'); },
        parametros: () => ({}), fuso: () => 'UTC', aposConfirmar: () => {},
      });
    });
    const pull = () => noTenant(A.tenantId, async (db) => {
      const escopo = escopoDoPedido(false, new Set([A.usuarios.vendedor1]), 'tenant');
      const q = sqlPedido({ ate: EM(60), desde: null, limite: 50 } as never, escopo, true);
      const linha = (await db.query(q.sql, q.valores)).rows.find((x) => x.id === PED4);
      return PedidoSyncSchema.parse(linha);
    });
    const notas = async () => (await noTenant(A.tenantId, (db) => lerNotasDoPedido(db, PED4))).notas.map((n) => n.nota_numero);
    const posicao = async () => (await admin.query('select posicao_operacional from vendedor.pedido where id = $1', [PED4])).rows[0]?.posicao_operacional;
    const quantidadesDoPull = () => noTenant(A.tenantId, async (db) => {
      const escopo = escopoDoPedido(false, new Set([A.usuarios.vendedor1]), 'tenant');
      const q = sqlPedidoItem({ ate: EM(60), desde: null, limite: 50 } as never, escopo, true);
      return (await db.query(q.sql, q.valores)).rows.filter((linha) => linha.pedido_id === PED4)
        .map((linha) => PedidoItemSyncSchema.parse(itemComQuantidadeNumerica(linha as never)))
        .sort((a, b) => a.sequencia - b.sequencia).map((linha) => linha.quantidade_faturada);
    });
    await expect(estornar(id(100), '9102', 'integrado')).rejects.toThrow('Estorno aguarda a nota fiscal do pedido');
    await enviar(id(101), '9101', 'faturado_parcial');
    await enviar(id(106), '9101', 'faturado_parcial', 'em_separacao');
    expect(await pull()).toMatchObject({ status: 'invoiced_partial', faturado_cents: 6000, notas_faturamento: 1 });
    expect(await posicao()).toBe('em_separacao');
    await enviar(id(102), '9102', 'faturado_total');
    expect(await pull()).toMatchObject({ status: 'invoiced', faturado_cents: 12000, notas_faturamento: 2 });
    // Antes da deduplicação por número/série uma NF podia ter mais de uma projeção com IDs de evento distintos.
    await admin.query(
      `insert into vendedor.pedido_faturamento
         (tenant_id, pedido_id, evento_id, parcial, numero_erp, nota_numero, nota_serie, nota_emitida_em, nota_total_cents, faturado_em, itens)
       select tenant_id, pedido_id, $2, parcial, numero_erp, nota_numero, nota_serie, nota_emitida_em, nota_total_cents, faturado_em, itens
         from vendedor.pedido_faturamento where pedido_id = $1 and nota_numero = '9102'`, [PED4, id(109)],
    );
    await estornar(id(108), '9102', 'faturado_parcial', B.tenantId);
    expect(await notas()).toEqual(['9101', '9102', '9102']);

    await estornar(id(103), '9102', 'faturado_parcial');
    expect(await notas()).toEqual(['9101']);
    expect(await pull()).toMatchObject({ status: 'invoiced_partial', faturado_cents: 6000, notas_faturamento: 1 });
    expect(await posicao()).toBe('faturado_parcial');
    expect(await quantidadesDoPull()).toEqual([6, 0]);
    await estornar(id(104), '9102', 'faturado_parcial');
    expect(await notas()).toEqual(['9101']);

    await estornar(id(105), '9101', 'integrado');
    await enviar(id(107), '9101', 'faturado_parcial');
    expect(await notas()).toEqual([]);
    expect(await pull()).toMatchObject({ status: 'integrated', faturado_cents: 0, notas_faturamento: 0 });
    expect(await posicao()).toBe('liberado');
    expect(await quantidadesDoPull()).toEqual([0, 0]);
    const historico = await admin.query('select nota_numero, cancelamento_evento_id from vendedor.pedido_faturamento where pedido_id = $1 order by nota_numero', [PED4]);
    expect(historico.rows).toEqual([
      { nota_numero: '9101', cancelamento_evento_id: id(105) },
      { nota_numero: '9102', cancelamento_evento_id: id(103) },
      { nota_numero: '9102', cancelamento_evento_id: id(103) },
    ]);
  });

  it('desenho T-0061 §2.1: item em caixa (fator 12) fatura na UNIDADE BASE — quantidade_faturada e faturado@1 em unidades', async () => {
    await noTenant(A.tenantId, async (db) => {
      await db.query(
        `insert into vendedor.pedido (id, tenant_id, cliente_id, vendedor_id, autor_id, status, total_tabela_cents, total_cents, numero)
         values ($1, plataforma.tenant_atual(), $2, $3, $3, 'integrated', 24000, 24000, 'T54-3')`,
        [PED3, A.clientes.c1, A.usuarios.vendedor1],
      );
      await db.query(
        `insert into vendedor.pedido_item (tenant_id, pedido_id, sequencia, produto_id, quantidade, fator, preco_tabela_cents, preco_unitario_cents, total_cents)
         values (plataforma.tenant_atual(), $1, 1, $2, 2, 12, 12000, 12000, 24000)`,
        [PED3, P1],
      );
    });
    const reg: Registro = { publicados: [] };
    const retorno = {
      pedido_uuid: PED3, status: 'faturado_parcial' as const, numero_erp: 'ERP-C', motivo: null,
      nota: { numero: '7001', serie: null, emitida_em: EM(-3), total_cents: 6_000 },
      itens_faturados: [{ sequencia: 1, produto_external_id: 'E1', quantidade: 30, valor_cents: 6_000 }],
      ocorrido_em: EM(-3),
    };
    await noTenant(A.tenantId, (db) => aplicarRetornoErp(repositorioRetornoErpPg(db), retorno, ctx('0f540000-0000-4000-8000-0000000000e5', reg)));
    // 30 informadas, saldo 24 (2 CX x 12): limita a 24 e o check da 0013 (0..quantidade_base) é respeitado
    const it = (await admin.query('select quantidade::int as quantidade, quantidade_base::int as quantidade_base, quantidade_faturada::int as quantidade_faturada from vendedor.pedido_item where pedido_id = $1', [PED3])).rows[0];
    expect(it).toEqual({ quantidade: 2, quantidade_base: 24, quantidade_faturada: 24 });
    expect(reg.publicados.find((x) => x.nome === 'vendedor.pedido.faturado@1')!.payload).toMatchObject({ itens: [{ produto_id: P1, quantidade: 24 }] });
  });

  it('multi-tenant (RLS): no tenant B o pedido do tenant A não existe — retorno e devolução não alteram nada', async () => {
    await criarPedido(PED2, 'approved');
    const reg: Registro = { publicados: [] };
    const r = await noTenant(B.tenantId, (db) =>
      aplicarRetornoErp(repositorioRetornoErpPg(db), { pedido_uuid: PED2, status: 'integrado' as const, numero_erp: 'X', motivo: null, nota: null, ocorrido_em: EM(-1) }, ctx('0f540000-0000-4000-8000-0000000000e3', reg)),
    );
    expect(r).toEqual({ aplicado: false, motivo: 'pedido_inexistente' });
    const d = await noTenant(B.tenantId, (db) =>
      aplicarNotaDevolucao(repositorioRetornoErpPg(db), { acao: 'criado', external_id: 'NF-B', registro: { tipo: 'devolucao', pedido_uuid: PED2, numero: 'B1', emitida_em: EM(-1), total_cents: 10 } }, ctx('x', reg)),
    );
    expect(d).toEqual({ pedidos: [] });
    expect((await admin.query('select status from vendedor.pedido where id = $1', [PED2])).rows[0]!.status).toBe('approved');
  });

  it('RN-INT-08: cancelado no ERP (sem estorno) e o pull leva o resumo do faturamento ao aparelho', async () => {
    const reg: Registro = { publicados: [] };
    await noTenant(A.tenantId, (db) =>
      aplicarRetornoErp(repositorioRetornoErpPg(db), { pedido_uuid: PED2, status: 'cancelado' as const, numero_erp: null, motivo: 'pedido duplicado', nota: null, ocorrido_em: EM(-1) }, ctx('0f540000-0000-4000-8000-0000000000e4', reg)),
    );
    expect((await admin.query('select status, motivo_cancelamento from vendedor.pedido where id = $1', [PED2])).rows[0]).toEqual({ status: 'cancelled', motivo_cancelamento: 'Cancelado no ERP: pedido duplicado' });
    // pull com as colunas do faturamento (0013)
    const e = escopoDoPedido(false, new Set([A.usuarios.vendedor1]), 'tenant');
    const ate = new Date(AGORA.getTime() + 3_600_000).toISOString();
    const pedidos = await noTenant(A.tenantId, async (db) => {
      const q = sqlPedido({ ate, desde: null, limite: 50 } as never, e, true);
      return (await db.query(q.sql, q.valores)).rows;
    });
    const linha = pedidos.find((x) => x.id === PED)!;
    expect(PedidoSyncSchema.parse(linha)).toMatchObject({ status: 'invoiced', faturado_cents: 12_000, notas_faturamento: 2, ultima_nota_numero: '9002' });
    const itens = await noTenant(A.tenantId, async (db) => {
      const q = sqlPedidoItem({ ate, desde: null, limite: 50 } as never, e, true);
      return (await db.query(q.sql, q.valores)).rows.map((x) => itemComQuantidadeNumerica(x as never) as unknown as Record<string, unknown>).filter((x) => x.pedido_id === PED);
    });
    expect(itens.map((i) => PedidoItemSyncSchema.parse(i)).sort((a, b) => a.sequencia - b.sequencia).map((i) => [i.quantidade_faturada, i.quantidade_base, i.fator])).toEqual([[10, 10, 1], [4, 4, 1]]);
  });

  it('T-0242: persiste e evolui posicao_operacional, criticas_erp e itens_cortados_erp no Postgres com idempotência e compatibilidade com legado', async () => {
    const PED_OP = '0f540000-0000-4000-8000-000000000242';
    await noTenant(A.tenantId, async (db) => {
      await db.query(
        `insert into vendedor.pedido (id, tenant_id, cliente_id, vendedor_id, autor_id, status, total_tabela_cents, total_cents, numero)
         values ($1, plataforma.tenant_atual(), $2, $3, $3, 'sent_to_erp', 10000, 10000, 'T242-OP')`,
        [PED_OP, A.clientes.c1, A.usuarios.vendedor1],
      );
      await db.query(
        `insert into vendedor.pedido_item (tenant_id, pedido_id, sequencia, produto_id, quantidade, preco_tabela_cents, preco_unitario_cents, total_cents)
         values (plataforma.tenant_atual(), $1, 1, $2, 10, 1000, 1000, 10000)`,
        [PED_OP, P1],
      );
    });
    try {
      const puxar = (desde: { updated_at: string; id: string } | null) => noTenant(A.tenantId, async (db) => {
        const escopo = escopoDoPedido(false, new Set([A.usuarios.vendedor1]), 'tenant');
        const q = sqlPedido({ ate: EM(60), desde, limite: 1000 } as never, escopo, true);
        return PedidoSyncSchema.parse((await db.query(q.sql, q.valores)).rows.find((x) => x.id === PED_OP));
      });
      const reg1: Registro = { publicados: [] };
      const r1 = {
        pedido_uuid: PED_OP,
        status: 'integrado' as const,
        numero_erp: 'ERP-OP-242',
        motivo: null,
        nota: null,
        posicao_operacional: 'bloqueado_credito' as const,
        criticas: [
          {
            codigo: 'CRED_LIMITE',
            severidade: 'aviso' as const,
            mensagem: 'Acima do limite comercial',
            registrado_em: EM(-4),
          },
        ],
        ocorrido_em: EM(-4),
      };
      expect(await noTenant(A.tenantId, (db) => aplicarRetornoErp(repositorioRetornoErpPg(db), r1, ctx('0f540000-0000-4000-8000-0000000002a1', reg1)))).toEqual({
        aplicado: true,
        de: 'sent_to_erp',
        para: 'integrated',
        faturado_publicado: false,
      });

      const primeira = await puxar(null);
      expect(primeira).toMatchObject({ posicao_operacional: 'bloqueado_credito', criticas_erp: r1.criticas });

      // Reenvio idêntico no mesmo status é ignorado (idempotente mesmo com JSONB reordenado)
      const regDup: Registro = { publicados: [] };
      expect(await noTenant(A.tenantId, (db) => aplicarRetornoErp(repositorioRetornoErpPg(db), r1, ctx('0f540000-0000-4000-8000-0000000002a2', regDup)))).toEqual({
        aplicado: false,
        motivo: 'repetido_ou_atrasado',
      });

      // Evolução operacional no mesmo status: em_separacao + itens cortados
      const reg2: Registro = { publicados: [] };
      const r2 = {
        ...r1,
        posicao_operacional: 'em_separacao' as const,
        criticas: [],
        itens_cortados: [
          {
            sequencia: 1,
            produto_external_id: 'E1',
            quantidade_pedida: 10,
            quantidade_atendida: 7,
            quantidade_cortada: 3,
            motivo: 'Saldo insuficiente no estoque',
          },
        ],
        ocorrido_em: EM(-2),
      };
      expect(await noTenant(A.tenantId, (db) => aplicarRetornoErp(repositorioRetornoErpPg(db), r2, ctx('0f540000-0000-4000-8000-0000000002a3', reg2)))).toEqual({
        aplicado: true,
        de: 'integrated',
        para: 'integrated',
        faturado_publicado: false,
      });

      const salvo = (
        await admin.query('select status, posicao_operacional, criticas_erp, itens_cortados_erp from vendedor.pedido where id = $1', [PED_OP])
      ).rows[0];
      expect(salvo).toEqual({
        status: 'integrated',
        posicao_operacional: 'em_separacao',
        criticas_erp: [],
        itens_cortados_erp: [
          {
            sequencia: 1,
            produto_external_id: 'E1',
            quantidade_pedida: 10,
            quantidade_atendida: 7,
            quantidade_cortada: 3,
            motivo: 'Saldo insuficiente no estoque',
          },
        ],
      });

      const segunda = await puxar(primeira);
      expect(segunda).toMatchObject(salvo);

      const eventos = (await admin.query('select de, para, motivo from vendedor.pedido_evento where pedido_id = $1 order by ocorrido_em', [PED_OP])).rows;
      expect(eventos).toHaveLength(1);
      expect(eventos[0]).toMatchObject({ de: 'sent_to_erp', para: 'integrated' });
      const cancelar = () => noTenant(A.tenantId, (db) =>
        aplicarRetornoErp(repositorioRetornoErpPg(db), {
          pedido_uuid: PED_OP, status: 'cancelado', numero_erp: r1.numero_erp, motivo: 'Teste', nota: null, ocorrido_em: EM(-1),
        }, ctx(id(243), reg2)),
      );
      expect(await cancelar()).toMatchObject({ aplicado: true, para: 'cancelled' });
      expect(await puxar(segunda)).toMatchObject({ status: 'cancelled', posicao_operacional: 'cancelado', itens_cortados_erp: r2.itens_cortados });
      expect((await admin.query('select posicao_operacional from vendedor.pedido where id = $1', [PED_OP])).rows[0].posicao_operacional).toBe('cancelado');
      expect(await cancelar()).toMatchObject({ aplicado: false });
    } finally {
      await admin.query('delete from vendedor.pedido_evento where pedido_id = $1', [PED_OP]);
      await admin.query('delete from vendedor.pedido_item where pedido_id = $1', [PED_OP]);
      await admin.query('delete from vendedor.pedido where id = $1', [PED_OP]);
    }
  });
});
