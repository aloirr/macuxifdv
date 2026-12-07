// Gate oficial de CI para os testes de scripts/deploy/*.test.mjs (BD-01..BD-05).
// Executado automaticamente pelo job `governanca` do ci.yml via `node --test scripts/ci/*.test.mjs`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR_DEPLOY = join(RAIZ, 'scripts', 'deploy');

test('package.json raiz declara script test:deploy apontando para scripts/deploy/*.test.mjs', () => {
  const pkg = JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts?.['test:deploy'], 'node --test scripts/deploy/*.test.mjs');
});

test('todos os testes em scripts/deploy/*.test.mjs passam sem PostgreSQL externo', () => {
  const arquivos = readdirSync(DIR_DEPLOY)
    .filter((nome) => nome.endsWith('.test.mjs'))
    .sort()
    .map((nome) => join('scripts', 'deploy', nome));

  assert.ok(arquivos.length >= 3, `esperado ao menos 3 arquivos de teste em scripts/deploy/, encontrado: ${arquivos.length}`);
  assert.ok(arquivos.includes(join('scripts', 'deploy', 'dbctl-preparo-copia.test.mjs')));
  assert.ok(arquivos.includes(join('scripts', 'deploy', 'dbctl-socket.test.mjs')));
  assert.ok(arquivos.includes(join('scripts', 'deploy', 'dbctl-virada-resiliente.test.mjs')));

  try {
    execFileSync(process.execPath, ['--test', ...arquivos], {
      cwd: RAIZ,
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 60_000,
    });
  } catch (err) {
    const stdout = err?.stdout ? String(err.stdout) : '';
    const stderr = err?.stderr ? String(err.stderr) : '';
    assert.fail(
      `Falha ao executar scripts/deploy/*.test.mjs (exit ${err?.status ?? 'desconhecido'}):\n${stdout}\n${stderr}`.trim(),
    );
  }
});
