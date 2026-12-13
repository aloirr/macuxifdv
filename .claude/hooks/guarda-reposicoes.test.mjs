import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { consultarChecks, REPO_OFICIAL } from './guarda-merge-lib.mjs';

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
    for (const [i, fase] of ['falha', 'reposicao', 'coleta'].entries()) {
      const { run, job, operacao, artefato } = prova[fase];
      const falha = fase === 'falha';
      const c = { ...verde(job), name: `homologacao (${operacao}) / conferir`,
        started_at: data(i * 60 - 10), completed_at: data(i * 60 + 10),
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
        number: n, name: nomes[n - 6] || 'rotina', status: 'completed', started_at: data(-1), completed_at: data(1),
        conclusion: falha && n === 6 ? 'failure' : (falha && n > 6 && n < 20) || (i === 2 && n === 6) ? 'skipped' : 'success',
      }));
      const jobs = [{ ...structuredClone(c), run_id: run, run_attempt: 1, head_branch: 'main', steps }];
      if (falha) {
        const outro = { ...verde(job + 1), run_id: run };
        lista.push(outro);
        jobs.push(outro);
      } else {
        const nome = `device-farm-${run}-1${i === 2 ? '' : '-' + prova.app}`;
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
  assert.match(consultarChecks(api, 'main').detalhe, /3 falhas pré-AWS com reposição comprovada/);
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
