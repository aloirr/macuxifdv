import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pacotes from '../../../apps/mobile/src/lib/pacotes-android.json' with { type: 'json' };

// O Device Farm recebe um ZIP contendo um único tarball Node. Sem npm install,
// código externo, credenciais, arquivos do workspace ou valores de workflow.
export function pacoteAppium(temporario, variante, isolado = false, plano = {}) {
  if (!['campo', 'gestao'].includes(variante)) throw new Error('Aplicativo inválido.');
  const cwd = mkdtempSync(join(temporario, 'appium-'));
  const pasta = join(cwd, 'package');
  mkdirSync(pasta);
  for (const arquivo of ['roteiro.mjs', 'gestos.mjs', 'permissoes.mjs'])
    copyFileSync(new URL(arquivo, import.meta.url), join(pasta, arquivo));
  if (isolado) {
    for (const arquivo of ['isolado', 'plano', 'auditar', 'inicio', 'visitas', 'vendas', 'modulos', 'documento'])
      copyFileSync(new URL(arquivo + '.mjs', import.meta.url), join(pasta, arquivo + '.mjs'));
    for (const item of ['db', 'pg', 'localhost.crt', 'localhost.key'])
      cpSync(join(temporario, 'fdv-local', item), join(pasta, item), { recursive: true, verbatimSymlinks: true });
  }
  writeFileSync(join(pasta, 'package.json'), JSON.stringify({
    name: 'macuxi', version: '1.0.0', private: true, scripts: { test: 'node roteiro.mjs' },
  }));
  const identificacao = isolado ? { versao: plano.versao, sha: plano.sha, lote: plano.lote, aparelhos: plano.aparelhos } : {};
  writeFileSync(join(pasta, 'app.json'), JSON.stringify({ variante, pacote: pacotes[variante], ...identificacao }));
  const opcoes = { cwd, env: { PATH: process.env.PATH }, stdio: 'pipe' };
  execFileSync('tar', ['-czf', 'macuxi.tgz', 'package'], opcoes);
  execFileSync('zip', ['-q', 'macuxi.zip', 'macuxi.tgz'], opcoes);
  copyFileSync(new URL('appium.yml', import.meta.url), join(cwd, 'appium.yml'));
  return [
    { tipoUpload: 'APPIUM_NODE_TEST_PACKAGE', nome: 'macuxi.zip', arquivo: join(cwd, 'macuxi.zip') },
    { tipoUpload: 'APPIUM_NODE_TEST_SPEC', nome: 'appium.yml', arquivo: join(cwd, 'appium.yml') },
  ];
}

// Uma especificação pequena por lote. O APK e o pacote com PostgreSQL são únicos por variante.
export function especificacaoLote(temporario, lote) {
  if (typeof lote !== 'string' || !/^(?:[1-9]|1[0-9]|2[0-2])$/.test(lote)) throw Error('Lote inválido.');
  const modelo = readFileSync(new URL('appium.yml', import.meta.url), 'utf8');
  const ponto = 'if test -f isolado.mjs; then node isolado.mjs; else node roteiro.mjs; fi';
  if (modelo.split(ponto).length !== 2) throw Error('Modelo do Appium divergente.');
  const nome = 'appium-lote-' + lote + '.yml';
  const arquivo = join(mkdtempSync(join(temporario, 'spec-')), nome);
  writeFileSync(arquivo, modelo.replace(ponto, 'node isolado.mjs --lote ' + lote), { flag: 'wx', mode: 0o600 });
  return { tipoUpload: 'APPIUM_NODE_TEST_SPEC', nome, arquivo };
}
