import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// O job de governança roda antes de instalar dependências.
const github = new URL('../../.github/', import.meta.url);

test('os fluxos do GitHub Actions não leem nem repassam a senha do super-admin de produção', () => {
  const arquivos = readdirSync(github, { recursive: true, encoding: 'utf8' })
    .map((nome) => nome.replaceAll('\\', '/'))
    .filter((nome) => /^(?:workflows|actions)\/.*\.ya?ml$/i.test(nome));
  assert.ok(arquivos.includes('workflows/producao-publicar.yml'));
  for (const nome of arquivos) {
    assert.doesNotMatch(nome, /^workflows\/producao-super-admin\.ya?ml$/i);
    const fonte = readFileSync(new URL(nome, github), 'utf8');
    assert.ok(!/\b(?:PROD|MACUXI)_SUPERADMIN_SENHA\b/i.test(fonte), nome + ' usa a senha de super-admin');
  }
});
