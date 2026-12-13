import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { controleRede } from './device-farm/isolado.mjs';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { casos, distribuir, lotes, passos, perfis, selecionar } from './device-farm/plano.mjs';
import { auditar } from './device-farm/auditar.mjs';
import { destino, seletor } from './device-farm/gestos.mjs';
import { parametros } from './device-farm.mjs';
import { dirigir } from './device-farm/roteiro.mjs';
import './device-farm/permissoes.test.mjs';

const raiz = new URL('../../', import.meta.url);
const ler = nome => readFileSync(new URL(nome, raiz), 'utf8');

// Conferência independente das rotas declaradas nos apps e nos módulos.
function inventario(app) {
  const rotas = readdirSync(new URL('apps/mobile/src/app/', raiz), { recursive: true }).map(n => n.split('/').at(-1))
    .filter(n => n.endsWith('.tsx') && !['_layout.tsx', 'diagnostico-carga.tsx', '[...caminho].tsx'].includes(n))
    .filter(n => app === 'campo' || n !== 'mais.tsx')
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
    assert.equal(rotas.size, variante === 'campo' ? 36 : 34);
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
  let camera = false, aviso = true;
  const d = { abrir: async () => {}, fechar: async () => {}, pacote: async () => pacote,
    foto: async () => Buffer.from('png'), esperar: async () => {}, ocultarTeclado: async () => {},
    procurar: async id => id === 'aviso-localizacao-agora-nao' ? aviso : id === 'permissoes-botao' && !camera,
    tocar: async id => { if (id === 'aviso-localizacao-agora-nao') {camera = true; aviso = false;} },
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

  test(variante + ' mantém o lote de rede por perfil e abre diagnóstico sem controle de simulação', () => {
    const partes = lotes(variante).flatMap((lote, i) =>
      lote.filter(p => p.casos.includes(caso)).map(p => [i + 1, p.perfil]));
    assert.deepEqual(partes, variante === 'campo' ? [[12, 'vendedor'], [20, 'promotor']] : [[5, 'gerente'], [15, 'supervisor']]);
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
