// Único caso histórico do main: 1.0.87, appium-isolado, lote 2, dois Android por app.
// Os inputs e o SHA-256 da execução nos dois pacotes cifrados de cada app foram
// conferidos na coleta. A API pública só traz o digest do ZIP, não esses campos.
// Reconstruir prova-lote2.json com os dados do GitHub. Nunca receber prova do PR.
import { createHash } from 'node:crypto';

const REPO = 'aloirr/macuxifdv';
const ID_REPO = 1440764284;
const SHA = '8ab3ff91b0721714678b9fc1334217215c947898';
const PROVA = '9dcb63232404594afbfc354b737fd4a181fb9037325845db1cd28cca219fb32a';
const FOOJAY = "2026-12-14T09:02:58.8260931Z - Plugin Repositories (could not resolve plugin artifact 'org.gradle.toolchains.foojay-resolver-convention:org.gradle.toolchains.foojay-resolver-convention.gradle.plugin:1.0.0')";
const EXECUCAO = {
  campo: 'cc212b17397108bc464509033225ddba73ea7936abbb81c3bfe60a3d5616d343',
  gestao: 'cd7ab12f86ee355b1ac3271277062dcf4dbaf4f55e1e865118875faf60988f21',
};

// Cada run tem um único pacote. Na matriz original ele pertence ao Campo.
// Não atribuir esse sucesso ao Gestão, cuja etapa 6 falhou antes da sessão AWS.
const HISTORICO = [
  { run: 49249829397, suite: 133134806021,
    jobs: [{ job: 151516832226, app: 'campo', fase: 'reposicao' }, { job: 151516831631, app: 'gestao', fase: 'falha' }],
    artefato: 16733403241, zip: 'sha256:5ee7af923667a98a4f342943f6136ce390c5796fe4de719eafdf21fe55eafbc7' },
  { run: 49250327248, suite: 133136135851,
    jobs: [{ job: 151518491253, app: 'gestao', fase: 'reposicao' }],
    artefato: 16733544005, zip: 'sha256:b6119b6576ca4fbe8b5ad80ef69c6ceddaf96977f5025962f168a6ce86cb3cbb' },
  { run: 49253913234, suite: 133145598710,
    jobs: [{ job: 151530642267, app: 'campo', fase: 'coleta' }],
    artefato: 16735435932, zip: 'sha256:2adfbe67447d878bfa90de00a4812ae14aeeaa7d39630376770636c1cee8c8a1' },
  { run: 49255182886, suite: 133148932746,
    jobs: [{ job: 151534912683, app: 'gestao', fase: 'coleta' }],
    artefato: 16734904005, zip: 'sha256:57e4262f00a71d81a4be7c84a6b2be495a0a1831f74864d1f9699e1657728d8c' },
];

function doMain(r) {
  return r?.head_sha === SHA && r.head_branch === 'main';
}

function pacoteConfere(a, registro, sufixo, etapa) {
  const { run, artefato, zip } = registro;
  const origem = a?.workflow_run;
  const criado = Date.parse(a?.created_at);
  return a?.id === artefato && a.digest === zip && a.name === `device-farm-${run}-1${sufixo}` &&
    a.expired === false && Number.isSafeInteger(a.size_in_bytes) && a.size_in_bytes > 0 &&
    criado >= Date.parse(etapa.started_at) && criado <= Date.parse(etapa.completed_at) + 999 &&
    Date.parse(a.expires_at) > criado && origem?.id === run && doMain(origem) &&
    origem.repository_id === ID_REPO && origem.head_repository_id === ID_REPO;
}

function temposConferem(tarefa, falha) {
  let fim = Date.parse(tarefa.started_at);
  for (const etapa of tarefa.steps) {
    const inicio = Date.parse(etapa.started_at);
    if (!(fim <= inicio && inicio <= Date.parse(etapa.completed_at))) return false;
    fim = Date.parse(etapa.completed_at);
    if (falha && etapa.number === 6) {
      // GitHub limita os horários das etapas a segundos, o log contém frações.
      const instante = Date.parse(FOOJAY.split(' ')[0]);
      if (!(inicio <= instante && instante <= fim + 999)) return false;
    }
  }
  return fim <= Date.parse(tarefa.completed_at);
}

export function provaGestao(api, checks, etapasConferem) {
  const prova = [];
  for (const registro of HISTORICO) {
    const { run, suite, jobs } = registro;
    const base = `repos/${REPO}/actions/runs/${run}`;
    const r = api(base);
    if (r?.id !== run || !doMain(r) || r.run_attempt !== 1 || r.event !== 'workflow_dispatch' ||
        r.workflow_id !== 451612087 || r.path !== '.github/workflows/device-farm.yml' ||
        ![r.repository, r.head_repository].every((repo) => repo?.id === ID_REPO && repo.full_name === REPO) ||
        r.check_suite_id !== suite || r.status !== 'completed' ||
        r.conclusion !== (jobs.some((j) => j.fase === 'falha') ? 'failure' : 'success')) return false;
    const lista = api(`${base}/jobs`);
    const pacotes = api(`${base}/artifacts`);
    if (lista?.total_count !== jobs.length || !Array.isArray(lista.jobs) || lista.jobs.length !== jobs.length ||
        pacotes?.total_count !== 1 || !Array.isArray(pacotes.artifacts) || pacotes.artifacts.length !== 1) return false;
    for (const { job, app, fase } of jobs) {
      const falha = fase === 'falha';
      const operacao = fase === 'coleta' ? 'evidencias' : `testar-${app}`;
      const tarefa = lista.jobs.find((j) => j?.id === job);
      const check = checks.get(job);
      if (![check, tarefa].every((j) => j?.id === job && j.head_sha === SHA && j.status === 'completed' &&
          j.name === `homologacao (${operacao}) / conferir` && j.conclusion === (falha ? 'failure' : 'success')) ||
          check.app?.id !== 15368 || check.check_suite?.id !== suite ||
          check.details_url !== `https://github.com/${REPO}/actions/runs/${run}/job/${job}` ||
          check.started_at !== tarefa.started_at || check.completed_at !== tarefa.completed_at ||
          tarefa.run_id !== run || tarefa.run_attempt !== 1 || !doMain(tarefa) ||
          tarefa.check_run_url !== `https://api.github.com/repos/${REPO}/check-runs/${job}` ||
          etapasConferem(tarefa, fase) !== true || !temposConferem(tarefa, falha)) return false;

      const passos = Object.fromEntries(tarefa.steps.slice(5, 10).map((s) => [s.number, s.conclusion]));
      const item = { run, job, sha: tarefa.head_sha, app, operacao, inicio: tarefa.started_at,
        fim: tarefa.completed_at, conclusao: tarefa.conclusion, passos };
      if (!falha) {
        const a = pacotes.artifacts[0];
        if (!pacoteConfere(a, registro, fase === 'coleta' ? '' : `-${app}`, tarefa.steps[9])) return false;
        Object.assign(item, { sha256_execucao: EXECUCAO[app], zip: a.digest, artefato: a.id });
      }
      prova.push(item);
    }
  }

  // O Campo ainda executava quando o Gestão foi reposto. Comparar os jobs, não o fim da matriz.
  const [campo, falha, gestao, coletaCampo, coletaGestao] = prova;
  return Date.parse(falha.fim) < Date.parse(gestao.inicio) &&
    Date.parse(campo.fim) < Date.parse(coletaCampo.inicio) && Date.parse(gestao.fim) < Date.parse(coletaGestao.inicio) &&
    createHash('sha256').update(JSON.stringify(prova, null, 2) + '\n').digest('hex') === PROVA;
}
