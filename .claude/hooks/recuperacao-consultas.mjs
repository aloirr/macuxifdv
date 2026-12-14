// Somente o PR da transferência de evidências do Gestão sobre o main de 14/12.
// Os dados de aparelho não entram no repositório. A prova não atribui resultado ao Android.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ciOficial, grupo, prExato, retrato } from './recuperacao-lotes.mjs';

const API = 'repos/aloirr/macuxifdv';
const BASE = '9b2012e8e353852c27692c5d8b24afb3e7e27c9d';
const ARVORE = 'e7993d61d06013404d5d55b54f3ec8a5ed10fc76';
const RAMO = 'alexandre/guardiao-recuperacao-consultas-9-10-12';
const CI = { base: BASE, push: [49316842389, 151751586142, 133316466235] };
const REGISTRO = '09bef1d7bcab6d5e409778fba7fe0576b431b93363054c0ca55e7ef9b98fcce4';
const CONSULTAS = [
  [49327119742, 151785903045, 9, 'sem-resultado', 0],
  [49331091482, 151800168310, 10, 'transferencia-interrompida', 27],
  [49331620068, 151802084682, 12, 'transferencia-interrompida', 34],
];
const GANCHOS = ['guarda-merge-lib.mjs', 'recuperacao-lotes.mjs', 'recuperacao-consultas.mjs',
  'recuperacao-consultas.json', 'recuperacao-consultas.test.mjs'];
const SCRIPTS = [
  ['scripts/ci/device-farm/transferencia.mjs', 'modified', 'f2d16c9d6c064d18ee1b569b04c3950ae5b66b96'],
  ['scripts/ci/device-farm-transferencia.test.mjs', 'added', '69d06ca8c2f153e2a4fb7c906177e2555d4dc8dd'],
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
  if (diretorio(raiz, 'scripts') !== 'ac24ff8701545b27515958902702f376f8e7dd76') return null;
  const claude = pasta(api, diretorio(raiz, '.claude'));
  const hooks = pasta(api, diretorio(claude, 'hooks'));
  const esperados = [...SCRIPTS];
  for (const nome of GANCHOS) {
    const b = readFileSync(new URL('./' + nome, import.meta.url));
    const id = createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex');
    const f = hooks?.get(nome);
    if (f?.mode !== '100644' || f.type !== 'blob' || f.sha !== id) return null;
    esperados.push(['.claude/hooks/' + nome, nome.startsWith('recuperacao-consultas.') ? 'added' : 'modified', id]);
  }
  return esperados.every(([nome, status, id]) => arquivos.some(f => f?.filename === nome && f.status === status &&
    f.sha === id && !f.previous_filename)) ? commit.tree.sha : null;
}

// A API de jobs não mostra os lotes. O registro local vincula os hashes dos
// agendamentos à conferência dos pacotes cifrados. O ZIP do lote 9 não é uma captura.
function conferirRecibos(api, checks) {
  const bytes = readFileSync(new URL('./recuperacao-consultas.json', import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== REGISTRO) return false;
  const { registros, etapas, base, versao } = JSON.parse(bytes);
  if (base !== BASE || versao !== '1.0.87' || registros.length !== 5) return false;
  const [campo, gestao, ...leituras] = registros;
  if (campo.run !== 49317835348 || gestao.run !== campo.run || gestao.operacao !== 'testar-gestao' ||
      campo.operacao !== 'testar-campo' || new Set(gestao.consultas).size !== CONSULTAS.length ||
      !grupo(api, checks, [campo, gestao], etapas, BASE, ARVORE)) return false;
  return CONSULTAS.every(([run, id, lote, motivo, capturas], i) => {
    const r = leituras[i];
    return r.run === run && r.job === id && r.lote === lote && r.app === 'gestao' && r.operacao === 'evidencias' &&
      r.resultado === 'failure' && r.motivo === motivo && r.capturas === capturas && gestao.fim < r.inicio &&
      r.execucaoSha256 === gestao.consultas[i] && grupo(api, checks, [r], etapas, BASE, ARVORE);
  });
}

export function comprovarConsultas(api, contexto, main, { listarChecks, avaliarChecks }) {
  const { pr, p, arquivos, checksPr } = contexto;
  const sha = p?.head?.sha;
  const corresponde = dados => prExato(dados, pr, RAMO, sha, GANCHOS.length + SCRIPTS.length, BASE);
  if (!Number.isSafeInteger(pr) || pr <= 1493 || !/^[0-9a-f]{40}$/.test(sha) || sha === BASE ||
      !corresponde(p) || !avaliarChecks(checksPr).verde || main.some(c => c.head_sha !== BASE)) return false;
  const checks = new Map(main.map(c => [c.id, c]));
  if (checks.size !== main.length || !CONSULTAS.every(([, id]) => checks.has(id))) return false;
  const outros = main.filter(c => !CONSULTAS.some(([, id]) => c.id === id));
  if (!avaliarChecks({ total_count: outros.length, check_runs: outros }).verde) return false;
  const arvore = conferirArvore(api, sha, arquivos);
  if (!arvore || !ciOficial(api, checksPr.check_runs, sha, arvore, RAMO, pr, CI) ||
      !ciOficial(api, outros, BASE, ARVORE, 'main', null, CI) || !conferirRecibos(api, checks)) return false;
  return corresponde(api(API + '/pulls/' + pr)) &&
    retrato(checksPr.check_runs) === retrato(listarChecks(api, sha).check_runs) &&
    retrato(main) === retrato(listarChecks(api, 'main').check_runs);
}
