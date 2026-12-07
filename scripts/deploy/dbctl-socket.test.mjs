import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { criarControladorDbctl, filtrarTocRestore, iniciarServidorDbctl } from './producao/dbctl-servidor.mjs';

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
