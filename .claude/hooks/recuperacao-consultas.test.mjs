import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test, { beforeEach } from 'node:test';
import { consultarChecks, decidirMerge } from './guarda-merge-lib.mjs';

const ler = nome => readFileSync(new URL('./' + nome, import.meta.url));
const { etapas, registros } = JSON.parse(ler('recuperacao-consultas.json'));
const repo = { id: 1440764284, full_name: 'aloirr/macuxifdv' };
const base = '9b2012e8e353852c27692c5d8b24afb3e7e27c9d', arvore = 'e7993d61d06013404d5d55b54f3ec8a5ed10fc76';
const ramo = 'alexandre/guardiao-recuperacao-consultas-9-10-12';
const pr = 23456, sha = 'a'.repeat(40), nova = 'b'.repeat(40);
const raiz = 'repos/' + repo.full_name;
const checks = ref => raiz + '/commits/' + ref + '/check-runs?per_page=100';
const run = id => raiz + '/actions/runs/' + id;
const pull = raiz + '/pulls/' + pr;
const nomes = ['ci-ok', 'estático (typecheck)', 'estático (build)', 'estático (verificar)',
  'governança (coord, guardiões, cache do turbo, donos)', 'escopo (economia e pacotes afetados)'];

// A data é fixa para testar a retenção de um dia em qualquer CI futuro.
beforeEach(t => t.mock.method(Date, 'now', () => Date.parse('2026-12-14T18:00:00Z')));

function cenario() {
  const fontes = new Map();
  const api = rota => structuredClone(fontes.get(rota));
  const p = { number: pr, changed_files: 7, commits: 1, state: 'open', draft: false, merged: false,
    head: { ref: ramo, sha, repo }, base: { ref: 'main', sha: base, repo } };
  fontes.set(pull, structuredClone(p));
  const commit = { sha, parents: [{ sha: base }], tree: { sha: nova } };
  fontes.set(raiz + '/git/commits/' + sha, commit);
  const dir = (path, sha) => ({ path, sha, type: 'tree', mode: '040000' });
  const pasta = (sha, tree) => fontes.set(raiz + '/git/trees/' + sha, { sha, tree, truncated: false });
  const scripts = dir('scripts', 'ac24ff8701545b27515958902702f376f8e7dd76');
  const claude = dir('.claude', 'c'.repeat(40)), hooks = dir('hooks', 'd'.repeat(40));
  pasta(nova, [claude, scripts]);
  pasta(claude.sha, [hooks]);
  const arquivos = [
    { filename: 'scripts/ci/device-farm/transferencia.mjs', status: 'modified', sha: 'f2d16c9d6c064d18ee1b569b04c3950ae5b66b96' },
    { filename: 'scripts/ci/device-farm-transferencia.test.mjs', status: 'added', sha: '69d06ca8c2f153e2a4fb7c906177e2555d4dc8dd' },
  ];
  const lista = ['guarda-merge-lib.mjs', 'recuperacao-lotes.mjs', 'recuperacao-consultas.mjs',
    'recuperacao-consultas.json', 'recuperacao-consultas.test.mjs'].map((path, i) => {
    const b = ler(path);
    const id = createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex');
    arquivos.push({ filename: '.claude/hooks/' + path, status: i < 2 ? 'modified' : 'added', sha: id });
    return { path, sha: id, type: 'blob', mode: '100644' };
  });
  pasta(hooks.sha, lista);
  function execucao(id, suite, evento, conclusion = 'success') {
    const teste = evento === 'workflow_dispatch', novo = evento === 'pull_request';
    const r = { id, event: evento, run_attempt: 1, check_suite_id: suite, repository: repo, head_repository: repo,
      head_sha: novo ? sha : base, head_branch: novo ? ramo : 'main', pull_requests: novo ? [structuredClone(p)] : [],
      head_commit: { id: novo ? sha : base, tree_id: novo ? nova : arvore }, workflow_id: teste ? 451612087 : 402670961,
      path: '.github/workflows/' + (teste ? 'device-farm' : 'ci') + '.yml', status: 'completed', conclusion };
    fontes.set(run(id), r);
    return r;
  }
  function check(r, id, name) {
    return { id, name, head_sha: r.head_sha, app: { id: 15368 }, check_suite: { id: r.check_suite_id },
      status: 'completed', conclusion: r.conclusion, details_url: 'https://github.com/aloirr/macuxifdv/actions/runs/' + r.id + '/job/' + id };
  }
  const ci = execucao(49316842389, 133316466235, 'push');
  const ciPr = execucao(54321, 9999, 'pull_request');
  const main = nomes.map((nome, i) => check(ci, 151751586142 + i, nome));
  const novos = nomes.map((nome, i) => check(ciPr, 800 + i, nome));
  const provas = registros.map(r => {
    const url = run(r.run), nome = 'homologacao (' + r.operacao + ') / conferir';
    const exec = fontes.get(url) ?? execucao(r.run, r.suite, 'workflow_dispatch', r.resultado);
    if (!exec.created_at || r.inicio < exec.created_at) exec.created_at = exec.run_started_at = r.inicio;
    if (!exec.updated_at || r.fim > exec.updated_at) exec.updated_at = r.fim;
    const c = { ...check(exec, r.job, nome), started_at: r.inicio, completed_at: r.fim };
    main.push(c);
    const consulta = r.operacao === 'evidencias';
    const steps = Object.entries(etapas).map(([n, name]) => {
      const number = Number(n);
      const inicio = number <= 8 ? r.inicio : r.criado;
      return { number, name, status: 'completed', started_at: inicio, completed_at: number < 8 ? inicio : r.criado,
        conclusion: consulta && [6, 19].includes(number) ? 'skipped' : number === 8 ? r.resultado : 'success' };
    });
    const job = { ...c, run_id: r.run, run_attempt: 1, head_branch: 'main', steps,
      check_run_url: 'https://api.github.com/' + raiz + '/check-runs/' + r.job };
    const zip = { id: r.artefato, name: 'device-farm-' + r.run + '-1' + (consulta ? '' : '-' + r.app),
      size_in_bytes: r.tamanho, expired: false, created_at: r.criado, expires_at: r.expira, digest: r.zip,
      workflow_run: { id: r.run, head_branch: 'main', head_sha: base, repository_id: repo.id, head_repository_id: repo.id } };
    for (const [chave, item] of [['jobs', job], ['artifacts', zip]]) {
      const rota = url + '/' + chave + '?per_page=100';
      const dados = fontes.get(rota) ?? { [chave]: [] };
      dados.total_count = dados[chave].push(item);
      fontes.set(rota, dados);
    }
    return { exec, job, zip, c };
  });
  fontes.set(checks('main'), { total_count: main.length, check_runs: main });
  fontes.set(checks(sha), { total_count: novos.length, check_runs: novos });
  const contexto = { pr, p, arquivos, checksPr: api(checks(sha)) };
  return { provas, fontes, api, contexto, ci, ciPr, scripts, lista, commit, main, novos,
    conferir: (fn = api) => consultarChecks(fn, 'main', contexto) };
}

test('a prova das três consultas conserva o main vermelho fora do PR exato e não dispensa a autorização nominal', () => {
  const f = cenario(), ciMain = f.conferir();
  assert.equal(ciMain.verde, true);
  assert.deepEqual(ciMain.recuperacao, { pr, sha });
  assert.equal(consultarChecks(f.api, 'main').verde, false);
  const consulta = { ok: true, estado: 'open', total: 7, headRefOid: sha, arquivos: f.contexto.arquivos.map(a => a.filename),
    ciMain, ciPr: { verde: true } };
  const aceita = (autorizacoes, dados) => decidirMerge({ pr, sha, consulta, autorizacoes, ...dados }).ok;
  const ok = { pr, sha, id: 'registro-de-teste' };
  assert.ok(aceita([ok]));
  assert.ok(!aceita([]));
  assert.ok(!aceita([{ ...ok, sha: sha.slice(0, 12) }]));
  assert.ok(!aceita([ok], { sha: sha.slice(0, 12) }));
  assert.ok(!aceita([ok], { pr: pr + 1 }));
  assert.ok(!aceita([ok], { consulta: { ...consulta, ciPr: { verde: false } } }));
});

test('outra falha, cancelamento ou pendência no main bloqueia mesmo com os três recibos', () => {
  for (const [status, conclusion] of [['completed', 'failure'], ['completed', 'cancelled'], ['queued', null]]) {
    const f = cenario();
    f.fontes.get(checks('main')).total_count = f.main.push({ ...f.provas[2].c, id: 7654, status, conclusion });
    assert.equal(f.conferir().verde, false);
  }
});

test('expiração dos pacotes invalida a prova, mesmo se expired ainda for falso', t => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-15T15:24:49Z'));
  assert.equal(cenario().conferir().verde, false);
});

for (const [nome, alterar] of [
  ['outro branch', f => { f.contexto.p.head.ref += '-copia'; }],
  ['mais de um commit', f => { f.contexto.p.commits++; }],
  ['pai diferente', f => { f.commit.parents[0].sha = sha; }],
  ['arquivo extra', f => f.contexto.arquivos.push({ filename: 'excesso' })],
  ['arquivo renomeado', f => { f.contexto.arquivos[0].previous_filename = 'outro'; }],
  ['outro conteúdo do transporte', f => { f.contexto.arquivos[0].sha = sha; }],
  ['outro modo do gancho', f => { f.lista[0].mode = '100755'; }],
  ['outra árvore de scripts', f => { f.scripts.sha = sha; }],
  ['workflow de CI divergente', f => { f.ciPr.path = 'outro'; }],
  ['CI sem vínculo com o PR', f => { f.ciPr.pull_requests = []; }],
  ['CI de outra tentativa', f => { f.ci.run_attempt++; }],
  ['CI sem ci-ok', f => { f.main[0].name = 'outro'; }],
  ['CI obrigatório pulado', f => { f.contexto.checksPr.check_runs[2].conclusion = 'skipped'; }],
  ['hash do pacote divergente', f => { f.provas[3].zip.digest = f.provas[4].zip.digest; }],
  ['recibo de agendamento marcado como expirado', f => { f.provas[1].zip.expired = true; }],
  ['consulta sem correspondente', f => { f.provas[2].c.id++; }],
  ['etapa de cifrar reprovada', f => { f.provas[4].job.steps.find(s => s.number === 9).conclusion = 'failure'; }],
  ['status alterado no GitHub', f => { f.provas[3].exec.conclusion = 'success'; }],
  ['execução em outro SHA', f => { f.provas[4].exec.head_sha = sha; }],
  ['PR fechado na releitura', f => { f.fontes.get(pull).state = 'closed'; }],
  ['check de PR alterado na releitura', f => { f.novos[0].status = 'in_progress'; }],
]) test('bloqueia a recuperação de consultas com ' + nome, () => {
  const f = cenario();
  alterar(f);
  assert.equal(f.conferir().verde, false);
});
