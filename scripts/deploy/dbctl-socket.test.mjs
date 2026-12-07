import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  criarControladorDbctl,
  diagnosticarErroPg,
  filtrarTocRestore,
  iniciarServidorDbctl,
  TABELAS_CONFERENCIA_FDV,
} from './producao/dbctl-servidor.mjs';

const raiz = mkdtempSync(path.join(tmpdir(), 'macuxi-fdv-dbctl-sock-test-'));
after(() => rmSync(raiz, { recursive: true, force: true }));

function enviarUnix(socketPath, payload) {
  return new Promise((resolve, reject) => {
    const conn = net.createConnection(socketPath);
    let data = '';
    conn.setEncoding('utf8');
    conn.on('connect', () => conn.write(`${JSON.stringify(payload)}\n`));
    conn.on('data', (c) => {
      data += c;
    });
    conn.on('end', () => {
      try {
        resolve(JSON.parse(data.trim()));
      } catch (e) {
        reject(e);
      }
    });
    conn.on('error', reject);
  });
}

describe('macuxi-fdv-dbctl — timeout de socket após recebimento da linha JSON', () => {
  it('desliga conn.setTimeout(0) após receber \\n para não derrubar operações longas de preparar/ativar', async () => {
    const socketPath = path.join(raiz, 'fdv.sock');
    const srv = await iniciarServidorDbctl({
      socketPath,
      timeoutLeituraMs: 120,
      controlador: {
        async processarMensagem(req) {
          await new Promise((r) => setTimeout(r, 350));
          return { ok: true, verbo: req.verbo };
        },
      },
    });
    try {
      const res = await enviarUnix(socketPath, { verbo: 'preparar' });
      assert.deepEqual(res, { ok: true, verbo: 'preparar' });
    } finally {
      await srv.fechar();
    }
  });
});

describe('macuxi-fdv-dbctl — filtrarTocRestore (pgaudit, COMMENT - EXTENSION, SCHEMA - public, EVENT TRIGGER)', () => {
  it('remove EXTENSION, COMMENT - EXTENSION, SCHEMA - public e EVENT TRIGGER preservando objetos de aplicação', () => {
    const tocOriginal = [
      '; Archive created at 2026-12-07 10:00:00 UTC',
      '2; 3079 16401 EXTENSION - pgaudit ',
      '3; 3079 16402 EXTENSION - vector ',
      '4102; 0 0 COMMENT - EXTENSION pgaudit ',
      '4103; 0 0 COMMENT - EXTENSION vector ',
      '5; 2615 2200 SCHEMA - public pg_database_owner',
      '6; 2615 16500 SCHEMA - public_extra macuxi_admin',
      '7; 2615 16501 SCHEMA - plataforma macuxi_admin',
      '4200; 3466 16999 EVENT TRIGGER - audit_ddl postgres',
      '10; 1259 17001 TABLE plataforma tenant macuxi_admin',
      '20; 0 17001 TABLE DATA plataforma tenant macuxi_admin',
      '30; 3256 17009 POLICY plataforma tenant tenant_isolamento macuxi_admin',
    ].join('\n');

    const filtrado = filtrarTocRestore(tocOriginal);
    assert.ok(!filtrado.includes('EXTENSION - pgaudit'));
    assert.ok(!filtrado.includes('EXTENSION - vector'));
    assert.ok(!filtrado.includes('COMMENT - EXTENSION pgaudit'));
    assert.ok(!filtrado.includes('COMMENT - EXTENSION vector'));
    assert.ok(!filtrado.includes('SCHEMA - public pg_database_owner'));
    assert.ok(!filtrado.includes('EVENT TRIGGER - audit_ddl'));

    assert.ok(filtrado.includes('; Archive created at'));
    assert.ok(filtrado.includes('SCHEMA - public_extra macuxi_admin'));
    assert.ok(filtrado.includes('SCHEMA - plataforma macuxi_admin'));
    assert.ok(filtrado.includes('TABLE plataforma tenant macuxi_admin'));
    assert.ok(filtrado.includes('TABLE DATA plataforma tenant macuxi_admin'));
    assert.ok(filtrado.includes('POLICY plataforma tenant tenant_isolamento macuxi_admin'));
  });
});

describe('macuxi-fdv-dbctl — cópia com TOC filtrado, extensões, banco_origem e verbo inspecionar', () => {
  const DESTINO = {
    host: '10.42.0.55',
    porta: 5432,
    banco: 'macuxi_destino',
    volume_gib: 80,
    admin_usuario: 'pgadmin',
    admin_senha: 'SenhaForte#Teste2026',
  };

  it('filtra TOC no pg_restore (--list -> restore.list 0600 -> --use-list --no-comments), garante extensões e respeita banco_origem', async () => {
    const base = mkdtempSync(path.join(raiz, 'copia-toc-'));
    const dirApp = path.join(base, 'app');
    mkdirSync(dirApp, { recursive: true });
    writeFileSync(path.join(dirApp, 'banco.env'), 'MACUXI_PG_HOST=172.18.3.212\nMACUXI_PG_PORTA=5432\nMACUXI_PG_BANCO=macuxi\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'admin.env'), 'MACUXI_PG_ADMIN_USUARIO=pgadmin\nMACUXI_PG_ADMIN_SENHA=SenhaOrigem2026\n', { mode: 0o600 });

    const chamadas = [];
    let listaCapturada = null;
    let modoLista = null;

    const ctl = criarControladorDbctl({
      dirConfig: path.join(base, 'etc'),
      dirApp,
      dirTmpBase: path.join(base, 'tmp'),
      caminhoLock: path.join(base, 'vm.lock'),
      caminhoAuditoria: path.join(base, 'auditoria.jsonl'),
      conferirRota: false,
      validarCaPem: async () => undefined,
      pausarWorker: async () => undefined,
      retomarWorker: async () => undefined,
      executar: async (comando, args, op = {}) => {
        chamadas.push({ comando, args, pgDatabase: op?.env?.PGDATABASE ?? null });
        if (comando === 'psql') {
          const sql = args[args.indexOf('-c') + 1] ?? '';
          if (sql.includes('create extension if not exists unaccent')) {
            throw new Error('extension unaccent unavailable');
          }
          if (sql.includes("current_setting('server_version')")) return { stdout: '16.6|t|TLSv1.3|t|t|f\n', stderr: '' };
          if (sql.includes('pg_available_extensions')) return { stdout: '0.8.0\n', stderr: '' };
          if (sql.includes('pg_database where datname')) return { stdout: '1\n', stderr: '' };
          if (sql.includes('pg_roles where rolname in')) {
            return { stdout: 'macuxi_app|t|f|f|f\nmacuxi_portal|t|f|f|f\nmacuxi_worker|t|f|f|f\n', stderr: '' };
          }
          if (sql.includes('public.macuxi_migracao')) return { stdout: '0139_remover_catalogo\n', stderr: '' };
          return { stdout: '0\n', stderr: '' };
        }
        if (comando === 'pg_dump') return { stdout: '', stderr: '' };
        if (comando === 'pg_restore') {
          if (args.includes('--list')) {
            return {
              stdout: [
                '; Archive',
                '2; 3079 16401 EXTENSION - pgaudit ',
                '4102; 0 0 COMMENT - EXTENSION pgaudit ',
                '5; 2615 2200 SCHEMA - public pg_database_owner',
                '4200; 3466 16999 EVENT TRIGGER - audit_ddl postgres',
                '10; 1259 17001 TABLE plataforma tenant macuxi_admin',
              ].join('\n'),
              stderr: '',
            };
          }
          const idxList = args.indexOf('--use-list');
          assert.ok(idxList >= 0, 'pg_restore deve receber --use-list');
          const caminhoLista = args[idxList + 1];
          listaCapturada = readFileSync(caminhoLista, 'utf8');
          modoLista = statSync(caminhoLista).mode & 0o777;
          return { stdout: '', stderr: '' };
        }
        return { stdout: '1048576\n', stderr: '' };
      },
    });

    const rCopiar = await ctl.processarMensagem({
      verbo: 'copiar',
      destino: DESTINO,
      banco_origem: 'macuxi_homolog',
    });
    assert.equal(rCopiar.ok, true);
    const reg = ctl.operacoes.get(String(rCopiar.operacao_id));
    await reg?.promessaCopia;

    const rOp = await ctl.processarMensagem({ verbo: 'operacao', operacao_id: rCopiar.operacao_id });
    assert.equal(rOp.operacao.status, 'concluida');

    // Garantiu extensões vector, pgcrypto, pg_trgm e tentou unaccent sem abortar
    const sqlsExt = chamadas
      .filter((c) => c.comando === 'psql')
      .map((c) => c.args[c.args.indexOf('-c') + 1] ?? '');
    for (const ext of ['vector', 'pgcrypto', 'pg_trgm', 'unaccent']) {
      assert.ok(sqlsExt.some((s) => s.includes(`create extension if not exists ${ext}`)), `faltou extensão ${ext}`);
    }

    // pg_dump manteve --enable-row-security e usou banco_origem=macuxi_homolog
    const dumpCall = chamadas.find((c) => c.comando === 'pg_dump');
    assert.ok(dumpCall, 'pg_dump deve ser executado');
    assert.ok(dumpCall.args.includes('--enable-row-security'));
    assert.equal(dumpCall.pgDatabase, 'macuxi_homolog');

    // pg_restore usou --use-list + --no-comments e filtrou pgaudit/EVENT TRIGGER/SCHEMA public
    const restoreCall = chamadas.find((c) => c.comando === 'pg_restore' && c.args.includes('--use-list'));
    assert.ok(restoreCall, 'pg_restore com --use-list deve ser executado');
    assert.ok(restoreCall.args.includes('--no-comments'));
    assert.ok(restoreCall.args.includes('--clean'));
    assert.ok(restoreCall.args.includes('--if-exists'));
    assert.ok(restoreCall.args.includes('--no-owner'));
    assert.ok(restoreCall.args.includes('--no-privileges'));
    assert.ok(restoreCall.args.includes('--exit-on-error'));
    assert.equal(modoLista, 0o600);
    assert.ok(listaCapturada && !listaCapturada.includes('pgaudit'));
    assert.ok(listaCapturada && !listaCapturada.includes('EVENT TRIGGER'));
    assert.ok(listaCapturada && !listaCapturada.includes('SCHEMA - public'));
    assert.ok(listaCapturada && listaCapturada.includes('TABLE plataforma tenant'));

    // Etapa 4 (conferência) também consultou PGDATABASE = macuxi_homolog na origem
    const confOrigemCalls = chamadas.filter(
      (c) => c.comando === 'psql' && c.pgDatabase === 'macuxi_homolog' && (c.args[c.args.indexOf('-c') + 1] ?? '').includes("to_regclass('plataforma.tenant')"),
    );
    assert.ok(confOrigemCalls.length >= 1, 'conferência pós-cópia deve usar banco_origem');
  });

  it('verbo inspecionar lista todos os bancos não-template, classifica situações, retorna tabelas internas e bancos_origem', async () => {
    const base = mkdtempSync(path.join(raiz, 'inspecionar-'));
    const dirApp = path.join(base, 'app');
    mkdirSync(dirApp, { recursive: true });
    writeFileSync(path.join(dirApp, 'banco.env'), 'MACUXI_PG_HOST=172.18.3.212\nMACUXI_PG_PORTA=5432\nMACUXI_PG_BANCO=macuxi\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'admin.env'), 'MACUXI_PG_ADMIN_USUARIO=pgadmin\nMACUXI_PG_ADMIN_SENHA=SenhaOrigem2026\n', { mode: 0o600 });

    const ctl = criarControladorDbctl({
      dirConfig: path.join(base, 'etc'),
      dirApp,
      dirTmpBase: path.join(base, 'tmp'),
      caminhoLock: path.join(base, 'vm.lock'),
      caminhoAuditoria: path.join(base, 'auditoria.jsonl'),
      conferirRota: false,
      validarCaPem: async () => undefined,
      executar: async (comando, args, op = {}) => {
        if (comando !== 'psql') return { stdout: '', stderr: '' };
        const sql = args[args.indexOf('-c') + 1] ?? '';
        const idxD = args.indexOf('-d');
        const db = idxD >= 0 ? args[idxD + 1] : '';

        if (sql.includes('select datname, pg_database_size')) {
          return {
            stdout: [
              'macuxi_destino|52428800',
              'macuxi_prep|12582912',
              'outro_app|8388608',
              'vazio_db|7340032',
            ].join('\n'),
            stderr: '',
          };
        }
        if (sql.includes('select datname from pg_database')) {
          assert.equal(op?.env?.PGHOST, '172.18.3.212');
          return { stdout: 'macuxi\nmacuxi_homolog\n', stderr: '' };
        }
        if (sql.includes("to_regclass('public.macuxi_migracao')")) {
          if (db === 'macuxi_destino') return { stdout: '70|68|0|t|4\n', stderr: '' };
          if (db === 'macuxi_prep') return { stdout: '70|68|0|t|0\n', stderr: '' };
          if (db === 'outro_app') return { stdout: '12|0|0|f|0\n', stderr: '' };
          if (db === 'vazio_db') return { stdout: '0|0|0|f|0\n', stderr: '' };
        }
        if (sql.includes('public.macuxi_migracao')) {
          return { stdout: '0139_remover_catalogo\n', stderr: '' };
        }
        if (sql.includes('pg_total_relation_size')) {
          assert.equal(db, 'macuxi_destino');
          return {
            stdout: [
              'catalogo|produto|20971520|45000',
              'vendedor|pedido|10485760|12000',
            ].join('\n'),
            stderr: '',
          };
        }
        return { stdout: '', stderr: '' };
      },
    });

    const res = await ctl.processarMensagem({ verbo: 'inspecionar', destino: DESTINO });
    assert.equal(res.ok, true);
    assert.equal(res.banco_selecionado, 'macuxi_destino');
    assert.deepEqual(res.bancos_origem, ['macuxi', 'macuxi_homolog']);
    assert.deepEqual(
      res.bancos_destino.map((b) => [b.nome, b.situacao, b.tabelas_qtd, b.ultima_migracao, b.rls_violacoes]),
      [
        ['macuxi_destino', 'com_dados', 70, '0139_remover_catalogo', 0],
        ['macuxi_prep', 'preparado', 70, '0139_remover_catalogo', 0],
        ['outro_app', 'outro_sistema', 12, null, null],
        ['vazio_db', 'vazio', 0, null, null],
      ],
    );
    assert.deepEqual(res.tabelas, [
      { schema: 'catalogo', tabela: 'produto', tamanho_bytes: 20971520, linhas_estimadas: 45000 },
      { schema: 'vendedor', tabela: 'pedido', tamanho_bytes: 10485760, linhas_estimadas: 12000 },
    ]);
  });
});

describe('macuxi-fdv-dbctl — Etapa 4 segura (core.produto), ruído Docker Compose e sub-etapas vivas da Etapa 3', () => {
  const DESTINO = {
    host: '10.42.0.55',
    porta: 5432,
    banco: 'macuxi_destino',
    volume_gib: 80,
    admin_usuario: 'pgadmin',
    admin_senha: 'SenhaForte#Teste2026',
  };

  it('TABELAS_CONFERENCIA_FDV usa core.produto (nunca catalogo.produto) e lista as 6 tabelas reais do FDV', () => {
    assert.deepEqual(TABELAS_CONFERENCIA_FDV, [
      'plataforma.tenant',
      'plataforma.super_admin',
      'core.usuario',
      'core.cliente',
      'core.produto',
      'vendedor.pedido',
    ]);
    assert.ok(!TABELAS_CONFERENCIA_FDV.includes('catalogo.produto'));
  });

  it('Etapa 4 faz consulta em 2 passos (to_regclass antes de count(*)): tabela inexistente retorna 0 sem erro de parse', async () => {
    const base = mkdtempSync(path.join(raiz, 'etapa4-segura-'));
    const dirApp = path.join(base, 'app');
    mkdirSync(dirApp, { recursive: true });
    writeFileSync(path.join(dirApp, 'banco.env'), 'MACUXI_PG_HOST=172.18.3.212\nMACUXI_PG_PORTA=5432\nMACUXI_PG_BANCO=macuxi\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'admin.env'), 'MACUXI_PG_ADMIN_USUARIO=pgadmin\nMACUXI_PG_ADMIN_SENHA=SenhaOrigem2026\n', { mode: 0o600 });

    const sqlsExecutados = [];
    const ctl = criarControladorDbctl({
      dirConfig: path.join(base, 'etc'),
      dirApp,
      dirTmpBase: path.join(base, 'tmp'),
      caminhoLock: path.join(base, 'vm.lock'),
      caminhoAuditoria: path.join(base, 'auditoria.jsonl'),
      conferirRota: false,
      validarCaPem: async () => undefined,
      pausarWorker: async () => undefined,
      retomarWorker: async () => undefined,
      executar: async (comando, args) => {
        if (comando === 'psql') {
          const sql = args[args.indexOf('-c') + 1] ?? '';
          sqlsExecutados.push(sql);
          if (sql.includes("current_setting('server_version')")) return { stdout: '16.6|t|TLSv1.3|t|t|t\n', stderr: '' };
          if (sql.includes('pg_available_extensions')) return { stdout: '0.8.0\n', stderr: '' };
          if (sql.includes('pg_database where datname')) return { stdout: '1\n', stderr: '' };
          if (sql.includes('pg_roles where rolname in')) {
            return { stdout: 'macuxi_app|t|f|f|f\nmacuxi_portal|t|f|f|f\nmacuxi_worker|t|f|f|f\n', stderr: '' };
          }
          if (sql.includes('public.macuxi_migracao')) return { stdout: '0139_remover_catalogo\n', stderr: '' };
          if (sql.includes("extname = 'vector'")) return { stdout: '0.8.0\n', stderr: '' };

          // Simula que vendedor.pedido não existe: to_regclass retorna vazio e count(*) quebraria no parser PG
          const mReg = /select\s+to_regclass\('([^']+)'\)/i.exec(sql);
          if (mReg) {
            const tab = mReg[1];
            return { stdout: tab === 'vendedor.pedido' ? '\n' : `${tab}\n`, stderr: '' };
          }
          const mCnt = /^select\s+count\(\*\)\s+from\s+([a-z0-9_.]+)$/i.exec(sql.trim());
          if (mCnt) {
            const tab = mCnt[1];
            if (tab === 'vendedor.pedido') {
              const err = new Error('Command failed: psql');
              err.stderr = 'ERROR:  relation "vendedor.pedido" does not exist\n';
              throw err;
            }
            if (tab === 'core.produto') return { stdout: '45000\n', stderr: '' };
            return { stdout: '12\n', stderr: '' };
          }
          return { stdout: '0\n', stderr: '' };
        }
        if (comando === 'pg_dump') return { stdout: '', stderr: '' };
        if (comando === 'pg_restore') {
          if (args.includes('--list')) return { stdout: '; Archive\n10; 1259 17001 TABLE core produto macuxi_admin\n', stderr: '' };
          return { stdout: '', stderr: '' };
        }
        return { stdout: '1048576\n', stderr: '' };
      },
    });

    const rCopiar = await ctl.processarMensagem({ verbo: 'copiar', destino: DESTINO });
    assert.equal(rCopiar.ok, true);
    await ctl.operacoes.get(String(rCopiar.operacao_id))?.promessaCopia;

    const rOp = await ctl.processarMensagem({ verbo: 'operacao', operacao_id: rCopiar.operacao_id });
    assert.equal(rOp.operacao.status, 'concluida');
    const conf = rOp.operacao.conferencia_pos_copia;
    assert.equal(conf.divergencias, 0);

    const itemProduto = conf.tabelas_conferidas.find((t) => t.tabela === 'core.produto');
    assert.deepEqual(itemProduto, { tabela: 'core.produto', origem: 45000, destino: 45000, igual: true });

    const itemAusente = conf.tabelas_conferidas.find((t) => t.tabela === 'vendedor.pedido');
    assert.deepEqual(itemAusente, { tabela: 'vendedor.pedido', origem: 0, destino: 0, igual: true });

    // Garante que NENHUM SQL misturou to_regclass com `from ...` na mesma query e que count(*) não rodou para tabela ausente
    assert.ok(!sqlsExecutados.some((s) => s.includes('to_regclass') && s.includes('count(*)')));
    assert.ok(!sqlsExecutados.some((s) => /select\s+count\(\*\)\s+from\s+vendedor\.pedido/i.test(s)));
  });

  it('diagnosticarErroPg ignora ruído de progresso do Docker Compose (Container ... Creating/✔) e captura o erro real de stderr/stdout', () => {
    const ctx = { host: '10.42.0.55', porta: 5432, segredos: ['SenhaForte#Teste2026'] };

    // Caso 1: stderr só tem progresso do Docker Compose e o erro real veio no stdout
    const errStdout = new Error('Command failed: docker compose --env-file .env run --rm banco migrar up');
    errStdout.stderr = [
      ' Container opt-macuxi-banco-run-abc123  Creating',
      ' Container opt-macuxi-banco-run-abc123  Created',
      ' Network opt-macuxi_default  Starting',
      '✔ Container opt-macuxi-banco-run-abc123  Started',
      '⠋ Volume opt-macuxi_pg  Waiting',
    ].join('\n');
    errStdout.stdout = [
      'Conectando em 10.42.0.55:5432...',
      'ERROR:  permission denied for schema plataforma',
      'Linha auxiliar posterior',
    ].join('\n');
    const diag1 = diagnosticarErroPg(errStdout, ctx);
    assert.equal(diag1.codigo, 'ERRO_POSTGRESQL');
    assert.equal(diag1.mensagem, 'ERROR: permission denied for schema plataforma');
    assert.ok(!diag1.mensagem.includes('Creating'));

    // Caso 2: stderr tem ruído do Docker Compose seguido de FALHA/psql
    const errMisto = new Error('Command failed: docker compose ...');
    errMisto.stderr = [
      ' Container macuxi-banco-run-99  Creating',
      ' Container macuxi-banco-run-99  Created',
      'FALHA ao aplicar migração 0140_x.up.sql',
    ].join('\n');
    const diag2 = diagnosticarErroPg(errMisto, ctx);
    assert.equal(diag2.codigo, 'ERRO_POSTGRESQL');
    assert.equal(diag2.mensagem, 'FALHA ao aplicar migração 0140_x.up.sql');

    // Caso 3: stderr só tem ruído do Docker e stdout tem apenas mensagem comum (usa última linha útil)
    const errUltima = new Error('Command failed: docker compose ...');
    errUltima.stderr = ' Container macuxi-banco-run-77  Creating\n✔ Container macuxi-banco-run-77  Removed\n';
    errUltima.stdout = 'Iniciando rotina de migração\nMigração abortada por trava no banco destino\n';
    const diag3 = diagnosticarErroPg(errUltima, ctx);
    assert.equal(diag3.codigo, 'ERRO_POSTGRESQL');
    assert.equal(diag3.mensagem, 'Migração abortada por trava no banco destino');

    // Caso 4: somente ruído do Docker Compose e nada mais — nunca devolve Container ... Creating
    const errSoRuido = new Error('Command failed: docker compose ...');
    errSoRuido.stderr = ' Container macuxi-banco-run-1  Creating\n Container macuxi-banco-run-1  Created\n';
    const diag4 = diagnosticarErroPg(errSoRuido, ctx);
    assert.equal(diag4.codigo, 'ERRO_POSTGRESQL');
    assert.ok(!diag4.mensagem.includes('Creating'));
    assert.ok(!diag4.mensagem.includes('Container'));
  });

  it('Etapa 3 atualiza progresso_pct e etapas[2].detalhe em tempo real nos 4 sub-passos (45%, 55%, 68%, 76%)', async () => {
    const base = mkdtempSync(path.join(raiz, 'etapa3-subpassos-'));
    const dirApp = path.join(base, 'app');
    mkdirSync(dirApp, { recursive: true });
    writeFileSync(path.join(dirApp, 'banco.env'), 'MACUXI_PG_HOST=172.18.3.212\nMACUXI_PG_PORTA=5432\nMACUXI_PG_BANCO=macuxi\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'admin.env'), 'MACUXI_PG_ADMIN_USUARIO=pgadmin\nMACUXI_PG_ADMIN_SENHA=SenhaOrigem2026\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, '.env'), 'MACUXI_PG_APP_SENHA=App#2026\nMACUXI_PG_WORKER_SENHA=Wrk#2026\n', { mode: 0o600 });
    writeFileSync(path.join(dirApp, 'portal.env'), 'MACUXI_PG_PORTAL_SENHA=Prt#2026\n', { mode: 0o600 });

    const snapshotsEtapa3 = [];
    let operacaoIdAtual = null;
    const registrarSnapshot = (ctlRef) => {
      if (!operacaoIdAtual) return;
      const p = ctlRef.operacoes.get(operacaoIdAtual)?.progresso;
      if (!p || p.etapa_atual !== 3) return;
      const atual = { pct: p.progresso_pct, detalhe: p.etapas[2].detalhe };
      const ultimo = snapshotsEtapa3[snapshotsEtapa3.length - 1];
      if (!ultimo || ultimo.pct !== atual.pct || ultimo.detalhe !== atual.detalhe) {
        snapshotsEtapa3.push(atual);
      }
    };

    const ctl = criarControladorDbctl({
      dirConfig: path.join(base, 'etc'),
      dirApp,
      dirTmpBase: path.join(base, 'tmp'),
      caminhoLock: path.join(base, 'vm.lock'),
      caminhoAuditoria: path.join(base, 'auditoria.jsonl'),
      conferirRota: false,
      validarCaPem: async () => undefined,
      pausarWorker: async () => undefined,
      retomarWorker: async () => undefined,
      executar: async (comando, args) => {
        registrarSnapshot(ctl);
        if (comando === 'psql') {
          const sql = args[args.indexOf('-c') + 1] ?? '';
          if (sql.includes("current_setting('server_version')")) return { stdout: '16.6|t|TLSv1.3|t|t|t\n', stderr: '' };
          if (sql.includes('pg_available_extensions')) return { stdout: '0.8.0\n', stderr: '' };
          if (sql.includes('pg_database where datname')) return { stdout: '1\n', stderr: '' };
          if (sql.includes('pg_roles where rolname in')) {
            return { stdout: 'macuxi_app|t|f|f|f\nmacuxi_portal|t|f|f|f\nmacuxi_worker|t|f|f|f\n', stderr: '' };
          }
          if (sql.includes('public.macuxi_migracao')) return { stdout: '0139_remover_catalogo\n', stderr: '' };
          if (sql.includes("extname = 'vector'")) return { stdout: '0.8.0\n', stderr: '' };
          return { stdout: '0\n', stderr: '' };
        }
        if (comando === 'pg_dump') return { stdout: '', stderr: '' };
        if (comando === 'pg_restore') {
          if (args.includes('--list')) return { stdout: '; Archive\n10; 1259 17001 TABLE core produto macuxi_admin\n', stderr: '' };
          return { stdout: '', stderr: '' };
        }
        if (comando === 'docker') return { stdout: '1048576\n', stderr: '' };
        return { stdout: '', stderr: '' };
      },
    });

    const rCopiar = await ctl.processarMensagem({ verbo: 'copiar', destino: DESTINO });
    assert.equal(rCopiar.ok, true);
    operacaoIdAtual = String(rCopiar.operacao_id);
    await ctl.operacoes.get(operacaoIdAtual)?.promessaCopia;

    assert.deepEqual(snapshotsEtapa3, [
      { pct: 45, detalhe: 'Passo 1/4 · Preparando extensões e papéis no destino…' },
      { pct: 55, detalhe: 'Passo 2/4 · Gerando backup da origem (pg_dump)…' },
      { pct: 68, detalhe: 'Passo 3/4 · Restaurando tabelas no destino (pg_restore)…' },
      { pct: 76, detalhe: 'Passo 4/4 · Reaplicando papéis SCRAM e migrações…' },
    ]);
  });
});
