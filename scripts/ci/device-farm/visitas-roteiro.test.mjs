import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditar } from './auditar.mjs';
import { capturarTeclado, recolherTeclado, seletor } from './gestos.mjs';
import { lotes } from './plano.mjs';
import { casos } from './visitas.mjs';

const pacote = 'br.com.macuxi.campo';
const roteiro = id => casos.find(c => c.id === id).passos;

const fachada = 'cliente-foto-ver-87758a09-e692-54eb-8bc6-85da99db0fd2';
const fotoPronta = 'visor-foto-carregada';
const pagina1 = 'visor-pdf-pagina-1', pagina2 = 'visor-pdf-pagina-2';

test('o anexo com e sem sinal usa somente a fachada da massa A', async () => {
  const { idFixo, idFotoTipoFachada } = await import('../../../db/src/ids.ts');
  assert.equal(fachada, 'cliente-foto-ver-' + idFotoTipoFachada(idFixo('aaaaaaaa', 0, 1)));
  for (const id of ['cliente-visor-foto', 'cliente-anexos-sem-sinal']) {
    const alvos = roteiro(id).filter(([op, alvo]) => op === 'toque' && alvo.includes('cliente-foto-ver-'));
    assert.deepEqual(alvos, [['toque', fachada]]);
  }
});

// O contêiner e a imagem podem estar montados antes da primeira renderização.
// Como no registrador real, só guardar a captura se o alvo estiver presente.
async function conferirVisor(app, caso, entrada, falha, esperadas) {
  const inicio = caso.passos.findIndex(([op, alvo]) => (op === 'toque' || op === 'rota') && alvo === entrada);
  assert.ok(inicio >= 0, caso.id);
  const trecho = { ...caso, passos: caso.passos.slice(inicio) };
  const pdf = caso.id === 'cliente-visor-pdf';
  const pacoteApp = 'br.com.macuxi.' + app;
  const fotos = [], gestos = [], relatorio = {};
  let pagina = 1, ampliada = false;
  const d = {
    pacote: () => pacoteApp,
    procurar(id) {
      const pronta = falha !== 'sem carga' && falha !== 'erro' && !(ampliada && falha === 'perdeu a imagem');
      if (id === fotoPronta) return !pdf && pronta;
      if (id === pagina1 || id === pagina2) return pdf && pronta && id === (pagina === 1 ? pagina1 : pagina2);
      if (id === 'visor-foto-erro') return falha === 'erro';
      if (id === 'visor-foto-imagem') return !pdf;
      return ['abrir-perfil', 'visor-foto', 'cliente-documentacao', 'cliente-resumo'].includes(id);
    },
    esperar(id) { assert.ok(d.procurar(id), id); },
    tocar() {}, rota() {},
    rolar() { if (falha !== 'mesma página') pagina = 2; },
    zoom(alvo) { gestos.push(alvo); ampliada = true; },
  };
  const registrar = (nome, alvo, tempo, rota) => {
    d.esperar(alvo);
    fotos.push([alvo, rota]);
  };
  const execucao = auditar(d, { pacote: pacoteApp, casos: [trecho], offline() {}, salvar() {} }, registrar, relatorio);
  if (falha) {
    await assert.rejects(execucao, /parcial/, falha);
    assert.equal(relatorio.pendencias[0].caso, caso.id);
  } else await execucao;
  assert.deepEqual(fotos, esperadas, caso.id + ' ' + falha);
  const pinça = !caso.id.startsWith('venda-foto-') && (!falha || falha === 'perdeu a imagem');
  assert.deepEqual(gestos, pinça ? [pdf ? 'visor-foto' : 'visor-foto-imagem'] : []);
}

for (const [app, perfil, foto, pdf, galeria, pedido] of [
  ['campo', 'vendedor', [6, 1], [8, 0], [13, 1], [12, 0]],
  ['campo', 'promotor', [17, 1], [16, 0], [21, 1]],
  ['gestao', 'gerente', [5, 1], [7, 1], [12, 0], [11, 0]],
  ['gestao', 'supervisor', [16, 0], [18, 0], [22, 1], [21, 0]],
]) {
  test('os visores de ' + perfil + ' exigem conteúdo carregado e troca de página no aparelho previsto', async () => {
    const plano = lotes(app);
    function abrir([lote, numero], id, entrada) {
      const grupo = plano[lote - 1][numero];
      assert.equal(grupo.perfil, perfil);
      const caso = grupo.casos.find(c => c.id === id);
      assert.ok(caso, id);
      return (falha, fotos) => conferirVisor(app, caso, entrada, falha, fotos);
    }
    const cliente = abrir(foto, 'cliente-visor-foto', fachada);
    const catalogo = abrir(galeria, 'produtos-galeria', 'galeria-foto-1');
    const documento = abrir(pdf, 'cliente-visor-pdf', '/pdf?arquivo=bbbbbbbb-0003-4000-8000-000000000001');
    const primeira = [pagina1, '/pdf'], segunda = [pagina2, undefined];
    const pronta = [fotoPronta, undefined], fachadaPronta = [fotoPronta, '/foto'];
    await cliente(null, [fachadaPronta, pronta, ['cliente-documentacao', undefined]]);
    await catalogo(null, [pronta, pronta]);
    await documento(null, [primeira, segunda, segunda, ['cliente-resumo', undefined]]);
    for (const visor of [cliente, catalogo, documento]) {
      await visor('sem carga', []);
      await visor('erro', []);
    }
    await documento('mesma página', [primeira]);
    await documento('perdeu a imagem', [primeira, segunda]);
    await cliente('perdeu a imagem', [fachadaPronta]);
    await catalogo('perdeu a imagem', [pronta]);
    if (pedido) {
      const editor = abrir(pedido, 'venda-foto-' + app, 'foto-ALFA-001');
      await editor(null, [pronta]);
      await editor('sem carga', []);
      await editor('erro', []);
    }
  });
}

test('o rótulo é único e não clicável dentro da rolagem do próprio modal', () => {
  for (const [id, folha, texto] of [
    ['rota-rotulo-cliente', 'rota-folha', 'Cliente'],
    ['novo-cliente-rotulo-nome', 'folha-novo-cliente', 'Nome'],
  ]) {
    const xpath = seletor(id);
    assert.ok(xpath.includes('ancestor::*[@resource-id="' + folha + '-rolagem"]'));
    assert.ok(xpath.includes('@text="' + texto + '"'));
    assert.match(xpath, /@clickable="false".+count\(.+\) = 1$/);
    assert.doesNotMatch(xpath, /EditText/);
    if (texto === 'Nome') assert.ok(xpath.includes('@text="Nome*"'));
  }
});

function modal(ancora, alvo, valor) {
  let aberta = true, teclado = true;
  const toques = [];
  return {
    pacote: async () => pacote,
    esperar: async () => {},
    procurar: async id => aberta && (id === 'novo-cliente-nome-focado'
      ? valor === 'novo-cliente-nome-preenchido' && teclado : [ancora, alvo, valor].includes(id)),
    tecladoVisivel: async () => teclado,
    // O Voltar nativo fecha a folha sem aplicar nem confirmar.
    ocultarTeclado: async () => { aberta = teclado = false; },
    toques: async (id, n) => {
      assert.equal(n, 1);
      assert.equal(id, alvo);
      toques.push(id);
      teclado = false;
    },
    foto: async () => Buffer.from('png'),
    toquesFeitos: toques,
  };
}

function executar(d, id, passos, registrar, relatorio = {}) {
  return auditar(d, { pacote, casos: [{ id, passos }], salvar() {}, offline() {} }, registrar, relatorio);
}

for (const id of ['rota-filtros', 'rota-gestao-filtros']) {
  test(id + ' recolhe o teclado sem fechar a folha e aplica a busca uma vez', async () => {
    const d = modal('rota-folha', 'rota-rotulo-cliente', 'rota-busca-preenchida');
    const procurar = d.procurar;
    let aplicou = 0;
    d.procurar = async alvo => alvo === 'rota-folha-ver'
      ? await procurar('rota-folha') && !await d.tecladoVisivel() : procurar(alvo);
    d.tocar = async alvo => { assert.equal(alvo, 'rota-folha-ver'); aplicou++; };
    const fotos = [];
    await executar(d, id, roteiro(id).slice(14, 18), async (_, alvo) => fotos.push(alvo));
    assert.deepEqual(d.toquesFeitos, ['rota-rotulo-cliente']);
    assert.deepEqual(fotos, ['rota-etiquetas']);
    assert.equal(aplicou, 1);
  });
}

test('novo cliente registra o teclado com o rodapé fixo e preserva o nome após recolher', async () => {
  const id = 'cliente-inclusao';
  const d = modal('novo-cliente-salvar', 'novo-cliente-rotulo-nome', 'novo-cliente-nome-preenchido');
  let fotos = 0;
  await executar(d, id, roteiro(id).slice(9, 11), async (nome, alvo) => {
    assert.equal(nome, 'cliente-inclusao-teclado');
    assert.equal(alvo, 'novo-cliente-salvar');
    await capturarTeclado(d, nome);
    fotos++;
  });
  assert.equal(fotos, 1);
  assert.deepEqual(d.toquesFeitos, ['novo-cliente-rotulo-nome']);
  assert.match(seletor('novo-cliente-nome-preenchido'), /novo-cliente-razao_social.+@text="Loja Teste FDV"/);
  assert.match(seletor('novo-cliente-nome-focado'), /novo-cliente-razao_social.+@text="Loja Teste FDV".+@focused="true"/);
});

test('a foto da inclusão exige o nome em foco e Salvar visíveis antes e depois da captura', async () => {
  for (const alvo of ['novo-cliente-nome-focado', 'novo-cliente-salvar']) {
    for (const depois of [false, true]) {
      let capturou = false;
      const d = {
        tecladoVisivel: async () => true,
        procurar: async (id, visivel) => {
          assert.equal(visivel, true);
          return id !== alvo || depois !== capturou;
        },
        foto: async () => { capturou = true; return Buffer.from('png'); },
      };
      await assert.rejects(capturarTeclado(d, 'cliente-inclusao-teclado'), /Nome ou rodapé/);
      assert.equal(capturou, depois);
    }
  }
});

test('sem rótulo visível, folha ou aplicativo, não toca nem tenta Voltar', async () => {
  const [, config] = roteiro('rota-gestao-filtros')[14];
  for (const falta of ['rota-rotulo-cliente', 'rota-folha', 'pacote']) {
    const d = modal('rota-folha', 'rota-rotulo-cliente', 'rota-busca-preenchida');
    const procurar = d.procurar;
    d.procurar = async id => id !== falta && procurar(id);
    if (falta === 'pacote') d.pacote = async () => 'outro';
    await assert.rejects(recolherTeclado(d, pacote, Infinity, config), /indisponível/);
    assert.deepEqual(d.toquesFeitos, []);
    assert.equal(await d.tecladoVisivel(), true);
  }
});

test('perda do nome, do app ou da folha após o toque mantém a etapa pendente', async () => {
  const id = 'cliente-inclusao';
  for (const falta of ['novo-cliente-nome-preenchido', 'novo-cliente-salvar', 'pacote']) {
    const d = modal('novo-cliente-salvar', 'novo-cliente-rotulo-nome', 'novo-cliente-nome-preenchido');
    const procurar = d.procurar;
    d.procurar = async alvo => (await d.tecladoVisivel() || alvo !== falta) && procurar(alvo);
    if (falta === 'pacote') d.pacote = async () => await d.tecladoVisivel() ? pacote : 'outro';
    const r = {};
    await assert.rejects(executar(d, id, roteiro(id).slice(10, 11), null, r), /parcial/);
    assert.equal(r.pendencias[0].operacao, 'teclado');
    assert.equal(d.toquesFeitos.length, 1);
  }
});

test('teclado persistente não provoca segundo toque ou Voltar', async () => {
  const [, config] = roteiro('rota-filtros')[14];
  const d = modal('rota-folha', 'rota-rotulo-cliente', 'rota-busca-preenchida');
  d.tecladoVisivel = async () => true;
  await assert.rejects(recolherTeclado(d, pacote, Infinity, config), /Teclado aberto/);
  assert.deepEqual(d.toquesFeitos, ['rota-rotulo-cliente']);
  assert.equal(await d.procurar('rota-folha'), true);
});
