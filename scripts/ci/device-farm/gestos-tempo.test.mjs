import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appium, dirigir } from './roteiro.mjs';
import { achar } from './gestos.mjs';
import { auditar } from './auditar.mjs';
import { casos } from './plano.mjs';

const sync = casos.find(c => c.id === 'inicio-sync-completa');
const pacote = 'br.com.macuxi.campo';
const janela = { x: 0, y: 0, width: 600, height: 1000 };
const campo = { x: 100, y: 200, width: 400, height: 80 };
const itens = id => [{ 'element-6066-11e4-a52e-4f735466cecf': id }];

function cliente(consultar) {
  return appium(async (url, o) => {
    assert.ok(url.startsWith('http://127.0.0.1:4723/session'));
    const caminho = url.slice('http://127.0.0.1:4723/session'.length).replace(/^\/teste/, '');
    const dados = o.body && JSON.parse(o.body);
    const valor = await consultar(caminho, dados);
    return Response.json({ value: valor });
  });
}

test('a sessão de sincronização limita o idle do UiAutomator sem estender o prazo HTTP', async t => {
  const limites = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    limites.push(ms);
    return new AbortController().signal;
  });
  const sessoes = [], gestos = [];
  const d = cliente((caminho, dados) => {
    switch (caminho) {
      case '': sessoes.push(dados.capabilities.alwaysMatch); return { sessionId: 'teste' };
      case '/elements': return itens('botao');
      case '/element/botao/rect': return campo;
      case '/actions': gestos.push(dados.actions); return null;
      default: assert.fail(caminho);
    }
  });
  await d.abrir('campo.apk', 'teste', true, pacote, [sync]);
  const passo = sync.passos.find(([acao]) => acao === 'segure');
  assert.deepEqual(passo, ['segure', 'sync-now', 10500]);
  await d.segure(passo[1], passo[2]);
  assert.deepEqual(limites, [60000, 15000, 15000, 15000]);
  assert.equal(sessoes[0]['appium:settings[waitForIdleTimeout]'], 300);
  assert.equal(gestos.length, 1);
  assert.equal(gestos[0].length, 1);
  assert.equal(gestos[0][0].parameters.pointerType, 'touch');
  assert.deepEqual(gestos[0][0].actions, [
    { type: 'pointerMove', duration: 0, x: 300, y: 240 },
    { type: 'pointerDown', button: 0 },
    { type: 'pause', duration: 10500 },
    { type: 'pointerUp', button: 0 },
  ]);
});

test('a sessão básica conserva a espera de inatividade padrão', async () => {
  const d = cliente((caminho, dados) => {
    assert.equal(caminho, '');
    assert.ok(!('appium:settings[waitForIdleTimeout]' in dados.capabilities.alwaysMatch));
    return { sessionId: 'teste' };
  });
  await d.abrir('campo.apk', 'teste', true);
});

for (const falha of ['gesto', 'progresso', null]) {
  test('um toque longo não comprova o diálogo nem o término da sincronização — ' + (falha || 'captura'), async () => {
    let gestos = 0;
    const fotos = [], r = {};
    const d = cliente((caminho, dados) => {
      if (caminho === '/elements') {
        if (/sync-now-aviso-intervalo|sync-completa-fechar/.test(dados.value)) return [];
        return itens('botao');
      }
      if (caminho === '/element/botao/rect') return campo;
      if (caminho === '/element/botao/displayed') return true;
      if (caminho === '/window/rect') return janela;
      if (caminho === '/element/botao/click') return null;
      if (dados.script === 'mobile: getCurrentPackage') return pacote;
      if (caminho === '/actions') {
        gestos++;
        if (falha === 'gesto') throw Error('Tempo esgotado.');
        return null;
      }
      assert.fail(caminho);
    });
    const registrar = (nome, alvo) => {
      assert.equal(alvo, 'sync-completa');
      if (falha === 'progresso') throw Error('Diálogo ausente.');
      fotos.push(nome);
    };
    const ensaio = auditar(d, { pacote, casos: [sync], salvar() {}, offline() {} }, registrar, r);
    if (falha) {
      await assert.rejects(ensaio, /parcial/);
      assert.equal(r.pendencias[0].operacao, falha === 'gesto' ? 'segure' : 'foto');
      assert.deepEqual(fotos, []);
    } else {
      await ensaio;
      assert.deepEqual(fotos, ['inicio-sync-completa-progresso']);
    }
    assert.equal(gestos, 1);
  });
}

test('a busca vertical avança sem saltar a pergunta numérica e ignora elemento fora da janela', async () => {
  let y = 1120;
  const avancos = [];
  const d = cliente((caminho, dados) => {
    if (caminho === '/elements') return itens('numero');
    if (caminho === '/window/rect') return janela;
    if (caminho === '/element/numero/rect') return { ...campo, y };
    if (caminho === '/element/numero/displayed') return true;
    assert.equal(dados.script, 'mobile: scrollGesture');
    const [g] = dados.args;
    assert.ok(g.top + g.height <= janela.height * 0.7);
    assert.ok(g.speed > 0 && g.speed <= janela.height);
    assert.ok(g.height * g.percent < janela.height / 2);
    avancos.push(g.direction);
    y -= g.height * g.percent;
    return true;
  });
  await achar(d, 'pesquisa.pergunta-4.numero');
  assert.deepEqual(avancos, ['down']);
  assert.ok(y > 0 && y + campo.height < janela.height);
});

test('um alvo oculto não satisfaz a busca. O limite de cinco movimentos continua valendo', async () => {
  let roladas = 0;
  const d = cliente((caminho, dados) => {
    if (caminho === '/elements') return itens('oculto');
    if (caminho === '/window/rect') return janela;
    if (caminho === '/element/oculto/displayed') return false;
    if (caminho === '/element/oculto/rect') return campo;
    assert.equal(dados.script, 'mobile: scrollGesture');
    assert.equal(dados.args[0].direction, 'up');
    roladas++;
    return true;
  });
  await assert.rejects(achar(d, 'pesquisa.pergunta-1.erro', 'cima'), /Opção ausente/);
  assert.equal(roladas, 5);
});

for (const [vertical, alvo] of [['new-order', 'observacao'], ['popup-item-rolagem', 'popup-item-confirmar']]) {
  test('a busca rola somente o conteúdo de ' + vertical, async () => {
    const movimentos = [];
    const d = cliente((caminho, dados) => {
      if (caminho === '/elements') {
        if (dados.value === '//*[@resource-id="' + vertical + '"]') return itens('lista');
        assert.equal(dados.value, '//*[@resource-id="' + vertical + '"]//*[@resource-id="' + alvo + '"]');
        // Está montado dentro da janela do Android, inicialmente sob o rodapé.
        return itens('campo');
      }
      if (caminho === '/window/rect') return janela;
      if (caminho.endsWith('/displayed')) return true;
      if (caminho === '/element/lista/rect') return { ...janela, height: 700 };
      if (caminho === '/element/campo/rect') return movimentos.length ? campo : { ...campo, y: 800 };
      assert.equal(dados.script, 'mobile: scrollGesture');
      movimentos.push(dados.args[0]);
      return true;
    });
    await achar(d, alvo, { vertical });
    assert.equal(movimentos.length, 1);
    assert.equal(movimentos[0].elementId, 'lista');
    assert.equal(movimentos[0].direction, 'down');
    assert.ok(movimentos[0].percent < 1);
    assert.ok(!('top' in movimentos[0]));
  });
}

test('não desliza o fundo da tela se a folha da busca sumiu ou a âncora é inválida', async () => {
  const d = cliente(caminho => {
    assert.equal(caminho, '/elements');
    return [];
  });
  for (const vertical of ['popup-item-rolagem', 'outro', '']) {
    await assert.rejects(achar(d, 'popup-item-confirmar', { vertical }), /Área de rolagem/);
  }
});

test('progresso e falha exigem estado visível antes e depois da própria foto', async () => {
  const barra = 'sync-completa-etapa', erro = 'sync-completa-tentar';
  const cenarios = [
    { estados: [barra, barra], foto: 'progresso', numero: 1 },
    { estados: [erro, erro], foto: 'falha', numero: 1 },
    { estados: [barra, erro, erro], foto: 'falha', numero: 2 },
    { estados: [barra, null] },
    { estados: [erro, null] },
    { estados: [null] },
    { estados: [barra, erro], trocaApp: true },
  ];
  await Promise.all(cenarios.map(async ({ estados, foto, numero, trocaApp }) => {
    const r = { etapas: [] }, gravadas = [], vistos = [];
    let gestos = 0, capturas = 0;
    const d = {
      abrir() {}, fechar() {}, esperar() {}, tocar() {}, preencher() {},
      tecladoVisivel: () => false, ocultarTeclado() {},
      pacote: () => trocaApp && capturas ? 'outro' : pacote,
      segure() { gestos++; },
      procurar(id, visivel) {
        if (id === barra || id === erro) {
          // Montado fora da tela também é encontrado sem exigir visibilidade.
          if (!visivel) return true;
          vistos.push([id, capturas]);
          return estados[capturas] === id;
        }
        return !['servidor-exposto', 'texto:Servidor indisponível — tente mais tarde',
          'sync-now-aviso-intervalo', 'sync-completa-fechar', 'login.senha'].includes(id);
      },
      foto() { return Buffer.from([gestos ? ++capturas : 0]); },
    };
    const ensaio = dirigir(d, {
      pacote, variante: 'campo', casos: [sync], limite: Date.now() + 30000,
      conta: { email: 'exemplo@example.invalid', senha: 'ficticia' }, saudeIsolada: { loginLocal: true },
      salvar() {}, offline() {},
    }, (arquivo, bytes) => {
      if (arquivo.includes(sync.id)) gravadas.push(bytes[0]);
    }, r);
    if (foto === 'progresso') {
      await ensaio;
      assert.deepEqual(r.pendencias, []);
      assert.equal(r.resultado, 'aguarda-revisao-visual');
    } else {
      await assert.rejects(ensaio, /Roteiro interrompido/);
      assert.equal(r.pendencias.length, 1);
      assert.equal(r.pendencias[0].caso, sync.id);
      assert.equal(r.pendencias[0].operacao, 'foto');
      assert.equal(r.resultado, 'falhou');
    }
    assert.equal(gestos, 1);
    assert.deepEqual(r.etapas.filter(e => e.caso === sync.id).map(e => e.nome), foto ? [sync.id + '-' + foto] : []);
    assert.deepEqual(gravadas, foto ? [numero] : []);
    if (foto) {
      const id = foto === 'progresso' ? barra : erro;
      assert.deepEqual(vistos.slice(-2), [[id, numero - 1], [id, numero]]);
    }
  }));
});
