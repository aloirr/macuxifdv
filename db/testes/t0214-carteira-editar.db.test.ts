/**
 * 0118 — carteira.editar nos modelos de fábrica Supervisor e Gerente (T-0214 H5, RN-CORE-90; premissa do gerente-projetos a
 * confirmar pelo dono do produto, .coord/tarefas/T-0214.md). O que o BANCO garante:
 * - plataforma.modelo_permissao v2 com carteira.editar (sem nível e sem alvos) nos modelos supervisor e gerente (438 -> 440);
 * - tenant em 'concessao': o perfil de FÁBRICA supervisor e gerente ganha a concessão; o que o cliente já mexeu nessa chave
 *   (concessão viva ou apagada) e o perfil personalizado (fabrica = false) não mudam;
 * - tenant em 'legado' (derivado): o de fábrica ganha pela gêmea e pela concessão espelhada; o personalizado de base supervisor
 *   ou gerente recebe a sobreposição concedida = false (fica como estava); conferir_perfis_sem_base = zero linhas;
 * - down volta ao de antes e up de novo dá as mesmas linhas (banco efêmero).
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { idPerfilFabrica } from '../src/ids';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { concessoesDoPerfil, legadoDoPerfil } from './perfis-sem-base-apoio';
import { emTransacao } from './util';

const A = DOIS_TENANTS.A;
const migracoes = lerMigracoes();
const CHAVE = 'carteira.editar';

describe('0118 carteira.editar no Supervisor e no Gerente (estático)', () => {
  it('nome e as 2 linhas do modelo v2', () => {
    const m = migracoes.find((x) => x.versao === '0118')!;
    expect(m.nome).toBe('core_carteira_editar_supervisor_gerente');
    expect(m.up).toContain("('supervisor', 'supervisor')");
    expect(m.up).toContain("('gerente', 'gerente')");
    expect(m.up).toContain("'carteira.editar'");
  });
});

describe.skipIf(semBanco())('0118 na fixture dois-tenants (ROLLBACK)', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  it('modelos v2: carteira.editar em supervisor, gerente, analista e admin; perfis de fábrica de A com a concessão', async () => {
    await emTransacao(admin, null, async () => {
      const r = await admin.query<{ modelo: string }>(
        'select modelo from plataforma.modelo_permissao where versao = 2 and chave = $1 and deleted_at is null and nivel is null and alvos is null order by modelo',
        [CHAVE],
      );
      expect(r.rows.map((x) => x.modelo)).toEqual(['admin', 'analista', 'gerente', 'supervisor']);
      for (const base of ['supervisor', 'gerente']) {
        expect(await concessoesDoPerfil(admin, idPerfilFabrica(A.tenantId, base)), base).toHaveProperty([CHAVE]);
      }
      for (const base of ['vendedor', 'promotor', 'assistente']) {
        expect(await concessoesDoPerfil(admin, idPerfilFabrica(A.tenantId, base)), base).not.toHaveProperty([CHAVE]);
      }
    });
  });
});

describe.skipIf(semBanco())('0118 up/down/up com dados de antes (banco efêmero)', () => {
  let b: BancoDeTeste;
  const T1 = 'cccccccc-0118-4000-8000-000000000101'; // 'concessao'
  const T2 = 'cccccccc-0118-4000-8000-000000000102'; // 'legado'
  const supX = 'cccccccc-0118-4000-8000-000000000201'; // T1, personalizado base supervisor
  const gerY = 'cccccccc-0118-4000-8000-000000000202'; // T2, personalizado base gerente
  const anterior = migracoes[migracoes.findIndex((m) => m.versao === '0118') - 1]!.versao;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('fábrica ganha; mexido pelo cliente e personalizado ficam; legado coerente; down volta; up de novo = mesmas linhas', async () => {
    await comAdmin(b.nome, async (c) => {
      const q = async <R extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await c.query<R>(sql, params)).rows;
      const tem = async (perfil: string) => CHAVE in (await concessoesDoPerfil(c, perfil));
      await migrarUp(c, { ate: anterior });
      await c.query('begin');
      await q("insert into plataforma.tenant (id, codigo, nome) values ($1, 't118a', 'Concessão 118')", [T1]);
      await q("insert into plataforma.tenant (id, codigo, nome) values ($1, 't118b', 'Legado 118')", [T2]);
      await q("update plataforma.catalogo_aplicado set leitura = 'legado' where tenant_id = $1", [T2]);
      await q("insert into plataforma.perfil (id, tenant_id, codigo, nome, base, cargo) values ($1, $2, 'supervisor_x', 'Supervisor X', 'supervisor', 'supervisor')", [supX, T1]);
      await q("insert into plataforma.perfil (id, tenant_id, codigo, nome, base, cargo) values ($1, $2, 'gerente_y', 'Gerente Y', 'gerente', 'gerente')", [gerY, T2]);
      // T1: o cliente deu e tirou carteira.editar do Supervisor de fábrica (decisão dele: fica sem)
      await q('insert into plataforma.perfil_concessao (tenant_id, perfil_id, chave, deleted_at) values ($1, $2, $3, now())', [T1, idPerfilFabrica(T1, 'supervisor'), CHAVE]);
      await c.query('commit');
      expect(await q('select tenant_id, leitura from plataforma.catalogo_aplicado where tenant_id = any($1::uuid[]) order by tenant_id', [[T1, T2]]))
        .toEqual([{ tenant_id: T1, leitura: 'concessao' }, { tenant_id: T2, leitura: 'legado' }]);
      const perfis = [idPerfilFabrica(T1, 'supervisor'), idPerfilFabrica(T1, 'gerente'), supX, idPerfilFabrica(T2, 'supervisor'), idPerfilFabrica(T2, 'gerente'), gerY];
      const antes = await Promise.all(perfis.map((p) => concessoesDoPerfil(c, p)));
      for (const p of perfis) expect(await tem(p)).toBe(false);

      expect((await migrarUp(c, { ate: '0118' })).aplicadas).toContain('0118_core_carteira_editar_supervisor_gerente');
      expect(await q('select count(*)::int as n from plataforma.modelo_permissao where versao = 2 and deleted_at is null')).toEqual([{ n: 440 }]);
      expect(await tem(idPerfilFabrica(T1, 'supervisor'))).toBe(false); // mexido pelo cliente
      expect(await tem(idPerfilFabrica(T1, 'gerente'))).toBe(true);
      expect(await tem(supX)).toBe(false); // personalizado
      expect(await tem(idPerfilFabrica(T2, 'supervisor'))).toBe(true);
      expect(await tem(idPerfilFabrica(T2, 'gerente'))).toBe(true);
      expect(await tem(gerY)).toBe(false);
      expect(CHAVE in (await legadoDoPerfil(c, gerY, true))).toBe(false);
      expect(CHAVE in (await legadoDoPerfil(c, idPerfilFabrica(T2, 'gerente'), true))).toBe(true);
      expect(await q('select * from plataforma.conferir_perfis_sem_base($1)', [T2])).toEqual([]);
      // só a chave nova mudou
      const depois = await Promise.all(perfis.map((p) => concessoesDoPerfil(c, p)));
      depois.forEach((d, i) => {
        const { [CHAVE]: _x, ...resto } = d;
        expect(resto, perfis[i]).toEqual(antes[i]);
      });
      const primeira = await q('select id, perfil_id, chave, deleted_at is null as viva from plataforma.perfil_concessao where tenant_id = any($1::uuid[]) and chave = $2 order by id', [[T1, T2], CHAVE]);

      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual(['0118_core_carteira_editar_supervisor_gerente']);
      expect(await q('select count(*)::int as n from plataforma.modelo_permissao where versao = 2 and deleted_at is null')).toEqual([{ n: 438 }]);
      expect(await Promise.all(perfis.map((p) => concessoesDoPerfil(c, p)))).toEqual(antes);
      expect(await q('select count(*)::int as n from plataforma.perfil_permissao where perfil_id = $1 and deleted_at is null', [gerY])).toEqual([{ n: 0 }]);
      expect(await q('select * from plataforma.conferir_perfis_sem_base($1)', [T2])).toEqual([]);

      expect((await migrarUp(c, { ate: '0118' })).aplicadas).toEqual(['0118_core_carteira_editar_supervisor_gerente']);
      expect(await q('select id, perfil_id, chave, deleted_at is null as viva from plataforma.perfil_concessao where tenant_id = any($1::uuid[]) and chave = $2 order by id', [[T1, T2], CHAVE])).toEqual(primeira);
      expect(await Promise.all(perfis.map((p) => concessoesDoPerfil(c, p)))).toEqual(depois);
    });
  });
});
