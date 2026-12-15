// Prova exclusiva do PR de governança da coleta v1.0.88 sobre o main 49c73818.
// Comprova as 164 consultas antecipadas de evidências (Execução ainda não concluída.)
// e as 43 coletas verdes concluídas + 4 agendamentos verdes no mesmo commit, sem apagar histórico.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ciOficial, prExato, retrato } from './recuperacao-lotes.mjs';

const REPO = 'aloirr/macuxifdv';
const ID = 1440764284;
const API = 'repos/' + REPO;
const BASE = '49c7381840e22cc710be5cde0bf3f4963ef5a392';
const ARVORE = 'd85c47a5ca52b11b96fc8b1a917837f1ff160520';
const RAMO = 'alexandre/coleta-1088';
const CI = { base: BASE, push: [49398102542, 152041296408, 133537479108] };
const REGISTRO = '171bb08388001bc96f4fe4a4fae681db43de6b7d3ee2487856c69ce3d1e8157d';
const ARVORE_SCRIPTS = 'd842e13e1cca4df447a093bdf7139c2474e037dc';
const GANCHOS = [
  'guarda-merge-lib.mjs',
  'recuperacao-coleta-1088.mjs',
  'recuperacao-coleta-1088.json',
  'recuperacao-coleta-1088.test.mjs',
];
const SCRIPTS = [
  ['scripts/ci/device-farm.mjs', 'modified', '171281e69f943542e77311ce38028b2f95e0d7f9'],
  ['scripts/ci/device-farm.test.mjs', 'modified', '889f36795390b5bff2a0ca78fad13264917c6dc4'],
];

function pasta(api, sha) {
  if (!/^[a-f0-9]{40}$/.test(sha)) return null;
  const r = api(API + '/git/trees/' + sha);
  if (r?.truncated !== false || r.sha !== sha || !Array.isArray(r.tree)) return null;
  const mapa = new Map(r.tree.map(f => [f.path, f]));
  return mapa.size === r.tree.length ? mapa : null;
}

function diretorio(pai, nome) {
  const d = pai?.get(nome);
  return d?.mode === '040000' && d.type === 'tree' ? d.sha : null;
}

function conferirArvore(api, sha, arquivos) {
  if (!Array.isArray(arquivos) || arquivos.length !== GANCHOS.length + SCRIPTS.length) return null;
  const commit = api(API + '/git/commits/' + sha);
  if (commit?.sha !== sha || commit.parents?.length !== 1 || commit.parents[0]?.sha !== BASE) return null;
  const raiz = pasta(api, commit.tree?.sha);
  if (diretorio(raiz, 'scripts') !== ARVORE_SCRIPTS) return null;
  const claude = pasta(api, diretorio(raiz, '.claude'));
  const hooks = pasta(api, diretorio(claude, 'hooks'));
  const esperados = [...SCRIPTS];
  for (const nome of GANCHOS) {
    const b = readFileSync(new URL('./' + nome, import.meta.url));
    const id = createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex');
    const f = hooks?.get(nome);
    if (f?.mode !== '100644' || f.type !== 'blob' || f.sha !== id) return null;
    esperados.push(['.claude/hooks/' + nome, nome.startsWith('recuperacao-coleta-1088.') ? 'added' : 'modified', id]);
  }
  return esperados.every(([nome, status, id]) => arquivos.some(f => f?.filename === nome && f.status === status &&
    f.sha === id && !f.previous_filename)) ? commit.tree.sha : null;
}

function listarRunsDeviceFarm(api) {
  const url = API + '/actions/workflows/device-farm.yml/runs?head_sha=' + BASE + '&per_page=100';
  const primeira = api(url);
  const total = primeira?.total_count;
  if (!Number.isSafeInteger(total) || total < 1 || total > 1000) return null;
  const mapa = new Map();
  for (let pagina = 1; pagina === 1 || mapa.size < total; pagina++) {
    const parte = pagina === 1 ? primeira : api(url + '&page=' + pagina);
    if (parte?.total_count !== total || !Array.isArray(parte.workflow_runs) ||
        parte.workflow_runs.length !== Math.min(100, total - mapa.size)) return null;
    for (const run of parte.workflow_runs) {
      if (!Number.isSafeInteger(run?.id) || mapa.has(run.id)) return null;
      mapa.set(run.id, run);
    }
  }
  return mapa;
}

function runConfere(run, r, resultado) {
  return run?.id === r.run && run.workflow_id === 451612087 &&
    run.path === '.github/workflows/device-farm.yml' && run.event === 'workflow_dispatch' &&
    run.repository?.id === ID && run.repository?.full_name === REPO &&
    run.head_repository?.id === ID && run.head_repository?.full_name === REPO &&
    run.head_sha === BASE && run.head_branch === 'main' &&
    run.head_commit?.id === BASE && run.head_commit?.tree_id === ARVORE &&
    run.run_attempt === 1 && run.check_suite_id === r.suite &&
    run.status === 'completed' && run.conclusion === resultado;
}

function checkConfere(c, r, nome, resultado) {
  return c?.app?.id === 15368 && c.head_sha === BASE && c.name === nome &&
    c.status === 'completed' && c.conclusion === resultado &&
    c.check_suite?.id === r.suite && c.started_at === r.inicio && c.completed_at === r.fim &&
    c.details_url === 'https://github.com/' + REPO + '/actions/runs/' + r.run + '/job/' + r.job;
}

export function lerRegistroColeta1088() {
  const bytes = readFileSync(new URL('./recuperacao-coleta-1088.json', import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== REGISTRO) return null;
  const d = JSON.parse(bytes);
  if (d?.base !== BASE || d.arvore !== ARVORE || d.versao !== '1.0.88') return null;
  if (!Array.isArray(d.agendamentos) || d.agendamentos.length !== 4 ||
      !Array.isArray(d.coletasVerdes) || d.coletasVerdes.length !== 43 ||
      !Array.isArray(d.consultasAntecipadas) || d.consultasAntecipadas.length !== 164) return null;
  return d;
}

export function comprovarColeta1088(api, contexto, main, { listarChecks, avaliarChecks }) {
  const { pr, p, arquivos, checksPr } = contexto;
  const sha = p?.head?.sha;
  const total = GANCHOS.length + SCRIPTS.length;
  if (!Number.isSafeInteger(pr) || pr <= 1508 || !/^[a-f0-9]{40}$/.test(sha) || sha === BASE ||
      !prExato(p, pr, RAMO, sha, total, BASE) || !avaliarChecks(checksPr).verde ||
      main.some(c => c.head_sha !== BASE)) return false;

  const registro = lerRegistroColeta1088();
  if (!registro) return false;
  const { agendamentos, coletasVerdes, consultasAntecipadas } = registro;
  const checks = new Map(main.map(c => [c.id, c]));
  if (checks.size !== main.length) return false;

  const falhasIds = new Set(consultasAntecipadas.map(r => r.job));
  const todosIds = new Set([
    ...agendamentos.map(r => r.job),
    ...coletasVerdes.map(r => r.job),
    ...falhasIds,
  ]);
  if (falhasIds.size !== 164 || todosIds.size !== 211) return false;

  const outros = main.filter(c => !falhasIds.has(c.id));
  if (main.length - outros.length !== falhasIds.size ||
      !avaliarChecks({ total_count: outros.length, check_runs: outros }).verde) return false;

  const arvore = conferirArvore(api, sha, arquivos);
  if (!arvore || !ciOficial(api, checksPr.check_runs, sha, arvore, RAMO, pr, CI) ||
      !ciOficial(api, outros, BASE, ARVORE, 'main', null, CI)) return false;

  const runsDf = listarRunsDeviceFarm(api);
  if (!runsDf) return false;

  const inicioMin = Math.min(...agendamentos.map(r => Date.parse(r.inicio)));
  const fimMax = Math.max(...coletasVerdes.map(r => Date.parse(r.fim)));
  if (!Number.isFinite(inicioMin) || !Number.isFinite(fimMax) || inicioMin >= fimMax) return false;

  const agendamentosOk = agendamentos.every(r =>
    ['testar-campo', 'testar-gestao'].includes(r.operacao) &&
    checkConfere(checks.get(r.job), r, 'homologacao (' + r.operacao + ') / conferir', 'success') &&
    runConfere(runsDf.get(r.run), r, 'success'));
  const coletasOk = coletasVerdes.every(r =>
    checkConfere(checks.get(r.job), r, 'homologacao (evidencias) / conferir', 'success') &&
    runConfere(runsDf.get(r.run), r, 'success'));
  const antecipadasOk = consultasAntecipadas.every(r =>
    Date.parse(r.inicio) >= inicioMin && Date.parse(r.fim) <= fimMax &&
    checkConfere(checks.get(r.job), r, 'homologacao (evidencias) / conferir', 'failure') &&
    runConfere(runsDf.get(r.run), r, 'failure'));
  if (!agendamentosOk || !coletasOk || !antecipadasOk) return false;

  return prExato(api(API + '/pulls/' + pr), pr, RAMO, sha, total, BASE) &&
    retrato(checksPr.check_runs) === retrato(listarChecks(api, sha).check_runs) &&
    retrato(main) === retrato(listarChecks(api, 'main').check_runs);
}
