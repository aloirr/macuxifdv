import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pacoteAppium } from './device-farm/pacote.mjs';
import { appium, dirigir, saude } from './device-farm/roteiro.mjs';

test('pacote fechado com a variante correta sem herdar o ambiente do runner', t => {
  const dir = mkdtempSync(join(tmpdir(), 'fdv-teste-appium-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => pacoteAppium(dir, '../campo'));
  for (const variante of ['campo', 'gestao']) {
    const [zip, spec] = pacoteAppium(dir, variante);
    assert.equal(execFileSync('unzip', ['-Z1', zip.arquivo], { encoding: 'utf8' }).trim(), 'macuxi.tgz');
    const input = execFileSync('unzip', ['-p', zip.arquivo]);
    const tar = (...args) => execFileSync('tar', args, { input, encoding: 'utf8' });
    assert.deepEqual(tar('-tzf', '-').trim().split('\n').sort(), ['package/', 'package/app.json', 'package/gestos.mjs', 'package/package.json', 'package/permissoes.mjs', 'package/roteiro.mjs']);
    assert.deepEqual(JSON.parse(tar('-xOzf', '-', 'package/app.json')), { variante, pacote: 'br.com.macuxi.' + variante });
    assert.equal(tar('-xOzf', '-', 'package/roteiro.mjs'), readFileSync(new URL('./device-farm/roteiro.mjs', import.meta.url), 'utf8'));
    const yml = readFileSync(spec.arquivo, 'utf8');
    assert.match(yml, /devicefarm-cli use appium 3/);
    assert.match(yml, /node roteiro.mjs/);
    assert.doesNotMatch(yml, /npm install|SENHA|TOKEN|--relaxed-security/);
  }
});

function simular(variante, { alerta = false, autenticar = false, falha = '', pacote } = {}) {
  const relatorio = { etapas: [] }, capturas = [], cliques = [], sessoes = [];
  const config = { variante, pacote: 'br.com.macuxi.' + variante, observarPermissoes: true,
    conta: autenticar ? { email: 'teste@example.invalid', senha: 'somente-ficticia' } : null };
  const d = {
    dispensarNotificacoes: async () => false,
    abrir: async (_, __, auto) => sessoes.push(auto), fechar: async () => sessoes.push('fim'),
    procurar: async id => {
      if (id === 'servidor-exposto') return false;
      if (id === 'esqueci-email-focado') return cliques.includes('esqueci.email');
      if (id.startsWith('texto:')) return alerta;
      if (id === 'aviso-localizacao-agora-nao') return variante === 'campo';
      return id !== 'tab-catalogo-catalogo';
    },
    pacote: async () => pacote ?? config.pacote, foto: async () => Buffer.from('png'),
    esperar: async id => { if (id === falha) throw new Error('detalhe sensível'); },
    tocar: async id => cliques.push(id), ocultarTeclado: async () => {}, tecladoVisivel: async () => false, voltar: async () => {},
    preencher: async id => cliques.push(id),
  };
  const executar = () => dirigir(d, config, nome => capturas.push(nome), relatorio);
  return { executar, relatorio, capturas, cliques, sessoes, d, config };
}

test('primeira abertura resolve a notificação antes do aviso de localização e mantém as duas sessões', async () => {
  const s = simular('campo');
  let bloqueada = true;
  const procurar = s.d.procurar;
  s.d.procurar = id => {
    assert.equal(bloqueada, false, 'diálogo do Android ainda em primeiro plano');
    return procurar(id);
  };
  s.d.dispensarNotificacoes = async () => {
    const aberta = bloqueada;
    bloqueada = false;
    return aberta;
  };
  await s.executar();
  assert.equal(s.relatorio.notificacoesRecusadas, true);
  assert.deepEqual(s.sessoes, [false, 'fim', true, 'fim']);
  assert.deepEqual(s.relatorio.etapas.slice(0, 2).map(e => e.nome), ['localizacao', 'permissoes']);
  assert.equal(s.relatorio.resultado, 'entrada-verificada-sem-autenticacao');
});

test('W3C instala antes de ativar e recusa apenas notificações da variante no controlador do Android', async () => {
  const chamadas = [];
  let pacote = 'com.google.android.permissioncontroller';
  let presente = true;
  const d = appium(async (url, o) => {
    const dados = o.body && JSON.parse(o.body);
    chamadas.push({ url, dados });
    const value = url.endsWith('/session') ? { sessionId: 'id' }
      : dados?.script === 'mobile: getCurrentPackage' ? pacote
      : url.endsWith('/elements') ? (presente ? [{ 'element-6066-11e4-a52e-4f735466cecf': 'negar' }] : []) : null;
    return Response.json({ value });
  });
  await d.abrir('campo.apk', 'id', false, 'br.com.macuxi.campo');
  assert.equal(chamadas[0].dados.capabilities.alwaysMatch['appium:autoLaunch'], false);
  assert.deepEqual(chamadas[1].dados, { script: 'mobile: activateApp', args: [{ appId: 'br.com.macuxi.campo' }] });
  assert.equal(await d.dispensarNotificacoes('campo'), true);
  const seletor = chamadas.find(c => c.url.endsWith('/elements')).dados.value;
  for (const parte of ['permission_message', 'Macuxi Campo', 'notifications', 'notificações', 'permission_deny_button'])
    assert.ok(seletor.includes(parte));
  pacote = 'com.android.permissioncontroller';
  presente = false;
  assert.equal(await d.dispensarNotificacoes('gestao'), false);
  assert.match(chamadas.at(-1).dados.value, /Macuxi Gestão/);
  pacote = 'outro.app';
  presente = true;
  assert.equal(await d.dispensarNotificacoes('campo'), false);
  assert.equal(chamadas.filter(c => c.url.endsWith('/element/negar/click')).length, 1);
  await d.fechar();
});

for (const variante of ['campo', 'gestao']) {
  test('entrada sem envio de e-mail ou senha em ' + variante, async () => {
    const s = simular(variante);
    await s.executar();
    assert.deepEqual(s.sessoes, [false, 'fim', true, 'fim']);
    assert.deepEqual(s.cliques, [...(variante === 'campo' ? ['aviso-localizacao-agora-nao'] : []),
      'login.entrar', 'login.esqueci', 'esqueci.email', 'esqueci.voltar-login']);
    assert.equal(s.relatorio.resultado, 'entrada-verificada-sem-autenticacao');
    assert.ok(s.capturas.some(n => n.endsWith('-permissoes.png')));
    assert.ok(s.capturas.at(-1).endsWith('-retorno-login.png'));
  });
  test('conta de ensaio percorre as consultas em ' + variante, async () => {
    const s = simular(variante, { autenticar: true });
    await s.executar();
    assert.equal(s.relatorio.resultado, 'consultas-verificadas');
    assert.ok(s.cliques.includes('tab-mais'));
    assert.ok(s.cliques.includes('mais-catalogo-catalogo'));
    assert.ok(!s.cliques.some(id => id === 'abrir-perfil' || id.startsWith('perfil-')));
    assert.ok(s.relatorio.etapas.some(e => e.nome === 'retorno-mais-catalogo-catalogo' && e.rota === '/mais'));
    for (const id of ['core-clientes', 'vendedor-pedidos', 'catalogo-catalogo', 'clientes-filtros'])
      assert.ok(s.relatorio.etapas.some(e => e.nome === id));
    assert.doesNotMatch(JSON.stringify(s.relatorio), /example.invalid|somente-ficticia/);
  });
}

test('alerta real da rodada anterior interrompe antes de autenticar e preserva recuperação', async () => {
  const s = simular('gestao', { alerta: true, autenticar: true });
  await assert.rejects(s.executar(), /servidor-indisponivel/);
  assert.equal(s.relatorio.alertaServidor, true);
  assert.equal(s.relatorio.resultado, 'falhou');
  assert.ok(s.cliques.includes('esqueci.voltar-login'));
  assert.ok(!s.cliques.includes('login.senha'));
  assert.equal(s.sessoes.at(-1), 'fim');
});

test('não captura outro aplicativo nem a tela com dados de autenticação', async () => {
  const outro = simular('campo', { pacote: 'externo' });
  await assert.rejects(outro.executar(), /localizacao/);
  assert.equal(outro.capturas.length, 0);
  const s = simular('campo', { autenticar: true, falha: 'tab-inicio' });
  await assert.rejects(s.executar(), /^Error: Roteiro interrompido em autenticacao$/);
  assert.ok(!s.capturas.includes('falha.png'));
  assert.equal(s.sessoes.at(-1), 'fim');
});

test('W3C abre sessão local UiAutomator2, usa testID literal e encerra a sessão', async () => {
  const chamadas = [];
  const d = appium(async (url, o) => {
    const dados = o.body && JSON.parse(o.body);
    chamadas.push({ url, metodo: o.method, dados });
    const value = url.endsWith('/session') ? { sessionId: 'dispositivo' }
      : url.endsWith('/elements') ? [{ 'element-6066-11e4-a52e-4f735466cecf': 'alvo' }] : null;
    return Response.json({ value });
  });
  await d.abrir('/teste.apk', 'aparelho', true);
  await d.tocar('login.entrar');
  await d.fechar();
  assert.equal(chamadas[0].dados.capabilities.alwaysMatch['appium:automationName'], 'UiAutomator2');
  assert.equal(chamadas[1].dados.value, '//*[@resource-id="login.entrar"]');
  assert.equal(chamadas[2].url, 'http://127.0.0.1:4723/session/dispositivo/element/alvo/click');
  assert.equal(chamadas[3].metodo, 'DELETE');
});

test('saúde do host é independente do app e não registra o corpo da resposta', async () => {
  const r = await saude(async url => {
    assert.equal(url, 'https://api-homolog.macuxifdv.com.br/v1/saude');
    return new Response('privado', { status: 503 });
  });
  assert.equal(r.http, 503);
  assert.doesNotMatch(JSON.stringify(r), /privado/);
  assert.equal((await saude(async () => { throw new Error('rede'); })).http, null);
});

test('uma única consulta W3C cobre o cartão, os controles antigos e o endereço em texto', async () => {
  const chamadas = [];
  const d = appium(async (url, o) => {
    chamadas.push([url, JSON.parse(o.body)]);
    return Response.json({ value: url.endsWith('/session') ? { sessionId: 'id' } : [] });
  });
  await d.abrir('app.apk', 'id', true);
  await d.procurar('servidor-exposto');
  assert.equal(chamadas.length, 2);
  assert.match(chamadas[1][0], /\/elements$/);
  for (const item of ['login.alterar-servidor', 'login.servidor-', 'profile-server', 'Alterar servidor', 'Testar e salvar', 'https://'])
    assert.ok(chamadas[1][1].value.includes(item), item);
});

for (const variante of ['campo', 'gestao']) {
  test(variante + ' interrompe antes de abrir, gravar ou autenticar se o login expuser servidor', async () => {
    const s = simular(variante, { autenticar: true });
    const procurar = s.d.procurar;
    s.d.procurar = id => id === 'servidor-exposto' || procurar(id);
    await assert.rejects(s.executar(), /servidor-exposto/);
    assert.equal(s.relatorio.servidorExposto, 'login');
    assert.ok(!s.cliques.some(id => id.startsWith('login.')));
    assert.ok(!s.capturas.some(n => n.includes('login') || n === 'falha.png'));
  });

  test(variante + ' recusa endereço no Perfil e após rolagem sem salvar o quadro', async () => {
    const s = simular(variante, { autenticar: true });
    s.config.observarPermissoes = false;
    s.config.casos = [{ id: 'inicio-perfil', passos: [
      ['foto', 'conta', 'profile'], ['role'], ['foto', 'versao', 'versao-app'],
    ] }];
    s.config.salvar = () => {};
    s.config.offline = () => {};
    let rolou = false;
    s.d.rolar = () => { rolou = true; };
    s.d.procurar = id => id === 'servidor-exposto' ? rolou : !id.startsWith('texto:Servidor');
    await assert.rejects(s.executar(), /servidor-exposto/);
    assert.equal(s.relatorio.servidorExposto, 'inicio-perfil-versao');
    assert.deepEqual(s.relatorio.pendencias.map(p => p.caso), ['inicio-perfil']);
    assert.ok(s.capturas.some(n => n.includes('inicio-perfil-conta')));
    assert.ok(!s.capturas.some(n => n.includes('inicio-perfil-versao')));
  });
}

test('o APK isolado só passa com login concluído no próprio HTTPS após a validação local', async () => {
  const { observarLoginLocal } = await import('./device-farm/roteiro.mjs');
  const servidor = new EventEmitter(), saudeIsolada = { http: 200 };
  observarLoginLocal(servidor, saudeIsolada);
  function pedido(method, url, statusCode) {
    const resposta = new EventEmitter();
    resposta.statusCode = statusCode;
    servidor.emit('request', { method, url }, resposta);
    return resposta;
  }
  pedido('GET', '/v1/auth/login', 200).emit('finish');
  pedido('POST', '/v1/auth/login', 401).emit('finish');
  pedido('POST', '/v1/ajuda', 200).emit('finish');
  const resposta = pedido('POST', '/v1/auth/login', 200);
  const s = simular('campo', { autenticar: true });
  s.config.saudeIsolada = saudeIsolada;
  await assert.rejects(s.executar(), /login-fora-do-host/);
  assert.equal(saudeIsolada.loginLocal, false);
  resposta.emit('finish');
  assert.deepEqual(saudeIsolada, { http: 200, loginLocal: true });
  const ok = simular('gestao', { autenticar: true });
  ok.config.saudeIsolada = saudeIsolada;
  await ok.executar();
  assert.equal(ok.relatorio.resultado, 'consultas-verificadas');
});

test('build isolado fixa e confere o loopback no bundle e dispensa a flag de edição', () => {
  const preparo = readFileSync(new URL('./device-farm/preparar-isolado.sh', import.meta.url), 'utf8');
  assert.ok(preparo.includes('export EXPO_PUBLIC_API_URL=https://127.0.0.1:18443/v1'));
  assert.ok(preparo.includes('unset EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR'));
  assert.ok(preparo.includes('unzip -p "$apk" assets/index.android.bundle | grep -aF "$EXPO_PUBLIC_API_URL"'));
});

test('o encerramento falho invalida até a saída antecipada sem autenticação', async () => {
  const s = simular('campo');
  s.config.observarPermissoes = false;
  s.d.fechar = async () => { throw Error('detalhe sensível'); };
  await assert.rejects(s.executar(), /^Error: Appium não encerrou a sessão\.$/);
  assert.equal(s.relatorio.resultado, 'falhou');
  assert.equal(s.relatorio.falhaEncerramento, true);
  assert.doesNotMatch(JSON.stringify(s.relatorio), /detalhe sensível/);
});

test('falhas simultâneas preservam etapa e encerramento sem expor detalhes', async () => {
  const s = simular('gestao', { autenticar: true, falha: 'tab-inicio' });
  s.config.observarPermissoes = false;
  s.d.fechar = async () => { throw Error('detalhe sensível'); };
  await assert.rejects(s.executar(), erro => {
    assert.ok(erro instanceof AggregateError);
    assert.deepEqual(erro.errors.map(e => e.message),
      ['Roteiro interrompido em autenticacao', 'Appium não encerrou a sessão.']);
    return true;
  });
  assert.equal(s.relatorio.resultado, 'falhou');
  assert.equal(s.relatorio.etapa, 'autenticacao');
  assert.equal(s.relatorio.falhaEncerramento, true);
  assert.doesNotMatch(JSON.stringify(s.relatorio), /detalhe sensível/);
});

for (const variante of ['campo', 'gestao']) {
  test('recuperação com foco automático evita menu nativo em ' + variante, async () => {
    const s = simular(variante);
    let teclado = true;
    let estabilizando = true;
    const procurar = s.d.procurar;
    s.d.procurar = async id => id === 'esqueci-email-focado' || procurar(id);
    s.d.ocultarTeclado = async () => { teclado = false; };
    const tocar = s.d.tocar;
    s.d.tocar = async id => {
      if (id === 'esqueci.email') throw Error('Menu nativo sobre o e-mail.');
      if (id === 'esqueci.voltar-login') assert.equal(estabilizando, false);
      await tocar(id);
    };
    s.d.tecladoVisivel = async () => {
      if (teclado) return true;
      if (estabilizando) { estabilizando = false; return true; }
      return false;
    };
    await s.executar();
    assert.ok(s.cliques.includes('esqueci.voltar-login'));
    assert.ok(s.relatorio.etapas.some(e => e.nome === 'recuperacao-foco'));
    assert.ok(s.relatorio.etapas.some(e => e.nome === 'retorno-login'));
  });
}

test('falha de teclado em recuperação interrompe antes do login e registra só a etapa', async () => {
  const s = simular('gestao');
  s.d.tecladoVisivel = async () => true;
  s.d.ocultarTeclado = async () => { throw Error('detalhe privado'); };
  await assert.rejects(s.executar(), /interrompido em recuperacao-recolher-teclado/);
  assert.equal(s.relatorio.resultado, 'falhou');
  assert.equal(s.cliques.includes('esqueci.voltar-login'), false);
  assert.equal(JSON.stringify(s.relatorio).includes('detalhe privado'), false);
});

test('cliente Appium usa a consulta de teclado real antes e depois de recolher', async () => {
  const pedidos = [];
  let aberto = true;
  const d = appium(async (url, o) => {
    assert.equal(url, 'http://127.0.0.1:4723/session/execute/sync');
    const { script, args } = JSON.parse(o.body);
    assert.deepEqual(args, []);
    pedidos.push(script);
    if (script === 'mobile: hideKeyboard') aberto = false;
    return { ok: true, json: async () => ({ value: aberto }) };
  });
  assert.equal(await d.tecladoVisivel(), true);
  await d.ocultarTeclado();
  assert.equal(await d.tecladoVisivel(), false);
  assert.deepEqual(pedidos, ['mobile: isKeyboardShown', 'mobile: isKeyboardShown', 'mobile: hideKeyboard', 'mobile: isKeyboardShown']);
});

test('o seletor de foco só consulta identificador e foco do e-mail de recuperação', async () => {
  const d = appium(async (url, o) => {
    assert.ok(url.endsWith('/elements'));
    const body = JSON.parse(o.body);
    assert.deepEqual(body, { using: 'xpath', value: '//*[@resource-id="esqueci.email" and @focused="true"]' });
    return { ok: true, json: async () => ({ value: [{ 'element-6066-11e4-a52e-4f735466cecf': 'entrada' }] }) };
  });
  assert.equal(await d.procurar('esqueci-email-focado'), 'entrada');
});

test('não registra teclado de nenhum módulo se ele faltar ou sumir durante a captura', async () => {
  const { capturarTeclado } = await import('./device-farm/gestos.mjs');
  for (const estados of [[false], [true, false], [true, true]]) {
    const sequencia = estados.slice();
    let fotos = 0;
    const d = { tecladoVisivel: async () => sequencia.shift(), foto: async () => ++fotos };
    if (estados.at(-1)) assert.equal(await capturarTeclado(d), 1);
    else await assert.rejects(capturarTeclado(d), /Teclado ausente/);
    assert.equal(fotos, estados[0] ? 1 : 0);
  }
});

test('na recuperação, foco não comprova teclado e perder o foco invalida a foto', async () => {
  const s = simular('campo');
  const leituras = [true, false];
  s.d.tecladoVisivel = async () => leituras.shift() ?? false;
  await s.executar();
  assert.equal(s.relatorio.tecladoRecuperacao, false);
  const g = simular('gestao');
  const procurar = g.d.procurar;
  g.d.procurar = id => id === 'esqueci-email-focado' ? false : procurar(id);
  await assert.rejects(g.executar(), /interrompido em recuperacao-foco/);
  assert.ok(!g.relatorio.etapas.some(e => e.nome === 'recuperacao-foco'));
});
