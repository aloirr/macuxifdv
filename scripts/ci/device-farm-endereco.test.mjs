import assert from 'node:assert/strict';
import { test } from 'node:test';
import { casos } from './device-farm/vendas.mjs';
import { capturarEtapa, recolherTeclado, seletor } from './device-farm/gestos.mjs';

for (const app of ['campo', 'gestao']) {
  const id = 'venda-endereco-' + app;
  const pacote = 'br.com.macuxi.' + app;
  const { passos } = casos.find(c => c.id === id);
  const i = passos.findIndex(([op, foto]) => op === 'foto' && foto === 'edicao');

  test(id + ' exige teclado e complemento focado antes e depois de receber a imagem', async () => {
    assert.deepEqual(passos[i - 1], ['escreva', 'endereco-complemento', 'Sala de teste']);
    assert.deepEqual(passos[i], ['foto', 'edicao', 'endereco-complemento']);
    for (const perda of ['', 'teclado-0', 'teclado-1', 'valor-0', 'valor-1']) {
      let fotos = 0;
      const d = {
        tecladoVisivel: () => perda !== 'teclado-' + fotos,
        procurar(alvo, visivel) {
          assert.equal(alvo, 'endereco-complemento-focado');
          assert.equal(visivel, true);
          return perda !== 'valor-' + fotos;
        },
        foto: () => ++fotos,
      };
      const captura = capturarEtapa(d, id + '-edicao');
      if (perda) await assert.rejects(captura, /Teclado ausente|Complemento indisponível/);
      else assert.equal(await captura, 1);
      assert.equal(fotos, perda.endsWith('-0') ? 0 : 1);
    }
    assert.equal(await capturarEtapa({ foto: () => 1 }, 'outro-edicao'), 1);
  });

  test(id + ' recolhe por um toque inerte e não prossegue se a edição se perder', async () => {
    const [acao, folha] = passos[i + 1];
    assert.equal(acao, 'teclado');
    assert.equal(folha.ancora, 'folha-endereco-pedido');
    assert.equal(folha.alvo, 'endereco-rotulo-complemento');
    assert.equal(folha.valor, 'endereco-complemento-preenchido');
    const toques = [];
    const d = {
      pacote: () => pacote, tecladoVisivel: () => false,
      procurar: alvo => alvo !== folha.valor,
      toques: (alvo, n) => toques.push([alvo, n]),
    };
    await assert.rejects(recolherTeclado(d, pacote, Infinity, folha), /Tela indisponível/);
    assert.deepEqual(toques, [[folha.alvo, 1]]);
  });
}

test('os seletores do complemento distinguem o rótulo inerte e o valor de teste na folha', () => {
  const rotulo = seletor('endereco-rotulo-complemento');
  assert.match(rotulo, /@clickable="false".+Complemento.+folha-endereco-pedido-rolagem.+count\(.+\) = 1$/);
  assert.doesNotMatch(rotulo, /EditText/);
  const valor = seletor('endereco-complemento-preenchido');
  assert.match(valor, /android\.widget\.EditText.+endereco-complemento.+@text="Sala de teste".+folha-endereco-pedido-rolagem/);
  assert.doesNotMatch(valor, /@focused/);
  assert.match(seletor('endereco-complemento-focado'), /@focused="true"/);
});
