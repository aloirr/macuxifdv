import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { criarControladorDbctl } from './producao/dbctl-servidor.mjs';

const raiz = mkdtempSync(path.join(tmpdir(), 'macuxi-fdv-dbctl-preparo-copia-'));
after(() => rmSync(raiz, { recursive: true, force: true }));

const SENHA_ADMIN_DESTINO = 'AdminDestino#Segura2026!';
const SENHA_ADMIN_ORIGEM = 'AdminOrigem#Segura2026!';
const CA_PEM = '-----BEGIN CERTIFICATE-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A\n-----END CERTIFICATE-----';

const DESTINO = {
  host: '10.42.0.55',
  porta: 5432,
  banco: 'macuxi_novo',
  volume_gib: 100,
  admin_usuario: 'pgadmin_dest',
  admin_senha: SENHA_ADMIN_DESTINO,
  ca_pem: CA_PEM,
};

function criarErroExec(mensagem, extra = {}) {
  const err = new Error(mensagem);
  if (extra.stderr !== undefined) err.stderr = extra.stderr;
  if (extra.code !== undefined) err.code = extra.code;
  if (extra.killed !== undefined) err.killed = extra.killed;
  return err;
}

function prepararDirApp(dirBase, { incluirSenhasVm = true } = {}) {
  const dirApp = path.join(dirBase, 'opt-macuxi');
  mkdirSync(path.join(dirApp, 'certs'), { recursive: true });
  writeFileSync(
    path.join(dirApp, 'banco.env'),
    'MACUXI_PG_HOST=172.18.3.212\nMACUXI_PG_PORTA=5432\nMACUXI_PG_BANCO=macuxi\n',
    { mode: 0o600 },
  );
  writeFileSync(
    path.join(dirApp, 'admin.env'),
    `MACUXI_PG_ADMIN_USUARIO=pgadmin_orig\nMACUXI_PG_ADMIN_SENHA=${SENHA_ADMIN_ORIGEM}\n`,
    { mode: 0o600 },
  );
  writeFileSync(
    path.join(dirApp, 'imagens.env'),
    'MACUXI_VERSAO=v1.0.66\nMACUXI_PG_SSL_LIBPQ=require\nMACUXI_PG_SSL_NODE=no-verify\n',
    { mode: 0o600 },
  );
  if (incluirSenhasVm) {
    writeFileSync(
      path.join(dirApp, '.env'),
      'MACUXI_PG_APP_SENHA=AppSenha#2026\nMACUXI_PG_WORKER_SENHA=WorkerSenha#2026\n',
      { mode: 0o600 },
    );
    writeFileSync(path.join(dirApp, 'portal.env'), 'MACUXI_PG_PORTAL_SENHA=PortalSenha#2026\n', { mode: 0o600 });
  }
  return dirApp;
}

describe('macuxi-fdv-dbctl — pg_dump com --enable-row-security e preparo limpo (superadmin)', () => {
  it('executarCopiaDados invoca pg_dump com --enable-row-security, cria banco com identificador seguro e garante macuxi_manutencao', async () => {
    const dirBase = mkdtempSync(path.join(raiz, 'copia-rls-'));
    const dirApp = prepararDirApp(dirBase);

    const chamadas = [];
    let bancoCriadoNoMock = false;
    let grantsPosRestoreAplicados = false;
    const TENANT_A = '0a000000-0000-4000-8000-000000000001';
    const TENANT_B = '0a000000-0000-4000-8000-000000000002';

    const ctl = criarControladorDbctl({
      dirConfig: path.join(dirBase, 'etc'),
      dirApp,
      dirTmpBase: path.join(dirBase, 'tmp'),
      caminhoLock: path.join(dirBase, 'vm.lock'),
      caminhoAuditoria: path.join(dirBase, 'auditoria.jsonl'),
      conferirRota: false,
      validarCaPem: async () => undefined,
      pausarWorker: async () => undefined,
      retomarWorker: async () => undefined,
      executar: async (comando, args, opExec = {}) => {
        chamadas.push({ comando, args, env: opExec.env ?? {} });
        if (comando === 'psql') {
          const idxD = args.indexOf('-d');
          const banco = idxD >= 0 ? args[idxD + 1] : '';
          const idxC = args.indexOf('-c');
          const sql = idxC >= 0 ? args[idxC + 1] : '';
          const idxF = args.indexOf('-f');
          const arquivoSql = idxF >= 0 ? args[idxF + 1] : '';

          if (banco === 'postgres') {
            throw criarErroExec('Command failed: psql -X -d postgres', {
              stderr: 'psql: error: FATAL:  database "postgres" does not exist\n',
            });
          }
          if (banco === DESTINO.banco && !bancoCriadoNoMock) {
            throw criarErroExec(`Command failed: psql -X -d ${DESTINO.banco}`, {
              stderr: `psql: error: FATAL:  database "${DESTINO.banco}" does not exist\n`,
            });
          }
          if (arquivoSql && arquivoSql.endsWith('reaplicar-grants-pos-restore.sql')) {
            grantsPosRestoreAplicados = true;
            return { stdout: 'GRANT\n', stderr: '' };
          }
          if (sql.includes("current_setting('server_version')")) {
            return { stdout: `16.6|t|TLSv1.3|t|t|${bancoCriadoNoMock ? 't' : 'f'}\n`, stderr: '' };
          }
          if (sql.includes('pg_available_extensions')) return { stdout: '0.8.0\n', stderr: '' };
          if (sql.includes('pg_database where datname')) {
            return { stdout: bancoCriadoNoMock ? '1\n' : '\n', stderr: '' };
          }
          if (sql.toLowerCase().startsWith('create database ')) {
            bancoCriadoNoMock = true;
            return { stdout: 'CREATE DATABASE\n', stderr: '' };
          }
          if (sql.includes('pg_roles where rolname in')) {
            return { stdout: 'macuxi_app|t|f|f|f\nmacuxi_portal|t|f|f|f\nmacuxi_worker|t|f|f|f\n', stderr: '' };
          }
          if (sql.includes('public.macuxi_migracao') && !sql.includes('has_table_privilege')) {
            return { stdout: '0137_plataforma_usuarios\n', stderr: '' };
          }
          if (sql.includes("extname = 'vector'")) return { stdout: '0.8.0\n', stderr: '' };
          const mReg = /to_regclass\('([^']+)'\)/i.exec(sql);
          if (mReg) return { stdout: `${mReg[1]}\n`, stderr: '' };
          if (/^select\s+count\(\*\)\s+from\s+[a-z0-9_.]+$/i.test(sql.trim())) {
            return { stdout: '10\n', stderr: '' };
          }
          if (sql.includes('group by tenant_id')) {
            return { stdout: `${TENANT_A}|5\n${TENANT_B}|5\n`, stderr: '' };
          }
          if (sql.includes('hashtextextended')) {
            return { stdout: '10|123456789\n', stderr: '' };
          }
          if (sql.includes('not c.relrowsecurity')) {
            return { stdout: '0|12|24\n', stderr: '' };
          }
          if (sql.includes('from plataforma.tenant t where t.deleted_at is null')) {
            return { stdout: `${TENANT_A}\n${TENANT_B}\n`, stderr: '' };
          }
          if (sql.includes('begin; select count(*) from core.produto; commit;')) {
            return { stdout: '0\n', stderr: '' };
          }
          if (sql.includes("count(*) filter (where tenant_id = '")) {
            return { stdout: '5|5\n', stderr: '' };
          }
          if (sql.includes("count(*) filter (where tenant_id::text <> '")) {
            return { stdout: '5|0\n', stderr: '' };
          }
          if (sql.includes('plataforma.tenants_ativos()')) {
            return { stdout: '0|2\n', stderr: '' };
          }
          if (sql.includes('plataforma.sa_contas_para_login')) {
            return { stdout: '1\n', stderr: '' };
          }
          if (sql.includes('has_table_privilege')) {
            return { stdout: 'f|f|f|f\n', stderr: '' };
          }
          return { stdout: '0\n', stderr: '' };
        }
        if (comando === 'pg_dump' || comando === 'pg_restore') return { stdout: '', stderr: '' };
        if (comando === 'docker') return { stdout: '1048576\n', stderr: '' };
        return { stdout: '', stderr: '' };
      },
    });

    const rTestar = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
    assert.equal(rTestar.ok, true);

    const rCopiar = await ctl.processarMensagem({
      verbo: 'copiar',
      operacao_id: rTestar.operacao_id,
      destino: DESTINO,
    });
    assert.equal(rCopiar.ok, true);
    const reg = ctl.operacoes.get(rTestar.operacao_id);
    await reg.promessaCopia;

    const rOp = await ctl.processarMensagem({ verbo: 'operacao', operacao_id: rTestar.operacao_id });
    assert.equal(rOp.ok, true);
    assert.equal(rOp.operacao.status, 'concluida');
    assert.equal(rOp.operacao.pronto_para_ativar, true);
    assert.equal(rOp.operacao.conferencia_pos_copia.grants_verificados, true);
    assert.equal(rOp.operacao.conferencia_pos_copia.rls_isolamento_ok, true);
    assert.equal(rOp.operacao.conferencia_pos_copia.checksums_ok, true);
    assert.equal(rOp.operacao.conferencia_pos_copia.divergencias_por_tenant, 0);
    assert.deepEqual(rOp.operacao.conferencia_pos_copia.tabelas_ausentes, []);

    // 1. pg_dump foi chamado com --enable-row-security (evita falha FORCE RLS em PG 16 DBaaS NOSUPERUSER/NOBYPASSRLS)
    const chamadaDump = chamadas.find((c) => c.comando === 'pg_dump');
    assert.ok(chamadaDump, 'pg_dump deve ser invocado');
    assert.ok(chamadaDump.args.includes('--enable-row-security'), 'pg_dump precisa incluir --enable-row-security');
    assert.ok(chamadaDump.args.includes('--format=custom'));
    assert.ok(chamadaDump.args.includes('--no-owner'));
    assert.ok(chamadaDump.args.includes('--no-privileges'));

    // 2. CREATE DATABASE usa identificador entre aspas duplas no banco de manutenção descoberto (template1)
    const chamadaCreate = chamadas.find(
      (c) => c.comando === 'psql' && (c.args[c.args.indexOf('-c') + 1] ?? '').toLowerCase().startsWith('create database '),
    );
    assert.ok(chamadaCreate, 'CREATE DATABASE deve ser executado');
    assert.equal(chamadaCreate.args[chamadaCreate.args.indexOf('-d') + 1], 'template1');
    assert.equal(chamadaCreate.args[chamadaCreate.args.indexOf('-c') + 1], `create database "${DESTINO.banco}"`);

    // 3. Extensão vector e papel macuxi_manutencao concedido ao admin destino com WITH INHERIT TRUE
    const chamadaVector = chamadas.find(
      (c) => c.comando === 'psql' && (c.args[c.args.indexOf('-c') + 1] ?? '').includes('create extension if not exists vector'),
    );
    assert.ok(chamadaVector, 'create extension if not exists vector deve ser executado no destino');
    const chamadaGrant = chamadas.find(
      (c) =>
        c.comando === 'psql' &&
        (c.args[c.args.indexOf('-c') + 1] ?? '').includes(`grant macuxi_manutencao to "${DESTINO.admin_usuario}" with inherit true`),
    );
    assert.ok(chamadaGrant, 'grant macuxi_manutencao com WITH INHERIT TRUE deve ser executado no destino');
    assert.equal(grantsPosRestoreAplicados, true, 'rotina oficial de GRANTs pós-restore deve ser executada');

    // 4. pg_restore chamado no destino com --use-list e --single-transaction
    const chamadaRestore = chamadas.find((c) => c.comando === 'pg_restore' && c.args.includes('--use-list'));
    assert.ok(chamadaRestore, 'pg_restore com --use-list deve ser invocado');
    assert.ok(chamadaRestore.args.includes('--single-transaction'), 'pg_restore deve incluir --single-transaction');
    assert.equal(chamadaRestore.args[chamadaRestore.args.indexOf('-d') + 1], DESTINO.banco);
  });

  it('executarCopiaDados formata erro de pg_dump de forma amigável sem vazar senha nem Command failed', async () => {
    const dirBase = mkdtempSync(path.join(raiz, 'copia-erro-'));
    const dirApp = prepararDirApp(dirBase);

    const ctl = criarControladorDbctl({
      dirConfig: path.join(dirBase, 'etc'),
      dirApp,
      dirTmpBase: path.join(dirBase, 'tmp'),
      caminhoLock: path.join(dirBase, 'vm.lock'),
      caminhoAuditoria: path.join(dirBase, 'auditoria.jsonl'),
      conferirRota: false,
      validarCaPem: async () => undefined,
      pausarWorker: async () => undefined,
      retomarWorker: async () => undefined,
      executar: async (comando, args) => {
        if (comando === 'psql') {
          const sql = args[args.indexOf('-c') + 1] ?? '';
          if (sql.includes("current_setting('server_version')")) return { stdout: '16.6|t|TLSv1.3|t|t|t\n', stderr: '' };
          if (sql.includes('pg_available_extensions')) return { stdout: '0.8.0\n', stderr: '' };
          if (sql.includes('pg_database where datname')) return { stdout: '1\n', stderr: '' };
          return { stdout: '0\n', stderr: '' };
        }
        if (comando === 'pg_dump') {
          throw criarErroExec(`Command failed: pg_dump --format=custom PGPASSWORD=${SENHA_ADMIN_ORIGEM}`, {
            stderr: `pg_dump: error: connection to server failed (postgresql://pgadmin_orig:${SENHA_ADMIN_ORIGEM}@172.18.3.212:5432/macuxi): FATAL:  password authentication failed\n`,
          });
        }
        return { stdout: '0\n', stderr: '' };
      },
    });

    const rTestar = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
    assert.equal(rTestar.ok, true);

    const rCopiar = await ctl.processarMensagem({
      verbo: 'copiar',
      operacao_id: rTestar.operacao_id,
      destino: DESTINO,
    });
    assert.equal(rCopiar.ok, true);
    await ctl.operacoes.get(rTestar.operacao_id).promessaCopia;

    const rOp = await ctl.processarMensagem({ verbo: 'operacao', operacao_id: rTestar.operacao_id });
    assert.equal(rOp.operacao.status, 'falhou');
    assert.equal(rOp.operacao.erro_codigo, 'CREDENCIAIS_INVALIDAS');
    assert.ok(!rOp.operacao.erro_mensagem.includes('Command failed'));
    assert.ok(!rOp.operacao.erro_mensagem.includes(SENHA_ADMIN_ORIGEM));
    assert.ok(!rOp.operacao.erro_mensagem.includes(SENHA_ADMIN_DESTINO));
  });

  it('verboPreparar no modo superadmin cria banco inexistente, instala vector, roda migrações/papéis, copia superadmin sem ultima_empresa_id e retorna ok', async () => {
    const dirBase = mkdtempSync(path.join(raiz, 'preparo-superadmin-'));
    const dirApp = prepararDirApp(dirBase);

    const superAdminsOrigem = [
      {
        id: '5a000000-0000-4000-8000-000000000001',
        email: 'master@macuxi.com.br',
        nome: 'Alexandre Master',
        senha_hash: '$argon2id$v=19$m=19456,t=2,p=1$saltSuperSecreto$hashSuperSecreto',
        totp_segredo_cifrado: 'v1.iv123.tag456.cifra789',
        totp_pendente_cifrado: null,
        totp_confirmado_em: '2026-11-20T12:00:00.000Z',
        totp_ultimo_passo: 59012345,
        recuperacao_hashes: ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],
        falhas: 0,
        bloqueado_ate: null,
        ativo: true,
        ultima_empresa_id: '0a000000-0000-4000-8000-000000000099',
        perfil_plataforma: 'superadmin',
        created_at: '2026-11-10T10:00:00.000Z',
        updated_at: '2026-12-01T10:00:00.000Z',
        deleted_at: null,
        external_id: null,
      },
    ];

    const chamadas = [];
    let sqlSuperAdminAplicado = null;
    let grantsPosRestoreAplicados = false;
    let bancoCriadoNoMock = false;
    let migracoesAplicadas = false;

    const ctl = criarControladorDbctl({
      dirConfig: path.join(dirBase, 'etc'),
      dirApp,
      dirTmpBase: path.join(dirBase, 'tmp'),
      caminhoLock: path.join(dirBase, 'vm.lock'),
      caminhoAuditoria: path.join(dirBase, 'auditoria.jsonl'),
      conferirRota: false,
      validarCaPem: async () => undefined,
      executar: async (comando, args, opExec = {}) => {
        chamadas.push({ comando, args, env: opExec.env ?? {} });
        if (comando === 'psql') {
          const idxD = args.indexOf('-d');
          const banco = idxD >= 0 ? args[idxD + 1] : '';
          const idxC = args.indexOf('-c');
          const sql = idxC >= 0 ? args[idxC + 1] : '';
          const idxF = args.indexOf('-f');
          const arquivoSql = idxF >= 0 ? args[idxF + 1] : '';

          if (banco === 'postgres') {
            throw criarErroExec('Command failed: psql -X -d postgres', {
              stderr: 'psql: error: FATAL:  database "postgres" does not exist\n',
            });
          }
          if (banco === DESTINO.banco && !bancoCriadoNoMock) {
            throw criarErroExec(`Command failed: psql -X -d ${DESTINO.banco}`, {
              stderr: `psql: error: FATAL:  database "${DESTINO.banco}" does not exist\n`,
            });
          }
          if (sql.includes("current_setting('server_version')")) {
            return { stdout: `16.6|t|TLSv1.3|t|t|${bancoCriadoNoMock ? 't' : 'f'}\n`, stderr: '' };
          }
          if (sql.includes('pg_available_extensions')) return { stdout: '0.8.0\n', stderr: '' };
          if (sql.includes('pg_database where datname')) {
            return { stdout: bancoCriadoNoMock ? '1\n' : '\n', stderr: '' };
          }
          if (sql.toLowerCase().startsWith('create database ')) {
            bancoCriadoNoMock = true;
            return { stdout: 'CREATE DATABASE\n', stderr: '' };
          }
          if (sql.includes('jsonb_agg') && sql.includes('from plataforma.super_admin')) {
            return { stdout: `${JSON.stringify(superAdminsOrigem)}\n`, stderr: '' };
          }
          if (arquivoSql) {
            assert.equal(banco, DESTINO.banco);
            if (arquivoSql.endsWith('reaplicar-grants-pos-restore.sql')) {
              grantsPosRestoreAplicados = true;
              return { stdout: 'GRANT\n', stderr: '' };
            }
            sqlSuperAdminAplicado = readFileSync(arquivoSql, 'utf8');
            return { stdout: 'INSERT 0 1\n', stderr: '' };
          }
          if (sql.includes('public.macuxi_migracao') && !sql.includes('has_table_privilege')) {
            return { stdout: migracoesAplicadas ? '0137_plataforma_usuarios\n' : '\n', stderr: '' };
          }
          if (sql.includes('pg_roles where rolname in')) {
            assert.equal(migracoesAplicadas, true, 'conferência de papéis só pode rodar depois de banco migrar up');
            return { stdout: 'macuxi_app|t|f|f|f\nmacuxi_portal|t|f|f|f\nmacuxi_worker|t|f|f|f\n', stderr: '' };
          }
          if (sql.includes("extname = 'vector'")) return { stdout: '0.8.0\n', stderr: '' };
          const mReg = /to_regclass\('([^']+)'\)/i.exec(sql);
          if (mReg) return { stdout: migracoesAplicadas ? `${mReg[1]}\n` : '\n', stderr: '' };
          if (/^select\s+count\(\*\)\s+from\s+[a-z0-9_.]+$/i.test(sql.trim())) {
            return { stdout: '0\n', stderr: '' };
          }
          if (sql.includes('not c.relrowsecurity')) {
            return { stdout: '0|12|24\n', stderr: '' };
          }
          if (sql.includes('from plataforma.tenant t where t.deleted_at is null')) {
            return { stdout: '\n', stderr: '' };
          }
          if (sql.includes('begin; select count(*) from core.produto; commit;')) {
            return { stdout: '0\n', stderr: '' };
          }
          if (sql.includes("count(*) filter (where tenant_id::text <> '")) {
            return { stdout: '0|0\n', stderr: '' };
          }
          if (sql.includes('plataforma.tenants_ativos()')) {
            return { stdout: '0|0\n', stderr: '' };
          }
          if (sql.includes('plataforma.sa_contas_para_login')) {
            return { stdout: '1\n', stderr: '' };
          }
          if (sql.includes('has_table_privilege')) {
            return { stdout: 'f|f|f|f\n', stderr: '' };
          }
          return { stdout: '0\n', stderr: '' };
        }
        if (comando === 'docker') {
          if (args.includes('banco') && args.includes('migrar') && args.includes('up')) {
            assert.equal(bancoCriadoNoMock, true, 'banco deve ser criado antes de migrar up');
            migracoesAplicadas = true;
            return { stdout: 'migracoes ok\n', stderr: '' };
          }
          return { stdout: '1048576\n', stderr: '' };
        }
        return { stdout: '', stderr: '' };
      },
    });

    const rTestar = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
    assert.equal(rTestar.ok, true);
    assert.equal(rTestar.diagnostico.banco_existe, false);

    chamadas.length = 0;
    const rPreparar = await ctl.processarMensagem({
      verbo: 'preparar',
      operacao_id: rTestar.operacao_id,
      destino: DESTINO,
      modo_preparo: 'superadmin',
    });

    assert.equal(rPreparar.ok, true);
    assert.equal(rPreparar.preparo_ok, true);
    assert.equal(rPreparar.resumo.banco_criado, true);
    assert.equal(rPreparar.resumo.modo_preparo, 'superadmin');
    assert.equal(rPreparar.resumo.ultima_migracao, '0137_plataforma_usuarios');
    assert.equal(rPreparar.resumo.papeis_ok, true);
    assert.equal(rPreparar.resumo.rls_violacoes, 0);
    assert.equal(rPreparar.resumo.vector_versao, '0.8.0');
    assert.equal(rPreparar.resumo.tabelas_copiadas, 0);
    assert.equal(grantsPosRestoreAplicados, true, 'rotina oficial de GRANTs pós-restore deve ser executada no preparo');

    // 1. Não executou pg_dump nem pg_restore no modo superadmin
    assert.equal(chamadas.some((c) => c.comando === 'pg_dump' || c.comando === 'pg_restore'), false);

    // 2. Criou banco destino com identificador seguro, instalou vector e concedeu macuxi_manutencao
    assert.ok(
      chamadas.some((c) => c.comando === 'psql' && (c.args[c.args.indexOf('-c') + 1] ?? '') === `create database "${DESTINO.banco}"`),
    );
    assert.ok(
      chamadas.some((c) => c.comando === 'psql' && (c.args[c.args.indexOf('-c') + 1] ?? '') === 'create extension if not exists vector'),
    );
    assert.ok(
      chamadas.some((c) =>
        (c.args[c.args.indexOf('-c') + 1] ?? '').includes(`grant macuxi_manutencao to "${DESTINO.admin_usuario}" with inherit true`),
      ),
    );

    // 3. Rodou docker compose ... banco migrar up apontando para o destino com senha via env
    const chamadaMigrar = chamadas.find((c) => c.comando === 'docker' && c.args.includes('migrar') && c.args.includes('up'));
    assert.ok(chamadaMigrar, 'docker compose run banco migrar up deve ser executado');
    assert.ok(chamadaMigrar.args.includes(`MACUXI_PG_HOST=${DESTINO.host}`));
    assert.ok(chamadaMigrar.args.includes(`MACUXI_PG_PORTA=${DESTINO.porta}`));
    assert.ok(chamadaMigrar.args.includes(`MACUXI_PG_BANCO=${DESTINO.banco}`));
    assert.ok(chamadaMigrar.args.includes(`MACUXI_PG_ADMIN_USUARIO=${DESTINO.admin_usuario}`));
    assert.equal(chamadaMigrar.env.MACUXI_PG_ADMIN_SENHA, SENHA_ADMIN_DESTINO);
    assert.equal(chamadaMigrar.args.join(' ').includes(SENHA_ADMIN_DESTINO), false);

    // 4. Copiou superadmin via arquivo SQL (-f), zerando ultima_empresa_id e usando ON CONFLICT (id) DO NOTHING
    assert.ok(sqlSuperAdminAplicado, 'arquivo SQL de superadmin deve ter sido aplicado no destino');
    assert.match(sqlSuperAdminAplicado, /insert into plataforma\.super_admin/i);
    assert.match(sqlSuperAdminAplicado, /null::uuid/i);
    assert.match(sqlSuperAdminAplicado, /on conflict \(id\) do nothing/i);
    assert.ok(sqlSuperAdminAplicado.includes('master@macuxi.com.br'));
    assert.ok(sqlSuperAdminAplicado.includes('$argon2id$v=19$m=19456,t=2,p=1$saltSuperSecreto$hashSuperSecreto'));
    assert.ok(sqlSuperAdminAplicado.includes('v1.iv123.tag456.cifra789'));
    assert.ok(sqlSuperAdminAplicado.includes('"ultima_empresa_id":null'));
    assert.equal(sqlSuperAdminAplicado.includes('0a000000-0000-4000-8000-000000000099'), false);
    // Senha hash nunca vazou para argv de nenhum processo
    assert.equal(chamadas.some((c) => c.args.join(' ').includes('saltSuperSecreto')), false);

    // 5. No modo superadmin, confere existência das 6 tabelas obrigatórias no destino (BD-01), mas não compara contagens contra a origem
    assert.equal(
      chamadas.some(
        (c) =>
          c.comando === 'psql' &&
          c.env.PGHOST === '172.18.3.212' &&
          (c.args[c.args.indexOf('-c') + 1] ?? '').includes('vendedor.pedido'),
      ),
      false,
    );
    assert.equal(
      chamadas.some(
        (c) =>
          c.comando === 'psql' &&
          ((c.args[c.args.indexOf('-c') + 1] ?? '').includes('group by tenant_id') ||
            (c.args[c.args.indexOf('-c') + 1] ?? '').includes('hashtextextended')),
      ),
      false,
    );
  });

  it('verboPreparar no modo superadmin falha de forma clara quando faltam senhas de papéis da VM (.env/portal.env)', async () => {
    const dirBase = mkdtempSync(path.join(raiz, 'preparo-sem-senhas-'));
    const dirApp = prepararDirApp(dirBase, { incluirSenhasVm: false });

    const ctl = criarControladorDbctl({
      dirConfig: path.join(dirBase, 'etc'),
      dirApp,
      dirTmpBase: path.join(dirBase, 'tmp'),
      caminhoLock: path.join(dirBase, 'vm.lock'),
      caminhoAuditoria: path.join(dirBase, 'auditoria.jsonl'),
      conferirRota: false,
      validarCaPem: async () => undefined,
      executar: async (comando, args) => {
        if (comando === 'psql') {
          const sql = args[args.indexOf('-c') + 1] ?? '';
          if (sql.includes("current_setting('server_version')")) return { stdout: '16.6|t|TLSv1.3|t|t|f\n', stderr: '' };
          if (sql.includes('pg_available_extensions')) return { stdout: '0.8.0\n', stderr: '' };
          if (sql.includes('pg_database where datname')) return { stdout: '\n', stderr: '' };
          return { stdout: '0\n', stderr: '' };
        }
        return { stdout: '0\n', stderr: '' };
      },
    });

    const rTestar = await ctl.processarMensagem({ verbo: 'testar', destino: DESTINO });
    assert.equal(rTestar.ok, true);

    const rPreparar = await ctl.processarMensagem({
      verbo: 'preparar',
      operacao_id: rTestar.operacao_id,
      destino: DESTINO,
      modo_preparo: 'superadmin',
    });
    assert.equal(rPreparar.ok, false);
    assert.equal(rPreparar.codigo, 'CONFIG_VM_INCOMPLETA');
    assert.match(rPreparar.mensagem, /MACUXI_PG_APP_SENHA/);
    assert.match(rPreparar.mensagem, /MACUXI_PG_WORKER_SENHA/);
    assert.match(rPreparar.mensagem, /MACUXI_PG_PORTAL_SENHA/);
  });
});
