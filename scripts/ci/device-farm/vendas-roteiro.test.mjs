import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { auditar } from './auditar.mjs';
import { lotes } from './plano.mjs';
import { casos } from './vendas.mjs';

const ler = arquivo => readFileSync(new URL('../../../' + arquivo, import.meta.url), 'utf8');
const roteiro = id => casos.find(c => c.id === id).passos;

test('Rascunhos exige uma única prova de lista ou vazio na própria rota e mantém os três aparelhos', async () => {
  const caso = casos.find(c => c.id === 'venda-rascunhos');
  const rota = '/m/rascunhos';
  for (const [app, perfil, lote, numero] of [
    ['gestao', 'gerente', 5, 0], ['gestao', 'supervisor', 15, 1], ['campo', 'vendedor', 12, 1],
  ]) {
    const parte = lotes(app)[lote - 1][numero];
    assert.equal(parte.perfil, perfil);
    assert.ok(parte.casos.includes(caso));
    const pacote = 'br.com.macuxi.' + app;
    async function executar(estados, esperado) {
      const fotos = [], relatorio = {};
      const d = {
        pacote: () => pacote,
        rota(p, caminho) { assert.equal(p, pacote); assert.equal(caminho, rota); },
        esperar(id) { assert.ok(['abrir-perfil', 'rascunhos'].includes(id)); },
        procurar: id => estados.includes(id),
        tocar(id) { assert.equal(id, 'prefixo:rascunho-'); },
      };
      const registrar = (nome, alvo, tempo, caminho, id) => {
        assert.equal(id, caso.id);
        fotos.push([alvo, caminho]);
      };
      const execucao = auditar(d, { pacote, casos: [caso], offline() {}, salvar() {} }, registrar, relatorio);
      if (esperado) {
        await execucao;
        assert.deepEqual(fotos, esperado);
      } else {
        await assert.rejects(execucao, /parcial/);
        assert.deepEqual(relatorio.pendencias.map(p => [p.caso, p.operacao]), [[caso.id, 'foto']]);
      }
    }
    await executar(['rascunhos-vazio'], [['rascunhos-vazio', rota]]);
    await executar(['rascunhos-lista'], [['rascunhos-lista', rota], ['abas-pedido', undefined]]);
    await executar([]);
    await executar(['rascunhos-erro']);
    await executar(['rascunhos-vazio', 'rascunhos-lista']);
  }
});

function conferirEditor(editor) {
  assert.equal(editor.match(/testID="new-order"/g)?.length, 1);
  assert.equal(editor.match(/<AbaResumo\b/g)?.length, 1);
  assert.equal(editor.match(/<BotoesDoResumoView\b/g)?.length, 1);
  const lista = editor.match(/<ScrollView\b(?:(?!<\/?ScrollView\b)[\s\S])*?testID="new-order"\s*>([\s\S]*?)<\/ScrollView>([\s\S]*)/);
  assert.ok(lista, 'A âncora new-order deve pertencer ao ScrollView do pedido');
  if (!editor.includes('order-editor-acoes')) {
    // O roteiro também confere a revisão publicada, com o resumo declarado diretamente na lista.
    assert.match(lista[1], /<AbaResumo\s/);
    assert.match(lista[2], /<BotoesDoResumoView\b/);
    return;
  }
  const corpo = editor.match(/const corpo = \(([\s\S]*?)\n {2}\);/)?.[1];
  const acoes = editor.match(/const acoes = \(([\s\S]*?)\n {2}\);/)?.[1];
  assert.ok(corpo && acoes, 'Identifique o corpo e as ações do pedido');
  assert.match(corpo, /<AbaResumo\s/);
  assert.match(acoes, /testID="order-editor-acoes"[\s\S]*?<BotoesDoResumoView\b/);
  assert.match(lista[1], /^\s*\{rolarTudo \? topo : null\}\s*\{corpo\}\s*\{rolarTudo \? acoes : null\}\s*$/);
  assert.match(lista[2], /^\s*\{rolarTudo \? null : acoes\}/);
}

test('as âncoras pertencem às rolagens reais do editor e da folha do item', () => {
  const editor = ler('modules/vendedor/app/screens/new-order-screen.tsx');
  conferirEditor(editor);
  for (const item of ['testID="new-order"', '<AbaResumo', '<BotoesDoResumoView']) {
    assert.throws(() => conferirEditor(editor.replace(item, '')), assert.AssertionError);
  }
  if (editor.includes('order-editor-acoes')) {
    for (const trecho of ['{corpo}', '{rolarTudo ? acoes : null}', '{rolarTudo ? null : acoes}']) {
      assert.throws(() => conferirEditor(editor.replace(trecho, '')), assert.AssertionError);
    }
  }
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

// A e B têm árvores distintas. Só o catálogo de A é usado na sessão isolada.
test('a massa do filtro tem um único caminho em A, sem outro sistema, família, linha ou categoria', () => {
  const fixture = ler('db/seeds/fixtures/dois-tenants.ts');
  const nos = fixture.match(/'catalogo\.catalogo_no': \[([\s\S]*?)\n\s*\],/)?.[1];
  assert.ok(nos);
  assert.deepEqual(nos.split('\n').filter(l => l.includes('tA')).map(l => l.trim()), [
    "no(a('catalogo_no', 1), tA, null, 1, 'FREIOS', 'Freios'),",
    "no(a('catalogo_no', 2), tA, a('catalogo_no', 1), 2, 'FREIOS-PASTILHAS', 'Pastilhas'),",
  ]);
  const isolado = ler('scripts/ci/device-farm/dados-isolados.mjs');
  assert.doesNotMatch(isolado, /catalogo\.catalogo_no/);
  assert.match(isolado, /filiais\.rowCount !== \(\['vendedor', 'supervisor'\]\.includes\(perfil\) \? 2 : 1\)/);
});

const perfisFiltro = [
  ['campo', 'vendedor', 10, 1, true], ['campo', 'promotor', 19, 1, false],
  ['gestao', 'supervisor', 20, 0, true], ['gestao', 'gerente', 9, 1, false],
];
const filial = 'catalogo-filtro-filial-aaaaaaaa-000a-4000-8000-000000000001';
const item = 'catalogo-item-ALFA-001';
const saldo = 'catalogo-estoque-ALFA-001';

for (const [app, perfil, lote, aparelho, duas] of perfisFiltro) {
  test('o filtro de ' + perfil + ' mantém o aparelho e exige prova da grade e da escolha aplicável', async () => {
    const filtros = casos.filter(c => c.id.startsWith('produtos-filtro') && c.perfis.includes(perfil));
    assert.equal(filtros.length, 1);
    const [filtro] = filtros;
    const grupo = lotes(app)[lote - 1][aparelho];
    assert.equal(grupo.perfil, perfil);
    assert.ok(grupo.casos.includes(filtro));
    const pacote = 'br.com.macuxi.' + app;
    // Simula o executor real. A grade pode aparecer antes do saldo e a folha pode fechar sem aplicar.
    async function executar(falha, operacao) {
      let aberta = false, escolhida = false, aplicada = false;
      const fotos = [], toques = [], relatorio = {};
      const d = {
        pacote: () => pacote,
        procurar(id) {
          if (id === item) return falha !== 'sem item';
          if (id === saldo) return falha !== 'saldo provisório';
          if (id === 'catalogo-estoque-filial-ALFA-001') return duas ? falha !== 'sem saldo por filial' : falha === 'filial extra';
          if (id === 'catalogo-filtro') return duas ? falha !== 'sem botão' :
            falha === 'botão vazio' || (falha === 'botão tardio' && fotos.length > 0);
          if (id === 'catalogo-filtro-fechar') return aberta;
          if (id === 'catalogo-filtro-ver') return aberta && falha !== 'sem rodapé';
          if (id === 'catalogo-filtro-filial-todas') return aberta && falha !== 'sem grupo';
          if (id === filial) return aberta && falha !== 'sem filial';
          if (id === 'catalogo-etiqueta-filial') return falha === 'etiqueta antiga' || aplicada;
          return ['abrir-perfil', 'tab-catalogo-catalogo', 'catalogo-busca'].includes(id);
        },
        esperar(id) { assert.ok(d.procurar(id), id); },
        rolar() {}, // Um rodapé ausente não aparece ao esgotar as tentativas de rolagem.
        tocar(id) {
          d.esperar(id);
          toques.push(id);
          if (id === 'catalogo-filtro') aberta = true;
          if (id === filial) escolhida = true;
          if (id === 'catalogo-filtro-ver') {
            aberta = false;
            aplicada = escolhida && falha !== 'sem aplicação';
          }
        },
      };
      const registrar = (nome, alvo) => { d.esperar(alvo); fotos.push(alvo); };
      const execucao = auditar(d, { pacote, casos: [filtro], offline() {}, salvar() {} }, registrar, relatorio);
      if (falha) {
        await assert.rejects(execucao, /parcial/, falha);
        assert.equal(relatorio.pendencias.length, 1);
        assert.equal(relatorio.pendencias[0].operacao, operacao, falha);
        return;
      }
      await execucao;
      assert.deepEqual(relatorio.condicionais, []);
      assert.deepEqual(toques, duas ? ['tab-catalogo-catalogo', 'catalogo-filtro', filial, 'catalogo-filtro-ver'] : ['tab-catalogo-catalogo']);
      assert.deepEqual(fotos, duas ? ['catalogo-filtro-fechar', 'catalogo-filtro-ver', 'catalogo-etiqueta-filial'] : [saldo]);
    }
    await executar();
    assert.ok(filtro.passosBase);
    assert.ok(!filtro.passos.some(([acao]) => acao === 'se'));
    assert.deepEqual(filtro.passos.slice(0, 4), [
      ['menu', 'catalogo-catalogo'], ['aguarde', 'catalogo-busca'], ['aguarde', item],
      ['aguarde', duas ? 'catalogo-estoque-filial-ALFA-001' : saldo],
    ]);
    if (duas) assert.deepEqual(filtro.passos.slice(-3), [
      ['sumiu', 'catalogo-filtro-fechar'], ['aguarde', 'catalogo-busca'], ['foto', 'aplicado', 'catalogo-etiqueta-filial'],
    ]);
    await executar('sem item', 'aguarde');
    if (duas) {
      await executar('sem saldo por filial', 'aguarde');
      await executar('sem botão', 'toque');
      await executar('sem grupo', 'aguarde');
      await executar('sem filial', 'toque');
      await executar('sem rodapé', 'ache');
      await executar('etiqueta antiga', 'ausente');
      await executar('sem aplicação', 'foto');
    } else {
      await executar('saldo provisório', 'aguarde');
      await executar('filial extra', 'ausente');
      await executar('botão vazio', 'ausente');
      await executar('botão tardio', 'ausente');
    }
  });
}

const posicoesConsulta = [['campo', 'vendedor', 11, 0], ['gestao', 'gerente', 10, 1], ['gestao', 'supervisor', 20, 1]];

for (const [app, perfil, lote, indice] of posicoesConsulta) {
  test('Pedidos fecha o filtro antes de buscar no cabeçalho como ' + perfil, async () => {
    const parte = lotes(app)[lote - 1][indice];
    assert.equal(parte.perfil, perfil);
    const consultas = parte.casos.filter(c => c.id.startsWith('venda-consulta'));
    assert.equal(consultas.length, 1);
    if (app === 'gestao') assert.deepEqual(consultas[0].passos.find(([op]) => op === 'ache'),
      ['ache', 'orders-vendedor', { vertical: 'periodo-rolagem' }]);
    const pacote = 'br.com.macuxi.' + app;
    const gestao = app === 'gestao';
    async function conferir(temVendedor) {
      let tela = 'inicio', teclado = false, busca = '', saindo = '';
      const fotos = [], relatorio = {};
      const d = {
        pacote: () => pacote,
        procurar(id) {
          if (saindo) {
            assert.equal(id, saindo);
            saindo = '';
            return false;
          }
          if (tela === 'inicio') return ['abrir-perfil', 'tab-vendedor-pedidos'].includes(id);
          if (tela === 'filtro') return ['periodo-atalhos', 'periodo-rolagem'].includes(id) || (temVendedor && id === 'orders-vendedor');
          if (tela === 'vendedores') return id === 'orders-vendedor-menu';
          return ['orders', 'orders-busca', 'orders-filtro'].includes(id) || (id === 'orders-busca-resumo' && busca === '000003');
        },
        esperar(id) { assert.ok(d.procurar(id), id + ' ausente em ' + tela); },
        tocar(id) {
          d.esperar(id);
          if (id === 'orders-busca') teclado = true;
          else tela = { 'tab-vendedor-pedidos': 'pedidos', 'orders-filtro': 'filtro', 'orders-vendedor': 'vendedores' }[id];
        },
        preencher(id, valor) { d.esperar(id); assert.ok(teclado); busca = valor; },
        ocultarTeclado() { teclado = false; },
        tecladoVisivel: () => teclado,
        rolar({ vertical }) { assert.equal(vertical, 'periodo-rolagem'); },
        voltar() {
          assert.ok(['vendedores', 'filtro'].includes(tela));
          saindo = tela === 'vendedores' ? 'orders-vendedor-menu' : 'periodo';
          tela = tela === 'vendedores' ? 'filtro' : 'pedidos';
        },
      };
      const execucao = auditar(d, { pacote, casos: consultas, offline() {}, salvar() {} }, (nome, alvo) => {
        d.esperar(alvo);
        assert.equal(teclado, nome.endsWith('-teclado'));
        fotos.push(alvo);
      }, relatorio);
      if (gestao !== temVendedor) {
        await assert.rejects(execucao, /parcial/);
        assert.equal(relatorio.pendencias[0].operacao, gestao ? 'ache' : 'ausente');
        assert.deepEqual(fotos, []);
        return;
      }
      await execucao;
      assert.equal(tela, 'pedidos');
      assert.deepEqual(fotos, [...(gestao ? ['orders-vendedor-menu'] : []), 'orders-busca', 'orders-busca-resumo']);
    }
    await conferir(gestao);
    await conferir(!gestao);
  });
}
