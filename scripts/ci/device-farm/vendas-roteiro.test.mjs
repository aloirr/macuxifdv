import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { auditar } from './auditar.mjs';
import { casos } from './vendas.mjs';

const ler = arquivo => readFileSync(new URL('../../../' + arquivo, import.meta.url), 'utf8');
const roteiro = id => casos.find(c => c.id === id).passos;

test('as âncoras pertencem às rolagens reais do editor e da folha do item', () => {
  const editor = ler('modules/vendedor/app/screens/new-order-screen.tsx');
  assert.match(editor, /<ScrollView\s[^>]*testID="new-order"[^>]*>[\s\S]*?<AbaResumo\s[\s\S]*?<\/ScrollView>[\s\S]*?<BotoesDoResumoView/);
  const abas = ler('modules/vendedor/app/components/novo-pedido-abas.tsx');
  assert.match(abas, /testID="aba-entrega-conteudo"[\s\S]*?testID="observacao-entrega"[\s\S]*?testID="aba-resumo-conteudo"[\s\S]*?testID="observacao"/);
  const folha = ler('packages/ui/src/mobile/folha.tsx');
  assert.ok(folha.includes('testID={`${testID}-rolagem`}'));
  const item = ler('modules/vendedor/app/components/folha-do-item.tsx');
  assert.match(item, /evitarTeclado testID="popup-item"/);
  const saldo = item.match(/<View\s[^>]*testID="popup-item-estoque"[^>]*>/)?.[0];
  assert.ok(saldo && !saldo.includes('onPress'));
});

test('Campo e Gestão procuram a observação do pedido na aba Resumo antes do teclado e do rodapé', () => {
  for (const variante of ['campo', 'gestao']) {
    assert.deepEqual(roteiro('venda-abas-' + variante).slice(-8), [
      ['foto', 'entrega', 'aba-entrega-conteudo'], ['toque', 'avancar'],
      ['foto', 'resumo', 'aba-resumo-conteudo'], ['ache', 'observacao', { vertical: 'new-order' }],
      ['toque', 'observacao'], ['foto', 'teclado', 'observacao'], ['teclado'], ['foto', 'rodape', 'botoes-resumo'],
    ]);
    const lista = roteiro('venda-resumo-' + variante);
    for (const alvo of ['resumo-itens', 'resumo-entrega'])
      assert.deepEqual(lista.find(([op, id]) => op === 'ache' && id === alvo), ['ache', alvo, { vertical: 'new-order' }]);
  }
});

test('o ajuste mantém o valor de cada caso e exige o botão dentro da folha', () => {
  const campo = 'ajuste-popup-ALFA-001-campo-valor';
  for (const id of ['alcada-edicao', 'alcada-lista', 'venda-ajuste-campo', 'venda-ajuste-gestao']) {
    const lista = roteiro(id);
    const inicio = lista.findIndex(([op, alvo]) => op === 'toque' && alvo === campo);
    assert.deepEqual(lista.slice(inicio, inicio + 5), [
      ['toque', campo], ['escreva', campo, id.startsWith('alcada-') ? '12' : '1'],
      ['teclado', { alvo: 'popup-item-estoque', ancora: 'popup-item' }],
      ['ache', 'popup-item-confirmar', { vertical: 'popup-item-rolagem' }], ['toque', 'popup-item-confirmar'],
    ], id);
  }
});

test('a alçada só confirma depois de recolher o teclado sem perder a folha', async () => {
  const pacote = 'br.com.macuxi.campo';
  const lista = roteiro('alcada-edicao');
  const inicio = lista.findIndex(([op, alvo]) => op === 'teclado' && alvo?.ancora === 'popup-item');
  const caso = { id: 'alcada-edicao', passos: lista.slice(inicio, inicio + 3) };
  for (const fechar of [false, true]) {
    let teclado = true, aberta = true, rolou = false;
    const toques = [], relatorio = {};
    const d = {
      pacote: () => pacote,
      tecladoVisivel: () => teclado,
      esperar(id) { assert.ok(id === 'abrir-perfil' || d.procurar(id)); },
      procurar(id, visivel, area) {
        if (id === 'popup-item-rolagem' && aberta) return 'rolagem-do-item';
        if (id === 'popup-item-confirmar' && visivel)
          assert.deepEqual(area, { id: 'popup-item-rolagem', elementId: 'rolagem-do-item' });
        return aberta && (id === 'popup-item' || id === 'popup-item-estoque' || (id === 'popup-item-confirmar' && rolou));
      },
      tocar(id) {
        d.esperar(id);
        assert.equal(id, 'popup-item-confirmar');
        toques.push(id);
      },
      toques(id, n) {
        d.esperar(id);
        assert.equal(n, 1);
        assert.equal(id, 'popup-item-estoque');
        toques.push(id);
        teclado = false;
        aberta = !fechar;
      },
      rolar(opcoes, ancora, busca) {
        assert.ok(aberta && !teclado);
        assert.deepEqual(opcoes, { vertical: 'popup-item-rolagem' });
        assert.equal(busca.elementId, 'rolagem-do-item');
        rolou = true;
      },
    };
    const execucao = auditar(d, { pacote, casos: [caso], offline() {}, salvar() {} }, assert.fail, relatorio);
    if (fechar) {
      await assert.rejects(execucao, /parcial/);
      assert.equal(relatorio.pendencias[0].operacao, 'teclado');
      assert.deepEqual(toques, ['popup-item-estoque']);
    } else {
      await execucao;
      assert.deepEqual(toques, ['popup-item-estoque', 'popup-item-confirmar']);
    }
  }
});
