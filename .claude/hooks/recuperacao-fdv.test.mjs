import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { etapasConferem, consultarChecks, decidirMerge, conferirMerge } from './guarda-merge-lib.mjs';
import { provaGestao } from './recuperacao-gestao.mjs';

const repo = { id: 1440764284, full_name: 'aloirr/macuxifdv' };
const main = { head_branch: 'main', head_sha: '8ab3ff91b0721714678b9fc1334217215c947898' };
const etapa = [
  'Compilar e testar a homologação local antes de acessar a AWS',
  'Obter sessão de 15 minutos para o Device Farm',
  'Consultar franquia e executar a operação de homologação',
  'Cifrar o relatório e as evidências',
  'Guardar somente o pacote cifrado por um dia',
];
const hora = (hm, dia = 14) => `2026-12-${dia}T09:${hm}Z`;

// Projeção dos metadados públicos. A ordem da matriz na API é Gestão, Campo.
const lotes = [
  [49249829397, 133134806021, 16733403241, '5ee7af923667a98a4f342943f6136ce390c5796fe4de719eafdf21fe55eafbc7', '17:44', [
    [151516831631, 'testar-gestao', '01:31', '03:00', 'failure'],
    [151516832226, 'testar-campo', '01:32', '17:48', 'success'],
  ]],
  [49250327248, 133136135851, 16733544005, 'b6119b6576ca4fbe8b5ad80ef69c6ceddaf96977f5025962f168a6ce86cb3cbb', '24:52', [
    [151518491253, 'testar-gestao', '04:29', '24:56', 'success'],
  ]],
  [49253913234, 133145598710, 16735435932, '2adfbe67447d878bfa90de00a4812ae14aeeaa7d39630376770636c1cee8c8a1', '25:42', [
    [151530642267, 'evidencias', '25:07', '25:45', 'success'],
  ]],
  [49255182886, 133148932746, 16734904005, '57e4262f00a71d81a4be7c84a6b2be495a0a1831f74864d1f9699e1657728d8c', '32:43', [
    [151534912683, 'evidencias', '32:07', '32:45', 'success'],
  ]],
];

function cenario() {
  const checks = new Map();
  const respostas = new Map();
  const runs = [];
  for (const [run, suite, pacote, zip, upload, linhas] of lotes) {
    const url = `repos/aloirr/macuxifdv/actions/runs/${run}`;
    const origem = { ...main, id: run, run_attempt: 1, event: 'workflow_dispatch', workflow_id: 451612087,
      repository: { ...repo }, head_repository: { ...repo }, path: '.github/workflows/device-farm.yml',
      check_suite_id: suite, status: 'completed', conclusion: linhas[0][4] };
    const jobs = linhas.map(([id, operacao, inicio, fim, conclusion]) => {
      const falha = conclusion === 'failure';
      const comum = { id, name: `homologacao (${operacao}) / conferir`, head_sha: main.head_sha,
        status: 'completed', conclusion, started_at: hora(inicio), completed_at: hora(fim) };
      checks.set(id, { ...comum, app: { id: 15368 }, check_suite: { id: suite },
        details_url: `https://github.com/aloirr/macuxifdv/actions/runs/${run}/job/${id}` });
      const numeros = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, ...(falha ? [] : [18]), 19, 20, 21];
      const steps = numeros.map((number) => {
        const pulada = (falha && number > 6 && number < 20) || (operacao === 'evidencias' && number === 6);
        const instante = number < 6 ? inicio : falha ? '02:58' : upload;
        return { number, name: etapa[number - 6] ?? 'rotina', status: 'completed',
          started_at: hora(instante), completed_at: hora(instante),
          conclusion: falha && number === 6 ? 'failure' : pulada ? 'skipped' : 'success' };
      });
      return { ...comum, head_branch: 'main', run_id: run, run_attempt: 1, steps,
        check_run_url: `https://api.github.com/repos/aloirr/macuxifdv/check-runs/${id}` };
    });
    const sufixo = linhas.at(-1)[1].replace('testar', '').replace('evidencias', '');
    const artefato = { id: pacote, name: `device-farm-${run}-1${sufixo}`, expired: false, digest: 'sha256:' + zip,
      size_in_bytes: 815, created_at: hora(upload), expires_at: hora(upload, 15),
      workflow_run: { ...main, id: run, repository_id: repo.id, head_repository_id: repo.id } };
    const lista = { total_count: jobs.length, jobs };
    const pacotes = { total_count: 1, artifacts: [artefato] };
    respostas.set(url, origem);
    respostas.set(url + '/jobs', lista);
    respostas.set(url + '/artifacts', pacotes);
    runs.push({ origem, lista, pacotes, artefato });
  }
  const api = (url) => respostas.get(url);
  return { checks, respostas, runs, validar: () => provaGestao(api, checks, etapasConferem) };
}

test('reposição após a falha do Gestão mesmo com o Campo em andamento, coletas distintas e sem mutação', () => {
  const c = cenario();
  const antes = structuredClone([c.checks, c.respostas]);
  assert.equal(c.validar(), true);
  assert.deepEqual([c.checks, c.respostas], antes);
  c.runs[0].lista.jobs.reverse();
  assert.equal(c.validar(), true);
});

test('ausência de qualquer parte da prova impede a recuperação', () => {
  for (const alvo of ['respostas', 'checks']) {
    for (const chave of cenario()[alvo].keys()) {
      const c = cenario();
      c[alvo].delete(chave);
      assert.equal(c.validar(), false, String(chave));
    }
  }
});

test('cada job exige identidade, histórico completo, horários e etapas da sua própria fase', () => {
  for (const id of cenario().checks.keys()) {
    for (const mudar of [
      (c) => { c.id++; }, (c) => { c.check_suite.id++; }, (c) => { c.app.id++; },
      (c) => { c.details_url += '/'; }, (c) => { c.name = 'outra'; }, (c) => { c.head_sha = 'b'.repeat(40); },
      (c) => { c.conclusion = 'cancelled'; }, (c) => { c.status = 'in_progress'; },
      (_, j) => { j.run_id++; }, (_, j) => { j.run_attempt++; }, (_, j) => { j.id++; },
      (_, j) => { j.head_branch = 'outra'; }, (_, j) => { j.check_run_url += '/'; },
      (_, j) => { j.conclusion = 'skipped'; }, (_, j) => { j.head_sha = 'c'.repeat(40); },
      (_, j) => { j.steps.pop(); }, (_, j) => { j.steps[5].name = 'outro'; },
      (_, j) => { j.steps[5].conclusion = 'cancelled'; }, (_, j) => { j.steps[7].conclusion = 'failure'; },
      (_, j) => { j.steps[8].number++; }, (_, j) => { j.steps[9].status = 'in_progress'; },
      (_, j) => { j.steps[3].started_at = j.completed_at; },
      (c, j) => { c.started_at = j.started_at = hora('00:00'); }, // datas iguais, diferentes da prova original
    ]) {
      const c = cenario();
      const job = c.runs.flatMap((r) => r.lista.jobs).find((j) => j.id === id);
      mudar(c.checks.get(id), job);
      assert.equal(c.validar(), false, `${id} ${mudar}`);
    }
  }
});

test('falha posterior ao acesso à AWS ou fora do instante Foojay não é a falha aprovada', () => {
  for (const mudar of [
    (s) => { s[6].conclusion = 'success'; },
    (s) => { s[5].started_at = s[5].completed_at = hora('02:57'); },
    (s) => { s[5].started_at = s[5].completed_at = hora('02:59'); },
  ]) {
    const c = cenario();
    mudar(c.runs[0].lista.jobs[0].steps);
    assert.equal(c.validar(), false, String(mudar));
  }
});

test('todos os runs e pacotes são nominais, completos, distintos, vigentes e da origem esperada', () => {
  for (let i = 0; i < lotes.length; i++) {
    for (const mudar of [
      ({ origem: r }) => { r.id++; }, ({ origem: r }) => { r.repository.id++; },
      ({ origem: r }) => { r.head_repository.full_name = 'fork/macuxifdv'; },
      ({ origem: r }) => { r.head_sha = 'a'.repeat(40); }, ({ origem: r }) => { r.head_branch = 'outra'; },
      ({ origem: r }) => { r.run_attempt++; }, ({ origem: r }) => { r.status = 'queued'; },
      ({ origem: r }) => { r.conclusion = 'cancelled'; }, ({ origem: r }) => { r.workflow_id++; },
      ({ origem: r }) => { r.event = 'push'; }, ({ origem: r }) => { r.path += '.bak'; },
      ({ origem: r }) => { r.check_suite_id++; }, ({ lista }) => { lista.total_count++; },
      ({ lista }) => { lista.jobs.pop(); }, ({ lista }) => { lista.jobs.push(lista.jobs[0]); },
      ({ pacotes }) => { pacotes.total_count++; }, ({ pacotes }) => { pacotes.artifacts.pop(); },
      ({ artefato: a }) => { a.id++; }, ({ artefato: a }) => { a.digest = 'sha256:' + 'd'.repeat(64); },
      ({ artefato: a }) => { a.expired = true; }, ({ artefato: a }) => { delete a.expired; },
      ({ artefato: a }) => { a.size_in_bytes = 0; }, ({ artefato: a }) => { a.name += '-gestao'; },
      ({ artefato: a }) => { a.workflow_run.id++; }, ({ artefato: a }) => { a.workflow_run.repository_id++; },
      ({ artefato: a }) => { a.workflow_run.head_sha = 'b'.repeat(40); },
      ({ artefato: a }) => { a.expires_at = a.created_at; },
      ({ artefato: a }, outro) => { a.id = outro.id; a.digest = outro.digest; },
    ]) {
      const c = cenario();
      mudar(c.runs[i], c.runs[(i + 1) % lotes.length].artefato);
      assert.equal(c.validar(), false, `${i} ${mudar}`);
    }
  }
});

// Mesmo grupo nos dois runs, números das etapas bem-sucedidas e eventual falha anterior.
const grupos = [
  ['governança (coord, guardiões, cache do turbo, donos)', 151507425816, 151601612731, [2, 3, 4, 6, 7, 8, 9], null],
  ['escopo (economia e pacotes afetados)', 151507425388, 151601613237, [2, 3, 4, 5, 9, 10, 11], null],
  ['testes de integração (tests/, 2/3)', 151507676069, 151601877420, [2, 3, 4, 5, 8, 9, 10, 11], [5, 'testes de tests/']],
  ['estático (build)', 151507676093, 151601877451, [2, 3, 9, 10, 11, 12, 13], null],
  ['estático (typecheck)', 151507676110, 151601877490, [2, 3, 7, 8], null],
  ['testes de integração (tests/, 3/3)', 151507676125, 151601877518, [2, 3, 4, 5, 8, 9, 10, 11], [5, 'testes de tests/']],
  ['estático (verificar)', 151507676128, 151601877520, [2, 3, 4, 5, 6, 8], null],
  ['testes de integração (tests/, 1/3)', 151507676188, 151601877523, [2, 3, 4, 5, 8, 9, 10, 11], [5, 'testes de tests/']],
  ['testes dos pacotes (5/6)', 151507676205, 151601877558, [2, 3, 4, 5, 6, 9], [6, 'testes']],
  ['testes dos pacotes (4/6)', 151507676166, 151601877586, [2, 3, 4, 5, 6, 9], null],
  ['testes dos pacotes (3/6)', 151507676137, 151601877638, [2, 3, 4, 5, 6, 9], null],
  ['testes dos pacotes (2/6)', 151507676359, 151601877641, [2, 3, 4, 5, 6, 9], [6, 'testes']],
  ['testes dos pacotes (6/6)', 151507676320, 151601877713, [2, 3, 4, 5, 6, 9], null],
  ['testes dos pacotes (1/6)', 151507676199, 151601877715, [2, 3, 4, 5, 7, 8], [8, 'testes do @macuxi/db sem superusuário']],
  ['ci-ok', 151510476497, 151605876725, [2, 3, 4, 5], [2, 'todos os jobs como o escopo pediu']],
];
const outras = [
  [151507179425, 'versão nova, commit no main e CI verde', 'success'],
  [151507424564, 'pacote offline .tar.zst no S3 staging (em paralelo à suíte)', 'success'],
  [151510531765, 'abre a issue "Aprovar deploy" somente após suite E pacote_staging verdes', 'skipped'],
];
const testes = [
  ['db/testes/cliente-pre-cadastro-revisao.db.test.ts', 'cc9eb5ec9e4db58b137df8db3170b7f41114794a'],
  ['modules/integracao/api/consumidores.db.test.ts', '194d8da3d258321da42eb5e94635e280a6b3d464'],
  ['tests/integracao/api/checkout-tolerancia-t0039.test.ts', '0e2d1dcb2113c2e4acdfc54c7e5dc0118c6d500a'],
  ['tests/integracao/api/entrada-email-t0209.test.ts', '796c6853e3830a48ea802a32909558567e2268c4'],
  ['tests/integracao/api/esqueci-senha-jornada.test.ts', '343358b21b4e6fd4ac263d4644ee63e24d3e1598'],
  ['tests/integracao/demo/demo-matriz.test.ts', '12c3726af7782a2493d4cd415c1ac39bee08e2d5'],
  ['tests/integracao/multitenant/onboarding-t0083.test.ts', '0c0123579e9f893562b89b30ccbd05635679c362'],
  ['tests/modulos/catalogo-aplicacao-offline-t0084.test.ts', '8c5993ca3eb1ebbdaead828168769be01d4383c7'],
  ['tests/modulos/novo-pedido-t0165.test.ts', '267fb57c9660274e9a316ed20f9ab58262274277'],
  ['tests/modulos/resumo-pedidos-erp-t0173.test.ts', 'e51b9ed2ff365fee53faefa144a1cff51fd7e114'],
];

function conjunta() {
  const c = cenario();
  const base = 'repos/' + repo.full_name;
  const acoes = base + '/actions/runs/';
  const head = 'a'.repeat(40), arvorePr = 'b'.repeat(40), pr = 123456;
  const branch = 'alexandre/guardiao-prova-fdv-1486-1488';
  const ensaio = '7b5fc189357859b40b963ed371653c77026d50b1';
  const arvore = '693f0c293e2bea369c9db2ca52e4166c7c51172c';
  const p = { number: pr, commits: 1, draft: false, merged: false, state: 'open', changed_files: 14,
    head: { repo: { ...repo }, ref: branch, sha: head }, base: { repo: { ...repo }, ref: 'main', sha: main.head_sha } };
  const arquivos = testes.map(([filename, sha]) => ({ filename, status: 'modified', sha }));
  for (const nome of ['guarda-merge-lib.mjs', 'recuperacao-fdv.mjs', 'recuperacao-fdv.test.mjs', 'recuperacao-gestao.mjs']) {
    const b = readFileSync(new URL('./' + nome, import.meta.url));
    arquivos.push({ filename: '.claude/hooks/' + nome, status: nome.startsWith('guarda-') ? 'modified' : 'added',
      sha: createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex') });
  }
  const commit = { sha: head, tree: { sha: arvorePr }, parents: [{ sha: main.head_sha }] };
  const raiz = { sha: arvorePr, truncated: false, tree: [
    ['db', 'b958d06e1f22cf84534e52aac2a2ceca96ea2076'], ['modules', 'eee0d755f605ca13f4944d4388793c26db4acd34'],
    ['tests', 'aa61f6751d34571c71221af6efae0d796a67d608'],
  ].map(([path, sha]) => ({ path, sha, type: 'tree', mode: '040000' })) };
  c.respostas.set(base + '/git/commits/' + head, commit);
  c.respostas.set(base + '/git/trees/' + arvorePr, raiz);
  c.respostas.set(base + '/pulls/' + pr, p);
  const run = (id, check_suite_id, head_sha, head_branch, tree_id, anexos) => ({
    id, check_suite_id, head_sha, head_branch, head_commit: { id: head_sha, tree_id }, run_attempt: 1,
    repository: { ...repo }, head_repository: { ...repo }, actor: { id: 29822524 }, triggering_actor: { id: 29822524 },
    workflow_id: 402670961, path: '.github/workflows/ci.yml', status: 'completed', conclusion: 'success',
    event: 'workflow_dispatch', ...anexos });
  const antigo = run(49246953219, 133127251962, main.head_sha, 'main', '2340afe9661537e18b5c112153b5bc5dbd772297',
    { workflow_id: 418465669, path: '.github/workflows/producao-liberar.yml', conclusion: 'failure' });
  const novo = run(49274673570, 133201033282, ensaio, 'verificacao/fdv-1486-1488-8ab3ff91', arvore);
  const proprio = run(12345, 11223, head, branch, arvorePr,
    { event: 'pull_request', pull_requests: [{ number: pr, head: { sha: head }, base: { sha: main.head_sha } }] });
  for (const r of [antigo, novo, proprio]) c.respostas.set(acoes + r.id, r);
  const job = (r, id, name, steps, conclusion = 'success') => ({
    id, name, head_sha: r.head_sha, head_branch: r.head_branch, run_id: r.id, run_attempt: 1,
    status: 'completed', conclusion, steps, check_run_url: 'https://api.github.com/' + base + '/check-runs/' + id });
  const check = (r, j) => ({ id: j.id, name: j.name, head_sha: r.head_sha, status: 'completed', conclusion: j.conclusion,
    app: { id: 15368 }, check_suite: { id: r.check_suite_id },
    details_url: 'https://github.com/' + repo.full_name + '/actions/runs/' + r.id + '/job/' + j.id });
  const anteriores = outras.map(([id, nome, resultado]) => job(antigo, id, nome, [], resultado));
  const atuais = [];
  for (const [nome, id, agora, numeros, falha] of grupos) {
    const steps = numeros.map(number => ({ number, status: 'completed', conclusion: 'success',
      name: number === falha?.[0] ? falha[1] : 'etapa ' + number }));
    atuais.push(job(novo, agora, nome, steps));
    anteriores.push(job(antigo, id, 'suíte completa no SHA da versão / ' + nome,
      falha ? [{ number: falha[0], name: falha[1], status: 'completed', conclusion: 'failure' }] : [],
      falha ? 'failure' : 'success'));
  }
  for (const [r, jobs] of [[antigo, anteriores], [novo, atuais]]) {
    c.respostas.set(acoes + r.id + '/jobs?per_page=100', { total_count: jobs.length, jobs });
  }
  const a = { name: 'ci-verde-completa-' + arvore, expired: false, id: 16744414331,
    digest: 'sha256:b7329d353d19562a9ce8ba70a9011847acd2d3ae5aea307919fdd807dc9ce4fe',
    workflow_run: { id: novo.id, repository_id: repo.id, head_repository_id: repo.id, head_sha: ensaio, head_branch: novo.head_branch } };
  c.respostas.set(acoes + novo.id + '/artifacts', { total_count: 1, artifacts: [a] });
  const resumo = { id: 49198104718, check_suite_id: 132999293039, ...main };
  const originais = [...c.checks.values(), ...anteriores.map(j => check(antigo, j)),
    check(resumo, job(resumo, 151349233203, 'ci-ok', []))];
  const revisao = atuais.filter(j => !j.name.startsWith('testes')).map((j, i) => check(proprio, { ...j, id: 500 + i }));
  const criados = atuais.map(j => check(novo, j));
  const rota = ref => base + '/commits/' + ref + '/check-runs?per_page=100';
  for (const [ref, check_runs] of [['main', originais], [ensaio, criados], [head, revisao]]) {
    c.respostas.set(rota(ref), { total_count: check_runs.length, check_runs });
  }
  const contexto = { pr, p, arquivos, checksPr: c.respostas.get(rota(head)) };
  const api = url => structuredClone(c.respostas.get(url));
  const validar = (consulta = api) => consultarChecks(consulta, 'main', contexto);
  return { c, api, contexto, validar, rota, arquivos, p, pr, head, commit, raiz, antigo, novo, proprio,
    anteriores, atuais, originais, revisao, criados, a };
}

test('somente no PR conjunto, com autorização nominal de 40 caracteres, sem tornar verde a consulta geral', () => {
  const f = conjunta();
  const ciMain = f.validar();
  assert.equal(ciMain.verde, true);
  assert.equal(consultarChecks(f.api, 'main').verde, false);
  const pedido = { pr: f.pr, sha: f.head, consulta: { ok: true, estado: 'open', headRefOid: f.head,
    arquivos: f.arquivos.map(a => a.filename), total: 14, ciMain, ciPr: { verde: true } } };
  const autor = { pr: f.pr, sha: f.head, id: 'registro-de-teste' };
  const validar = (campos, autorizacoes = [autor]) => decidirMerge({ ...pedido, ...campos, autorizacoes }).ok;
  assert.ok(validar({}));
  assert.ok(!validar({}, []));
  assert.ok(!validar({}, [{ ...autor, sha: f.head.slice(0, 12) }]));
  assert.ok(!validar({ sha: f.head.slice(0, 12) }));
  assert.ok(!validar({ pr: 1490 }, [{ ...autor, pr: 1490 }]));
  assert.ok(!validar({ consulta: { ...pedido.consulta, ciPr: { verde: false } } }));
});

test('não aceita outro PR, árvore parcial, alteração de arquivos ou troca de titular', () => {
  for (const alterar of [
    f => f.p.number++, f => f.p.base.sha = f.head, f => f.p.head.ref = 'outra', f => f.p.head.repo.id++,
    f => f.p.base.ref = 'outra', f => f.p.draft = true, f => f.p.commits++, f => f.p.changed_files--,
    f => f.arquivos[0].sha = f.head, f => f.arquivos.at(-1).sha = f.head, f => f.arquivos.pop(),
    f => f.arquivos[1].previous_filename = 'renomeado', f => f.arquivos[0].filename = 'db/outro.test.ts',
    f => f.commit.parents[0].sha = f.head, f => f.raiz.truncated = true, f => f.raiz.tree[2].sha = f.head,
    f => f.proprio.pull_requests[0].base.sha = f.head, f => f.proprio.conclusion = 'failure',
    f => f.revisao.find(j => j.name === 'ci-ok').conclusion = 'skipped',
    f => f.revisao.find(j => j.name === 'estático (build)').name = 'outro',
  ]) {
    const f = conjunta(); alterar(f); assert.equal(f.validar().verde, false, String(alterar));
  }
});

test('sem qualquer um dos sete grupos originais, nova falha, ou execução incompleta, bloqueia', () => {
  for (const alterar of [
    f => f.antigo.id++, f => f.antigo.run_attempt++, f => f.novo.run_attempt++, f => f.novo.event = 'push',
    f => f.novo.head_branch = 'main', f => f.novo.head_commit.tree_id = f.head, f => f.a.expired = true,
    f => f.a.digest += '0', f => f.a.id++, f => f.a.workflow_run.head_sha = f.head, f => f.criados[0].conclusion = 'cancelled',
    f => f.atuais[1].steps = [], f => f.atuais[0].conclusion = 'failure', f => f.atuais[0].name = 'impostor',
    f => f.atuais.find(j => j.id === 151601877715).steps.find(s => s.number === 8).conclusion = 'skipped',
    f => f.anteriores[1].conclusion = 'failure', f => f.anteriores.pop(), f => f.atuais.pop(),
    f => f.originais.find(j => j.id === 151349233203).conclusion = 'skipped',
    f => f.c.runs[1].artefato.expired = true, f => f.c.runs[0].lista.jobs[0].steps[6].conclusion = 'success',
  ]) {
    const f = conjunta(); alterar(f); assert.equal(f.validar().verde, false, String(alterar));
  }
  for (const [, id, , , falha] of grupos) {
    if (!falha) continue;
    const f = conjunta();
    f.originais.find(j => j.id === id).conclusion = 'success';
    assert.equal(f.validar().verde, false);
  }
});

test('recusa novo check em qualquer lado, nova revisão durante a prova ou rede indisponível', () => {
  for (const ref of ['main', 'head', 'ensaio']) {
    const f = conjunta();
    const chave = f.rota(ref === 'main' ? ref : ref === 'head' ? f.head : f.novo.head_sha);
    let n = 0;
    assert.equal(f.validar(url => {
      const resposta = f.api(url);
      if (url === chave && ++n === (ref === 'head' ? 1 : 2)) {
        resposta.check_runs.push({ ...resposta.check_runs[0], id: 9999 });
        resposta.total_count++;
      }
      return resposta;
    }).verde, false);
  }
  const f = conjunta();
  assert.equal(f.validar(url => {
    const r = f.api(url);
    if (url.endsWith('/pulls/' + f.pr)) r.head.sha = 'c'.repeat(40);
    return r;
  }).verde, false);
  assert.throws(() => f.validar(() => { throw Error('indisponível'); }), /indisponível/);
});

test('no Bash, recuperação requer o corpo exato do squash de governança, uma única vez', () => {
  const f = conjunta(), ciMain = f.validar();
  const id = 'R-20261214-060000-gerente-projetos';
  const conferir = corpo => conferirMerge({
    comando: 'gh pr merge ' + f.pr + ' -R aloirr/macuxifdv --squash --match-head-commit ' + f.head + ' ' + corpo,
    agente: 'gerente-projetos', origem: 'variável MACUXI_AGENTE',
    consultarPr: () => ({ ok: true, estado: 'open', headRefOid: f.head, arquivos: f.arquivos.map(x => x.filename),
      total: 14, ciMain, ciPr: { verde: true } }),
    lerRecados: () => [{ nome: id + '.md', texto: '---\nid: ' + id + '\nde: gerente-projetos\n---\n' +
      'autorizo o merge do PR #' + f.pr + ' no commit ' + f.head }],
  });
  const corpo = '--body "Agente: alexandre"';
  assert.equal(conferir(corpo).ok, true);
  for (const errado of ['', '-b "Agente: testes"', corpo + ' ' + corpo, '--subject "Agente: alexandre"']) {
    assert.match(conferir(errado).mensagem, /corpo|único --body/);
  }
});
