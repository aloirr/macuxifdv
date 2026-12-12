// Somente homologação. A AWS não oferece "usar só a franquia" em ScheduleRun.
// Não se deduz autorização para reservar aparelho a partir do saldo informado.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createReadStream, createWriteStream, lstatSync, mkdirSync, openAsBlob } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as esperar } from 'node:timers/promises';
import { nomeDoBuild } from '../../apps/mobile/src/lib/nome-build.ts';
import { commitDaTag, erroDaOrigem, VERSAO_APP } from './apk-origem.mjs';

const conta = '883332786767';
const prefixo = `arn:aws:devicefarm:us-west-2:${conta}:`;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const repo = 'aloirr/macuxifdv';
const tipo = 'application/octet-stream';

export function parametros(e) {
  if (e.GITHUB_REPOSITORY !== repo || e.GITHUB_REF !== 'refs/heads/main' || e.GITHUB_EVENT_NAME !== 'workflow_dispatch')
    throw new Error('Aceito somente disparo manual no main do FDV.');
  const { OPERACAO: op, RUN_ID: build, VERSAO: versao, EXECUCAO: run } = e;
  if (op === 'saldo' && !build && !versao && !run) return {};
  if (op === 'evidencias' && !build && !versao && run?.startsWith(prefixo + 'run:')) {
    const ids = run.slice((prefixo + 'run:').length).split('/');
    if (ids.length === 2 && ids.every(id => uuid.test(id))) return { run };
  }
  if (['campo', 'gestao'].includes(op) && !run && /^[1-9]\d{0,19}$/.test(build ?? '') && VERSAO_APP.test(versao ?? '')) {
    const nome = nomeDoBuild(op, 'homologacao', versao);
    return { nome, arquivo: join(e.RUNNER_TEMP, 'apk-fdv', nome + '.apk') };
  }
  throw new Error('Parâmetros incompatíveis com a operação de homologação.');
}

function gh(args) {
  try {
    return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    // gh pode trazer URL assinada no stderr, inclusive dentro de Error.message.
    throw new Error(args[0] === 'api' ? 'Falha ao consultar a origem do build.' : 'Falha ao baixar o artefato de homologação.');
  }
}

export function conferir(e, { nome, arquivo }, github = gh) {
  if (!nome) return;
  const origem = JSON.parse(github(['api', `repos/${repo}/actions/runs/${e.RUN_ID}`]));
  if (origem.event !== 'workflow_dispatch' || origem.head_repository?.full_name !== repo)
    throw new Error('É necessário um build manual do próprio repositório.');
  const ramo = origem.head_branch;
  const erro = erroDaOrigem({
    versao: e.VERSAO, runId: e.RUN_ID, caminho: origem.path, conclusao: origem.conclusion, ramo, sha: origem.head_sha,
    tagSha: ramo === `v${e.VERSAO}` ? commitDaTag({ repositorio: repo, tag: ramo }, github) : null,
  });
  if (erro) throw new Error('Build de origem recusado. Confira workflow, versão, referência e conclusão.');
  const dir = join(e.RUNNER_TEMP, 'apk-fdv');
  mkdirSync(dir);
  github(['run', 'download', e.RUN_ID, '-R', repo, '-n', nome, '-D', dir]);
  const stat = lstatSync(arquivo);
  if (!stat.isFile() || !stat.size) throw new Error('APK de homologação ausente ou vazio.');
}

function aws(servico, comando, ...args) {
  try {
    return JSON.parse(execFileSync('aws', [servico, comando, ...args, '--region', 'us-west-2', '--output', 'json', '--no-cli-pager'],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch {
    throw new Error(`Falha em ${servico} ${comando}. Confira a pilha, a função IAM e a região.`);
  }
}

export function franquia(settings) {
  if (settings?.awsAccountNumber !== conta) throw new Error('Conta do Device Farm divergente.');
  const { total, remaining } = settings.trialMinutes ?? {};
  if (![total, remaining].every(Number.isFinite) || remaining < 0 || remaining > total)
    throw new Error('A AWS não confirmou a franquia. Saldo desconhecido.');
  return `Franquia restante: ${remaining} de ${total} minutos. Nenhum aparelho reservado.`;
}

// A URL pré-assinada nunca passa pela linha de comando, pelo resumo ou pelos artefatos.
async function transferir(url, destino, apk) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !u.hostname.endsWith('.amazonaws.com') || u.username || u.password || u.port)
      throw new Error();
    const opcoes = apk ? { method: 'PUT', body: await openAsBlob(apk), headers: { 'Content-Type': tipo } } : {};
    const resposta = await fetch(u, { ...opcoes, redirect: 'error', signal: AbortSignal.timeout(120000) });
    if (!resposta.ok) throw new Error();
    if (!apk) await pipeline(resposta.body, createWriteStream(destino, { flags: 'wx', mode: 0o600 }));
  } catch {
    throw new Error('Falha na transferência do arquivo pelo endereço temporário da AWS.');
  }
}

export async function executar(plano, resumo, api = aws, arquivoAws = transferir, pausa = esperar, temporario = process.env.RUNNER_TEMP) {
  const farm = (...args) => api('devicefarm', ...args);
  resumo(franquia(farm('get-account-settings').accountSettings));
  if (!plano.run && !plano.nome) return;
  const pilha = api('cloudformation', 'describe-stacks', '--stack-name', 'macuxi-fdv-device-farm');
  const projeto = pilha.Stacks[0].Outputs.find(o => o.OutputKey === 'ProjetoArn')?.OutputValue;
  const id = projeto?.slice((prefixo + 'project:').length);
  if (!projeto?.startsWith(prefixo + 'project:') || !uuid.test(id) || farm('get-project', '--arn', projeto).project?.arn !== projeto)
    throw new Error('Projeto de homologação inválido.');

  if (plano.run) {
    if (!plano.run.startsWith(prefixo + 'run:' + id + '/')) throw new Error('Execução de outro projeto.');
    const { run } = farm('get-run', '--arn', plano.run);
    if (run?.arn !== plano.run || run.status !== 'COMPLETED') throw new Error('Execução ainda não concluída.');
    const dir = join(temporario, 'evidencias-fdv');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    let n = 0;
    for (const categoria of ['SCREENSHOT', 'FILE']) {
      const { artifacts } = farm('list-artifacts', '--arn', plano.run, '--type', categoria);
      for (const a of artifacts) {
        const ext = a.extension?.toLowerCase();
        if (!(a.type === 'SCREENSHOT' && ['png', 'jpg', 'jpeg'].includes(ext)) && !(a.type === 'VIDEO' && ext === 'mp4')) continue;
        await arquivoAws(a.url, join(dir, `${++n}.${ext}`));
      }
    }
    if (!n) throw new Error('Sem capturas ou vídeos para a execução.');
    resumo(`Execução ${plano.run} — ${n} arquivos visuais.`);
    return;
  }

  const hash = createHash('sha256');
  for await (const parte of createReadStream(plano.arquivo)) hash.update(parte);
  const nome = plano.nome + '.apk';
  const { upload } = farm('create-upload', '--project-arn', projeto, '--name', nome, '--type', 'ANDROID_APP', '--content-type', tipo);
  const inicio = prefixo + 'upload:' + id + '/';
  if (!upload?.arn?.startsWith(inicio) || !uuid.test(upload.arn.slice(inicio.length))) throw new Error('Upload de outro projeto.');
  await arquivoAws(upload.url, null, plano.arquivo);
  for (let i = 0; i < 48; i++) {
    const atual = farm('get-upload', '--arn', upload.arn).upload;
    if (atual?.arn !== upload.arn || atual.type !== 'ANDROID_APP') throw new Error('Upload divergente.');
    if (atual.status === 'SUCCEEDED') {
      resumo(`${nome} — SHA-256 ${hash.digest('hex')} — ${upload.arn}`);
      return;
    }
    if (!['INITIALIZED', 'PROCESSING'].includes(atual.status)) throw new Error('APK recusado pelo Device Farm.');
    await pausa(5000);
  }
  throw new Error('Tempo esgotado ao conferir o APK.');
}

if (import.meta.main) {
  try {
    const e = process.env;
    const plano = parametros(e);
    if (process.argv[2] === 'conferir') conferir(e, plano);
    else if (process.argv[2] === 'aws') {
      const dir = join(e.RUNNER_TEMP, 'evidencias-fdv');
      mkdirSync(dir, { mode: 0o700 });
      await executar(plano, linha => appendFileSync(join(dir, 'relatorio.txt'), linha + '\n', { mode: 0o600 }));
    } else throw new Error('Etapa desconhecida.');
  } catch (erro) {
    console.error(erro.code ? 'Falha ao preparar arquivos de homologação.' : erro.message);
    process.exitCode = 1;
  }
}
