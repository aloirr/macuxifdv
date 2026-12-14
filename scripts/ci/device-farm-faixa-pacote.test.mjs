import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { especificacaoLote } from './device-farm/pacote.mjs';
import { loteDoHost } from './device-farm/plano.mjs';

test('a faixa no pacote só abre o lote solicitado pela sua própria especificação', t => {
  const dir = mkdtempSync(join(tmpdir(), 'test-fdv-lotes-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const entradas = new Set();
  for (let n = 6; n <= 22; n++) {
    const numero = String(n);
    const spec = especificacaoLote(dir, numero);
    assert.equal(spec.tipoUpload, 'APPIUM_NODE_TEST_SPEC');
    const conteudo = readFileSync(spec.arquivo, 'utf8');
    assert.ok(conteudo.includes('node isolado.mjs --lote ' + n + '\n'));
    assert.doesNotMatch(conteudo, /else node roteiro/);
    entradas.add(spec.arquivo);
    assert.equal(loteDoHost('6-22', ['--lote', numero]), numero);
  }
  assert.equal(entradas.size, 17);
  for (const invalido of ['06','6-22','02','0','1;env','23','6\n',' 6',undefined,6]) {
    assert.throws(() => especificacaoLote(dir, invalido));
    assert.throws(() => loteDoHost('6-22', ['--lote', invalido]));
  }
});

test('não executa lote omitido, divergente ou fora da faixa e preserva o modo individual', () => {
  for (const args of [[],['--lote','5'],['--validar','vendedor'],['--lote','7','extra']])
    assert.throws(() => loteDoHost('6-22', args));
  for (const fora of ['6','23-22','05-22','1-25','1-2']) assert.throws(() => loteDoHost(fora,['--lote','6']));
  assert.equal(loteDoHost('6', []),'6');
  assert.equal(loteDoHost('', []),'');
  assert.equal(loteDoHost(undefined,['--validar','promotor']), undefined);
});
