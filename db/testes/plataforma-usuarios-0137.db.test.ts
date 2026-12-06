/**
 * 0136 (T-0119 — índices de busca/estoque sem extensão de superusuário) e
 * 0137 (T-0161 — gestão de operadores da plataforma em /config/usuarios):
 * - up/down idempotentes preservam o catálogo anterior;
 * - 5 funções sa_* da 0137 executáveis só por macuxi_portal, respeitando matriz, hierarquia,
 *   revogação de sessões ao trocar e-mail/inativar/redefinir senha e auditoria.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { FUNCOES_SA_0137, FUNCOES_SA_ATUAIS } from './funcoes-sa';
import { comoPapel, emTransacao, erroDe, HASH_TESTE, retratoDoCatalogo, travarCriarSuperAdmin } from './util';

const migracoes = lerMigracoes();
const m136 = migracoes.find((m) => m.versao === '0136')!;
const m137 = migracoes.find((m) => m.versao === '0137')!;
const anterior136 = migracoes[migracoes.indexOf(m136) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up136 = semComentarios(m136.up);
const up137 = semComentarios(m137.up);
const down137 = semComentarios(m137.down);
const nome = (f: string) => f.slice(0, f.indexOf('('));

describe('0136 + 0137 (estático)', () => {
  it('0136 cria índices de busca e estoque sem exigir CREATE EXTENSION (compatível com DBaaS sem superusuário)', () => {
    expect(`${m136.versao}_${m136.nome}`).toBe('0136_catalogo_busca_indice');
    expect(anterior136).toBe('0135');
    expect(up136).not.toMatch(/create\s+extension/i);
    expect(up136).toContain('estoque_saldo_positivo_ix');
    expect(up136).toContain('produto_busca_fts_simple_gin_ix');
    expect(up136).toContain('produto_busca_sku_prefix_ix');
  });

  it('0137 define as 5 funções SECURITY DEFINER só para macuxi_portal', () => {
    expect(`${m137.versao}_${m137.nome}`).toBe('0137_plataforma_usuarios');
    expect(FUNCOES_SA_ATUAIS).toEqual(expect.arrayContaining([...FUNCOES_SA_0137]));
    for (const f of FUNCOES_SA_0137) {
      expect(up137).toContain(`create function ${nome(f)}(`);
      expect(up137).toContain(`revoke all on function ${f} from public, macuxi_app, macuxi_worker;`);
      expect(up137).toContain(`grant execute on function ${f} to macuxi_portal;`);
      expect(down137).toContain(`drop function if exists ${f};`);
    }
    expect(up137).toMatch(/set search_path = pg_catalog, plataforma, pg_temp/);
    expect(down137).not.toMatch(/\b(create|grant|insert|update|delete)\b/i);
  });
});

describe.skipIf(semBanco())('0136 + 0137 up/down idempotentes (banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('0136 e 0137: up -> down -> down -> up preserva exatamente o catálogo da 0135', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: anterior136 });
      const antes = await retratoDoCatalogo(c);

      expect((await migrarUp(c, { ate: '0137' })).aplicadas).toEqual([
        '0136_catalogo_busca_indice',
        '0137_plataforma_usuarios',
      ]);
      const depois = await retratoDoCatalogo(c);

      expect((await migrarDown(c, { passos: 2 })).aplicadas).toEqual([
        '0137_plataforma_usuarios',
        '0136_catalogo_busca_indice',
      ]);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      await c.query(m137.down);
      await c.query(m136.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      await migrarUp(c, { ate: '0137' });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });
});

describe.skipIf(semBanco())('0137 execução real como macuxi_portal (T-0161)', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  it('Master cria, lista, edita, altera situação e redefine senha; hierarquia e D3 bloqueiam abusos', async () => {
    await emTransacao(admin, null, async () => {
      await travarCriarSuperAdmin(admin);
      const saMaster = (
        await admin.query<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [
          JSON.stringify({ acao: 'criar', email: 'master137@macuxi.test', nome: 'Master 137', senha_hash: HASH_TESTE }),
        ])
      ).rows[0]!.r.super_admin_id;

      const sidMaster = (
        await comoPapel<{ sessao_id: string }>(
          admin,
          'macuxi_portal',
          'select * from plataforma.sa_abrir_sessao_portal($1::jsonb)',
          [JSON.stringify({ tipo: 'super_admin', super_admin_id: saMaster })],
        )
      ).rows[0]!.sessao_id;

      // app e worker bloqueados (42501)
      for (const papel of ['macuxi_app', 'macuxi_worker'] as const) {
        const eFn = await erroDe(comoPapel(admin, papel, 'select plataforma.sa_usuarios_listar($1)', [sidMaster]));
        expect(eFn?.code, papel).toBe('42501');
      }

      // Master cria um Administrador e um Analista
      const criadoAdm = (
        await comoPapel<{ r: { id: string; perfil: string; email: string; ativo: boolean } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_usuario_criar($1, $2, $3, $4, $5) as r',
          [sidMaster, 'Beto Admin', '  Beto.Admin@Macuxi.Test ', 'administrador', HASH_TESTE],
        )
      ).rows[0]!.r;
      expect(criadoAdm).toMatchObject({ perfil: 'administrador', email: 'beto.admin@macuxi.test', ativo: true });

      const criadoAna = (
        await comoPapel<{ r: { id: string; perfil: string; email: string } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_usuario_criar($1, $2, $3, $4, $5) as r',
          [sidMaster, 'Caio Analista', 'caio.ana@macuxi.test', 'consulta_equipe', HASH_TESTE],
        )
      ).rows[0]!.r;
      expect(criadoAna.perfil).toBe('consulta_equipe');

      // Não permite criar Master pelo painel (22023)
      const eMaster = await erroDe(
        comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_usuario_criar($1, $2, $3, $4, $5)', [
          sidMaster,
          'Outro Master',
          'outro@macuxi.test',
          'superadmin',
          HASH_TESTE,
        ]),
      );
      expect(eMaster?.code).toBe('22023');

      // Abre sessões para Admin e Analista
      const sidAdm = (
        await comoPapel<{ sessao_id: string }>(
          admin,
          'macuxi_portal',
          'select * from plataforma.sa_abrir_sessao_portal($1::jsonb)',
          [JSON.stringify({ tipo: 'super_admin', super_admin_id: criadoAdm.id })],
        )
      ).rows[0]!.sessao_id;

      const sidAna = (
        await comoPapel<{ sessao_id: string }>(
          admin,
          'macuxi_portal',
          'select * from plataforma.sa_abrir_sessao_portal($1::jsonb)',
          [JSON.stringify({ tipo: 'super_admin', super_admin_id: criadoAna.id })],
        )
      ).rows[0]!.sessao_id;

      // Analista pode listar (ver=true), mas nunca criar/editar/inativar (42501)
      const listaAna = (
        await comoPapel<{ r: { usuarios: { id: string }[] } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_usuarios_listar($1) as r',
          [sidAna],
        )
      ).rows[0]!.r;
      expect(listaAna.usuarios.some((u) => u.id === saMaster)).toBe(true);
      expect((await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_usuario_criar($1, $2, $3, $4, $5)', [sidAna, 'X', 'x@macuxi.test', 'consulta_equipe', HASH_TESTE])))?.code).toBe('42501');

      // Administrador não pode editar o Master nem a si mesmo nem criar outro Administrador (42501)
      expect((await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_usuario_editar($1, $2, $3, $4, $5)', [sidAdm, saMaster, 'Tentativa', null, null])))?.code).toBe('42501');
      expect((await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_usuario_editar($1, $2, $3, $4, $5)', [sidAdm, criadoAdm.id, 'Tentativa', null, null])))?.code).toBe('42501');
      expect((await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_usuario_criar($1, $2, $3, $4, $5)', [sidAdm, 'Outro Adm', 'adm2@macuxi.test', 'administrador', HASH_TESTE])))?.code).toBe('42501');

      // Administrador pode editar Analista (nome e e-mail) — troca de e-mail revoga sessão do Analista
      const editado = (
        await comoPapel<{ r: { nome: string; email: string } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_usuario_editar($1, $2, $3, $4, $5) as r',
          [sidAdm, criadoAna.id, 'Caio Editado', 'caio.novo@macuxi.test', 'consulta_equipe'],
        )
      ).rows[0]!.r;
      expect(editado).toMatchObject({ nome: 'Caio Editado', email: 'caio.novo@macuxi.test' });
      expect((await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_usuarios_listar($1)', [sidAna])))?.code).toBe('28000');

      // Master inativa e reativa o Administrador (inativar revoga sessão ativa)
      const inat = (
        await comoPapel<{ r: { ativo: boolean } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_usuario_situacao($1, $2, $3) as r',
          [sidMaster, criadoAdm.id, false],
        )
      ).rows[0]!.r;
      expect(inat.ativo).toBe(false);
      expect((await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_usuarios_listar($1)', [sidAdm])))?.code).toBe('28000');

      const reat = (
        await comoPapel<{ r: { ativo: boolean } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_usuario_situacao($1, $2, $3) as r',
          [sidMaster, criadoAdm.id, true],
        )
      ).rows[0]!.r;
      expect(reat.ativo).toBe(true);

      // Master redefine senha do Analista
      const red = (
        await comoPapel<{ r: { ok: boolean; id: string } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_usuario_redefinir_senha($1, $2, $3) as r',
          [sidMaster, criadoAna.id, HASH_TESTE],
        )
      ).rows[0]!.r;
      expect(red).toEqual({ ok: true, id: criadoAna.id });

      // Auditoria gravou todas as operações
      const aud = await admin.query<{ acao: string }>(
        `select acao from plataforma.auditoria_plataforma where acao like 'sa.usuario.%' and super_admin_id in ($1, $2) order by acao`,
        [saMaster, criadoAdm.id],
      );
      expect(aud.rows.map((x) => x.acao)).toEqual([
        'sa.usuario.criar',
        'sa.usuario.criar',
        'sa.usuario.editar',
        'sa.usuario.redefinir_senha',
        'sa.usuario.situacao',
        'sa.usuario.situacao',
      ]);
    });
  });
});
