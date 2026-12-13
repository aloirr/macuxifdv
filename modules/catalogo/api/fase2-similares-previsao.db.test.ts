/**
 * Fase 2 Catálogo (T-0245) × Postgres real (RLS):
 * - Ingestão de previsão de chegada (`previsao_chegada_em`, `oc_numero`, `oc_quantidade_escala4`) em `catalogo.estoque_saldo`.
 * - Ingestão de `similares[]` em `catalogo.produto_similar` (upsert idempotente, descarte de auto-referência, soft-delete).
 * - Exposição em `catalogo.estoque_filial@1`, `catalogo.similares_produto@1` (com bloqueio de preço para Promotor — RN-CAT-05) e pull sync.
 */
import { definirTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { ContextoConsumo } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { criarConsumidorEstoqueDoErp, criarConsumidorProdutoNoDoErp, ReferenciaAusenteErp } from './consumidores-erp';
import { consultaEstoqueFilial } from './estoque-filial';
import { consultaSimilaresProduto, rotaSimilaresProduto } from './similares';
import { sqlPullPreco } from './sync';

const A = DOIS_TENANTS.A.tenantId;
const FILIAL_1 = '10000000-0000-4000-8000-000000000001';
const PROD_BASE = '20000000-0000-4000-8000-000000000001';
const PROD_SIM_1 = '20000000-0000-4000-8000-000000000002';
const PROD_SIM_2 = '20000000-0000-4000-8000-000000000003';
let poolDoTeste: pg.Pool | undefined;

describe.skipIf(semBanco())('Catálogo Fase 2 (T-0245) × Postgres real: similares[] e previsão de chegada', () => {
  beforeAll(() => {
    poolDoTeste = new pg.Pool({ connectionString: banco().urlApp, max: 3 });
  });
  afterAll(async () => {
    await poolDoTeste?.end();
  });

  async function emTransacao(fn: (db: pg.PoolClient) => Promise<void>) {
    const c = await poolDoTeste!.connect();
    try {
      await c.query('begin');
      await definirTenant(c, A);
      await fn(c);
    } finally {
      await c.query('rollback');
      c.release();
    }
  }

  it('T-0245: estoque persiste previsão de chegada/OC, produto persiste similares[] e consultas devolvem tudo respeitando RN-CAT-05', async () => {
    await emTransacao(async (db) => {
      const mapaProdutos = new Map<string, string>([
        ['EXT-FIL-0192', PROD_BASE],
        ['EXT-FIL-0195', PROD_SIM_1],
        ['EXT-FIL-0201', PROD_SIM_2],
      ]);
      const resolver = async (_ctx: ContextoConsumo, exts: string[]) => {
        const out = new Map<string, string>();
        for (const e of exts) if (mapaProdutos.has(e)) out.set(e, mapaProdutos.get(e)!);
        return out;
      };
      const resolverFilial = async () => FILIAL_1;
      const ctxBase = {
        db,
        tenantId: A,
        fuso: () => 'America/Manaus',
        agora: () => new Date('2026-12-05T18:00:00Z'),
        parametros: () => ({}),
        log: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
        consultar: vi.fn(),
        publicar: vi.fn(),
      } as unknown as ContextoConsumo;

      const consEst = criarConsumidorEstoqueDoErp(resolver, resolverFilial);
      await consEst.executar(
        {
          external_id: 'EST-BASE',
          acao: 'atualizado',
          ocorrido_em: '2026-12-05T14:00:00Z',
          registro: {
            external_id: 'EST-BASE',
            alterado_em: '2026-12-05T14:00:00Z',
            deposito_external_id: 'DEP-MAO',
            deposito_nome: 'CD Manaus',
            produto_external_id: 'EXT-FIL-0192',
            saldo: 0,
            filial_external_id: 'FIL-01',
            previsao_chegada_em: '2026-12-12',
            oc_numero: 'OC-918',
            oc_quantidade_escala4: 4_000_000,
          },
        } as never,
        ctxBase,
      );
      await consEst.executar(
        {
          external_id: 'EST-SIM-1',
          acao: 'atualizado',
          ocorrido_em: '2026-12-05T14:00:00Z',
          registro: {
            external_id: 'EST-SIM-1',
            alterado_em: '2026-12-05T14:00:00Z',
            deposito_external_id: 'DEP-MAO',
            deposito_nome: 'CD Manaus',
            produto_external_id: 'EXT-FIL-0195',
            saldo: 148,
            filial_external_id: 'FIL-01',
          },
        } as never,
        ctxBase,
      );
      await consEst.executar(
        {
          external_id: 'EST-SIM-2',
          acao: 'atualizado',
          ocorrido_em: '2026-12-05T14:00:00Z',
          registro: {
            external_id: 'EST-SIM-2',
            alterado_em: '2026-12-05T14:00:00Z',
            deposito_external_id: 'DEP-MAO',
            deposito_nome: 'CD Manaus',
            produto_external_id: 'EXT-FIL-0201',
            saldo: 96,
            filial_external_id: 'FIL-01',
          },
        } as never,
        ctxBase,
      );

      // Atualização posterior sem previsão preserva a previsão já gravada
      await consEst.executar(
        {
          external_id: 'EST-BASE',
          acao: 'atualizado',
          ocorrido_em: '2026-12-05T15:00:00Z',
          registro: {
            external_id: 'EST-BASE',
            alterado_em: '2026-12-05T15:00:00Z',
            deposito_external_id: 'DEP-MAO',
            deposito_nome: 'CD Manaus',
            produto_external_id: 'EXT-FIL-0192',
            saldo: 0,
            filial_external_id: 'FIL-01',
          },
        } as never,
        ctxBase,
      );

      const consProd = criarConsumidorProdutoNoDoErp(resolver);
      await consProd.executar(
        {
          external_id: 'EXT-FIL-0192',
          acao: 'atualizado',
          registro: {
            external_id: 'EXT-FIL-0192',
            similares: [
              { similar_external_id: 'EXT-FIL-0195', ordem: 1, motivo: 'Equivalente Mann-Filter' },
              { similar_external_id: 'EXT-FIL-0201', ordem: 2, motivo: 'Equivalente Mahle' },
              { similar_external_id: 'EXT-FIL-0192', ordem: 3, motivo: 'Auto-referência ignorada' },
            ],
          },
        } as never,
        ctxBase,
      );

      // Similar desconhecido lança ReferenciaAusenteErp para retentativa da outbox
      await expect(
        consProd.executar(
          {
            external_id: 'EXT-FIL-0192',
            acao: 'atualizado',
            registro: {
              external_id: 'EXT-FIL-0192',
              similares: [{ similar_external_id: 'EXT-DESCONHECIDO', ordem: 1 }],
            },
          } as never,
          ctxBase,
        ),
      ).rejects.toBeInstanceOf(ReferenciaAusenteErp);

      // Consulta catalogo.estoque_filial@1 retorna saldo + previsão
      const estRes = await consultaEstoqueFilial.executar(
        { produto_ids: [PROD_BASE, PROD_SIM_1], filial_id: FILIAL_1 },
        { db, tenantId: A, usuario: { id: 'u1', perfil: 'vendedor' }, parametros: () => ({}), consultar: vi.fn() } as never,
      );
      const baseItem = estRes.itens.find((i: { produto_id: string }) => i.produto_id === PROD_BASE);
      expect(baseItem).toEqual({
        produto_id: PROD_BASE,
        quantidade_base: 0,
        previsao_chegada_em: '2026-12-12',
        oc_numero: 'OC-918',
        oc_quantidade_escala4: 4_000_000,
      });

      const consultarCore = vi.fn().mockResolvedValue({
        clientes: [],
        usuarios: [],
        produtos: [
          { id: PROD_SIM_1, sku: 'FIL-0195', nome: 'Filtro Óleo Blindado', marca: 'Mann-Filter', unidade: 'UN', caixa_master_unidade: 'CX', caixa_master_quantidade: 12, preco_venda_cents: 2540, ativo: true },
          { id: PROD_SIM_2, sku: 'FIL-0201', nome: 'Filtro Óleo Blindado', marca: 'Mahle', unidade: 'UN', caixa_master_unidade: 'CX', caixa_master_quantidade: 12, preco_venda_cents: 2490, ativo: true },
        ],
      });

      // Vendedor vê similares com saldo e preço
      const simVendedor = await consultaSimilaresProduto.executar(
        { produto_id: PROD_BASE, filial_id: FILIAL_1 },
        { db, tenantId: A, usuario: { id: 'u1', perfil: 'vendedor' }, parametros: () => ({}), consultar: consultarCore } as never,
      );
      expect(simVendedor.quantidade_base).toBe(0);
      expect(simVendedor.previsao_chegada_em).toBe('2026-12-12');
      expect(simVendedor.oc_numero).toBe('OC-918');
      expect(simVendedor.oc_quantidade_escala4).toBe(4_000_000);
      expect(simVendedor.similares).toHaveLength(2);
      expect(simVendedor.similares[0]).toMatchObject({ sku: 'FIL-0195', quantidade_base: 148, preco_cents: 2540, ordem: 1 });
      expect(simVendedor.similares[1]).toMatchObject({ sku: 'FIL-0201', quantidade_base: 96, preco_cents: 2490, ordem: 2 });

      // RN-CAT-05: Promotor sem permissão de preço recebe preco_cents: null
      const simPromotor = await consultaSimilaresProduto.executar(
        { produto_id: PROD_BASE, filial_id: FILIAL_1 },
        { db, tenantId: A, usuario: { id: 'u2', perfil: 'promotor' }, parametros: () => ({}), consultar: consultarCore } as never,
      );
      expect(simPromotor.similares.every((s: { preco_cents: number | null }) => s.preco_cents === null)).toBe(true);

      // Sync SQL inclui produto_similar e colunas de previsão em estoque_saldo
      const pullSim = sqlPullPreco('produto_similar', { desde: null, ate: '2026-12-31T00:00:00Z', limite: 50 }, null, null);
      expect(pullSim.sql).toContain('catalogo.produto_similar');
      const pullEst = sqlPullPreco('estoque_saldo', { desde: null, ate: '2026-12-31T00:00:00Z', limite: 50 }, null, [FILIAL_1]);
      expect(pullEst.sql).toContain('previsao_chegada_em');
      expect(pullEst.sql).toContain('oc_numero');
      expect(pullEst.sql).toContain('oc_quantidade_escala4');
    });
  });

  it('A-2C-02 (RN-CORE-04, RN-CAT-06, RN-CAT-05): rota /produtos/:id/similares bloqueia cliente fora da carteira (403), respeita tabela ativa/vigente sem precoFallback e oculta preço do promotor', async () => {
    expect(rotaSimilaresProduto.carteira).toBe('filtrar_no_dominio');
    await emTransacao(async (db) => {
      const CLIENTE_V1 = '30000000-0000-4000-8000-000000000001';
      const CLIENTE_INATIVA = '30000000-0000-4000-8000-000000000002';
      const TAB_ATIVA = '40000000-0000-4000-8000-000000000001';
      const TAB_INATIVA = '40000000-0000-4000-8000-000000000002';

      await db.query(`insert into catalogo.produto_similar (tenant_id, produto_id, similar_produto_id, ordem, motivo, ativo) values (plataforma.tenant_atual(), $1, $2, 1, 'Equiv 1', true), (plataforma.tenant_atual(), $1, $3, 2, 'Equiv 2', true)`, [PROD_BASE, PROD_SIM_1, PROD_SIM_2]);
      await db.query(`insert into catalogo.tabela_preco (id, tenant_id, codigo, nome, ativo) values ($1, plataforma.tenant_atual(), 'TAB-SIM-AT', 'Ativa', true), ($2, plataforma.tenant_atual(), 'TAB-SIM-IN', 'Inativa', false)`, [TAB_ATIVA, TAB_INATIVA]);
      await db.query(`insert into catalogo.cliente_tabela_preco (tenant_id, cliente_id, tabela_preco_id) values (plataforma.tenant_atual(), $1, $2), (plataforma.tenant_atual(), $3, $4)`, [CLIENTE_V1, TAB_ATIVA, CLIENTE_INATIVA, TAB_INATIVA]);
      // Na tabela ativa: PROD_SIM_1 vigente (4186 cents); PROD_SIM_2 NÃO está na tabela (e tem preco_venda_cents=2490 no Core que NÃO pode vazar!)
      await db.query(
        `insert into catalogo.tabela_preco_item (tenant_id, tabela_preco_id, produto_id, filial_id, preco_cents, vigencia_inicio, vigencia_fim)
         values (plataforma.tenant_atual(), $1, $2, $3, 4186, '2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z'),
                (plataforma.tenant_atual(), $4, $2, $3, 9999, null, null)`,
        [TAB_ATIVA, PROD_SIM_1, FILIAL_1, TAB_INATIVA],
      );

      const consultarCore = vi.fn().mockResolvedValue({
        clientes: [],
        usuarios: [],
        produtos: [
          { id: PROD_SIM_1, sku: 'FIL-0195', nome: 'Filtro 1', marca: 'Mann', unidade: 'UN', preco_venda_cents: 2540, ativo: true },
          { id: PROD_SIM_2, sku: 'FIL-0201', nome: 'Filtro 2', marca: 'Mahle', unidade: 'UN', preco_venda_cents: 2490, ativo: true },
        ],
      });

      const chamarRota = (perfil: 'vendedor' | 'promotor', carteira: Set<string> | 'tenant', clienteId: string, agoraIso = '2026-12-10T12:00:00Z') =>
        rotaSimilaresProduto.executar({
          usuario: { id: 'u1', tenant_id: A, perfil },
          params: { id: PROD_BASE },
          query: { filial_id: FILIAL_1, cliente_id: clienteId },
          parametros: () => ({}),
          agora: () => new Date(agoraIso),
          carteira: async () => carteira,
          comTenant: async (fn: (d: unknown, t: unknown) => Promise<unknown>) => fn(db, { consultar: consultarCore }),
        } as never);

      // RN-CORE-04: Vendedor 2 (sem CLIENTE_V1 na carteira) recebe 403 FORA_DA_CARTEIRA
      await expect(chamarRota('vendedor', new Set(['30000000-0000-4000-8000-000000000099']), CLIENTE_V1)).rejects.toMatchObject({
        status: 403,
        codigo: 'FORA_DA_CARTEIRA',
      });

      // RN-CAT-06: Vendedor 1 (dono da carteira) recebe 4186 no item da tabela ativa e NULL no item fora da tabela (sem precoFallback!)
      const okV1 = (await chamarRota('vendedor', new Set([CLIENTE_V1]), CLIENTE_V1)) as { similares: Array<{ produto_id: string; preco_cents: number | null }> };
      expect(okV1.similares.find((s) => s.produto_id === PROD_SIM_1)?.preco_cents).toBe(4186);
      expect(okV1.similares.find((s) => s.produto_id === PROD_SIM_2)?.preco_cents).toBeNull();

      // RN-CAT-06: vigência vencida -> preco_cents: null (sem precoFallback)
      const vencida = (await chamarRota('vendedor', new Set([CLIENTE_V1]), CLIENTE_V1, '2027-01-05T12:00:00Z')) as { similares: Array<{ produto_id: string; preco_cents: number | null }> };
      expect(vencida.similares.every((s) => s.preco_cents === null)).toBe(true);

      // RN-CAT-06: cliente vinculado a tabela INATIVA -> preco_cents: null (sem precoFallback)
      const tabInativa = (await chamarRota('vendedor', new Set([CLIENTE_INATIVA]), CLIENTE_INATIVA)) as { similares: Array<{ produto_id: string; preco_cents: number | null }> };
      expect(tabInativa.similares.every((s) => s.preco_cents === null)).toBe(true);

      // RN-CAT-05: promotor mesmo com cliente na carteira e tabela ativa recebe preco_cents: null
      const promotor = (await chamarRota('promotor', new Set([CLIENTE_V1]), CLIENTE_V1)) as { similares: Array<{ produto_id: string; preco_cents: number | null }> };
      expect(promotor.similares.every((s) => s.preco_cents === null)).toBe(true);
    });
  });
});

