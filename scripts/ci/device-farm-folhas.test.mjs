import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditar } from './device-farm/auditar.mjs';
import { capturarEtapa, seletor } from './device-farm/gestos.mjs';
import { casos as inicio } from './device-farm/inicio.mjs';
import { casos as visitas } from './device-farm/visitas.mjs';

const historico = visitas.find(c => c.id === 'cliente-historico');
const diagnosticos = ['campo', 'gestao'].map(app => inicio.find(c => c.id === 'inicio-diagnostico-' + app));
const teclado = caso => caso.passos.findIndex(([op]) => op === 'teclado');

for (const [alvo, campo, folha, texto] of [
  ['novo-cliente-rotulo-nome', 'novo-cliente-razao_social', 'folha-novo-cliente', 'Nome'],
  ['historico-rotulo-de', 'filtro-datas-de', 'folha-filtrar-notas', 'De'],
  ['gestor-rotulo-motivo', 'gestor-decidir-motivo', 'gestor-folha-decidir', 'Motivo'],
  ['endereco-rotulo-complemento', 'endereco-complemento', 'folha-endereco-pedido', 'Complemento'],
]) {
  test(texto + ' usa um único alvo inerte junto à entrada e só aceita texto legado sem o marcador', () => {
    const seletorDoRotulo = seletor(alvo);
    const marcador = '@resource-id="' + campo + '-rotulo"';
    assert.ok(seletorDoRotulo.includes('count(//*[' + marcador + ']) = 1'));
    assert.ok(seletorDoRotulo.includes('following-sibling::*[1][@resource-id="' + campo + '"]'));
    assert.ok(seletorDoRotulo.includes('not(//*[' + marcador + '])'));
    assert.ok(seletorDoRotulo.includes('ancestor::*[@resource-id="' + folha + '-rolagem"]'));
    assert.ok(seletorDoRotulo.includes('@text="' + texto + '"'));
    assert.match(seletorDoRotulo, /@clickable="false".+@focusable="false"/);
    assert.doesNotMatch(seletorDoRotulo, /EditText|Button/);
  });
}

function verificarRotulo(caso, folha, rotulo) {
  const { alvo, ancora } = caso.passos[teclado(caso)][1];
  assert.equal(ancora, folha);
  const xpath = seletor(alvo);
  assert.ok(xpath.includes('"' + folha + '-rolagem"'));
  assert.ok(xpath.includes('"' + rotulo + '"'));
  assert.match(xpath, /@clickable\s*=\s*"false"/);
  assert.match(xpath, /count\s*\(.+\)\s*=\s*1\b/);
  assert.doesNotMatch(xpath, /EditText|Button/);
}

test('Histórico recolhe pelo rótulo De, conserva a data impossível e só depois procura o erro', () => {
  const i = teclado(historico);
  verificarRotulo(historico, 'folha-filtrar-notas', 'De');
  assert.deepEqual(historico.passos[i - 1], ['escreva', 'campo:De', '31022026']);
  assert.deepEqual(historico.passos.slice(i + 1, i + 3), [
    ['ache', 'filtro-datas-erro'],
    ['foto', 'datas-invalidas', 'filtro-datas-erro'],
  ]);
  const valor = seletor(historico.passos[i][1].valor);
  assert.match(valor, /android\.widget\.EditText/);
  assert.match(valor, /@content-desc\s*=\s*"De"/);
  assert.match(valor, /@text\s*=\s*"31\/02\/2026"/);
  assert.ok(valor.includes('"filtro-datas"'));
});

test('a data preenchida deve mostrar erro de data inválida, nunca o aviso de campo vazio', async () => {
  assert.match(seletor('historico-data-invalida'), /filtro-datas-erro.+Data inicial inválida/);
  for (const perder of ['historico-data-invalida', 'historico-de-preenchido', 'teclado', null]) {
    let fotos = 0;
    const d = {
      foto: () => ++fotos,
      tecladoVisivel: () => !!fotos && perder === 'teclado',
      procurar: (alvo, visivel) => visivel && (!fotos || alvo !== perder),
    };
    const captura = capturarEtapa(d, 'cliente-historico-datas-invalidas');
    if (perder) await assert.rejects(captura, /Histórico/);
    else assert.equal(await captura, 1);
  }
});

test('o diagnóstico apenas observa o teclado, fecha a folha e desativa o suporte nas duas variantes', () => {
  for (const caso of diagnosticos) {
    const i = teclado(caso);
    verificarRotulo(caso, 'diagnostico-folha', 'O que aconteceu?');
    assert.deepEqual(caso.passos[i - 1], ['foto', 'teclado', 'diagnostico-descricao']);
    assert.deepEqual(caso.passos.slice(i + 1), [
      ['toque', 'diagnostico-fechar'], ['aguarde', 'profile'], ['ache', 'versao-app', 'cima'],
      ['toques', 'versao-app', 7], ['sumiu', 'diagnostico-alternar'], ['foto', 'fechado', 'versao-app'],
    ]);
    assert.ok(!caso.passos.some(([op, alvo]) => op === 'escreva' || alvo === 'diagnostico-confirmar'));
  }
});

for (const [app, caso] of [
  ['campo', historico], ['gestao', historico], ['campo', diagnosticos[0]], ['gestao', diagnosticos[1]],
]) {
  test(app + ' ' + caso.id + ' não usa Voltar e interrompe se perder o rótulo, a folha ou o valor', async () => {
    const i = teclado(caso);
    const passos = caso.passos.slice(i, i + 2);
    const { alvo, ancora, valor } = passos[0][1];
    const pacote = 'br.com.macuxi.' + app;
    for (const falta of [null, alvo, ancora, ...(valor ? [valor] : [])]) {
      const toques = [], relatorio = {};
      let aberto = true, prosseguiu = false;
      const d = {
        pacote: () => pacote, esperar() {}, tecladoVisivel: () => aberto,
        procurar(id, visivel) {
          if (id === 'filtro-datas-erro') {
            prosseguiu = true;
            return true;
          }
          if (id === valor) return !aberto && falta !== valor;
          assert.equal(visivel, true);
          if (id === alvo) return falta !== alvo;
          return id === ancora && (aberto || falta !== ancora);
        },
        toques(id, n) { toques.push([id, n]); aberto = false; },
        tocar(id) { assert.equal(id, 'diagnostico-fechar'); prosseguiu = true; },
      };
      const execucao = auditar(d, { pacote, casos: [{ id: caso.id, passos }], salvar() {}, offline() {} }, null, relatorio);
      if (falta) {
        await assert.rejects(execucao, /parcial/);
        assert.equal(relatorio.pendencias[0].operacao, 'teclado');
      } else await execucao;
      assert.deepEqual(toques, falta === alvo ? [] : [[alvo, 1]]);
      assert.equal(prosseguiu, !falta);
    }
  });
}
