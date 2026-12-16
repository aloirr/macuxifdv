import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { avaliarChecks, consultarChecks, decidirMerge } from './guarda-merge-lib.mjs';

const REPO = 'aloirr/macuxifdv';
const API = 'repos/' + REPO;
const ACOES = API + '/actions/runs/';
const BASE = 'ecffb0602b0e17a40e044bb2406b1cbd10c7ebcf';
const AJUSTE = 'd08c65d5a4a9b1895fc77503f181012164fde36f';
const RAMO = 'verificacao/fdv-recuperacao-49824553459';
const ARVORE = 'b906a4d8b46069dc89edd24541214b62a1ff31b2';
const PREPARO = 49824553459;
const COMPLETO = 49839227483;
const SHA = 'b'.repeat(40);
const NUMERO = 1820; // PR fictício, inclui teste e prova.
const CANDIDATA = 'c'.repeat(40);
const LISTA = '/jobs?per_page=100';
const ler = nome => readFileSync(new URL('./' + nome, import.meta.url));
const registro = JSON.parse(ler('recuperacao-portal.json'));
const urlChecks = ref => API + '/commits/' + ref + '/check-runs?per_page=100';

function cenario() {
  const respostas = new Map();
  const repo = { id: 1440764284, full_name: REPO };
  const base = { ref: 'main', sha: BASE, repo };
  const atual = { ref: 'alexandre/portal-49824553459', sha: SHA, repo };
  const correcao = { ref: RAMO, sha: AJUSTE, repo };
  const p = { number: NUMERO, head: atual, base, changed_files: 7, commits: 1, state: 'open', draft: false, merged: false };
  respostas.set(API + '/pulls/' + NUMERO, structuredClone(p));
  const arquivos = [
    { filename: 'apps/api/test/funcoes-sa.test.ts', status: 'modified', sha: '9359c4f79aa96a4955fdacd0b3a1665a5c2334aa' },
    { filename: 'db/testes/empresa-zerar.db.test.ts', status: 'modified', sha: 'b50e1c481ce3d38d3e2838b52778b01339615d2e' },
    { filename: 'tests/integracao/apoio/demo.ts', status: 'modified', sha: 'beab598577068e2389421768d554251cbdb0625f' },
  ];
  const ganchos = ['guarda-merge-lib.mjs', 'recuperacao-portal.mjs', 'recuperacao-portal.test.mjs', 'recuperacao-portal.json'];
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
  pasta(CANDIDATA, [
    dir('.claude', cl),
    dir('apps', '1b206da2bc7148c9afc743671e4d312dd1c97b52'),
    dir('db', 'cf45bfb6c7aa33e8839ebb3011c9157cab374594'),
    dir('tests', '193243a5c6a34bfdf679fb20cbea623caf9a1f9a'),
  ]);
  pasta(cl, [dir('hooks', gh)]);
  pasta(gh, hooks);
  const main = [], verificacao = [], novos = [];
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
        started_at: '2026-12-16T15:44:50Z', completed_at: '2026-12-16T15:50:50Z' };
      destino.push({ ...comum, app: { id: 15368 }, check_suite: { id: check_suite_id },
        details_url: 'https://github.com/' + REPO + '/actions/runs/' + id + '/job/' + numero });
      return { ...comum, run_attempt: 1, run_id: id, head_branch: head.ref,
        check_run_url: 'https://api.github.com/' + API + '/check-runs/' + numero,
        steps: registro.etapas[roteiro].map(([n, nome, resultado]) =>
          ({ name: nome, number: n, status: 'completed', conclusion: resultado })) };
    });
    respostas.set(ACOES + id + LISTA, { jobs, total_count: jobs.length });
  }
  const antes = '209b638d441fa74f6bf1ebbc745c9d9e34de1b65';
  const runs = registro.execucoes;
  execucao(49810958504, 134639934274, 'push', base, antes, main, runs[49810958504]);
  execucao(PREPARO, 134677060463, 'workflow_dispatch', base, antes, main, runs[PREPARO]);
  execucao(COMPLETO, 134716998354, 'workflow_dispatch', correcao, ARVORE, verificacao, runs[COMPLETO]);
  execucao(330, 340, 'pull_request', atual, CANDIDATA, novos, runs[49810958504].map(([, ...linha], i) => [i + 1, ...linha]), NUMERO);
  const envelope = checks => ({ check_runs: checks, total_count: checks.length });
  const checksPr = envelope(novos);
  const artefato = { expired: false, id: 17019727141, digest: 'sha256:c23dd72d0f0d5fe8a0d01babea00b2becb1989717c43c29a15574ffa8f115220',
    name: 'ci-verde-completa-' + ARVORE, workflow_run: { id: COMPLETO, head_branch: RAMO, head_sha: AJUSTE,
      repository_id: repo.id, head_repository_id: repo.id } };
  respostas.set(ACOES + COMPLETO + '/artifacts', { artifacts: [artefato], total_count: 1 });
  const contexto = { pr: NUMERO, p, arquivos, checksPr };
  const resultado = (interceptar = (_url, r) => r) => {
    for (const [ref, checks] of [['main', main], [AJUSTE, verificacao], [SHA, novos]]) respostas.set(urlChecks(ref), envelope(checks));
    const api = url => interceptar(url, structuredClone(respostas.get(url)));
    return consultarChecks(api, 'main', contexto);
  };
  return { resultado, contexto, arquivos, main, verificacao, novos, respostas, hooks, artefato,
    historico: id => respostas.get(ACOES + id + LISTA).jobs };
}

test('portal mantém as cinco falhas do preparo e exige cada teste correspondente no CI completo', () => {
  const c = cenario();
  const falhas = c.historico(PREPARO).filter(j => j.conclusion === 'failure');
  assert.deepEqual(falhas.map(j => j.id), [153516535688, 153516535823, 153516535854, 153516536248, 153522081861]);
  const completa = c.historico(COMPLETO);
  assert.equal(completa.length, 15);
  assert.ok(completa.every(j => j.conclusion === 'success'));
  for (const falha of falhas) {
    const nome = falha.name.replace('suíte completa no SHA da versão / ', '');
    const substituto = completa.find(j => j.name === nome);
    const passos = falha.steps.filter(s => s.conclusion === 'failure');
    assert.equal(passos.length, 1);
    const passo = substituto.steps.find(s => s.name === passos[0].name);
    assert.equal(passo.conclusion, 'success');
    passo.conclusion = 'skipped';
    assert.equal(c.resultado().verde, false, nome);
    passo.conclusion = 'success';
  }
  assert.equal(avaliarChecks({ total_count: c.main.length, check_runs: c.main }).verde, false);
  assert.deepEqual(c.resultado().recuperacao, { pr: NUMERO, sha: SHA });
  const consulta = { ok: true, estado: 'open', headRefOid: SHA, arquivos: c.arquivos.map(a => a.filename),
    ciMain: c.resultado(), ciPr: avaliarChecks(c.contexto.checksPr) };
  const decidir = (autorizacoes, sha = SHA) => decidirMerge({ consulta, pr: NUMERO, sha, autorizacoes }).ok;
  assert.equal(decidir([]), false);
  assert.equal(decidir([{ pr: NUMERO, sha: BASE }]), false);
  assert.equal(decidir([{ pr: NUMERO - 1, sha: SHA }]), false);
  assert.equal(decidir([{ pr: NUMERO, sha: SHA }], SHA.slice(0, 12)), false);
  assert.equal(decidir([{ pr: NUMERO, sha: SHA, id: 'teste' }]), true);
});

test('portal recusa outra mudança, outro PR, outra origem ou cadastro de prova alterado', () => {
  const mutacoes = {
    branch: c => { c.contexto.p.head.ref = 'outro'; },
    base: c => { c.contexto.p.base.sha = SHA; },
    encerrado: c => { c.respostas.get(API + '/pulls/' + NUMERO).state = 'closed'; },
    obsoleto: c => { c.respostas.get(API + '/pulls/' + NUMERO).head.sha = AJUSTE; },
    fork: c => { c.contexto.p.head.repo = { id: 1 }; },
    arvore: c => { c.respostas.get(ACOES + COMPLETO).head_commit.tree_id = SHA; },
    ramo: c => { c.respostas.get(ACOES + COMPLETO).head_branch = 'main'; },
    pai: c => { c.respostas.get(API + '/git/commits/' + SHA).parents.push({ sha: AJUSTE }); },
    arquivo: c => { c.arquivos[0].sha = SHA; },
    adicional: c => { c.arquivos.push({ filename: 'outro' }); },
    renomeado: c => { c.arquivos[2].previous_filename = 'outro'; },
    truncada: c => { c.respostas.get(API + '/git/trees/' + CANDIDATA).truncated = true; },
    testes: c => { c.respostas.get(API + '/git/trees/' + CANDIDATA).tree[3].mode = '100644'; },
    banco: c => { c.respostas.get(API + '/git/trees/' + CANDIDATA).tree[2].sha = SHA; },
    apps: c => { c.respostas.get(API + '/git/trees/' + CANDIDATA).tree[1].sha = SHA; },
    permissao: c => { c.hooks[0].mode = '100755'; },
    gancho: c => { c.hooks[1].sha = AJUSTE; },
    expirado: c => { c.artefato.expired = true; },
    digest: c => { c.artefato.digest = 'outro'; },
    parcial: c => { c.artefato.name = 'ci-verde-afetados-' + ARVORE; },
    repositorio: c => { c.artefato.workflow_run.repository_id++; },
    origemDoRun: c => { c.respostas.get(ACOES + COMPLETO).head_repository = { id: 1 }; },
    tentativa: c => { c.respostas.get(ACOES + PREPARO).run_attempt++; },
    historico: c => { c.main.find(j => j.id === 153522081861).conclusion = 'success'; },
    passo: c => { c.historico(PREPARO).find(j => j.id === 153516535688).steps[5].name = 'outra falha'; },
    tentativaCompleta: c => { c.respostas.get(ACOES + COMPLETO).run_attempt++; },
    ausente: c => { c.historico(COMPLETO).pop(); },
    duplicado: c => { c.historico(COMPLETO)[1] = c.historico(COMPLETO)[0]; },
    check: c => { c.verificacao[0].app.id++; },
    ignorado: c => { c.main[0].conclusion = 'skipped'; },
    extra: c => { c.main.push({ ...c.main[0], id: 99, conclusion: 'failure' }); },
    cancelado: c => { c.verificacao[0].conclusion = 'cancelled'; },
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

test('portal não usa leitura incompleta ou desatualizada do PR, da prova ou do main', () => {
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
