import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { controleRede, validarMassaVisual } from './device-farm/isolado.mjs';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { casos, distribuir, lotes, passos, perfis, selecionar } from './device-farm/plano.mjs';
import { auditar } from './device-farm/auditar.mjs';
import { destino, seletor } from './device-farm/gestos.mjs';
import { parametros } from './device-farm.mjs';
import { dirigir } from './device-farm/roteiro.mjs';
import './device-farm/permissoes.test.mjs';
import './device-farm/gestos-tempo.test.mjs';
import './device-farm/vendas-roteiro.test.mjs';
import './device-farm/visitas-roteiro.test.mjs';

const raiz = new URL('../../', import.meta.url);
const ler = nome => readFileSync(new URL(nome, raiz), 'utf8');

// Conferência independente das rotas declaradas nos apps e nos módulos.
function inventario(app) {
  const rotas = readdirSync(new URL('apps/mobile/src/app/', raiz), { recursive: true }).map(n => n.split('/').at(-1))
    .filter(n => n.endsWith('.tsx') && !['_layout.tsx', 'diagnostico-carga.tsx', '[...caminho].tsx'].includes(n))
    .map(n => n === 'index.tsx' ? '/' : '/' + n.slice(0, -4));
  for (const modulo of readdirSync(new URL('modules/', raiz))) {
    const dir = 'modules/' + modulo + '/app/';
    const fonte = ler(dir + (modulo === 'pesquisa' ? 'registro.ts' : 'index.ts'));
    const constantes = ['pesquisa','treinamento'].includes(modulo)
      ? Object.fromEntries([...ler(dir + (modulo === 'pesquisa' ? 'caminhos.ts' : 'rotas.ts'))
        .matchAll(/export const (CAMINHO_\w+) = '([^']+)'/g)].map(m => [m[1],m[2]])) : {};
    for (const [,caminho,apps] of fonte.matchAll(/caminho:\s*([^,]+),\s*titulo:[^{}]*?apps:\s*\[([^\]]+)\]/g)) {
      if (apps.includes("'" + app + "'")) rotas.push('/m/' + (constantes[caminho] ?? caminho.replaceAll("'", '')));
    }
  }
  return rotas.sort();
}

for (const variante of Object.keys(perfis)) {
  const todos = lotes(variante);
  test(variante + ' planeja cada rota e distribui os casos uma vez por perfil', () => {
    const rotas = new Set(['/login','/sync']);
    assert.equal(new Set(casos.map(c => c.id)).size, casos.length);
    for (const perfil of perfis[variante]) {
      const atribuidos = todos.flat().filter(p => p.perfil === perfil).flatMap(p => p.casos);
      assert.deepEqual(atribuidos.map(c => c.id).sort(), casos.filter(c => c.perfis.includes(perfil)).map(c => c.id).sort());
      for (const c of atribuidos) {
        assert.match(c.id, /^[a-z0-9-]+$/);
        const fotos = new Set();
        for (const [op,a,b,rota] of passos(c.passos)) {
          if (op === 'rota') destino('br.com.macuxi.' + variante, a);
          if (op !== 'foto') continue;
          assert.match(a,/^[a-z0-9-]+$/);
          assert.ok(!fotos.has(a), c.id + ' repete ' + a);
          fotos.add(a);
          seletor(b);
          if (rota) rotas.add(rota);
        }
        assert.ok(fotos.size);
      }
    }
    assert.deepEqual([...rotas].sort(), inventario(variante));
    assert.equal(rotas.size, variante === 'campo' ? 36 : 35);
    for (const [i, partes] of todos.entries()) {
      assert.deepEqual(selecionar(variante, String(i+1), partes.length), partes);
      assert.ok(partes.every(p => p.peso <= 132));
      if (partes.length === 2) {
        assert.notEqual(distribuir(partes, '1'), distribuir(partes, '0'));
        assert.notEqual(distribuir(partes, '1'), distribuir(partes, '2'));
        assert.throws(() => distribuir(partes));
      }
    }
  });
}

test('lote só em homologação isolada, sem duplicar ou disparar a metade de um par incompatível', () => {
  const e = { GITHUB_REPOSITORY: 'aloirr/macuxifdv', GITHUB_REF: 'refs/heads/main',
    GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_SHA: 'b'.repeat(40), GITHUB_ACTOR_ID: '29822524',
    GITHUB_TRIGGERING_ACTOR: 'aloirr', GITHUB_RUN_ATTEMPT: '1', VERSAO: '1.0.87', RUNNER_TEMP: '/tmp',
    OPERACAO: 'testar-gestao', ROTEIRO: 'appium-isolado', LOTE: '1', APARELHOS: '2', AMBOS: 'true' };
  assert.equal(parametros(e).teste, parametros({...e}).teste);
  assert.notEqual(parametros(e).teste, parametros({...e, LOTE:'2'}).teste);
  for (const LOTE of ['01','0','99','../x','1;','1.5',String(lotes('gestao').length)])
    assert.throws(() => parametros({...e, LOTE}));
  assert.throws(() => parametros({...e, ROTEIRO:'appium'}));
  assert.throws(() => parametros({...e, APARELHOS:'1'}));
  assert.throws(() => destino('br.com.macuxi.campo','https://example.invalid'));
  assert.throws(() => destino('outro','/'));
});

test('Appium continua após falha e restaura o serviço local. Ausência não vira captura', async () => {
  const pacote = 'br.com.macuxi.campo';
  let ligado = true, reinicios = 0;
  const d = { pacote: async () => pacote, reiniciar: async () => reinicios++, procurar: async () => true,
    esperar: async id => { if (id === 'ausente') throw Error(); } };
  const fotos = [], r = {};
  await assert.rejects(auditar(d, { pacote, salvar: () => {}, offline: v => {ligado = !v;},
    casos: [{id:'a',passos:[['offline',true],['aguarde','ausente'],['foto','erro','ausente']]},
      {id:'b',passos:[['foto','ok','visivel']]}]}, async nome => fotos.push(nome),r), /parcial/);
  assert.equal(ligado,true);
  assert.equal(reinicios,1);
  assert.deepEqual(fotos,['b-ok']);
  assert.equal(r.pendencias[0].caso,'a');
});

test('a câmera após Agora não é registrada e negada antes de procurar o login', async () => {
  const pacote = 'br.com.macuxi.campo';
  let camera = false, aviso = true, foco = false;
  const d = { abrir: async () => {}, fechar: async () => {}, pacote: async () => pacote,
    foto: async () => Buffer.from('png'), esperar: async () => {}, ocultarTeclado: async () => {}, tecladoVisivel: async () => false,
    procurar: async id => id === 'esqueci-email-focado' ? foco
      : id === 'aviso-localizacao-agora-nao' ? aviso : id === 'permissoes-botao' && !camera,
    tocar: async id => {
      if (id === 'aviso-localizacao-agora-nao') { camera = true; aviso = false; }
      if (id === 'esqueci.email') foco = true;
    },
    dispensarPermissao: async (_, capturar) => { if (!camera) return false; await capturar(); camera = false; return 'camera'; } };
  const r = { etapas: [] };
  await dirigir(d, { pacote, variante:'campo', observarPermissoes:true }, () => {}, r);
  assert.deepEqual(r.etapas.slice(0,3).map(e=>e.nome),['localizacao','android-camera','permissoes']);
  assert.ok(r.permissoesObservadas);
});

test('Gestão recupera o cabeçalho fora da tela após reiniciar na parte inferior do Início', async () => {
  const pacote = 'br.com.macuxi.gestao';
  const fotos = [], gestos = [];
  let topo = true;
  const d = {
    pacote: async () => pacote,
    reiniciar: async () => { topo = false; },
    esperar: async id => { if (id === 'abrir-perfil' && !topo) throw Error('Fora da tela.'); },
    procurar: async id => id === 'inicio' || (id === 'abrir-perfil' && topo),
    rolar: async sentido => { gestos.push(sentido); topo = sentido === 'cima'; },
  };
  const casos = ['alertas', 'perfil'].map(id => ({ id, passos: [['foto', 'lista', id]] }));
  const relatorio = {};
  await auditar(d, { pacote, salvar() {}, offline() {}, casos }, async nome => fotos.push(nome), relatorio);
  assert.deepEqual(gestos, ['cima']);
  assert.deepEqual(fotos, ['alertas-lista', 'perfil-lista']);
  assert.deepEqual(relatorio.pendencias, []);
});

test('a recuperação do topo não desliza em outro pacote ou tela e desiste se o perfil não aparecer', async () => {
  const pacote = 'br.com.macuxi.gestao';
  for (const origem of ['externo', 'outra-tela', 'sem-perfil']) {
    let roladas = 0, reiniciado = false;
    const d = {
      pacote: async () => reiniciado && origem === 'externo' ? 'outro' : pacote,
      reiniciar: async () => { reiniciado = true; },
      esperar: async id => {
        if (reiniciado && (id === 'abrir-perfil' || origem === 'outra-tela')) throw Error();
      },
      procurar: async id => id === 'inicio' && origem !== 'outra-tela',
      rolar: async () => { roladas++; },
    };
    const casos = [{ id: 'primeiro', passos: [] }, { id: 'perfil', passos: [['foto', 'conta', 'profile']] }];
    const fotos = [], relatorio = {};
    await assert.rejects(auditar(d, { pacote, salvar() {}, offline() {}, casos },
      async nome => fotos.push(nome), relatorio), /parcial/);
    assert.equal(roladas, origem === 'sem-perfil' ? 3 : 0);
    assert.deepEqual(fotos, []);
    assert.equal(relatorio.pendencias[0].caso, 'perfil');
  }
});

for (const variante of Object.keys(perfis)) {
  const id = 'inicio-sem-sinal-' + variante;
  const caso = casos.find(c => c.id === id);
  const pacote = 'br.com.macuxi.' + variante;
  const botao = 'verificar-atualizacao-botao';
  const erro = 'texto:Sem sinal. Tente de novo com internet.';
  const nova = 'verificar-atualizacao-nova';

  test(variante + ' confere os lotes de rede redistribuídos e abre diagnóstico sem controle de simulação', () => {
    const partes = lotes(variante).flatMap((lote, i) =>
      lote.filter(p => p.casos.includes(caso)).map(p => [i + 1, p.perfil]));
    assert.deepEqual(partes, variante === 'campo' ? [[6, 'vendedor'], [20, 'promotor']] : [[11, 'gerente'], [21, 'supervisor']]);
    const diagnostico = casos.find(c => c.id === 'inicio-diagnostico-' + variante);
    assert.ok(diagnostico.passos.some(([op, nome, alvo]) =>
      op === 'foto' && nome === 'suporte' && alvo === 'diagnostico-alternar'));
    assert.ok(diagnostico.passos.some(([op, alvo]) => op === 'toque' && alvo === 'diagnostico-enviar'));
    assert.ok(!JSON.stringify(casos).includes('offline-switch'));
  });

  test(variante + ' só comprova a retomada com erro de rede, outra consulta e resposta do serviço isolado', async () => {
    for (const falha of [null, 'erro-ausente', 'sem-consulta', 'sem-resposta']) {
      let desligado = false, tela = botao;
      const toques = [], capturas = [], relatorio = {};
      const consultasVersao = { interrompidas: 0, respondidas: 0 };
      const d = {
        pacote: async () => pacote,
        esperar() {},
        procurar: alvo => ['versao-app', tela].includes(alvo),
        rolar() {},
        tocar(alvo) {
          if (alvo === 'abrir-perfil') return;
          assert.equal(alvo, botao);
          toques.push(desligado);
          if (desligado && falha !== 'sem-consulta') consultasVersao.interrompidas++;
          if (!desligado && falha !== 'sem-resposta') consultasVersao.respondidas++;
          tela = desligado ? (falha === 'erro-ausente' ? 'outro-erro' : erro) : nova;
        },
      };
      const executar = auditar(d, { pacote, salvar() {}, offline: v => { desligado = v; },
        casos: [caso], consultasVersao, limite: falha?.startsWith('sem-') ? Date.now() + 300 : Infinity }, async (_, alvo) => {
          assert.equal(alvo, tela);
          capturas.push(alvo);
        }, relatorio);
      if (falha) {
        await assert.rejects(executar, /parcial/);
        assert.equal(relatorio.pendencias[0].caso, id);
        assert.ok(!capturas.includes(nova));
      } else {
        await executar;
        assert.deepEqual(toques, [true, false]);
        assert.deepEqual(capturas, [botao, erro, nova]);
      }
      assert.equal(desligado, false);
    }
  });
}

test('o HTTPS isolado só conta queda e retorno de consultas novas da própria variante', () => {
  const { consultasVersao, offline, interromper } = controleRede('campo');
  const url = '/v1/app/versao?variante=campo&contrato=3';
  let cortes = 0;
  function consulta(caminho = url, statusCode = 200) {
    const resposta = new EventEmitter();
    resposta.statusCode = statusCode;
    const cortada = interromper({ method: 'GET', url: caminho, destroy() { cortes++; } }, resposta);
    return { cortada, concluir: () => resposta.emit('finish') };
  }
  const anterior = consulta();
  offline(true);
  assert.ok(consulta().cortada);
  assert.ok(consulta('/v1/saude').cortada);
  assert.equal(cortes, 2);
  offline(false);
  anterior.concluir();
  consulta(url.replace('campo', 'gestao')).concluir();
  consulta(url, 503).concluir();
  assert.deepEqual(consultasVersao, { interrompidas: 1, respondidas: 0 });
  const nova = consulta();
  assert.ok(!nova.cortada);
  nova.concluir();
  assert.deepEqual(consultasVersao, { interrompidas: 1, respondidas: 1 });
});

for (const variante of Object.keys(perfis)) {
  test(variante + ' navega pela barra ou Mais e não tenta abrir módulo pelo Perfil', async () => {
    const pacote = 'br.com.macuxi.' + variante;
    for (const visivel of ['barra', 'mais', 'sem-acesso']) {
      let tela = 'inicio', rolou = false;
      const toques = [];
      const d = {
        pacote: () => pacote,
        procurar(id) {
          if (id === 'tab-core-clientes') return visivel === 'barra';
          if (id === 'mais-core-clientes') return tela === 'tela-mais' && rolou && visivel === 'mais';
          return false;
        },
        esperar(id) { assert.ok(id === 'abrir-perfil' || id === tela); },
        tocar(id) { toques.push(id); if (id === 'tab-mais') tela = 'tela-mais'; },
        rolar() { rolou = true; },
      };
      const relatorio = {};
      const executar = auditar(d, { variante, pacote, salvar() {}, offline() {},
        casos: [{ id: 'clientes', passos: [['menu', 'core-clientes']] }] }, () => {}, relatorio);
      if (visivel === 'sem-acesso') {
        await assert.rejects(executar, /parcial/);
        assert.deepEqual(toques, ['tab-mais']);
      } else {
        await executar;
        assert.deepEqual(toques, visivel === 'barra' ? ['tab-core-clientes'] : ['tab-mais', 'mais-core-clientes']);
      }
    }
  });

  test(variante + ' inventaria Mais para ambos os perfis e exige os retornos de Perfil e da pilha', () => {
    for (const perfil of perfis[variante]) {
      const lista = lotes(variante).flat().filter(p => p.perfil === perfil).flatMap(p => p.casos);
      const mais = lista.find(c => c.id === 'inicio-mais');
      assert.ok(mais);
      const fotos = mais.passos.filter(([op]) => op === 'foto');
      assert.ok(fotos.some(([,nome,alvo,rota]) => nome === 'lista' && alvo === 'tela-mais' && rota === '/mais'));
      assert.deepEqual(fotos.slice(-6).map(([,nome]) => nome),
        ['retorno-perfil', 'trilha', 'retomada', 'raiz', 'retorno-modulo', 'inicio']);
      const suporte = lista.find(c => c.id === 'inicio-diagnostico-' + variante);
      assert.deepEqual(suporte.passos.filter(([op]) => op === 'toques'),
        [['toques', 'versao-app', 7], ['toques', 'versao-app', 7]]);
      assert.ok(suporte.passos.some(([op, alvo]) => op === 'sumiu' && alvo === 'diagnostico-alternar'));
      const toque = suporte.passos.findIndex(([op, id, n]) => op === 'toques' && id === 'versao-app' && n === 7);
      assert.ok(toque > 0);
      assert.ok(suporte.passos.slice(toque+1).some(([op, id]) => op === 'ache' && id === 'diagnostico-alternar'));
    }
  });
}

test('Mais só comprova a retomada se a trilha persistir e Voltar respeitar a ordem da pilha', async () => {
  const pacote = 'br.com.macuxi.gestao';
  const caso = casos.find(c => c.id === 'inicio-mais');
  const alvos = {
    inicio: ['inicio', 'tab-mais', 'abrir-perfil'],
    mais: ['tela-mais', 'mais-perfil', 'mais-treinamento-treinar'],
    perfil: ['perfil-rotulo'],
    treinar: ['treinar', 'descricao:Abrir a trilha Visita ao cliente'],
    trilha: ['texto:1. Atendimento', 'tab-inicio'],
  };
  for (const falha of [null, 'pilha-perdida', 'volta-errada']) {
    let tela = 'inicio', salva = false;
    const fotos = [], relatorio = {};
    const d = {
      pacote: () => pacote,
      procurar: id => alvos[tela].includes(id),
      esperar: id => assert.ok(alvos[tela].includes(id)),
      tocar(id) {
        d.esperar(id);
        if (id === 'tab-inicio') { salva = true; tela = 'inicio'; }
        else if (id === 'tab-mais') tela = 'mais';
        else if (id === 'mais-perfil') tela = 'perfil';
        else if (id === 'mais-treinamento-treinar') tela = salva && falha !== 'pilha-perdida' ? 'trilha' : 'treinar';
        else tela = 'trilha';
      },
      voltar() {
        tela = { perfil: 'mais', trilha: 'treinar', treinar: falha === 'volta-errada' ? 'inicio' : 'mais', mais: 'inicio' }[tela];
      },
    };
    const execucao = auditar(d, { pacote, salvar() {}, offline() {}, casos: [caso] }, (_, alvo) => {
      d.esperar(alvo);
      fotos.push(tela);
    }, relatorio);
    if (falha) {
      await assert.rejects(execucao, /parcial/);
      assert.equal(relatorio.pendencias[0].caso, 'inicio-mais');
      assert.ok(!fotos.includes('inicio'));
    } else {
      await execucao;
      assert.deepEqual(fotos, ['mais', 'mais', 'perfil', 'mais', 'trilha', 'trilha', 'treinar', 'mais', 'inicio']);
    }
  }
});

test('o ajuste de item usa o campo aninhado e o menu de tipo que o kit realmente monta', () => {
  assert.ok(ler('modules/vendedor/app/components/folha-do-item.tsx').includes('k={`popup-${p.erp_code}`}'));
  assert.ok(ler('modules/vendedor/app/components/novo-pedido-itens.tsx').includes('testID={`ajuste-${k}`}'));
  assert.ok(ler('packages/ui/src/mobile/desconto-rn.tsx').includes('testID={`${testID}-campo`}'));
  const kit = ler('packages/ui/src/mobile/suspensa.tsx');
  for (const sufixo of ['-valor', '-tipo', '-menu']) assert.ok(kit.includes('testID={`${testID}' + sufixo + '`}'));
  for (const id of ['alcada-edicao', 'alcada-lista', 'venda-ajuste-campo', 'venda-ajuste-gestao']) {
    const lista = casos.find(c => c.id === id).passos;
    const campo = 'ajuste-popup-ALFA-001-campo-valor';
    assert.ok(lista.some(([op,a]) => op === 'toque' && a === campo), id);
    assert.ok(lista.some(([op,a]) => op === 'escreva' && a === campo), id);
  }
  for (const id of ['venda-item-campo', 'venda-item-gestao']) {
    const lista = casos.find(c => c.id === id).passos;
    assert.ok(lista.some(([op,a]) => op === 'toque' && a === 'ajuste-popup-ALFA-001-campo-tipo'));
    assert.ok(lista.some(([op,,alvo]) => op === 'foto' && alvo === 'ajuste-popup-ALFA-001-campo-tipo-menu'));
  }
});

test('as duas variantes exigem o saldo zero, uma filial sem botão e duas filiais com a folha aberta', () => {
  for (const perfil of ['vendedor','promotor','gerente','supervisor']) {
    const lista = casos.filter(c => c.perfis.includes(perfil));
    const estoque = lista.filter(c => c.id.startsWith('produtos-estoque'));
    assert.equal(estoque.length, 1);
    const acoes = estoque[0].passos;
    const maisDeUma = perfil === 'vendedor' || perfil === 'supervisor';
    const botao = 'catalogo-estoque-filial-ALFA-001';
    assert.ok(acoes.some(([op,id]) => op === (maisDeUma ? 'toque' : 'ausente') && id === botao));
    assert.ok(acoes.some(([op,,alvo]) => op === 'foto' && alvo === (maisDeUma ? 'estoque-duas-filiais' : 'catalogo-estoque-ALFA-001')));
    const zero = lista.find(c => c.id === 'produtos-sem-saldo').passos;
    assert.ok(zero.some(([op,a,b]) => op === 'escreva' && a === 'catalogo-busca' && b === 'ALFA-002'));
    assert.ok(zero.some(([op,,alvo]) => op === 'foto' && alvo === 'estoque-zerado'));
    const veiculo = lista.find(c => c.id === 'produtos-veiculo').passos;
    assert.ok(veiculo.some(([op,a]) => op === 'toque' && a === 'veiculo-opcao-Fiat'));
    assert.ok(veiculo.some(([op,,alvo]) => op === 'foto' && alvo === 'veiculo-opcao-Uno'));
  }
  assert.match(seletor('catalogo-estoque-ALFA-001'), /Estoque 15.+Em estoque/);
  assert.match(seletor('estoque-duas-filiais'), /count\(.+estoque-folha-linha-.+\) = 2/);
  assert.match(seletor('estoque-zerado'), /produto-estoque.+Estoque 0.+Sem estoque/);
});

test('a verificação local recusa modelos repetidos, saldo errado, perda de filial e fila de outro perfil', async () => {
  for (const perfil of ['vendedor','promotor','gerente','supervisor']) {
    const filiais = ['vendedor','supervisor'].includes(perfil) ? 2 : 1;
    const dados = {
      'sync/pull?entidade=produto_conteudo': { itens: [1,2,3].map(produto_id =>
        ({ produto_id, aplicacao: 'Fiat Uno; Fiat Palio; Ford Fiesta' })) },
      'catalogo/produtos': { items: [
        { erp_code: 'ALFA-001', availability: { by_branch: Array(filiais).fill({}) } },
        { erp_code: 'ALFA-002', availability: { quantity: 0, band: 'sem_estoque' } },
      ] },
      'gestor/aprovacoes': { itens: perfil === 'gerente' ? [{ pode_decidir: true }] : [] },
    };
    const checar = (alterar = () => {}) => {
      const copia = structuredClone(dados);
      alterar(copia);
      return validarMassaVisual(perfil, rota => copia[rota], () => {});
    };
    await checar();
    await assert.rejects(checar(d => { d['sync/pull?entidade=produto_conteudo'].itens[2].produto_id = 1; }), /Modelos/);
    await assert.rejects(checar(d => { d['catalogo/produtos'].items[0].availability.by_branch.pop(); }), /Saldos/);
    await assert.rejects(checar(d => { d['catalogo/produtos'].items[1].availability.quantity = 3; }), /Saldos/);
    if (perfil === 'gerente' || perfil === 'supervisor')
      await assert.rejects(checar(d => { d['gestor/aprovacoes'].itens = [{ pode_decidir: false }]; }), /Fila/);
  }
});

test('somente a disponibilidade da IA é simulada e nenhum perfil consegue executar IA', async () => {
  const { fonteIaVisual } = await import('./device-farm/ia-isolada.mjs');
  for (const perfil of ['vendedor','gerente','supervisor','promotor','desconhecido']) {
    const fonte = fonteIaVisual(perfil, true);
    for (const semAcao of [false, undefined]) {
      assert.equal((await fonteIaVisual(perfil, semAcao).obterStatus()).disponivel, false);
    }
    const permitido = ['vendedor','gerente','supervisor'].includes(perfil);
    assert.deepEqual(await fonte.obterStatus(), {
      disponivel: permitido, habilitado_empresa: permitido, provedor_configurado: permitido,
      usado_mes: 0, limite_mes: permitido ? 300 : 0,
    });
    for (const acao of ['obterContexto','registrarTelemetria','marcarConversao'])
      await assert.rejects(fonte[acao](), /indisponível/);
  }
});

test('assistente exige atalho em Pedidos antes do toque, teclado e retorno, sem geração ou voz', () => {
  const assistente = casos.find(c => c.id === 'venda-assistente');
  assert.deepEqual(assistente.perfis, ['vendedor','gerente','supervisor']);
  assert.deepEqual(assistente.passos.filter(([a]) => a === 'toque').map(([,id]) => id),
    ['orders-gerar-ia','ia-orcamento-mobile-campo','ia-orcamento-mobile-cancelar']);
  assert.deepEqual(assistente.passos[2], ['foto','atalho','orders-gerar-ia','/m/pedidos']);
  assert.deepEqual(assistente.passos.slice(-2), [['toque','ia-orcamento-mobile-cancelar'],['foto','retorno','orders-gerar-ia']]);
  assert.ok(assistente.passos.some(([a,n]) => a === 'foto' && n === 'teclado'));
});

test('o filtro espera a animação do teclado e cancela se o aplicativo perder foco', async () => {
  const pacote = 'br.com.macuxi.campo';
  for (const perder of [false,true]) {
    let toques = 0, sondagens = 0, ocultar = 0;
    const d = { pacote: async () => perder && ocultar ? 'externo' : pacote,
      esperar: async () => {}, ocultarTeclado: async () => ocultar++,
      tecladoVisivel: async () => sondagens++ === 0,
      tocar: async () => { assert.equal(sondagens,2); toques++; } };
    const r = {};
    const rodada = auditar(d, { pacote, salvar: () => {}, offline: () => {},
      casos: [{id:'rota-filtros',passos:[['teclado'],['toque','rota-folha-ver']]}] }, async () => {}, r);
    if (perder) {
      await assert.rejects(rodada,/parcial/);
      assert.deepEqual(r.pendencias,[{caso:'rota-filtros',passo:1,operacao:'teclado',motivo:'etapa'}]);
    } else await rodada;
    assert.equal(ocultar,1);
    assert.equal(toques,perder ? 0 : 1);
  }
});

test('todos os adaptadores de IA são locais e negam conexão, voz, resumo e geração', async () => {
  const { adaptadoresBloqueados } = await import('./device-farm/ia-isolada.mjs');
  assert.deepEqual(Object.keys(adaptadoresBloqueados), ['claude','chatgpt','gemini']);
  for (const adaptador of Object.values(adaptadoresBloqueados)) {
    for (const metodo of ['testarConexao','executarTurno','gerarResumoExecutivo','transcreverAudioEmMemoria'])
      await assert.rejects(adaptador[metodo](), /indisponível/);
  }
});

test('etapas extras preservam perfil e lote, e cada aparelho tem o peso integral dos passos', () => {
  const assistente = casos.find(c => c.id === 'venda-assistente');
  assert.deepEqual(assistente.passos.filter(p => assistente.passosBase.includes(p)), assistente.passosBase);
  for (const variante of Object.keys(perfis)) {
    const lotesBase = lotes(variante);
    const atribuicoes = [];
    for (const [i,par] of lotesBase.entries()) for (const grupo of par) {
      if (grupo.casos.includes(assistente)) atribuicoes.push([grupo.perfil, i+1]);
      let peso = 0;
      for (const c of grupo.casos) {
        peso += 5;
        for (const [op,,b] of passos(c.passos))
          peso += (op === 'aguarde' && b || op === 'segure') ? b / 1000 : op === 'foto' ? 3 : 1.7;
      }
      assert.ok(Math.abs(grupo.peso - peso) < 0.0001 && grupo.peso <= 132);
    }
    assert.deepEqual(atribuicoes, variante === 'campo' ? [['vendedor',13]] : [['gerente',12],['supervisor',22]]);
  }
});
