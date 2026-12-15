/**
 * T-0066 × Postgres real (fixture dois-tenants, RLS): consumidores de `integracao.preco|estoque.atualizado@1` no Catálogo.
 * Cada caso roda numa transação desfeita no fim. Cobre idempotência, inativação, referência ausente (RN-INT-04) e isolamento
 * por tenant. O produto é resolvido por um resolvedor injetado (a consulta do Core é testada no Core). Pula sem Postgres.
 */
import { definirTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { ConsumidorEvento, ContextoConsumo } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { manifest } from '../manifest';
import { ProdutoConteudoSyncSchema, ProdutoReferenciaSyncSchema } from '../contracts';
import { sqlPullPreco } from './sync';
import { criarConsumidorTabelaEscalonadaDoErp, criarConsumidorCatalogoNoDoErp, criarConsumidorEstoqueDoErp, criarConsumidorPrecoDoErp, criarConsumidorProdutoNoDoErp, ReferenciaAusenteErp, type ResolverFilial, type ResolverProdutos } from './consumidores-erp';
import { moduloApi } from './index';
import { criarRepositorioPostgres, esquecerRetratoCatalogo, SEM_MARCAS } from './repositorio-postgres';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const PROD = '0ca00000-0000-4000-8000-0000000000f1';
const PROD2 = '0ca00000-0000-4000-8000-0000000000f2';
const PROD_AUDSUP1 = '0ca00000-0000-4000-8000-0000000000f3';
const PROD_AUDSUP2 = '0ca00000-0000-4000-8000-0000000000f4';
const AGORA = new Date('2026-11-04T15:00:00Z');

describe('T-0066: manifesto e moduloApi ligam os consumidores do ERP no Catálogo', () => {
  it('RN-INT-04: preço e estoque declarados no manifesto têm consumidor registrado no moduloApi', () => {
    for (const n of ['integracao.preco.atualizado@1', 'integracao.estoque.atualizado@1', 'integracao.catalogo_no.atualizado@1', 'integracao.produto.atualizado@1']) {
      expect(manifest.consome).toContain(n);
      expect(moduloApi.consumidores?.map((c) => c.evento.nome)).toContain(n);
    }
  });
});

describe.skipIf(semBanco())('Catálogo T-0066 × Postgres: consumidores de preço e estoque do ERP', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 3 });
  });
  afterAll(async () => {
    await pool.end();
  });

  const PRODUTOS_TESTE = new Map<string, string>([
    ['P-1', PROD],
    ['P-2', PROD2],
    ['AUDSUP1', PROD_AUDSUP1],
    ['AUDSUP2', PROD_AUDSUP2],
  ]);
  const resolver: ResolverProdutos = async (_ctx, ids) =>
    new Map(ids.flatMap((i) => (PRODUTOS_TESTE.has(i) ? [[i, PRODUTOS_TESTE.get(i)!] as const] : [])));

  async function emTransacao(tenant: string, fn: (t: Teste) => Promise<void>, concorrentes: { id: string; nome: string; ativo: boolean; external_id: string | null }[] = []): Promise<void> {
    const c = await pool.connect();
    try {
      await c.query('begin');
      await definirTenant(c, tenant);
      // RN-CAT-13 (0045): as marcas são do próprio Catálogo
      for (const m of concorrentes) {
        await c.query(`insert into catalogo.marca_concorrente (id, tenant_id, nome, ativo, external_id) values ($1, plataforma.tenant_atual(), $2, $3, $4)`, [m.id, m.nome, m.ativo, m.external_id]);
      }
      const criarCtx = () =>
        ({
          db: c,
          agora: () => AGORA,
          fuso: () => 'America/Manaus',
          parametros: () => ({}),
          envelope: { evento_id: 'x', tenant_id: tenant },
          publicar: vi.fn(async () => ({})),
          consultar: vi.fn(),
          log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
        }) as unknown as ContextoConsumo;
      const entregar = async (cons: ConsumidorEvento, payload: unknown) => {
        await cons.executar(cons.evento.schema.parse(payload), criarCtx());
      };
      const entregarBruto = async (cons: ConsumidorEvento, payload: unknown) => {
        await cons.executar(payload as never, criarCtx());
      };
      const q = async <R = Record<string, unknown>>(sql: string, v: unknown[] = []) => (await c.query(sql, v)).rows as R[];
      await fn({ entregar, entregarBruto, q });
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  }
  interface Teste {
    entregar(cons: ConsumidorEvento, payload: unknown): Promise<void>;
    entregarBruto(cons: ConsumidorEvento, payload: unknown): Promise<void>;
    q<R = Record<string, unknown>>(sql: string, v?: unknown[]): Promise<R[]>;
  }

  // core.filiais@1 simulada (T-0149, RN-CORE-39): nulo = a filial padrão do tenant da transação; FIL-2 = Boa Vista; outra chave = ainda não chegou
  const FIL_BVB = '0f000000-0000-4000-8000-0000000000b2';
  const resolverFilial: ResolverFilial = async (ctx, externalId) => {
    if (externalId === null) return (await ctx.db.query<{ id: string }>('select core.filial_padrao_id(plataforma.tenant_atual()) as id')).rows[0]!.id;
    if (externalId === 'FIL-2') return FIL_BVB;
    throw new ReferenciaAusenteErp('filial');
  };
  const preco = criarConsumidorPrecoDoErp(resolver, undefined, resolverFilial);
  const estoque = criarConsumidorEstoqueDoErp(resolver, resolverFilial);
  const noCons = criarConsumidorCatalogoNoDoErp();
  const produtoNo = criarConsumidorProdutoNoDoErp(resolver);
  // Envelope e registro no formato do contracts do Integracao (T-0024): lote, entidade, hash e alterado_em/external_id do registro.
  const env = (entidade: string, external_id: string, acao: string, registro: Record<string, unknown>, ocorrido_em = '2026-11-04T10:00:00Z') => ({
    lote_id: '11111111-1111-4111-8111-111111111111',
    entidade,
    external_id,
    acao,
    hash: 'h',
    ocorrido_em,
    registro: { external_id, alterado_em: '2026-11-04T10:00:00Z', ...registro },
  });
  const evNo = (id: string, pai: string | null, nivel: number, extra: Record<string, unknown> = {}, acao = 'criado') => env('catalogo_no', id, acao, { codigo: id, nome: `Nó ${id}`, pai_external_id: pai, nivel, ordem: 1, ...extra });
  const evProdutoNo = (no: string | null, acao = 'atualizado') => env('produto', 'P-1', acao, { sku: 'SKU-1', nome: 'Produto 1', unidade: 'UN', catalogo_no_external_id: no });
  const evPreco = (extra: Record<string, unknown> = {}, acao = 'criado', external_id = 'PR-T66') => env('preco', external_id, acao, { tabela_external_id: 'TAB-T66', tabela_nome: 'Atacado ERP', vigencia_inicio: '2026-11-01', vigencia_fim: null, produto_external_id: 'P-1', preco_cents: 1500, ...extra });
  const evEstoque = (extra: Record<string, unknown> = {}, acao = 'criado', external_id = 'ES-T66', ocorrido_em = '2026-11-04T10:00:00Z') =>
    env('estoque', external_id, acao, { deposito_external_id: 'DEP-T66', deposito_nome: 'Matriz', produto_external_id: 'P-1', saldo: 12.5, ...extra }, ocorrido_em);
  const itens = (t: Teste) => t.q<{ preco_cents: string; vigencia_fim: string | null }>("select preco_cents, vigencia_fim from catalogo.tabela_preco_item where external_id = 'PR-T66' and deleted_at is null");

  it('RN-INT-02: preço cria tabela e item; reentrega e atualização não duplicam; inativação faz soft delete', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(preco, evPreco());
      await t.entregar(preco, evPreco());
      await t.entregar(preco, evPreco({ preco_cents: 1700, vigencia_fim: '2026-11-30' }, 'atualizado'));
      expect((await t.q("select 1 from catalogo.tabela_preco where external_id = 'TAB-T66'")).length).toBe(1);
      const i = await itens(t);
      expect(i.length).toBe(1);
      expect(Number(i[0]!.preco_cents)).toBe(1700);
      expect(i[0]!.vigencia_fim).not.toBeNull();
      await t.entregar(preco, { lote_id: '11111111-1111-4111-8111-111111111111', entidade: 'preco', external_id: 'PR-T66', acao: 'inativado', hash: 'h2', ocorrido_em: '2026-11-04T11:00:00Z' });
      expect((await itens(t)).length).toBe(0);
      expect((await t.q("select 1 from catalogo.tabela_preco_item where external_id = 'PR-T66'")).length).toBe(1);
    });
  });

  it('RN-CORE-39: preço do ERP com filial_external_id vai para a filial; ausente = padrão; filial desconhecida repete (referencia_ausente)', async () => {
    const filiais = (t: Teste) => t.q<{ filial_id: string; padrao: boolean }>("select i.filial_id, i.filial_id = core.filial_padrao_id(plataforma.tenant_atual()) as padrao from catalogo.tabela_preco_item i where i.external_id = 'PR-T66' and i.deleted_at is null");
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(preco, evPreco());
      expect(await filiais(t)).toEqual([expect.objectContaining({ padrao: true })]);
      await t.entregar(preco, evPreco({ filial_external_id: 'FIL-2' }, 'atualizado'));
      expect(await filiais(t)).toEqual([{ filial_id: FIL_BVB, padrao: false }]);
      await expect(t.entregar(preco, evPreco({ filial_external_id: 'FIL-NAO-CHEGOU' }, 'atualizado'))).rejects.toBeInstanceOf(ReferenciaAusenteErp);
    });
  });

  it('RN-CORE-39: item de preço que muda de filial deixa tombstone na filial antiga e linha viva na nova (o pull filtra por filial)', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(preco, evPreco());
      const antiga = (await t.q<{ filial_id: string }>("select filial_id from catalogo.tabela_preco_item where external_id = 'PR-T66' and deleted_at is null"))[0]!.filial_id;
      await t.entregar(preco, evPreco({ filial_external_id: 'FIL-2' }, 'atualizado'));
      const todas = await t.q<{ filial_id: string; morta: boolean }>("select filial_id, deleted_at is not null as morta from catalogo.tabela_preco_item where external_id = 'PR-T66' order by morta");
      expect(todas).toEqual([{ filial_id: FIL_BVB, morta: false }, { filial_id: antiga, morta: true }]);
      // mesma filial de novo: nada de tombstone extra
      await t.entregar(preco, evPreco({ filial_external_id: 'FIL-2', preco_cents: 1800 }, 'atualizado'));
      expect((await t.q("select 1 from catalogo.tabela_preco_item where external_id = 'PR-T66'")).length).toBe(2);
    });
  });

  it('RN-CORE-39: depósito que muda de filial apaga o antigo (tombstone com a filial velha) e recria o depósito e os saldos na filial nova', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(estoque, evEstoque());
      const antiga = (await t.q<{ filial_id: string }>("select filial_id from catalogo.deposito where external_id = 'DEP-T66' and deleted_at is null"))[0]!.filial_id;
      await t.entregar(estoque, evEstoque({ filial_external_id: 'FIL-2', saldo: 9 }, 'atualizado'));
      const deps = await t.q<{ filial_id: string; morta: boolean }>("select filial_id, deleted_at is not null as morta from catalogo.deposito where external_id = 'DEP-T66' order by morta");
      expect(deps).toEqual([{ filial_id: FIL_BVB, morta: false }, { filial_id: antiga, morta: true }]);
      const saldos = await t.q<{ filial_id: string; morta: boolean; quantidade: string }>(
        "select d.filial_id, s.deleted_at is not null as morta, s.quantidade::text as quantidade from catalogo.estoque_saldo s join catalogo.deposito d on d.id = s.deposito_id where d.external_id = 'DEP-T66' order by morta",
      );
      expect(saldos.map((x) => [x.filial_id, x.morta, Number(x.quantidade)])).toEqual([[FIL_BVB, false, 9], [antiga, true, expect.any(Number)]]);
    });
  });

  it('RN-CORE-39: estoque do ERP: depósito novo nasce na padrão; filial informada move o depósito; ausente em depósito conhecido não muda', async () => {
    const dep = (t: Teste) => t.q<{ filial_id: string }>("select filial_id from catalogo.deposito where external_id = 'DEP-T66' and deleted_at is null");
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(estoque, evEstoque());
      const padrao = (await dep(t))[0]!.filial_id;
      await t.entregar(estoque, evEstoque({ filial_external_id: 'FIL-2' }, 'atualizado'));
      expect((await dep(t))[0]!.filial_id).toBe(FIL_BVB);
      await t.entregar(estoque, evEstoque({ saldo: 3 }, 'atualizado'));
      expect((await dep(t))[0]!.filial_id).toBe(FIL_BVB);
      await t.entregar(estoque, evEstoque({ filial_external_id: null }, 'atualizado'));
      expect((await dep(t))[0]!.filial_id).toBe(padrao);
    });
  });

  it('RN-CORE-39: escalonada do ERP sem filial vale para todas (filial nula); com filial, a faixa da filial convive com a geral', async () => {
    const esc = criarConsumidorTabelaEscalonadaDoErp(resolver, resolverFilial);
    const base = { produto_external_id: 'P-1', medida: null, quantidade_minima: 10, preco_unidade_cents: 900, vigencia_inicio: '2026-11-01', vigencia_fim: null };
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(esc, env('tabela_escalonada', 'ESC-GERAL', 'criado', base));
      await t.entregar(esc, env('tabela_escalonada', 'ESC-BVB', 'criado', { ...base, preco_unidade_cents: 950, filial_external_id: 'FIL-2' }));
      const r = await t.q<{ external_id: string; filial_id: string | null }>("select external_id, filial_id from catalogo.tabela_escalonada where external_id in ('ESC-GERAL', 'ESC-BVB') and deleted_at is null order by external_id");
      expect(r).toEqual([{ external_id: 'ESC-BVB', filial_id: FIL_BVB }, { external_id: 'ESC-GERAL', filial_id: null }]);
    });
  });

  it('RN-VEN-23: faixa do ERP que colide na chave com outra faixa viva não repete em loop: manual é adotada, a do ERP antigo sai e a nova vale', async () => {
    const esc = criarConsumidorTabelaEscalonadaDoErp(resolver);
    const evEsc = (external_id: string, extra: Record<string, unknown> = {}) =>
      env('tabela_escalonada', external_id, 'criado', { produto_external_id: 'P-1', medida: 'FD', quantidade_minima: 10, preco_unidade_cents: 900, vigencia_inicio: '2026-11-01', vigencia_fim: null, ...extra });
    const vivas = (t: Teste) => t.q<{ external_id: string | null; preco: string }>("select external_id, preco_unidade_cents::text as preco from catalogo.tabela_escalonada where produto_id = $1 and deleted_at is null order by external_id", [PROD]);
    await emTransacao(A.tenantId, async (t) => {
      // 1) faixa manual na mesma chave: adotada (uma linha viva, com o external_id do ERP)
      await t.q("insert into catalogo.tabela_escalonada (tenant_id, produto_id, medida, quantidade_minima, preco_unidade_cents, vigencia_inicio) values ($1, $2, 'FD', 10, 800, '2026-11-01')", [A.tenantId, PROD]);
      await t.entregar(esc, evEsc('ESC-A'));
      expect(await vivas(t)).toEqual([{ external_id: 'ESC-A', preco: '900' }]);
      // 2) outro external_id do ERP na mesma chave: antes era 23505 em loop; agora o novo vale e o antigo sai (soft delete)
      await t.entregar(esc, evEsc('ESC-B', { preco_unidade_cents: 850 }));
      expect(await vivas(t)).toEqual([{ external_id: 'ESC-B', preco: '850' }]);
      // 3) reentrega é idempotente
      await t.entregar(esc, evEsc('ESC-B', { preco_unidade_cents: 850 }));
      expect(await vivas(t)).toHaveLength(1);
      // 4) o ERP muda a chave de ESC-C (mínimo 20 -> 10) para a de ESC-B, ainda viva: ESC-B sai e ESC-C vale
      await t.entregar(esc, evEsc('ESC-C', { quantidade_minima: 20 }));
      await t.entregar(esc, evEsc('ESC-C', { quantidade_minima: 10, preco_unidade_cents: 700 }));
      expect(await vivas(t)).toEqual([{ external_id: 'ESC-C', preco: '700' }]);
    });
  });

  it('RN-VEN-23: faixa do ERP entra só no tenant do evento (o outro tenant não a vê)', async () => {
    const esc = criarConsumidorTabelaEscalonadaDoErp(resolver);
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(esc, env('tabela_escalonada', 'ESC-ISO', 'criado', { produto_external_id: 'P-1', medida: null, quantidade_minima: 3, preco_unidade_cents: 500, vigencia_inicio: '2026-11-01', vigencia_fim: null }));
      expect((await t.q("select 1 from catalogo.tabela_escalonada where external_id = 'ESC-ISO' and tenant_id = $1", [B.tenantId])).length).toBe(0);
    });
  });

  it('RN-INT-04: produto ainda ausente lança ReferenciaAusenteErp e não grava órfão', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await expect(t.entregar(preco, evPreco({ produto_external_id: 'P-NAO-CHEGOU' }))).rejects.toBeInstanceOf(ReferenciaAusenteErp);
      await expect(t.entregar(estoque, evEstoque({ produto_external_id: 'P-NAO-CHEGOU' }))).rejects.toBeInstanceOf(ReferenciaAusenteErp);
      expect((await t.q("select 1 from catalogo.tabela_preco_item where external_id = 'PR-T66'")).length).toBe(0);
      expect((await t.q("select 1 from catalogo.estoque_saldo where external_id = 'ES-T66'")).length).toBe(0);
    });
  });

  it('RN-INT-02: estoque cria depósito e saldo; reentrega atualiza a quantidade sem duplicar; inativação some o saldo', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(estoque, evEstoque());
      await t.entregar(estoque, evEstoque({ saldo: 3 }, 'atualizado'));
      expect((await t.q("select 1 from catalogo.deposito where external_id = 'DEP-T66'")).length).toBe(1);
      const s = await t.q<{ quantidade: string }>("select quantidade from catalogo.estoque_saldo where external_id = 'ES-T66' and deleted_at is null");
      expect(s.length).toBe(1);
      expect(Number(s[0]!.quantidade)).toBe(3);
      await t.entregar(estoque, { lote_id: '11111111-1111-4111-8111-111111111111', entidade: 'estoque', external_id: 'ES-T66', acao: 'inativado', hash: 'h2', ocorrido_em: '2026-11-04T11:00:00Z' });
      expect((await t.q("select 1 from catalogo.estoque_saldo where external_id = 'ES-T66' and deleted_at is null")).length).toBe(0);
    });
  });

  describe('RN-INT-02: saldo vivo único por depósito+produto (estoque_saldo_uk)', () => {
    const dep = (d: string, saldo: number) => ({ deposito_external_id: d, deposito_nome: d, saldo });
    const vivos = (t: Teste, dep: string) =>
      t.q<{ id: string; external_id: string; quantidade: string }>(
        'select s.id, s.external_id, s.quantidade::text as quantidade from catalogo.estoque_saldo s join catalogo.deposito d on d.id = s.deposito_id where d.external_id = $1 and s.deleted_at is null',
        [dep],
      );

    it('RN-INT-02: external_id novo no par que já tem saldo vivo adota a linha (mesmo id) e não estoura 23505', async () => {
      await emTransacao(A.tenantId, async (t) => {
        await t.entregar(estoque, evEstoque(dep('DEP-1', 5), 'atualizado', 'ES-VELHO'));
        const antes = await vivos(t, 'DEP-1');
        await t.entregar(estoque, evEstoque(dep('DEP-1', 8), 'atualizado', 'ES-NOVO', '2026-11-04T11:00:00Z'));
        const depois = await vivos(t, 'DEP-1');
        expect(depois.length).toBe(1);
        expect(depois[0]!.external_id).toBe('ES-NOVO');
        expect(depois[0]!.id).toBe(antes[0]!.id);
        expect(Number(depois[0]!.quantidade)).toBe(8);
        // reentrega do mesmo evento: mesmo estado (igual aplica, idempotente)
        await t.entregar(estoque, evEstoque(dep('DEP-1', 8), 'atualizado', 'ES-NOVO', '2026-11-04T11:00:00Z'));
        expect(await vivos(t, 'DEP-1')).toEqual(depois);
        // linha própria mais nova que o evento parado: não sobrescreve nem dá erro
        await t.entregar(estoque, evEstoque(dep('DEP-1', 9), 'atualizado', 'ES-NOVO', '2026-11-04T13:30:00Z'));
        await t.entregar(estoque, evEstoque(dep('DEP-1', 8), 'atualizado', 'ES-NOVO', '2026-11-04T12:52:00Z'));
        expect(Number((await vivos(t, 'DEP-1'))[0]!.quantidade)).toBe(9);
        // saldo do par sem atualizado_erp_em: adotado
        await t.entregar(estoque, evEstoque(dep('DEP-3', 5), 'atualizado', 'ES-Z'));
        await t.q("update catalogo.estoque_saldo set atualizado_erp_em = null where external_id = 'ES-Z'");
        await t.entregar(estoque, evEstoque(dep('DEP-3', 6), 'atualizado', 'ES-W', '2026-11-04T09:00:00Z'));
        const adotado = await vivos(t, 'DEP-3');
        expect(adotado.map((x) => x.external_id)).toEqual(['ES-W']);
        expect(Number(adotado[0]!.quantidade)).toBe(6);
      });
    });

    it('RN-INT-04: evento mais velho que o saldo do par não grava e não dá erro', async () => {
      await emTransacao(A.tenantId, async (t) => {
        await t.entregar(estoque, evEstoque(dep('DEP-1', 5), 'atualizado', 'ES-VELHO', '2026-11-04T12:00:00Z'));
        await t.entregar(estoque, evEstoque(dep('DEP-1', 8), 'atualizado', 'ES-NOVO', '2026-11-04T09:00:00Z'));
        const v = await vivos(t, 'DEP-1');
        expect(v.length).toBe(1);
        expect(v[0]!.external_id).toBe('ES-VELHO');
        expect(Number(v[0]!.quantidade)).toBe(5);
      });
    });

    it('RN-INT-04: linha própria mais nova que o evento que a move para outro par: o saldo do par não é apagado', async () => {
      await emTransacao(A.tenantId, async (t) => {
        await t.entregar(estoque, evEstoque(dep('DEP-1', 4), 'atualizado', 'ES-X', '2026-11-04T12:00:00Z'));
        await t.entregar(estoque, evEstoque(dep('DEP-2', 6), 'atualizado', 'ES-Y'));
        await t.entregar(estoque, evEstoque(dep('DEP-2', 7), 'atualizado', 'ES-X', '2026-11-04T11:00:00Z'));
        expect((await vivos(t, 'DEP-2')).map((x) => x.external_id)).toEqual(['ES-Y']);
        expect((await vivos(t, 'DEP-1')).map((x) => x.external_id)).toEqual(['ES-X']);
      });
    });

    it('RN-INT-02: linha que muda para um par já ocupado apaga a do par e move a própria', async () => {
      await emTransacao(A.tenantId, async (t) => {
        await t.entregar(estoque, evEstoque(dep('DEP-1', 4), 'atualizado', 'ES-X'));
        await t.entregar(estoque, evEstoque(dep('DEP-2', 6), 'atualizado', 'ES-Y'));
        await t.entregar(estoque, evEstoque(dep('DEP-2', 7), 'atualizado', 'ES-X', '2026-11-04T11:00:00Z'));
        const v = await vivos(t, 'DEP-2');
        expect(v.map((x) => x.external_id)).toEqual(['ES-X']);
        expect(Number(v[0]!.quantidade)).toBe(7);
        expect((await t.q("select 1 from catalogo.estoque_saldo where external_id = 'ES-Y' and deleted_at is not null")).length).toBe(1);
      });
    });
  });

  it('RF-CAT-04: árvore do ERP cria nós em cadeia, é idempotente e o pai ausente repete na outbox; inativação faz soft delete', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await expect(t.entregar(noCons, evNo('N-T61-2', 'N-T61-1', 2))).rejects.toBeInstanceOf(ReferenciaAusenteErp);
      await t.entregar(noCons, evNo('N-T61-1', null, 1));
      await t.entregar(noCons, evNo('N-T61-2', 'N-T61-1', 2));
      await t.entregar(noCons, evNo('N-T61-2', 'N-T61-1', 2, { nome: 'Renomeado' }, 'atualizado'));
      const nos = await t.q<{ nome: string; nivel: number }>("select nome, nivel from catalogo.catalogo_no where external_id like 'N-T61-%' and deleted_at is null order by nivel");
      expect(nos.map((n) => n.nome)).toEqual(['Nó N-T61-1', 'Renomeado']);
      await t.entregar(noCons, { lote_id: '11111111-1111-4111-8111-111111111111', entidade: 'catalogo_no', external_id: 'N-T61-2', acao: 'inativado', hash: 'h2', ocorrido_em: '2026-11-04T11:00:00Z' });
      expect((await t.q("select 1 from catalogo.catalogo_no where external_id = 'N-T61-2' and deleted_at is null")).length).toBe(0);
    });
  });

  it('RN-CAT-18: nó sem external_id é adotado só pelo par pai + código', async () => {
    await emTransacao(A.tenantId, async (t) => {
      const cod = (id: string, pai: string | null, nivel: number, codigo: string) => evNo(id, pai, nivel, { codigo });
      await t.entregar(noCons, cod('N18-OUTROS', null, 1, 'OUTROS'));
      await t.entregar(noCons, cod('N18-FILT', null, 1, 'FILTRACAO'));
      // adoção: sem external_id sob N18-FILT; o ERP traz o mesmo código sob N18-OUTROS (outro pai) -> não adota
      const pai = (await t.q<{ id: string }>("select id from catalogo.catalogo_no where external_id = 'N18-FILT'"))[0]!.id;
      await t.q("insert into catalogo.catalogo_no (tenant_id, pai_id, nivel, codigo, nome, ordem, ativo) values (plataforma.tenant_atual(), $1, 2, 'MANUAL', 'Manual', 1, true)", [pai]);
      await t.entregar(noCons, cod('N18-MAN-OUTRO', 'N18-OUTROS', 2, 'MANUAL'));
      expect((await t.q("select 1 from catalogo.catalogo_no where codigo = 'MANUAL' and external_id is null and deleted_at is null")).length).toBe(1);
      // mesmo pai + código: adota o manual
      await t.entregar(noCons, cod('N18-MAN', 'N18-FILT', 2, 'MANUAL'));
      expect((await t.q("select 1 from catalogo.catalogo_no where codigo = 'MANUAL' and external_id is null and deleted_at is null")).length).toBe(0);
      expect((await t.q("select 1 from catalogo.catalogo_no where external_id = 'N18-MAN' and deleted_at is null")).length).toBe(1);
    });
  });

  it('RF-CAT-04: produto vinculado ao nó (um por produto); trocar de nó atualiza; sem nó solta; nó ou produto ausente repete', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(noCons, evNo('N-T61-1', null, 1));
      await t.entregar(noCons, evNo('N-T61-2', 'N-T61-1', 2));
      await expect(t.entregar(produtoNo, evProdutoNo('N-T61-NAO-CHEGOU'))).rejects.toBeInstanceOf(ReferenciaAusenteErp);
      await t.entregar(produtoNo, evProdutoNo('N-T61-1'));
      await t.entregar(produtoNo, evProdutoNo('N-T61-2'));
      const v = await t.q<{ no: string }>("select n.external_id as no from catalogo.produto_no v join catalogo.catalogo_no n on n.id = v.no_id where v.produto_id = $1 and v.deleted_at is null", [PROD]);
      expect(v.map((x) => x.no)).toEqual(['N-T61-2']);
      await t.entregar(produtoNo, evProdutoNo(null));
      expect((await t.q('select 1 from catalogo.produto_no where produto_id = $1 and deleted_at is null', [PROD])).length).toBe(0);
    });
  });

  describe('RF-CAT-04: arvore_catalogo embutida no produto (upsert hierárquico, limpeza de órfãos e compatibilidade legado)', () => {
    const evArvore = (prodExt: string, arvore: readonly string[] | null, extra: Record<string, unknown> = {}) =>
      env('produto', prodExt, 'atualizado', { sku: `SKU-${prodExt}`, nome: `Produto ${prodExt}`, unidade: 'UN', arvore_catalogo: arvore, ...extra });
    const nosArvore = (t: Teste) =>
      t.q<{ id: string; pai_id: string | null; nivel: number; codigo: string; nome: string; external_id: string; ativo: boolean; morto: boolean }>(
        `select id, pai_id, nivel, codigo, nome, external_id, ativo, deleted_at is not null as morto
           from catalogo.catalogo_no
          where external_id like 'ARV:%'
          order by nivel, external_id`,
      );
    const vinculoVivo = (t: Teste, prodId: string) =>
      t.q<{ no_id: string; external_id: string }>(
        `select v.no_id, n.external_id
           from catalogo.produto_no v
           join catalogo.catalogo_no n on n.id = v.no_id
          where v.produto_id = $1 and v.deleted_at is null`,
        [prodId],
      );

    it('RF-CAT-04: upsert hierárquico determinístico de 3 níveis com idempotência na reentrega', async () => {
      await emTransacao(A.tenantId, async (t) => {
        const caminho = ['Filtros', 'Óleo & Lubrificantes', 'Linha Leve'];
        await t.entregarBruto(produtoNo, evArvore('P-1', caminho));

        const primeira = await nosArvore(t);
        expect(primeira).toHaveLength(3);
        const [n1, n2, n3] = primeira;
        expect(n1).toMatchObject({ pai_id: null, nivel: 1, codigo: 'FILTROS', nome: 'Filtros', external_id: 'ARV:FILTROS', ativo: true, morto: false });
        expect(n2).toMatchObject({ pai_id: n1!.id, nivel: 2, codigo: 'OLEO-LUBRIFICANTES-E4B62E85', nome: 'Óleo & Lubrificantes', external_id: 'ARV:FILTROS/OLEO-LUBRIFICANTES-E4B62E85', ativo: true, morto: false });
        expect(n3).toMatchObject({ pai_id: n2!.id, nivel: 3, codigo: 'LINHA-LEVE', nome: 'Linha Leve', external_id: 'ARV:FILTROS/OLEO-LUBRIFICANTES-E4B62E85/LINHA-LEVE', ativo: true, morto: false });
        expect(await vinculoVivo(t, PROD)).toEqual([{ no_id: n3!.id, external_id: 'ARV:FILTROS/OLEO-LUBRIFICANTES-E4B62E85/LINHA-LEVE' }]);

        // Reentrega idempotente (com espaços sobrando): mesmos 3 UUIDs e nenhum vínculo duplicado
        await t.entregarBruto(produtoNo, evArvore('P-1', ['  Filtros ', ' Óleo & Lubrificantes  ', 'Linha Leve']));
        const segunda = await nosArvore(t);
        expect(segunda.map((x) => [x.id, x.external_id, x.morto])).toEqual(primeira.map((x) => [x.id, x.external_id, false]));
        expect(await vinculoVivo(t, PROD)).toEqual([{ no_id: n3!.id, external_id: 'ARV:FILTROS/OLEO-LUBRIFICANTES-E4B62E85/LINHA-LEVE' }]);
      });
    });

    it('FDV-01 / RF-CAT-04: Suporte, Suporte+ e Suporte- coexistem em ambas as ordens, primeira carga, delta e reenvio isolado', async () => {
      // Ordem 1: Suporte+ -> Suporte- (primeira carga, reenvio isolado e delta)
      await emTransacao(A.tenantId, async (t) => {
        await t.entregarBruto(produtoNo, evArvore('P-1', ['Motores', 'Suporte+']));
        await t.entregarBruto(produtoNo, evArvore('P-2', ['Motores', 'Suporte-']));

        const aposCarga = await nosArvore(t);
        expect(aposCarga.filter((n) => !n.morto)).toHaveLength(3);
        const porExt = new Map(aposCarga.map((n) => [n.external_id, n]));
        const noMais = porExt.get('ARV:MOTORES/SUPORTE-F6FDD5E6')!;
        const noMenos = porExt.get('ARV:MOTORES/SUPORTE-F8FDD90C')!;
        expect(noMais).toMatchObject({ codigo: 'SUPORTE-F6FDD5E6', nome: 'Suporte+', morto: false });
        expect(noMenos).toMatchObject({ codigo: 'SUPORTE-F8FDD90C', nome: 'Suporte-', morto: false });
        expect(noMais.id).not.toBe(noMenos.id);
        expect(await vinculoVivo(t, PROD)).toEqual([{ no_id: noMais.id, external_id: 'ARV:MOTORES/SUPORTE-F6FDD5E6' }]);
        expect(await vinculoVivo(t, PROD2)).toEqual([{ no_id: noMenos.id, external_id: 'ARV:MOTORES/SUPORTE-F8FDD90C' }]);

        // Reenvio isolado de P-1 (Suporte+): preserva UUIDs e mantém Suporte- intacto
        await t.entregarBruto(produtoNo, evArvore('P-1', ['Motores', 'Suporte+']));
        const aposReenvio = new Map((await nosArvore(t)).map((n) => [n.external_id, n]));
        expect(aposReenvio.get('ARV:MOTORES/SUPORTE-F6FDD5E6')).toMatchObject({ id: noMais.id, nome: 'Suporte+', morto: false });
        expect(aposReenvio.get('ARV:MOTORES/SUPORTE-F8FDD90C')).toMatchObject({ id: noMenos.id, nome: 'Suporte-', morto: false });

        // Delta: P-2 muda para Suporte (sem símbolo) -> limpa órfão Suporte-, preserva Suporte+ e cria Suporte distinto
        await t.entregarBruto(produtoNo, evArvore('P-2', ['Motores', 'Suporte']));
        const aposDelta = new Map((await nosArvore(t)).map((n) => [n.external_id, n]));
        expect(aposDelta.get('ARV:MOTORES/SUPORTE-F6FDD5E6')).toMatchObject({ id: noMais.id, nome: 'Suporte+', morto: false });
        expect(aposDelta.get('ARV:MOTORES/SUPORTE-F8FDD90C')).toMatchObject({ id: noMenos.id, morto: true, ativo: false });
        expect(aposDelta.get('ARV:MOTORES/SUPORTE')).toMatchObject({ codigo: 'SUPORTE', nome: 'Suporte', morto: false });
        expect(await vinculoVivo(t, PROD)).toEqual([{ no_id: noMais.id, external_id: 'ARV:MOTORES/SUPORTE-F6FDD5E6' }]);
        expect(await vinculoVivo(t, PROD2)).toEqual([{ no_id: aposDelta.get('ARV:MOTORES/SUPORTE')!.id, external_id: 'ARV:MOTORES/SUPORTE' }]);
      });

      // Ordem 2: Suporte- -> Suporte+ (ordem inversa produz exatamente os mesmos códigos e ARV:*)
      await emTransacao(A.tenantId, async (t) => {
        await t.entregarBruto(produtoNo, evArvore('P-1', ['Motores', 'Suporte-']));
        await t.entregarBruto(produtoNo, evArvore('P-2', ['Motores', 'Suporte+']));

        const porExt = new Map((await nosArvore(t)).map((n) => [n.external_id, n]));
        expect(porExt.get('ARV:MOTORES/SUPORTE-F8FDD90C')).toMatchObject({ codigo: 'SUPORTE-F8FDD90C', nome: 'Suporte-', morto: false });
        expect(porExt.get('ARV:MOTORES/SUPORTE-F6FDD5E6')).toMatchObject({ codigo: 'SUPORTE-F6FDD5E6', nome: 'Suporte+', morto: false });
        expect((await vinculoVivo(t, PROD)).map((v) => v.external_id)).toEqual(['ARV:MOTORES/SUPORTE-F8FDD90C']);
        expect((await vinculoVivo(t, PROD2)).map((v) => v.external_id)).toEqual(['ARV:MOTORES/SUPORTE-F6FDD5E6']);
      });
    });

    it('FDV-01 / RN-CAT-18: fluxo legado catalogo_no impede sobrescrita entre external_id distintos com mesmo código irmão e preserva ambos', async () => {
      await emTransacao(A.tenantId, async (t) => {
        await t.entregar(noCons, evNo('N-PAI', null, 1, { codigo: 'MOTORES', nome: 'Motores' }));
        await t.entregar(noCons, evNo('N-SUP-MAIS', 'N-PAI', 2, { codigo: 'SUPORTE', nome: 'Suporte+' }));
        await t.entregar(noCons, evNo('N-SUP-MENOS', 'N-PAI', 2, { codigo: 'SUPORTE', nome: 'Suporte-' }));

        const nos = await t.q<{ id: string; external_id: string; codigo: string; nome: string }>(
          "select id, external_id, codigo, nome from catalogo.catalogo_no where external_id in ('N-SUP-MAIS', 'N-SUP-MENOS') and deleted_at is null order by external_id",
        );
        expect(nos).toHaveLength(2);
        const mais = nos.find((n) => n.external_id === 'N-SUP-MAIS')!;
        const menos = nos.find((n) => n.external_id === 'N-SUP-MENOS')!;
        expect(mais).toMatchObject({ external_id: 'N-SUP-MAIS', codigo: 'SUPORTE', nome: 'Suporte+' });
        expect(menos.nome).toBe('Suporte-');
        expect(menos.codigo).toMatch(/^SUPORTE-[0-9A-F]{8}$/);
        expect(mais.id).not.toBe(menos.id);

        // Delta / reenvio isolado de N-SUP-MENOS atualiza só N-SUP-MENOS sem sobrescrever N-SUP-MAIS
        await t.entregar(noCons, evNo('N-SUP-MENOS', 'N-PAI', 2, { codigo: 'SUPORTE', nome: 'Suporte- Revisado' }, 'atualizado'));
        const aposDelta = await t.q<{ id: string; external_id: string; codigo: string; nome: string }>(
          "select id, external_id, codigo, nome from catalogo.catalogo_no where external_id in ('N-SUP-MAIS', 'N-SUP-MENOS') and deleted_at is null order by external_id",
        );
        expect(aposDelta.find((n) => n.external_id === 'N-SUP-MAIS')).toEqual(mais);
        expect(aposDelta.find((n) => n.external_id === 'N-SUP-MENOS')).toMatchObject({ id: menos.id, codigo: menos.codigo, nome: 'Suporte- Revisado' });

        // Produtos vinculados a cada external_id ficam nos nós distintos correspondentes
        await t.entregar(produtoNo, env('produto', 'P-1', 'atualizado', { sku: 'SKU-1', nome: 'Produto 1', unidade: 'UN', catalogo_no_external_id: 'N-SUP-MAIS' }));
        await t.entregar(produtoNo, env('produto', 'P-2', 'atualizado', { sku: 'SKU-2', nome: 'Produto 2', unidade: 'UN', catalogo_no_external_id: 'N-SUP-MENOS' }));
        expect(await vinculoVivo(t, PROD)).toEqual([{ no_id: mais.id, external_id: 'N-SUP-MAIS' }]);
        expect(await vinculoVivo(t, PROD2)).toEqual([{ no_id: menos.id, external_id: 'N-SUP-MENOS' }]);

        // arvore_catalogo encontrando nó legado de outro external_id no mesmo (pai, código) não sobrescreve nome nem external_id do nó legado
        await t.entregarBruto(produtoNo, evArvore('P-1', ['Motores', 'Suporte']));
        const legadoPreservado = (
          await t.q<{ id: string; external_id: string; nome: string }>("select id, external_id, nome from catalogo.catalogo_no where id = $1", [mais.id])
        )[0]!;
        expect(legadoPreservado).toEqual({ id: mais.id, external_id: 'N-SUP-MAIS', nome: 'Suporte+' });
      });
    });

    it('RF-CAT-04: troca de pasta limpa nós órfãos até o ancestral compartilhado, preserva nós usados por outro produto e reativa UUID se voltar', async () => {
      await emTransacao(A.tenantId, async (t) => {
        await t.entregarBruto(produtoNo, evArvore('P-1', ['Filtros', 'Óleo', 'Leve']));
        const iniciais = await nosArvore(t);
        const idFiltros = iniciais.find((n) => n.external_id === 'ARV:FILTROS')!.id;
        const idOleo = iniciais.find((n) => n.external_id === 'ARV:FILTROS/OLEO')!.id;
        const idLeve = iniciais.find((n) => n.external_id === 'ARV:FILTROS/OLEO/LEVE')!.id;

        // P-1 muda para ['Filtros', 'Ar', 'Pesada']: Leve e Óleo viram órfãos (soft delete), Filtros segue vivo com o mesmo UUID
        await t.entregarBruto(produtoNo, evArvore('P-1', ['Filtros', 'Ar', 'Pesada']));
        const aposTroca = await nosArvore(t);
        const porExt = new Map(aposTroca.map((n) => [n.external_id, n]));
        expect(porExt.get('ARV:FILTROS')).toMatchObject({ id: idFiltros, ativo: true, morto: false });
        expect(porExt.get('ARV:FILTROS/OLEO')).toMatchObject({ id: idOleo, ativo: false, morto: true });
        expect(porExt.get('ARV:FILTROS/OLEO/LEVE')).toMatchObject({ id: idLeve, ativo: false, morto: true });
        expect(porExt.get('ARV:FILTROS/AR')).toMatchObject({ pai_id: idFiltros, nivel: 2, ativo: true, morto: false });
        expect(porExt.get('ARV:FILTROS/AR/PESADA')).toMatchObject({ nivel: 3, ativo: true, morto: false });
        expect(await vinculoVivo(t, PROD)).toEqual([{ no_id: porExt.get('ARV:FILTROS/AR/PESADA')!.id, external_id: 'ARV:FILTROS/AR/PESADA' }]);

        // P-2 volta a usar ['Filtros', 'Óleo', 'Leve']: reativa os nós preservando os UUIDs originais
        await t.entregarBruto(produtoNo, evArvore('P-2', ['Filtros', 'Óleo', 'Leve']));
        const aposReativar = new Map((await nosArvore(t)).map((n) => [n.external_id, n]));
        expect(aposReativar.get('ARV:FILTROS/OLEO')).toMatchObject({ id: idOleo, ativo: true, morto: false });
        expect(aposReativar.get('ARV:FILTROS/OLEO/LEVE')).toMatchObject({ id: idLeve, ativo: true, morto: false });

        // P-1 vai para outra raiz ['Freios', 'Pastilhas']: Ar e Pesada viram órfãos, mas Filtros segue vivo por causa do P-2
        await t.entregarBruto(produtoNo, evArvore('P-1', ['Freios', 'Pastilhas']));
        const final = new Map((await nosArvore(t)).map((n) => [n.external_id, n]));
        expect(final.get('ARV:FILTROS')).toMatchObject({ id: idFiltros, ativo: true, morto: false });
        expect(final.get('ARV:FILTROS/AR')).toMatchObject({ ativo: false, morto: true });
        expect(final.get('ARV:FILTROS/AR/PESADA')).toMatchObject({ ativo: false, morto: true });
        expect(final.get('ARV:FILTROS/OLEO/LEVE')).toMatchObject({ ativo: true, morto: false });
        expect(final.get('ARV:FREIOS/PASTILHAS')).toMatchObject({ nivel: 2, ativo: true, morto: false });
      });
    });

    it('RF-CAT-04: arvore_catalogo null e [] desvinculam o produto e limpam nós órfãos até a raiz', async () => {
      await emTransacao(A.tenantId, async (t) => {
        // Caso 1: arvore_catalogo: null limpa toda a cadeia até a raiz
        await t.entregarBruto(produtoNo, evArvore('P-1', ['Suspensão', 'Amortecedores', 'Dianteiro']));
        expect((await nosArvore(t)).filter((n) => !n.morto)).toHaveLength(3);
        await t.entregarBruto(produtoNo, evArvore('P-1', null));
        expect(await vinculoVivo(t, PROD)).toEqual([]);
        const aposNull = await nosArvore(t);
        expect(aposNull).toHaveLength(3);
        expect(aposNull.every((n) => n.morto && !n.ativo)).toBe(true);

        // Caso 2: arvore_catalogo: [] desvincula e limpa apenas os órfãos, preservando raiz usada por P-2
        await t.entregarBruto(produtoNo, evArvore('P-1', ['Motor', 'Correias', 'Dentada']));
        await t.entregarBruto(produtoNo, evArvore('P-2', ['Motor', 'Velas']));
        await t.entregarBruto(produtoNo, evArvore('P-1', []));
        expect(await vinculoVivo(t, PROD)).toEqual([]);
        const aposVazio = new Map((await nosArvore(t)).map((n) => [n.external_id, n]));
        expect(aposVazio.get('ARV:MOTOR/CORREIAS/DENTADA')).toMatchObject({ morto: true, ativo: false });
        expect(aposVazio.get('ARV:MOTOR/CORREIAS')).toMatchObject({ morto: true, ativo: false });
        expect(aposVazio.get('ARV:MOTOR')).toMatchObject({ morto: false, ativo: true });
        expect(aposVazio.get('ARV:MOTOR/VELAS')).toMatchObject({ morto: false, ativo: true });
      });
    });

    it('RF-CAT-04: compatibilidade preservada quando arvore_catalogo é undefined e vem catalogo_no_external_id (Conector legado / Modo 3)', async () => {
      await emTransacao(A.tenantId, async (t) => {
        await t.entregar(noCons, evNo('N-LEG-1', null, 1));
        await t.entregar(noCons, evNo('N-LEG-2', 'N-LEG-1', 2));
        await t.entregar(produtoNo, evProdutoNo('N-LEG-2'));
        expect((await vinculoVivo(t, PROD)).map((v) => v.external_id)).toEqual(['N-LEG-2']);

        // Desvincular no fluxo legado não apaga os nós gerenciados por integracao.catalogo_no.atualizado@1
        await t.entregar(produtoNo, evProdutoNo(null));
        expect(await vinculoVivo(t, PROD)).toEqual([]);
        const legadosVivos = await t.q<{ external_id: string }>(
          "select external_id from catalogo.catalogo_no where external_id in ('N-LEG-1', 'N-LEG-2') and deleted_at is null order by external_id",
        );
        expect(legadosVivos.map((x) => x.external_id)).toEqual(['N-LEG-1', 'N-LEG-2']);

        // Outro produto legado ainda consegue vincular-se normalmente a N-LEG-2
        await t.entregar(produtoNo, env('produto', 'P-2', 'atualizado', { sku: 'SKU-2', nome: 'Produto 2', unidade: 'UN', catalogo_no_external_id: 'N-LEG-2' }));
        expect((await vinculoVivo(t, PROD2)).map((v) => v.external_id)).toEqual(['N-LEG-2']);
      });
    });

    describe('ERP-01 / FDV-01: regressão permanente PostgreSQL 16 (ordem inversa, carga delta e reenvio isolado)', () => {
      const EXT_RAIZ = 'ARV:MOTORES';
      const EXT_SUP_MAIS = 'ARV:MOTORES/SUPORTE-F6FDD5E6';
      const EXT_SUP_MENOS = 'ARV:MOTORES/SUPORTE-F8FDD90C';
      const evAudSup = (
        prodExt: 'AUDSUP1' | 'AUDSUP2',
        arvore: readonly string[],
        acao: 'criado' | 'atualizado' = 'criado',
        extra: Record<string, unknown> = {},
      ) => env('produto', prodExt, acao, { sku: prodExt, nome: `Produto ${prodExt}`, unidade: 'UN', arvore_catalogo: arvore, ...extra });

      const retratoArvore = async (t: Teste) => {
        const nos = await nosArvore(t);
        const [v1, v2] = await Promise.all([vinculoVivo(t, PROD_AUDSUP1), vinculoVivo(t, PROD_AUDSUP2)]);
        return {
          nos: nos.map(({ nivel, codigo, nome, external_id, ativo, morto }) => ({ nivel, codigo, nome, external_id, ativo, morto })),
          vinculoAudSup1: v1.map((v) => v.external_id),
          vinculoAudSup2: v2.map((v) => v.external_id),
        };
      };

      it('FDV-01 / ERP-01 (ordem inversa): importar Suporte- antes de Suporte+ produz exatamente os mesmos nós e external_ids da ordem direta, sem colisão nem sobrescrita', async () => {
        let retratoDireto!: Awaited<ReturnType<typeof retratoArvore>>;
        await emTransacao(A.tenantId, async (t) => {
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP1', ['Motores', 'Suporte+'], 'criado'));
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP2', ['Motores', 'Suporte-'], 'criado'));
          retratoDireto = await retratoArvore(t);
        });

        await emTransacao(A.tenantId, async (t) => {
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP2', ['Motores', 'Suporte-'], 'criado'));
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP1', ['Motores', 'Suporte+'], 'criado'));
          const retratoInverso = await retratoArvore(t);

          expect(retratoInverso).toEqual(retratoDireto);
          expect(retratoInverso.nos).toEqual([
            { nivel: 1, codigo: 'MOTORES', nome: 'Motores', external_id: EXT_RAIZ, ativo: true, morto: false },
            { nivel: 2, codigo: 'SUPORTE-F6FDD5E6', nome: 'Suporte+', external_id: EXT_SUP_MAIS, ativo: true, morto: false },
            { nivel: 2, codigo: 'SUPORTE-F8FDD90C', nome: 'Suporte-', external_id: EXT_SUP_MENOS, ativo: true, morto: false },
          ]);
          expect(retratoInverso.vinculoAudSup1).toEqual([EXT_SUP_MAIS]);
          expect(retratoInverso.vinculoAudSup2).toEqual([EXT_SUP_MENOS]);

          const nos = await nosArvore(t);
          const raiz = nos.find((n) => n.external_id === EXT_RAIZ)!;
          const mais = nos.find((n) => n.external_id === EXT_SUP_MAIS)!;
          const menos = nos.find((n) => n.external_id === EXT_SUP_MENOS)!;
          expect(mais.id).not.toBe(menos.id);
          expect(mais.pai_id).toBe(raiz.id);
          expect(menos.pai_id).toBe(raiz.id);
        });

        // Fluxo legado catalogo_no em ordem inversa (N-SUP-MENOS antes de N-SUP-MAIS): ambos coexistem sem sobrescrita
        await emTransacao(A.tenantId, async (t) => {
          await t.entregar(noCons, evNo('N-PAI-INV', null, 1, { codigo: 'MOTORES', nome: 'Motores' }));
          await t.entregar(noCons, evNo('N-SUP-MENOS', 'N-PAI-INV', 2, { codigo: 'SUPORTE', nome: 'Suporte-' }));
          await t.entregar(noCons, evNo('N-SUP-MAIS', 'N-PAI-INV', 2, { codigo: 'SUPORTE', nome: 'Suporte+' }));

          const legados = await t.q<{ id: string; external_id: string; codigo: string; nome: string }>(
            "select id, external_id, codigo, nome from catalogo.catalogo_no where external_id in ('N-SUP-MAIS', 'N-SUP-MENOS') and deleted_at is null order by external_id",
          );
          expect(legados).toHaveLength(2);
          const mais = legados.find((n) => n.external_id === 'N-SUP-MAIS')!;
          const menos = legados.find((n) => n.external_id === 'N-SUP-MENOS')!;
          expect(menos).toMatchObject({ external_id: 'N-SUP-MENOS', codigo: 'SUPORTE', nome: 'Suporte-' });
          expect(mais.nome).toBe('Suporte+');
          expect(mais.codigo).toMatch(/^SUPORTE-[0-9A-F]{8}$/);
          expect(mais.id).not.toBe(menos.id);
        });
      });

      it('FDV-01 / ERP-01 (carga delta): atualizar Suporte+ ou Suporte- em carga incremental preserva UUID e external_id sem afetar nem duplicar o nó irmão', async () => {
        await emTransacao(A.tenantId, async (t) => {
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP1', ['Motores', 'Suporte+'], 'criado'));
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP2', ['Motores', 'Suporte-'], 'criado'));

          const iniciais = new Map((await nosArvore(t)).map((n) => [n.external_id, n]));
          const idRaiz = iniciais.get(EXT_RAIZ)!.id;
          const idMais = iniciais.get(EXT_SUP_MAIS)!.id;
          const idMenos = iniciais.get(EXT_SUP_MENOS)!.id;

          // Carga delta 1: atualiza apenas AUDSUP1 (Suporte+ com espaços e conteúdo de catálogo)
          await t.entregarBruto(
            produtoNo,
            evAudSup('AUDSUP1', ['Motores', '  Suporte+  '], 'atualizado', { aplicacao: 'Motor 2.0 Delta+', etiquetas: ['Delta+'] }),
          );
          const aposDeltaMais = await nosArvore(t);
          expect(aposDeltaMais).toHaveLength(3);
          const mapaDeltaMais = new Map(aposDeltaMais.map((n) => [n.external_id, n]));
          expect(mapaDeltaMais.get(EXT_RAIZ)).toMatchObject({ id: idRaiz, morto: false, ativo: true });
          expect(mapaDeltaMais.get(EXT_SUP_MAIS)).toMatchObject({ id: idMais, codigo: 'SUPORTE-F6FDD5E6', nome: 'Suporte+', morto: false, ativo: true });
          expect(mapaDeltaMais.get(EXT_SUP_MENOS)).toMatchObject({ id: idMenos, codigo: 'SUPORTE-F8FDD90C', nome: 'Suporte-', morto: false, ativo: true });
          expect(await vinculoVivo(t, PROD_AUDSUP1)).toEqual([{ no_id: idMais, external_id: EXT_SUP_MAIS }]);
          expect(await vinculoVivo(t, PROD_AUDSUP2)).toEqual([{ no_id: idMenos, external_id: EXT_SUP_MENOS }]);
          const conteudo1 = await t.q<{ aplicacoes: string | null; etiquetas: string[] }>(
            'select aplicacoes, etiquetas from catalogo.produto_conteudo where produto_id = $1 and deleted_at is null',
            [PROD_AUDSUP1],
          );
          expect(conteudo1).toEqual([{ aplicacoes: 'Motor 2.0 Delta+', etiquetas: ['Delta+'] }]);

          // Carga delta 2: atualiza apenas AUDSUP2 (Suporte-) e valida preservação simétrica do irmão Suporte+
          await t.entregarBruto(
            produtoNo,
            evAudSup('AUDSUP2', ['  Motores ', 'Suporte- '], 'atualizado', { aplicacao: 'Motor 1.6 Delta-' }),
          );
          const aposDeltaMenos = await nosArvore(t);
          expect(aposDeltaMenos).toHaveLength(3);
          const mapaDeltaMenos = new Map(aposDeltaMenos.map((n) => [n.external_id, n]));
          expect(mapaDeltaMenos.get(EXT_SUP_MAIS)).toMatchObject({ id: idMais, codigo: 'SUPORTE-F6FDD5E6', nome: 'Suporte+', morto: false, ativo: true });
          expect(mapaDeltaMenos.get(EXT_SUP_MENOS)).toMatchObject({ id: idMenos, codigo: 'SUPORTE-F8FDD90C', nome: 'Suporte-', morto: false, ativo: true });

          // Carga delta 3: AUDSUP2 sai para Suporte e volta para Suporte- em carga seguinte -> reativa preservando UUID e external_id sem afetar Suporte+
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP2', ['Motores', 'Suporte'], 'atualizado'));
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP2', ['Motores', 'Suporte-'], 'atualizado'));
          const mapaRetorno = new Map((await nosArvore(t)).map((n) => [n.external_id, n]));
          expect(mapaRetorno.get(EXT_SUP_MAIS)).toMatchObject({ id: idMais, nome: 'Suporte+', morto: false, ativo: true });
          expect(mapaRetorno.get(EXT_SUP_MENOS)).toMatchObject({ id: idMenos, nome: 'Suporte-', morto: false, ativo: true });
          expect(mapaRetorno.get('ARV:MOTORES/SUPORTE')).toMatchObject({ morto: true, ativo: false });
          expect(await vinculoVivo(t, PROD_AUDSUP1)).toEqual([{ no_id: idMais, external_id: EXT_SUP_MAIS }]);
          expect(await vinculoVivo(t, PROD_AUDSUP2)).toEqual([{ no_id: idMenos, external_id: EXT_SUP_MENOS }]);
        });
      });

      it('FDV-01 / ERP-01 (reenvio isolado): reenviar apenas AUDSUP2 (Suporte-) ou apenas AUDSUP1 (Suporte+) mantém idempotência e integridade de ambos os nós', async () => {
        await emTransacao(A.tenantId, async (t) => {
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP1', ['Motores', 'Suporte+'], 'criado'));
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP2', ['Motores', 'Suporte-'], 'criado'));

          const nosIniciais = await nosArvore(t);
          expect(nosIniciais).toHaveLength(3);
          const idMais = nosIniciais.find((n) => n.external_id === EXT_SUP_MAIS)!.id;
          const idMenos = nosIniciais.find((n) => n.external_id === EXT_SUP_MENOS)!.id;

          const conferirIntegridade = async () => {
            const atuais = await nosArvore(t);
            expect(atuais).toEqual(nosIniciais);
            const vinculos = await t.q<{ produto_id: string; no_id: string; external_id: string }>(
              `select v.produto_id, v.no_id, n.external_id
                 from catalogo.produto_no v
                 join catalogo.catalogo_no n on n.id = v.no_id
                where v.produto_id in ($1, $2) and v.deleted_at is null
                order by v.produto_id`,
              [PROD_AUDSUP1, PROD_AUDSUP2],
            );
            expect(vinculos).toEqual([
              { produto_id: PROD_AUDSUP1, no_id: idMais, external_id: EXT_SUP_MAIS },
              { produto_id: PROD_AUDSUP2, no_id: idMenos, external_id: EXT_SUP_MENOS },
            ]);
          };

          // Reenvio isolado apenas de AUDSUP2 (Suporte-) como atualizado e como criado
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP2', ['Motores', 'Suporte-'], 'atualizado'));
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP2', ['Motores', 'Suporte-'], 'criado'));
          await conferirIntegridade();

          // Reenvio isolado apenas de AUDSUP1 (Suporte+) como atualizado e como criado
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP1', ['Motores', 'Suporte+'], 'atualizado'));
          await t.entregarBruto(produtoNo, evAudSup('AUDSUP1', ['Motores', 'Suporte+'], 'criado'));
          await conferirIntegridade();
        });
      });
    });
  });

  it('RN-INT-02: multi-tenant, o que entra no tenant A não aparece no B', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(preco, evPreco());
      await t.entregar(estoque, evEstoque());
    });
    await emTransacao(B.tenantId, async (t) => {
      await t.entregar(preco, evPreco({ preco_cents: 999 }));
      expect(Number((await itens(t))[0]!.preco_cents)).toBe(999);
      expect((await t.q("select 1 from catalogo.tabela_preco where external_id = 'TAB-T66'")).length).toBe(1);
    });
    await emTransacao(B.tenantId, async (t) => {
      expect((await t.q("select 1 from catalogo.tabela_preco_item where external_id = 'PR-T66'")).length).toBe(0);
    });
  });

  // T-0085 / RN-CAT-09: referência cruzada do produto do ERP; a marca vem de catalogo.marca_concorrente (RN-CAT-13, 0045; linhas inseridas por tenant sob RLS)
  const MARCA_A = '0ca00000-0000-4000-8000-0000000000e1';
  const MARCA_B = '0ca00000-0000-4000-8000-0000000000e2';
  const concA = [
    { id: MARCA_A, nome: 'Freiomax', ativo: true, external_id: 'MC-A' },
    { id: '0ca00000-0000-4000-8000-0000000000e3', nome: 'Velha', ativo: false, external_id: 'MC-VELHA' },
  ];
  const concB = [{ id: MARCA_B, nome: 'Marca do B', ativo: true, external_id: 'MC-B' }];
  const evRefs = (referencias: unknown[]) => env('produto', 'P-1', 'atualizado', { sku: 'SKU-1', nome: 'Produto 1', unidade: 'UN', referencias });
  const refsVivas = (t: Teste) =>
    t.q<{ marca_id: string | null; marca_nome: string | null; codigo: string; ordem: number }>('select marca_id, marca_nome, codigo, ordem from catalogo.produto_referencia where produto_id = $1 and deleted_at is null order by ordem', [PROD]);

  const estadoRefs = (t: Teste) =>
    t.q<{ id: string; ordem: number; codigo: string; updated_at: Date; deleted_at: Date | null }>('select id, ordem, codigo, ctid::text, updated_at, deleted_at from catalogo.produto_referencia where produto_id = $1 order by ordem, id', [PROD]);

  it('RN-CAT-09: serializa a troca do conjunto, mesmo vazio, apenas no mesmo produto e tenant', async () => {
    await emTransacao(A.tenantId, async (primeira) => {
      await primeira.entregar(produtoNo, evRefs([]));
      await emTransacao(B.tenantId, async (livre) => {
        await livre.q("set local lock_timeout = '500ms'");
        await livre.entregar(produtoNo, evRefs([{ codigo: 'C-3' }]));
        expect(await refsVivas(livre)).toHaveLength(1);
      });
      await emTransacao(A.tenantId, async (segunda) => {
        await segunda.q("set local lock_timeout = '200ms'");
        await segunda.entregar(produtoNo, env('produto', 'P-2', 'atualizado', { sku: 'SKU-2', nome: 'Produto 2', unidade: 'UN', referencias: [{ codigo: 'B-2' }] }));
        await expect(segunda.entregar(produtoNo, evRefs([{ codigo: 'A-1' }]))).rejects.toMatchObject({ code: '55P03' });
      });
    });
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(produtoNo, evRefs([{ codigo: 'A-1' }]));
      expect(await refsVivas(t)).toHaveLength(1);
    });
  });

  it('RN-CAT-09: reordena e remove referências sem regravar a posição idêntica', async () => {
    await emTransacao(A.tenantId, async (t) => {
      const salvar = (...codigos: string[]) => t.entregar(produtoNo, evRefs(codigos.map((codigo) => ({ codigo }))));
      await salvar('A-1', 'B-2', 'C-3', 'D-4');
      const antes = await estadoRefs(t);
      await salvar('C-3', ' B-2 ', 'A-1');
      const depois = await estadoRefs(t);
      const vivas = depois.filter((x) => !x.deleted_at);
      expect(vivas.map((x) => [x.ordem, x.codigo])).toEqual([[1, 'C-3'], [2, 'B-2'], [3, 'A-1']]);
      expect(vivas[1]).toEqual(antes[1]);
      expect(depois.filter((x) => x.deleted_at).map((x) => x.id)).toEqual([antes[0]!.id, antes[2]!.id, antes[3]!.id]);
    });
  });

  it('RN-CAT-09: preserva o código sem marca do ERP até o pull e envia a remoção real como lápide', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(produtoNo, evRefs([{ codigo: 'CB-3401' }, { marca_nome: 'Ausente', codigo: 'X-1' }]));
      expect(await refsVivas(t)).toEqual([{ marca_id: null, marca_nome: null, codigo: 'CB-3401', ordem: 1 }]);
      const { sql, valores } = sqlPullPreco('produto_referencia', { desde: null, ate: '2100-01-01T00:00:00Z', limite: 1000 }, null);
      const pull = async () => (await t.q(sql, valores)).filter((x) => x.produto_id === PROD).map((x) => ProdutoReferenciaSyncSchema.parse(x));
      expect(await pull()).toMatchObject([{ marca_id: null, marca_nome: null, codigo: 'CB-3401', deleted_at: null }]);
      await t.entregar(produtoNo, evRefs([]));
      expect(await refsVivas(t)).toEqual([]);
      expect(await pull()).toMatchObject([{ codigo: 'CB-3401', deleted_at: expect.any(String) }]);
    });
  });

  it('RN-CAT-09: reaplica a mesma referência com marcas distintas e sem marca sem duplicar nenhum vínculo', async () => {
    const terceira = { id: '0ca00000-0000-4000-8000-0000000000e4', nome: 'Terceira', ativo: true, external_id: 'MC-C' };
    const ev = evRefs([
      { marca_external_id: 'MC-A', codigo: 'CB 3401' }, { codigo: 'CB-3401' }, { marca_nome: 'Terceira', codigo: 'CB.3401' },
      { codigo: 'cb3401' }, { marca_nome: 'Freiomax', codigo: 'CB3401' },
    ]);
    await emTransacao(A.tenantId, async (t) => {
      for (let i = 0; i < 2; i++) {
        await t.entregar(produtoNo, ev);
        expect((await refsVivas(t)).map((r) => [r.marca_id, r.codigo, r.ordem])).toEqual([
          [MARCA_A, 'CB 3401', 1], [null, 'CB-3401', 2], [terceira.id, 'CB.3401', 3],
        ]);
      }
    }, [...concA, terceira]);
  });

  it('RN-CAT-09: referência do ERP com marca conhecida grava o retrato marca_nome; marca desconhecida ou inativa é descartada com aviso', async () => {
    await emTransacao(
      A.tenantId,
      async (t) => {
        await t.entregar(produtoNo, evRefs([{ marca_external_id: 'MC-A', codigo: 'CB 3401' }, { marca_external_id: 'MC-NAO-EXISTE', codigo: 'ZZ 1' }, { marca_external_id: 'MC-VELHA', codigo: 'OLD 1' }, { marca_nome: 'freiomax', codigo: 'FR-77.2' }]));
        const r = await refsVivas(t);
        expect(r.map((x) => [x.marca_id, x.marca_nome, x.codigo, Number(x.ordem)])).toEqual([
          [MARCA_A, 'Freiomax', 'CB 3401', 1],
          [MARCA_A, 'Freiomax', 'FR-77.2', 2],
        ]);
      },
      concA,
    );
  });

  it.each([[23, 9710], [32, 20_000]])('RN-CAT-09 e RN-CAT-11: do ERP ao pull, %i referências e aplicação de %i caracteres', async (total, tamanho) => {
    await emTransacao(A.tenantId, async (t) => {
      const referencias = Array.from({ length: total }, (_, i) => ({ marca_external_id: 'MC-A', codigo: `PECA-${i + 1}` }));
      const aplicacao = 'Á'.repeat(tamanho - 4) + ' FIM';
      const ev = env('produto', 'P-1', 'atualizado', { sku: 'SKU-1', nome: 'Peça', unidade: 'UN', aplicacao, referencias });
      await t.entregar(produtoNo, ev);
      const versaoConteudo = () => t.q('select ctid::text, updated_at from catalogo.produto_conteudo where produto_id = $1 and deleted_at is null', [PROD]);
      const antes = await estadoRefs(t);
      const versao = await versaoConteudo();
      await t.entregar(produtoNo, ev);
      expect(await estadoRefs(t)).toEqual(antes);
      expect(await versaoConteudo()).toEqual(versao);
      const pull = async (nome: 'produto_conteudo' | 'produto_referencia') => {
        const { sql, valores } = sqlPullPreco(nome, { desde: null, ate: '2100-01-01T00:00:00Z', limite: 1000 }, null);
        return (await t.q(sql, valores)).filter((linha) => linha.produto_id === PROD);
      };
      const conteudos = (await pull('produto_conteudo')).map((x) => ProdutoConteudoSyncSchema.parse(x));
      expect(conteudos).toHaveLength(1);
      expect(conteudos[0]!.aplicacao).toBe(aplicacao);
      const linhas = (await pull('produto_referencia')).map((x) => ProdutoReferenciaSyncSchema.parse(x));
      const vivas = linhas.filter((x) => !x.deleted_at).sort((a, b) => a.ordem - b.ordem);
      expect(vivas.map((r) => [r.ordem, r.codigo])).toEqual(referencias.map((r, i) => [i + 1, r.codigo]));
      expect(linhas.filter((x) => x.deleted_at)).toHaveLength(0);
    }, concA);
  });

  it('RN-CAT-11: atualiza somente os campos de conteúdo enviados e preserva a versão na reentrega', async () => {
    await emTransacao(A.tenantId, async (t) => {
      const salvar = (campos: Record<string, unknown>) => t.entregar(produtoNo, env('produto', 'P-1', 'atualizado', { sku: 'SKU-1', nome: 'Peça', unidade: 'UN', ...campos }));
      const ler = () => t.q('select ctid::text, aplicacoes, etiquetas from catalogo.produto_conteudo where produto_id = $1 and deleted_at is null', [PROD]);
      await salvar({ aplicacao: 'Modelo A', etiquetas: ['A'] });
      await salvar({ etiquetas: ['B'] });
      const antes = await ler();
      expect(antes).toMatchObject([{ aplicacoes: 'Modelo A', etiquetas: ['B'] }]);
      await salvar({ etiquetas: ['B'] });
      expect(await ler()).toEqual(antes);
      await salvar({ aplicacao: 'Modelo B' });
      expect(await ler()).toMatchObject([{ aplicacoes: 'Modelo B', etiquetas: ['B'] }]);
      await salvar({ aplicacao: null, etiquetas: [] });
      expect(await ler()).toMatchObject([{ aplicacoes: null, etiquetas: [] }]);
    });
  });

  it('RN-CAT-09: reaplicar o mesmo evento mantém o mesmo conjunto vivo, na ordem 1..N (idempotência)', async () => {
    await emTransacao(
      A.tenantId,
      async (t) => {
        const ev = evRefs([{ marca_external_id: 'MC-A', codigo: 'CB 3401' }, { marca_external_id: 'MC-A', codigo: 'FR-77.2' }]);
        await t.entregar(produtoNo, ev);
        await t.entregar(produtoNo, ev);
        expect((await refsVivas(t)).map((x) => [x.codigo, x.marca_nome, Number(x.ordem)])).toEqual([['CB 3401', 'Freiomax', 1], ['FR-77.2', 'Freiomax', 2]]);
      },
      concA,
    );
  });

  it('RN-CAT-09: tenant isolado, a marca do B não resolve no A (descartada) e o retrato gravado no A não aparece no B', async () => {
    await emTransacao(
      A.tenantId,
      async (t) => {
        await t.entregar(produtoNo, evRefs([{ marca_external_id: 'MC-B', codigo: 'LB 0099' }]));
        expect((await refsVivas(t)).length).toBe(0);
        await t.entregar(produtoNo, evRefs([{ marca_external_id: 'MC-A', codigo: 'CB 3401' }]));
        expect((await refsVivas(t)).length).toBe(1);
        expect((await t.q("select 1 from catalogo.produto_referencia where marca_id = $1", [MARCA_B])).length).toBe(0);
      },
      concA,
    );
    await emTransacao(
      B.tenantId,
      async (t) => {
        expect((await t.q("select 1 from catalogo.produto_referencia where marca_nome = 'Freiomax'")).length).toBe(0);
      },
      concB,
    );
  });

  it('A-2C-05: consumidor de integracao.produto.atualizado@1 (inativação) invalida o retrato do catálogo do tenant imediatamente', async () => {
    esquecerRetratoCatalogo();
    let ativo = true;
    const lerRetrato = async () => {
      const ctx = { usuario: { id: 'u1', tenant_id: A.tenantId, perfil: 'vendedor' } } as never;
      const dbFake = { query: async (sql: string) => ({ rows: /tabela_preco_item/.test(sql) ? [{ produto_id: PROD }] : [] }) } as never;
      const txFake = { consultar: async () => ({ clientes: [], usuarios: [], produtos: [{ id: PROD, sku: 'SKU-1', nome: 'Produto 1', unidade: 'UN', ativo }] }) } as never;
      return criarRepositorioPostgres({ marcas: SEM_MARCAS })(ctx, dbFake, txFake).produtosEmCache!();
    };
    expect((await lerRetrato())[0]!.ativo).toBe(true);
    ativo = false;
    // Antes do evento do ERP, o retrato ainda guarda ativo=true
    expect((await lerRetrato())[0]!.ativo).toBe(true);
    // Evento de inativação do ERP passa pelo consumidor do Catálogo e descarta o retrato imediatamente
    await emTransacao(A.tenantId, async (t) => {
      await t.entregar(produtoNo, { lote_id: '11111111-1111-4111-8111-111111111111', entidade: 'produto', external_id: 'P-1', acao: 'inativado', hash: 'h-inativ', ocorrido_em: '2026-11-04T12:00:00Z' });
    });
    expect((await lerRetrato())[0]!.ativo).toBe(false);
    esquecerRetratoCatalogo();
  });
});

