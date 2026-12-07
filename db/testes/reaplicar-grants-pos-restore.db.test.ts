/**
 * Prova real em PostgreSQL 16 da rotina oficial de reaplicação de GRANTs pós-restore (BD-02).
 * Dono: banco-dados.
 *
 * 1. Estático: confere que `db/sql/reaplicar-grants-pos-restore.sql` sincroniza `v_so_por_funcao` e `v_sem_leitura`
 *    com `db/src/excecoes.ts` (`TABELAS_SO_POR_FUNCAO` e `TABELAS_SEM_LEITURA`).
 * 2. Real em PG 16: executa `pg_dump --no-owner --no-privileges --enable-row-security` → `pg_restore --no-owner --no-privileges`
 *    em um banco novo (onde `public.macuxi_migracao` já vem preenchida), prova que antes da rotina `macuxi_app` falha
 *    com `42501` e `conferir-rls.sql` acusa violações, aplica `reaplicarGrantsPosRestore` 2 vezes (idempotência),
 *    e comprova:
 *    - `conferir-rls.sql` retorna 0 violações;
 *    - `macuxi_app` consulta `core.produto`/`core.cliente` com `app.tenant_id`, mantém isolamento RLS entre 2 empresas
 *      e vê 0 linhas sem `app.tenant_id`;
 *    - `macuxi_worker`, `macuxi_portal` e `macuxi_leitura` funcionam exatamente dentro do modelo de menor privilégio.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TABELAS_SEM_LEITURA, TABELAS_SO_POR_FUNCAO } from '../src/excecoes';
import { CAMINHO_SQL_REAPLICAR_GRANTS, lerSqlReaplicarGrantsPosRestore, reaplicarGrantsPosRestore } from '../src/grants-pos-restore';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { banco, semBanco } from './estado';
import { comCliente, comoPapel, emTransacao, erroDe } from './util';

const SQL_CONFERIR_RLS = readFileSync(new URL('../scripts/conferir-rls.sql', import.meta.url), 'utf8');
const SQL_GRANTS = lerSqlReaplicarGrantsPosRestore();

function binPg(nome: 'pg_dump' | 'pg_restore' | 'psql'): string {
  const pg16 = `/usr/lib/postgresql/16/bin/${nome}`;
  return existsSync(pg16) ? pg16 : nome;
}

const PG_DUMP = binPg('pg_dump');
const PG_RESTORE = binPg('pg_restore');
const PSQL = binPg('psql');

const temBinariosPg =
  spawnSync(PG_DUMP, ['--version'], { encoding: 'utf8' }).status === 0 &&
  spawnSync(PG_RESTORE, ['--version'], { encoding: 'utf8' }).status === 0 &&
  spawnSync(PSQL, ['--version'], { encoding: 'utf8' }).status === 0;

function extrairArraySql(sql: string, nomeVar: string): string[] {
  const re = new RegExp(`${nomeVar}\\s+CONSTANT\\s+text\\[\\]\\s*:=\\s*ARRAY\\[([\\s\\S]*?)\\];`, 'm');
  const bloco = re.exec(sql)?.[1] ?? '';
  return [...bloco.matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map((m) => m[1]!);
}

function trocarBancoNaUrl(urlStr: string, novoBanco: string): string {
  const u = new URL(urlStr);
  u.pathname = `/${novoBanco}`;
  return u.toString();
}

function filtrarToc(toc: string): string {
  return (
    toc
      .split(/\r?\n/)
      .filter((linha) => {
        const l = linha.trimStart();
        if (/^\d+;\s+\d+\s+\d+\s+(?:EXTENSION|EVENT TRIGGER)\b/.test(l)) return false;
        if (/^\d+;\s+\d+\s+\d+\s+COMMENT\s+-\s+EXTENSION\b/.test(l)) return false;
        if (/^\d+;\s+\d+\s+\d+\s+SCHEMA\s+-\s+public(?:\s|$)/.test(l)) return false;
        return true;
      })
      .join('\n')
      .trimEnd() + '\n'
  );
}

/** Remove parâmetros de sessão exclusivos de PG 17+ (ex.: transaction_timeout) ao restaurar em PG 16. */
function sanitizarSqlRestoreParaPg16(sql: string): string {
  return sql.replace(/^\s*SET\s+transaction_timeout\s*=\s*[^;]+;\s*$/gim, '-- SET transaction_timeout removido para PG 16');
}

describe('BD-02 rotina oficial de GRANTs pós-restore (estático)', () => {
  it('mantém v_so_por_funcao e v_sem_leitura sincronizados com db/src/excecoes.ts', () => {
    expect(CAMINHO_SQL_REAPLICAR_GRANTS.endsWith(join('db', 'sql', 'reaplicar-grants-pos-restore.sql'))).toBe(true);
    expect(SQL_GRANTS).toContain('BEGIN;');
    expect(SQL_GRANTS).toContain('COMMIT;');
    expect(extrairArraySql(SQL_GRANTS, 'v_so_por_funcao')).toEqual([...TABELAS_SO_POR_FUNCAO]);
    expect(extrairArraySql(SQL_GRANTS, 'v_sem_leitura')).toEqual([...TABELAS_SEM_LEITURA]);
  });
});

describe.skipIf(semBanco() || !temBinariosPg)('BD-02 reaplicar GRANTs pós-restore real em PostgreSQL 16', () => {
  it(
    'restaura dump --no-owner --no-privileges em banco novo, reaplica GRANTs idempotentemente e preserva RLS entre 2 empresas',
    async () => {
      const b = banco();
      const urlAdminOrigem = new URL(b.urlAdmin);
      const urlManutencao = trocarBancoNaUrl(b.urlAdmin, 'postgres');
      const nomeDestino = `macuxi_teste_grants_${randomBytes(4).toString('hex')}`;
      const urlAdminDestino = trocarBancoNaUrl(b.urlAdmin, nomeDestino);
      const urlAppDestino = trocarBancoNaUrl(b.urlApp, nomeDestino);
      const urlWorkerDestino = b.urlWorker ? trocarBancoNaUrl(b.urlWorker, nomeDestino) : null;
      const urlPortalDestino = b.urlPortal ? trocarBancoNaUrl(b.urlPortal, nomeDestino) : null;

      const envPg: NodeJS.ProcessEnv = {
        ...process.env,
        PGHOST: urlAdminOrigem.hostname,
        PGPORT: urlAdminOrigem.port || '5432',
        PGUSER: decodeURIComponent(urlAdminOrigem.username),
        PGPASSWORD: decodeURIComponent(urlAdminOrigem.password),
      };

      const dirTmp = mkdtempSync(join(tmpdir(), 'macuxi-bd02-'));
      const arqDump = join(dirTmp, 'origem.dump');
      const arqLista = join(dirTmp, 'restore.list');
      const arqSql = join(dirTmp, 'restore.sql');

      try {
        // 0. Ler extensões realmente instaladas na origem (respeita modo admin sem superusuário)
        const extensoesOrigem = await comCliente(b.urlAdmin, async (adminOrig) => {
          const r = await adminOrig.query<{ extname: string }>(
            "select extname from pg_extension where extname <> 'plpgsql' order by extname",
          );
          return r.rows.map((x) => x.extname);
        });

        // 1. Dump real da base migrada (com fixture dois-tenants) usando --no-owner --no-privileges --enable-row-security
        const dumpRes = spawnSync(
          PG_DUMP,
          ['--format=custom', '--no-owner', '--no-privileges', '--enable-row-security', '--file', arqDump, b.nome],
          { env: envPg, encoding: 'utf8', timeout: 120_000 },
        );
        expect(dumpRes.status, `pg_dump falhou: ${dumpRes.stderr}`).toBe(0);

        const listRes = spawnSync(PG_RESTORE, ['--list', arqDump], { env: envPg, encoding: 'utf8', timeout: 30_000 });
        expect(listRes.status, `pg_restore --list falhou: ${listRes.stderr}`).toBe(0);
        writeFileSync(arqLista, filtrarToc(listRes.stdout), 'utf8');

        // 2. Criar banco novo, espelhar extensões da origem e restaurar em transação única sem privilégios
        await comCliente(urlManutencao, async (adminPg) => {
          await adminPg.query(`create database ${nomeDestino}`);
        });
        await comCliente(urlAdminDestino, async (adminDest) => {
          const jaExistem = new Set(
            (await adminDest.query<{ extname: string }>('select extname from pg_extension')).rows.map((r) => r.extname),
          );
          const superusuario =
            (await adminDest.query<{ s: string }>("select current_setting('is_superuser') as s")).rows[0]?.s === 'on';
          for (const ext of extensoesOrigem) {
            if (jaExistem.has(ext)) continue;
            if (ext === 'vector' && !superusuario) continue;
            await adminDest.query(`create extension if not exists "${ext.replaceAll('"', '""')}"`);
          }
        });

        const sqlRes = spawnSync(
          PG_RESTORE,
          ['--use-list', arqLista, '--no-comments', '--no-owner', '--no-privileges', '-f', '-', arqDump],
          { env: envPg, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 120_000 },
        );
        expect(sqlRes.status, `pg_restore -f - falhou: ${sqlRes.stderr}`).toBe(0);
        writeFileSync(arqSql, sanitizarSqlRestoreParaPg16(sqlRes.stdout), 'utf8');

        const restoreRes = spawnSync(
          PSQL,
          ['-X', '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-d', nomeDestino, '-f', arqSql],
          { env: envPg, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120_000 },
        );
        expect(restoreRes.status, `psql restore falhou: ${restoreRes.stderr}`).toBe(0);

        // 3. Provar o problema ANTES da rotina: macuxi_migracao já preenchida, mas macuxi_app recebe 42501 e conferir-rls falha
        await comCliente(urlAdminDestino, async (adminDest) => {
          const migs = await adminDest.query<{ n: string }>('select count(*)::text as n from public.macuxi_migracao');
          expect(Number(migs.rows[0]?.n ?? 0)).toBeGreaterThanOrEqual(100);

          const violacoesAntes = await adminDest.query(SQL_CONFERIR_RLS);
          expect(violacoesAntes.rows.length).toBeGreaterThan(0);
        });

        await comCliente(urlAppDestino, async (appDest) => {
          const erroAntes = await erroDe(
            emTransacao(appDest, DOIS_TENANTS.A.tenantId, () => appDest.query('select id from core.produto limit 1')),
          );
          expect(erroAntes?.code).toBe('42501');
        });

        // 4. Executar a rotina oficial 2 vezes seguidas (100% idempotente mesmo com macuxi_migracao cheia)
        await comCliente(urlAdminDestino, async (adminDest) => {
          await reaplicarGrantsPosRestore(adminDest);
          await reaplicarGrantsPosRestore(adminDest);

          const violacoesDepois = await adminDest.query<{ tabela: string; problema: string }>(SQL_CONFERIR_RLS);
          expect(violacoesDepois.rows).toEqual([]);
        });

        // 5. Verificar macuxi_app: consulta core.produto e core.cliente com isolamento RLS entre 2 empresas + 0 linhas sem tenant_id
        await comCliente(urlAppDestino, async (appDest) => {
          const prodA = await emTransacao(appDest, DOIS_TENANTS.A.tenantId, () =>
            appDest.query<{ id: string; tenant_id: string }>('select id, tenant_id from core.produto'),
          );
          const prodB = await emTransacao(appDest, DOIS_TENANTS.B.tenantId, () =>
            appDest.query<{ id: string; tenant_id: string }>('select id, tenant_id from core.produto'),
          );
          const prodSemTenant = await emTransacao(appDest, '', () =>
            appDest.query<{ id: string }>('select id from core.produto'),
          );
          expect(prodA.rows.length).toBeGreaterThan(0);
          expect(prodB.rows.length).toBeGreaterThan(0);
          expect(prodA.rows.every((r) => r.tenant_id === DOIS_TENANTS.A.tenantId)).toBe(true);
          expect(prodB.rows.every((r) => r.tenant_id === DOIS_TENANTS.B.tenantId)).toBe(true);
          expect(prodSemTenant.rows).toEqual([]);

          const cliA = await emTransacao(appDest, DOIS_TENANTS.A.tenantId, () =>
            appDest.query<{ id: string; tenant_id: string }>('select id, tenant_id from core.cliente'),
          );
          const cliSemTenant = await emTransacao(appDest, '', () =>
            appDest.query<{ id: string }>('select id from core.cliente'),
          );
          expect(cliA.rows.length).toBeGreaterThan(0);
          expect(cliA.rows.every((r) => r.tenant_id === DOIS_TENANTS.A.tenantId)).toBe(true);
          expect(cliSemTenant.rows).toEqual([]);

          // Acessos bloqueados para macuxi_app
          const erroMig = await erroDe(appDest.query('select 1 from public.macuxi_migracao limit 1'));
          expect(erroMig?.code).toBe('42501');
          const erroSa = await erroDe(appDest.query('select 1 from plataforma.super_admin limit 1'));
          expect(erroSa?.code).toBe('42501');
        });

        // 6. Verificar macuxi_worker: lê plataforma.evento e executa plataforma.tenants_ativos(); bloqueado em core.produto e super_admin
        if (urlWorkerDestino) {
          await comCliente(urlWorkerDestino, async (workerDest) => {
            const ev = await workerDest.query('select id from plataforma.evento limit 1');
            expect(Array.isArray(ev.rows)).toBe(true);
            const ativos = await workerDest.query('select * from plataforma.tenants_ativos()');
            expect(ativos.rows.length).toBeGreaterThanOrEqual(2);
            const erroProd = await erroDe(workerDest.query('select id from core.produto limit 1'));
            expect(erroProd?.code).toBe('42501');
            const erroSa = await erroDe(workerDest.query('select id from plataforma.super_admin limit 1'));
            expect(erroSa?.code).toBe('42501');
          });
        }

        // 7. Verificar macuxi_portal: executa plataforma.sa_* e continua bloqueado em TODAS as tabelas
        if (urlPortalDestino) {
          await comCliente(urlPortalDestino, async (portalDest) => {
            const contas = await portalDest.query("select * from plataforma.sa_contas_para_login('inexistente@macuxi.test')");
            expect(Array.isArray(contas.rows)).toBe(true);
            const erroProd = await erroDe(portalDest.query('select id from core.produto limit 1'));
            expect(erroProd?.code).toBe('42501');
            const erroSa = await erroDe(portalDest.query('select id from plataforma.super_admin limit 1'));
            expect(erroSa?.code).toBe('42501');
          });
        }

        // 8. Verificar macuxi_leitura: lê core.produto do próprio tenant, bloqueado em coluna sensível e TABELAS_SEM_LEITURA
        await comCliente(urlAdminDestino, async (adminDest) => {
          await adminDest.query('begin');
          try {
            const prodLeituraA = await comoPapel<{ id: string; tenant_id: string }>(
              adminDest,
              'macuxi_leitura',
              'select id, tenant_id from core.produto',
              [],
              DOIS_TENANTS.A.tenantId,
            );
            expect(prodLeituraA.rows.length).toBeGreaterThan(0);
            expect(prodLeituraA.rows.every((r) => r.tenant_id === DOIS_TENANTS.A.tenantId)).toBe(true);

            const prodLeituraVazio = await comoPapel<{ id: string }>(
              adminDest,
              'macuxi_leitura',
              'select id from core.produto',
              [],
              '',
            );
            expect(prodLeituraVazio.rows).toEqual([]);

            const erroSenhaHash = await erroDe(
              comoPapel(adminDest, 'macuxi_leitura', 'select senha_hash from core.usuario limit 1', [], DOIS_TENANTS.A.tenantId),
            );
            expect(erroSenhaHash?.code).toBe('42501');

            const erroCredErp = await erroDe(
              comoPapel(adminDest, 'macuxi_leitura', 'select id from integracao.credencial_erp limit 1', [], DOIS_TENANTS.A.tenantId),
            );
            expect(erroCredErp?.code).toBe('42501');
          } finally {
            await adminDest.query('rollback');
          }
        });
      } finally {
        rmSync(dirTmp, { recursive: true, force: true });
        await comCliente(urlManutencao, async (adminPg) => {
          await adminPg.query(`drop database if exists ${nomeDestino} with (force)`);
        }).catch(() => undefined);
      }
    },
    120_000,
  );
});
