/**
 * `vendedor.pedidos_da_meta@1` × Postgres real (dois-tenants, papel macuxi_app, RLS) — T-0065 B, RN-CORE-21.
 * Pula sem Postgres; com MACUXI_PG_EXIGIR=1 falha.
 */
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { ClienteBanco, ContextoConsulta } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PedidosDaMetaEntradaSchema, PedidosDaMetaSaidaSchema } from '../contracts';
import { consultaPedidosDaMeta } from './consulta-pedidos-da-meta';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const id = (n: number) => `0f650000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const VEND = id(50); // vendedor próprio do teste (sem FK), para não somar com os pedidos da fixture
const GESTOR = id(51);
const IDS = Array.from({ length: 20 }, (_, i) => id(i + 1));

describe.skipIf(semBanco())('Vendedor × Postgres: vendedor.pedidos_da_meta@1 (RN-CORE-21)', () => {
  let pool: pg.Pool;
  let admin: pg.Client;

  const consultar = async (tenant: string, perfil: string, usuarioId: string, usuario_ids: string[], periodo = '2026-11', extra: object = {}) =>
    PedidosDaMetaSaidaSchema.parse(
      await comTenant(pool, tenant, (c) =>
        consultaPedidosDaMeta.executar(PedidosDaMetaEntradaSchema.parse({ usuario_ids, periodo }), {
          db: c as unknown as ClienteBanco,
          usuario: { id: usuarioId, perfil, tenant_id: tenant, ...extra },
        } as unknown as ContextoConsulta),
      ),
    );

  async function limpar() {
    await admin.query('delete from vendedor.pedido_faturamento where pedido_id = any($1::uuid[])', [IDS]);
    await admin.query('delete from vendedor.pedido_aprovacao where pedido_id = any($1::uuid[])', [IDS]);
    await admin.query('delete from vendedor.pedido where id = any($1::uuid[])', [IDS]);
  }
  // recebido_em = emissão: a emissão é LIMITADA a 7 dias antes do recebimento (T-0138); sem isso o pedido antigo entraria no mês do "agora".
  const pedido = (tenant: string, n: number, vendedor: string, autor: string, status: string, emitido: string, total: number, tipo = 'pedido') =>
    admin.query(
      `insert into vendedor.pedido (id, tenant_id, cliente_id, vendedor_id, autor_id, status, total_tabela_cents, total_cents, criado_no_aparelho_em, recebido_em, tipo)
       values ($1, $2, $3, $4, $5, $6, $7, $7, $8, $8, $9)`,
      [id(n), tenant, tenant === A.tenantId ? A.clientes.c1 : B.clientes.c1, vendedor, autor, status, total, emitido, tipo],
    );
  const fatura = (tenant: string, n: number, pedidoN: number, em: string, total: number) =>
    admin.query(
      `insert into vendedor.pedido_faturamento (id, tenant_id, pedido_id, evento_id, parcial, nota_total_cents, faturado_em) values ($1, $2, $3, $4, false, $5, $6)`,
      [id(n), tenant, id(pedidoN), id(n + 100), total, em],
    );

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
    await limpar();
    const v1 = VEND;
    const gestor = GESTOR;
    await pedido(A.tenantId, 1, v1, v1, 'approved', '2026-11-05T15:00:00Z', 10000);
    await pedido(A.tenantId, 2, v1, gestor, 'invoiced', '2026-11-06T15:00:00Z', 20000); // em nome: conta para v1
    await pedido(A.tenantId, 3, v1, v1, 'cancelled', '2026-11-07T15:00:00Z', 30000);
    await pedido(A.tenantId, 4, v1, v1, 'queued', '2026-11-08T15:00:00Z', 40000);
    await pedido(A.tenantId, 5, v1, v1, 'approved', '2026-09-08T15:00:00Z', 50000); // fora da janela
    await pedido(A.tenantId, 6, v1, v1, 'draft', '2026-11-09T15:00:00Z', 60000, 'orcamento');
    await pedido(B.tenantId, 7, B.usuarios.vendedor, B.usuarios.vendedor, 'approved', '2026-11-05T15:00:00Z', 70000);
    await fatura(A.tenantId, 8, 2, '2026-11-20T15:00:00Z', 20000);
    await fatura(A.tenantId, 9, 1, '2026-10-20T15:00:00Z', 5000); // fora da janela
  });
  afterAll(async () => {
    await limpar();
    await admin?.end();
    await pool?.end();
  });

  it('RN-CORE-21: pedidos aprovados pela emissão; em nome conta para o vendedor; cancelado, aguardando, orçamento e fora do mês ficam de fora', async () => {
    const r = await consultar(A.tenantId, 'gerente', GESTOR, [VEND]);
    expect(r.pedidos.map((p) => [p.status, p.total_cents, p.vendedor_id === VEND])).toEqual([
      ['aprovado', 10000, true],
      ['faturado', 20000, true],
    ]);
    expect(r.pedidos[1]!.criado_por).not.toBeNull();
  });

  it('RN-CORE-21: faturamento pela data do faturamento, só dentro da janela', async () => {
    const r = await consultar(A.tenantId, 'gerente', GESTOR, [VEND]);
    expect(r.faturamentos).toHaveLength(1);
    expect(r.faturamentos[0]).toMatchObject({ valor_cents: 20000, faturado_em: '2026-11-20T15:00:00.000000Z', cancelado_cents: null });
  });

  it('RN-CORE-21: pedido cancelado depois de faturado abate o faturamento', async () => {
    await admin.query("update vendedor.pedido set status = 'cancelled' where id = $1", [id(2)]);
    const r = await consultar(A.tenantId, 'gerente', GESTOR, [VEND]);
    expect(r.faturamentos[0]).toMatchObject({ valor_cents: 20000, cancelado_cents: 20000 });
    expect(r.pedidos.map((p) => p.total_cents)).toEqual([10000]);
    await admin.query("update vendedor.pedido set status = 'invoiced' where id = $1", [id(2)]);
  });

  it('T-0210: devolução ativa por emissão, reconsulta idempotente e cancelamento integral sem desconto duplo', async () => {
    const vendedor = id(52);
    await pedido(A.tenantId, 10, vendedor, vendedor, 'invoiced', '2026-10-10T15:00:00Z', 10000);
    try {
      await fatura(A.tenantId, 11, 10, '2026-10-12T12:00:00Z', 4000);
      await fatura(A.tenantId, 12, 10, '2026-11-06T12:00:00Z', 6000);
      await admin.query(
        `insert into vendedor.pedido_devolucao (tenant_id, pedido_id, external_id, nota_numero, emitida_em, total_cents)
         values ($1, $2, 't0210-ativa', 'A', '2026-11-10T12:00:00Z', 1500),
                ($1, $2, 't0210-inativa', 'B', '2026-11-11T12:00:00Z', 900)`,
        [A.tenantId, id(10)],
      );
      await admin.query("update vendedor.pedido_devolucao set deleted_at = '2026-11-12T12:00:00Z' where pedido_id = $1 and external_id = 't0210-inativa'", [id(10)]);
      const fatos = async (periodo: string) => (await consultar(A.tenantId, 'gerente', GESTOR, [vendedor], periodo)).faturamentos;
      const nov = await fatos('2026-11');
      expect(await fatos('2026-10')).toHaveLength(1);
      expect(nov.map(f => [f.valor_cents, f.devolvido_cents])).toEqual([[6000, null], [0, 1500]]);
      expect(nov[1]).toMatchObject({ faturado_em: '2026-11-10T12:00:00.000000Z', devolucao_avulsa: true });
      expect(await fatos('2026-11')).toEqual(nov);
      await admin.query("update vendedor.pedido set status = 'cancelled' where id = $1", [id(10)]);
      expect((await fatos('2026-10')).map(f => f.cancelado_cents)).toEqual([4000]);
      expect((await fatos('2026-11')).map(f => f.cancelado_cents)).toEqual([6000]);
    } finally {
      await admin.query('delete from vendedor.pedido_devolucao where pedido_id = $1', [id(10)]);
      await admin.query('delete from vendedor.pedido_faturamento where pedido_id = $1', [id(10)]);
      await admin.query('delete from vendedor.pedido where id = $1', [id(10)]);
    }
  });

  it('T-0210: devolução parcial no mês do faturamento soma ao faturado; devolução no mês seguinte entra só nele; a janela traz 1 dia de folga e o leitor corta pelo faturado_em UTC', async () => {
    const vendedor = id(53);
    await pedido(A.tenantId, 13, vendedor, vendedor, 'invoiced', '2026-09-20T15:00:00Z', 10000);
    try {
      await fatura(A.tenantId, 14, 13, '2026-09-25T12:00:00Z', 10000);
      await admin.query(
        `insert into vendedor.pedido_devolucao (tenant_id, pedido_id, external_id, nota_numero, emitida_em, total_cents)
         values ($1, $2, 't0210-p1', 'P1', '2026-09-28T12:00:00Z', 2500),
                ($1, $2, 't0210-p2', 'P2', '2026-10-01T00:00:00Z', 1000),
                ($1, $2, 't0210-p3', 'P3', '2026-09-30T23:59:59Z', 500),
                ($1, $2, 't0210-p4', 'P4', '2026-10-05T12:00:00Z', 700)`,
        [A.tenantId, id(13)],
      );
      const fatos = async (periodo: string, tenant = A.tenantId) => (await consultar(tenant, 'gerente', GESTOR, [vendedor], periodo)).faturamentos;
      expect((await fatos('2026-09')).map((f) => [f.valor_cents, f.devolvido_cents, f.devolucao_avulsa ?? false])).toEqual([
        [10000, null, false],
        [0, 2500, true],
        [0, 500, true],
        [0, 1000, true], // 01/10 00:00Z: dentro da folga, com o instante exato para o leitor cortar [início, fim)
      ]);
      expect((await fatos('2026-09')).map((f) => f.faturado_em)).not.toContain('2026-10-05T12:00:00.000000Z');
      expect((await fatos('2026-10')).map((f) => [f.valor_cents, f.devolvido_cents, f.faturado_em])).toEqual([
        [0, 500, '2026-09-30T23:59:59.000000Z'],
        [0, 1000, '2026-10-01T00:00:00.000000Z'],
        [0, 700, '2026-10-05T12:00:00.000000Z'],
      ]);
      expect(await fatos('2026-09', B.tenantId)).toEqual([]);
    } finally {
      await admin.query('delete from vendedor.pedido_devolucao where pedido_id = $1', [id(13)]);
      await admin.query('delete from vendedor.pedido_faturamento where pedido_id = $1', [id(13)]);
      await admin.query('delete from vendedor.pedido where id = $1', [id(13)]);
    }
  });

  it('RN-CORE-21: escopo do tenant (RLS) e do usuário: vendedor só vê a si mesmo; outro tenant não aparece', async () => {
    const outro = await consultar(A.tenantId, 'vendedor', 'ffffffff-ffff-4fff-8fff-ffffffffffff', [VEND]);
    expect(outro).toEqual({ pedidos: [], faturamentos: [] });
    const proprio = await consultar(A.tenantId, 'vendedor', VEND, [VEND]);
    expect(proprio.pedidos).toHaveLength(2);
    const cruzado = await consultar(A.tenantId, 'gerente', VEND, [B.usuarios.vendedor]);
    expect(cruzado).toEqual({ pedidos: [], faturamentos: [] });
  });

  it('RN-PRO-01: proprioApenas vale para o cargo promotor (base vendedor em concessão) e para o perfil promotor legado: só os próprios pedidos', async () => {
    const cargo = { perfil_acesso: { codigo: 'promotor_base_vendedor', cargo: 'promotor', permissoes: {} } };
    // consulta os pedidos de outro vendedor: filtrado, vazio
    expect(await consultar(A.tenantId, 'vendedor', GESTOR, [VEND], '2026-11', cargo)).toEqual({ pedidos: [], faturamentos: [] });
    expect(await consultar(A.tenantId, 'promotor', GESTOR, [VEND])).toEqual({ pedidos: [], faturamentos: [] });
    // consulta os próprios: aparecem (o filtro só restringe ao próprio id)
    expect((await consultar(A.tenantId, 'vendedor', VEND, [VEND, GESTOR], '2026-11', cargo)).pedidos).toHaveLength(2);
    expect((await consultar(A.tenantId, 'promotor', VEND, [VEND, GESTOR])).pedidos).toHaveLength(2);
    // contraste: gerente (não promotor) vê o vendedor consultado
    expect((await consultar(A.tenantId, 'gerente', GESTOR, [VEND])).pedidos).toHaveLength(2);
  });
});
