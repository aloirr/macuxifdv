import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test, { beforeEach } from 'node:test';
import { consultarChecks, decidirMerge, conferirMerge } from './guarda-merge-lib.mjs';

const ler = nome => readFileSync(new URL('./' + nome, import.meta.url));
const { etapas, registros } = JSON.parse(ler('recuperacao-lotes.json'));
const repo = { id: 1440764284, full_name: 'aloirr/macuxifdv' };
const base = '7926dc3278246d936f50d493321b4213704135fe';
const arvoreBase = 'aa4ed9807aa981d77049f05c930bba8d67b985d9';
const origem = 'f868c1350f6309e6c7b414a048a74cc66079799b';
const pr = 123456, sha = 'a'.repeat(40), arvore = 'b'.repeat(40);
const raiz = 'repos/' + repo.full_name;
const checks = ref => raiz + '/commits/' + ref + '/check-runs?per_page=100';
const pull = n => raiz + '/pulls/' + n;
const execucao = id => raiz + '/actions/runs/' + id;
const grupos = ['ci-ok', 'estático (typecheck)', 'estático (build)', 'estático (verificar)',
  'governança (coord, guardiões, cache do turbo, donos)', 'escopo (economia e pacotes afetados)',
  'testes dos pacotes (${{ matrix.shard }}/6)', 'testes de integração (tests/, ${{ matrix.shard }}/3)'];

function arquivosPr() {
  const arquivos = [
    ['device-farm-lotes.test.mjs', 'modified', 'cd8e94a3679f5465f5d3d36ac5d5341668d72ca6'],
    ['device-farm.mjs', 'modified', '39eb95e20a0518e2b1ebd21209307520d89bd162'],
    ['device-farm/transferencia.mjs', 'added', '2faf336887efbdc91b742fa4d694d179de0911ac'],
  ].map(([nome, status, sha]) => ({ filename: 'scripts/ci/' + nome, status, sha }));
  for (const nome of ['guarda-merge-lib.mjs', 'recuperacao-lotes.mjs', 'recuperacao-lotes.json', 'recuperacao-lotes.test.mjs']) {
    const b = ler(nome);
    arquivos.push({ filename: '.claude/hooks/' + nome, status: nome.startsWith('guarda-') ? 'modified' : 'added',
      sha: createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex') });
  }
  return arquivos;
}

// Apenas dados de teste. Cada leitura da API tem uma cópia própria para detectar mudanças entre consultas.
function cenario() {
  const respostas = new Map();
  function pedido(number, ref, head, changed_files) {
    const p = { number, changed_files, commits: 1, state: 'open', merged: false, draft: false,
      head: { ref, sha: head, repo: { ...repo } }, base: { ref: 'main', sha: base, repo: { ...repo } } };
    respostas.set(pull(number), structuredClone(p));
    return p;
  }
  const p = pedido(pr, 'alexandre/guardiao-recuperacao-lotes-6-8', sha, 7);
  const anterior = pedido(1492, 'nuvem/transferencia-lotes--engenheiro-software', origem, 3);
  const commit = { sha, tree: { sha: arvore }, parents: [{ sha: base }] };
  const tree = [{ path: 'scripts', mode: '040000', type: 'tree', sha: 'e022f090cd0af2613fcb1d4eab43f54ebfbd7894' }];
  respostas.set(raiz + '/git/commits/' + sha, commit);
  respostas.set(raiz + '/git/trees/' + arvore, { sha: arvore, truncated: false, tree });

  function run(id, check_suite_id, tree_id, pedido, dispositivo = false) {
    const head_sha = pedido?.head.sha ?? base;
    const r = { id, check_suite_id, head_sha, head_branch: pedido?.head.ref ?? 'main', run_attempt: 1,
      repository: { ...repo }, head_repository: { ...repo }, head_commit: { id: head_sha, tree_id },
      status: 'completed', conclusion: 'success',
      event: dispositivo ? 'workflow_dispatch' : pedido ? 'pull_request' : 'push',
      workflow_id: dispositivo ? 451612087 : 402670961,
      path: '.github/workflows/' + (dispositivo ? 'device-farm' : 'ci') + '.yml',
      pull_requests: pedido ? [structuredClone(pedido)] : [] };
    respostas.set(execucao(id), r);
    return r;
  }
  function check(r, id, name, conclusion) {
    return { id, name, conclusion, head_sha: r.head_sha, status: 'completed', app: { id: 15368 },
      check_suite: { id: r.check_suite_id },
      details_url: 'https://github.com/' + repo.full_name + '/actions/runs/' + r.id + '/job/' + id };
  }
  function ci(ref, r, ids) {
    const check_runs = grupos.map((nome, i) => check(r, ids[i], nome, i < 6 ? 'success' : 'skipped'));
    respostas.set(checks(ref), { total_count: check_runs.length, check_runs });
    return check_runs;
  }
  const main = ci('main', run(49280008240, 133215427295, arvoreBase),
    [151621973801, 151620313648, 151620313639, 151620313586, 151620074896, 151620074417, 151620316295, 151620316157]);
  const antes = ci(origem, run(49292989710, 133250795688, '579d530286f76c0efbb387c2daf32c1c3f38fb8b', anterior),
    [151665777653, 151665183888, 151665183998, 151665183788, 151664974108, 151664973425, 151665186656, 151665185945]);
  respostas.get(checks(origem)).total_count = antes.push({
    id: 151664960988, name: 'GitGuardian Security Checks', status: 'completed', conclusion: 'success',
    head_sha: origem, app: { id: 46505 }, check_suite: { id: 133250747199 },
  });
  const atual = run(12345, 11223, arvore, p);
  ci(sha, atual, grupos.map((_, i) => 500 + i));
  const provas = registros.map(r => {
    const url = execucao(r.run);
    const envio = r.operacao !== 'evidencias';
    const exec = respostas.get(url) ?? run(r.run, r.suite, arvoreBase, null, true);
    // A matriz dos envios compartilha uma execução. Exercita os dois limites inclusivos.
    if (!exec.created_at || r.inicio < exec.created_at) exec.created_at = exec.run_started_at = r.inicio;
    if (!exec.updated_at || r.fim > exec.updated_at) exec.updated_at = r.fim;
    exec.conclusion = r.resultado;
    const c = check(exec, r.job, 'homologacao (' + r.operacao + ') / conferir', r.resultado);
    c.started_at = r.inicio;
    c.completed_at = r.fim;
    main.push(c);
    const steps = Object.entries(etapas).map(([chave, name]) => {
      const number = Number(chave);
      const pular = (number === 6 && !envio) || (number === 19 && r.resultado === 'failure');
      return { number, name, status: 'completed', conclusion: pular ? 'skipped' : number === 8 ? r.resultado : 'success',
        started_at: number <= 8 ? r.inicio : r.criado, completed_at: number < 8 ? r.inicio : r.criado };
    });
    const job = { id: r.job, run_id: r.run, run_attempt: 1, name: c.name, head_sha: base, head_branch: 'main',
      status: 'completed', conclusion: r.resultado, started_at: r.inicio, completed_at: r.fim, steps,
      check_run_url: 'https://api.github.com/' + raiz + '/check-runs/' + r.job };
    const pacote = { id: r.artefato, name: 'device-farm-' + r.run + '-1' + (envio ? '-' + r.app : ''),
      size_in_bytes: r.tamanho, expired: false, created_at: r.criado, expires_at: new Date(Date.parse(r.criado) + 86_400_000).toISOString(),
      digest: r.zip, workflow_run: { id: r.run, repository_id: repo.id, head_repository_id: repo.id,
        head_branch: 'main', head_sha: base } };
    for (const [nome, item] of [['jobs', job], ['artifacts', pacote]]) {
      const rota = url + '/' + nome + '?per_page=100';
      const lista = respostas.get(rota) ?? { [nome]: [] };
      lista.total_count = lista[nome].push(item);
      respostas.set(rota, lista);
    }
    return { exec, c, job, pacote };
  });
  respostas.get(checks('main')).total_count = main.length;
  const api = url => structuredClone(respostas.get(url));
  const contexto = { pr, p, arquivos: arquivosPr(), checksPr: api(checks(sha)) };
  const validar = (consulta = api) => consultarChecks(consulta, 'main', contexto);
  return { validar, api, respostas, contexto, provas, main, antes, atual, commit, tree };
}

// Todas as coletas já terminaram. A expiração é testada sem depender da data do CI.
beforeEach(t => { t.mock.method(Date, 'now', () => Date.parse('2026-12-14T13:00:00Z')); });

test('prazo vencido prevalece sobre a indicação de vigência da API', () => {
  const f = cenario();
  const { pacote } = f.provas.at(-1);
  assert.equal(pacote.expired, false);
  pacote.expires_at = new Date(Date.now() - 1000).toISOString();
  assert.ok(Date.parse(pacote.created_at) < Date.parse(pacote.expires_at));
  assert.equal(f.validar().verde, false);
});

test('somente o PR conjunto com os sete arquivos e a autorização integral pode usar a prova', () => {
  const f = cenario(), ciMain = f.validar();
  assert.equal(ciMain.verde, true);
  assert.deepEqual(ciMain.recuperacao, { pr, sha });
  assert.equal(consultarChecks(f.api, 'main').verde, false);
  const consulta = { ok: true, estado: 'open', headRefOid: sha, arquivos: f.contexto.arquivos.map(a => a.filename),
    total: 7, ciMain, ciPr: { verde: true } };
  const registro = { pr, sha, id: 'teste' };
  const decidir = (autorizacoes, campos = {}) => decidirMerge({ pr, sha, consulta, autorizacoes, ...campos }).ok;
  assert.ok(decidir([registro]));
  assert.ok(!decidir([]));
  assert.ok(!decidir([{ ...registro, sha: sha.slice(0, 12) }]));
  assert.ok(!decidir([registro], { sha: sha.slice(0, 12) }));
  assert.ok(!decidir([{ ...registro, pr: 1492 }], { pr: 1492 }));
  assert.ok(!decidir([registro], { consulta: { ...consulta, ciPr: { verde: false } } }));
  const id = 'R-20261214-060000-gerente-projetos';
  const conferir = corpo => conferirMerge({
    comando: 'gh pr merge ' + pr + ' -R aloirr/macuxifdv --squash --match-head-commit ' + sha + ' ' + corpo,
    agente: 'gerente-projetos', origem: 'variável MACUXI_AGENTE', consultarPr: () => consulta,
    lerRecados: () => [{ nome: id + '.md', texto: '---\nid: ' + id + '\nde: gerente-projetos\n---\n' +
      'autorizo o merge do PR #' + pr + ' no commit ' + sha }],
  }).ok;
  const corpo = '--body "Agente: alexandre"';
  assert.ok(conferir(corpo));
  for (const outro of ['', '--body "Agente: testes"', corpo + ' ' + corpo]) assert.ok(!conferir(outro));
});

test('cada envio e coleta exige a execução, o job, as etapas e o pacote da mesma prova', () => {
  for (const [i, r] of registros.entries()) {
    for (const mudar of [
      f => f.exec.head_repository.id++, f => f.exec.head_sha = sha, f => f.exec.run_attempt++,
      f => f.exec.head_commit.id = sha, f => f.exec.created_at = r.fim,
      f => f.exec.run_started_at = r.fim, f => f.exec.updated_at = r.inicio,
      f => f.c.check_suite.id++, f => f.c.app.id++, f => f.c.details_url += '/', f => f.c.conclusion = 'skipped',
      f => f.job.run_id++, f => f.job.completed_at = r.inicio, f => f.job.steps.pop(),
      f => f.job.steps[5].name += '!', f => f.job.steps[7].conclusion = 'cancelled',
      f => f.job.steps[9].started_at = f.job.steps[9].completed_at = r.fim, f => f.pacote.expired = true, f => f.pacote.expires_at = r.criado,
      f => f.pacote.id++, f => f.pacote.digest += '0', f => f.pacote.workflow_run.head_sha = sha,
    ]) {
      const f = cenario();
      mudar(f.provas[i]);
      assert.equal(f.validar().verde, false, r.job + ' ' + mudar);
    }
  }
});

test('recusa outra revisão, árvore, repositório, escopo, CI ou instante da falha', () => {
  for (const mudar of [
    f => f.contexto.p.head.ref += '-outro', f => f.contexto.p.base.sha = sha, f => f.contexto.p.head.repo.id++,
    f => f.contexto.arquivos.pop(), f => f.contexto.arquivos[1].sha = sha, f => f.contexto.arquivos[3].sha = sha,
    f => f.commit.parents.push({ sha }), f => f.tree[0].sha = sha, f => f.respostas.get(pull(1492)).head.sha = sha,
    f => f.respostas.get(pull(1492)).state = 'closed',
    f => { f.respostas.get(checks('main')).total_count = f.main.push({ ...f.main[1], id: 9999, conclusion: 'failure' }); },
    f => f.atual.head_commit.id = base, f => f.respostas.get(execucao(49280008240)).head_commit.id = sha,
    f => f.respostas.get(execucao(49292989710)).head_commit.id = sha,
    f => f.atual.pull_requests[0].base.sha = sha, f => f.atual.head_commit.tree_id = arvoreBase,
    f => f.main[0].conclusion = 'skipped', f => f.antes[0].app.id++, f => f.antes[2].conclusion = 'cancelled',
    f => f.antes.at(-1).conclusion = 'failure', f => f.antes[4].name = 'outro', f => f.atual.head_repository.id++,
    f => f.contexto.checksPr.check_runs[3].name = 'outro', f => f.contexto.checksPr.check_runs[0].conclusion = 'skipped',
    f => f.provas[0].pacote.id = f.provas[1].pacote.id, f => f.provas[1].pacote.expired = undefined,
    f => f.provas[0].job.steps[7].completed_at = registros[0].inicio,
    f => f.respostas.get(execucao(registros[0].run) + '/jobs?per_page=100').jobs.pop(),
  ]) {
    const f = cenario();
    mudar(f);
    assert.equal(f.validar().verde, false, String(mudar));
  }
});

test('releitura detecta troca do PR ou check novo mesmo depois da validação inicial', () => {
  for (const [rota, vez] of [[checks('main'), 2], [checks(origem), 2], [checks(sha), 1], [pull(1492), 2], [pull(pr), 1]]) {
    const f = cenario();
    let visitas = 0;
    assert.equal(f.validar(url => {
      const r = f.api(url);
      if (url === rota && ++visitas === vez) {
        if (r.head) r.head.sha = base;
        else r.total_count = r.check_runs.push({ ...r.check_runs[0], id: 9999 });
      }
      return r;
    }).verde, false, rota);
    assert.equal(visitas, vez);
  }
});
