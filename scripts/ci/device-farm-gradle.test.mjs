import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const compilar = fileURLToPath(new URL('./device-farm/compilar-android.sh', import.meta.url));
const plugin = "Plugin Repositories (could not resolve plugin artifact 'org.gradle.toolchains.foojay-resolver-convention:org.gradle.toolchains.foojay-resolver-convention.gradle.plugin:1.0.0')";
const kotlin = '  > Could not find org.jetbrains.kotlin:kotlin-stdlib:2.2.21.';

for (const [nome, erro, inicial, segundo, tentativas] of [
  ['sucesso inicial', '', 0, 1, 1],
  ['plugin indisponível', plugin, 1, 0, 2],
  ['biblioteca indisponível', kotlin, 1, 0, 2],
  ['falha persistente encerra a compilação', plugin, 1, 1, 2],
  ['falha de compilação', 'Execution failed for task :app', 1, 0, 1],
  ['erro misto', kotlin + '\n> Task :app:compile FAILED', 1, 0, 1],
  ['artefato desconhecido', 'Could not find sdk.', 1, 0, 1],
  ['interrupção', kotlin, 130, 0, 1],
]) {
  test(nome, t => {
    const cwd = mkdtempSync(join(tmpdir(), 'fdv-gradle-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    writeFileSync(join(cwd, 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    writeFileSync(join(cwd, 'gradlew'), [
      '#!/bin/sh', 'echo "$*" >> tentativas',
      'if test "$1" = --refresh-dependencies; then exit "$SEGUNDO"; fi',
      'echo "$ERRO" >&2', 'exit "$INICIAL"', '',
    ].join('\n'), { mode: 0o700 });
    const r = spawnSync('bash', [compilar, 'assembleRelease', '--no-daemon'], {
      cwd, env: { RUNNER_TEMP: cwd, PATH: cwd + ':/usr/bin:/bin', ERRO: erro, INICIAL: String(inicial), SEGUNDO: String(segundo) },
    });
    assert.equal(r.status, tentativas === 1 ? inicial : segundo);
    const log = readFileSync(join(cwd, 'tentativas'), 'utf8').trim().split('\n');
    assert.deepEqual(log, ['assembleRelease --no-daemon', '--refresh-dependencies assembleRelease --no-daemon'].slice(0, tentativas));
  });
}
