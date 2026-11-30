/**
 * 0115 e 0116 (T-0214, ADR 0081): superior imediato, projeção de core.equipe, view compatível, "acessa o sistema" (licença,
 * último admin e portal), histórico da carteira, fotografia em meta, pedido e nota (H3) e a Empresa no BKO. O que o banco
 * garante está em docs/banco/core.md, plataforma.md e vendedor.md ("0115" e "0116"). RN-CORE-83, RN-CORE-84, RN-CORE-85, RN-CORE-87
 * e RN-CORE-88.
 */
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as nuvemVendedor from '../../modules/vendedor/db/nuvem';
import { carregarDoisTenants, DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { idFilialPadrao } from '../src/ids';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { emTransacao, HASH_TESTE, retratoDoCatalogo } from './util';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const migracoes = lerMigracoes();
const m115 = migracoes.find((m) => m.nome === 'core_hierarquia_superior_acesso_carteira')!;
const m116 = migracoes.find((m) => m.nome === 'vendedor_pedido_fotografia_e_empresa_no_bko')!;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const umaLinha = (s: string) => s.replace(/\s+/g, ' ');
const VIEW = 'core.v_usuario_hierarquia';
/** As 9 colunas da 0069, na mesma ordem, + as 2 da 0115 no fim. */
const COLUNAS_VIEW = ['tenant_id', 'usuario_id', 'perfil_id', 'cargo', 'equipe_id', 'equipe_nome', 'supervisor_id', 'gerente_id', 'updated_at', 'superior_id', 'acessa_sistema'];
const CICLO = { code: '23514', constraint: 'usuario_superior_ciclo' };
const ULTIMO_ADMIN = { code: '23514', constraint: 'tenant_ultimo_admin' };

describe('0115 e 0116 hierarquia por superior (estático)', () => {
  it('números 0115 e 0116 em sequência, com os nomes reservados no quadro', () => {
    expect(m115?.versao).toBe('0115');
    expect(m116?.versao).toBe('0116');
  });

  it('0115: superior com FK composta, nunca o próprio; gatilhos da projeção adiados e DEFINER; promotor também na troca do superior', () => {
    const up = umaLinha(semComentarios(m115.up));
    expect(up).toContain('alter table core.usuario add constraint usuario_superior_fk foreign key (tenant_id, superior_id) references core.usuario (tenant_id, id);');
    expect(up).toContain('alter table core.usuario add column acessa_sistema boolean not null default true;');
    expect(up).toContain('check (superior_id is null or superior_id <> id)');
    for (const [nome, quando] of [
      ['usuario_projetar_hierarquia', 'after insert or update of superior_id, perfil, ativo, deleted_at on core.usuario'],
      ['usuario_perfil_projetar_hierarquia', 'after insert or update of perfil_id, deleted_at on plataforma.usuario_perfil'],
      ['perfil_projetar_hierarquia', 'after update of cargo on plataforma.perfil'],
    ]) expect(up).toContain(`create constraint trigger ${nome} ${quando} deferrable initially deferred for each row execute function core.hierarquia_projetar();`);
    expect(up).toContain('create function core.hierarquia_projetar() returns trigger language plpgsql security definer');
    expect(up).toContain('create constraint trigger usuario_conferir_promotor after insert or update of perfil, equipe_id, ativo, deleted_at, superior_id on core.usuario');
    expect(up).toContain('create constraint trigger usuario_conferir_acesso after insert or update of perfil, ativo, deleted_at, acessa_sistema on core.usuario');
    // backfill sem andar o updated_at (o aparelho não puxa todos de novo)
    expect(up.indexOf('alter table core.usuario disable trigger usuario_updated_at;')).toBeLessThan(up.indexOf('alter table core.usuario enable trigger usuario_updated_at;'));
    expect(up).toContain("hint = 'RN-CORE-83'");
  });

  it('0115: carteira_movimento imutável para a aplicação (só select e insert), com RLS, manutenção e leitura', () => {
    const up = umaLinha(semComentarios(m115.up));
    expect(up).toContain('grant select, insert on core.carteira_movimento to macuxi_app;');
    expect(up).not.toMatch(/grant [a-z, ]*(update|delete)[a-z, ]* on core\.carteira_movimento/);
    expect(up).toContain('alter table core.carteira_movimento force row level security;');
    expect(up).toContain('create policy manutencao on core.carteira_movimento for all to macuxi_manutencao using (true) with check (true);');
    expect(up).toContain('create policy leitura on core.carteira_movimento for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());');
    expect(up).toContain('create unique index carteira_movimento_uk on core.carteira_movimento (tenant_id, operacao_id, cliente_id, usuario_id, papel, efeito);');
  });

  it('0116: retrato sem FK no pedido; FKs compostas na nota; funções da Empresa só do macuxi_app', () => {
    const up = umaLinha(semComentarios(m116.up));
    expect(up).toContain('alter table vendedor.pedido add column supervisor_id uuid;');
    expect(up).not.toMatch(/vendedor\.pedido add constraint/);
    expect(up).toContain('alter table core.nota_erp add constraint nota_erp_supervisor_fk foreign key (tenant_id, supervisor_id) references core.usuario (tenant_id, id);');
    expect(up).toContain('grant execute on function plataforma.gravar_dados_da_empresa_atual(jsonb) to macuxi_app;');
    expect(up).not.toMatch(/to macuxi_(portal|worker|leitura)/);
  });

  it('downs: apagam o que os ups criam (idempotentes) e voltam a view ao texto da 0069', () => {
    const d115 = semComentarios(m115.down);
    for (const s of [
      'drop trigger if exists usuario_projetar_hierarquia on core.usuario;',
      'drop trigger if exists equipe_hierarquia_legado on core.equipe;',
      'drop table if exists core.carteira_movimento;',
      'drop table if exists public.hierarquia_conferencia_0115;',
      'alter table core.usuario drop column if exists superior_id;',
      'alter table core.meta drop column if exists gerente_id;',
      'drop view if exists core.v_usuario_hierarquia;',
    ]) expect(d115).toContain(s);
    const d116 = semComentarios(m116.down);
    for (const s of ['drop function if exists plataforma.gravar_dados_da_empresa_atual(jsonb);', 'alter table vendedor.pedido drop column if exists gerente_id;', 'alter table core.nota_erp drop column if exists supervisor_id;']) {
      expect(d116).toContain(s);
    }
  });

  it('espelho Drizzle do Vendedor: supervisor_id e gerente_id nulos no pedido', () => {
    const cols = getTableConfig(nuvemVendedor.pedido).columns.filter((c) => c.name === 'supervisor_id' || c.name === 'gerente_id');
    expect(cols.map((c) => [c.name, c.getSQLType(), c.notNull])).toEqual([['supervisor_id', 'uuid', false], ['gerente_id', 'uuid', false]]);
  });
});

type ErroPg = { code: string; constraint: string | null } | null;

describe.skipIf(semBanco())('0115 e 0116 hierarquia por superior (banco, fixture dois-tenants)', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await admin.query<T>(sql, params)).rows;
  /** Roda os comandos (como o papel dado, no tenant) e força as conferências do COMMIT; sempre desfaz. */
  async function noCommit(comandos: Array<[string, unknown[]?]>, papel: string | null = null, tenant: string | null = null): Promise<ErroPg> {
    await admin.query('savepoint caso');
    try {
      await admin.query('set constraints all deferred');
      if (papel) {
        await admin.query(`set local role ${papel}`);
        await admin.query("select set_config('app.tenant_id', $1, true)", [tenant ?? '']);
      }
      for (const [sql, params] of comandos) await admin.query(sql, params ?? []);
      await admin.query('set constraints all immediate');
      return null;
    } catch (e) {
      const err = e as { code?: string; constraint?: string };
      return { code: err.code ?? '?', constraint: err.constraint ?? null };
    } finally {
      await admin.query('rollback to savepoint caso');
      await admin.query('reset role');
    }
  }
  /** Como o papel, no tenant; desfaz no fim. */
  async function como<T extends pg.QueryResultRow = Record<string, unknown>>(papel: string, tenant: string | null, sql: string, params: unknown[] = []) {
    await admin.query('savepoint como');
    try {
      await admin.query(`set local role ${papel}`);
      await admin.query("select set_config('app.tenant_id', $1, true)", [tenant ?? '']);
      return (await admin.query<T>(sql, params)).rows;
    } finally {
      await admin.query('rollback to savepoint como');
      await admin.query('reset role');
    }
  }
  const hier = (id: string) =>
    como<{ supervisor_id: string | null; gerente_id: string | null; superior_id: string | null; equipe_id: string | null }>(
      'macuxi_app', A.tenantId, `select supervisor_id, gerente_id, superior_id, equipe_id from ${VIEW} where usuario_id = $1`, [id]);
  const u = A.usuarios;

  it('view compatível: as 9 colunas da 0069 na mesma ordem + superior_id e acessa_sistema no fim', async () => {
    const r = await q<{ attname: string }>(`select attname from pg_attribute where attrelid = '${VIEW}'::regclass and attnum > 0 order by attnum`);
    expect(r.map((x) => x.attname)).toEqual(COLUNAS_VIEW);
  });

  it('tradução da fixture (gravada pela equipe): superior de cada um e a mesma hierarquia da 0069 onde a árvore é coerente', async () => {
    await emTransacao(admin, null, async () => {
      const r = await q<{ id: string; superior_id: string | null }>('select id, superior_id from core.usuario where tenant_id = $1 order by id', [A.tenantId]);
      const sup = Object.fromEntries(r.map((x) => [x.id, x.superior_id]));
      expect([sup[u.admin], sup[u.gerente], sup[u.supervisor], sup[u.vendedor1], sup[u.vendedor2], sup[u.promotor]])
        .toEqual([null, null, u.gerente, u.supervisor, u.gerente, u.supervisor]);
      // equipe 2 sem responsável: o superior do vendedor-2 é o responsável da equipe-pai (o gerente_id que a 0069 dava)
      expect(await hier(u.vendedor2)).toEqual([{ supervisor_id: null, gerente_id: u.gerente, superior_id: u.gerente, equipe_id: A.equipes.equipe2 }]);
      expect(await hier(u.vendedor1)).toEqual([{ supervisor_id: u.supervisor, gerente_id: u.gerente, superior_id: u.supervisor, equipe_id: A.equipes.equipe1 }]);
      expect(await hier(u.supervisor)).toEqual([{ supervisor_id: null, gerente_id: u.gerente, superior_id: u.gerente, equipe_id: A.equipes.equipe1 }]);
      // B: equipe chefiada pelo admin (dado legado): o superior do vendedor é o admin
      expect(await q('select superior_id from core.usuario where id = $1', [B.usuarios.vendedor])).toEqual([{ superior_id: B.usuarios.admin }]);
      // gravação pelo jeito antigo (equipe_id) traduz na hora
      await admin.query('update core.usuario set equipe_id = $2 where id = $1', [u.vendedor2, A.equipes.equipe1]);
      expect(await q('select superior_id from core.usuario where id = $1', [u.vendedor2])).toEqual([{ superior_id: u.supervisor }]);
    });
  });

  it('projeção (I1, I2, I3): supervisor novo ganha equipe com a do gerente como pai; vendedor vai para a equipe do superior; sem superior = sem equipe', async () => {
    await emTransacao(admin, null, async () => {
      const S2 = 'aaaaaaaa-0115-4000-8000-000000000001';
      const V3 = 'aaaaaaaa-0115-4000-8000-000000000002';
      const ADM = 'aaaaaaaa-0115-4000-8000-000000000003';
      await admin.query('set constraints all deferred');
      const novo = (id: string, email: string, perfil: string, superior: string | null) =>
        admin.query('insert into core.usuario (id, tenant_id, nome, email, perfil, superior_id, senha_hash) values ($1, $2, $3, $4, $5, $6, $7)',
          [id, A.tenantId, `Pessoa ${perfil} 0115`, email, perfil, superior, HASH_TESTE]);
      await novo(S2, 's2-0115@exemplo.com.br', 'supervisor', u.gerente);
      await novo(V3, 'v3-0115@exemplo.com.br', 'vendedor', S2);
      await novo(ADM, 'adm-0115@exemplo.com.br', 'analista', u.gerente);
      await admin.query('set constraints all immediate');
      const equipeS2 = (await q<{ id: string; nome: string; equipe_pai_id: string }>('select id, nome, equipe_pai_id from core.equipe where responsavel_id = $1', [S2]));
      expect(equipeS2).toEqual([{ id: expect.any(String), nome: 'Equipe de Pessoa supervisor 0115', equipe_pai_id: A.equipes.regional }]);
      expect(await hier(V3)).toEqual([{ supervisor_id: S2, gerente_id: u.gerente, superior_id: S2, equipe_id: equipeS2[0]!.id }]);
      expect(await q('select equipe_id from core.usuario where id = $1', [ADM])).toEqual([{ equipe_id: null }]);
      // trocar o superior do vendedor-1 muda a equipe dele no COMMIT
      await admin.query('update core.usuario set superior_id = $2 where id = $1', [u.vendedor1, S2]);
      await admin.query('set constraints all immediate');
      expect(await hier(u.vendedor1)).toEqual([{ supervisor_id: S2, gerente_id: u.gerente, superior_id: S2, equipe_id: equipeS2[0]!.id }]);
      // Q1 (vendedor direto do gerente): sem supervisor, gerente = o superior, equipe = a do gerente
      await admin.query('update core.usuario set superior_id = $2 where id = $1', [u.vendedor1, u.gerente]);
      await admin.query('set constraints all immediate');
      expect(await hier(u.vendedor1)).toEqual([{ supervisor_id: null, gerente_id: u.gerente, superior_id: u.gerente, equipe_id: A.equipes.regional }]);
      // sem superior: sem equipe
      await admin.query('update core.usuario set superior_id = null where id = $1', [u.vendedor1]);
      await admin.query('set constraints all immediate');
      expect(await hier(u.vendedor1)).toEqual([{ supervisor_id: null, gerente_id: null, superior_id: null, equipe_id: null }]);
      // gerente herdado anda sozinho: o supervisor troca de gerente e o vendedor dele acompanha, sem gravar nada no vendedor
      const G2 = 'aaaaaaaa-0115-4000-8000-000000000004';
      await admin.query('set constraints all deferred');
      await novo(G2, 'g2-0115@exemplo.com.br', 'gerente', null);
      await admin.query('update core.usuario set superior_id = $2 where id = $1', [S2, G2]);
      await admin.query('set constraints all immediate');
      expect((await hier(V3))[0]!.gerente_id).toBe(G2);
    });
  });

  it('I4 e mesmo tenant: ciclo = 23514 usuario_superior_ciclo (hint RN-CORE-83); o próprio = CHECK; de outro tenant = FK', async () => {
    await emTransacao(admin, null, async () => {
      const app = (cmds: Array<[string, unknown[]?]>) => noCommit(cmds, 'macuxi_app', A.tenantId);
      expect(await app([['update core.usuario set superior_id = $2 where id = $1', [u.gerente, u.supervisor]]])).toEqual(CICLO);
      expect(await app([['update core.usuario set superior_id = $2 where id = $1', [u.gerente, u.vendedor1]]])).toEqual(CICLO);
      expect(await app([['update core.usuario set superior_id = id where id = $1', [u.gerente]]])).toEqual({ code: '23514', constraint: 'usuario_superior_nao_proprio' });
      expect(await noCommit([['update core.usuario set superior_id = $2 where id = $1', [u.vendedor1, B.usuarios.admin]]])).toEqual({ code: '23503', constraint: 'usuario_superior_fk' });
      await admin.query('savepoint h');
      await expect(admin.query('update core.usuario set superior_id = $2 where id = $1', [u.gerente, u.supervisor]).then(() => admin.query('set constraints all immediate')))
        .rejects.toMatchObject({ ...CICLO, hint: 'RN-CORE-83' });
      await admin.query('rollback to savepoint h');
    });
  });

  it('acessa o sistema: fora da licença, fora do último admin (23514) e fora do portal', async () => {
    await emTransacao(admin, null, async () => {
      const vendedores = async () => (await q<{ em_uso: number }>("select em_uso from plataforma.licencas_em_uso($1) where item = 'vendedor'", [A.tenantId]))[0]!.em_uso;
      const antes = await vendedores();
      await admin.query('update core.usuario set acessa_sistema = false where id = $1', [u.vendedor1]);
      expect(await vendedores()).toBe(antes - 1);
      expect(await noCommit([['update core.usuario set acessa_sistema = false where id = $1', [u.admin]]], 'macuxi_app', A.tenantId)).toEqual(ULTIMO_ADMIN);
      expect(await q('select plataforma.usuario_entra_no_portal($1, $2) as e', [A.tenantId, u.admin])).toEqual([{ e: true }]);
      await admin.query('savepoint p');
      await admin.query('set constraints all deferred');
      await admin.query('update core.usuario set acessa_sistema = false where id = $1', [u.admin]);
      expect(await q('select plataforma.usuario_entra_no_portal($1, $2) as e', [A.tenantId, u.admin])).toEqual([{ e: false }]);
      await admin.query('rollback to savepoint p');
      // a view mostra o acesso
      expect(await como('macuxi_app', A.tenantId, `select acessa_sistema from ${VIEW} where usuario_id = $1`, [u.vendedor1])).toEqual([{ acessa_sistema: false }]);
    });
  });

  it('carteira_movimento: insere no próprio tenant; reenvio da operação = 23505; update e delete negados; B não vê A', async () => {
    await emTransacao(admin, null, async () => {
      const op = 'aaaaaaaa-0115-4000-8000-0000000000a1';
      const ins: [string, unknown[]] = [
        "insert into core.carteira_movimento (tenant_id, operacao_id, operacao, origem, cliente_id, usuario_id, papel, efeito, ocorrido_em, autor_id, motivo) values ($1, $2, 'transferir', 'bko', $3, $4, 'vendedor', 'entrou', now(), $5, 'Troca de rota')",
        [A.tenantId, op, A.clientes.c1, u.vendedor2, u.admin],
      ];
      expect(await noCommit([ins], 'macuxi_app', A.tenantId)).toBeNull();
      expect(await noCommit([ins, ins], 'macuxi_app', A.tenantId)).toEqual({ code: '23505', constraint: 'carteira_movimento_uk' });
      expect(await noCommit([ins], 'macuxi_app', B.tenantId)).toMatchObject({ code: '42501' });
      expect(await noCommit([ins, ['update core.carteira_movimento set motivo = null where operacao_id = $1', [op]]], 'macuxi_app', A.tenantId)).toMatchObject({ code: '42501' });
      expect(await noCommit([ins, ['delete from core.carteira_movimento where operacao_id = $1', [op]]], 'macuxi_app', A.tenantId)).toMatchObject({ code: '42501' });
      await admin.query(ins[0], ins[1]);
      expect(await como('macuxi_app', B.tenantId, 'select 1 from core.carteira_movimento where operacao_id = $1', [op])).toEqual([]);
      expect(await como('macuxi_app', A.tenantId, 'select efeito from core.carteira_movimento where operacao_id = $1', [op])).toEqual([{ efeito: 'entrou' }]);
      expect(await noCommit([[ins[0].replace("'transferir'", "'inventada'"), ins[1]]])).toEqual({ code: '23514', constraint: 'carteira_movimento_operacao_valida' });
    });
  });

  it('fotografia (RN-CORE-88): vendedor {S, G}; supervisor {S, G}; gerente {null, G}; promotor {S, G}; direto do gerente {null, G}', async () => {
    await emTransacao(admin, null, async () => {
      const foto = async (id: string) => como('macuxi_app', A.tenantId, 'select supervisor_id, gerente_id from core.fotografia_da_hierarquia($1, $2)', [A.tenantId, id]);
      expect(await foto(u.vendedor1)).toEqual([{ supervisor_id: u.supervisor, gerente_id: u.gerente }]);
      expect(await foto(u.supervisor)).toEqual([{ supervisor_id: u.supervisor, gerente_id: u.gerente }]);
      expect(await foto(u.gerente)).toEqual([{ supervisor_id: null, gerente_id: u.gerente }]);
      expect(await foto(u.promotor)).toEqual([{ supervisor_id: u.supervisor, gerente_id: u.gerente }]);
      expect(await foto(u.vendedor2)).toEqual([{ supervisor_id: null, gerente_id: u.gerente }]);
      // outro tenant não enxerga
      expect(await como('macuxi_app', B.tenantId, 'select supervisor_id, gerente_id from core.fotografia_da_hierarquia($1, $2)', [A.tenantId, u.vendedor1])).toEqual([]);
    });
  });

  it('diagnostico-0115.sql roda só lendo (5 consultas) e, na fixture, não acha ciclo (consulta 2)', async () => {
    await emTransacao(admin, null, async () => {
      await admin.query('set transaction read only');
      const sql = readFileSync(new URL('../scripts/diagnostico-0115.sql', import.meta.url), 'utf8');
      const r = (await admin.query(sql)) as unknown as Array<{ rows: unknown[] }>;
      expect(r).toHaveLength(5);
      expect(r[1]!.rows).toEqual([]);
    });
  });

  it('Empresa no BKO: lê e grava só a empresa do contexto; sem contexto = 42501; portal e worker sem EXECUTE', async () => {
    await emTransacao(admin, null, async () => {
      const dados = (await como<{ d: Record<string, unknown> }>('macuxi_app', A.tenantId, 'select plataforma.dados_da_empresa_atual() as d'))[0]!.d;
      expect(dados.tenant_id).toBe(A.tenantId);
      const p = Object.fromEntries(['razao_social', 'logradouro', 'numero', 'complemento', 'bairro', 'municipio', 'uf', 'cep', 'telefone', 'email', 'inscricao_estadual'].map((k) => [k, (dados[k] as string | null) ?? null]));
      const gravar = (x: unknown, tenant: string | null = A.tenantId) =>
        como<{ d: Record<string, unknown> }>('macuxi_app', tenant, 'select plataforma.gravar_dados_da_empresa_atual($1::jsonb) as d', [JSON.stringify(x)]);
      expect((await gravar(p))[0]!.d.campos_alterados).toEqual([]);
      expect((await gravar({ ...p, municipio: '  Manaus ' }))[0]!.d).toMatchObject({ municipio: 'Manaus', campos_alterados: ['municipio'] });
      expect(await noCommit([['select plataforma.dados_da_empresa_atual()']], 'macuxi_app', null)).toMatchObject({ code: '42501' });
      expect(await noCommit([['select plataforma.gravar_dados_da_empresa_atual($1::jsonb)', [JSON.stringify({ razao_social: 'X' })]]], 'macuxi_app', A.tenantId)).toMatchObject({ code: '22023' });
      for (const papel of ['macuxi_portal', 'macuxi_worker', 'macuxi_leitura']) {
        expect((await noCommit([['select plataforma.dados_da_empresa_atual()']], papel, A.tenantId))?.code, papel).toBe('42501');
      }
    });
  });
});

describe.skipIf(semBanco())('0115 e 0116 up/down (banco efêmero)', () => {
  let b: BancoDeTeste;
  const T = 'cccccccc-0000-4000-8000-000000000115';
  const U = {
    g: 'cccccccc-0115-4000-8000-000000000101', // gerente, chefia a regional
    s: 'cccccccc-0115-4000-8000-000000000102', // supervisor, chefia a equipe (pai = regional)
    v: 'cccccccc-0115-4000-8000-000000000103', // vendedor da equipe, entrou (senha)
    n: 'cccccccc-0115-4000-8000-000000000104', // vendedor da carga do ERP: sem senha, nunca entrou, sem convite -> sem acesso
  };
  const E = { regional: 'cccccccc-0115-4000-8000-000000000201', equipe: 'cccccccc-0115-4000-8000-000000000202' };
  const C = 'cccccccc-0115-4000-8000-000000000301';
  const P = 'cccccccc-0115-4000-8000-000000000401';
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('backfill sem perda (superior, acesso, carteira, meta, pedido, nota) sem andar updated_at; down volta o catálogo; idempotente; up de novo igual', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: '0114' });
      const antes = await retratoDoCatalogo(c);
      await c.query("insert into plataforma.tenant (id, codigo, nome) values ($1, 't116', 'Hierarquia 116')", [T]);
      const usuario = (id: string, email: string, perfil: string, senha: string | null) =>
        c.query('insert into core.usuario (id, tenant_id, nome, email, perfil, senha_hash) values ($1, $2, $3, $4, $5, $6)', [id, T, `Pessoa ${perfil}`, email, perfil, senha]);
      await usuario(U.g, 'g116@exemplo.com.br', 'gerente', HASH_TESTE);
      await usuario(U.s, 's116@exemplo.com.br', 'supervisor', HASH_TESTE);
      await usuario(U.v, 'v116@exemplo.com.br', 'vendedor', HASH_TESTE);
      await usuario(U.n, 'n116@exemplo.com.br', 'vendedor', null);
      await c.query("insert into core.equipe (id, tenant_id, nome, responsavel_id) values ($1, $2, 'Regional', $3)", [E.regional, T, U.g]);
      await c.query("insert into core.equipe (id, tenant_id, nome, responsavel_id, equipe_pai_id) values ($1, $2, 'Equipe', $3, $4)", [E.equipe, T, U.s, E.regional]);
      await c.query('update core.usuario set equipe_id = $2 where id = any($1::uuid[])', [[U.s, U.v], E.equipe]);
      await c.query('update core.usuario set equipe_id = $2 where id = $1', [U.g, E.regional]);
      await c.query("insert into core.cliente (id, tenant_id, razao_social, filial_id) values ($1, $2, 'Mercado 116', $3)", [C, T, idFilialPadrao(T)]);
      await c.query("insert into core.carteira (tenant_id, cliente_id, usuario_id, papel, inicio) values ($1, $2, $3, 'vendedor', '2026-03-01')", [T, C, U.v]);
      await c.query("insert into core.carteira (tenant_id, cliente_id, usuario_id, papel, deleted_at) values ($1, $2, $3, 'vendedor', now())", [T, C, U.n]);
      await c.query("insert into core.meta (tenant_id, usuario_id, periodo, indicador, valor) values ($1, $2, '2026-11', 'venda_cents', 100), ($1, $3, '2026-11', 'venda_cents', 300)", [T, U.v, U.s]);
      await c.query('insert into vendedor.pedido (id, tenant_id, cliente_id, vendedor_id, autor_id) values ($1, $2, $3, $4, $4)', [P, T, C, U.v]);
      await c.query(
        `insert into core.nota_erp (tenant_id, cliente_id, tipo, numero, emitida_em, ano_mes, total_cents, pedido_uuid, usuario_id, external_id)
         values ($1, $2, 'faturamento', '1', now(), '2026-11', 100, $3, $4, 'N1'), ($1, $2, 'faturamento', '2', now(), '2026-11', 100, null, $4, 'N2')`,
        [T, C, P, U.v],
      );
      const carimbos = async () => (await c.query("select (select json_agg(updated_at order by id) from core.usuario where tenant_id = $1) as u, (select json_agg(updated_at order by id) from vendedor.pedido where tenant_id = $1) as p, (select json_agg(updated_at order by id) from core.meta where tenant_id = $1) as m", [T])).rows[0];
      const carimbosAntes = await carimbos();

      expect((await migrarUp(c, { ate: '0116' })).aplicadas).toEqual(['0115_core_hierarquia_superior_acesso_carteira', '0116_vendedor_pedido_fotografia_e_empresa_no_bko']);
      const depois = await retratoDoCatalogo(c);
      expect(await carimbos()).toEqual(carimbosAntes);
      const usuarios = (await c.query<{ id: string; superior_id: string | null; acessa_sistema: boolean }>('select id, superior_id, acessa_sistema from core.usuario where tenant_id = $1 order by id', [T])).rows;
      expect(usuarios).toEqual([
        { id: U.g, superior_id: null, acessa_sistema: true },
        { id: U.s, superior_id: U.g, acessa_sistema: true },
        { id: U.v, superior_id: U.s, acessa_sistema: true },
        { id: U.n, superior_id: null, acessa_sistema: false },
      ]);
      // conferência: a view nova = a antiga em toda linha (árvore coerente)
      expect((await c.query(`select count(*)::int as n from public.hierarquia_conferencia_0115 m join core.v_usuario_hierarquia h on h.tenant_id = m.empresa_id and h.usuario_id = m.usuario_id
                              where m.empresa_id = $1 and (h.supervisor_id is distinct from m.supervisor_id or (h.cargo <> 'gerente' and h.gerente_id is distinct from m.gerente_id))`, [T])).rows).toEqual([{ n: 0 }]);
      expect((await c.query("select efeito, usuario_id, operacao, origem from core.carteira_movimento where tenant_id = $1 order by usuario_id, efeito", [T])).rows).toEqual([
        { efeito: 'entrou', usuario_id: U.v, operacao: 'migracao', origem: 'sistema' },
        { efeito: 'entrou', usuario_id: U.n, operacao: 'migracao', origem: 'sistema' },
        { efeito: 'saiu', usuario_id: U.n, operacao: 'migracao', origem: 'sistema' },
      ].sort((x, y) => (x.usuario_id + x.efeito < y.usuario_id + y.efeito ? -1 : 1)));
      expect((await c.query('select usuario_id, supervisor_id, gerente_id from core.meta where tenant_id = $1 order by usuario_id', [T])).rows).toEqual([
        { usuario_id: U.s, supervisor_id: U.s, gerente_id: U.g },
        { usuario_id: U.v, supervisor_id: U.s, gerente_id: U.g },
      ]);
      expect((await c.query('select supervisor_id, gerente_id from vendedor.pedido where id = $1', [P])).rows).toEqual([{ supervisor_id: U.s, gerente_id: U.g }]);
      // H3: a nota com pedido copia o trio do pedido, mesmo que a hierarquia mude depois; sem pedido = fotografia do vendedor do ERP
      await c.query('update vendedor.pedido set supervisor_id = $2 where id = $1', [P, U.g]);
      await c.query('update core.nota_erp set supervisor_id = null, gerente_id = null');
      await c.query(m116.up.slice(m116.up.indexOf('alter table core.nota_erp disable trigger'), m116.up.indexOf('alter table core.nota_erp enable trigger')));
      expect((await c.query('select external_id, supervisor_id, gerente_id from core.nota_erp where tenant_id = $1 order by external_id', [T])).rows).toEqual([
        { external_id: 'N1', supervisor_id: U.g, gerente_id: U.g },
        { external_id: 'N2', supervisor_id: U.s, gerente_id: U.g },
      ]);
      await c.query('alter table core.nota_erp enable trigger nota_erp_updated_at');

      expect((await migrarDown(c, { passos: 2 })).aplicadas).toEqual(['0116_vendedor_pedido_fotografia_e_empresa_no_bko', '0115_core_hierarquia_superior_acesso_carteira']);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      // equipe e equipe_id intactos: a hierarquia da 0069 volta igual
      expect((await c.query('select usuario_id, supervisor_id, gerente_id from core.v_usuario_hierarquia where tenant_id = $1 order by usuario_id', [T])).rows).toEqual([
        { usuario_id: U.g, supervisor_id: null, gerente_id: null },
        { usuario_id: U.s, supervisor_id: null, gerente_id: U.g },
        { usuario_id: U.v, supervisor_id: U.s, gerente_id: U.g },
        { usuario_id: U.n, supervisor_id: null, gerente_id: null },
      ]);
      await c.query(m116.down); // idempotente
      await c.query(m115.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      await migrarUp(c, { ate: '0116' });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
      expect((await c.query('select count(*)::int as n from core.carteira_movimento where tenant_id = $1', [T])).rows).toEqual([{ n: 3 }]);
    });
  });
});

describe.skipIf(semBanco())('0115 sem perda do gerente na fixture dois-tenants (banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('o gerente de cada usuário na view da 0069 (antes da 0115) é o gerente herdado depois; equipe sem responsável sobe à equipe-pai', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: '0114' });
      await carregarDoisTenants(c);
      const gerentes = async () =>
        (await c.query<{ usuario_id: string; cargo: string | null; gerente_id: string | null }>(
          `select usuario_id, cargo, gerente_id from ${VIEW} order by tenant_id, usuario_id`)).rows;
      const antes = await gerentes();
      // a fixture tem o caso: vendedor-2 na equipe 2, sem responsável, com o gerente na equipe-pai (regional)
      expect(antes.find((h) => h.usuario_id === A.usuarios.vendedor2)?.gerente_id).toBe(A.usuarios.gerente);
      expect(antes.filter((h) => h.gerente_id !== null).length).toBeGreaterThan(0);

      await migrarUp(c, { ate: '0116' });
      const depois = new Map((await gerentes()).map((h) => [h.usuario_id, h]));
      // nenhuma perda: todo gerente que a 0069 dava continua o mesmo; nos demais cargos, igual também quando era nulo
      // (na linha do gerente o gerente_id mudou de sentido: 0069 nulo, 0115 o herdado acima dele)
      const perdas = antes
        .filter((h) => (h.gerente_id !== null || h.cargo !== 'gerente') && depois.get(h.usuario_id)?.gerente_id !== h.gerente_id)
        .map((h) => ({ usuario_id: h.usuario_id, cargo: h.cargo, gerente_0069: h.gerente_id, gerente_0115: depois.get(h.usuario_id)?.gerente_id }));
      expect(perdas).toEqual([]);
      expect(depois.size).toBe(antes.length);
      expect((await c.query('select superior_id from core.usuario where id = $1', [A.usuarios.vendedor2])).rows).toEqual([{ superior_id: A.usuarios.gerente }]);
      // a consulta 1 do diagnóstico (diferenças com a 0069) lista só o legado de B (equipe chefiada pelo admin: o supervisor
      // da 0069 era o admin; na 0115 supervisor é só quem tem cargo supervisor), com o gerente igual
      const sql = readFileSync(new URL('../scripts/diagnostico-0115.sql', import.meta.url), 'utf8');
      const r = (await c.query(sql)) as unknown as Array<{ rows: Array<Record<string, unknown>> }>;
      expect(r[0]!.rows).toEqual([
        { tenant_id: B.tenantId, usuario_id: B.usuarios.vendedor, cargo: 'vendedor', supervisor_0069: B.usuarios.admin, supervisor_0115: null, gerente_0069: null, gerente_0115: null },
      ]);
    });
  });
});

describe.skipIf(semBanco())('0115 carteira.editar nos modelos supervisor e gerente (banco efêmero, fixture dois-tenants)', () => {
  let b: BancoDeTeste;
  const NOVO = 'cccccccc-0000-4000-8000-000000001150';
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it("v2 com 440 linhas; em 'concessao' só os de fábrica, em 'legado' pela derivação; conferência vazia; tenant novo já nasce com ela; o down tira", async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: '0114' });
      await carregarDoisTenants(c);
      // B volta a 'legado' (caminho da derivação); A fica em 'concessao' (a fixture nasce depois da 0109)
      await c.query("update plataforma.catalogo_aplicado set leitura = 'legado' where tenant_id = $1 and deleted_at is null", [B.tenantId]);
      type Viva = { tenant_id: string; perfil_id: string; chave: string };
      const vivas = async () =>
        (await c.query<Viva>('select tenant_id, perfil_id, chave from plataforma.perfil_concessao where deleted_at is null and tenant_id = any($1::uuid[])', [[A.tenantId, B.tenantId]])).rows;
      const comCarteiraEditar = async () =>
        (await c.query<{ tenant_id: string; codigo: string; fabrica: boolean }>(
          `select p.tenant_id, p.codigo, p.fabrica from plataforma.perfil_concessao x
             join plataforma.perfil p on p.tenant_id = x.tenant_id and p.id = x.perfil_id
            where x.chave = 'carteira.editar' and x.deleted_at is null and p.cargo in ('supervisor', 'gerente')
            order by p.tenant_id, p.codigo`)).rows;
      const v2 = async () => (await c.query('select modelo, count(*)::int as n from plataforma.modelo_permissao where versao = 2 and deleted_at is null group by modelo order by modelo')).rows;
      const antes = await vivas();
      const v2Antes = await v2();
      expect(await comCarteiraEditar()).toEqual([]);

      await migrarUp(c, { ate: '0115' });
      const v2Depois = await v2();
      expect(v2Depois).toEqual(v2Antes.map((x) => (['supervisor', 'gerente'].includes(x.modelo as string) ? { ...x, n: (x.n as number) + 1 } : x)));
      expect(v2Depois.reduce((s, x) => s + (x.n as number), 0)).toBe(440);
      const ganharam = await comCarteiraEditar();
      expect(ganharam.filter((x) => x.tenant_id === A.tenantId)).toEqual([
        { tenant_id: A.tenantId, codigo: 'gerente', fabrica: true },
        { tenant_id: A.tenantId, codigo: 'supervisor', fabrica: true },
      ]);
      expect(ganharam.filter((x) => x.tenant_id === B.tenantId).map((x) => x.codigo)).toContain('supervisor');
      // só carteira.editar entrou; nada saiu
      const depois = await vivas();
      const k = (x: Viva) => `${x.tenant_id}:${x.perfil_id}:${x.chave}`;
      const novas = depois.filter((x) => !antes.some((y) => k(y) === k(x)));
      expect(novas.map((x) => x.chave)).toEqual(ganharam.map(() => 'carteira.editar'));
      expect(antes.filter((y) => !depois.some((x) => k(x) === k(y)))).toEqual([]);
      // RN-CORE-35: o acesso por concessão = o de hoje (o legado com a v2) para cada usuário dos 2 tenants
      for (const t of [A.tenantId, B.tenantId]) {
        expect((await c.query("select * from plataforma.conferir_perfis_sem_base($1) where tipo = 'DIFERENCA'", [t])).rows, t).toEqual([]);
      }
      // tenant novo: os perfis de fábrica supervisor e gerente nascem com a chave (analista e admin já tinham)
      await c.query("insert into plataforma.tenant (id, codigo, nome) values ($1, 't115-novo', 'Novo 115')", [NOVO]);
      expect((await c.query<{ codigo: string }>(
        `select p.codigo from plataforma.perfil_concessao x join plataforma.perfil p on p.tenant_id = x.tenant_id and p.id = x.perfil_id
          where x.tenant_id = $1 and x.chave = 'carteira.editar' and x.deleted_at is null and p.fabrica order by p.codigo`, [NOVO])).rows.map((x) => x.codigo))
        .toEqual(['admin', 'analista', 'gerente', 'supervisor']);

      // down: a chave sai dos cargos supervisor e gerente e as 2 linhas da v2 também; up de novo = o mesmo resultado
      await migrarDown(c, { passos: 1 });
      expect(await comCarteiraEditar()).toEqual([]);
      expect(await v2()).toEqual(v2Antes);
      await migrarUp(c, { ate: '0115' });
      expect((await comCarteiraEditar()).filter((x) => x.tenant_id !== NOVO)).toEqual(ganharam);
    });
  });
});
