/**
 * 0121 — funções `sa_ultima_empresa_super_admin` e `sa_definir_ultima_empresa` (Paridade ERP ↔ FDV, PR1b).
 * O que o BANCO garante:
 * - ambas são SECURITY DEFINER, `set search_path = pg_catalog, plataforma, pg_temp`, `revoke` de `public, macuxi_app, macuxi_worker`,
 *   `grant execute ... to macuxi_portal`;
 * - só `macuxi_portal` executa; `macuxi_app` e `macuxi_worker` recebem 42501;
 * - sessão inválida/revogada = 28000; sessão de `admin_cliente` = 42501;
 * - `sa_definir_ultima_empresa` exige `p_empresa_id` não nulo (22023) e tenant existente ativo sem `deleted_at` (P0002),
 *   atualiza `plataforma.super_admin.ultima_empresa_id` e audita `sa.empresa.ultima`;
 * - `sa_ultima_empresa_super_admin` retorna `null` se `ultima_empresa_id` for nula ou se a empresa ficar inativa/apagada, e
 *   retorna o `uuid` quando ativa;
 * - `down` idempotente devolve exatamente o catálogo da 0120.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { FUNCOES_SA_0121, FUNCOES_SA_ATUAIS } from './funcoes-sa';
import { comoPapel, emTransacao, erroDe, erroNoSavepoint, HASH_TESTE, retratoDoCatalogo, travarCriarSuperAdmin } from './util';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const migracoes = lerMigracoes();
const m121 = migracoes.find((m) => m.versao === '0121')!;
const anterior = migracoes[migracoes.indexOf(m121) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m121.up);
const down = semComentarios(m121.down);
const nome = (f: string) => f.slice(0, f.indexOf('('));

describe('0121 funções sa_* de ultima_empresa_id (estático)', () => {
  it('nome e posição: 0121_sa_ultima_empresa_funcoes logo após 0120', () => {
    expect(`${m121.versao}_${m121.nome}`).toBe('0121_sa_ultima_empresa_funcoes');
    expect(anterior).toBe('0120');
  });

  it('as 2 funções são SECURITY DEFINER, pg_temp por último, revoke público/app/worker e EXECUTE só ao macuxi_portal', () => {
    expect(FUNCOES_SA_0121.map(nome)).toEqual([
      'plataforma.sa_ultima_empresa_super_admin',
      'plataforma.sa_definir_ultima_empresa',
    ]);
    expect(FUNCOES_SA_ATUAIS).toEqual(expect.arrayContaining([...FUNCOES_SA_0121]));
    for (const f of FUNCOES_SA_0121) {
      expect(up).toContain(`create function ${nome(f)}(`);
      expect(up).toContain(`revoke all on function ${f} from public, macuxi_app, macuxi_worker;`);
      expect(up).toContain(`grant execute on function ${f} to macuxi_portal;`);
      expect(down).toContain(`drop function if exists ${f};`);
    }
    expect(up).toMatch(/set search_path = pg_catalog, plataforma, pg_temp/);
    expect(down).not.toMatch(/\b(create|grant|insert|update|delete)\b/i);
  });
});

describe.skipIf(semBanco())('0121 up/down idempotentes (banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('up -> down -> down -> up preserva exatamente o catálogo da 0120', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: anterior });
      const antes = await retratoDoCatalogo(c);

      expect((await migrarUp(c, { ate: '0121' })).aplicadas).toEqual(['0121_sa_ultima_empresa_funcoes']);
      const depois = await retratoDoCatalogo(c);

      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual(['0121_sa_ultima_empresa_funcoes']);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      // Reaplicar down é idempotente
      await c.query(m121.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      await migrarUp(c, { ate: '0121' });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });
});

describe.skipIf(semBanco())('0121 execução real como macuxi_portal e proteção de papéis', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  it('lê, grava, audita e valida empresa ativa como macuxi_portal; recusa app, worker, sessão inválida e admin_cliente', async () => {
    await emTransacao(admin, null, async () => {
      await travarCriarSuperAdmin(admin);
      const sa = (
        await admin.query<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [
          JSON.stringify({ acao: 'criar', email: 'sa.0121@macuxi.exemplo', nome: 'Super Admin 0121', senha_hash: HASH_TESTE }),
        ])
      ).rows[0]!.r;

      const sidSa = (
        await comoPapel<{ sessao_id: string }>(
          admin,
          'macuxi_portal',
          'select * from plataforma.sa_abrir_sessao_portal($1::jsonb)',
          [JSON.stringify({ tipo: 'super_admin', super_admin_id: sa.super_admin_id })],
        )
      ).rows[0]!.sessao_id;

      const sidCli = (
        await comoPapel<{ sessao_id: string }>(
          admin,
          'macuxi_portal',
          'select * from plataforma.sa_abrir_sessao_portal($1::jsonb)',
          [JSON.stringify({ tipo: 'admin_cliente', empresas: [{ tenant_id: A.tenantId, usuario_id: A.usuarios.admin, sessao_versao: 0 }] })],
        )
      ).rows[0]!.sessao_id;

      // Inicialmente nula
      const inicial = await comoPapel<{ id: string | null }>(
        admin,
        'macuxi_portal',
        'select plataforma.sa_ultima_empresa_super_admin($1) as id',
        [sidSa],
      );
      expect(inicial.rows[0]!.id).toBeNull();

      // macuxi_app e macuxi_worker recebem 42501
      for (const papel of ['macuxi_app', 'macuxi_worker']) {
        const e1 = await erroDe(comoPapel(admin, papel, 'select plataforma.sa_ultima_empresa_super_admin($1)', [sidSa]));
        expect(e1?.code, `${papel} ler`).toBe('42501');
        const e2 = await erroDe(comoPapel(admin, papel, 'select plataforma.sa_definir_ultima_empresa($1, $2)', [sidSa, A.tenantId]));
        expect(e2?.code, `${papel} definir`).toBe('42501');
      }

      // Sessão inválida = 28000; admin_cliente = 42501
      const inv1 = await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_ultima_empresa_super_admin($1)', ['00000000-0000-4000-8000-000000000099']));
      expect(inv1?.code).toBe('28000');
      const inv2 = await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_definir_ultima_empresa($1, $2)', ['00000000-0000-4000-8000-000000000099', A.tenantId]));
      expect(inv2?.code).toBe('28000');

      const cli1 = await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_ultima_empresa_super_admin($1)', [sidCli]));
      expect(cli1?.code).toBe('42501');
      const cli2 = await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_definir_ultima_empresa($1, $2)', [sidCli, A.tenantId]));
      expect(cli2?.code).toBe('42501');

      // Empresa nula = 22023; empresa inexistente = P0002; empresa suspensa = P0002
      const nula = await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_definir_ultima_empresa($1, null)', [sidSa]));
      expect(nula?.code).toBe('22023');

      const inexistente = await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_definir_ultima_empresa($1, $2)', [sidSa, '00000000-0000-4000-8000-000000000000']));
      expect(inexistente?.code).toBe('P0002');

      await admin.query("update plataforma.tenant set status = 'suspenso' where id = $1", [B.tenantId]);
      const suspensa = await erroDe(comoPapel(admin, 'macuxi_portal', 'select plataforma.sa_definir_ultima_empresa($1, $2)', [sidSa, B.tenantId]));
      expect(suspensa?.code).toBe('P0002');

      // Gravação válida em A (ativa) + auditoria + leitura de volta
      const gravada = await comoPapel<{ id: string }>(
        admin,
        'macuxi_portal',
        'select plataforma.sa_definir_ultima_empresa($1, $2) as id',
        [sidSa, A.tenantId],
      );
      expect(gravada.rows[0]!.id).toBe(A.tenantId);

      const lida = await comoPapel<{ id: string | null }>(
        admin,
        'macuxi_portal',
        'select plataforma.sa_ultima_empresa_super_admin($1) as id',
        [sidSa],
      );
      expect(lida.rows[0]!.id).toBe(A.tenantId);

      const aud = await admin.query<{ acao: string; tenant_alvo_id: string | null }>(
        `select acao, tenant_alvo_id from plataforma.auditoria_plataforma
          where super_admin_id = $1 and acao = 'sa.empresa.ultima'`,
        [sa.super_admin_id],
      );
      expect(aud.rows).toEqual([{ acao: 'sa.empresa.ultima', tenant_alvo_id: A.tenantId }]);

      // Se a empresa gravada passar a suspenso, sa_ultima_empresa_super_admin devolve null
      await admin.query("update plataforma.tenant set status = 'suspenso' where id = $1", [A.tenantId]);
      const aposSuspender = await comoPapel<{ id: string | null }>(
        admin,
        'macuxi_portal',
        'select plataforma.sa_ultima_empresa_super_admin($1) as id',
        [sidSa],
      );
      expect(aposSuspender.rows[0]!.id).toBeNull();

      // macuxi_portal continua sem SELECT direto na tabela (42501)
      const direto = await erroNoSavepoint(admin, 'select 1 from plataforma.super_admin limit 1');
      expect(direto).toBeNull();
      const portalDireto = await erroDe(comoPapel(admin, 'macuxi_portal', 'select ultima_empresa_id from plataforma.super_admin limit 1'));
      expect(portalDireto?.code).toBe('42501');
    });
  });
});
