// Recuperação única de infraestrutura de 14/12/2026. As seis coletas entregaram
// evidências, inclusive de falhas do aplicativo. Não convertem o resultado do Android.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const REPO = 'aloirr/macuxifdv';
const ID = 1440764284;
const API = 'repos/' + REPO;
const ACOES = API + '/actions/runs/';
const BASE = '7926dc3278246d936f50d493321b4213704135fe';
const ARVORE = 'aa4ed9807aa981d77049f05c930bba8d67b985d9';
const BRANCH = 'alexandre/guardiao-recuperacao-lotes-6-8';
const ORIGEM = 'f868c1350f6309e6c7b414a048a74cc66079799b';
const RAMO_ORIGEM = 'nuvem/transferencia-lotes--engenheiro-software';
const ARVORE_ORIGEM = '579d530286f76c0efbb387c2daf32c1c3f38fb8b';
const SCRIPTS = 'e022f090cd0af2613fcb1d4eab43f54ebfbd7894';
const REGISTRO = '9027b5f82bff6cf1570425dca900d394f3e104f57fee72b1cddb27713b528157';
const FALHAS = new Set([151622263304, 151622263779, 151637302843]);
const OBRIGATORIOS = [
  'escopo (economia e pacotes afetados)', 'governança (coord, guardiões, cache do turbo, donos)',
  'estático (verificar)', 'estático (typecheck)', 'estático (build)', 'ci-ok',
];
const CORRECAO = [
  ['scripts/ci/device-farm-lotes.test.mjs', 'modified', 'cd8e94a3679f5465f5d3d36ac5d5341668d72ca6'],
  ['scripts/ci/device-farm.mjs', 'modified', '39eb95e20a0518e2b1ebd21209307520d89bd162'],
  ['scripts/ci/device-farm/transferencia.mjs', 'added', '2faf336887efbdc91b742fa4d694d179de0911ac'],
];
const GANCHOS = [
  'guarda-merge-lib.mjs', 'recuperacao-lotes.mjs', 'recuperacao-lotes.json', 'recuperacao-lotes.test.mjs',
];

function oficial(repo) {
  return repo?.id === ID && repo.full_name === REPO;
}

// O padrão continua preso ao histórico de 6 a 8. Somente o módulo de consultas
// fornece outra base, com constantes locais independentes do texto do PR.
export function prExato(p, numero, branch, sha, total, base = BASE) {
  return p?.number === numero && p.state === 'open' && p.merged === false && p.draft === false &&
    p.commits === 1 && p.changed_files === total && oficial(p.base?.repo) && oficial(p.head?.repo) &&
    p.base.ref === 'main' && p.base.sha === base && p.head.ref === branch && p.head.sha === sha;
}

function arvoreConferida(api, sha, arquivos) {
  const esperados = [...CORRECAO];
  for (const nome of GANCHOS) {
    const b = readFileSync(new URL('./' + nome, import.meta.url));
    const blob = createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex');
    esperados.push(['.claude/hooks/' + nome, nome === 'guarda-merge-lib.mjs' ? 'modified' : 'added', blob]);
  }
  if (!Array.isArray(arquivos) || arquivos.length !== esperados.length ||
      !esperados.every(([nome, status, blob]) => arquivos.some(f =>
        f?.filename === nome && f.status === status && f.sha === blob && !f.previous_filename))) return null;
  const commit = api(API + '/git/commits/' + sha);
  if (commit?.sha !== sha || commit.parents?.length !== 1 || commit.parents[0]?.sha !== BASE ||
      !/^[a-f0-9]{40}$/.test(commit.tree?.sha)) return null;
  // Inclui todos os modos e nomes no diretório que recebeu os três arquivos do #1492.
  const raiz = api(API + '/git/trees/' + commit.tree.sha);
  if (raiz?.sha !== commit.tree.sha || raiz.truncated !== false || !Array.isArray(raiz.tree)) return null;
  const itens = raiz.tree.filter(x => x?.path === 'scripts');
  return itens.length === 1 && itens[0].sha === SCRIPTS && itens[0].mode === '040000' &&
    itens[0].type === 'tree' ? raiz.sha : null;
}

function execucao(run, id, sha, arvore, branch, fluxo, arquivo, evento, resultado) {
  return run?.id === id && run.run_attempt === 1 && run.event === evento && run.workflow_id === fluxo &&
    run.path === '.github/workflows/' + arquivo && oficial(run.repository) && oficial(run.head_repository) &&
    run.head_sha === sha && run.head_branch === branch && run.head_commit?.id === sha && run.head_commit.tree_id === arvore &&
    Number.isSafeInteger(run.check_suite_id) && run.status === 'completed' && run.conclusion === resultado;
}

function confereCheck(c, run, nome, resultado) {
  return c?.app?.id === 15368 && c.check_suite?.id === run.check_suite_id && c.head_sha === run.head_sha &&
    c.name === nome && c.status === 'completed' && c.conclusion === resultado &&
    c.details_url === 'https://github.com/' + REPO + '/actions/runs/' + run.id + '/job/' + c.id;
}

export function ciOficial(api, checks, sha, arvore, branch, pr,
  { base = BASE, push = [49280008240, 151621973801, 133215427295] } = {}) {
  const finais = checks.filter(c => c.app?.id === 15368 && c.name === 'ci-ok');
  if (finais.length !== 1) return false;
  const fim = finais[0];
  const id = Number(fim.details_url?.match(/\/actions\/runs\/(\d+)\/job\/\d+$/)?.[1]);
  if (!Number.isSafeInteger(id) || id < 1) return false;
  const run = api(ACOES + id);
  if (!execucao(run, id, sha, arvore, branch, 402670961, 'ci.yml', pr ? 'pull_request' : 'push', 'success')) return false;
  if (!pr && (id !== push[0] || fim.id !== push[1] || run.check_suite_id !== push[2])) return false;
  if (pr === 1492 && (id !== 49292989710 || fim.id !== 151665777653 || run.check_suite_id !== 133250795688)) return false;
  if (pr && !run.pull_requests?.some(p => p.number === pr && p.head?.sha === sha && p.head.ref === branch &&
      p.head.repo?.id === ID && p.base?.sha === base && p.base.ref === 'main' && p.base.repo?.id === ID)) return false;
  return OBRIGATORIOS.every(nome => {
    const lista = checks.filter(c => c.name === nome && c.app?.id === 15368);
    return lista.length === 1 && confereCheck(lista[0], run, nome, 'success');
  });
}

function passos(job, registro, etapas) {
  const nomes = Object.entries(etapas);
  if (!Array.isArray(job.steps) || job.steps.length !== nomes.length) return false;
  let anterior = Date.parse(registro.inicio);
  for (const [i, [numero, nome]] of nomes.entries()) {
    const n = Number(numero);
    const s = job.steps[i];
    const pular = (n === 6 && registro.operacao === 'evidencias') || (n === 19 && registro.resultado === 'failure');
    const esperado = n === 8 ? registro.resultado : pular ? 'skipped' : 'success';
    if (s?.number !== n || s.name !== nome || s.status !== 'completed' || s.conclusion !== esperado) return false;
    const inicio = Date.parse(s.started_at), fim = Date.parse(s.completed_at);
    if (!(anterior <= inicio && inicio <= fim)) return false;
    anterior = fim;
    // Frações de segundo no log e precisão de segundos no retorno da API.
    if (n === 8 && registro.erroEm && !(inicio <= Date.parse(registro.erroEm) && Date.parse(registro.erroEm) < fim + 1000)) return false;
    if (n === 10 && !(inicio <= Date.parse(registro.criado) && Date.parse(registro.criado) < fim + 1000)) return false;
  }
  return anterior <= Date.parse(registro.fim);
}

function pacote(a, r, base) {
  const sufixo = r.operacao === 'evidencias' ? '' : '-' + r.app;
  const origem = a?.workflow_run;
  return a?.id === r.artefato && a.name === 'device-farm-' + r.run + '-1' + sufixo &&
    a.expired === false && a.digest === r.zip && a.size_in_bytes === r.tamanho && a.created_at === r.criado &&
    Date.parse(a.created_at) <= Date.now() && Date.now() < Date.parse(a.expires_at) &&
    (!r.expira || a.expires_at === r.expira) && origem?.id === r.run && origem.head_sha === base &&
    origem.head_branch === 'main' && origem.repository_id === ID && origem.head_repository_id === ID;
}

export function grupo(api, checks, registros, etapas, base = BASE, arvore = ARVORE) {
  const { run: id, suite, resultado } = registros[0];
  const url = ACOES + id;
  const run = api(url);
  if (!execucao(run, id, base, arvore, 'main', 451612087, 'device-farm.yml', 'workflow_dispatch', resultado) ||
      run.check_suite_id !== suite) return false;
  const jobs = api(url + '/jobs?per_page=100');
  const arquivos = api(url + '/artifacts?per_page=100');
  const total = registros.length;
  if (jobs?.total_count !== total || !Array.isArray(jobs.jobs) || jobs.jobs.length !== total ||
      arquivos?.total_count !== total || !Array.isArray(arquivos.artifacts) || arquivos.artifacts.length !== total) return false;
  return registros.every(r => {
    const nome = 'homologacao (' + r.operacao + ') / conferir';
    const c = checks.get(r.job);
    const j = jobs.jobs.find(x => x?.id === r.job);
    return Date.parse(run.created_at) <= Date.parse(run.run_started_at) &&
      Date.parse(run.run_started_at) <= Date.parse(r.inicio) && Date.parse(r.fim) <= Date.parse(run.updated_at) &&
      confereCheck(c, run, nome, r.resultado) && c.started_at === r.inicio && c.completed_at === r.fim &&
      j?.run_id === id && j.run_attempt === 1 && j.name === nome && j.head_sha === base && j.head_branch === 'main' &&
      j.status === 'completed' && j.conclusion === r.resultado && j.started_at === r.inicio && j.completed_at === r.fim &&
      j.check_run_url === 'https://api.github.com/' + API + '/check-runs/' + r.job &&
      passos(j, r, etapas) && arquivos.artifacts.some(a => pacote(a, r, base));
  });
}

// Os inputs e as imagens não ficam públicos. O registro local fixa os digests
// dos nove ZIPs e o vínculo conferido nos logs e nos recibos das seis coletas.
// A API de jobs não informa o lote. Não deduzir pelo título ou pelo corpo do PR.
function historico(api, main) {
  const bytes = readFileSync(new URL('./recuperacao-lotes.json', import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== REGISTRO) return false;
  const { registros, etapas } = JSON.parse(bytes);
  const checks = new Map(main.map(c => [c.id, c]));
  const consulta = registros.find(r => r.run === 49285013614);
  const posterior = registros.find(r => r.run === 49285804520);
  if (consulta.comprovadaPor !== posterior.run || consulta.execucaoSha256 !== posterior.execucaoSha256 ||
      posterior.app !== 'gestao' || posterior.lote !== 6 || consulta.fim >= posterior.inicio) return false;
  for (const app of ['campo', 'gestao']) {
    const envio = registros.find(r => r.run === 49280641437 && r.app === app);
    for (const lote of [6, 7, 8]) {
      const coleta = registros.find(r => r.app === app && r.lote === lote && r.resultado === 'success');
      if (!coleta || envio.apkSha256 !== coleta.apkSha256 || envio.fim >= coleta.inicio ||
          coleta.capturas.length !== 2 || !coleta.capturas.every(n => n > 0)) return false;
    }
  }
  for (const id of new Set(registros.map(r => r.run))) {
    if (!grupo(api, checks, registros.filter(r => r.run === id), etapas)) return false;
  }
  return true;
}

export function retrato(checks) {
  return JSON.stringify(checks.map(c => [c.id, c.name, c.app?.id, c.head_sha, c.status, c.conclusion,
    c.started_at, c.completed_at, c.check_suite?.id, c.details_url]));
}

export function comprovarLotes(api, contexto, main, { listarChecks, avaliarChecks }) {
  const { pr, p, arquivos, checksPr } = contexto;
  const sha = p?.head?.sha;
  const total = CORRECAO.length + GANCHOS.length;
  if (!Number.isSafeInteger(pr) || pr <= 1492 || !/^[a-f0-9]{40}$/.test(sha) || sha === BASE || sha === ORIGEM ||
      !prExato(p, pr, BRANCH, sha, total) || main[0]?.head_sha !== BASE || !avaliarChecks(checksPr).verde) return false;
  const demais = main.filter(c => !FALHAS.has(c.id));
  if (main.length - demais.length !== FALHAS.size ||
      !avaliarChecks({ total_count: demais.length, check_runs: demais }).verde) return false;
  const arvore = arvoreConferida(api, sha, arquivos);
  if (!arvore || !ciOficial(api, checksPr.check_runs, sha, arvore, BRANCH, pr) ||
      !ciOficial(api, demais, BASE, ARVORE, 'main')) return false;
  const original = () => prExato(api(API + '/pulls/1492'), 1492, RAMO_ORIGEM, ORIGEM, CORRECAO.length);
  const origem = listarChecks(api, ORIGEM);
  if (!original() || !avaliarChecks(origem).verde ||
      !ciOficial(api, origem.check_runs, ORIGEM, ARVORE_ORIGEM, RAMO_ORIGEM, 1492) || !historico(api, main)) return false;

  // Uma nova falha, um push ou um fechamento durante a leitura invalida a prova.
  return original() && prExato(api(API + '/pulls/' + pr), pr, BRANCH, sha, total) &&
    retrato(origem.check_runs) === retrato(listarChecks(api, ORIGEM).check_runs) &&
    retrato(checksPr.check_runs) === retrato(listarChecks(api, sha).check_runs) &&
    retrato(main) === retrato(listarChecks(api, 'main').check_runs);
}
