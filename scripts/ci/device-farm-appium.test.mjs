import { test } from 'node:test';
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
    assert.deepEqual(tar('-tzf', '-').trim().split('\n').sort(), ['package/', 'package/app.json', 'package/package.json', 'package/roteiro.mjs']);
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
    abrir: async (_, __, auto) => sessoes.push(auto), fechar: async () => sessoes.push('fim'),
    procurar: async id => {
      if (id.startsWith('texto:')) return alerta;
      if (id === 'aviso-localizacao-agora-nao') return variante === 'campo';
      return id !== 'tab-catalogo-catalogo';
    },
    pacote: async () => pacote ?? config.pacote, foto: async () => Buffer.from('png'),
    esperar: async id => { if (id === falha) throw new Error('detalhe sensível'); },
    tocar: async id => cliques.push(id), ocultarTeclado: async () => {}, voltar: async () => {},
    preencher: async id => cliques.push(id),
  };
  const executar = () => dirigir(d, config, nome => capturas.push(nome), relatorio);
  return { executar, relatorio, capturas, cliques, sessoes };
}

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
    assert.ok(s.cliques.includes((variante === 'campo' ? 'mais-' : 'perfil-') + 'catalogo-catalogo'));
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
