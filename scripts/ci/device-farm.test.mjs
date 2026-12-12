import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conferir, parametros, executar, franquia } from './device-farm.mjs';

const conta = '883332786767';
const base = `arn:aws:devicefarm:us-west-2:${conta}:`;
const id = '11111111-1111-1111-1111-111111111111';
const projeto = base + 'project:' + id;
const run = base + 'run:' + id + '/' + id;
const arn = base + 'upload:' + id + '/' + id;
const env = { GITHUB_REPOSITORY: 'aloirr/macuxifdv', GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch',
  OPERACAO: 'saldo', RUNNER_TEMP: '/tmp' };
const accountSettings = { awsAccountNumber: conta, trialMinutes: { total: 250, remaining: 0 } };

function simular(t) {
  const dir = mkdtempSync(join(tmpdir(), 'farm-fdv-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const chamadas = [], resumo = [], envio = [];
  const dados = {
    'get-account-settings': { accountSettings },
    'describe-stacks': { Stacks: [{ Outputs: [{ OutputKey: 'ProjetoArn', OutputValue: projeto }] }] },
    'get-project': { project: { arn: projeto } },
    'create-upload': { upload: { arn, url: 'url-temporaria' } },
    'get-upload': { upload: { arn, type: 'ANDROID_APP', status: 'SUCCEEDED' } },
    'get-run': { run: { arn: run, status: 'COMPLETED' } },
  };
  function api(servico, cmd, ...args) {
    chamadas.push(cmd);
    if (cmd === 'list-artifacts') return { artifacts: [
      args.at(-1) === 'FILE' ? { type: 'VIDEO', extension: 'mp4' } : { type: 'SCREENSHOT', extension: 'png', name: '../arquivo' },
      { type: 'DEVICE_LOG', extension: 'txt' }, { type: 'SCREENSHOT', extension: '../../arquivo' },
    ] };
    assert.ok(Object.hasOwn(dados, cmd), 'Operação proibida ' + cmd);
    return dados[cmd];
  }
  const rodar = p => executar(p, l => resumo.push(l), api, async (...a) => envio.push(a), async () => {}, dir);
  return { dir, chamadas, dados, resumo, envio, rodar };
}

test('saldo é somente leitura inclusive com franquia esgotada', async t => {
  const s = simular(t);
  await s.rodar(parametros(env));
  assert.deepEqual(s.chamadas, ['get-account-settings']);
  assert.match(s.resumo[0], /0 de 250/);
  assert.match(franquia({ ...accountSettings, trialMinutes: { total: 1000, remaining: 12.35 } }), /12.35 de 1000/);
});

test('conta, saldo ausente ou inválido interrompem antes de acessar o projeto', async t => {
  const s = simular(t);
  for (const remaining of [undefined, null, -1, 251, '250', Infinity]) {
    assert.throws(() => franquia({ ...accountSettings, trialMinutes: { total: 250, remaining } }));
  }
  assert.throws(() => franquia({ ...accountSettings, awsAccountNumber: 'outra' }));
  s.dados['get-account-settings'] = {};
  await assert.rejects(s.rodar({ run }), /Conta/);
  assert.deepEqual(s.chamadas, ['get-account-settings']);
});

test('bloqueia forks, tags, eventos automáticos e parâmetros incompatíveis ou injetados', () => {
  for (const alteracao of [{ GITHUB_REPOSITORY: 'fork/fdv' }, { GITHUB_REF: 'refs/tags/v1.0.0' },
    { GITHUB_EVENT_NAME: 'pull_request' }, { OPERACAO: 'agendar' }, { EXECUCAO: run }, { OPERACAO: 'campo' },
    { OPERACAO: 'campo', RUN_ID: '1; echo', VERSAO: '1.0.0' }, { OPERACAO: 'gestao', RUN_ID: '1', VERSAO: '../apk' },
    { OPERACAO: 'evidencias', EXECUCAO: run + '/extra' }, { OPERACAO: 'evidencias', EXECUCAO: run.replace(conta, 'outra') }])
    assert.throws(() => parametros({ ...env, ...alteracao }));
});

for (const [op, nome] of [['campo', 'Campo'], ['gestao', 'Gestao']]) {
  test(op + ' só envia Homolog e encerra depois de conferir o status, sem expor URL', async t => {
    const s = simular(t);
    const p = parametros({ ...env, OPERACAO: op, RUN_ID: '123', VERSAO: '1.0.1' });
    assert.equal(p.nome, nome + '-Homolog-v1.0.1');
    p.arquivo = join(s.dir, 'teste.apk');
    writeFileSync(p.arquivo, 'apk de teste');
    await s.rodar(p);
    assert.deepEqual(s.chamadas, ['get-account-settings', 'describe-stacks', 'get-project', 'create-upload', 'get-upload']);
    assert.deepEqual(s.envio, [['url-temporaria', null, p.arquivo]]);
    assert.doesNotMatch(s.resumo.join(''), /url-temporaria/);
    assert.match(s.resumo.at(-1), /SHA-256 [a-f0-9]{64}/);
  });
}

test('recusa status final inválido, processamento sem fim e URL externa', async t => {
  const s = simular(t);
  const p = { nome: 'Campo-Homolog-v1.0.1', arquivo: join(s.dir, 'teste.apk') };
  writeFileSync(p.arquivo, 'apk de teste');
  s.dados['get-upload'].upload.status = 'FAILED';
  await assert.rejects(s.rodar(p), /recusado/);
  s.dados['get-upload'].upload.status = 'PROCESSING';
  await assert.rejects(s.rodar(p), /esgotado/);
  s.dados['create-upload'].upload.url = 'https://aws.amazonaws.com.exemplo.invalid/?segredo';
  await assert.rejects(executar(p, () => {}, (_, cmd) => s.dados[cmd]), e => /transferência/.test(e.message) && !e.message.includes('segredo'));
});

test('evidências só de execução concluída do projeto, sem nomes externos nem logs', async t => {
  const s = simular(t);
  const p = parametros({ ...env, OPERACAO: 'evidencias', EXECUCAO: run });
  await assert.rejects(s.rodar({ run: run.replace(id, id.replaceAll('1', '2')) }), /outro projeto/);
  s.dados['get-run'].run.status = 'RUNNING';
  await assert.rejects(s.rodar(p), /concluída/);
  s.dados['get-run'].run.status = 'COMPLETED';
  await s.rodar(p);
  assert.deepEqual(s.envio.map(a => a[1]), ['1.png', '2.mp4'].map(n => join(s.dir, 'evidencias-fdv', n)));
});

test('IAM exclusivo do workflow no main, sem execução, compra ou credenciais estáticas', () => {
  const ler = arquivo => readFileSync(new URL(arquivo, import.meta.url), 'utf8');
  const infra = JSON.parse(ler('device-farm/infra.json'));
  const role = infra.Resources.Acesso.Properties;
  const [trust] = role.AssumeRolePolicyDocument.Statement;
  const cond = trust.Condition.StringEquals;
  const chave = k => cond['token.actions.githubusercontent.com:' + k];
  assert.equal(trust.Action, 'sts:AssumeRoleWithWebIdentity');
  assert.equal(chave('aud'), 'sts.amazonaws.com');
  assert.equal(chave('repository_id'), '1440764284');
  assert.equal(chave('job_workflow_ref'), 'aloirr/macuxifdv/.github/workflows/device-farm-aws.yml@refs/heads/main');
  assert.ok(chave('sub').every(s => /^repo:aloirr(@29822524)?\/macuxifdv(@1440764284)?:ref:refs\/heads\/main$/.test(s)));
  const acoes = efeito => role.Policies.flatMap(p => p.PolicyDocument.Statement.filter(r => r.Effect === efeito).flatMap(r => r.Action)).sort();
  assert.deepEqual(acoes('Allow'), ['cloudformation:DescribeStacks', 'devicefarm:CreateUpload', 'devicefarm:GetAccountSettings',
    'devicefarm:GetProject', 'devicefarm:GetRun', 'devicefarm:GetUpload', 'devicefarm:ListArtifacts']);
  for (const cmd of ['ScheduleRun', 'CreateRemoteAccessSession', 'PurchaseOffering', 'RenewOffering'])
    assert.ok(acoes('Deny').includes('devicefarm:' + cmd));
  const yml = ler('../../.github/workflows/device-farm-aws.yml');
  assert.match(yml, /id-token: write/);
  assert.ok(yml.includes('role-to-assume: arn:aws:iam::' + conta + ':role/' + role.RoleName));
  assert.doesNotMatch(yml + ler('../../.github/workflows/device-farm.yml'), /secrets\.|aws-access-key|aws-secret-access|schedule-run|create-remote-access-session/i);
});

test('confere a origem uma vez, impede build externo, falho ou automático e baixa o nome exato', t => {
  const e = { ...env, RUNNER_TEMP: simular(t).dir, OPERACAO: 'campo', RUN_ID: '123', VERSAO: '1.0.1' };
  const p = parametros(e);
  const origem = { event: 'workflow_dispatch', head_repository: { full_name: env.GITHUB_REPOSITORY },
    path: '.github/workflows/android-build.yml', head_branch: 'main', head_sha: 'a'.repeat(40), conclusion: 'success' };
  for (const mudanca of [{ event: 'push' }, { head_repository: { full_name: 'outro/fdv' } }, { path: 'outro.yml' },
    { head_branch: 'nuvem/qualquer' }, { conclusion: 'failure' }]) {
    assert.throws(() => conferir(e, p, () => JSON.stringify({ ...origem, ...mudanca })), /manual|recusado/);
  }
  let consultas = 0;
  const simularGh = args => {
    if (args[0] === 'api') {
      consultas++;
      return JSON.stringify(origem);
    }
    assert.deepEqual(args, ['run', 'download', '123', '-R', env.GITHUB_REPOSITORY, '-n', p.nome, '-D', join(e.RUNNER_TEMP, 'apk-fdv')]);
    writeFileSync(p.arquivo, 'homologação');
  };
  conferir(e, p, simularGh);
  assert.equal(consultas, 1);
  e.RUNNER_TEMP = simular(t).dir;
  const vazio = parametros(e);
  assert.throws(() => conferir(e, vazio, args => args[0] === 'api' ? JSON.stringify(origem) : writeFileSync(vazio.arquivo, '')), /vazio/);
});

test('repositório público recebe só o pacote age e nenhum resumo da conta em claro', () => {
  const yml = readFileSync(new URL('../../.github/workflows/device-farm-aws.yml', import.meta.url), 'utf8');
  const script = readFileSync(new URL('device-farm.mjs', import.meta.url), 'utf8');
  assert.match(yml, /sha256sum -c/);
  assert.ok(yml.indexOf('age/age -r "$DESTINATARIO" </dev/null') < yml.indexOf('configure-aws-credentials'));
  assert.ok(yml.includes('tar -czf - evidencias-fdv | age/age -r "$DESTINATARIO" -o fdv.tar.gz.age'));
  assert.deepEqual(yml.match(/\bpath: .+/g), ['path: ${{ runner.temp }}/fdv.tar.gz.age']);
  assert.doesNotMatch(yml + script, /GITHUB_STEP_SUMMARY/);
});

test('o preparo do Node para o Device Farm não precisa do pnpm do monorepo', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/device-farm-aws.yml', import.meta.url), 'utf8');
  const etapa = workflow.split(/^      - /m).find(passo => passo.startsWith('uses: actions/setup-node@'));
  assert.ok(etapa, 'etapa de configuração do Node ausente');
  assert.match(etapa, /^          package-manager-cache: false$/m);
  assert.doesNotMatch(etapa, /^          cache:/m);
});
