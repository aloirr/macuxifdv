import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditar } from './device-farm/auditar.mjs';
import { capturarEtapa, seletor } from './device-farm/gestos.mjs';
import { casos } from './device-farm/modulos.mjs';

const roteiro = id => casos.find(c => c.id === id).passos;
const fotos = passos => passos.filter(([op]) => op === 'foto').map(([, nome]) => nome);
const pacote = 'br.com.macuxi.gestao';

function executar(id, passos, comandos, registrar, relatorio) {
  const d = { pacote: () => pacote, esperar() {}, ...comandos };
  return auditar(d, { pacote, casos: [{ id, passos }], salvar() {}, offline() {} }, registrar, relatorio);
}

test('o rodapé fixo só vale com o último campo na área rolável da pesquisa', async () => {
  const id = 'pesquisa-validacao';
  const passos = roteiro(id);
  const fim = passos.findIndex(([op, nome]) => op === 'foto' && nome === 'rodape');
  assert.deepEqual(fotos(passos), ['inicio', 'meio', 'anexo', 'rodape', 'confirmar-descarte', 'obrigatorias', 'corrigida']);
  assert.deepEqual(passos[fim], ['foto', 'rodape', 'pesquisa.descartar']);
  const enviar = passos.findIndex(([op, alvo]) => op === 'toque' && alvo === 'pesquisa.enviar');
  assert.deepEqual(passos.slice(enviar + 1), [
    ['foto', 'obrigatorias', 'pesquisa.pergunta-1.erro'],
    ['toque', 'pesquisa.pergunta-1.sim'],
    ['foto', 'corrigida', 'pesquisa.pergunta-1.sim'],
  ]);
  for (const disponivel of [true, false]) {
    let rolou = false;
    const capturas = [];
    const relatorio = {};
    const comandos = {
      procurar(alvo, visivel, area) {
        if (alvo === 'pesquisa.descartar') return true;
        if (alvo === 'pesquisa.responder') return 'formulario';
        return alvo === 'pesquisa.pergunta-9.codigo' && visivel && area?.elementId === 'formulario' && rolou && disponivel;
      },
      rolar(_, __, area) { rolou = area.elementId === 'formulario'; },
    };
    const tarefa = executar(id, passos.slice(fim - 1, fim + 1), comandos, nome => capturas.push(nome), relatorio);
    if (disponivel) await tarefa;
    else await assert.rejects(tarefa, /Roteiro parcial/);
    assert.equal(rolou, true);
    assert.deepEqual(capturas, disponivel ? ['pesquisa-validacao-rodape'] : []);
  }
});

test('a pesquisa precisa mostrar o último campo, rolar sozinha até o erro e limpar esse erro ao responder', async () => {
  assert.match(seletor('pesquisa-sim-marcado'), /pesquisa\.pergunta-1\.sim.+@checked="true"/);
  for (const [etapa, alvo] of [['rodape', 'pesquisa.pergunta-9.codigo'], ['rodape', 'pesquisa.enviar'],
    ['obrigatorias', 'pesquisa.pergunta-1.erro'], ['obrigatorias', 'pesquisa.pergunta-1'], ['corrigida', 'pesquisa-sim-marcado']]) {
    for (const perda of [0, 1, 2]) {
      let fotos = 0;
      const d = {
        foto: () => ++fotos,
        procurar(id, visivel, area) {
          if (id === 'pesquisa.responder') return 'area';
          if (id === 'pesquisa.descartar' || id === 'pesquisa.enviar') return visivel && (id !== alvo || fotos !== perda);
          if (id === 'pesquisa.pergunta-1.erro' && etapa === 'corrigida') return false;
          assert.equal(visivel, true);
          assert.equal(area.elementId, 'area');
          if (id === 'pesquisa.pergunta-1') assert.equal(area.inteiro, true);
          return id !== alvo || fotos !== perda;
        },
      };
      const captura = capturarEtapa(d, 'pesquisa-validacao-' + etapa);
      if (perda === 2) assert.equal(await captura, 1);
      else await assert.rejects(captura, /Pesquisa/);
      assert.equal(fotos, perda === 0 ? 0 : 1);
    }
  }
  await assert.rejects(capturarEtapa({ procurar: () => true, foto: assert.fail }, 'pesquisa-validacao-corrigida'), /Pesquisa/);
});

for (const acao of ['devolver', 'rejeitar']) {
  test(acao + ' exige orientação, motivo válido sem aviso residual e fechamento da folha', async () => {
    for (const [passo, id, residual] of [
      ['motivo', 'texto:Mínimo de 3 caracteres.', false],
      ['preenchido', 'gestor-motivo-preenchido', false],
      ['preenchido', 'contem:Escreva o motivo com pelo menos', true],
      ['retorno', 'gestor-folha-decidir', true],
    ]) {
      for (const perda of [0, 1, 2]) {
        let fotos = 0;
        const d = {
          foto: () => ++fotos, tecladoVisivel: () => false,
          procurar(alvo) {
            if (alvo === id) return fotos === perda ? residual : !residual;
            return !alvo.startsWith('contem:') && !alvo.startsWith('texto:');
          },
        };
        const captura = capturarEtapa(d, 'gestao-' + acao + '-' + passo);
        if (perda === 2) assert.equal(await captura, 1);
        else await assert.rejects(captura, /Decisão/);
        assert.equal(fotos, perda === 0 ? 0 : 1);
      }
    }
  });
  const id = 'gestao-' + acao;
  const passos = roteiro(id);
  const teclado = passos.findIndex(([op]) => op === 'teclado');

  test(id + ' exige o erro com motivo vazio e apenas volta depois de preencher', () => {
    assert.deepEqual(fotos(passos), ['decisoes', 'motivo', 'obrigatorio', 'teclado', 'preenchido', 'retorno']);
    const toques = passos.filter(([op]) => op === 'toque').map(([, alvo]) => alvo);
    assert.deepEqual(toques, ['prefixo:gestor-aprovacao-', 'gestor-decidir-' + acao, 'gestor-decidir-confirmar',
      'gestor-decidir-motivo', 'gestor-folha-decidir-rodape', 'gestor-folha-decidir-rodape']);
    assert.deepEqual(passos.slice(teclado - 5, teclado), [
      ['toque', 'gestor-decidir-confirmar'],
      ['foto', 'obrigatorio', 'contem:Escreva o motivo com pelo menos'],
      ['toque', 'gestor-decidir-motivo'],
      ['escreva', 'gestor-decidir-motivo', 'Revisar quantidade de teste'],
      ['foto', 'teclado', 'gestor-decidir-motivo'],
    ]);
    const rotulo = seletor('gestor-rotulo-motivo');
    assert.match(rotulo, /@clickable="false"/);
    assert.match(rotulo, /gestor-folha-decidir-rolagem/);
    assert.match(rotulo, /Motivo/);
    const valor = seletor('gestor-motivo-preenchido');
    assert.match(valor, /@resource-id="gestor-decidir-motivo"/);
    assert.match(valor, /@text="Revisar quantidade de teste"/);
  });

  test(id + ' não registra preenchido se a folha fechar ou o texto sumir', async () => {
    for (const falha of [null, 'rotulo', 'folha', 'texto']) {
      const toques = [], capturas = [];
      const comandos = {
        procurar(alvo) {
          if (alvo === 'gestor-folha-decidir') return !toques.length || falha !== 'folha';
          if (alvo === 'gestor-motivo-preenchido') return falha !== 'texto';
          return alvo === 'gestor-rotulo-motivo' && falha !== 'rotulo';
        },
        toques(alvo, quantidade) { toques.push([alvo, quantidade]); },
        tecladoVisivel: () => !toques.length,
      };
      const tarefa = executar(id, passos.slice(teclado, teclado + 2), comandos, (_, alvo) => capturas.push(alvo), {});
      if (falha) await assert.rejects(tarefa, /Roteiro parcial/);
      else await tarefa;
      assert.deepEqual(toques, falha === 'rotulo' ? [] : [['gestor-rotulo-motivo', 1]]);
      assert.deepEqual(capturas, falha ? [] : ['gestor-decidir-confirmar']);
    }
  });
}
