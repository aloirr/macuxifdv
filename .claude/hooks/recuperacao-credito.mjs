// Uso único na correção do teste de crédito do PR #1524. A falha permanece
// no histórico e não vale como êxito do preparo. A versão exige novo preparo.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ciOficial, prExato, retrato } from './recuperacao-lotes.mjs';

const REPO = 'aloirr/macuxifdv';
const API = 'repos/' + REPO;
const ID = 1440764284;
const RAMO = 'alexandre/credito-49470012618';
const BASE = '6ef293229b6348b2d337aa43807de382dfdc3630';
const ARVORE_BASE = '7d16da69c0cbd4c0125a0d75e620da1cc1928626';
const CORRECAO = 'fc11d0e7943ce95938108d62ab28a1528a1aa210';
const ARVORE_CORRIGIDA = '298b89c68620f4bbf2d8149f532e2c9af6183e05';
const RAMO_CORRIGIDO = 'nuvem/credito-ia--modulo-vendedor';
const TESTE = ['modules/vendedor/api/pedido.db.test.ts', 'modified', '4c9a61593a75a2d7a1419d987fc9666a4785d6c7'];
const GANCHOS = ['guarda-merge-lib.mjs', 'recuperacao-credito.mjs', 'recuperacao-credito.test.mjs', 'recuperacao-credito.json'];
const REGISTRO = '30faf56fd72f22fae536c0cdbf3252a5267fb3b9006acef7e34e7bb59ab9061d';
const COMPLETO = 49473476274;
const PREPARO = 49470012618;
const FALHAS = new Set([152288009662, 152291137270]);
const EXECUCOES = [
  [49467504269, 133719675396, 'push', 6],
  [PREPARO, 133726363355, 'workflow_dispatch', 18],
  [49473446894, 133735470816, 'pull_request', 8],
  [COMPLETO, 133735546160, 'workflow_dispatch', 15],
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

function arvoreConferida(api, sha, arquivos) {
  if (!Array.isArray(arquivos) || arquivos.length !== GANCHOS.length + 1) return null;
  const commit = api(API + '/git/commits/' + sha);
  if (commit?.sha !== sha || commit.parents?.length !== 1 || commit.parents[0]?.sha !== BASE) return null;
  // Mesma subárvore do PR #1524, incluindo nomes e permissões. Nenhum outro módulo muda.
  const raiz = pasta(api, commit.tree?.sha);
  if (diretorio(raiz, 'modules') !== 'b011be210a6e01241a3d65b7289747fd412400a2') return null;
  const claude = pasta(api, diretorio(raiz, '.claude'));
  const hooks = pasta(api, diretorio(claude, 'hooks'));
  const esperados = [TESTE];
  for (const nome of GANCHOS) {
    const b = readFileSync(new URL('./' + nome, import.meta.url));
    const id = createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex');
    const f = hooks?.get(nome);
    if (f?.mode !== '100644' || f.type !== 'blob' || f.sha !== id) return null;
    esperados.push(['.claude/hooks/' + nome, nome === 'guarda-merge-lib.mjs' ? 'modified' : 'added', id]);
  }
  return esperados.every(([nome, status, id]) => arquivos.some(f => f?.filename === nome && f.status === status &&
    f.sha === id && !f.previous_filename)) ? commit.tree.sha : null;
}

function oficial(repo) {
  return repo?.id === ID && repo.full_name === REPO;
}

// O registro contém os 47 jobs dos quatro runs. Cada linha guarda id, nome,
// resultado e o índice das etapas [número, nome, resultado]. Não há logs ou credenciais.
function conferirExecucao(api, checks, registro, [id, suite, evento, quantidade]) {
  const preparo = id === PREPARO;
  const anterior = preparo || evento === 'push';
  const sha = anterior ? BASE : CORRECAO;
  const branch = anterior ? 'main' : RAMO_CORRIGIDO;
  const url = API + '/actions/runs/' + id;
  const r = api(url);
  if (r?.id !== id || r.check_suite_id !== suite || r.event !== evento || r.run_attempt !== 1 ||
      r.workflow_id !== (preparo ? 418465669 : 402670961) ||
      r.path !== '.github/workflows/' + (preparo ? 'producao-liberar.yml' : 'ci.yml') ||
      !oficial(r.repository) || !oficial(r.head_repository) ||
      r.head_sha !== sha || r.head_branch !== branch || r.head_commit?.id !== sha ||
      r.head_commit.tree_id !== (anterior ? ARVORE_BASE : ARVORE_CORRIGIDA) ||
      r.actor?.id !== 29822524 || r.triggering_actor?.id !== 29822524 ||
      r.status !== 'completed' || r.conclusion !== (preparo ? 'failure' : 'success')) return false;
  const lista = api(url + '/jobs?per_page=100');
  const esperados = registro.execucoes[id];
  if (lista?.total_count !== quantidade || !Array.isArray(lista.jobs) ||
      lista.jobs.length !== quantidade || esperados.length !== quantidade) return false;
  const jobs = new Map(lista.jobs.map(j => [j.id, j]));
  return jobs.size === quantidade && esperados.every(([numero, nome, resultado, roteiro]) => {
    const j = jobs.get(numero);
    const c = checks.get(numero);
    if (j?.name !== nome || j.run_id !== id || j.head_sha !== sha || j.head_branch !== branch ||
        j.run_attempt !== 1 || j.status !== 'completed' || j.conclusion !== resultado ||
        j.check_run_url !== 'https://api.github.com/' + API + '/check-runs/' + numero ||
        c?.name !== nome || c.head_sha !== sha || c.app?.id !== 15368 || c.check_suite?.id !== suite ||
        c.status !== 'completed' || c.conclusion !== resultado ||
        c.details_url !== 'https://github.com/' + REPO + '/actions/runs/' + id + '/job/' + numero ||
        !c.started_at || !c.completed_at || c.started_at !== j.started_at || c.completed_at !== j.completed_at ||
        !Array.isArray(j.steps) || j.steps.some(s => s.status !== 'completed')) return false;
    const etapas = j.steps.map(s => [s.number, s.name, s.conclusion]);
    return JSON.stringify(etapas) === JSON.stringify(registro.etapas[roteiro]);
  });
}

function suiteCompleta(api) {
  const lista = api(API + '/actions/runs/' + COMPLETO + '/artifacts');
  const a = lista?.artifacts?.[0];
  return lista?.total_count === 1 && lista.artifacts?.length === 1 && a?.expired === false &&
    a.name === 'ci-verde-completa-' + ARVORE_CORRIGIDA && a.id === 16848213502 &&
    a.digest === 'sha256:221989768a729ab1358ec165ed7b211ef78cb2ca0b122db3815be426868f5b76' && a.workflow_run?.id === COMPLETO &&
    a.workflow_run.head_sha === CORRECAO && a.workflow_run.head_branch === RAMO_CORRIGIDO &&
    a.workflow_run.repository_id === ID && a.workflow_run.head_repository_id === ID;
}

export function comprovarCredito(api, contexto, main, { listarChecks, avaliarChecks }) {
  const { pr, p, arquivos, checksPr } = contexto;
  const sha = p?.head?.sha;
  const confere = dados => prExato(dados, pr, RAMO, sha, GANCHOS.length + 1, BASE);
  const original = () => prExato(api(API + '/pulls/1524'), 1524, RAMO_CORRIGIDO, CORRECAO, 1, BASE);
  if (!Number.isSafeInteger(pr) || pr <= 1524 || !/^[0-9a-f]{40}$/.test(sha) || sha === BASE || sha === CORRECAO ||
      !confere(p) || !avaliarChecks(checksPr).verde || main.some(c => c.head_sha !== BASE)) return false;
  const outros = main.filter(c => !FALHAS.has(c.id));
  if (main.length - outros.length !== FALHAS.size ||
      !avaliarChecks({ total_count: outros.length, check_runs: outros }).verde) return false;
  const arvore = arvoreConferida(api, sha, arquivos);
  if (!arvore || !ciOficial(api, checksPr.check_runs, sha, arvore, RAMO, pr, { base: BASE }) || !original()) return false;
  const anterior = listarChecks(api, CORRECAO);
  if (!avaliarChecks(anterior).verde) return false;
  // O mesmo SHA tem dois ci-ok. O CI do PR e a matriz completa são provas distintas.
  const doPr = anterior.check_runs.filter(c => c.check_suite?.id === 133735470816);
  if (!ciOficial(api, doPr, CORRECAO, ARVORE_CORRIGIDA, RAMO_CORRIGIDO, 1524, { base: BASE })) return false;
  const b = readFileSync(new URL('./recuperacao-credito.json', import.meta.url));
  if (createHash('sha256').update(b).digest('hex') !== REGISTRO) return false;
  const registro = JSON.parse(b);
  const checks = new Map([...main, ...anterior.check_runs].map(c => [c.id, c]));
  if (checks.size !== main.length + anterior.check_runs.length ||
      !EXECUCOES.every(execucao => conferirExecucao(api, checks, registro, execucao)) || !suiteCompleta(api)) return false;
  // Impede usar a prova se uma revisão, uma execução ou o main mudar durante as leituras.
  return original() && confere(api(API + '/pulls/' + pr)) &&
    retrato(anterior.check_runs) === retrato(listarChecks(api, CORRECAO).check_runs) &&
    retrato(checksPr.check_runs) === retrato(listarChecks(api, sha).check_runs) &&
    retrato(main) === retrato(listarChecks(api, 'main').check_runs);
}
