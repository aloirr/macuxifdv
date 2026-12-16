// O preparo 49824553459 continua reprovado. O CI de verificação prova apenas
// os três ajustes de teste. O PR exige CI próprio, aprovação nominal e novo preparo.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ciOficial, prExato, retrato } from './recuperacao-lotes.mjs';

const REPO = 'aloirr/macuxifdv';
const API = 'repos/' + REPO;
const ID = 1440764284;
const RAMO = 'alexandre/portal-49824553459';
const BASE = 'ecffb0602b0e17a40e044bb2406b1cbd10c7ebcf';
const ARVORE_BASE = '209b638d441fa74f6bf1ebbc745c9d9e34de1b65';
const CORRECAO = 'd08c65d5a4a9b1895fc77503f181012164fde36f';
const ARVORE_CORRIGIDA = 'b906a4d8b46069dc89edd24541214b62a1ff31b2';
const RAMO_CORRIGIDO = 'verificacao/fdv-recuperacao-49824553459';
const TESTES = [
  ['apps/api/test/funcoes-sa.test.ts', 'modified', '9359c4f79aa96a4955fdacd0b3a1665a5c2334aa'],
  ['db/testes/empresa-zerar.db.test.ts', 'modified', 'b50e1c481ce3d38d3e2838b52778b01339615d2e'],
  ['tests/integracao/apoio/demo.ts', 'modified', 'beab598577068e2389421768d554251cbdb0625f'],
];
const GANCHOS = ['guarda-merge-lib.mjs', 'recuperacao-portal.mjs', 'recuperacao-portal.test.mjs', 'recuperacao-portal.json'];
const REGISTRO = 'd870eadd0250335fba749cdc1258243db1df7c69b64d42a0d37fa464dbb96920';
const COMPLETO = 49839227483;
const PREPARO = 49824553459;
const FALHAS = new Set([153516535688, 153516535823, 153516535854, 153516536248, 153522081861]);
const EXECUCOES = [
  [49810958504, 134639934274, 'push', 8],
  [PREPARO, 134677060463, 'workflow_dispatch', 18],
  [COMPLETO, 134716998354, 'workflow_dispatch', 15],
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
  if (!Array.isArray(arquivos) || arquivos.length !== GANCHOS.length + TESTES.length) return null;
  const commit = api(API + '/git/commits/' + sha);
  if (commit?.sha !== sha || commit.parents?.length !== 1 || commit.parents[0]?.sha !== BASE) return null;
  // Modos e conteúdo das três pastas devem ser idênticos aos da verificação completa.
  const raiz = pasta(api, commit.tree?.sha);
  if (diretorio(raiz, 'apps') !== '1b206da2bc7148c9afc743671e4d312dd1c97b52' ||
      diretorio(raiz, 'db') !== 'cf45bfb6c7aa33e8839ebb3011c9157cab374594' ||
      diretorio(raiz, 'tests') !== '193243a5c6a34bfdf679fb20cbea623caf9a1f9a') return null;
  const claude = pasta(api, diretorio(raiz, '.claude'));
  const hooks = pasta(api, diretorio(claude, 'hooks'));
  const esperados = [...TESTES];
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

// O registro contém os 41 jobs das três execuções. Cada linha guarda id, nome,
// resultado e o índice das etapas [número, nome, resultado]. Não há logs ou credenciais.
function conferirExecucao(api, checks, registro, [id, suite, evento, quantidade]) {
  const preparo = id === PREPARO;
  const anterior = id !== COMPLETO;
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
    a.name === 'ci-verde-completa-' + ARVORE_CORRIGIDA && a.id === 17019727141 &&
    a.digest === 'sha256:c23dd72d0f0d5fe8a0d01babea00b2becb1989717c43c29a15574ffa8f115220' && a.workflow_run?.id === COMPLETO &&
    a.workflow_run.head_sha === CORRECAO && a.workflow_run.head_branch === RAMO_CORRIGIDO &&
    a.workflow_run.repository_id === ID && a.workflow_run.head_repository_id === ID;
}

export function comprovarPortal(api, contexto, main, { listarChecks, avaliarChecks }) {
  const { pr, p, arquivos, checksPr } = contexto;
  const sha = p?.head?.sha;
  const confere = dados => prExato(dados, pr, RAMO, sha, GANCHOS.length + TESTES.length, BASE);
  if (!Number.isSafeInteger(pr) || pr <= 1549 || !/^[0-9a-f]{40}$/.test(sha) || sha === BASE || sha === CORRECAO ||
      !confere(p) || !avaliarChecks(checksPr).verde || checksPr.check_runs.some(c => c.head_sha !== sha) ||
      main.length !== 26 || main.some(c => c.head_sha !== BASE)) return false;
  const outros = main.filter(c => !FALHAS.has(c.id));
  if (main.length - outros.length !== FALHAS.size ||
      !avaliarChecks({ total_count: outros.length, check_runs: outros }).verde) return false;
  const arvore = arvoreConferida(api, sha, arquivos);
  if (!arvore || !ciOficial(api, checksPr.check_runs, sha, arvore, RAMO, pr, { base: BASE })) return false;
  const completo = listarChecks(api, CORRECAO);
  if (!avaliarChecks(completo).verde || completo.total_count !== 15) return false;
  const b = readFileSync(new URL('./recuperacao-portal.json', import.meta.url));
  if (createHash('sha256').update(b).digest('hex') !== REGISTRO) return false;
  const registro = JSON.parse(b);
  const checks = new Map([...main, ...completo.check_runs].map(c => [c.id, c]));
  if (checks.size !== main.length + completo.check_runs.length ||
      !EXECUCOES.every(execucao => conferirExecucao(api, checks, registro, execucao)) || !suiteCompleta(api)) return false;
  // Impede usar a prova se uma revisão, uma execução ou o main mudar durante as leituras.
  return confere(api(API + '/pulls/' + pr)) &&
    retrato(completo.check_runs) === retrato(listarChecks(api, CORRECAO).check_runs) &&
    retrato(checksPr.check_runs) === retrato(listarChecks(api, sha).check_runs) &&
    retrato(main) === retrato(listarChecks(api, 'main').check_runs);
}
