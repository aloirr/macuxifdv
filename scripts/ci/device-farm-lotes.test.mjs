import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parametros, executar } from './device-farm.mjs';

const env = {
  GITHUB_REPOSITORY: 'aloirr/macuxifdv', GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_ACTOR_ID: '29822524', GITHUB_TRIGGERING_ACTOR: 'aloirr', GITHUB_RUN_ATTEMPT: '1', GITHUB_SHA: 'a'.repeat(40),
  OPERACAO: 'testar-gestao', AMBOS: 'true', APARELHOS: '2', ROTEIRO: 'appium-isolado', VERSAO: '1.0.87',
  LOTE: '20-22', RUNNER_TEMP: '/tmp',
};

test('faixa só aceita pares autorizados no main até o fim do plano', () => {
  for (const dif of [{ AMBOS: 'false' }, { APARELHOS: '1' }, { ROTEIRO: 'appium' }, { GITHUB_RUN_ATTEMPT: '2' },
    { GITHUB_REF: 'outra' }, { RUN_ID: '1' }, { GITHUB_ACTOR_ID: '42' }, { OPERACAO: 'testar-ambos' },
    ...['22-22', '01-22', '6-21', '0-22', '6-23', '1-2-22'].map(LOTE => ({ LOTE }))])
    assert.throws(() => parametros({ ...env, ...dif }));
  const a = parametros({ ...env, LOTE: '6-22' });
  const b = parametros({ ...env, OPERACAO: 'testar-campo', LOTE: '6-22' });
  assert.equal(a.rodadas.length, 17);
  assert.equal(b.rodadas.length, 16);
  assert.deepEqual(a.paralelas, b.rodadas);
  assert.equal(a.rodadas[0].teste, parametros({ ...env, LOTE: '6' }).teste);
  assert.equal(new Set([...a.rodadas, ...b.rodadas].map(p => p.teste)).size, 33);
});

function ensaio(t, lote = env.LOTE, operacao = env.OPERACAO) {
  const dir = mkdtempSync(join(tmpdir(), 'fdv-faixa-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const plano = parametros({ ...env, OPERACAO: operacao, LOTE: lote, RUNNER_TEMP: dir });
  const conta = '883332786767';
  const base = 'arn:aws:devicefarm:us-west-2:' + conta + ':';
  const id = '11111111-1111-1111-1111-111111111111';
  const arn = (tipo, n) => base + tipo + ':' + id + '/' + id.slice(0, -2) + String(n).padStart(2, '0');
  const projeto = base + 'project:' + id;
  const uploads = [], pedidos = [], resumo = [], runs = [];
  const ativo = (p, n) => ({ name: p.teste, arn: arn('run', n), type: 'APPIUM_NODE', status: 'PENDING',
    totalJobs: 0, deviceSelectionResult: { maxDevices: 2 }, jobTimeoutMinutes: 5 });
  const s = { plano, ativo, uploads, pedidos, resumo, runs, saldo: 110 };
  function api(_, cmd, ...args) {
    switch (cmd) {
      case 'get-account-settings': return { accountSettings: { awsAccountNumber: conta, trialMinutes: { total: 1000, remaining: s.saldo } } };
      case 'describe-stacks': return { Stacks: [{ Outputs: [{ OutputKey: 'ProjetoArn', OutputValue: projeto }] }] };
      case 'get-project': return { project: { arn: projeto } };
      case 'list-runs': return { runs: s.listar ? s.listar() : runs, nextToken: s.proxima };
      case 'create-upload': {
        const upload = { type: args[5], arn: arn('upload', uploads.length), status: 'SUCCEEDED',
          url: 'https://teste.s3.amazonaws.com/' + args[3] + '?privado' };
        uploads.push(upload);
        return { upload };
      }
      case 'get-upload': return { upload: uploads.find(u => u.arn === args[1]) };
      case 'schedule-run': {
        const pedido = JSON.parse(args[1]);
        pedidos.push(pedido);
        const run = ativo({ teste: pedido.name }, pedidos.length);
        runs.push(run);
        s.depois?.();
        return { run };
      }
      default: assert.fail(cmd);
    }
  }
  writeFileSync(plano.arquivo, 'apk');
  writeFileSync(join(dir, 'isolado.ok'), plano.teste + ' ' + createHash('sha256').update('apk').digest('hex'));
  for (const nome of ['pg', 'db']) mkdirSync(join(dir, 'fdv-local', nome), { recursive: true });
  for (const nome of ['localhost.crt', 'localhost.key']) writeFileSync(join(dir, 'fdv-local', nome), 'fictício');
  s.transferir = () => executar(plano, l => resumo.push(l), api, undefined, assert.fail, dir, assert.fail);
  s.rodar = () => executar(plano, l => resumo.push(l), api, async () => {}, async () => {}, dir, assert.fail);
  return s;
}

test('os dois apps exigem 490 minutos para a faixa integral e recusam 489,99 antes do envio', async t => {
  for (const [operacao, total] of [['testar-campo', 21], ['testar-gestao', 22]]) {
    const s = ensaio(t, '1-22', operacao);
    assert.equal(s.plano.rodadas.length, total);
    assert.equal(new Set([...s.plano.rodadas, ...s.plano.paralelas].map(p => p.teste)).size, 43);
    s.saldo = 489.99;
    await assert.rejects(s.rodar(), /Margem de franquia insuficiente/);
    assert.equal(s.uploads.length, 0);
    assert.equal(s.pedidos.length, 0);
    s.saldo = 490;
    await s.rodar();
    assert.deepEqual(s.pedidos.map(p => p.name), s.plano.rodadas.map(p => p.teste));
  }
});

test('um APK e um pacote para a variante, uma especificação por lote, sem reagendar', async t => {
  const s = ensaio(t);
  s.runs.push(s.ativo(s.plano.paralelas[0], 9));
  await s.rodar();
  await s.rodar();
  assert.deepEqual(s.pedidos.map(p => p.name), s.plano.rodadas.map(p => p.teste));
  assert.equal(s.uploads.length, 5);
  assert.equal(new Set(s.pedidos.map(p => p.appArn)).size, 1);
  assert.equal(new Set(s.pedidos.map(p => p.test.testPackageArn)).size, 1);
  assert.equal(new Set(s.pedidos.map(p => p.test.testSpecArn)).size, 3);
  assert.ok(s.pedidos.every(p => p.executionConfiguration.jobTimeoutMinutes === 5 && p.deviceSelectionConfiguration.maxDevices === 2));
});

test('reserva os dois apps, recusa histórico incompleto e execuções alheias ou ambíguas antes do upload', async t => {
  for (const alterar of [s => s.saldo = 109.99, s => s.proxima = 'página', s => s.runs.push({ status: 'RUNNING', name: 'outro' }),
    s => s.runs.push(s.ativo(s.plano.rodadas[0], 1), s.ativo(s.plano.rodadas[0], 2)),
    s => s.runs.push({ ...s.ativo(s.plano.paralelas[0], 1), totalJobs: 3 })]) {
    const s = ensaio(t);
    alterar(s);
    await assert.rejects(s.rodar(), /franquia|incompleto|andamento|divergente/);
    assert.equal(s.uploads.length, 0);
  }
});

test('após início parcial interrompe na perda de saldo ou confirmação sem repetir ScheduleRun', async t => {
  for (const falha of ['saldo', 'historico', 'incerto']) {
    const s = ensaio(t);
    s.depois = () => {
      if (falha === 'saldo') s.saldo--;
      if (falha === 'historico') s.runs.pop();
      if (falha === 'incerto') throw Error('incerto');
    };
    await assert.rejects(s.rodar(), /franquia|incerto/);
    assert.equal(s.pedidos.length, 1);
    assert.ok(s.resumo.some(l => l.includes(s.pedidos[0].name)));
    if (falha !== 'incerto') assert.ok(s.resumo.some(l => l.includes(':run:')));
  }
});

test('antes de agendar a próxima, relê o histórico sem repetir o disparo já confirmado pelo ARN', async t => {
  const s = ensaio(t);
  let atrasos = 0;
  s.listar = () => s.pedidos.length === 1 && atrasos++ < 2 ? [] : s.runs.map(({ arn, name, status }) => ({ arn, name, status }));
  await s.rodar();
  assert.equal(atrasos, 3);
  assert.deepEqual(s.pedidos.map(p => p.name), s.plano.rodadas.map(p => p.teste));
});

test('não presume capacidade da variante irmã e dispensa o envio de especificações já agendadas', async t => {
  const s = ensaio(t);
  const irma = s.ativo(s.plano.paralelas[0], 8);
  delete irma.deviceSelectionResult;
  s.runs.push(irma);
  await assert.rejects(s.rodar(), /divergente/);
  assert.equal(s.uploads.length, 0);
  irma.totalJobs = 2;
  s.runs.push(s.ativo(s.plano.rodadas[1], 9));
  await s.rodar();
  assert.equal(s.uploads.length, 4);
  assert.deepEqual(s.pedidos.map(p => p.name), [s.plano.rodadas[0].teste, s.plano.rodadas[2].teste]);
});

test('a segunda leva não tenta reutilizar conexão ociosa após os agendamentos da primeira', async t => {
  const s = ensaio(t, '6-22');
  s.saldo = 390;
  const recebidos = [];
  t.mock.method(globalThis, 'fetch', async (url, opcoes) => {
    recebidos.push([url.pathname, opcoes, s.pedidos.length]);
    return new Response(null);
  });
  await s.transferir();
  assert.equal(recebidos.length, 19);
  for (const [, opcoes] of recebidos) {
    assert.equal(opcoes.method, 'PUT');
    const headers = new Headers(opcoes.headers);
    assert.equal(headers.get('connection'), 'close');
    assert.equal(headers.get('content-type'), 'application/octet-stream');
    assert.ok(opcoes.body.size > 0);
    assert.equal(opcoes.redirect, 'error');
    assert.ok(opcoes.signal instanceof AbortSignal);
  }
  const specs = recebidos.slice(2);
  assert.deepEqual(specs.map(([nome, , jaEnviados]) => [nome, jaEnviados]),
    Array.from({ length: 17 }, (_, i) => ['/appium-lote-' + (i + 6) + '.yml', Math.floor(i / 3) * 3]));
  assert.equal(s.pedidos.length, 17);
  assert.equal(new Set(s.pedidos.map(x => x.name)).size, 17);
});

test('falha ao transferir a segunda leva preserva 6–8, sem novo pedido nem exposição de URL', async t => {
  for (const [motivo, falhar] of [
    [/HTTP 503/, () => new Response('privado', { status: 503 })],
    [/UND_ERR_SOCKET/, () => { throw new TypeError('privado', { cause: { code: 'UND_ERR_SOCKET' } }); }],
    [/transferência/, () => { throw new TypeError('privado', { cause: { code: 'privado' } }); }],
  ]) {
    const s = ensaio(t, '6-22');
    s.saldo = 390;
    const chamadas = [];
    const f = t.mock.method(globalThis, 'fetch', async url => {
      chamadas.push(url.pathname);
      if (url.pathname === '/appium-lote-9.yml') return falhar();
      return new Response(null);
    });
    await assert.rejects(s.transferir(), e => motivo.test(e.message) && !/privado|amazonaws|https/.test(e.message));
    f.mock.restore();
    assert.deepEqual(s.pedidos.map(p => p.name), s.plano.rodadas.slice(0, 3).map(p => p.teste));
    assert.equal(chamadas.filter(n => n === '/appium-lote-9.yml').length, 1);
    assert.doesNotMatch(s.resumo.join(' '), /privado|amazonaws|https/);
    assert.equal(s.resumo.filter(l => l.startsWith('Teste inicial agendado:')).length, 3);
  }
});
