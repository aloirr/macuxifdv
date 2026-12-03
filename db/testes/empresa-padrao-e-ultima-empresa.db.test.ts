/**
 * 0120 — Paridade ERP ↔ FDV (PR1): core.usuario.empresa_padrao_id e plataforma.super_admin.ultima_empresa_id.
 * O que o BANCO garante:
 * - migração 100% aditiva (colunas nullable com FK ON DELETE SET NULL e índices parciais), sem reescrita destrutiva;
 * - up e down idempotentes, voltando exatamente ao catálogo da 0119 no down;
 * - exclusão de empresa (plataforma.excluir_tenant) limpa empresa_padrao_id (inclusive em outros tenants) e ultima_empresa_id
 *   via ON DELETE SET NULL, sem erro de FK (23503);
 * - macuxi_leitura ganha SELECT por coluna em core.usuario.empresa_padrao_id (0078); plataforma.super_admin segue só por função.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, erroDe, erroNoSavepoint, HASH_TESTE, retratoDoCatalogo, travarCriarSuperAdmin } from './util';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const migracoes = lerMigracoes();
const m120 = migracoes.find((m) => m.versao === '0120')!;
const anterior = migracoes[migracoes.indexOf(m120) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');

describe('0120 empresa padrão e última empresa do super-admin (estático)', () => {
  it('nome e posição: 0120_core_empresa_padrao_e_ultima_empresa_sa logo após 0119_core_cliente_ind_ie_dest', () => {
    expect(`${m120.versao}_${m120.nome}`).toBe('0120_core_empresa_padrao_e_ultima_empresa_sa');
    expect(anterior).toBe('0119');
  });

  it('up é aditivo e idempotente (nullable, ON DELETE SET NULL, SELECT por coluna ao macuxi_leitura, nada em super_admin)', () => {
    const up = semComentarios(m120.up);
    expect(up).toContain('add column if not exists empresa_padrao_id uuid;');
    expect(up).toContain('add column if not exists ultima_empresa_id uuid;');
    expect(up).toContain('references plataforma.tenant (id) on delete set null');
    expect(up).toContain('create index if not exists usuario_empresa_padrao_ix');
    expect(up).toContain('create index if not exists super_admin_ultima_empresa_ix');
    expect(up).toContain('grant select (empresa_padrao_id) on core.usuario to macuxi_leitura;');
    expect(up).not.toMatch(/add column[^\n]*\bnot null\b/i);
    expect(up).not.toMatch(/drop (table|column|constraint|index)/i);
    expect(up).not.toMatch(/grant [^;]*plataforma\.super_admin/i);
  });

  it('down é idempotente e remove índices, FKs e colunas', () => {
    const down = semComentarios(m120.down);
    expect(down).toContain('drop index if exists plataforma.super_admin_ultima_empresa_ix;');
    expect(down).toContain('alter table plataforma.super_admin drop constraint if exists super_admin_ultima_empresa_fk;');
    expect(down).toContain('alter table plataforma.super_admin drop column if exists ultima_empresa_id;');
    expect(down).toContain('drop index if exists core.usuario_empresa_padrao_ix;');
    expect(down).toContain('alter table core.usuario drop constraint if exists usuario_empresa_padrao_fk;');
    expect(down).toContain('alter table core.usuario drop column if exists empresa_padrao_id;');
  });
});

describe.skipIf(semBanco())('0120 up/down idempotentes (banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('up -> up -> down -> down -> up preserva catálogo da 0119 e cria colunas/FKs/índices esperados', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: anterior });
      const antes = await retratoDoCatalogo(c);

      expect((await migrarUp(c, { ate: '0120' })).aplicadas).toEqual(['0120_core_empresa_padrao_e_ultima_empresa_sa']);
      const depois = await retratoDoCatalogo(c);

      // Reaplicar up diretamente é idempotente
      await c.query(m120.up);
      expect(await retratoDoCatalogo(c)).toEqual(depois);

      const cols = await c.query<{ table_schema: string; table_name: string; column_name: string; data_type: string; is_nullable: string }>(
        `select table_schema, table_name, column_name, data_type, is_nullable
           from information_schema.columns
          where (table_schema = 'core' and table_name = 'usuario' and column_name = 'empresa_padrao_id')
             or (table_schema = 'plataforma' and table_name = 'super_admin' and column_name = 'ultima_empresa_id')
          order by 1, 2, 3`,
      );
      expect(cols.rows).toEqual([
        { table_schema: 'core', table_name: 'usuario', column_name: 'empresa_padrao_id', data_type: 'uuid', is_nullable: 'YES' },
        { table_schema: 'plataforma', table_name: 'super_admin', column_name: 'ultima_empresa_id', data_type: 'uuid', is_nullable: 'YES' },
      ]);

      const fks = await c.query<{ conname: string; confdeltype: string }>(
        `select conname, confdeltype::text as confdeltype
           from pg_constraint
          where conname in ('usuario_empresa_padrao_fk', 'super_admin_ultima_empresa_fk')
          order by 1`,
      );
      expect(fks.rows).toEqual([
        { conname: 'super_admin_ultima_empresa_fk', confdeltype: 'n' },
        { conname: 'usuario_empresa_padrao_fk', confdeltype: 'n' },
      ]);

      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual(['0120_core_empresa_padrao_e_ultima_empresa_sa']);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      // Reaplicar down diretamente é idempotente
      await c.query(m120.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      await migrarUp(c, { ate: '0120' });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });
});

describe.skipIf(semBanco())('0120 FKs, leitura e excluir_tenant (fixture dois-tenants)', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  it('valida FKs, preserva RLS/macuxi_leitura e limpa referências em plataforma.excluir_tenant sem erro de FK', async () => {
    await emTransacao(admin, null, async () => {
      await travarCriarSuperAdmin(admin);
      const sa = await admin.query<{ id: string }>(
        `insert into plataforma.super_admin (email, nome, senha_hash, ultima_empresa_id)
         values ('sa.0120@macuxi.exemplo', 'Super Admin 0120', $1, $2)
         returning id`,
        [HASH_TESTE, A.tenantId],
      );
      const saId = sa.rows[0]!.id;

      // Tenant inexistente é recusado nas duas FKs
      const fkUsuario = await erroNoSavepoint(
        admin,
        `update core.usuario set empresa_padrao_id = '00000000-0000-4000-8000-000000000000' where id = $1`,
        [A.usuarios.admin],
      );
      expect(fkUsuario?.code).toBe('23503');
      const fkSa = await erroNoSavepoint(
        admin,
        `update plataforma.super_admin set ultima_empresa_id = '00000000-0000-4000-8000-000000000000' where id = $1`,
        [saId],
      );
      expect(fkSa?.code).toBe('23503');

      // Grava empresa_padrao_id em usuário do próprio tenant A e de outro tenant B
      await admin.query('update core.usuario set empresa_padrao_id = $1 where id in ($2, $3)', [A.tenantId, A.usuarios.admin, B.usuarios.admin]);

      // macuxi_leitura lê empresa_padrao_id apenas do tenant da sessão; super_admin segue bloqueado (42501)
      const leituraB = await comoPapel<{ id: string; empresa_padrao_id: string | null }>(
        admin,
        'macuxi_leitura',
        'select id, empresa_padrao_id from core.usuario where id = $1',
        [B.usuarios.admin],
        B.tenantId,
      );
      expect(leituraB.rows).toEqual([{ id: B.usuarios.admin, empresa_padrao_id: A.tenantId }]);

      const leituraSa = await erroDe(comoPapel(admin, 'macuxi_leitura', 'select ultima_empresa_id from plataforma.super_admin limit 1'));
      expect(leituraSa?.code).toBe('42501');

      // Excluir tenant A limpa ultima_empresa_id do super_admin e empresa_padrao_id do usuário de B sem erro de FK
      await admin.query("update plataforma.tenant set status = 'encerrado' where id = $1", [A.tenantId]);
      await admin.query('select * from plataforma.excluir_tenant($1, $2)', [A.tenantId, A.codigo]);

      const tenantRestante = await admin.query('select 1 from plataforma.tenant where id = $1', [A.tenantId]);
      expect(tenantRestante.rowCount).toBe(0);

      const saDepois = await admin.query<{ ultima_empresa_id: string | null }>(
        'select ultima_empresa_id from plataforma.super_admin where id = $1',
        [saId],
      );
      expect(saDepois.rows).toEqual([{ ultima_empresa_id: null }]);

      const usuarioBDepois = await admin.query<{ empresa_padrao_id: string | null }>(
        'select empresa_padrao_id from core.usuario where id = $1',
        [B.usuarios.admin],
      );
      expect(usuarioBDepois.rows).toEqual([{ empresa_padrao_id: null }]);
    });
  });
});
