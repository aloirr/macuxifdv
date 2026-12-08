import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIR_PROD = path.join(RAIZ, 'scripts/deploy/producao');

describe('empacotamento offline, compose sem hardcode Magalu/GHCR e validação SHA256SUMS', () => {
  it('todos os scripts .sh de produção passam em bash -n sem erro de sintaxe', () => {
    for (const nome of ['empacotar-versao.sh', 'instalar-pacote.sh', 'macuxi-setup.sh', 'dbctl-materializar.sh']) {
      execFileSync('bash', ['-n', path.join(DIR_PROD, nome)], { stdio: 'pipe' });
    }
  });

  it('compose.yml não possui hardcode da Magalu, GHCR nem túnel Cloudflare obrigatório e usa disco local como padrão', () => {
    const compose = readFileSync(path.join(DIR_PROD, 'compose.yml'), 'utf8');
    assert.doesNotMatch(compose, /magaluobjects\.com/i);
    assert.doesNotMatch(compose, /ghcr\.io/i);
    assert.match(compose, /MACUXI_ARQUIVOS_DRIVER:\s*\$\{MACUXI_ARQUIVOS_DRIVER:-disco\}/);
    assert.match(compose, /MACUXI_S3_ENDPOINT:\s*\$\{MACUXI_S3_ENDPOINT:-\}/);
    assert.match(compose, /\.\/dados\/arquivos:\/dados\/arquivos/);
    assert.match(compose, /cloudflared:[\s\S]*?profiles:\s*\[tunel\]/);
  });

  it('instalar-pacote.sh não depende de git, ghcr.io nem PROD_SMTP_*', () => {
    const script = readFileSync(path.join(DIR_PROD, 'instalar-pacote.sh'), 'utf8');
    assert.doesNotMatch(script, /\bgit\s+(clone|pull|fetch)\b/);
    assert.doesNotMatch(script, /ghcr\.io/i);
    assert.doesNotMatch(script, /PROD_SMTP_/);
  });

  it('empacotar-versao.sh gera macuxifdv-<versao>.tar.gz + SHA256SUMS válido e instalar-pacote.sh recusa pacote adulterado', () => {
    const base = mkdtempSync(path.join(tmpdir(), 'fdv-pacote-offline-'));
    try {
      const versao = 'v1.0.70-teste';
      execFileSync(
        'bash',
        [path.join(DIR_PROD, 'empacotar-versao.sh'), '--versao', versao, '--saida', base, '--sem-docker'],
        { stdio: 'pipe' },
      );

      const tarPath = path.join(base, `macuxifdv-${versao}.tar.gz`);
      const sumsPath = path.join(base, 'SHA256SUMS');
      assert.equal(existsSync(tarPath), true);
      assert.equal(existsSync(sumsPath), true);

      // Lista conteúdo obrigatório do tarball
      const conteudo = execFileSync('tar', ['-tzf', tarPath], { encoding: 'utf8' });
      assert.match(conteudo, /MANIFEST\.json/);
      assert.match(conteudo, /deploy\/compose\.yml/);
      assert.match(conteudo, /deploy\/dbctl-servidor\.mjs/);
      assert.match(conteudo, /deploy\/instalar-pacote\.sh/);
      assert.match(conteudo, /deploy\/macuxi-setup\.sh/);
      assert.match(conteudo, /db\/migrations\//);

      // Verificação íntegra via instalar-pacote.sh --apenas-verificar passa (exit 0)
      execFileSync(
        'bash',
        [path.join(DIR_PROD, 'instalar-pacote.sh'), '--pacote', tarPath, '--checksums', sumsPath, '--apenas-verificar'],
        { stdio: 'pipe' },
      );

      // Adultera 1 byte do arquivo .tar.gz -> instalar-pacote.sh DEVE falhar!
      const bytes = readFileSync(tarPath);
      bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 0xff;
      writeFileSync(tarPath, bytes);

      assert.throws(() => {
        execFileSync(
          'bash',
          [path.join(DIR_PROD, 'instalar-pacote.sh'), '--pacote', tarPath, '--checksums', sumsPath, '--apenas-verificar'],
          { stdio: 'pipe' },
        );
      });
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('macuxi-setup.sh gera código temporário único e consulta status para --produto fdv', () => {
    const base = mkdtempSync(path.join(tmpdir(), 'fdv-cli-setup-'));
    try {
      const dirConfig = path.join(base, 'etc');
      const dirApp = path.join(base, 'opt');
      mkdirSync(dirConfig, { recursive: true, mode: 0o750 });
      mkdirSync(dirApp, { recursive: true, mode: 0o750 });
      const env = {
        ...process.env,
        MACUXI_DBCTL_SCRIPT: path.join(DIR_PROD, 'dbctl-servidor.mjs'),
        MACUXI_DBCTL_CONFIG_DIR: dirConfig,
        MACUXI_DIR: dirApp,
        MACUXI_DBCTL_AUDIT_LOG: path.join(base, 'audit.jsonl'),
      };

      const stOut = execFileSync('bash', [path.join(DIR_PROD, 'macuxi-setup.sh'), 'status', '--produto', 'fdv'], {
        env,
        encoding: 'utf8',
      });
      const st = JSON.parse(stOut);
      assert.equal(st.ok, true);
      assert.equal(st.produto, 'fdv');
      assert.equal(st.setup_concluido, false);

      const codOut = execFileSync('bash', [path.join(DIR_PROD, 'macuxi-setup.sh'), 'codigo', '--produto', 'fdv'], {
        env,
        encoding: 'utf8',
      });
      assert.match(codOut, /Código temporário \(FDV\):\s*[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}/);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
