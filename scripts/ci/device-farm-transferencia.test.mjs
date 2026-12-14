import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, WriteStream, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Duplex, Readable } from 'node:stream';
import { test } from 'node:test';
import { executar } from './device-farm.mjs';
import { transferir } from './device-farm/transferencia.mjs';

const url = 'https://teste.s3.amazonaws.com/arquivo?assinatura=privada';
const falha = Object.assign(new Error('privado ' + url), { code: 'ECONNRESET' });
const seguro = erro => /Falha na transferência/.test(erro.message) && !erro.cause &&
  !/privad|assinatura|amazonaws|https|arquivo-local/.test(erro.stack);

function resposta(partes, headers = {}, statusCode = 200) {
  return Object.assign(Readable.from(partes, { objectMode: false }), { headers, statusCode, complete: true });
}

function simular(t, enviar) {
  const dir = mkdtempSync(join(tmpdir(), 'fdv-transferencia-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const chamadas = [];
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('GET não usa fetch'));
  t.after(() => assert.equal(fetch.mock.callCount(), 0));
  t.mock.method(https, 'get', (u, opcoes, receber) => {
    const pedido = new EventEmitter();
    const n = chamadas.push({ u, opcoes });
    queueMicrotask(() => enviar(pedido, receber, n, opcoes.signal));
    return pedido;
  });
  return { chamadas, dir, destino: join(dir, 'arquivo-local') };
}

test('evidências recebem dois ZIPs e dois vídeos com pressão de escrita, sem agendar ou enviar', async t => {
  const parte = Buffer.alloc(96 * 1024, 0xab);
  const { dir, chamadas } = simular(t, (_, receber, n) => {
    const partes = [Buffer.from([n]), parte, parte];
    receber(resposta(partes, n % 2 ? { 'content-length': String(1 + 2 * parte.length) } : { 'transfer-encoding': 'chunked' }));
  });
  const conta = '883332786767';
  const id = '11111111-1111-1111-1111-111111111111';
  const base = 'arn:aws:devicefarm:us-west-2:' + conta + ':';
  const projeto = base + 'project:' + id;
  const run = base + 'run:' + id + '/' + id;
  const dados = {
    'get-account-settings': { accountSettings: { awsAccountNumber: conta, trialMinutes: { total: 1000, remaining: 0 } } },
    'describe-stacks': { Stacks: [{ Outputs: [{ OutputKey: 'ProjetoArn', OutputValue: projeto }] }] },
    'get-project': { project: { arn: projeto } },
    'list-runs': { runs: [{ arn: run, type: 'APPIUM_NODE', status: 'COMPLETED' }] },
  };
  const zip = { type: 'CUSTOMER_ARTIFACT', extension: 'zip', url };
  const video = { type: 'VIDEO', extension: 'mp4', url };
  function api(_, cmd, ...args) {
    if (cmd === 'list-artifacts') return { artifacts: args.at(-1) === 'FILE' ? [zip, zip, video, video] : [] };
    assert.ok(Object.hasOwn(dados, cmd), 'Operação inesperada');
    return dados[cmd];
  }
  const resumo = [];
  await executar({ run }, linha => resumo.push(linha), api, undefined, assert.fail, dir, assert.fail);
  assert.match(resumo.at(-1), /2 arquivos visuais — 2 pacote/);
  assert.doesNotMatch(resumo.join(' '), /privad|assinatura|amazonaws|https/);
  assert.equal(chamadas.length, 4);
  for (const [i, nome] of ['appium-1.zip', 'appium-2.zip', '1.mp4', '2.mp4'].entries()) {
    const { u, opcoes } = chamadas[i];
    assert.equal(u.href, url);
    assert.equal(opcoes.agent, false);
    assert.equal(opcoes.rejectUnauthorized, true);
    assert.equal(opcoes.headers.Connection, 'close');
    assert.ok(opcoes.signal instanceof AbortSignal);
    const local = join(dir, 'evidencias-fdv', nome);
    assert.equal(statSync(local).mode & 0o777, 0o600);
    assert.ok(readFileSync(local).equals(Buffer.concat([Buffer.from([i + 1]), parte, parte])));
  }
});

test('URL externa, porta diferente, HTTP e credenciais são recusados antes da rede', async t => {
  const { chamadas, destino } = simular(t, assert.fail);
  for (const prefixo of ['http://teste.amazonaws.com', 'https://aws.amazonaws.com.invalid',
    'https://teste.amazonaws.com:444', 'https://usuario:privada@teste.amazonaws.com', 'https://amazonaws.com'])
    await assert.rejects(transferir(prefixo + '/?assinatura=privada', destino), seguro);
  assert.equal(chamadas.length, 0);
  assert.equal(existsSync(destino), false);
});

test('a criação exclusiva preserva o arquivo local mesmo na falha', async t => {
  const { destino } = simular(t, (_, receber) => receber(resposta(['novo'], { 'content-length': '4' })));
  writeFileSync(destino, 'anterior');
  await assert.rejects(transferir(url, destino), seguro);
  assert.equal(readFileSync(destino, 'utf8'), 'anterior');
});

for (const status of [206, 301, 307, 403, 503]) {
  test('GET rejeita HTTP ' + status + ' sem seguir Location, vazar dados ou repetir', async t => {
    const { destino, chamadas } = simular(t, (_, receber) => receber(resposta(['privado'], { location: url }, status)));
    await assert.rejects(transferir(url, destino), e => seguro(e) && e.message.includes('HTTP ' + status));
    assert.equal(existsSync(destino), false);
    assert.equal(chamadas.length, 1);
  });
}

for (const [nome, enviar] of [
  ['conexão interrompida', pedido => pedido.emit('error', falha)],
  ['erro não reconhecido', pedido => pedido.emit('error', Object.assign(new Error(url), { code: 'privado' }))],
  ['resposta truncada', (_, receber) => receber(resposta(['ab'], { 'content-length': '3' }))],
  ['comprimento inválido', (_, receber) => receber(resposta(['ab'], { 'content-length': '2e0' }))],
  ['resposta sem tamanho ou terminador', (_, receber) => receber(resposta(['ab']))],
  ['conteúdo parcial informado como 200', (_, receber) => receber(resposta(['ab'], { 'content-range': 'bytes 0-1/4', 'content-length': '2' }))],
  ['resposta vazia', (_, receber) => receber(resposta([], { 'content-length': '0' }))],
  ['mensagem incompleta', (_, receber) => receber(Object.assign(resposta(['ab'], { 'content-length': '2' }), { complete: false }))],
  ['erro no corpo', (_, receber) => receber(resposta((async function* () { yield 'ab'; throw falha; })(), { 'content-length': '4' }))],
  ['erro do pedido após os cabeçalhos', (pedido, receber) => {
    receber(resposta(['ab'], { 'content-length': '2' }));
    pedido.emit('error', falha);
  }],
]) {
  test('não mantém evidência parcial ou repete o GET em ' + nome, async t => {
    const { destino, chamadas } = simular(t, enviar);
    await assert.rejects(transferir(url, destino), seguro);
    assert.equal(chamadas.length, 1);
    assert.equal(existsSync(destino), false);
  });
}

test('o prazo também cobre a espera pelos cabeçalhos', async t => {
  const controle = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => controle.signal);
  const { destino, chamadas } = simular(t, (pedido, _, __, signal) => {
    signal.addEventListener('abort', () => pedido.emit('error', new Error('privado')));
    controle.abort();
  });
  await assert.rejects(transferir(url, destino), e => seguro(e) && /tempo esgotado/.test(e.message));
  assert.equal(chamadas.length, 1);
  assert.equal(existsSync(destino), false);
});

test('o limite total de 120 segundos alcança o corpo e desfaz a escrita', async t => {
  const controle = new AbortController();
  const prazo = t.mock.method(AbortSignal, 'timeout', () => controle.signal);
  const { destino, chamadas } = simular(t, (_, receber) => {
    receber(resposta((async function* () { yield 'ab'; controle.abort(); yield 'cd'; })(), { 'content-length': '4' }));
  });
  await assert.rejects(transferir(url, destino), e => seguro(e) && /tempo esgotado/.test(e.message));
  assert.deepEqual(prazo.mock.calls.map(c => c.arguments), [[120000]]);
  assert.equal(chamadas[0].opcoes.signal, controle.signal);
  assert.equal(chamadas.length, 1);
  assert.equal(existsSync(destino), false);
});

for (const [nome, truncar] of [['completo', false], ['interrompido', true]]) {
  test('cliente HTTP recebe corpo ' + nome + ' e o fim da conexão no mesmo ciclo', async t => {
    const dir = mkdtempSync(join(tmpdir(), 'fdv-socket-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const destino = join(dir, 'arquivo-local');
    const bytes = Buffer.alloc(192 * 1024, 0x41);
    // Exercita o cliente HTTP real com um socket em memória, sem DNS, TLS ou rede.
    const conexao = t.mock.method(https.Agent.prototype, 'createConnection', () => new Duplex({
      read() {},
      write(requisicao, _, concluir) {
        assert.ok(requisicao.toString().startsWith('GET '));
        this.push(Buffer.from('HTTP/1.1 200 OK\r\nContent-Length: ' + bytes.length + '\r\nConnection: close\r\n\r\n'));
        this.push(truncar ? bytes.subarray(0, bytes.length - 1) : bytes);
        this.push(null);
        concluir();
      },
    }));
    t.mock.method(globalThis, 'fetch', assert.fail);
    if (truncar) {
      await assert.rejects(transferir(url, destino), seguro);
      assert.equal(existsSync(destino), false);
    } else {
      await transferir(url, destino);
      assert.ok(readFileSync(destino).equals(bytes));
    }
    assert.equal(conexao.mock.callCount(), 1);
  });
}

test('uma falha local de escrita remove só o arquivo incompleto', async t => {
  const { destino, chamadas } = simular(t, (_, receber) => receber(resposta(['dados'], { 'content-length': '5' })));
  const falhar = (_, __, concluir) => concluir(Object.assign(new Error('privado'), { code: 'ENOSPC' }));
  t.mock.method(WriteStream.prototype, '_write', falhar);
  t.mock.method(WriteStream.prototype, '_writev', (_, concluir) => falhar(null, null, concluir));
  await assert.rejects(transferir(url, destino), seguro);
  assert.equal(chamadas.length, 1);
  assert.equal(existsSync(destino), false);
});

// A troca de protocolo entrega o socket ao cliente e pode não produzir response nem error.
for (const evento of ['101 Upgrade', 'fim antes dos cabeçalhos', 'close sem erro']) {
  test('GET fecha o arquivo e remove a cópia incompleta em ' + evento, async t => {
    const dir = mkdtempSync(join(tmpdir(), 'fdv-fechamento-'));
    const destino = join(dir, 'arquivo-local');
    const abrir = fs.open;
    const arquivos = [];
    const aberturas = t.mock.method(fs, 'open', async (...args) => {
      const arquivo = await abrir(...args);
      if (args[0] === destino) arquivos.push(arquivo);
      return arquivo;
    });
    syncBuiltinESMExports();
    let socket;
    let alarme;
    try {
      t.mock.method(globalThis, 'fetch', assert.fail);
      const conexao = evento === 'close sem erro'
        ? t.mock.method(https, 'get', () => {
          const pedido = new EventEmitter();
          queueMicrotask(() => pedido.emit('close'));
          return pedido;
        })
        : t.mock.method(https.Agent.prototype, 'createConnection', () => {
          socket = new Duplex({
            read() {},
            write(_, __, concluir) {
              if (evento === '101 Upgrade') {
                this.push(Buffer.from('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'));
              } else this.push(null);
              concluir();
            },
          });
          return socket;
        });
      const limite = new Promise((_, rejeitar) => {
        alarme = setTimeout(() => rejeitar(new Error('GET pendente após o encerramento')), 2000);
      });
      await assert.rejects(Promise.race([transferir(url, destino), limite]),
        e => seguro(e) && (evento !== '101 Upgrade' || /HTTP 101/.test(e.message)));
      assert.equal(conexao.mock.callCount(), 1);
      if (evento !== 'close sem erro') assert.equal(socket.destroyed, true);
      assert.equal(arquivos.length, 1);
      assert.equal(arquivos[0].fd, -1);
      assert.equal(existsSync(destino), false);
    } finally {
      clearTimeout(alarme);
      aberturas.mock.restore();
      syncBuiltinESMExports();
      socket?.destroy();
      for (const arquivo of arquivos) if (arquivo.fd >= 0) await arquivo.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
