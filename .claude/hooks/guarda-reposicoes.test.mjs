import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { consultarChecks, registroDeReposicoesIntegro, REPO_OFICIAL } from './guarda-merge-lib.mjs';

const sha = '2e292baf3eb10fd210e2ee51f5ab53382a8fc2cf';
const provas = JSON.parse(readFileSync(new URL('./reposicoes-device-farm.json', import.meta.url), 'utf8'));
const verde = (id, head_sha = sha) => ({ id, head_sha, app: { id: 15368 }, name: 'build', status: 'completed', conclusion: 'success' });

function paginar(lista, alterar = () => {}) {
  return (url) => {
    const pagina = Number(new URLSearchParams(url.split('?')[1]).get('page') || 1);
    const resposta = { total_count: lista.length, check_runs: lista.slice((pagina - 1) * 100, pagina * 100) };
    alterar(pagina, resposta);
    return resposta;
  };
}

test('PR e main leem exatamente todas as páginas, inclusive o último check', () => {
  const outro = 'a'.repeat(40);
  for (const ref of [outro, 'main']) {
    for (const n of [1, 99, 100, 101, 200, 201]) {
      const lista = Array.from({ length: n }, (_, i) => verde(i + 1, outro));
      const chamadas = [];
      assert.ok(consultarChecks(paginar(lista, (p) => chamadas.push(p)), ref).verde);
      assert.equal(chamadas.length, Math.ceil(n / 100));
      lista.at(-1).conclusion = 'failure';
      assert.equal(consultarChecks(paginar(lista), ref).verde, false);
      lista.at(-1).status = 'queued';
      assert.equal(consultarChecks(paginar(lista), ref).verde, false);
    }
  }
});

test('erro, página curta, excesso, total instável, outro SHA e ID repetido bloqueiam', () => {
  for (const mudar of [
    () => { throw new Error('rede'); }, (p) => p.check_runs.pop(), (p) => p.check_runs.push(verde(102)),
    (p) => { p.total_count++; }, (p) => { p.check_runs[0].head_sha = 'b'.repeat(40); },
    (p) => { p.check_runs[0].id = 2; }, (p) => { delete p.check_runs[0].id; },
  ]) {
    const lista = Array.from({ length: 101 }, (_, i) => verde(i + 1));
    assert.throws(() => consultarChecks(paginar(lista, (n, p) => { if (n === 2) mudar(p); }), 'main'));
  }
});

const nomes = [
  'Compilar e testar a homologação local antes de acessar a AWS',
  'Obter sessão de 15 minutos para o Device Farm',
  'Consultar franquia e executar a operação de homologação',
  'Cifrar o relatório e as evidências',
  'Guardar somente o pacote cifrado por um dia',
];

function cenario() {
  const lista = [{ ...verde(151112541104), name: 'ci-ok' }];
  const mapa = new Map();
  for (const prova of provas) {
    const t = Date.parse(prova.falha.erro.split(' ')[0]);
    const data = (n) => new Date(t + n * 1000).toISOString();
    const fases = prova.intermediaria ? ['falha', 'intermediaria', 'reposicao', 'coleta'] : ['falha', 'reposicao', 'coleta'];
    const delta = prova.intermediaria ? (Date.parse(prova.intermediaria.erro.split(' ')[0]) - t) / 1000 : 0;
    for (const fase of fases) {
      const tempo = { falha: 0, intermediaria: delta, reposicao: delta + 60, coleta: delta + 120 }[fase];
      const { run, job, operacao, artefato } = prova[fase];
      const falha = fase === 'falha' || fase === 'intermediaria';
      const c = { ...verde(job), name: `homologacao (${operacao}) / conferir`,
        started_at: data(tempo - 10), completed_at: data(tempo + 10),
        details_url: `https://github.com/${REPO_OFICIAL}/actions/runs/${run}/job/${job}`,
        conclusion: falha ? 'failure' : 'success', check_suite: { id: run } };
      lista.push(c);
      const base = `repos/${REPO_OFICIAL}/actions/runs/${run}`;
      const repo = { full_name: REPO_OFICIAL };
      const execucao = { id: run, repository: repo, head_repository: repo, head_branch: 'main', head_sha: sha,
        run_attempt: 1, event: 'workflow_dispatch', workflow_id: 451612087, path: '.github/workflows/device-farm.yml',
        check_suite_id: run, status: 'completed', conclusion: c.conclusion };
      const numeros = [1,2,3,4,5,6,7,8,9,10,...(falha ? [] : [18]),19,20,21];
      const steps = numeros.map((n) => ({
        number: n, name: nomes[n - 6] || 'rotina', status: 'completed', started_at: data(tempo - 1), completed_at: data(tempo + 1),
        conclusion: falha && n === 6 ? 'failure' : (falha && n > 6 && n < 20) || (fase === 'coleta' && n === 6) ? 'skipped' : 'success',
      }));
      const jobs = [{ ...structuredClone(c), run_id: run, run_attempt: 1, head_branch: 'main', steps }];
      if (falha && run === 49162052770) {
        const anterior = mapa.get(base + '/jobs');
        if (anterior) jobs.push(...anterior.jobs);
      } else if (fase === 'falha') {
        const outro = { ...verde(job + 1), run_id: run };
        lista.push(outro);
        jobs.push(outro);
      } else if (!falha) {
        const nome = `device-farm-${run}-1${fase === 'coleta' ? '' : '-' + prova.app}`;
        mapa.set(base + '/artifacts', { total_count: 1, artifacts: [{ name: nome, digest: artefato, expired: false,
          workflow_run: { id: run, head_sha: sha } }] });
      }
      mapa.set(base, execucao);
      mapa.set(base + '/jobs', { total_count: jobs.length, jobs });
    }
  }
  const api = (url) => url.includes('/check-runs?') ? paginar(lista)(url) : mapa.get(url);
  const fase = (nome, caminho = '') => mapa.get(`repos/${REPO_OFICIAL}/actions/runs/${provas[0][nome].run}${caminho}`);
  const job = (nome) => fase(nome, '/jobs').jobs[0];
  const check = (nome) => lista.find((c) => c.id === provas[0][nome].job);
  return { lista, api, fase, job, check };
}

test('somente no main exato, sem modificar as conclusões originais', () => {
  const { api, lista } = cenario();
  const antes = structuredClone(lista);
  const resultado = consultarChecks(api, 'main');
  assert.equal(resultado.verde, true);
  assert.ok(resultado.detalhe.endsWith(`${provas.length + 1} falhas pré-AWS com reposição comprovada em ${provas.length} cadeias`));
  assert.equal(consultarChecks(api, sha).verde, false);
  assert.deepEqual(lista, antes);
  for (const c of lista) c.head_sha = 'b'.repeat(40);
  assert.equal(consultarChecks(api, 'main').verde, false);
});

test('sem comprovação inequívoca a falha permanece bloqueante', () => {
  for (const mudar of [
    ({ lista }) => lista.shift(),
    ({ lista }) => { lista[0].conclusion = 'skipped'; },
    ({ lista }) => lista.push({ ...verde(42), conclusion: 'cancelled' }),
    ({ lista }) => lista.push({ ...verde(42), status: 'in_progress' }),
    ({ lista, check }) => lista.push({ ...check('falha'), id: 42 }),
    ({ lista, check }) => lista.splice(lista.indexOf(check('coleta')), 1),
    ({ check }) => { check('falha').conclusion = 'cancelled'; },
    ({ check }) => { check('reposicao').name = 'homologacao (testar-gestao) / conferir'; },
    ({ check }) => { check('coleta').app.id = 3; },
    ({ check }) => { check('reposicao').started_at = check('falha').started_at; },
    ({ fase }) => { fase('reposicao').head_sha = 'a'.repeat(40); },
    ({ fase }) => { fase('reposicao').run_attempt++; },
    ({ fase }) => { fase('falha').path = '.github/workflows/outro.yml'; },
    ({ fase }) => { fase('reposicao').head_branch = 'outra'; },
    ({ job }) => { job('falha').steps[5].name = 'Teste falhou'; },
    ({ job }) => { job('falha').steps[6].conclusion = 'success'; },
    ({ job }) => { job('falha').steps[7].conclusion = 'failure'; },
    ({ job }) => { job('falha').steps.splice(6, 1); },
    ({ job }) => { job('reposicao').steps[5].conclusion = 'skipped'; },
    ({ job }) => { job('coleta').steps[9].conclusion = 'skipped'; },
    ({ fase }) => { fase('coleta', '/artifacts').artifacts[0].expired = true; },
    ({ fase }) => { fase('reposicao', '/artifacts').artifacts[0].digest = 'outro'; },
  ]) {
    const c = cenario();
    mudar(c);
    assert.equal(consultarChecks(c.api, 'main').verde, false, String(mudar));
  }
});

test('check novo durante a conferência impede o merge', () => {
  const { api, lista } = cenario();
  let leituras = 0;
  const resultado = consultarChecks((url) => {
    if (url.includes('/check-runs?') && ++leituras === 2) lista.push(verde(42));
    return api(url);
  }, 'main');
  assert.equal(resultado.verde, false);
});

test('cada incidente exige sua própria coleta, inclusive a última reposição', () => {
  for (const prova of provas) {
    const { api, lista } = cenario();
    const coleta = lista.find((r) => r.id === prova.coleta.job);
    assert.ok(coleta);
    coleta.conclusion = 'cancelled';
    assert.equal(consultarChecks(api, 'main').verde, false);
    coleta.conclusion = 'success';
    api('repos/' + REPO_OFICIAL + '/actions/runs/' + prova.reposicao.run + '/artifacts').artifacts[0].digest = 'incompatível';
    assert.equal(consultarChecks(api, 'main').verde, false);
  }
});

test('lote 17 exige o par nominal e execução, job, coleta e pacote exclusivos por variante', () => {
  const par = provas.filter((p) => p.falha.run === 49162052770);
  assert.equal(par.length, 2);
  assert.equal(registroDeReposicoesIntegro(provas), true);
  for (const ausente of par) {
    assert.equal(registroDeReposicoesIntegro(provas.filter((p) => p !== ausente)), false);
  }
  for (const mudar of [
    (a) => { delete a.coleta; },
    (a) => { delete a.reposicao; },
    (a) => { delete a.falha; },
    (a) => { a.coleta.execucaoSha256 = '0'.repeat(64); },
    (a) => { a.app = 'outra'; },
    (a) => { a.lote = 18; },
    (a) => { a.falha.job = 42; },
    (a) => { a.falha.run = 42; },
    (a, b) => { a.reposicao.run = b.reposicao.run; },
    (a, b) => { a.reposicao.job = b.reposicao.job; },
    (a, b) => { a.coleta.run = b.coleta.run; },
    (a, b) => { a.coleta.job = b.coleta.job; },
    (a, b) => { a.coleta.artefato = b.coleta.artefato; },
    (a, b) => { a.reposicao.artefato = b.reposicao.artefato; },
    (a, b) => { a.reposicao.execucaoSha256 = a.coleta.execucaoSha256 = b.reposicao.execucaoSha256; },
  ]) {
    const alteradas = structuredClone(provas);
    mudar(...alteradas.filter((p) => p.falha.run === 49162052770));
    assert.equal(registroDeReposicoesIntegro(alteradas), false, String(mudar));
  }
});

test('lote 17 bloqueia se qualquer job ou pacote do par estiver ausente ou inválido', () => {
  for (const prova of provas.filter((p) => p.falha.run === 49162052770)) {
    for (const fase of ['falha', 'reposicao', 'coleta']) {
      const { run, job } = prova[fase];
      const url = 'repos/' + REPO_OFICIAL + '/actions/runs/' + run;
      const mutacoes = [
        ({ lista }) => lista.splice(lista.findIndex((c) => c.id === job), 1),
        ({ api }) => { const r = api(url + '/jobs'); r.jobs = r.jobs.filter((j) => j.id !== job); r.total_count--; },
        ({ api }) => { api(url + '/jobs').jobs.find((j) => j.id === job).run_attempt = 2; },
      ];
      if (fase === 'falha') {
        mutacoes.push(({ api }) => { api(url + '/jobs').jobs.find((j) => j.id === job).steps[6].conclusion = 'success'; });
      } else {
        mutacoes.push(
          ({ api }) => { api(url + '/artifacts').artifacts.length = 0; },
          ({ api }) => { api(url + '/artifacts').artifacts[0].expired = true; },
          ({ api }) => { api(url + '/artifacts').artifacts[0].digest = 'outro'; },
        );
      }
      for (const mudar of mutacoes) {
        const c = cenario();
        mudar(c);
        assert.equal(consultarChecks(c.api, 'main').verde, false, prova.app + ' ' + fase + ' ' + String(mudar));
      }
    }
  }
});

test('fora do par nominal, o outro aplicativo deve permanecer verde', () => {
  const comum = provas.find((p) => p.falha.run !== 49162052770);
  assert.ok(comum);
  const { api } = cenario();
  const url = 'repos/' + REPO_OFICIAL + '/actions/runs/' + comum.falha.run + '/jobs';
  api(url).jobs.find((j) => j.id !== comum.falha.job).conclusion = 'failure';
  assert.equal(consultarChecks(api, 'main').verde, false);
});

test('Campo 17 exige falha intermediária única do Gradle vinculada ao registro original', () => {
  for (const alterar of [
    (p) => { delete p.intermediaria; },
    (p) => { p.intermediaria = null; },
    (p) => { p.intermediaria.run++; },
    (p) => { p.intermediaria.job++; },
    (p) => { p.intermediaria.lote = 16; },
    (p) => { p.intermediaria.versao = '1.0.86'; },
    (p) => { p.intermediaria.roteiro = 'outro'; },
    (p) => { p.intermediaria.operacao = 'testar-gestao'; },
    (p) => { p.intermediaria.aparelhos = 1; },
    (p) => { p.intermediaria.erro = 'falha desconhecida'; },
    (p) => { p.intermediaria.artefato = p.coleta.artefato; },
    (p) => { p.reposicao.run = p.intermediaria.run; },
    (p) => { p.coleta.job = p.intermediaria.job; },
    (p, outro) => { outro.intermediaria = p.intermediaria; },
  ]) {
    const copia = structuredClone(provas);
    alterar(copia.find((p) => p.falha.job === 151233011608), copia.find((p) => p.falha.job === 151233012009));
    assert.equal(registroDeReposicoesIntegro(copia), false, String(alterar));
  }
});

test('Campo 17 rejeita falha intermediária ausente, fora de ordem, repetida ou com acesso à AWS', () => {
  const url = 'repos/' + REPO_OFICIAL + '/actions/runs/49164636071';
  const prova = provas.find((p) => p.falha.job === 151233011608);
  for (const alterar of [
    ({ lista }) => lista.splice(lista.findIndex((c) => c.id === 151241191765), 1),
    ({ lista, meio }) => lista.push({ ...meio, id: 42 }),
    ({ meio }) => { meio.conclusion = 'success'; },
    ({ meio }) => { meio.conclusion = 'cancelled'; },
    ({ meio }) => { meio.name = 'homologacao (testar-gestao) / conferir'; },
    ({ meio, inicio }) => { meio.started_at = inicio.completed_at; },
    ({ meio, fim }) => { meio.completed_at = fim.started_at; },
    ({ api }) => { api(url).run_attempt++; },
    ({ api }) => { api(url).head_sha = 'a'.repeat(40); },
    ({ jobs }) => { jobs.jobs.push({ ...jobs.jobs[0], id: 42 }); jobs.total_count++; },
    ({ job }) => { job.steps[5].conclusion = 'success'; },
    ({ job }) => { job.steps[5].started_at = job.completed_at; },
    ...[6, 7, 8, 9].map((i) => ({ job }) => { job.steps[i].conclusion = 'success'; }),
  ]) {
    const { api, lista } = cenario();
    const jobs = api(url + '/jobs');
    const check = (fase) => lista.find((c) => c.id === prova[fase].job);
    alterar({ lista, api, jobs, job: jobs.jobs[0], inicio: check('falha'), meio: check('intermediaria'), fim: check('reposicao') });
    assert.equal(consultarChecks(api, 'main').verde, false, String(alterar));
  }
});
