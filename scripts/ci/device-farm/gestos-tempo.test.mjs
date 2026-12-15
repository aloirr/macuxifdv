import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appium, dirigir } from './roteiro.mjs';
import { achar, capturarEtapa, seletor } from './gestos.mjs';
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

test('a prova do cartão inteiro rejeita até um pequeno corte que a busca pelo centro aceita', async () => {
  let y = 98;
  const d = cliente(caminho => {
    if (caminho === '/elements') return itens('cartao');
    if (caminho.endsWith('/displayed')) return true;
    if (caminho === '/window/rect') return janela;
    if (caminho === '/element/corpo/rect') return { ...janela, y: 100, height: 700 };
    assert.equal(caminho, '/element/cartao/rect');
    return { ...campo, y };
  });
  const area = { id: 'pesquisa.responder', elementId: 'corpo' };
  const observar = () => d.procurar('pesquisa.pergunta-1', true, { ...area, inteiro: true });
  assert.equal(await d.procurar('pesquisa.pergunta-1', true, area), 'cartao');
  assert.equal(await observar(), undefined);
  y = 100;
  assert.equal(await observar(), 'cartao');
  y = 723;
  assert.equal(await observar(), undefined);
});

test('antes de enviar, uma borda de 3 dp fora da pesquisa ainda exige rolar o último campo', async () => {
  let y = 723, movimentos = 0;
  const d = cliente((caminho, dados) => {
    if (caminho === '/elements') return itens(dados.value.includes('pergunta-9') ? 'ultimo' : 'corpo');
    if (caminho.endsWith('/displayed')) return true;
    if (caminho === '/window/rect') return janela;
    if (caminho === '/element/corpo/rect') return { ...janela, y: 100, height: 700 };
    if (caminho === '/element/ultimo/rect') return { ...campo, y };
    assert.equal(dados.script, 'mobile: scrollGesture');
    assert.equal(dados.args[0].elementId, 'corpo');
    movimentos++;
    y = 720;
    return false;
  });
  await achar(d, 'pesquisa.pergunta-9.codigo', { vertical: 'pesquisa.responder' });
  assert.equal(movimentos, 1);
});

const linhasDaFicha = [
  ['contatos', 'cliente-contatos-ultimo'],
  ['performance', 'cliente-indicadores-visitas'],
  ['fim', 'observacoes-cliente'],
];

test('Ficha nos quatro perfis busca a última linha de cada trecho e preserva as fotos e o retorno', () => {
  const ficha = casos.find(c => c.id === 'cliente-ficha');
  assert.deepEqual(ficha.perfis, ['vendedor', 'promotor', 'gerente', 'supervisor']);
  const passos = ficha.passos.flatMap(p => p[0] === 'se' ? p[2] : [p]);
  assert.deepEqual(passos.filter(([op]) => op === 'foto').map(([, nome]) => nome),
    ['resumo', 'credito', 'enderecos', 'contatos', 'performance', 'compras', 'fim', 'retorno-lista']);
  for (const [estado, alvo] of linhasDaFicha) {
    const i = passos.findIndex(([op, nome]) => op === 'foto' && nome === estado);
    assert.deepEqual(passos.slice(i - 1, i + 1), [
      ['ache', alvo, { vertical: 'cliente-rolagem' }], ['foto', estado, alvo],
    ]);
  }
});

test('Ficha rola só o corpo ativo e rejeita um pixel cortado antes ou depois do PNG', async () => {
  for (const [estado, alvo] of linhasDaFicha) {
    for (const perda of ['antes', 'depois', 'corpo', 'alvo', null]) {
      let fotos = 0, movimentos = 0, buscando = true;
      const d = cliente((caminho, dados) => {
        if (caminho === '/elements') {
          assert.match(dados.value, /@resource-id="cliente-rolagem"/);
          return fotos && perda === 'corpo' ? [] : itens('ficha');
        }
        if (caminho === '/element/ficha/elements') {
          assert.equal(dados.value, './/*[@resource-id="' + alvo + '"]');
          return fotos && perda === 'alvo' ? [] : itens('linha');
        }
        if (caminho.endsWith('/displayed')) return true;
        if (caminho === '/window/rect') return janela;
        if (caminho === '/element/ficha/rect') return { ...janela, y: 100, height: 700 };
        if (caminho === '/element/linha/rect') {
          const corte = !movimentos || (!buscando && perda === (fotos ? 'depois' : 'antes'));
          return { ...campo, y: corte ? 721 : 720 };
        }
        if (caminho === '/screenshot') { fotos++; return 'cG5n'; }
        assert.equal(dados.script, 'mobile: scrollGesture');
        assert.equal(dados.args[0].elementId, 'ficha');
        assert.equal(dados.args[0].direction, 'down');
        movimentos++;
        return false;
      });
      await achar(d, alvo, { vertical: 'cliente-rolagem' });
      buscando = false;
      const captura = capturarEtapa(d, 'cliente-ficha-' + estado);
      if (perda) await assert.rejects(captura, /Ficha/);
      else assert.equal((await captura).toString(), 'png');
      assert.equal(fotos, perda === 'antes' ? 0 : 1);
      assert.equal(movimentos, 1);
    }
  }
});

test('Ficha recusa a troca da rolagem ou da linha por outra com o mesmo testID durante o PNG', async () => {
  for (const [estado, alvo] of linhasDaFicha) {
    for (const substituido of ['cliente-rolagem', alvo]) {
      let fotos = 0;
      const d = {
        procurar: id => fotos && id === substituido ? 'outra' : id,
        foto: () => ++fotos,
      };
      await assert.rejects(capturarEtapa(d, 'cliente-ficha-' + estado), /substituída/);
      assert.equal(fotos, 1);
    }
  }
});

test('Ficha sem corpo, foco ou prazo não rola o fundo nem registra outra foto', async t => {
  let agora = 0;
  t.mock.method(Date, 'now', () => agora);
  for (const falha of ['corpo', 'foco', 'prazo']) {
    let consultas = 0, movimentos = 0, fotos = 0;
    const d = {
      pacote: () => falha === 'foco' && consultas ? 'outro' : pacote,
      esperar() {}, rolar() { movimentos++; },
      procurar(id) {
        if (id === 'cliente-rolagem') return falha === 'corpo' ? null : 'ficha';
        consultas++;
        if (falha === 'prazo') agora = 10;
      },
    };
    const relatorio = {};
    const passos = [['ache', 'observacoes-cliente', { vertical: 'cliente-rolagem' }], ['foto', 'fim', 'observacoes-cliente']];
    await assert.rejects(auditar(d, { pacote, limite: 10, casos: [{ id: 'cliente-ficha', passos }], salvar() {}, offline() {} },
      () => fotos++, relatorio), /Roteiro parcial/);
    assert.equal(relatorio.pendencias[0].motivo, falha === 'prazo' ? 'tempo' : 'etapa');
    assert.equal(movimentos, 0);
    assert.equal(fotos, 0);
  }
});

test('Ficha com dois corpos visíveis ou prazo vencido no PNG mantém o estado pendente', async t => {
  const d = cliente((caminho, dados) => {
    assert.equal(caminho, '/elements');
    assert.match(dados.value, /@displayed="true"/);
    return [...itens('ficha'), ...itens('duplicada')];
  });
  await assert.rejects(achar(d, 'observacoes-cliente', { vertical: 'cliente-rolagem' }), /Área de rolagem/);
  let agora = 0, fotos = 0;
  t.mock.method(Date, 'now', () => agora);
  const tela = {
    procurar: () => 'visivel',
    foto() { fotos++; agora = 10; return Buffer.from('png'); },
  };
  await assert.rejects(capturarEtapa(tela, 'cliente-ficha-fim', 10), /Janela encerrada/);
  assert.equal(fotos, 1);
});

test('o teclado precisa estar no campo da própria folha durante a foto do diagnóstico ou do motivo', async () => {
  for (const [nome, id, campo] of [
    ['inicio-diagnostico-campo', 'diagnostico-descricao-focada', 'diagnostico-descricao'],
    ['inicio-diagnostico-gestao', 'diagnostico-descricao-focada', 'diagnostico-descricao'],
    ['gestao-rejeitar', 'gestor-motivo-focado', 'gestor-decidir-motivo'],
    ['gestao-devolver', 'gestor-motivo-focado', 'gestor-decidir-motivo'],
  ]) {
    const xpath = seletor(id);
    assert.ok(xpath.includes('@resource-id="' + campo + '"') && xpath.includes('@focused="true"'));
    for (const perder of [0, 1, 2]) {
      let fotos = 0;
      const d = { tecladoVisivel: () => true, foto: () => ++fotos,
        procurar: (alvo, visivel) => alvo === id && visivel && fotos !== perder };
      const captura = capturarEtapa(d, nome + '-teclado');
      if (perder === 2) assert.equal(await captura, 1);
      else await assert.rejects(captura, /foco/);
      assert.equal(fotos, perder === 0 ? 0 : 1);
    }
  }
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

for (const [vertical, alvo] of [
  ['new-order', 'observacao'],
  ['popup-item-rolagem', 'popup-item-confirmar'],
  ['periodo-rolagem', 'orders-vendedor'],
  ['pesquisa.responder', 'pesquisa.pergunta-9.codigo'],
]) {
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
