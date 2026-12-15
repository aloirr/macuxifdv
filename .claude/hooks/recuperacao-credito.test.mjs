import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { avaliarChecks, consultarChecks, decidirMerge } from './guarda-merge-lib.mjs';

const REPO = 'aloirr/macuxifdv';
const API = 'repos/' + REPO;
const ACOES = API + '/actions/runs/';
const BASE = '6ef293229b6348b2d337aa43807de382dfdc3630';
const AJUSTE = 'fc11d0e7943ce95938108d62ab28a1528a1aa210';
const RAMO = 'nuvem/credito-ia--modulo-vendedor';
const ARVORE = '298b89c68620f4bbf2d8149f532e2c9af6183e05';
const PREPARO = 49470012618;
const COMPLETO = 49473476274;
const SHA = 'b'.repeat(40);
const NUMERO = 1820; // PR fictício, inclui teste e prova.
const CANDIDATA = 'c'.repeat(40);
const LISTA = '/jobs?per_page=100';
const ler = nome => readFileSync(new URL('./' + nome, import.meta.url));
const registro = JSON.parse(ler('recuperacao-credito.json'));
const urlChecks = ref => API + '/commits/' + ref + '/check-runs?per_page=100';

function cenario() {
  const respostas = new Map();
  const repo = { id: 1440764284, full_name: REPO };
  const base = { ref: 'main', sha: BASE, repo };
  const atual = { ref: 'alexandre/credito-49470012618', sha: SHA, repo };
  const correcao = { ref: RAMO, sha: AJUSTE, repo };
  function pr(number, head, n) {
    const p = { number, head, base, changed_files: n, commits: 1, state: 'open', draft: false, merged: false };
    respostas.set(API + '/pulls/' + number, structuredClone(p));
    return p;
  }
  const p = pr(NUMERO, atual, 5);
  pr(1524, correcao, 1);
  const arquivos = [{ filename: 'modules/vendedor/api/pedido.db.test.ts', status: 'modified', sha: '4c9a61593a75a2d7a1419d987fc9666a4785d6c7' }];
  const ganchos = ['guarda-merge-lib.mjs', 'recuperacao-credito.mjs', 'recuperacao-credito.test.mjs', 'recuperacao-credito.json'];
  const hooks = ganchos.map((path, i) => {
    const b = ler(path);
    const sha = createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex');
    arquivos.push({ filename: '.claude/hooks/' + path, sha, status: i === 0 ? 'modified' : 'added' });
    return { path, sha, type: 'blob', mode: '100644' };
  });
  const dir = (path, sha) => ({ path, sha, mode: '040000', type: 'tree' });
  const pasta = (sha, tree) => respostas.set(API + '/git/trees/' + sha, { sha, tree, truncated: false });
  const cl = 'd'.repeat(40), gh = 'e'.repeat(40);
  respostas.set(API + '/git/commits/' + SHA, { sha: SHA, tree: { sha: CANDIDATA }, parents: [{ sha: BASE }] });
  pasta(CANDIDATA, [dir('.claude', cl), dir('modules', 'b011be210a6e01241a3d65b7289747fd412400a2')]);
  pasta(cl, [dir('hooks', gh)]);
  pasta(gh, hooks);
  const main = [], anteriores = [], novos = [];
  function execucao(id, check_suite_id, event, head, tree_id, destino, linhas, number) {
    const falha = id === PREPARO;
    const r = { id, check_suite_id, event, head_branch: head.ref, head_sha: head.sha, run_attempt: 1,
      head_commit: { id: head.sha, tree_id }, status: 'completed', conclusion: falha ? 'failure' : 'success',
      path: falha ? '.github/workflows/producao-liberar.yml' : '.github/workflows/ci.yml', workflow_id: falha ? 418465669 : 402670961,
      repository: repo, head_repository: repo, actor: { id: 29822524 }, triggering_actor: { id: 29822524 },
      pull_requests: number ? [{ number, head, base }] : [] };
    respostas.set(ACOES + id, r);
    const jobs = linhas.map(([numero, name, conclusion, roteiro]) => {
      const comum = { id: numero, head_sha: head.sha, name, conclusion, status: 'completed',
        started_at: '2026-12-15T05:44:50Z', completed_at: '2026-12-15T05:50:50Z' };
      destino.push({ ...comum, app: { id: 15368 }, check_suite: { id: check_suite_id },
        details_url: 'https://github.com/' + REPO + '/actions/runs/' + id + '/job/' + numero });
      return { ...comum, run_attempt: 1, run_id: id, head_branch: head.ref,
        check_run_url: 'https://api.github.com/' + API + '/check-runs/' + numero,
        steps: registro.etapas[roteiro].map(([n, nome, resultado]) =>
          ({ name: nome, number: n, status: 'completed', conclusion: resultado })) };
    });
    respostas.set(ACOES + id + LISTA, { jobs, total_count: jobs.length });
  }
  const antes = '7d16da69c0cbd4c0125a0d75e620da1cc1928626';
  const runs = registro.execucoes;
  execucao(49467504269, 133719675396, 'push', base, antes, main, runs[49467504269]);
  execucao(PREPARO, 133726363355, 'workflow_dispatch', base, antes, main, runs[PREPARO]);
  execucao(49473446894, 133735470816, 'pull_request', correcao, ARVORE, anteriores, runs[49473446894], 1524);
  execucao(COMPLETO, 133735546160, 'workflow_dispatch', correcao, ARVORE, anteriores, runs[COMPLETO]);
  execucao(330, 340, 'pull_request', atual, CANDIDATA, novos, runs[49473446894].map(([, ...linha], i) => [i + 1, ...linha]), NUMERO);
  const envelope = checks => ({ check_runs: checks, total_count: checks.length });
  const checksPr = envelope(novos);
  const artefato = { expired: false, id: 16848213502, digest: 'sha256:221989768a729ab1358ec165ed7b211ef78cb2ca0b122db3815be426868f5b76',
    name: 'ci-verde-completa-' + ARVORE, workflow_run: { id: COMPLETO, head_branch: RAMO, head_sha: AJUSTE,
      repository_id: repo.id, head_repository_id: repo.id } };
  respostas.set(ACOES + COMPLETO + '/artifacts', { artifacts: [artefato], total_count: 1 });
  const contexto = { pr: NUMERO, p, arquivos, checksPr };
  const resultado = (interceptar = (_url, r) => r) => {
    for (const [ref, checks] of [['main', main], [AJUSTE, anteriores], [SHA, novos]]) respostas.set(urlChecks(ref), envelope(checks));
    const api = url => interceptar(url, structuredClone(respostas.get(url)));
    return consultarChecks(api, 'main', contexto);
  };
  return { resultado, contexto, arquivos, main, anteriores, novos, respostas, hooks, artefato,
    historico: id => respostas.get(ACOES + id + LISTA).jobs };
}

test('crédito conserva o preparo reprovado e só reconhece a matriz completa do teste corrigido', () => {
  const c = cenario();
  const falhas = c.historico(PREPARO).filter(j => j.conclusion === 'failure');
  assert.deepEqual(falhas.map(j => j.id), [152288009662, 152291137270]);
  assert.deepEqual(falhas.flatMap(j => j.steps.filter(s => s.conclusion === 'failure').map(s => s.name)),
    ['testes', 'todos os jobs como o escopo pediu']);
  const completa = c.historico(COMPLETO);
  assert.equal(completa.length, 15);
  assert.ok(completa.every(j => j.conclusion === 'success'));
  assert.ok(completa.find(j => j.name === 'testes dos pacotes (4/6)').steps.some(s => s.name === 'testes' && s.conclusion === 'success'));
  assert.equal(avaliarChecks({ total_count: c.main.length, check_runs: c.main }).verde, false);
  assert.deepEqual(c.resultado().recuperacao, { pr: NUMERO, sha: SHA });
  const consulta = { ok: true, estado: 'open', headRefOid: SHA, arquivos: c.arquivos.map(a => a.filename),
    ciMain: c.resultado(), ciPr: avaliarChecks(c.contexto.checksPr) };
  const decidir = (autorizacoes, sha = SHA) => decidirMerge({ consulta, pr: NUMERO, sha, autorizacoes }).ok;
  assert.equal(decidir([]), false);
  assert.equal(decidir([{ pr: NUMERO, sha: BASE }]), false);
  assert.equal(decidir([{ pr: 1524, sha: SHA }]), false);
  assert.equal(decidir([{ pr: NUMERO, sha: SHA }], SHA.slice(0, 12)), false);
  assert.equal(decidir([{ pr: NUMERO, sha: SHA, id: 'teste' }]), true);
});

test('crédito recusa outra mudança, outro PR, outra origem ou cadastro de prova alterado', () => {
  const mutacoes = {
    branch: c => { c.contexto.p.head.ref = 'outro'; },
    base: c => { c.contexto.p.base.sha = SHA; },
    origem: c => { c.respostas.get(API + '/pulls/1524').state = 'closed'; },
    anterior: c => { c.respostas.get(API + '/pulls/1524').head.sha = SHA; },
    pai: c => { c.respostas.get(API + '/git/commits/' + SHA).parents.push({ sha: AJUSTE }); },
    arquivo: c => { c.arquivos[0].sha = SHA; },
    adicional: c => { c.arquivos.push({ filename: 'outro' }); },
    renomeado: c => { c.arquivos[2].previous_filename = 'outro'; },
    truncada: c => { c.respostas.get(API + '/git/trees/' + CANDIDATA).truncated = true; },
    modulos: c => { c.respostas.get(API + '/git/trees/' + CANDIDATA).tree[1].sha = SHA; },
    permissao: c => { c.hooks[0].mode = '100755'; },
    gancho: c => { c.hooks[1].sha = AJUSTE; },
    expirado: c => { c.artefato.expired = true; },
    digest: c => { c.artefato.digest = 'outro'; },
    parcial: c => { c.artefato.name = 'ci-verde-afetados-' + ARVORE; },
    repositorio: c => { c.artefato.workflow_run.repository_id++; },
    origemDoRun: c => { c.respostas.get(ACOES + COMPLETO).head_repository = { id: 1 }; },
    tentativa: c => { c.respostas.get(ACOES + PREPARO).run_attempt++; },
    historico: c => { c.main.find(j => j.id === 152291137270).conclusion = 'success'; },
    passo: c => { c.historico(PREPARO).find(j => j.id === 152288009662).steps[5].name = 'outra falha'; },
    reposicao: c => { c.historico(COMPLETO).find(j => j.id === 152299467404).steps[5].conclusion = 'skipped'; },
    ausente: c => { c.historico(COMPLETO).pop(); },
    duplicado: c => { c.historico(COMPLETO)[1] = c.historico(COMPLETO)[0]; },
    check: c => { c.anteriores.find(a => a.id === 152302519092).app.id++; },
    ignorado: c => { c.main.find(a => a.id === 152279906954).conclusion = 'skipped'; },
    extra: c => { c.main.push({ ...c.main[0], id: 99, conclusion: 'failure' }); },
    cancelado: c => { c.anteriores[0].conclusion = 'cancelled'; },
    provisoria: c => { c.novos[0].status = 'in_progress'; },
    obrigatorio: c => { c.novos.find(a => a.name === 'ci-ok').conclusion = 'skipped'; },
    ciOutroPR: c => { c.respostas.get(ACOES + 330).pull_requests[0].number++; },
  };
  for (const [nome, alterar] of Object.entries(mutacoes)) {
    const c = cenario();
    alterar(c);
    assert.equal(c.resultado().verde, false, nome);
  }
});

test('crédito não usa leitura incompleta ou desatualizada do PR, da prova ou do main', () => {
  for (const ref of ['main', AJUSTE, SHA]) {
    let leituras = ref === SHA ? 1 : 0;
    const r = cenario().resultado((url, dados) => {
      if (url === urlChecks(ref) && ++leituras === 2) dados.check_runs[0].conclusion = 'failure';
      return dados;
    });
    assert.equal(r.verde, false, ref);
  }
  assert.throws(() => cenario().resultado((url, dados) => {
    if (url === urlChecks(AJUSTE)) dados.total_count++;
    return dados;
  }), /incompleta/);
});
