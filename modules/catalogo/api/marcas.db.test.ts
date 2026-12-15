/**
 * T-0113 × Postgres real (fixture dois-tenants, RLS): cadastro de marcas concorrentes do Catálogo (RN-CAT-13, ADR 0034, 0045).
 * Cada caso roda numa transação desfeita no fim. Cobre a rota (criar, renomear com retrato nas referências, inativar com
 * lápide no sync, nome repetido), a consulta `catalogo.marcas@1` e o isolamento por tenant. Pula sem Postgres.
 */
import { definirTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { ClienteBanco, ContextoBase, ContextoRota, RotaModulo, TransacaoTenant } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { manifest } from '../manifest';
import { moduloApi } from './index';
import { criarRepositorioPostgres } from './repositorio-postgres';
import { criarRotasCatalogo } from './rotas';
import { sqlPullPreco } from './sync';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const M1 = '0ca00000-0000-4000-8000-0000000000c1';
const M2 = '0ca00000-0000-4000-8000-0000000000c2';
const PROD = '0ca00000-0000-4000-8000-0000000000c9';

describe('T-0113: manifesto e moduloApi oferecem catalogo.marcas@1 e o provedor marca_concorrente', () => {
  it('RN-CAT-13: a consulta, o evento, a entidade e a ação estão no manifesto e ligados no moduloApi', () => {
    expect(manifest.ofereceConsultas).toContain('catalogo.marcas@1');
    expect(manifest.publica).toContain('catalogo.marca_concorrente.alterada@1');
    expect(manifest.sync).toContain('marca_concorrente');
    expect(manifest.acoes['marca.gerenciar']?.perfis).toEqual(['analista', 'admin']);
    expect(moduloApi.consultas?.map((c) => c.consulta.nome)).toContain('catalogo.marcas@1');
    expect(moduloApi.sync?.map((p) => p.entidade.nome)).toContain('marca_concorrente');
    expect(manifest.usaConsultasOpcionais ?? []).not.toContain('promotor.concorrentes@1');
  });
});

describe.skipIf(semBanco())('Catálogo T-0113 × Postgres: marcas concorrentes', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 3 });
  });
  afterAll(async () => {
    await pool.end();
  });

  async function emTransacao(tenant: string, fn: (t: Teste) => Promise<void>): Promise<void> {
    const c = await pool.connect();
    try {
      await c.query('begin');
      await definirTenant(c, tenant);
      const eventos: Array<{ nome: string; payload: Record<string, unknown> }> = [];
      const tx = {
        publicar: vi.fn(async (def: { nome: string }, payload: Record<string, unknown>) => {
          eventos.push({ nome: def.nome, payload });
          return {};
        }),
        auditar: vi.fn(async () => undefined),
        consultar: vi.fn(),
      };
      const rotas = criarRotasCatalogo({ repositorio: criarRepositorioPostgres() });
      const chamar = async <T>(metodo: string, caminho: string, e: { corpo?: unknown; params?: unknown; query?: unknown } = {}): Promise<T> => {
        const rota = rotas.find((r) => r.metodo === metodo && r.caminho === caminho) as RotaModulo;
        const ctx = {
          usuario: { id: 'u', tenant_id: tenant, perfil: 'analista', modulos: ['core', 'catalogo'] },
          agora: () => new Date('2026-11-08T12:00:00Z'),
          fuso: () => 'America/Manaus',
          parametros: () => ({}),
          comTenant: async (fn2: (db: unknown, tx2: unknown) => Promise<unknown>) => fn2(c, tx),
          log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
          corpo: rota.corpo ? rota.corpo.parse(e.corpo) : {},
          query: rota.query ? rota.query.parse(e.query ?? {}) : {},
          params: rota.params ? rota.params.parse(e.params ?? {}) : {},
        } as unknown as ContextoRota;
        return (await rota.executar(ctx as never)) as T;
      };
      const q = async <R = Record<string, unknown>>(sql: string, v: unknown[] = []) => (await c.query(sql, v)).rows as R[];
      await fn({ chamar, q, eventos, db: c });
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  }
  interface Teste {
    chamar<T = unknown>(metodo: string, caminho: string, e?: { corpo?: unknown; params?: unknown; query?: unknown }): Promise<T>;
    q<R = Record<string, unknown>>(sql: string, v?: unknown[]): Promise<R[]>;
    eventos: Array<{ nome: string; payload: Record<string, unknown> }>;
    db: pg.PoolClient;
  }

  it('RN-CAT-13: criar grava a marca do tenant e publica "criada"; repetir o mesmo id não duplica', async () => {
    await emTransacao(A.tenantId, async (t) => {
      expect(await t.chamar('POST', 'marcas', { corpo: { id: M1, nome: 'Freiomax Teste', external_id: 'MC-T113' } })).toEqual({ id: M1, criado: true });
      expect(await t.chamar('POST', 'marcas', { corpo: { id: M1, nome: 'Freiomax Teste' } })).toEqual({ id: M1, criado: false });
      const linhas = await t.q<{ nome: string; ativo: boolean; external_id: string }>('select nome, ativo, external_id from catalogo.marca_concorrente where id = $1', [M1]);
      expect(linhas).toEqual([{ nome: 'Freiomax Teste', ativo: true, external_id: 'MC-T113' }]);
      expect(t.eventos.map((e) => e.payload.fato)).toEqual(['criada']);
    });
  });

  it('RN-CAT-13: POST com o id de marca apagada ou de outro tenant é 409 ID_EM_USO, sem gravar nem publicar "criada"', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await t.chamar('POST', 'marcas', { corpo: { id: M1, nome: 'Apagada T113' } });
      await t.q('update catalogo.marca_concorrente set deleted_at = now() where id = $1', [M1]); // hora-fixa-ok: só marca a linha como apagada, o instante nunca é comparado
      const antes = t.eventos.length;
      await expect(t.chamar('POST', 'marcas', { corpo: { id: M1, nome: 'Outra T113' } })).rejects.toMatchObject({ status: 409, codigo: 'ID_EM_USO' });
      expect(t.eventos).toHaveLength(antes);
      const linhas = await t.q<{ nome: string }>('select nome from catalogo.marca_concorrente where id = $1 and deleted_at is not null', [M1]);
      expect(linhas).toEqual([{ nome: 'Apagada T113' }]);
    });
  });

  it('RN-CAT-13: nome repetido (caixa e acento) é 422 RN-CAT-13 e o índice único do banco também barra', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await t.chamar('POST', 'marcas', { corpo: { id: M1, nome: 'Pneu Máximo T113' } });
      await expect(t.chamar('POST', 'marcas', { corpo: { id: M2, nome: 'pneu maximo t113' } })).rejects.toMatchObject({ status: 422, codigo: 'RN-CAT-13' });
      await expect(t.q(`insert into catalogo.marca_concorrente (id, tenant_id, nome) values ($1, plataforma.tenant_atual(), 'PNEU MÁXIMO T113')`, [M2])).rejects.toMatchObject({ code: '23505' });
    });
  });

  it('RN-CAT-09: o BKO substitui 32 referências na ordem do formulário, mantém a lista omitida e limpa a lista vazia', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await t.chamar('POST', 'marcas', { corpo: { id: M1, nome: 'Marca A' } });
      await t.chamar('POST', 'marcas', { corpo: { id: M2, nome: 'Marca B' } });
      const repo = criarRepositorioPostgres()({ usuario: { tenant_id: A.tenantId } } as ContextoBase, t.db as unknown as ClienteBanco, {} as TransacaoTenant);
      const referencias = Array.from({ length: 32 }, (_, i) => ({ marca_id: i === 31 ? null : i % 2 ? M2 : M1, codigo: ` A-${i + 1} ` }));
      const base = { aplicacao: 'Á'.repeat(20_000), etiquetas: [], oferece_junto: [] };
      const ler = () => t.q('select ordem, codigo, codigo_compacto, marca_id, marca_nome from catalogo.produto_referencia where produto_id = $1 and deleted_at is null order by ordem', [PROD]);
      await repo.salvarCadastroCatalogo(PROD, { ...base, referencias }, '2026-12-01T10:00:00Z');
      const versoes = () => t.q(
        `select ctid::text, id from catalogo.produto_referencia where produto_id = $1
         union all select ctid::text, id from catalogo.produto_conteudo where produto_id = $1 order by id`,
        [PROD],
      );
      const antes = await versoes();
      expect(await repo.salvarCadastroCatalogo(PROD, { ...base, referencias }, '2026-12-01T10:00:30Z')).toEqual({ criado: false });
      expect(await versoes()).toEqual(antes);
      await expect(repo.salvarCadastroCatalogo(PROD, { ...base, aplicacao: 'Parcial', referencias: referencias.slice(0, 3) }, '2026-12-01T10:00:45Z', 'antiga')).rejects.toMatchObject({ status: 422, codigo: 'RN-CAT-09' });
      expect((await t.q('select aplicacoes from catalogo.produto_conteudo where produto_id = $1 and deleted_at is null', [PROD]))[0]?.aplicacoes).toBe(base.aplicacao);
      await repo.salvarCadastroCatalogo(PROD, { ...base, etiquetas: ['Nova'] }, '2026-12-01T10:01:00Z', 'antiga');
      expect(await ler()).toEqual(referencias.map((r, i) => ({ ordem: i + 1, codigo: r.codigo.trim(), codigo_compacto: `a${i + 1}`, marca_id: r.marca_id, marca_nome: r.marca_id === null ? null : i % 2 ? 'Marca B' : 'Marca A' })));
      const repetidas = [M1, M2, null].map((marca_id) => ({ marca_id, codigo: 'A-1' }));
      await repo.salvarCadastroCatalogo(PROD, { ...base, referencias: repetidas }, '2026-12-01T10:02:00Z');
      expect(await ler()).toMatchObject(repetidas);
      await expect(repo.salvarCadastroCatalogo(PROD, { ...base, referencias: [] }, '2026-12-01T10:02:30Z', 'antiga')).rejects.toMatchObject({ status: 422, codigo: 'RN-CAT-09' });
      expect(await ler()).toMatchObject(repetidas);
      await repo.salvarCadastroCatalogo(PROD, { ...base, referencias: [] }, '2026-12-01T10:03:00Z');
      expect(await ler()).toEqual([]);
    });
  });

  it('RN-CAT-13: renomear regrava marca_nome nas referências e inativar manda a referência como apagada no sync; reativar a traz de volta', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await t.chamar('POST', 'marcas', { corpo: { id: M1, nome: 'Velho Nome T113' } });
      await t.q(
        `insert into catalogo.produto_referencia (tenant_id, produto_id, marca_id, codigo, codigo_compacto, ordem, marca_nome) values (plataforma.tenant_atual(), $1, $2, 'AB-1', 'ab1', 1, 'Velho Nome T113')`,
        [PROD, M1],
      );
      await t.chamar('PUT', 'marcas/:id', { params: { id: M1 }, corpo: { nome: 'Novo Nome T113' } });
      expect((await t.q<{ marca_nome: string }>('select marca_nome from catalogo.produto_referencia where marca_id = $1', [M1]))[0]?.marca_nome).toBe('Novo Nome T113');
      expect((await t.chamar<{ marcas: Array<{ id: string; referencias: number }> }>('GET', 'marcas', { query: {} })).marcas.find((m) => m.id === M1)?.referencias).toBe(1);

      const pedido = { ate: '2999-01-01T00:00:00.000Z', desde: null, limite: 500 };
      const { sql, valores } = sqlPullPreco('produto_referencia', pedido as never, null);
      const apagada = async () => (await t.q<{ deleted_at: string | null }>(sql, valores)).find((r) => (r as unknown as { marca_id: string }).marca_id === M1)?.deleted_at ?? null;
      expect(await apagada()).toBeNull();
      await t.chamar('PUT', 'marcas/:id', { params: { id: M1 }, corpo: { ativo: false } });
      expect(await apagada()).not.toBeNull();
      await t.chamar('PUT', 'marcas/:id', { params: { id: M1 }, corpo: { ativo: true } });
      expect(await apagada()).toBeNull();
      expect(t.eventos.map((e) => e.payload.fato)).toEqual(['criada', 'alterada', 'inativada', 'reativada']);
    });
  });

  it('RN-CAT-13: o provedor marca_concorrente entrega as marcas do tenant (apagadas incluídas) e nada do outro', async () => {
    await emTransacao(A.tenantId, async (t) => {
      await t.chamar('POST', 'marcas', { corpo: { id: M1, nome: 'Marca A T113' } });
      const { sql, valores } = sqlPullPreco('marca_concorrente', { ate: '2999-01-01T00:00:00.000Z', desde: null, limite: 500 } as never, null);
      const nomes = (await t.q<{ id: string; nome: string }>(sql, valores)).map((r) => r.nome);
      expect(nomes).toContain('Marca A T113');
    });
    await emTransacao(B.tenantId, async (t) => {
      const { sql, valores } = sqlPullPreco('marca_concorrente', { ate: '2999-01-01T00:00:00.000Z', desde: null, limite: 500 } as never, null);
      expect((await t.q<{ nome: string }>(sql, valores)).map((r) => r.nome)).not.toContain('Marca A T113');
    });
  });

  it('RN-CAT-13: catalogo.marcas@1 ordena por nome, esconde inativas por padrão, filtra por ids e busca, e não vê o outro tenant', async () => {
    const consulta = moduloApi.consultas!.find((c) => c.consulta.nome === 'catalogo.marcas@1')!;
    type Saida = { marcas: Array<{ id: string; nome: string }> };
    await emTransacao(A.tenantId, async (t) => {
      await t.chamar('POST', 'marcas', { corpo: { id: M1, nome: 'Zeta T113' } });
      await t.chamar('POST', 'marcas', { corpo: { id: M2, nome: 'Alfa T113' } });
      await t.chamar('PUT', 'marcas/:id', { params: { id: M2 }, corpo: { ativo: false } });
      const ctx = { db: t.db } as never;
      const ativas = (await consulta.executar({ incluir_inativas: false, busca: 'T113' } as never, ctx)) as Saida;
      expect(ativas.marcas.map((m) => m.nome)).toEqual(['Zeta T113']);
      const todas = (await consulta.executar({ incluir_inativas: true, busca: 't113' } as never, ctx)) as Saida;
      expect(todas.marcas.map((m) => m.nome)).toEqual(['Alfa T113', 'Zeta T113']);
      const ids = (await consulta.executar({ ids: [M2, '0ca00000-0000-4000-8000-0000000000ff'], incluir_inativas: true } as never, ctx)) as Saida;
      expect(ids.marcas.map((m) => m.id)).toEqual([M2]);
    });
    await emTransacao(B.tenantId, async (t) => {
      const b = (await consulta.executar({ incluir_inativas: true, busca: 'T113' } as never, { db: t.db } as never)) as Saida;
      expect(b.marcas).toEqual([]);
    });
  });
});
