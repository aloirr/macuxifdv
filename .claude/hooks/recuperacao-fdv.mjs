// Prova nominal de 14/12/2026. Nunca concede verde ao main de forma geral.
// Somente a integração indivisível dos dez testes de #1486, #1487 e #1488 e deste
// Guardião pode usar a prova. Sem troca de SHA, de lote ou de disparo por similaridade.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { provaGestao } from './recuperacao-gestao.mjs';

const REPO = 'aloirr/macuxifdv';
const API = 'repos/' + REPO;
const BASE = '8ab3ff91b0721714678b9fc1334217215c947898';
const BRANCH = 'alexandre/guardiao-prova-fdv-1486-1488';
const ENSAIO = '7b5fc189357859b40b963ed371653c77026d50b1';
const ARVORE = '693f0c293e2bea369c9db2ca52e4166c7c51172c';
const VERIFICACAO = 'verificacao/fdv-1486-1488-8ab3ff91';
const RUN_CI = 49274673570;
const ID_COMPROVANTE = 16744414331;
const DIGEST_COMPROVANTE = 'sha256:b7329d353d19562a9ce8ba70a9011847acd2d3ae5aea307919fdd807dc9ce4fe';
const RUN_SUITE = 49246953219;
const JOB_GESTAO = 151516831631;
const FINAL = 'todos os jobs como o escopo pediu';
const ESC = 'escopo (economia e pacotes afetados)';
const GOV = 'governança (coord, guardiões, cache do turbo, donos)';
const CI = '.github/workflows/ci.yml';
const BANCO = 'testes do @macuxi/db sem superusuário';
const INTEGRACAO = 'testes de tests/';
const PREFIXO = 'suíte completa no SHA da versão / ';
const FALHAS = new Map([
  [151507676188, ['testes de integração (tests/, 1/3)', INTEGRACAO]],
  [151507676069, ['testes de integração (tests/, 2/3)', INTEGRACAO]],
  [151507676125, ['testes de integração (tests/, 3/3)', INTEGRACAO]],
  [151507676199, ['testes dos pacotes (1/6)', BANCO]],
  [151507676359, ['testes dos pacotes (2/6)', 'testes']],
  [151507676205, ['testes dos pacotes (5/6)', 'testes']],
  [151510476497, ['ci-ok', FINAL]],
]);
const EXIGIDOS = new Map([
  [ESC, [5]], [GOV, [6, 7, 8, 9]], ['estático (verificar)', [4, 5, 6]],
  ['estático (typecheck)', [7]], ['estático (build)', [10, 12, 13]], ['ci-ok', [2, 3, 4]],
  ...Array.from({ length: 6 }, (_, i) => ['testes dos pacotes (' + (i + 1) + '/6)', i === 0 ? [7, 8] : [6]]),
  ...Array.from({ length: 3 }, (_, i) => ['testes de integração (tests/, ' + (i + 1) + '/3)', [5]]),
]);

const GANCHOS = [
  'guarda-merge-lib.mjs', 'recuperacao-fdv.mjs', 'recuperacao-fdv.test.mjs',
  'recuperacao-gestao.mjs',
];
// git ls-tree do ensaio. A igualdade dos subdiretórios inclui modos, nomes e conteúdo.
const DIRETORIOS = {
  db: 'b958d06e1f22cf84534e52aac2a2ceca96ea2076',
  modules: 'eee0d755f605ca13f4944d4388793c26db4acd34',
  tests: 'aa61f6751d34571c71221af6efae0d796a67d608',
};

function proprio(repo) {
  return repo?.id === 1440764284 && repo.full_name === REPO;
}

function candidato(p) {
  return Number.isSafeInteger(p?.number) && p.number > 0 && p.state === 'open' && p.merged === false &&
    p.draft === false && p.commits === 1 && p.changed_files === 10 + GANCHOS.length &&
    proprio(p.base?.repo) && proprio(p.head?.repo) && p.base.ref === 'main' && p.base.sha === BASE &&
    p.head.ref === BRANCH && /^[a-f0-9]{40}$/.test(p.head.sha) && p.head.sha !== BASE;
}

function arquivosConferem(api, p, arquivos) {
  if (arquivos.length !== p.changed_files || new Set(arquivos.map(f => f.filename)).size !== arquivos.length ||
      arquivos.some(f => f.previous_filename || !/^[a-f0-9]{40}$/.test(f.sha))) return false;
  for (const nome of GANCHOS) {
    const item = arquivos.find(f => f.filename === '.claude/hooks/' + nome);
    if (item?.status !== (nome === 'guarda-merge-lib.mjs' ? 'modified' : 'added')) return false;
    // O Guardião que decide tem de ser exatamente o que foi submetido à aprovação.
    const b = readFileSync(new URL('./' + nome, import.meta.url));
    const blob = createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex');
    if (item.sha !== blob) return false;
  }
  const testes = arquivos.filter(f => f.status === 'modified' && /^(db|modules|tests)\//.test(f.filename));
  if (testes.length !== 10 || testes.some(f => !f.filename.endsWith('.test.ts'))) return false;
  const ids = testes.map(f => [f.filename, f.sha]).sort();
  if (createHash('sha256').update(JSON.stringify(ids)).digest('hex') !==
      'da6c0525f465f08e5547bdf72f799145fb426580414bf5bb58861bbb47ebbf8e') return false;
  const commit = api(API + '/git/commits/' + p.head.sha);
  if (commit?.sha !== p.head.sha || commit.parents?.length !== 1 || commit.parents[0].sha !== BASE ||
      !/^[0-9a-f]{40}$/.test(commit.tree?.sha)) return false;
  const raiz = api(API + '/git/trees/' + commit.tree.sha);
  return raiz?.sha === commit.tree.sha && raiz.truncated === false && Array.isArray(raiz.tree) &&
    Object.entries(DIRETORIOS).every(([nome, hash]) => {
      const itens = raiz.tree.filter(i => i.path === nome);
      return itens.length === 1 && itens[0].type === 'tree' && itens[0].mode === '040000' && itens[0].sha === hash;
    });
}

function checkOficial(c, id, nome, run, suite, sha, conclusao) {
  return c?.id === id && c.name === nome && c.check_suite?.id === suite && c.app?.id === 15368 &&
    c.status === 'completed' && c.head_sha === sha && c.conclusion === conclusao &&
    c.details_url === 'https://github.com/' + REPO + '/actions/runs/' + run + '/job/' + id;
}

function origem(run, id, workflow, caminho, ref, sha, evento, conclusao) {
  return run?.id === id && run.workflow_id === workflow && run.path === caminho &&
    proprio(run.repository) && proprio(run.head_repository) && run.head_branch === ref &&
    run.head_sha === sha && run.status === 'completed' && run.conclusion === conclusao &&
    run.event === evento && run.run_attempt === 1 && Number.isSafeInteger(run.check_suite_id);
}

function ciDoPr(api, p, checks) {
  const jobs = checks.filter(c => c.name === 'ci-ok' && c.app?.id === 15368);
  const id = Number(jobs[0]?.details_url?.match(/\/actions\/runs\/(\d+)\/job\/\d+$/)?.[1]);
  if (jobs.length !== 1 || !Number.isSafeInteger(id)) return false;
  const run = api(API + '/actions/runs/' + id);
  if (!origem(run, id, 402670961, CI, BRANCH, p.head.sha, 'pull_request', 'success') ||
      !run.pull_requests?.some(r => r.number === p.number && r.head?.sha === p.head.sha && r.base?.sha === BASE)) return false;
  return ['ci-ok', ESC, GOV, 'estático (verificar)', 'estático (typecheck)', 'estático (build)'].every(nome =>
    checks.some(c => checkOficial(c, c.id, nome, id, run.check_suite_id, p.head.sha, 'success')));
}

// A versão anterior falhou na suíte, não na criação do pacote. Só os sete
// resultados nominais da suíte e o job do Gestão são passíveis de reposição.
function suiteOriginal(api, checks) {
  const url = API + '/actions/runs/' + RUN_SUITE;
  const r = api(url);
  if (!origem(r, RUN_SUITE, 418465669, '.github/workflows/producao-liberar.yml', 'main', BASE,
        'workflow_dispatch', 'failure') || r.check_suite_id !== 133127251962 ||
      r.head_commit?.tree_id !== '2340afe9661537e18b5c112153b5bc5dbd772297') return false;
  const lista = api(url + '/jobs?per_page=100');
  if (lista?.total_count !== 18 || !Array.isArray(lista.jobs) || lista.jobs.length !== 18 ||
      new Set(lista.jobs.map(j => j.id)).size !== 18) return false;
  for (const [id, [nome, etapa]] of FALHAS) {
    const job = lista.jobs.find(j => j.id === id);
    if (!checkOficial(checks.get(id), id, PREFIXO + nome, RUN_SUITE, r.check_suite_id, BASE, 'failure') ||
        !jobConfere(job, r, PREFIXO + nome, 'failure') ||
        job.steps.filter(s => s.conclusion === 'failure').length !== 1 ||
        !job.steps.some(s => s.name === etapa && s.conclusion === 'failure')) return false;
  }
  return lista.jobs.every(j => FALHAS.has(j.id) ||
    (jobConfere(j, r, j.name, j.id === 151510531765 ? 'skipped' : 'success') &&
      checkOficial(checks.get(j.id), j.id, j.name, RUN_SUITE, r.check_suite_id, BASE, j.conclusion)));
}

function jobConfere(j, run, nome, resultado) {
  return j?.name === nome && j.run_id === run.id && j.run_attempt === 1 && j.head_sha === run.head_sha &&
    j.head_branch === run.head_branch && j.status === 'completed' && j.conclusion === resultado &&
    j.check_run_url === 'https://api.github.com/' + API + '/check-runs/' + j.id &&
    Array.isArray(j.steps) && j.steps.every(s => s.status === 'completed');
}

// A API do GitHub não expõe os inputs da execução. Pinagem da execução única,
// do seu commit e do comprovante emitido exclusivamente pela matriz completa.
// Os logs de escopo de 151601613237 registram COMPLETO=true e TURBO_FORCE=true.
function suiteConjunta(api, checks) {
  const url = API + '/actions/runs/' + RUN_CI;
  const r = api(url);
  if (!origem(r, RUN_CI, 402670961, CI, VERIFICACAO, ENSAIO, 'workflow_dispatch', 'success') ||
      r.check_suite_id !== 133201033282 || r.head_commit?.id !== ENSAIO || r.head_commit.tree_id !== ARVORE ||
      r.actor?.id !== 29822524 || r.triggering_actor?.id !== 29822524) return false;
  const lista = api(url + '/jobs?per_page=100');
  if (lista?.total_count !== EXIGIDOS.size || !Array.isArray(lista.jobs) || lista.jobs.length !== EXIGIDOS.size ||
      new Set(lista.jobs.map(j => j.id)).size !== EXIGIDOS.size) return false;
  for (const [nome, numeros] of EXIGIDOS) {
    const j = lista.jobs.find(t => t.name === nome);
    if (!jobConfere(j, r, nome, 'success') ||
        !checkOficial(checks.get(j.id), j.id, nome, RUN_CI, r.check_suite_id, ENSAIO, 'success') ||
        !numeros.every(n => j.steps.some(s => s.number === n && s.conclusion === 'success')) ||
        j.steps.some(s => !['success', 'skipped'].includes(s.conclusion)) ||
        new Set(j.steps.map(s => s.number)).size !== j.steps.length) return false;
    const anterior = [...FALHAS.values()].find(([grupo]) => grupo === nome);
    if (anterior && !j.steps.some(s => s.name === anterior[1] && s.conclusion === 'success')) return false;
  }
  const arquivos = api(url + '/artifacts');
  const a = arquivos?.artifacts?.[0];
  return arquivos?.total_count === 1 && arquivos.artifacts?.length === 1 && a?.expired === false &&
    a.name === 'ci-verde-completa-' + ARVORE && a.id === ID_COMPROVANTE && a.digest === DIGEST_COMPROVANTE &&
    a.workflow_run?.id === RUN_CI && a.workflow_run.head_sha === ENSAIO && a.workflow_run.head_branch === VERIFICACAO &&
    a.workflow_run.repository_id === 1440764284 && a.workflow_run.head_repository_id === 1440764284;
}

function retrato(lista) {
  return JSON.stringify(lista.map(c => [c.id, c.name, c.app?.id, c.head_sha, c.status, c.conclusion,
    c.started_at, c.completed_at, c.check_suite?.id, c.details_url]));
}

// O resultado não se aplica a outro PR nem ao próximo SHA do main. Qualquer
// erro de leitura propaga para o bloqueio normal de consultarPrRest.
export function recuperacaoComprovada(api, contexto, main, { listarChecks, avaliarChecks, etapasConferem }) {
  const { pr, p, arquivos, checksPr } = contexto;
  if (!candidato(p) || pr !== p.number || main[0]?.head_sha !== BASE) return false;
  const checks = new Map(main.map(c => [c.id, c]));
  const demais = main.filter(c => !FALHAS.has(c.id) && c.id !== JOB_GESTAO);
  if (checks.size !== main.length || main.length - demais.length !== 8 ||
      !avaliarChecks({ total_count: demais.length, check_runs: demais }).verde ||
      !checkOficial(checks.get(151349233203), 151349233203, 'ci-ok', 49198104718, 132999293039, BASE, 'success') ||
      !avaliarChecks(checksPr).verde || !arquivosConferem(api, p, arquivos) || !ciDoPr(api, p, checksPr.check_runs)) return false;
  const ensaio = listarChecks(api, ENSAIO);
  if (!avaliarChecks(ensaio).verde || !suiteOriginal(api, checks) ||
      !suiteConjunta(api, new Map(ensaio.check_runs.map(c => [c.id, c]))) ||
      !provaGestao(api, checks, etapasConferem)) return false;
  // Falha fechada se base, candidato ou evidências mudaram durante as consultas.
  const depois = api(API + '/pulls/' + pr);
  return candidato(depois) && depois.number === pr && depois.head.sha === p.head.sha &&
    retrato(ensaio.check_runs) === retrato(listarChecks(api, ENSAIO).check_runs) &&
    retrato(checksPr.check_runs) === retrato(listarChecks(api, p.head.sha).check_runs) &&
    retrato(main) === retrato(listarChecks(api, 'main').check_runs);
}
