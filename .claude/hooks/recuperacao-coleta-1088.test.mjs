import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { consultarChecks } from './guarda-merge-lib.mjs';
import { lerRegistroColeta1088 } from './recuperacao-coleta-1088.mjs';

const REPO = 'aloirr/macuxifdv';
const ID = 1440764284;
const API = 'repos/' + REPO;
const BASE = '49c7381840e22cc710be5cde0bf3f4963ef5a392';
const ARVORE = 'd85c47a5ca52b11b96fc8b1a917837f1ff160520';
const HEAD = '1111111111111111111111111111111111111111';
const ARVORE_PR = '2222222222222222222222222222222222222222';
const ARVORE_CLAUDE = '3333333333333333333333333333333333333333';
const ARVORE_HOOKS = '4444444444444444444444444444444444444444';
const ARVORE_SCRIPTS = 'd842e13e1cca4df447a093bdf7139c2474e037dc';
const RAMO = 'alexandre/coleta-1088';
const PR = 1509;
const OBRIGATORIOS = [
  'escopo (economia e pacotes afetados)',
  'governança (coord, guardiões, cache do turbo, donos)',
  'estático (verificar)',
  'estático (typecheck)',
  'estático (build)',
  'ci-ok',
];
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

function blobLocal(nome) {
  const b = readFileSync(new URL('./' + nome, import.meta.url));
  return createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex');
}

function cenario() {
  const reg = lerRegistroColeta1088();
  assert.ok(reg, 'registro local precisa ser íntegro');

  const check = (id, name, sha, runId, suiteId, conclusion, startedAt = '2026-12-14T22:00:00Z', completedAt = '2026-12-14T22:05:00Z') => ({
    id,
    name,
    head_sha: sha,
    status: 'completed',
    conclusion,
    started_at: startedAt,
    completed_at: completedAt,
    app: { id: 15368 },
    check_suite: { id: suiteId },
    details_url: `https://github.com/${REPO}/actions/runs/${runId}/job/${id}`,
  });

  const mainChecks = [
    ...OBRIGATORIOS.map((nome, i) => check(
      nome === 'ci-ok' ? 152041296408 : 152041296000 + i,
      nome,
      BASE,
      49398102542,
      133537479108,
      'success',
    )),
    ...reg.agendamentos.map(r => check(r.job, `homologacao (${r.operacao}) / conferir`, BASE, r.run, r.suite, 'success', r.inicio, r.fim)),
    ...reg.coletasVerdes.map(r => check(r.job, 'homologacao (evidencias) / conferir', BASE, r.run, r.suite, 'success', r.inicio, r.fim)),
    ...reg.consultasAntecipadas.map(r => check(r.job, 'homologacao (evidencias) / conferir', BASE, r.run, r.suite, 'failure', r.inicio, r.fim)),
  ];

  const prChecks = OBRIGATORIOS.map((nome, i) => check(
    152900000000 + i,
    nome,
    HEAD,
    49490000000,
    133900000000,
    'success',
  ));

  const runsDfMap = new Map();
  for (const [lista, conclusion] of [
    [[...reg.agendamentos, ...reg.coletasVerdes], 'success'],
    [reg.consultasAntecipadas, 'failure'],
  ]) {
    for (const r of lista) {
      runsDfMap.set(r.run, {
        id: r.run,
        workflow_id: 451612087,
        path: '.github/workflows/device-farm.yml',
        event: 'workflow_dispatch',
        repository: { id: ID, full_name: REPO },
        head_repository: { id: ID, full_name: REPO },
        head_sha: BASE,
        head_branch: 'main',
        head_commit: { id: BASE, tree_id: ARVORE },
        run_attempt: 1,
        check_suite_id: r.suite,
        status: 'completed',
        conclusion,
      });
    }
  }
  const runsDf = [...runsDfMap.values()];

  const p = {
    number: PR,
    state: 'open',
    merged: false,
    draft: false,
    commits: 1,
    changed_files: GANCHOS.length + SCRIPTS.length,
    base: { ref: 'main', sha: BASE, repo: { id: ID, full_name: REPO } },
    head: { ref: RAMO, sha: HEAD, repo: { id: ID, full_name: REPO } },
  };

  const arquivos = [
    ...SCRIPTS.map(([filename, status, sha]) => ({ filename, status, sha })),
    ...GANCHOS.map(nome => ({
      filename: `.claude/hooks/${nome}`,
      status: nome.startsWith('recuperacao-coleta-1088.') ? 'added' : 'modified',
      sha: blobLocal(nome),
    })),
  ];

  const paginar = (lista, chave) => (url) => {
    const m = url.match(/[?&]page=(\d+)/);
    const page = m ? Number(m[1]) : 1;
    const inicio = (page - 1) * 100;
    return { total_count: lista.length, [chave]: lista.slice(inicio, inicio + 100) };
  };

  const api = (url) => {
    if (url === `${API}/pulls/${PR}`) return p;
    if (url.startsWith(`${API}/commits/main/check-runs?per_page=100`)) return paginar(mainChecks, 'check_runs')(url);
    if (url.startsWith(`${API}/commits/${HEAD}/check-runs?per_page=100`)) return paginar(prChecks, 'check_runs')(url);
    if (url.startsWith(`${API}/actions/workflows/device-farm.yml/runs?head_sha=${BASE}&per_page=100`)) return paginar(runsDf, 'workflow_runs')(url);
    if (url === `${API}/git/commits/${HEAD}`) return { sha: HEAD, parents: [{ sha: BASE }], tree: { sha: ARVORE_PR } };
    if (url === `${API}/git/trees/${ARVORE_PR}`) {
      return {
        sha: ARVORE_PR,
        truncated: false,
        tree: [
          { path: 'scripts', mode: '040000', type: 'tree', sha: ARVORE_SCRIPTS },
          { path: '.claude', mode: '040000', type: 'tree', sha: ARVORE_CLAUDE },
        ],
      };
    }
    if (url === `${API}/git/trees/${ARVORE_CLAUDE}`) {
      return { sha: ARVORE_CLAUDE, truncated: false, tree: [{ path: 'hooks', mode: '040000', type: 'tree', sha: ARVORE_HOOKS }] };
    }
    if (url === `${API}/git/trees/${ARVORE_HOOKS}`) {
      return {
        sha: ARVORE_HOOKS,
        truncated: false,
        tree: GANCHOS.map(nome => ({ path: nome, mode: '100644', type: 'blob', sha: blobLocal(nome) })),
      };
    }
    if (url === `${API}/actions/runs/49398102542`) {
      return {
        id: 49398102542,
        run_attempt: 1,
        event: 'push',
        workflow_id: 402670961,
        path: '.github/workflows/ci.yml',
        repository: { id: ID, full_name: REPO },
        head_repository: { id: ID, full_name: REPO },
        head_sha: BASE,
        head_branch: 'main',
        head_commit: { id: BASE, tree_id: ARVORE },
        check_suite_id: 133537479108,
        status: 'completed',
        conclusion: 'success',
      };
    }
    if (url === `${API}/actions/runs/49490000000`) {
      return {
        id: 49490000000,
        run_attempt: 1,
        event: 'pull_request',
        workflow_id: 402670961,
        path: '.github/workflows/ci.yml',
        repository: { id: ID, full_name: REPO },
        head_repository: { id: ID, full_name: REPO },
        head_sha: HEAD,
        head_branch: RAMO,
        head_commit: { id: HEAD, tree_id: ARVORE_PR },
        check_suite_id: 133900000000,
        status: 'completed',
        conclusion: 'success',
        pull_requests: [{
          number: PR,
          head: { sha: HEAD, ref: RAMO, repo: { id: ID } },
          base: { sha: BASE, ref: 'main', repo: { id: ID } },
        }],
      };
    }
    throw new Error('URL inesperada no teste: ' + url);
  };

  return {
    api,
    mainChecks,
    runsDf,
    contexto: { pr: PR, p, arquivos, checksPr: { total_count: prChecks.length, check_runs: prChecks } },
  };
}

test('comprovarColeta1088 aceita exclusivamente o PR de governança com prova íntegra das 164 consultas e 43 coletas verdes', () => {
  const c = cenario();
  const r = consultarChecks(c.api, 'main', c.contexto);
  assert.equal(r.verde, true);
  assert.deepEqual(r.recuperacao, { pr: PR, sha: HEAD });
  assert.match(r.detalhe, /164 consultas antecipadas.*43\/43 coletas verdes/);
});

test('comprovarColeta1088 recusa outro branch, base divergente, falha extra no main, arquivo inesperado ou mutação durante a leitura', () => {
  const outroBranch = cenario();
  outroBranch.contexto.p.head.ref = 'nuvem/outro-pr';
  assert.equal(consultarChecks(outroBranch.api, 'main', outroBranch.contexto).verde, false);

  const baseDivergente = cenario();
  baseDivergente.contexto.p.base.sha = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  assert.equal(consultarChecks(baseDivergente.api, 'main', baseDivergente.contexto).verde, false);

  const falhaExtra = cenario();
  falhaExtra.mainChecks.push({ ...falhaExtra.mainChecks.at(-1), id: 999999999999 });
  assert.equal(consultarChecks(falhaExtra.api, 'main', falhaExtra.contexto).verde, false);

  const blobAlterado = cenario();
  blobAlterado.contexto.arquivos[0].sha = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  assert.equal(consultarChecks(blobAlterado.api, 'main', blobAlterado.contexto).verde, false);

  const arquivoExtra = cenario();
  arquivoExtra.contexto.arquivos.push({ ...arquivoExtra.contexto.arquivos[0], filename: 'README.md' });
  arquivoExtra.contexto.p.changed_files += 1;
  assert.equal(consultarChecks(arquivoExtra.api, 'main', arquivoExtra.contexto).verde, false);

  const runAdulterado = cenario();
  runAdulterado.runsDf[0].conclusion = 'cancelled';
  assert.equal(consultarChecks(runAdulterado.api, 'main', runAdulterado.contexto).verde, false);

  const mutacao = cenario();
  let leiturasMain = 0;
  const apiMutavel = (url) => {
    if (url === `${API}/commits/main/check-runs?per_page=100` && ++leiturasMain === 2) {
      mutacao.mainChecks[0] = { ...mutacao.mainChecks[0], completed_at: '2026-12-15T01:00:00Z' };
    }
    return mutacao.api(url);
  };
  assert.equal(consultarChecks(apiMutavel, 'main', mutacao.contexto).verde, false);
});
