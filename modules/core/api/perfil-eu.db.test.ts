/**
 * FDV-04 (T-0229) × Postgres 16 real (fixture dois-tenants, RLS):
 * Prova `GET /v1/core/eu/perfil` retornando HTTP 200 sem erro 42P10 (`SELECT DISTINCT` + `ORDER BY`)
 * tanto para usuário com filial principal (`filial_cadastro_id` preenchido, garantindo que ela vem
 * primeiro na lista) quanto para usuário sem filial principal (`filial_cadastro_id = null`).
 * Cada caso roda numa transação desfeita no fim. Pula sem Postgres.
 */
import { definirTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { ClienteBanco, ContextoRota } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MeuPerfilRespostaSchema } from '../contracts';
import { SQL_FILIAL_PADRAO } from './apoio-teste-banco';
import { moduloApi } from './index';
import { rotasDeMeuPerfil } from './perfil-eu';

const A = DOIS_TENANTS.A;
const AGORA = new Date('2026-12-07T15:00:00.000Z');
let pool: pg.Pool | undefined;

const rotaGetPerfil = rotasDeMeuPerfil.find((r) => r.metodo === 'GET' && r.caminho === 'eu/perfil')!;

describe.skipIf(semBanco())('Core FDV-04 × Postgres 16: GET /v1/core/eu/perfil', () => {
  beforeAll(() => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 3 });
  });
  afterAll(async () => {
    await pool?.end();
  });

  async function emTransacao(
    tenant: string,
    fn: (t: {
      c: pg.PoolClient;
      chamarGetPerfil: (usuarioId: string, perfil?: 'admin' | 'vendedor') => Promise<{ status: number; body: ReturnType<typeof MeuPerfilRespostaSchema.parse> }>;
      padraoId: string;
      segundaId: string;
    }) => Promise<void>,
  ): Promise<void> {
    const c = await pool!.connect();
    try {
      await c.query('begin');
      await definirTenant(c, tenant);
      const padraoId = (await c.query<{ id: string }>(SQL_FILIAL_PADRAO)).rows[0]!.id;
      const segundaId = (await c.query<{ id: string }>("select id from core.filial where codigo = '0002' and deleted_at is null")).rows[0]!.id;
      const chamarGetPerfil = async (usuarioId: string, perfil: 'admin' | 'vendedor' = 'admin') => {
        const ctx = {
          usuario: { id: usuarioId, tenant_id: tenant, perfil },
          params: {},
          query: {},
          corpo: {},
          agora: () => AGORA,
          fuso: () => 'America/Manaus',
          log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
          comTenant: async <T,>(exec: (db: ClienteBanco) => Promise<T>) => exec(c as unknown as ClienteBanco),
        } as unknown as ContextoRota;
        const body = MeuPerfilRespostaSchema.parse(await rotaGetPerfil.executar(ctx));
        return { status: rotaGetPerfil.status ?? 200, body };
      };
      await fn({ c, chamarGetPerfil, padraoId, segundaId });
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  }

  it('FDV-04: rota GET eu/perfil está registrada no moduloApi com status HTTP 200', () => {
    const registrada = moduloApi.rotas?.find((r) => r.metodo === 'GET' && r.caminho === 'eu/perfil');
    expect(registrada).toBeDefined();
    expect(registrada?.status ?? 200).toBe(200);
  });

  it('FDV-04: usuário COM filial principal (filial_cadastro_id preenchido) retorna HTTP 200 com a filial principal em primeiro lugar na lista', async () => {
    await emTransacao(A.tenantId, async ({ c, chamarGetPerfil, padraoId, segundaId }) => {
      // Vincula o usuário à filial padrão (padrao = true) e define a filial secundária ('0002', padrao = false) como principal,
      // provando que COALESCE(f.id = $2, false) DESC coloca a principal antes da filial padrão sem duplicar linhas.
      await c.query(
        `insert into core.usuario_filial (tenant_id, usuario_id, filial_id)
         values (plataforma.tenant_atual(), $1, $2), (plataforma.tenant_atual(), $1, $3)
         on conflict do nothing`,
        [A.usuarios.admin, padraoId, segundaId],
      );
      await c.query('update core.usuario set filial_cadastro_id = $2 where id = $1', [A.usuarios.admin, segundaId]);

      const { status, body } = await chamarGetPerfil(A.usuarios.admin, 'admin');
      expect(status).toBe(200);
      expect(body.id).toBe(A.usuarios.admin);
      expect(body.empresa.id).toBe(A.tenantId);
      expect(body.filiais.length).toBeGreaterThanOrEqual(2);
      expect(body.filiais[0]).toMatchObject({ id: segundaId, codigo: '0002', papel: 'Principal' });
      expect(body.filiais.find((f) => f.id === padraoId)).toMatchObject({ id: padraoId, papel: 'Venda' });
      expect(new Set(body.filiais.map((f) => f.id)).size).toBe(body.filiais.length);
    });
  });

  it('FDV-04: usuário SEM filial principal (filial_cadastro_id = null) retorna HTTP 200 sem erro 42P10 (com e sem filiais de venda)', async () => {
    await emTransacao(A.tenantId, async ({ c, chamarGetPerfil, padraoId, segundaId }) => {
      // Subcaso 1: filial_cadastro_id = null, mantendo filiais em core.usuario_filial -> ordena por f.padrao DESC, f.codigo, f.id
      await c.query(
        `insert into core.usuario_filial (tenant_id, usuario_id, filial_id)
         values (plataforma.tenant_atual(), $1, $2), (plataforma.tenant_atual(), $1, $3)
         on conflict do nothing`,
        [A.usuarios.admin, padraoId, segundaId],
      );
      await c.query('update core.usuario set filial_cadastro_id = null where id = $1', [A.usuarios.admin]);

      const comVenda = await chamarGetPerfil(A.usuarios.admin, 'admin');
      expect(comVenda.status).toBe(200);
      expect(comVenda.body.filiais.length).toBeGreaterThanOrEqual(2);
      expect(comVenda.body.filiais[0]).toMatchObject({ id: padraoId, papel: 'Venda' });
      expect(comVenda.body.filiais.every((f) => f.papel === 'Venda')).toBe(true);

      // Subcaso 2: filial_cadastro_id = null e sem nenhuma filial vinculada em core.usuario_filial -> lista vazia com HTTP 200
      await c.query('update core.usuario_filial set deleted_at = $2 where usuario_id = $1 and deleted_at is null', [
        A.usuarios.admin,
        AGORA,
      ]);

      const semNenhuma = await chamarGetPerfil(A.usuarios.admin, 'admin');
      expect(semNenhuma.status).toBe(200);
      expect(semNenhuma.body.filiais).toEqual([]);
    });
  });
});
