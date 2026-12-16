/**
 * 0149 — recuperação unificada (tenant + super_admin), data_nascimento, email_recuperacao e conta permanente:
 * - up/down idempotentes preservam exatamente o catálogo da 0148;
 * - superadmin@macuxifdv.com.br marcado permanente e protegido contra desativação, soft-delete, delete físico e troca de e-mail;
 * - 7 funções sa_* da 0149 executáveis só por macuxi_portal (app/worker/PUBLIC = 42501);
 * - brute-force 5/15min (sa_recuperacao_registrar_falha), emissão e consumo de senha temporária do super_admin;
 * - LGPD: macuxi_leitura bloqueado (42501) em data_nascimento, email_recuperacao, recuperacao_falhas e recuperacao_bloqueado_ate.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { FUNCOES_SA_0149, FUNCOES_SA_ATUAIS } from './funcoes-sa';
import { comoPapel, emTransacao, erroDe, HASH_TESTE, retratoDoCatalogo, travarCriarSuperAdmin } from './util';

const HASH_TEMP = '$argon2id$v=19$m=19456,t=2,p=1$dGVtcHRlc3RlMTQ5MTQ5$aGFzaHRlbXB0ZXN0ZTE0OTE0OTE0OTE0OTE0OTE0OQ';
const HASH_NOVA = '$argon2id$v=19$m=19456,t=2,p=1$bm92YXNlbmhhMTQ5MTQ5$aGFzaG5vdmFzZW5oYTE0OTE0OTE0OTE0OTE0OTE0OQ';

const migracoes = lerMigracoes();
const m149 = migracoes.find((m) => m.versao === '0149')!;
const anterior = migracoes[migracoes.indexOf(m149) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up149 = semComentarios(m149.up);
const down149 = semComentarios(m149.down);

describe('0149 recuperação unificada e conta permanente (estático)', () => {
  it('posição, nomes e privilégios mínimos (só macuxi_portal)', () => {
    expect(`${m149.versao}_${m149.nome}`).toBe('0149_recuperacao_unificada_superadmin_data_nascimento');
    expect(anterior).toBe('0148');
    expect(FUNCOES_SA_ATUAIS).toEqual(expect.arrayContaining([...FUNCOES_SA_0149]));
    expect(up149).not.toMatch(/grant\s+select[^;]*macuxi_leitura/i);
    expect(up149).not.toMatch(/tenant_por_email/i);
    expect(down149).toContain('drop function if exists plataforma.sa_recuperacao_consultar(text);');
  });
});

describe.skipIf(semBanco())('0149 up/down idempotentes (banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('up -> down -> down -> up preserva exatamente o catálogo da 0148', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: anterior });
      const antes = await retratoDoCatalogo(c);

      expect((await migrarUp(c, { ate: '0149' })).aplicadas).toEqual(['0149_recuperacao_unificada_superadmin_data_nascimento']);
      const depois = await retratoDoCatalogo(c);

      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual(['0149_recuperacao_unificada_superadmin_data_nascimento']);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      await c.query(m149.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      await migrarUp(c, { ate: '0149' });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });
});

describe.skipIf(semBanco())('0149 execução real (banco migrado)', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  it('superadmin@macuxifdv.com.br nasce permanente e não pode ser desativado, apagado ou ter e-mail alterado', async () => {
    await emTransacao(admin, null, async () => {
      await travarCriarSuperAdmin(admin);
      const perm = (
        await admin.query<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [
          JSON.stringify({ acao: 'criar', email: 'superadmin@macuxifdv.com.br', nome: 'Super Admin Principal', senha_hash: HASH_TESTE }),
        ])
      ).rows[0]!.r.super_admin_id;
      await admin.query('select plataforma.criar_super_admin($1::jsonb)', [
        JSON.stringify({ acao: 'criar', email: 'secundario149@macuxi.test', nome: 'Secundário 149', senha_hash: HASH_TESTE }),
      ]);

      const check = await admin.query<{ permanente: boolean }>('select permanente from plataforma.super_admin where id = $1', [perm]);
      expect(check.rows[0]?.permanente).toBe(true);

      // criar_super_admin recusa desativar conta permanente (42501)
      await admin.query('savepoint sp_desativar');
      const errDesativar = await erroDe(
        admin.query('select plataforma.criar_super_admin($1::jsonb)', [
          JSON.stringify({ acao: 'desativar', email: 'superadmin@macuxifdv.com.br' }),
        ]),
      );
      await admin.query('rollback to savepoint sp_desativar');
      expect(errDesativar?.code).toBe('42501');

      // Gatilho bloqueia desativar, soft-delete, trocar e-mail, desmarcar permanente e DELETE físico
      for (const sql of [
        'update plataforma.super_admin set ativo = false where id = $1',
        'update plataforma.super_admin set deleted_at = now() where id = $1',
        "update plataforma.super_admin set email = 'outro@macuxi.test' where id = $1",
        'update plataforma.super_admin set permanente = false where id = $1',
        'delete from plataforma.super_admin where id = $1',
      ]) {
        await admin.query('savepoint sp_perm');
        const err = await erroDe(admin.query(sql, [perm]));
        await admin.query('rollback to savepoint sp_perm');
        expect(err?.code, sql).toBe('42501');
      }
    });
  });

  it('fluxo de recuperação unificada do super_admin: consultar, brute-force 5/15min, emitir temporária, login e troca', async () => {
    await emTransacao(admin, null, async () => {
      await travarCriarSuperAdmin(admin);
      const saId = (
        await admin.query<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [
          JSON.stringify({ acao: 'criar', email: 'recupera149@macuxi.test', nome: 'Operador Recupera', senha_hash: HASH_TESTE }),
        ])
      ).rows[0]!.r.super_admin_id;

      await admin.query("update plataforma.super_admin set data_nascimento = '1988-04-20' where id = $1", [saId]);

      // app e worker bloqueados (42501)
      for (const papel of ['macuxi_app', 'macuxi_worker'] as const) {
        expect((await erroDe(comoPapel(admin, papel, 'select * from plataforma.sa_recuperacao_consultar($1)', ['recupera149@macuxi.test'])))?.code, papel).toBe('42501');
      }

      const consulta1 = (
        await comoPapel<{ id: string; data_nascimento: string | null; email_recuperacao: string | null; recuperacao_falhas: number }>(
          admin,
          'macuxi_portal',
          'select * from plataforma.sa_recuperacao_consultar($1)',
          ['recupera149@macuxi.test'],
        )
      ).rows[0]!;
      expect(consulta1.id).toBe(saId);
      expect(consulta1.email_recuperacao).toBeNull();
      expect(consulta1.data_nascimento).toBe('1988-04-20');

      // 5 falhas seguidas bloqueiam por 15 min
      for (let i = 1; i <= 4; i++) {
        const f = (await comoPapel<{ falhas: number; bloqueado_ate: Date | null }>(admin, 'macuxi_portal', 'select * from plataforma.sa_recuperacao_registrar_falha($1)', [saId])).rows[0]!;
        expect(f.falhas).toBe(i);
        expect(f.bloqueado_ate).toBeNull();
      }
      const f5 = (await comoPapel<{ falhas: number; bloqueado_ate: Date | null }>(admin, 'macuxi_portal', 'select * from plataforma.sa_recuperacao_registrar_falha($1)', [saId])).rows[0]!;
      expect(f5.falhas).toBe(0);
      expect(f5.bloqueado_ate).not.toBeNull();

      // Enquanto bloqueado, sa_recuperacao_emitir_temporaria devolve false (TOCTOU)
      const expira = new Date(Date.now() + 72 * 3600 * 1000);
      const emitidaBloq = (
        await comoPapel<{ r: boolean }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_recuperacao_emitir_temporaria($1, $2, $3, $4) as r',
          [saId, HASH_TEMP, expira, 'pessoal149@exemplo.test'],
        )
      ).rows[0]!.r;
      expect(emitidaBloq).toBe(false);

      // Após expirar o bloqueio, abrir sessão prévia e emitir temporária com sucesso
      await admin.query("update plataforma.super_admin set recuperacao_bloqueado_ate = now() - interval '1 minute' where id = $1", [saId]);
      const sid = (
        await comoPapel<{ sessao_id: string }>(admin, 'macuxi_portal', 'select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [
          JSON.stringify({ tipo: 'super_admin', super_admin_id: saId }),
        ])
      ).rows[0]!.sessao_id;

      const emitida = (
        await comoPapel<{ r: boolean }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_recuperacao_emitir_temporaria($1, $2, $3, $4) as r',
          [saId, HASH_TEMP, expira, 'pessoal149@exemplo.test'],
        )
      ).rows[0]!.r;
      expect(emitida).toBe(true);

      // Dentro da janela de 15 min, nova emissão devolve false
      const emitidaJanela = (
        await comoPapel<{ r: boolean }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_recuperacao_emitir_temporaria($1, $2, $3, $4) as r',
          [saId, HASH_TEMP, expira, null],
        )
      ).rows[0]!.r;
      expect(emitidaJanela).toBe(false);

      // Mesmo após 15 min, não permite sobrescrever email_recuperacao já cadastrado
      await admin.query("update plataforma.super_admin set senha_temporaria_criada_em = now() - interval '20 minutes' where id = $1", [saId]);
      const sobrescreveu = (
        await comoPapel<{ r: boolean }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_recuperacao_emitir_temporaria($1, $2, $3, $4) as r',
          [saId, HASH_TEMP, expira, 'outro149@exemplo.test'],
        )
      ).rows[0]!.r;
      expect(sobrescreveu).toBe(false);

      // Conferir consulta da temporária para login
      const tempLogin = (
        await comoPapel<{ conta_id: string; senha_temporaria_hash: string | null; senha_temporaria_expira_em: Date | null }>(
          admin,
          'macuxi_portal',
          'select * from plataforma.sa_super_admin_temporaria_para_login($1)',
          ['recupera149@macuxi.test'],
        )
      ).rows[0]!;
      expect(tempLogin.conta_id).toBe(saId);
      expect(tempLogin.senha_temporaria_hash).toBe(HASH_TEMP);
      expect(tempLogin.senha_temporaria_expira_em).not.toBeNull();

      // Consumir temporária e trocar senha
      const trocou = (
        await comoPapel<{ r: boolean }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_consumir_temporaria_e_trocar_senha($1, $2) as r',
          [saId, HASH_NOVA],
        )
      ).rows[0]!.r;
      expect(trocou).toBe(true);

      // Temporária limpa e sessão antiga revogada
      const apos = (
        await comoPapel<{ senha_temporaria_hash: string | null }>(
          admin,
          'macuxi_portal',
          'select * from plataforma.sa_super_admin_temporaria_para_login($1)',
          ['recupera149@macuxi.test'],
        )
      ).rows[0]!;
      expect(apos.senha_temporaria_hash).toBeNull();
      const sessao = await comoPapel(admin, 'macuxi_portal', 'select * from plataforma.sa_sessao_valida($1)', [sid]);
      expect(sessao.rows).toEqual([]);

      // Entrar com senha definitiva (sa_abrir_sessao_portal) descarta eventual temporária pendente
      const emitida2 = (
        await comoPapel<{ r: boolean }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_recuperacao_emitir_temporaria($1, $2, $3, $4) as r',
          [saId, HASH_TEMP, expira, null],
        )
      ).rows[0]!.r;
      expect(emitida2).toBe(true);
      await comoPapel(admin, 'macuxi_portal', 'select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [
        JSON.stringify({ tipo: 'super_admin', super_admin_id: saId }),
      ]);
      const aposLoginDefinitivo = (
        await comoPapel<{ senha_temporaria_hash: string | null }>(
          admin,
          'macuxi_portal',
          'select * from plataforma.sa_super_admin_temporaria_para_login($1)',
          ['recupera149@macuxi.test'],
        )
      ).rows[0]!;
      expect(aposLoginDefinitivo.senha_temporaria_hash).toBeNull();
    });
  });

  it('sa_usuario_criar/editar/listar expõem data_nascimento, email_recuperacao e permanente e recusam datas inválidas', async () => {
    await emTransacao(admin, null, async () => {
      await travarCriarSuperAdmin(admin);
      const saMaster = (
        await admin.query<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [
          JSON.stringify({ acao: 'criar', email: 'superadmin@macuxifdv.com.br', nome: 'Master 149', senha_hash: HASH_TESTE }),
        ])
      ).rows[0]!.r.super_admin_id;
      const sid = (
        await comoPapel<{ sessao_id: string }>(admin, 'macuxi_portal', 'select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [
          JSON.stringify({ tipo: 'super_admin', super_admin_id: saMaster }),
        ])
      ).rows[0]!.sessao_id;

      // Datas fora da faixa 1900-01-01..current_date são recusadas com 22023
      for (const dataRuim of ['1899-12-31', '2099-01-01']) {
        await admin.query('savepoint sp_data_criar');
        const err = await erroDe(
          comoPapel(
            admin,
            'macuxi_portal',
            'select plataforma.sa_usuario_criar($1, $2, $3, $4, $5, $6, $7) as r',
            [sid, 'Data Ruim', 'dataruim@macuxi.test', 'consulta_equipe', HASH_TESTE, dataRuim, null],
          ),
        );
        await admin.query('rollback to savepoint sp_data_criar');
        expect(err?.code, dataRuim).toBe('22023');
      }

      const criado = (
        await comoPapel<{ r: { id: string; data_nascimento: string | null; email_recuperacao: string | null; permanente: boolean } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_usuario_criar($1, $2, $3, $4, $5, $6, $7) as r',
          [sid, 'Analista 149', 'analista149@macuxi.test', 'consulta_equipe', HASH_TESTE, '1992-07-11', 'analista.rec@exemplo.test'],
        )
      ).rows[0]!.r;
      expect(criado).toMatchObject({ data_nascimento: '1992-07-11', email_recuperacao: 'analista.rec@exemplo.test', permanente: false });

      await admin.query('savepoint sp_data_editar');
      const errEditar = await erroDe(
        comoPapel(
          admin,
          'macuxi_portal',
          'select plataforma.sa_usuario_editar($1, $2, $3, $4, $5, $6, $7, $8, $9) as r',
          [sid, criado.id, null, null, null, '2099-01-01', null, true, false],
        ),
      );
      await admin.query('rollback to savepoint sp_data_editar');
      expect(errEditar?.code).toBe('22023');

      const editado = (
        await comoPapel<{ r: { data_nascimento: string | null; email_recuperacao: string | null } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_usuario_editar($1, $2, $3, $4, $5, $6, $7, $8, $9) as r',
          [sid, criado.id, null, null, null, '1993-08-12', null, true, true],
        )
      ).rows[0]!.r;
      expect(editado).toMatchObject({ data_nascimento: '1993-08-12', email_recuperacao: null });

      const lista = (
        await comoPapel<{ r: { usuarios: { id: string; permanente: boolean; data_nascimento: string | null }[] } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_usuarios_listar($1) as r',
          [sid],
        )
      ).rows[0]!.r;
      expect(lista.usuarios.find((u) => u.id === saMaster)?.permanente).toBe(true);
      expect(lista.usuarios.find((u) => u.id === criado.id)?.data_nascimento).toBe('1993-08-12');
    });
  });

  it('LGPD: macuxi_leitura bloqueado (42501) em data_nascimento, email_recuperacao, recuperacao_falhas e recuperacao_bloqueado_ate', async () => {
    for (const col of ['data_nascimento', 'email_recuperacao', 'recuperacao_falhas', 'recuperacao_bloqueado_ate']) {
      const priv = await admin.query<{ ok: boolean }>(
        "select has_column_privilege('macuxi_leitura', 'core.usuario', $1, 'SELECT') as ok",
        [col],
      );
      expect(priv.rows[0]?.ok, col).toBe(false);
    }
    await emTransacao(admin, null, async () => {
      for (const col of ['data_nascimento', 'email_recuperacao', 'recuperacao_falhas', 'recuperacao_bloqueado_ate']) {
        const err = await erroDe(comoPapel(admin, 'macuxi_leitura', `select ${col} from core.usuario limit 1`, [], DOIS_TENANTS.A.tenantId));
        expect(err?.code, col).toBe('42501');
      }
    });
  });
});
