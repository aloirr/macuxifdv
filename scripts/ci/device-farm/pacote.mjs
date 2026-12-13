import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pacotes from '../../../apps/mobile/src/lib/pacotes-android.json' with { type: 'json' };

// O Device Farm recebe um ZIP contendo um único tarball Node. Sem npm install,
// código externo, credenciais, arquivos do workspace ou valores de workflow.
export function pacoteAppium(temporario, variante, isolado = false) {
  if (!['campo', 'gestao'].includes(variante)) throw new Error('Aplicativo inválido.');
  const cwd = mkdtempSync(join(temporario, 'appium-'));
  const pasta = join(cwd, 'package');
  mkdirSync(pasta);
  copyFileSync(new URL('roteiro.mjs', import.meta.url), join(pasta, 'roteiro.mjs'));
  if (isolado) {
    copyFileSync(new URL('isolado.mjs', import.meta.url), join(pasta, 'isolado.mjs'));
    for (const item of ['db', 'pg', 'localhost.crt', 'localhost.key'])
      cpSync(join(temporario, 'fdv-local', item), join(pasta, item), { recursive: true, verbatimSymlinks: true });
  }
  writeFileSync(join(pasta, 'package.json'), JSON.stringify({
    name: 'macuxi', version: '1.0.0', private: true, scripts: { test: 'node roteiro.mjs' },
  }));
  writeFileSync(join(pasta, 'app.json'), JSON.stringify({ variante, pacote: pacotes[variante] }));
  const opcoes = { cwd, env: { PATH: process.env.PATH }, stdio: 'pipe' };
  execFileSync('tar', ['-czf', 'macuxi.tgz', 'package'], opcoes);
  execFileSync('zip', ['-q', 'macuxi.zip', 'macuxi.tgz'], opcoes);
  copyFileSync(new URL('appium.yml', import.meta.url), join(cwd, 'appium.yml'));
  return [
    { tipoUpload: 'APPIUM_NODE_TEST_PACKAGE', nome: 'macuxi.zip', arquivo: join(cwd, 'macuxi.zip') },
    { tipoUpload: 'APPIUM_NODE_TEST_SPEC', nome: 'appium.yml', arquivo: join(cwd, 'appium.yml') },
  ];
}
