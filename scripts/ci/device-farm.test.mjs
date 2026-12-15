import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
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
  const chamadas = [], resumo = [], envio = [], agendamentos = [];
  const dados = {
    'get-account-settings': { accountSettings },
    'describe-stacks': { Stacks: [{ Outputs: [{ OutputKey: 'ProjetoArn', OutputValue: projeto }] }] },
    'get-project': { project: { arn: projeto } },
    'create-upload': { upload: { arn, url: 'url-temporaria' } },
    'get-upload': { upload: { arn, type: 'ANDROID_APP', status: 'SUCCEEDED' } },
    'list-runs': { runs: [{ arn: run, status: 'COMPLETED' }] },
  };
  function api(servico, cmd, ...args) {
    chamadas.push(cmd);
    if (cmd === 'schedule-run') agendamentos.push(args);
    if (cmd === 'list-artifacts') return { artifacts: [
      args.at(-1) === 'FILE' ? { type: 'VIDEO', extension: 'mp4' } : { type: 'SCREENSHOT', extension: 'png', name: '../arquivo' },
      ...(args.at(-1) === 'FILE' ? [{ type: 'CUSTOMER_ARTIFACT', extension: 'zip', name: '../privado' }] : []),
      { type: 'DEVICE_LOG', extension: 'txt' }, { type: 'SCREENSHOT', extension: '../../arquivo' },
    ] };
    assert.ok(Object.hasOwn(dados, cmd), 'Operação proibida ' + cmd);
    return dados[cmd];
  }
  const saudavel = () => Response.json({ ok: true, servico: 'macuxi-api', dependencias: { banco: 'ok' } });
  const rodar = (p, consultar = saudavel) => executar(p, l => resumo.push(l), api, async (...a) => envio.push(a), async () => {}, dir, consultar);
  return { dir, chamadas, dados, resumo, envio, rodar, agendamentos };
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
  s.dados['list-runs'].runs[0].status = 'RUNNING';
  await s.rodar(p);
  assert.match(s.resumo.at(-1), /EM ANDAMENTO \(RUNNING\)/);
  assert.equal(s.envio.length, 0);
  s.dados['list-runs'].runs[0].status = 'DESCONHECIDO';
  await assert.rejects(s.rodar(p), /concluída/);
  s.dados['list-runs'].runs[0].status = 'COMPLETED';
  await s.rodar(p);
  assert.deepEqual(s.envio.map(a => a[1]), ['1.png', '2.mp4'].map(n => join(s.dir, 'evidencias-fdv', n)));
});

test('IAM permite agendar só no projeto, sem acesso remoto, compras nem credenciais estáticas', () => {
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
  assert.deepEqual([...new Set(acoes('Allow'))], ['cloudformation:DescribeStacks', 'devicefarm:CreateUpload', 'devicefarm:GetAccountSettings',
    'devicefarm:GetProject', 'devicefarm:GetRun', 'devicefarm:GetUpload', 'devicefarm:ListArtifacts', 'devicefarm:ListRuns',
    'devicefarm:ListUploads', 'devicefarm:ScheduleRun']);
  const recursos = acao => role.Policies.flatMap(p => p.PolicyDocument.Statement
    .filter(r => r.Effect === 'Allow' && [r.Action].flat().includes('devicefarm:' + acao)).map(r => r.Resource));
  const alvo = { 'Fn::GetAtt': ['Projeto', 'Arn'] };
  const [alvoProjeto, alvoUpload, ...outros] = recursos('ScheduleRun');
  assert.deepEqual(alvoProjeto, alvo);
  assert.deepEqual(outros, []);
  assert.deepEqual(alvoUpload['Fn::Sub'], ['arn:aws:devicefarm:us-west-2:${AWS::AccountId}:upload:${Id}/*',
    { Id: { 'Fn::Select': [6, { 'Fn::Split': [':', alvo] }] } }]);
  for (const acao of ['ListRuns', 'ListUploads']) assert.deepEqual(recursos(acao), [alvo]);
  // Mesmo com o ARN do teste no pedido, o CloudTrail registra a autorização no projeto.
  assert.deepEqual(recursos('ListArtifacts'), [alvo, {
    'Fn::Sub': ['arn:aws:devicefarm:us-west-2:${AWS::AccountId}:run:${Id}/*',
      { Id: { 'Fn::Select': [6, { 'Fn::Split': [':', alvo] }] } }],
  }]);
  assert.ok(!acoes('Deny').includes('devicefarm:ScheduleRun'));
  for (const cmd of ['CreateRemoteAccessSession', 'PurchaseOffering', 'RenewOffering'])
    assert.ok(acoes('Deny').includes('devicefarm:' + cmd));
  const yml = ler('../../.github/workflows/device-farm-aws.yml');
  assert.match(yml, /id-token: write/);
  assert.ok(yml.includes("github.actor_id == '29822524' && github.triggering_actor == 'aloirr' && github.run_attempt == '1'"));
  assert.ok(yml.includes("startsWith(inputs.operacao, 'testar-') && format('fdv-device-farm-{0}', inputs.operacao)"));
  const manual = ler('../../.github/workflows/device-farm.yml');
  assert.match(manual, /options: \[saldo, campo, gestao, evidencias, testar-campo, testar-gestao, testar-ambos\]/);
  assert.match(manual, /default: saldo/);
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
  const etapa = workflow.split(/^ {6}- /m).find(passo => passo.startsWith('uses: actions/setup-node@'));
  assert.ok(etapa, 'etapa de configuração do Node ausente');
  assert.match(etapa, /^ {10}package-manager-cache: false$/m);
  assert.doesNotMatch(etapa, /^ {10}cache:/m);
});

const autorizado = { ...env, OPERACAO: 'testar-campo', RUN_ID: '49042156792', VERSAO: '1.0.86',
  GITHUB_ACTOR_ID: '29822524', GITHUB_TRIGGERING_ACTOR: 'aloirr', GITHUB_RUN_ATTEMPT: '1' };

function preparar(t, alteracoes) {
  const s = simular(t);
  s.plano = parametros({ ...autorizado, ...alteracoes });
  s.plano.arquivo = join(s.dir, 'app.apk');
  writeFileSync(s.plano.arquivo, 'apk de homologação');
  s.dados['get-account-settings'] = { accountSettings: { ...accountSettings, trialMinutes: { remaining: 100, total: 250 } } };
  s.dados['list-runs'] = { runs: [] };
  s.dados['schedule-run'] = { run: { arn: run, status: 'PENDING' } };
  return s;
}

test('agendamento exige titular, primeiro disparo, versão e build, sem ARN externo', () => {
  for (const troca of [{ GITHUB_ACTOR_ID: '42' }, { GITHUB_TRIGGERING_ACTOR: 'outro' }, { GITHUB_RUN_ATTEMPT: '2' },
    { RUN_ID: '' }, { VERSAO: '' }, { EXECUCAO: run }, { OPERACAO: 'testar-oficial' }, { GITHUB_REF: 'refs/heads/fora' }])
    assert.throws(() => parametros({ ...autorizado, ...troca }));
});

for (const variante of ['campo', 'gestao']) {
  test('testar-' + variante + ' usa apenas o APK conferido e um Android físico por cinco minutos', async t => {
    const s = preparar(t, { OPERACAO: 'testar-' + variante });
    await s.rodar(s.plano);
    assert.match(s.plano.nome, variante === 'campo' ? /^Campo-Homolog/ : /^Gestao-Homolog/);
    assert.deepEqual(s.chamadas.slice(-3), ['list-runs', 'get-account-settings', 'schedule-run']);
    const [flag, json] = s.agendamentos[0];
    assert.equal(flag, '--cli-input-json');
    const requisicao = JSON.parse(json);
    assert.equal(requisicao.projectArn, projeto);
    assert.equal(requisicao.appArn, arn);
    assert.equal(requisicao.deviceSelectionConfiguration.maxDevices, 1);
    assert.deepEqual(requisicao.deviceSelectionConfiguration.filters.map(f => f.values[0]), ['ANDROID', 'PHYSICAL']);
    assert.equal(requisicao.executionConfiguration.jobTimeoutMinutes, 5);
    assert.equal(requisicao.executionConfiguration.videoCapture, true);
    assert.equal(requisicao.test.type, 'BUILTIN_FUZZ');
    assert.ok(s.resumo.at(-1).includes(run));
    assert.equal(s.agendamentos.length, 1);
    s.dados['list-runs'] = { runs: [{ name: requisicao.name, arn: run, status: 'COMPLETED' }] };
    await s.rodar(s.plano);
    assert.equal(s.agendamentos.length, 1);
    assert.equal(s.envio.length, 1);
  });
}

test('não agenda sem margem, com saldo esgotado durante envio ou outro aparelho ativo', async t => {
  const s = preparar(t);
  s.dados['get-account-settings'] = { accountSettings };
  await assert.rejects(s.rodar(s.plano), /franquia/);
  assert.equal(s.envio.length, 0);
  const outro = preparar(t);
  outro.dados['list-runs'].runs.push({ status: 'RUNNING', name: 'teste anterior' });
  await assert.rejects(outro.rodar(outro.plano), /andamento/);
  const queda = preparar(t);
  const valido = queda.dados['get-account-settings'];
  let n = 0;
  Object.defineProperty(queda.dados, 'get-account-settings', { get: () => n++ === 0 ? valido : { accountSettings } });
  await assert.rejects(queda.rodar(queda.plano), /franquia/);
  assert.equal(queda.envio.length, 1);
  for (const caso of [s, outro, queda]) assert.equal(caso.agendamentos.length, 0);
});

test('se GetUpload falhar, só prossegue com o ARN exato do projeto em ListUploads', async t => {
  const s = preparar(t);
  const atual = s.dados['get-upload'].upload;
  Object.defineProperty(s.dados, 'get-upload', { get: () => { throw new Error('GetUpload recusado'); } });
  s.dados['list-uploads'] = { uploads: [{ ...atual, arn: arn + '1' }, atual] };
  await s.rodar(s.plano);
  assert.equal(s.agendamentos.length, 1);
  s.dados['list-uploads'].uploads.pop();
  await assert.rejects(s.rodar(s.plano), /esgotado/);
  assert.equal(s.agendamentos.length, 1);
});

test('upload rejeitado ou ARN de outra conta não liberam o fluxo', async t => {
  const s = preparar(t);
  s.dados['get-upload'].upload.status = 'FAILED';
  await assert.rejects(s.rodar(s.plano), /recusado/);
  assert.equal(s.agendamentos.length, 0);
  const outro = preparar(t);
  outro.dados['schedule-run'].run.arn = run.replace(conta, '123456789012');
  await assert.rejects(outro.rodar(outro.plano), /ARN/);
});

for (const [variante, outra] of [['campo', 'Gestao'], ['gestao', 'Campo']]) {
  test('dois Android no ' + variante + ' enquanto o outro app ocupa dois', async t => {
    const s = preparar(t, { OPERACAO: 'testar-' + variante, APARELHOS: '2' });
    s.dados['list-runs'].runs.push({ name: outra + '-Homolog-v1.0.86-build-49042156792-2x',
      status: 'RUNNING', deviceSelectionResult: { maxDevices: 2 }, totalJobs: 2 });
    await s.rodar(s.plano);
    const pedido = JSON.parse(s.agendamentos[0][1]);
    assert.equal(pedido.deviceSelectionConfiguration.maxDevices, 2);
    assert.equal(pedido.executionConfiguration.jobTimeoutMinutes, 5);
    assert.match(pedido.name, /-2x$/);
    s.dados['list-runs'].runs.push({ name: pedido.name, arn: run, status: 'PENDING' });
    await s.rodar(s.plano);
    assert.equal(s.agendamentos.length, 1);
    assert.equal(s.envio.length, 1);
  });
}

test('não aceita mais de dois aparelhos por aplicativo nem amplia operações de consulta', () => {
  for (const APARELHOS of ['0', '3', '1.5', '-1', '02', '2x', '2;teste'])
    assert.throws(() => parametros({ ...autorizado, APARELHOS }));
  assert.throws(() => parametros({ ...env, APARELHOS: '2' }));
  assert.equal(parametros({ ...autorizado, APARELHOS: '1' }).teste, 'Campo-Homolog-v1.0.86-build-49042156792');
});

test('bloqueia a mesma variante ativa, mais de dois aparelhos no outro app e limites desconhecidos', async t => {
  for (const anterior of [
    { name: 'Campo-Homolog-v1.0.86-build-888', totalJobs: 1 },
    { name: 'Gestao-Homolog-v1.0.86-build-888', totalJobs: 3 },
    { name: 'Gestao-Homolog-v1.0.86-build-888', totalJobs: 0 },
    { name: 'Gestao-Homolog-v1.0.86-build-888', deviceSelectionResult: { maxDevices: 4 }, totalJobs: 1 },
  ]) {
    const s = preparar(t, { APARELHOS: '2' });
    s.dados['list-runs'].runs = [{ ...anterior, status: 'PENDING' }];
    await assert.rejects(s.rodar(s.plano), /andamento/);
    assert.equal(s.envio.length, 0);
  }
});

test('a matriz dispara os dois apps de forma independente e guarda pacotes distintos', () => {
  const ler = nome => readFileSync(new URL('../../.github/workflows/' + nome + '.yml', import.meta.url), 'utf8');
  const matriz = ler('device-farm');
  assert.match(matriz, /fail-fast: false\s+max-parallel: 2/);
  assert.ok(matriz.includes(`inputs.operacao == 'testar-ambos' && fromJSON('["testar-campo","testar-gestao"]')`));
  assert.ok(matriz.includes('operacao: ${{ matrix.operacao }}'));
  assert.ok(matriz.includes("options: ['1', '2']"));
  const job = ler('device-farm-aws');
  assert.ok(job.includes('APARELHOS: ${{ inputs.aparelhos }}'));
  assert.match(job, /name: device-farm-.*'testar-campo' && '-campo'.*'testar-gestao' && '-gestao'/);
});

test('evidências localizam apenas o ARN exato em ListRuns, inclusive com dois aparelhos', async t => {
  const s = simular(t);
  s.dados['list-runs'] = { runs: [{ arn: run + '1', status: 'COMPLETED', result: 'PASSED' }] };
  await assert.rejects(s.rodar({ run }), /não encontrada/);
  assert.equal(s.envio.length, 0);
  s.dados['list-runs'].runs.push({ arn: run, status: 'COMPLETED', result: 'FAILED', totalJobs: 2 });
  await s.rodar({ run });
  assert.match(s.resumo.at(-1), /FAILED.*2 aparelhos/);
  assert.equal(s.envio.length, 2);
  assert.ok(!s.chamadas.includes('get-run'));
});

test('reconfere a outra variante depois do upload para evitar exceder a capacidade', async t => {
  const s = preparar(t, { APARELHOS: '2' });
  let consultas = 0;
  Object.defineProperty(s.dados, 'list-runs', { get: () => ({ runs: consultas++ ? [
    { name: 'Gestao-Homolog-v1.0.86-build-888', totalJobs: 3, status: 'RUNNING' },
  ] : [] }) });
  await assert.rejects(s.rodar(s.plano), /andamento/);
  assert.equal(s.envio.length, 1);
  assert.equal(s.agendamentos.length, 0);
});

test('Appium mantém o controle do titular e separa reenvio, variante e quantidade do teste aleatório', () => {
  const e = { ...autorizado, ROTEIRO: 'appium' };
  assert.match(parametros(e).teste, /-appium-v5$/);
  assert.match(parametros({ ...e, APARELHOS: '2' }).teste, /-appium-v5-2x$/);
  for (const dif of [{ OPERACAO: 'campo' }, { OPERACAO: 'saldo' }, { GITHUB_RUN_ATTEMPT: '2' },
    { GITHUB_ACTOR_ID: '42' }, { ROTEIRO: '../outro' }, { APARELHOS: '3' }])
    assert.throws(() => parametros({ ...e, ...dif }));
  const ler = nome => readFileSync(new URL('../../.github/workflows/' + nome + '.yml', import.meta.url), 'utf8');
  assert.ok(ler('device-farm').includes("roteiro: ${{ inputs.roteiro || 'aleatorio' }}"));
  assert.ok(ler('device-farm-aws').includes('ROTEIRO: ${{ inputs.roteiro }}'));
});

for (const op of ['testar-campo', 'testar-gestao']) {
  test('Appium em paralelo usa apenas os três uploads verificados e não duplica ' + op, async t => {
    const s = preparar(t, { OPERACAO: op, ROTEIRO: 'appium', APARELHOS: '2' });
    const outro = op === 'testar-campo' ? 'Gestao' : 'Campo';
    s.dados['list-runs'].runs.push({ name: outro + '-Homolog-v1.0.86-build-42-appium-v1-2x', totalJobs: 2, status: 'RUNNING' });
    const tipos = ['ANDROID_APP', 'APPIUM_NODE_TEST_PACKAGE', 'APPIUM_NODE_TEST_SPEC'];
    const uploads = tipos.map((type, i) => ({
      type, arn: arn.slice(0, -1) + i, status: 'SUCCEEDED', url: 'temporaria-' + i,
    }));
    let n = 0;
    Object.defineProperty(s.dados, 'create-upload', { get: () => ({ upload: uploads[n++] }) });
    Object.defineProperty(s.dados, 'get-upload', { get: () => { throw new Error('GetUpload recusado'); } });
    s.dados['list-uploads'] = { uploads };
    await s.rodar(s.plano);
    const pedido = JSON.parse(s.agendamentos[0][1]);
    assert.equal(pedido.appArn, uploads[0].arn);
    assert.deepEqual(pedido.test, { type: 'APPIUM_NODE', testPackageArn: uploads[1].arn, testSpecArn: uploads[2].arn });
    assert.equal(pedido.deviceSelectionConfiguration.maxDevices, 2);
    assert.equal(pedido.executionConfiguration.jobTimeoutMinutes, 5);
    s.dados['list-runs'].runs.push({ name: pedido.name, arn: run, status: 'COMPLETED' });
    await s.rodar(s.plano);
    assert.equal(n, 3);
    assert.equal(s.agendamentos.length, 1);
  });
}

test('Appium verifica a homologação antes de enviar arquivos ou consumir minutos', async t => {
  const s = preparar(t, { ROTEIRO: 'appium' });
  const falhas = [
    [() => { throw new TypeError('privado', { cause: { code: 'ENOTFOUND' } }); }, /DNS/],
    [() => { throw new DOMException('privado', 'TimeoutError'); }, /tempo/],
    [() => new Response('privado', { status: 503 }), /503/],
    [() => new Response('privado'), /inválida/],
    [() => Response.json({ ok: true, servico: 'outro', dependencias: { banco: 'ok' } }), /inválida/],
    [() => Response.json({ ok: true, servico: 'macuxi-api', dependencias: { banco: 'falha' } }), /banco/],
  ];
  for (const [consultar, motivo] of falhas) {
    await assert.rejects(s.rodar(s.plano, consultar), motivo);
  }
  assert.ok(!s.chamadas.includes('create-upload'));
  assert.equal(s.agendamentos.length, 0);
  assert.doesNotMatch(s.resumo.join(' '), /privado/);
  s.dados['list-runs'].runs.push({ name: s.plano.teste, arn: run, status: 'COMPLETED' });
  await s.rodar(s.plano, () => assert.fail('consulta de resultado dispensa API'));
  assert.match(s.resumo.at(-1), /Já agendado/);
});

test('isolado exige main, titular, versão e código da execução, sem APK externo', () => {
  const e = { ...autorizado, RUN_ID: '', ROTEIRO: 'appium-isolado', GITHUB_SHA: 'b'.repeat(40), APARELHOS: '2' };
  const plano = parametros(e);
  assert.ok(plano.appium && plano.isolado);
  assert.match(plano.teste, /-isolado-b{40}-2x$/);
  assert.equal(plano.aparelhos, 2);
  assert.notEqual(plano.teste, parametros({ ...e, GITHUB_SHA: 'a'.repeat(40) }).teste);
  for (const dif of [{ GITHUB_ACTOR_ID: '0' }, { GITHUB_REF: 'refs/heads/outro' }, { GITHUB_SHA: '' },
    { RUN_ID: '1234' }, { OPERACAO: 'campo' }, { EXECUCAO: run }, { VERSAO: '../1.2.3' }])
    assert.throws(() => parametros({ ...e, ...dif }));
  const ler = nome => readFileSync(new URL('../../.github/workflows/' + nome + '.yml', import.meta.url), 'utf8');
  assert.match(ler('device-farm'), /options: \[aleatorio, appium, appium-isolado\]/);
  const fluxo = ler('device-farm-aws');
  assert.ok(fluxo.includes('preparar-isolado.sh') && fluxo.indexOf('preparar-isolado.sh') < fluxo.indexOf('configure-aws-credentials'));
});

test('ambiente isolado não reutiliza resultado alheio nem recorre à API pública', async t => {
  const s = preparar(t, { ROTEIRO: 'appium-isolado', RUN_ID: '', GITHUB_SHA: 'c'.repeat(40) });
  const consultar = () => assert.fail('sem consulta pública');
  await assert.rejects(s.rodar(s.plano, consultar), /isolado/);
  assert.equal(s.envio.length, 0);
  s.dados['list-runs'].runs.push({ name: s.plano.teste, arn: run, status: 'COMPLETED' });
  await s.rodar(s.plano, consultar);
  assert.match(s.resumo.at(-1), /Já agendado/);
});

test('isolado em paralelo exige prova de saúde vinculada ao APK e separa os aparelhos por variante', async t => {
  const opcoes = { ROTEIRO: 'appium-isolado', RUN_ID: '', GITHUB_SHA: 'd'.repeat(40), APARELHOS: '2' };
  const s = preparar(t, opcoes);
  const gestao = parametros({ ...autorizado, ...opcoes, OPERACAO: 'testar-gestao' });
  s.dados['list-runs'].runs.push({ name: gestao.teste, totalJobs: 2, status: 'RUNNING' });
  const validar = nome => writeFileSync(join(s.dir, 'isolado.ok'), nome + ' ' +
    createHash('sha256').update(readFileSync(s.plano.arquivo)).digest('hex'));
  validar(gestao.teste);
  await assert.rejects(s.rodar(s.plano), /isolado/);
  validar(s.plano.teste);
  writeFileSync(s.plano.arquivo, 'arquivo trocado');
  await assert.rejects(s.rodar(s.plano), /isolado/);
  assert.equal(s.envio.length, 0);
  validar(s.plano.teste);
  const local = join(s.dir, 'fdv-local');
  for (const item of ['pg', 'db']) mkdirSync(join(local, item), { recursive: true });
  for (const item of ['localhost.crt', 'localhost.key']) writeFileSync(join(local, item), 'descartável');
  const uploads = ['ANDROID_APP', 'APPIUM_NODE_TEST_PACKAGE', 'APPIUM_NODE_TEST_SPEC'].map((type, i) =>
    ({ type, status: 'SUCCEEDED', arn: arn.slice(0, -1) + i, url: 'temporaria-' + i }));
  let n = 0;
  Object.defineProperty(s.dados, 'create-upload', { get: () => ({ upload: uploads[n++] }) });
  Object.defineProperty(s.dados, 'get-upload', { get: () => { throw new Error('sem GetUpload'); } });
  s.dados['list-uploads'] = { uploads };
  await s.rodar(s.plano, () => assert.fail('sem API pública'));
  const pedido = JSON.parse(s.agendamentos[0][1]);
  assert.equal(pedido.test.type, 'APPIUM_NODE');
  assert.equal(pedido.deviceSelectionConfiguration.maxDevices, 2);
  assert.equal(pedido.name, s.plano.teste);
});

test('Appium recusa a especificação quando a AWS devolve outro tipo, sem agendar', async t => {
  const s = preparar(t, { ROTEIRO: 'appium' });
  await assert.rejects(s.rodar(s.plano), /divergente/);
  assert.equal(s.agendamentos.length, 0);
});

test('somente a execução Appium inclui o ZIP do teste sem abrir o arquivo ou usar seu nome externo', async t => {
  const s = simular(t);
  s.dados['list-runs'].runs[0].type = 'APPIUM_NODE';
  await s.rodar({ run });
  assert.deepEqual(s.envio.map(a => a[1]), ['1.png', '2.mp4', 'appium-1.zip'].map(n => join(s.dir, 'evidencias-fdv', n)));
  assert.match(s.resumo.at(-1), /1 pacote[(]s[)] Appium/);
});
