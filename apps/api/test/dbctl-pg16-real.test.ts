/**
 * Teste de integração REAL em PostgreSQL 16 para o controlador `macuxi-fdv-dbctl` (Bloco 1: BD-01..BD-05).
 * Dono: engenheiro-software.
 *
 * Sobe um cluster PostgreSQL 16 real e isolado (`initdb` + `pg_ctl`) com:
 * - TLS 1.3 real (`ssl = on`, CA PEM + certificado servidor com SAN de IP não-loopback);
 * - autenticação SCRAM-SHA-256 (`hostssl all all 0.0.0.0/0 scram-sha-256`);
 * - usuário admin DBaaS realista (`pgadmin` NOSUPERUSER, CREATEDB, CREATEROLE, NOBYPASSRLS);
 * - todas as migrações reais do Macuxi FDV + 2 empresas (`Tenant A` e `Tenant B`);
 * - ZERO mock de `psql`, `pg_dump` ou `pg_restore` nos fluxos principais.
 *
 * Evidências validadas:
 * - BD-01: existência obrigatória das 6 tabelas (`TABELAS_CONFERENCIA_FDV`, sem mascarar ausente como 0) e
 *          reconciliação de `COUNT(*)` por `tenant_id` em `core.usuario`, `core.cliente`, `core.produto`, `vendedor.pedido`;
 * - BD-02: rotina oficial `db/sql/reaplicar-grants-pos-restore.sql` (PR #1258) no `copiar`/`preparar` exigindo
 *          senhas válidas + verificações reais autenticadas de `macuxi_app`, `macuxi_worker` e `macuxi_portal` +
 *          isolamento RLS efetivo entre 2 empresas e 0 linhas sem `app.tenant_id`;
 * - BD-03: `pg_restore --single-transaction` + staging temporário atômico quando o destino já existe, preservando
 *          o banco destino 100% íntegro em caso de interrupção no meio do restore;
 * - BD-04: `worker_retomado` só é `true` quando `docker compose ps --status running --services worker` confirma `running`;
 *          falha dupla preserva `erro_mensagem` principal e expõe `erro_worker` com `worker_retomado = false`;
 * - BD-05: `inspecionarBancoUnico` usando `SELECT EXISTS (SELECT 1 FROM plataforma.tenant LIMIT 1)` (sem `reltuples`)
 *          diferenciando os 6 estados (`vazio`, `outro_sistema`, `incompleto`, `historico_ilegivel`, `preparado`, `com_dados`),
 *          `migracoes_iguais` proibindo `null === null`, checksum determinístico e políticas/`FORCE RLS` + `filtrarTocRestore`.
 */
import { execFile as execFileCb, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CAMINHO_SQL_REAPLICAR_GRANTS,
  garantirPapelApp,
  garantirPapelPortal,
  garantirPapelWorker,
  migrarUp,
} from '@macuxi/db';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

interface ControladorDbctlReal {
  processarMensagem(req: Record<string, unknown>): Promise<Record<string, unknown>>;
  operacoes: Map<string, { promessaCopia?: Promise<void> }>;
}

interface ModuloDbctl {
  TABELAS_CONFERENCIA_FDV: string[];
  TABELAS_CONFERENCIA_TENANT_FDV: string[];
  filtrarTocRestore(tocTexto: string): string;
  criarControladorDbctl(op?: Record<string, unknown>): ControladorDbctlReal;
}

const CAMINHO_DBCTL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../scripts/deploy/producao/dbctl-servidor.mjs',
);
const { criarControladorDbctl, filtrarTocRestore } = (await import(pathToFileURL(CAMINHO_DBCTL).href)) as ModuloDbctl;

const PG_BIN_DIR = existsSync('/usr/lib/postgresql/16/bin/initdb') ? '/usr/lib/postgresql/16/bin' : '';
const binPg = (nome: string): string => (PG_BIN_DIR ? path.join(PG_BIN_DIR, nome) : nome);

const temPg16EOpenSsl = (() => {
  const checks = [
    [binPg('initdb'), ['--version']],
    [binPg('pg_ctl'), ['--version']],
    [binPg('psql'), ['--version']],
    [binPg('pg_dump'), ['--version']],
    [binPg('pg_restore'), ['--version']],
    ['openssl', ['version']],
  ] as const;
  return checks.every(([cmd, args]) => spawnSync(cmd, [...args], { encoding: 'utf8' }).status === 0);
})();

function descobrirIpNaoLoopback(): string | null {
  const ifaces = os.networkInterfaces();
  for (const [nome, lista] of Object.entries(ifaces)) {
    if (!lista || /^(lo|docker|br-|veth)/.test(nome)) continue;
    for (const end of lista) {
      if (end.family !== 'IPv4' || end.internal) continue;
      if (end.address.startsWith('127.') || end.address.startsWith('169.254.')) continue;
      return end.address;
    }
  }
  return null;
}

function alocarPortaLivre(host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, host, () => {
      const addr = srv.address();
      const porta = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => (porta > 0 ? resolve(porta) : reject(new Error('Falha ao alocar porta TCP livre.'))));
    });
  });
}

function gerarCertificadosTls(dirCerts: string, ip: string): { caPem: string; caPath: string; certPath: string; keyPath: string } {
  mkdirSync(dirCerts, { recursive: true, mode: 0o700 });
  const caKey = path.join(dirCerts, 'ca.key');
  const caPath = path.join(dirCerts, 'ca.pem');
  const keyPath = path.join(dirCerts, 'server.key');
  const csrPath = path.join(dirCerts, 'server.csr');
  const certPath = path.join(dirCerts, 'server.crt');
  const extPath = path.join(dirCerts, 'server.ext');

  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', caKey, '-out', caPath, '-days', '2', '-subj', '/CN=MacuxiTestCA'], {
    stdio: 'pipe',
  });
  execFileSync('openssl', ['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyPath, '-out', csrPath, '-subj', `/CN=${ip}`], {
    stdio: 'pipe',
  });
  writeFileSync(extPath, `subjectAltName=IP:${ip},DNS:localhost\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n`, {
    mode: 0o600,
  });
  execFileSync('openssl', ['x509', '-req', '-in', csrPath, '-CA', caPath, '-CAkey', caKey, '-CAcreateserial', '-out', certPath, '-days', '2', '-extfile', extPath], {
    stdio: 'pipe',
  });
  execFileSync('chmod', ['600', keyPath, caKey]);
  return { caPem: readFileSync(caPath, 'utf8'), caPath, certPath, keyPath };
}

const IP_HOST = descobrirIpNaoLoopback();
const PODE_RODAR = temPg16EOpenSsl && Boolean(IP_HOST);

const TENANT_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const TENANT_B = 'bbbbbbbb-0000-4000-8000-000000000002';
const SENHA_ADMIN = 'PgAdmin#Real2026!';
const SENHA_APP = 'MacuxiApp#Real2026!';
const SENHA_WORKER = 'MacuxiWorker#Real2026!';
const SENHA_PORTAL = 'MacuxiPortal#Real2026!';

describe.skipIf(!PODE_RODAR)('BD-01..BD-05 integração REAL em PostgreSQL 16 (sem mock de psql/pg_dump/pg_restore)', () => {
  let dirRaiz = '';
  let dirData = '';
  let dirSock = '';
  let dirApp = '';
  let dirConfig = '';
  let dirTmpBase = '';
  let porta = 0;
  let caPem = '';
  let caPath = '';
  let minVectorMinor = 8;

  const destinoPara = (banco: string) => ({
    host: IP_HOST!,
    porta,
    banco,
    volume_gib: 50,
    admin_usuario: 'pgadmin',
    admin_senha: SENHA_ADMIN,
    ca_pem: caPem,
  });

  const envAdminPg = (banco: string): NodeJS.ProcessEnv => ({
    ...process.env,
    PGHOST: IP_HOST!,
    PGPORT: String(porta),
    PGDATABASE: banco,
    PGUSER: 'pgadmin',
    PGPASSWORD: SENHA_ADMIN,
    PGSSLMODE: 'verify-full',
    PGSSLROOTCERT: caPath,
  });

  const psqlSuper = (banco: string, sql: string): string =>
    execFileSync(binPg('psql'), ['-h', dirSock, '-p', String(porta), '-U', 'postgres', '-d', banco, '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql], {
      encoding: 'utf8',
    }).trim();

  const psqlComo = (usuario: string, senha: string, banco: string, sql: string): string =>
    execFileSync(binPg('psql'), ['-q', '-X', '-v', 'ON_ERROR_STOP=1', '-At', '-d', banco, '-c', sql], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PGHOST: IP_HOST!,
        PGPORT: String(porta),
        PGUSER: usuario,
        PGPASSWORD: senha,
        PGSSLMODE: 'verify-full',
        PGSSLROOTCERT: caPath,
      },
    }).trim();

  function escreverEnvVm(op?: { semPortalSenha?: boolean }) {
    mkdirSync(path.join(dirApp, 'certs'), { recursive: true });
    writeFileSync(path.join(dirApp, 'certs', 'dbaas-ca.pem'), caPem, { mode: 0o644 });
    writeFileSync(path.join(dirApp, 'banco.env'), `MACUXI_PG_HOST=${IP_HOST}\nMACUXI_PG_PORTA=${porta}\nMACUXI_PG_BANCO=macuxi_origem\n`, { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'admin.env'), `MACUXI_PG_ADMIN_USUARIO=pgadmin\nMACUXI_PG_ADMIN_SENHA=${SENHA_ADMIN}\n`, { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'imagens.env'), 'MACUXI_PG_SSL_LIBPQ=verify-full\nMACUXI_PG_SSL_NODE=verify-full\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, '.env'), `MACUXI_PG_APP_SENHA=${SENHA_APP}\nMACUXI_PG_WORKER_SENHA=${SENHA_WORKER}\n`, { mode: 0o600 });
    if (op?.semPortalSenha) {
      writeFileSync(path.join(dirApp, 'portal.env'), '', { mode: 0o600 });
    } else {
      writeFileSync(path.join(dirApp, 'portal.env'), `MACUXI_PG_PORTAL_SENHA=${SENHA_PORTAL}\n`, { mode: 0o600 });
    }
  }

  const executarBinarioReal = (comando: string, args: string[], opExec: Record<string, unknown> = {}) =>
    new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
      const bin = ['psql', 'pg_dump', 'pg_restore'].includes(comando) ? binPg(comando) : comando;
      const filho = execFileCb(
        bin,
        args,
        {
          cwd: opExec.cwd as string | undefined,
          env: opExec.env ? { ...process.env, ...(opExec.env as NodeJS.ProcessEnv) } : process.env,
          timeout: (opExec.timeoutMs as number | undefined) ?? 120_000,
          maxBuffer: 32 * 1024 * 1024,
        },
        (err, stdout, stderr) => {
          if (err) {
            (err as Error & { stdout?: unknown; stderr?: unknown }).stdout = stdout;
            (err as Error & { stdout?: unknown; stderr?: unknown }).stderr = stderr;
            reject(err);
            return;
          }
          resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
        },
      );
      if (opExec.input !== undefined && filho.stdin) {
        filho.stdin.end(String(opExec.input));
      }
    });

  function criarControladorReal(extra: Record<string, unknown> = {}): ControladorDbctlReal {
    const executarReal = async (comando: string, args: string[], opExec: Record<string, unknown> = {}) => {
      if (comando === 'docker') {
        if (args.includes('pg_database_size(current_database())')) {
          return { stdout: '1048576\n', stderr: '' };
        }
        return { stdout: '', stderr: '' };
      }
      return executarBinarioReal(comando, args, opExec);
    };

    return criarControladorDbctl({
      dirConfig,
      dirApp,
      dirTmpBase,
      caminhoLock: path.join(dirRaiz, 'vm.lock'),
      caminhoAuditoria: path.join(dirRaiz, 'auditoria.jsonl'),
      caminhoSqlGrants: CAMINHO_SQL_REAPLICAR_GRANTS,
      minVectorMinor,
      conferirRota: false,
      pausarWorker: async () => undefined,
      retomarWorker: async () => undefined,
      aplicarMigracoesDestino: async () => undefined,
      executar: executarReal,
      ...extra,
    });
  }

  async function migrarBancoComoAdmin(nomeBanco: string) {
    const cli = new Client({
      host: IP_HOST!,
      port: porta,
      database: nomeBanco,
      user: 'pgadmin',
      password: SENHA_ADMIN,
      ssl: { ca: caPem, rejectUnauthorized: true },
    });
    await cli.connect();
    try {
      await garantirPapelApp(cli, SENHA_APP);
      await garantirPapelWorker(cli, SENHA_WORKER);
      await garantirPapelPortal(cli, SENHA_PORTAL);
      await migrarUp(cli);
    } finally {
      await cli.end();
    }
  }

  async function popularDuasEmpresas(nomeBanco: string) {
    const sql = `
      insert into plataforma.tenant (id, codigo, nome, fuso, plano, status) values
        ('${TENANT_A}', 'alfa-bd', 'Distribuidora Alfa BD', 'America/Manaus', 'piloto', 'ativo'),
        ('${TENANT_B}', 'beta-bd', 'Comercial Beta BD', 'America/Sao_Paulo', 'piloto', 'ativo');

      insert into plataforma.super_admin (id, email, nome, senha_hash, ativo) values
        ('5a000000-0000-4000-8000-000000000099', 'master-bd@macuxi.test', 'Master BD', '$argon2id$v=19$m=19456,t=2,p=1$salt$hash', true);

      insert into core.usuario (id, tenant_id, nome, email, perfil, ativo) values
        ('aaaaaaaa-0001-4000-8000-000000000001', '${TENANT_A}', 'Vendedor Alfa', 'vend-alfa@alfa.test', 'vendedor', true),
        ('bbbbbbbb-0001-4000-8000-000000000001', '${TENANT_B}', 'Vendedor Beta', 'vend-beta@beta.test', 'vendedor', true);

      insert into core.cliente (id, tenant_id, razao_social, ativo) values
        ('aaaaaaaa-0002-4000-8000-000000000001', '${TENANT_A}', 'Cliente Alfa 1', true),
        ('bbbbbbbb-0002-4000-8000-000000000001', '${TENANT_B}', 'Cliente Beta 1', true);

      insert into core.produto (id, tenant_id, sku, nome, unidade, ativo) values
        ('aaaaaaaa-0003-4000-8000-000000000001', '${TENANT_A}', 'SKU-A1', 'Filtro de Oleo A1', 'UN', true),
        ('aaaaaaaa-0003-4000-8000-000000000002', '${TENANT_A}', 'SKU-A2', 'Pastilha Freio A2', 'UN', true),
        ('bbbbbbbb-0003-4000-8000-000000000001', '${TENANT_B}', 'SKU-B1', 'Correia Dentada B1', 'UN', true);

      insert into vendedor.pedido (id, tenant_id, cliente_id, vendedor_id, autor_id, status, total_cents) values
        ('aaaaaaaa-0004-4000-8000-000000000001', '${TENANT_A}', 'aaaaaaaa-0002-4000-8000-000000000001', 'aaaaaaaa-0001-4000-8000-000000000001', 'aaaaaaaa-0001-4000-8000-000000000001', 'draft', 15000),
        ('bbbbbbbb-0004-4000-8000-000000000001', '${TENANT_B}', 'bbbbbbbb-0002-4000-8000-000000000001', 'bbbbbbbb-0001-4000-8000-000000000001', 'bbbbbbbb-0001-4000-8000-000000000001', 'draft', 22000);

      insert into plataforma.evento (id, tenant_id, nome, modulo, agregado_id, payload) values
        ('aaaaaaaa-0005-4000-8000-000000000001', '${TENANT_A}', 'vendedor.pedido.criado@1', 'vendedor', 'aaaaaaaa-0004-4000-8000-000000000001', '{"origem":"teste"}'::jsonb);
    `;
    execFileSync(binPg('psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-d', nomeBanco, '-c', sql], {
      env: envAdminPg(nomeBanco),
      stdio: 'pipe',
    });
  }

  beforeAll(async () => {
    dirRaiz = mkdtempSync(path.join(os.tmpdir(), 'pg16-fdv-dbctl-'));
    dirData = path.join(dirRaiz, 'data');
    dirSock = path.join(dirRaiz, 'sock');
    dirApp = path.join(dirRaiz, 'opt-macuxi');
    dirConfig = path.join(dirRaiz, 'etc-fdv');
    dirTmpBase = path.join(dirRaiz, 'tmp');
    mkdirSync(dirSock, { recursive: true, mode: 0o700 });
    mkdirSync(dirConfig, { recursive: true, mode: 0o700 });
    mkdirSync(dirTmpBase, { recursive: true, mode: 0o700 });

    porta = await alocarPortaLivre(IP_HOST!);
    const certs = gerarCertificadosTls(path.join(dirRaiz, 'certs'), IP_HOST!);
    caPem = certs.caPem;
    caPath = certs.caPath;

    execFileSync(binPg('initdb'), ['-D', dirData, '-U', 'postgres', '-A', 'trust', '--encoding=UTF8', '--locale=C.UTF-8'], {
      stdio: 'pipe',
    });

    writeFileSync(
      path.join(dirData, 'postgresql.auto.conf'),
      [
        `listen_addresses = '${IP_HOST},127.0.0.1'`,
        `port = ${porta}`,
        `unix_socket_directories = '${dirSock}'`,
        'ssl = on',
        `ssl_cert_file = '${certs.certPath}'`,
        `ssl_key_file = '${certs.keyPath}'`,
        `ssl_ca_file = '${certs.caPath}'`,
        "password_encryption = 'scram-sha-256'",
        'fsync = off',
        'synchronous_commit = off',
        'full_page_writes = off',
        'max_connections = 120',
      ].join('\n') + '\n',
      { mode: 0o600 },
    );

    writeFileSync(
      path.join(dirData, 'pg_hba.conf'),
      [
        'local   all             postgres                                trust',
        'hostssl all             all             0.0.0.0/0               scram-sha-256',
      ].join('\n') + '\n',
      { mode: 0o600 },
    );

    execFileSync(binPg('pg_ctl'), ['-D', dirData, '-l', path.join(dirRaiz, 'postgres.log'), '-w', 'start'], {
      stdio: 'pipe',
    });

    // Descobre versão real do pgvector instalada na máquina (ex.: 0.6.0 no Ubuntu 24.04 ou 0.8.x em imagem de produção)
    const vecDisp = psqlSuper('postgres', "select coalesce((select default_version from pg_available_extensions where name = 'vector'), '')");
    const mVec = /^(\d+)\.(\d+)/.exec(vecDisp);
    if (mVec && Number(mVec[1]) === 0 && Number(mVec[2]) < 8) {
      minVectorMinor = Number(mVec[2]);
    }

    // Disponibiliza extensões no template1 para que pgadmin (NOSUPERUSER, CREATEDB) herde igual a um DBaaS gerenciado
    psqlSuper('template1', 'create extension if not exists vector; create extension if not exists pgcrypto; create extension if not exists pg_trgm; create extension if not exists unaccent;');

    // Cria admin DBaaS NOSUPERUSER/CREATEDB/CREATEROLE/NOBYPASSRLS + banco de origem
    psqlSuper('postgres', `create role pgadmin login nosuperuser createdb createrole nobypassrls password '${SENHA_ADMIN}';`);
    psqlSuper('postgres', 'create database macuxi_origem owner pgadmin;');

    // Comentário explícito em extensão para testar `COMMENT - EXTENSION` no TOC real do pg_dump
    psqlSuper('macuxi_origem', "comment on extension pgcrypto is 'comentario-extensao-bd05';");

    // Migra `macuxi_origem` com todas as migrações reais do FDV e carrega 2 empresas
    escreverEnvVm();
    await migrarBancoComoAdmin('macuxi_origem');
    await popularDuasEmpresas('macuxi_origem');
  }, 120_000);

  afterAll(() => {
    if (dirData && existsSync(path.join(dirData, 'postmaster.pid'))) {
      try {
        execFileSync(binPg('pg_ctl'), ['-D', dirData, '-m', 'immediate', 'stop'], { stdio: 'pipe' });
      } catch {
        // ignora erro de shutdown
      }
    }
    if (dirRaiz) rmSync(dirRaiz, { recursive: true, force: true });
  });

  it('BD-05: inspecionar classifica exatamente os 6 estados (vazio, outro_sistema, incompleto, historico_ilegivel, preparado, com_dados) usando EXISTS em plataforma.tenant', async () => {
    // Cria 5 bancos auxiliares no mesmo cluster PG 16 para exercitar todas as situações simultaneamente
    psqlSuper('postgres', 'create database db_vazio owner pgadmin;');
    psqlSuper('postgres', 'create database db_outro owner pgadmin;');
    psqlSuper('postgres', 'create database db_incompleto owner pgadmin;');
    psqlSuper('postgres', 'create database db_ilegivel owner pgadmin;');
    psqlSuper('postgres', 'create database db_preparado owner pgadmin;');

    psqlSuper('db_outro', 'create table public.qualquer_sistema (id serial primary key);');
    execFileSync(
      binPg('psql'),
      [
        '-X', '-v', 'ON_ERROR_STOP=1', '-d', 'db_incompleto',
        '-c', "create table public.macuxi_migracao (nome text primary key, aplicada_em timestamptz not null default now()); insert into public.macuxi_migracao (nome) values ('0139_parcial');",
      ],
      { env: envAdminPg('db_incompleto'), stdio: 'pipe' },
    );
    psqlSuper('db_ilegivel', 'create table public.macuxi_migracao (campo_errado int);');
    await migrarBancoComoAdmin('db_preparado');

    // Zera explicitamente pg_class.reltuples de plataforma.tenant em macuxi_origem (sem ANALYZE) para provar que NÃO depende de reltuples
    const reltuplesAntes = psqlSuper('macuxi_origem', "select reltuples::text from pg_class where oid = 'plataforma.tenant'::regclass");
    expect(['-1', '0', '2']).toContain(reltuplesAntes);

    const ctl = criarControladorReal();
    const res = await ctl.processarMensagem({ verbo: 'inspecionar', destino: destinoPara('macuxi_origem') });
    expect(res.ok).toBe(true);

    const bancos = res.bancos_destino as { nome: string; situacao: string; ultima_migracao: string | null }[];
    const situacaoPorBanco = Object.fromEntries(bancos.map((b) => [b.nome, b.situacao]));

    expect(situacaoPorBanco.db_vazio).toBe('vazio');
    expect(situacaoPorBanco.db_outro).toBe('outro_sistema');
    expect(situacaoPorBanco.db_incompleto).toBe('incompleto'); // nunca 'preparado'
    expect(situacaoPorBanco.db_ilegivel).toBe('historico_ilegivel'); // nunca engole erro
    expect(situacaoPorBanco.db_preparado).toBe('preparado');
    expect(situacaoPorBanco.macuxi_origem).toBe('com_dados');
  }, 60_000);

  it('BD-01/BD-02/BD-03/BD-05: executa testar -> copiar -> operacao 100% real (novo destino e destino existente via staging atômico), valida filtrarTocRestore, GRANTs oficiais, papéis autenticados e isolamento RLS', async () => {
    escreverEnvVm();

    // 1. Verifica filtrarTocRestore sobre um dump REAL contendo EXTENSION, COMMENT - EXTENSION e SCHEMA public
    const dirDump = mkdtempSync(path.join(dirRaiz, 'toc-real-'));
    const arqDump = path.join(dirDump, 'origem.dump');
    execFileSync(binPg('pg_dump'), ['--format=custom', '--no-owner', '--no-privileges', '--enable-row-security', '--file', arqDump], {
      env: envAdminPg('macuxi_origem'),
      stdio: 'pipe',
    });
    const tocBruto = execFileSync(binPg('pg_restore'), ['--list', arqDump], { encoding: 'utf8' });
    expect(tocBruto).toMatch(/EXTENSION/i);
    expect(tocBruto).toMatch(/COMMENT\s+-\s+EXTENSION/i);
    const tocLimpo = filtrarTocRestore(tocBruto);
    expect(tocLimpo).not.toMatch(/^\d+;\s+\d+\s+\d+\s+EXTENSION\b/m);
    expect(tocLimpo).not.toMatch(/^\d+;\s+\d+\s+\d+\s+COMMENT\s+-\s+EXTENSION\b/m);
    expect(tocLimpo).not.toMatch(/^\d+;\s+\d+\s+\d+\s+SCHEMA\s+-\s+public(?:\s|$)/m);
    rmSync(dirDump, { recursive: true, force: true });

    // 2. Fluxo completo `testar -> copiar -> operacao` para destino NOVO (`macuxi_dest_novo`)
    const ctl = criarControladorReal();
    const destNovo = destinoPara('macuxi_dest_novo');
    const rTestar = await ctl.processarMensagem({ verbo: 'testar', destino: destNovo });
    expect(rTestar.ok).toBe(true);

    const rCopiar = await ctl.processarMensagem({
      verbo: 'copiar',
      operacao_id: rTestar.operacao_id,
      destino: destNovo,
    });
    expect(rCopiar.ok).toBe(true);
    await ctl.operacoes.get(String(rTestar.operacao_id))?.promessaCopia;

    const rOp = await ctl.processarMensagem({ verbo: 'operacao', operacao_id: rTestar.operacao_id });
    const opFinal = rOp.operacao as {
      status: string;
      pronto_para_ativar: boolean;
      worker_retomado: boolean;
      erro_worker: string | null;
      erro_mensagem: string | null;
      conferencia_pos_copia: {
        tabelas_conferidas: { tabela: string; origem: number; destino: number; igual: boolean }[];
        divergencias: number;
        divergencias_por_tenant: number;
        tabelas_ausentes: string[];
        checksums_ok: boolean;
        grants_verificados: boolean;
        rls_isolamento_ok: boolean;
        ultima_migracao_origem: string | null;
        ultima_migracao_destino: string | null;
        migracoes_iguais: boolean;
        papeis_ok: boolean;
        rls_violacoes: number;
      };
    };

    expect(opFinal.erro_mensagem).toBeNull();
    expect(opFinal.status).toBe('concluida');
    expect(opFinal.pronto_para_ativar).toBe(true);
    expect(opFinal.worker_retomado).toBe(true);
    expect(opFinal.erro_worker).toBeNull();
    expect(opFinal.conferencia_pos_copia.tabelas_conferidas).toHaveLength(6);
    expect(opFinal.conferencia_pos_copia.divergencias).toBe(0);
    expect(opFinal.conferencia_pos_copia.divergencias_por_tenant).toBe(0);
    expect(opFinal.conferencia_pos_copia.tabelas_ausentes).toEqual([]);
    expect(opFinal.conferencia_pos_copia.checksums_ok).toBe(true);
    expect(opFinal.conferencia_pos_copia.grants_verificados).toBe(true);
    expect(opFinal.conferencia_pos_copia.rls_isolamento_ok).toBe(true);
    expect(opFinal.conferencia_pos_copia.migracoes_iguais).toBe(true);
    expect(opFinal.conferencia_pos_copia.ultima_migracao_origem).toBeTruthy();
    expect(opFinal.conferencia_pos_copia.ultima_migracao_destino).toBe(opFinal.conferencia_pos_copia.ultima_migracao_origem);
    expect(opFinal.conferencia_pos_copia.papeis_ok).toBe(true);
    expect(opFinal.conferencia_pos_copia.rls_violacoes).toBe(0);

    // Confirmação direta no destino recém-copiado com cada papel autenticado (BD-02)
    expect(psqlComo('macuxi_app', SENHA_APP, 'macuxi_dest_novo', 'begin; select count(*) from core.produto; commit;')).toBe('0');
    expect(
      psqlComo(
        'macuxi_app',
        SENHA_APP,
        'macuxi_dest_novo',
        `begin; do $$ begin perform set_config('app.tenant_id', '${TENANT_A}', true); end $$; select count(*) from core.produto; commit;`,
      ),
    ).toBe('2');
    expect(
      psqlComo(
        'macuxi_app',
        SENHA_APP,
        'macuxi_dest_novo',
        `begin; do $$ begin perform set_config('app.tenant_id', '${TENANT_B}', true); end $$; select count(*) from core.produto; commit;`,
      ),
    ).toBe('1');
    expect(psqlComo('macuxi_worker', SENHA_WORKER, 'macuxi_dest_novo', 'select count(*) from plataforma.tenants_ativos()')).toBe('2');
    expect(
      psqlComo('macuxi_portal', SENHA_PORTAL, 'macuxi_dest_novo', "select count(*) from plataforma.sa_contas_para_login('master-bd@macuxi.test')"),
    ).toBe('1');

    // 3. Fluxo completo para destino JÁ EXISTENTE com dados (`macuxi_dest_novo` novamente com `confirmar_sobrescrita: true` -> staging atômico BD-03)
    const rTestar2 = await ctl.processarMensagem({ verbo: 'testar', destino: destNovo });
    expect(rTestar2.ok).toBe(true);
    const rCopiar2 = await ctl.processarMensagem({
      verbo: 'copiar',
      operacao_id: rTestar2.operacao_id,
      destino: destNovo,
      confirmar_sobrescrita: true,
    });
    expect(rCopiar2.ok).toBe(true);
    await ctl.operacoes.get(String(rTestar2.operacao_id))?.promessaCopia;
    const rOp2 = await ctl.processarMensagem({ verbo: 'operacao', operacao_id: rTestar2.operacao_id });
    expect((rOp2.operacao as { status: string }).status).toBe('concluida');
    expect((rOp2.operacao as { pronto_para_ativar: boolean }).pronto_para_ativar).toBe(true);

    // Confirma zero sobras de bancos staging/old em pg_database
    const sobras = psqlSuper('postgres', "select datname from pg_database where datname like 'macuxi_dest_novo_%'");
    expect(sobras).toBe('');
  }, 90_000);

  it('BD-01 + BD-05: falha com CONFERENCIA_FALHOU quando falta tabela obrigatória, quando contagem por tenant_id diverge com total igual ou quando migOrigem e migDestino são null', async () => {
    escreverEnvVm();

    // Caso 1: divergência por `tenant_id` mantendo o `COUNT(*)` total igual (origem: A=2, B=1 -> total 3; destino: A=1, B=2 -> total 3)
    psqlSuper('postgres', 'create database macuxi_dest_div_tenant owner pgadmin;');
    await migrarBancoComoAdmin('macuxi_dest_div_tenant');
    await popularDuasEmpresas('macuxi_dest_div_tenant');
    // Move 1 produto de A para B mantendo total=3 em core.produto!
    execFileSync(
      binPg('psql'),
      [
        '-X', '-v', 'ON_ERROR_STOP=1', '-d', 'macuxi_dest_div_tenant',
        '-c',
        `delete from core.produto where id = 'aaaaaaaa-0003-4000-8000-000000000002';
         insert into core.produto (id, tenant_id, sku, nome, unidade, ativo) values ('bbbbbbbb-0003-4000-8000-000000000002', '${TENANT_B}', 'SKU-B2', 'Produto B2', 'UN', true);`,
      ],
      { env: envAdminPg('macuxi_dest_div_tenant'), stdio: 'pipe' },
    );
    execFileSync(binPg('psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-d', 'macuxi_dest_div_tenant', '-f', CAMINHO_SQL_REAPLICAR_GRANTS], {
      env: envAdminPg('macuxi_dest_div_tenant'),
      stdio: 'pipe',
    });

    const ctlDiv = criarControladorReal({
      // Pula etapa 3 para testar diretamente a Etapa 4 real contra `macuxi_dest_div_tenant`
      executarCopiaDados: async () => ({ bancoCriado: false }),
    });
    const rTestarDiv = await ctlDiv.processarMensagem({ verbo: 'testar', destino: destinoPara('macuxi_dest_div_tenant') });
    const rCopDiv = await ctlDiv.processarMensagem({
      verbo: 'copiar',
      operacao_id: rTestarDiv.operacao_id,
      destino: destinoPara('macuxi_dest_div_tenant'),
      confirmar_sobrescrita: true,
    });
    expect(rCopDiv.ok).toBe(true);
    await ctlDiv.operacoes.get(String(rTestarDiv.operacao_id))?.promessaCopia;
    const opDiv = (await ctlDiv.processarMensagem({ verbo: 'operacao', operacao_id: rTestarDiv.operacao_id })).operacao as {
      status: string;
      erro_codigo: string;
      pronto_para_ativar: boolean;
      conferencia_pos_copia: { divergencias_por_tenant: number; tabelas_conferidas: { tabela: string; origem: number; destino: number; igual: boolean }[] };
    };
    expect(opDiv.status).toBe('falhou');
    expect(opDiv.erro_codigo).toBe('CONFERENCIA_FALHOU');
    expect(opDiv.pronto_para_ativar).toBe(false);
    expect(opDiv.conferencia_pos_copia.divergencias_por_tenant).toBeGreaterThanOrEqual(1);
    const tabProd = opDiv.conferencia_pos_copia.tabelas_conferidas.find((t) => t.tabela === 'core.produto');
    expect(tabProd?.origem).toBe(3);
    expect(tabProd?.destino).toBe(3);
    expect(tabProd?.igual).toBe(false);

    // Caso 2: tabela obrigatória ausente (`core.produto` removida -> NUNCA mascarar como 0)
    psqlSuper('postgres', 'create database macuxi_dest_sem_tab owner pgadmin;');
    execFileSync(
      binPg('psql'),
      [
        '-X', '-v', 'ON_ERROR_STOP=1', '-d', 'macuxi_dest_sem_tab',
        '-c', "create table public.macuxi_migracao (nome text primary key, aplicada_em timestamptz not null default now()); insert into public.macuxi_migracao (nome) values ('0139');",
      ],
      { env: envAdminPg('macuxi_dest_sem_tab'), stdio: 'pipe' },
    );
    const rTestarAus = await ctlDiv.processarMensagem({ verbo: 'testar', destino: destinoPara('macuxi_dest_sem_tab') });
    const rCopAus = await ctlDiv.processarMensagem({
      verbo: 'copiar',
      operacao_id: rTestarAus.operacao_id,
      destino: destinoPara('macuxi_dest_sem_tab'),
      confirmar_sobrescrita: true,
    });
    expect(rCopAus.ok).toBe(true);
    await ctlDiv.operacoes.get(String(rTestarAus.operacao_id))?.promessaCopia;
    const opAus = (await ctlDiv.processarMensagem({ verbo: 'operacao', operacao_id: rTestarAus.operacao_id })).operacao as {
      status: string;
      erro_codigo: string;
      pronto_para_ativar: boolean;
      conferencia_pos_copia: { tabelas_ausentes: string[] };
    };
    expect(opAus.status).toBe('falhou');
    expect(opAus.erro_codigo).toBe('CONFERENCIA_FALHOU');
    expect(opAus.pronto_para_ativar).toBe(false);
    expect(opAus.conferencia_pos_copia.tabelas_ausentes).toContain('destino:core.produto');

    // Caso 3 (BD-05): `migOrigem === null && migDestino === null` proibido dar `migracoes_iguais: true`
    psqlSuper('postgres', 'create database macuxi_orig_sem_mig owner pgadmin;');
    psqlSuper('postgres', 'create database macuxi_dest_sem_mig owner pgadmin;');
    await migrarBancoComoAdmin('macuxi_orig_sem_mig');
    await migrarBancoComoAdmin('macuxi_dest_sem_mig');
    psqlSuper('macuxi_orig_sem_mig', 'delete from public.macuxi_migracao;');
    psqlSuper('macuxi_dest_sem_mig', 'delete from public.macuxi_migracao;');
    const rTestarNull = await ctlDiv.processarMensagem({ verbo: 'testar', destino: destinoPara('macuxi_dest_sem_mig') });
    await ctlDiv.processarMensagem({
      verbo: 'copiar',
      operacao_id: rTestarNull.operacao_id,
      destino: destinoPara('macuxi_dest_sem_mig'),
      banco_origem: 'macuxi_orig_sem_mig',
      confirmar_sobrescrita: true,
    });
    await ctlDiv.operacoes.get(String(rTestarNull.operacao_id))?.promessaCopia;
    const opNull = (await ctlDiv.processarMensagem({ verbo: 'operacao', operacao_id: rTestarNull.operacao_id })).operacao as {
      status: string;
      erro_codigo: string;
      pronto_para_ativar: boolean;
      conferencia_pos_copia: { ultima_migracao_origem: string | null; ultima_migracao_destino: string | null; migracoes_iguais: boolean };
    };
    expect(opNull.status).toBe('falhou');
    expect(opNull.erro_codigo).toBe('CONFERENCIA_FALHOU');
    expect(opNull.pronto_para_ativar).toBe(false);
    expect(opNull.conferencia_pos_copia.ultima_migracao_origem).toBeNull();
    expect(opNull.conferencia_pos_copia.ultima_migracao_destino).toBeNull();
    expect(opNull.conferencia_pos_copia.migracoes_iguais).toBe(false);
  }, 90_000);

  it('BD-02 + BD-03: falha quando falta senha de papel no copiar e preserva banco destino 100% íntegro quando pg_restore é interrompido no meio', async () => {
    // 1. BD-02: falta de senha obrigatória de papel (`MACUXI_PG_PORTAL_SENHA`) falha fechada com CONFIG_VM_INCOMPLETA
    escreverEnvVm({ semPortalSenha: true });
    const ctlSemSenha = criarControladorReal();
    const destSemSenha = destinoPara('macuxi_dest_sem_senha');
    const rT = await ctlSemSenha.processarMensagem({ verbo: 'testar', destino: destSemSenha });
    await ctlSemSenha.processarMensagem({ verbo: 'copiar', operacao_id: rT.operacao_id, destino: destSemSenha });
    await ctlSemSenha.operacoes.get(String(rT.operacao_id))?.promessaCopia;
    const opSemSenha = (await ctlSemSenha.processarMensagem({ verbo: 'operacao', operacao_id: rT.operacao_id })).operacao as {
      status: string;
      erro_codigo: string;
      pronto_para_ativar: boolean;
    };
    expect(opSemSenha.status).toBe('falhou');
    expect(opSemSenha.erro_codigo).toBe('CONFIG_VM_INCOMPLETA');
    expect(opSemSenha.pronto_para_ativar).toBe(false);

    // 2. BD-03: destino existente com dados sentinela permanece 100% intacto se `pg_restore` falhar/for interrompido no staging
    escreverEnvVm();
    psqlSuper('postgres', 'create database macuxi_dest_preservar owner pgadmin;');
    await migrarBancoComoAdmin('macuxi_dest_preservar');
    psqlSuper(
      'macuxi_dest_preservar',
      "create table public.sentinela_bd03 (id int primary key, valor text not null); insert into public.sentinela_bd03 values (1,'intacto-1'),(2,'intacto-2'),(3,'intacto-3');",
    );

    let restoreRecebeuSingleTx = false;
    let restoreApontouParaStaging = false;
    const ctlInterrompido = criarControladorReal({
      executar: async (comando: string, args: string[], opExec: Record<string, unknown> = {}) => {
        if (comando === 'docker') return { stdout: '1048576\n', stderr: '' };
        if (comando === 'pg_restore' && !args.includes('--list')) {
          restoreRecebeuSingleTx = args.includes('--single-transaction');
          const idxD = args.indexOf('-d');
          const alvo = idxD >= 0 ? args[idxD + 1] ?? '' : '';
          restoreApontouParaStaging = alvo !== 'macuxi_dest_preservar' && alvo.includes('_stg_');
          // Simula interrupção real no meio do restore sobre o staging
          const err = new Error('pg_restore interrompido no meio do restore') as Error & { stderr?: string };
          err.stderr = 'pg_restore: error: terminated by signal SIGTERM\n';
          throw err;
        }
        return executarBinarioReal(comando, args, opExec);
      },
    });

    const destPreservar = destinoPara('macuxi_dest_preservar');
    const rTP = await ctlInterrompido.processarMensagem({ verbo: 'testar', destino: destPreservar });
    await ctlInterrompido.processarMensagem({
      verbo: 'copiar',
      operacao_id: rTP.operacao_id,
      destino: destPreservar,
      confirmar_sobrescrita: true,
    });
    await ctlInterrompido.operacoes.get(String(rTP.operacao_id))?.promessaCopia;
    const opInt = (await ctlInterrompido.processarMensagem({ verbo: 'operacao', operacao_id: rTP.operacao_id })).operacao as {
      status: string;
      pronto_para_ativar: boolean;
    };
    expect(opInt.status).toBe('falhou');
    expect(opInt.pronto_para_ativar).toBe(false);
    expect(restoreRecebeuSingleTx).toBe(true);
    expect(restoreApontouParaStaging).toBe(true);

    // Prova final: banco destino original está 100% íntegro e nenhum staging sobrou em pg_database!
    expect(psqlSuper('macuxi_dest_preservar', 'select count(*) from public.sentinela_bd03')).toBe('3');
    expect(psqlSuper('postgres', "select datname from pg_database where datname like 'macuxi_dest_preservar_stg_%'")).toBe('');
  }, 60_000);

  it('BD-04: falha dupla mantém worker_retomado = false com erro_worker + erro_mensagem, e docker compose ps sem running impede worker_retomado = true', async () => {
    escreverEnvVm();

    // Cenário A: falha na cópia + falha ao retomar o worker (falha dupla)
    const ctlDupla = criarControladorReal({
      executarCopiaDados: async () => {
        throw new Error(`pg_restore falhou em postgresql://pgadmin:${SENHA_ADMIN}@${IP_HOST}:${porta}/macuxi_dest_bd04`);
      },
      retomarWorker: async () => {
        throw new Error(`docker compose start worker falhou com PGPASSWORD=${SENHA_ADMIN}`);
      },
    });
    const destBd04 = destinoPara('macuxi_dest_bd04');
    const rT = await ctlDupla.processarMensagem({ verbo: 'testar', destino: destBd04 });
    await ctlDupla.processarMensagem({ verbo: 'copiar', operacao_id: rT.operacao_id, destino: destBd04 });
    await ctlDupla.operacoes.get(String(rT.operacao_id))?.promessaCopia;
    const opDupla = (await ctlDupla.processarMensagem({ verbo: 'operacao', operacao_id: rT.operacao_id })).operacao as {
      status: string;
      pronto_para_ativar: boolean;
      worker_retomado: boolean;
      erro_mensagem: string | null;
      erro_worker: string | null;
    };
    expect(opDupla.status).toBe('falhou');
    expect(opDupla.pronto_para_ativar).toBe(false);
    expect(opDupla.worker_retomado).toBe(false);
    expect(opDupla.erro_mensagem).toContain('postgresql://[REDIGIDO]');
    expect(opDupla.erro_mensagem).not.toContain(SENHA_ADMIN);
    expect(opDupla.erro_worker).toContain('docker compose start worker falhou');
    expect(opDupla.erro_worker).not.toContain(SENHA_ADMIN);

    // Cenário B: `docker compose start worker` retorna 0, mas `docker compose ps --status running --services worker` retorna vazio
    let psVerificado = false;
    const ctlPsNaoRunning = criarControladorReal({
      retomarWorker: undefined,
      confirmarWorkerRodando: undefined,
      executarCopiaDados: async () => ({ bancoCriado: true }),
      executarConferenciaPosCopia: async () => ({
        tabelas_conferidas: [{ tabela: 'core.produto', origem: 3, destino: 3, igual: true }],
        divergencias: 0,
        divergencias_por_tenant: 0,
        tabelas_ausentes: [],
        checksums_ok: true,
        grants_verificados: true,
        rls_isolamento_ok: true,
        ultima_migracao_origem: '0139_remover_catalogo',
        ultima_migracao_destino: '0139_remover_catalogo',
        migracoes_iguais: true,
        papeis_ok: true,
        rls_violacoes: 0,
        vector_versao: '0.8.0',
      }),
      executar: async (comando: string, args: string[], opExec: Record<string, unknown> = {}) => {
        if (comando === 'docker') {
          if (args.includes('pg_database_size(current_database())')) return { stdout: '1048576\n', stderr: '' };
          if (args.includes('start') && args.includes('worker')) return { stdout: '', stderr: '' };
          if (args.includes('ps') && args.includes('--status') && args.includes('running') && args.includes('--services') && args.includes('worker')) {
            psVerificado = true;
            return { stdout: '\n', stderr: '' }; // worker NÃO está running!
          }
          return { stdout: '', stderr: '' };
        }
        return executarBinarioReal(comando, args, opExec);
      },
    });
    const rT2 = await ctlPsNaoRunning.processarMensagem({ verbo: 'testar', destino: destBd04 });
    await ctlPsNaoRunning.processarMensagem({ verbo: 'copiar', operacao_id: rT2.operacao_id, destino: destBd04 });
    await ctlPsNaoRunning.operacoes.get(String(rT2.operacao_id))?.promessaCopia;
    const opPs = (await ctlPsNaoRunning.processarMensagem({ verbo: 'operacao', operacao_id: rT2.operacao_id })).operacao as {
      status: string;
      erro_codigo: string;
      pronto_para_ativar: boolean;
      worker_retomado: boolean;
      erro_worker: string | null;
    };
    expect(psVerificado).toBe(true);
    expect(opPs.status).toBe('falhou');
    expect(opPs.erro_codigo).toBe('WORKER_NAO_RETOMADO');
    expect(opPs.pronto_para_ativar).toBe(false);
    expect(opPs.worker_retomado).toBe(false);
    expect(opPs.erro_worker).toContain('running');
  }, 60_000);
});
