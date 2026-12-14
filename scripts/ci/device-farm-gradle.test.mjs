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
const tarefa = 'Execution failed for task :app';
const assemble = 'assembleRelease --no-daemon';
const segunda = [assemble, 'espera 10', '--refresh-dependencies ' + assemble];
const terceira = [...segunda, 'espera 30', '--refresh-dependencies ' + assemble];

// Cada resposta é uma mensagem de erro (saída 1) ou o par [mensagem, código de saída].
const sucesso = ['', 0];
for (const [nome, respostas, esperado] of [
  ['sucesso inicial', [sucesso], [assemble]],
  ['plugin indisponível', [plugin, sucesso], segunda],
  ['biblioteca indisponível', [kotlin, sucesso], segunda],
  ['Foojay volta na terceira consulta', [plugin, plugin, sucesso], terceira],
  ['falha persistente de Foojay encerra a compilação', [plugin, plugin, plugin], terceira],
  ['Kotlin continua limitado a uma nova consulta', [kotlin, kotlin], segunda],
  ['falha diferente na segunda consulta', [plugin, kotlin], segunda],
  ['falha de compilação na segunda consulta', [plugin, tarefa], segunda],
  ['erro de Kotlin após Foojay', [plugin, 'e: falha de compilação\n' + plugin], segunda],
  ['interrupção na segunda consulta', [plugin, [plugin, 130]], segunda],
  ['falha de compilação', [tarefa], [assemble]],
  ['erro misto', [kotlin + '\n> Task :app:compile FAILED'], [assemble]],
  ['Foojay depois do início das tarefas', ['> Task :app:compile\n' + plugin], [assemble]],
  ['outra versão do plugin', [plugin.replace('1.0.0', '1.0.1')], [assemble]],
  ['artefato desconhecido', ['Could not find sdk.'], [assemble]],
  ['interrupção', [[kotlin, 130]], [assemble]],
]) {
  test(nome, t => {
    const cwd = mkdtempSync(join(tmpdir(), 'fdv-gradle-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    writeFileSync(join(cwd, 'sleep'), '#!/bin/sh\necho "espera $*" >> log\n', { mode: 0o700 });
    writeFileSync(join(cwd, 'gradlew'), [
      '#!/bin/sh', 'echo "$*" >> log', 'echo x >> chamadas',
      'case "$(wc -l < chamadas)" in',
      ...respostas.map((_, i) => `  ${i + 1}) echo "$ERRO${i}" >&2; exit "$STATUS${i}" ;;`),
      '  *) exit 99 ;;', 'esac', '',
    ].join('\n'), { mode: 0o700 });
    const env = { RUNNER_TEMP: cwd, PATH: cwd + ':/usr/bin:/bin' };
    respostas.forEach((resposta, i) => {
      const [erro, status] = Array.isArray(resposta) ? resposta : [resposta, 1];
      env[`ERRO${i}`] = erro;
      env[`STATUS${i}`] = String(status);
    });
    const r = spawnSync('bash', [compilar, 'assembleRelease', '--no-daemon'], { cwd, env });
    assert.equal(r.status, Number(env[`STATUS${respostas.length - 1}`]));
    assert.deepEqual(readFileSync(join(cwd, 'log'), 'utf8').trim().split('\n'), esperado);
  });
}
