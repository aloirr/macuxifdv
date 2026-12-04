/**
 * 0122 — Perfis da plataforma no Macuxi FDV (P1, P1P2-SIM aprovado 03/12/2026; prints 01..03, 07):
 * - coluna `perfil_plataforma` em `plataforma.super_admin` ('superadmin' | 'administrador' | 'consulta_equipe');
 * - tabela `plataforma.super_admin_perfil_permissao` (RLS forçado, só por função, seed dos 48 pares, trava D3);
 * - funções `sa_perfil_da_sessao`, `sa_perfis_ler` e `sa_perfis_editar` (SECURITY DEFINER, só `macuxi_portal`);
 * - `down` idempotente devolve exatamente o catálogo da 0121.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { FUNCOES_SA_0122, FUNCOES_SA_ATUAIS } from './funcoes-sa';
import { comoPapel, emTransacao, erroDe, HASH_TESTE, retratoDoCatalogo, travarCriarSuperAdmin } from './util';

const migracoes = lerMigracoes();
const m122 = migracoes.find((m) => m.versao === '0122')!;
const anterior = migracoes[migracoes.indexOf(m122) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m122.up);
const down = semComentarios(m122.down);
const nome = (f: string) => f.slice(0, f.indexOf('('));

describe('0122 Perfis da plataforma (estático)', () => {
  it('nome e posição: 0122_plataforma_perfis logo após 0121', () => {
    expect(`${m122.versao}_${m122.nome}`).toBe('0122_plataforma_perfis');
    expect(anterior).toBe('0121');
  });

  it('as 3 funções são SECURITY DEFINER, pg_temp por último, revoke público/app/worker e EXECUTE só ao macuxi_portal', () => {
    expect(FUNCOES_SA_0122.map(nome)).toEqual([
      'plataforma.sa_perfil_da_sessao',
      'plataforma.sa_perfis_ler',
      'plataforma.sa_perfis_editar',
    ]);
    expect(FUNCOES_SA_ATUAIS).toEqual(expect.arrayContaining([...FUNCOES_SA_0122]));
    for (const f of FUNCOES_SA_0122) {
      expect(up).toContain(`create function ${nome(f)}(`);
      expect(up).toContain(`revoke all on function ${f} from public, macuxi_app, macuxi_worker;`);
      expect(up).toContain(`grant execute on function ${f} to macuxi_portal;`);
      expect(down).toContain(`drop function if exists ${f};`);
    }
    expect(up).toMatch(/set search_path = pg_catalog, plataforma, pg_temp/);
    expect(down).not.toMatch(/\b(create|grant|insert|update|delete)\b/i);
  });
});

describe.skipIf(semBanco())('0122 up/down idempotentes (banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('up -> down -> down -> up preserva exatamente o catálogo da 0121', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: anterior });
      const antes = await retratoDoCatalogo(c);

      expect((await migrarUp(c, { ate: '0122' })).aplicadas).toEqual(['0122_plataforma_perfis']);
      const depois = await retratoDoCatalogo(c);

      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual(['0122_plataforma_perfis']);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      await c.query(m122.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      await migrarUp(c, { ate: '0122' });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });
});

describe.skipIf(semBanco())('0122 execução real como macuxi_portal, trava D3 e proteção de papéis', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  it('Master lê e edita perfis com auditoria; Analista não acessa Perfis e D3 bloqueia usuarios_plataforma escrita', async () => {
    await emTransacao(admin, null, async () => {
      await travarCriarSuperAdmin(admin);
      const saMaster = (
        await admin.query<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [
          JSON.stringify({ acao: 'criar', email: 'master122@macuxi.test', nome: 'Master 122', senha_hash: HASH_TESTE }),
        ])
      ).rows[0]!.r.super_admin_id;

      const saAnalista = (
        await admin.query<{ id: string }>(
          `insert into plataforma.super_admin (email, nome, senha_hash, perfil_plataforma)
           values ('analista122@macuxi.test', 'Analista 122', $1, 'consulta_equipe')
           returning id`,
          [HASH_TESTE],
        )
      ).rows[0]!.id;

      const sidMaster = (
        await comoPapel<{ sessao_id: string }>(
          admin,
          'macuxi_portal',
          'select * from plataforma.sa_abrir_sessao_portal($1::jsonb)',
          [JSON.stringify({ tipo: 'super_admin', super_admin_id: saMaster })],
        )
      ).rows[0]!.sessao_id;

      const sidAnalista = (
        await comoPapel<{ sessao_id: string }>(
          admin,
          'macuxi_portal',
          'select * from plataforma.sa_abrir_sessao_portal($1::jsonb)',
          [JSON.stringify({ tipo: 'super_admin', super_admin_id: saAnalista })],
        )
      ).rows[0]!.sessao_id;

      // app e worker não acessam diretamente a tabela nem as funções (42501)
      for (const papel of ['macuxi_app', 'macuxi_worker'] as const) {
        const eTab = await erroDe(comoPapel(admin, papel, 'select count(*) from plataforma.super_admin_perfil_permissao'));
        expect(eTab?.code, `${papel} tabela`).toBe('42501');
        const eFn = await erroDe(comoPapel(admin, papel, 'select plataforma.sa_perfis_ler($1)', [sidMaster]));
        expect(eFn?.code, `${papel} funcao`).toBe('42501');
      }

      // Sessão inválida → 28000
      const eInv = await erroDe(
        comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_perfis_ler($1)', ['00000000-0000-4000-8000-000000000000']),
      );
      expect(eInv?.code).toBe('28000');

      // Analista vê o próprio perfil na sessão, mas não pode ler nem editar Perfis (42501)
      const sessAnalista = (
        await comoPapel<{ r: { perfil: string; matriz: Record<string, Record<string, boolean>> } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_perfil_da_sessao($1) as r',
          [sidAnalista],
        )
      ).rows[0]!.r;
      expect(sessAnalista.perfil).toBe('consulta_equipe');
      expect(sessAnalista.matriz.usuarios_plataforma?.criar).toBe(false);

      const eAnalistaLer = await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_perfis_ler($1)', [sidAnalista]));
      expect(eAnalistaLer?.code).toBe('42501');

      const eAnalistaEditar = await erroDe(
        comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_perfis_editar($1, $2, $3::jsonb)', [
          sidAnalista,
          'consulta_equipe',
          JSON.stringify({ empresas: { criar: true } }),
        ]),
      );
      expect(eAnalistaEditar?.code).toBe('42501');

      // p_perfil NULL ou 'superadmin' → 22023 (sem auditoria falsa)
      const eNull = await erroDe(
        comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_perfis_editar($1, null, $2::jsonb)', [
          sidMaster,
          JSON.stringify({ empresas: { criar: true } }),
        ]),
      );
      expect(eNull?.code).toBe('22023');

      const eSuper = await erroDe(
        comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_perfis_editar($1, $2, $3::jsonb)', [
          sidMaster,
          'superadmin',
          JSON.stringify({ empresas: { criar: false } }),
        ]),
      );
      expect(eSuper?.code).toBe('22023');

      // Master lê os 2 perfis editáveis e as contagens
      const lido = (
        await comoPapel<{ r: { contagens: Record<string, number>; perfis: { perfil: string; travados: string[] }[] } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_perfis_ler($1) as r',
          [sidMaster],
        )
      ).rows[0]!.r;
      expect(lido.perfis.map((p) => p.perfil)).toEqual(['administrador', 'consulta_equipe']);
      expect(lido.perfis[1]!.travados).toEqual([
        'usuarios_plataforma.criar',
        'usuarios_plataforma.editar',
        'usuarios_plataforma.inativar',
      ]);

      // Trava D3: nem o Master pode ligar usuarios_plataforma.criar no Analista (23514)
      const eD3 = await erroDe(
        comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_perfis_editar($1, $2, $3::jsonb)', [
          sidMaster,
          'consulta_equipe',
          JSON.stringify({ usuarios_plataforma: { criar: true } }),
        ]),
      );
      expect(eD3?.code).toBe('23514');

      // Master edita um par permitido e audita sa.perfil.editar; repetir mesmo valor (no-op) não duplica auditoria
      const editado = (
        await comoPapel<{ r: { perfil: string; permissoes: Record<string, Record<string, boolean>> } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_perfis_editar($1, $2, $3::jsonb) as r',
          [sidMaster, 'consulta_equipe', JSON.stringify({ empresas: { criar: true } })],
        )
      ).rows[0]!.r;
      expect(editado.permissoes.empresas?.criar).toBe(true);

      await comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_perfis_editar($1, $2, $3::jsonb)', [
        sidMaster,
        'consulta_equipe',
        JSON.stringify({ empresas: { criar: true } }),
      ]);

      const aud = await admin.query<{ acao: string }>(
        `select acao from plataforma.auditoria_plataforma where acao = 'sa.perfil.editar' and super_admin_id = $1`,
        [saMaster],
      );
      expect(aud.rowCount).toBe(1);
    });
  });
});
