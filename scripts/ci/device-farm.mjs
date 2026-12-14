// Somente APKs de homologação. A AWS não oferece "usar só a franquia" em ScheduleRun.
// Só operações manuais de teste podem consumir minutos.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createReadStream, createWriteStream, lstatSync, mkdirSync, openAsBlob, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as esperar } from 'node:timers/promises';
import { nomeDoBuild } from '../../apps/mobile/src/lib/nome-build.ts';
import { commitDaTag, erroDaOrigem, VERSAO_APP } from './apk-origem.mjs';
import { conferirFaixa, executarFaixa, faixa, podeCompartilhar } from './device-farm/faixa.mjs';
import { selecionar } from './device-farm/plano.mjs';
import { pacoteAppium } from './device-farm/pacote.mjs';
import { saude } from './device-farm/roteiro.mjs';

const conta = '883332786767';
const prefixo = `arn:aws:devicefarm:us-west-2:${conta}:`;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const repo = 'aloirr/macuxifdv';
const tipo = 'application/octet-stream';

export function parametros(e) {
  if (e.GITHUB_REPOSITORY !== repo || e.GITHUB_REF !== 'refs/heads/main' || e.GITHUB_EVENT_NAME !== 'workflow_dispatch')
    throw new Error('Aceito somente disparo manual no main do FDV.');
  const { OPERACAO: op, RUN_ID: build, VERSAO: versao, EXECUCAO: run } = e;
  const roteiro = e.ROTEIRO ?? 'aleatorio';
  const isolado = roteiro === 'appium-isolado';
  const lote = e.LOTE || '';
  if (lote && !isolado) throw Error('Lote só na homologação isolada.');
  const appium = roteiro === 'appium' || isolado;
  if (roteiro !== 'aleatorio' && !(appium && ['testar-campo', 'testar-gestao'].includes(op)))
    throw new Error('Roteiro inválido para a operação.');
  const quantidade = e.APARELHOS ?? '1';
  if (quantidade !== '1' && !(quantidade === '2' && ['testar-campo', 'testar-gestao'].includes(op)))
    throw new Error('Escolha um ou dois aparelhos por aplicativo apenas para testes.');
  if (op === 'saldo' && !build && !versao && !run) return {};
  if (op === 'evidencias' && !build && !versao && run?.startsWith(prefixo + 'run:')) {
    const ids = run.slice((prefixo + 'run:').length).split('/');
    if (ids.length === 2 && ids.every(id => uuid.test(id))) return { run };
  }
  const testar = op === 'testar-campo' || op === 'testar-gestao';
  if (testar && (e.GITHUB_ACTOR_ID !== '29822524' || e.GITHUB_TRIGGERING_ACTOR !== 'aloirr' || e.GITHUB_RUN_ATTEMPT !== '1'))
    throw new Error('Teste em aparelho exige disparo original do titular do repositório.');
  const variante = testar ? op.slice(7) : op;
  if (isolado) {
    if (build || run || !VERSAO_APP.test(versao ?? '') || !/^[a-f0-9]{40}$/.test(e.GITHUB_SHA ?? ''))
      throw new Error('Use somente versão e commit do main no ensaio isolado.');
    const nome = nomeDoBuild(variante, 'homologacao', versao);
    const grupo = lote.includes('-') ? faixa(e, parametros) : null;
    if (lote && !grupo) {
      selecionar(variante, lote, Number(quantidade));
      if (e.AMBOS === 'true') selecionar(variante === 'campo' ? 'gestao' : 'campo', lote, Number(quantidade));
    }
    const teste = nome + '-isolado-' + e.GITHUB_SHA + (lote ? '-l' + lote : '') + (quantidade === '2' ? '-2x' : '');
    return { ...grupo, nome, teste, variante, appium, isolado, lote, versao, sha: e.GITHUB_SHA, aparelhos: Number(quantidade), arquivo: join(e.RUNNER_TEMP, 'isolado.apk') };
  }
  if (['campo', 'gestao'].includes(variante) && !run && /^[1-9]\d{0,19}$/.test(build ?? '') && VERSAO_APP.test(versao ?? '')) {
    const nome = nomeDoBuild(variante, 'homologacao', versao);
    // Preserva o nome das rodadas de um aparelho para reconhecer execuções anteriores.
    const teste = testar ? nome + '-build-' + build + (appium ? '-appium-v5' : '') + (quantidade === '2' ? '-2x' : '') : null;
    return { nome, teste, variante, appium, aparelhos: Number(quantidade), arquivo: join(e.RUNNER_TEMP, 'apk-fdv', nome + '.apk') };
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

export function conferir(e, { nome, arquivo, isolado }, github = gh) {
  if (!nome || isolado) return;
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
      { env: comando === 'schedule-run' ? { ...process.env, AWS_MAX_ATTEMPTS: '1' } : process.env,
        encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch (erro) {
    // Nunca imprimir stderr, que pode conter endereços temporários e a identificação da conta.
    const codigo = /An error occurred \(([A-Za-z]{2,60})\)/.exec(erro.stderr ?? '')?.[1];
    throw new Error(`Falha em ${servico} ${comando}${codigo ? ' (' + codigo + ')' : ''}. Confira a pilha, a função IAM e a região.`);
  }
}

export function franquia(settings) {
  if (settings?.awsAccountNumber !== conta) throw new Error('Conta do Device Farm divergente.');
  const { total, remaining } = settings.trialMinutes ?? {};
  if (![total, remaining].every(Number.isFinite) || remaining < 0 || remaining > total)
    throw new Error('A AWS não confirmou a franquia. Saldo desconhecido.');
  return `Franquia restante: ${remaining} de ${total} minutos.`;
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

function validarFranquia(settings, minimo = 60) {
  franquia(settings);
  if (settings.trialMinutes.remaining < minimo) throw new Error('Margem de franquia insuficiente para testar.');
}

function arnExecucao(arn, id) {
  const inicio = prefixo + 'run:' + id + '/';
  if (!arn?.startsWith(inicio) || !uuid.test(arn.slice(inicio.length))) throw new Error('ARN da execução inválido.');
  return arn;
}

function resultado(run) {
  const aparelhos = Number.isInteger(run.totalJobs) ? ' — ' + run.totalJobs + (run.totalJobs === 1 ? ' aparelho' : ' aparelhos') : '';
  return (run.result ?? 'resultado pendente') + aparelhos;
}

function jaAgendado(farm, projeto, id, nome, resumo) {
  const { runs } = farm('list-runs', '--arn', projeto);
  const anterior = runs.find(r => r.name === nome);
  if (anterior) {
    resumo(`Já agendado: ${arnExecucao(anterior.arn, id)} (${anterior.status}) — ${resultado(anterior)}.`);
    return true;
  }
  const ativos = runs.filter(r => r.status !== 'COMPLETED');
  if (ativos.length > 1 || (ativos.length === 1 && !podeCompartilhar(nome, ativos[0])))
    throw new Error('Teste em andamento na variante ou capacidade do projeto indisponível.');
  return false;
}

function agendar(farm, projeto, id, { teste: nome, aparelhos }, appArn, resumo, test) {
  if (![1, 2].includes(aparelhos)) throw new Error('Quantidade de aparelhos inválida.');
  const pedido = {
    projectArn: projeto, appArn, name: nome,
    deviceSelectionConfiguration: { maxDevices: aparelhos, filters: [
      { attribute: 'PLATFORM', operator: 'EQUALS', values: ['ANDROID'] },
      { attribute: 'DEVICE_TYPE', operator: 'EQUALS', values: ['PHYSICAL'] },
    ] },
    executionConfiguration: { jobTimeoutMinutes: 5, videoCapture: true, accountsCleanup: true, appPackagesCleanup: true },
    test: test ?? { type: 'BUILTIN_FUZZ', parameters: { event_count: '40', throttle: '800', seed: '86' } },
  };
  const { run } = farm('schedule-run', '--cli-input-json', JSON.stringify(pedido));
  const arn = arnExecucao(run?.arn, id);
  resumo(`Teste inicial agendado: ${arn}. Consulte as evidências após a conclusão.`);
  return arn;
}

export async function executar(plano, resumo, api = aws, arquivoAws = transferir, pausa = esperar, temporario = process.env.RUNNER_TEMP, consultar = fetch) {
  const farm = (...args) => api('devicefarm', ...args);
  const { accountSettings } = farm('get-account-settings');
  resumo(franquia(accountSettings));
  if (plano.teste) validarFranquia(accountSettings);
  if (!plano.run && !plano.nome) return;
  const pilha = api('cloudformation', 'describe-stacks', '--stack-name', 'macuxi-fdv-device-farm');
  const projeto = pilha.Stacks[0].Outputs.find(o => o.OutputKey === 'ProjetoArn')?.OutputValue;
  const id = projeto?.slice((prefixo + 'project:').length);
  if (!projeto?.startsWith(prefixo + 'project:') || !uuid.test(id) || farm('get-project', '--arn', projeto).project?.arn !== projeto)
    throw new Error('Projeto de homologação inválido.');

  if (plano.run) {
    if (!plano.run.startsWith(prefixo + 'run:' + id + '/')) throw new Error('Execução de outro projeto.');
    // ListRuns já é autorizado no projeto, mesmo quando GetRun é recusado.
    const { runs } = farm('list-runs', '--arn', projeto);
    const run = runs.find(r => r.arn === plano.run);
    if (run?.arn !== plano.run || run.status !== 'COMPLETED') throw new Error('Execução ainda não concluída.');
    const dir = join(temporario, 'evidencias-fdv');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    let n = 0, pacotes = 0;
    for (const categoria of ['SCREENSHOT', 'FILE']) {
      const { artifacts } = farm('list-artifacts', '--arn', plano.run, '--type', categoria);
      for (const a of artifacts) {
        const ext = a.extension?.toLowerCase();
        // No ambiente personalizado o Device Farm também entrega o diretório de
        // evidências em ZIP. Não extrair nem executar conteúdo fornecido pela AWS.
        if (a.type === 'CUSTOMER_ARTIFACT' && ext === 'zip' && run.type === 'APPIUM_NODE') {
          await arquivoAws(a.url, join(dir, `appium-${++pacotes}.zip`));
          continue;
        }
        if (!(a.type === 'SCREENSHOT' && ['png', 'jpg', 'jpeg'].includes(ext)) && !(['VIDEO', 'VIDEO_LOG'].includes(a.type) && ext === 'mp4')) continue;
        await arquivoAws(a.url, join(dir, `${++n}.${ext}`));
      }
    }
    if (!n && !pacotes) throw new Error('Sem capturas ou vídeos para a execução.');
    resumo(`Execução ${plano.run} — ${resultado(run)} — ${n} arquivos visuais — ${pacotes} pacote(s) Appium.`);
    return;
  }

  const conferirGrupo = proprios => conferirFaixa(plano, farm, projeto, arn => arnExecucao(arn, id), validarFranquia, proprios);
  let pendentes;
  if (plano.rodadas) {
    const vistos = conferirGrupo();
    for (const [nome, arn] of vistos) resumo(nome + ' — Já agendado: ' + arn);
    pendentes = plano.rodadas.filter(p => !vistos.has(p.teste));
    if (!pendentes.length) return;
  } else if (plano.teste && jaAgendado(farm, projeto, id, plano.teste, resumo)) return;
  if (plano.appium && !plano.isolado) {
    const { falha } = await saude(consultar);
    if (falha) throw new Error('Appium sem agendamento. Homologação com ' + falha + '.');
  }
  const hash = createHash('sha256');
  for await (const parte of createReadStream(plano.arquivo)) hash.update(parte);
  const digest = hash.digest('hex');
  if (plano.isolado) {
    let confere = false;
    try {
      confere = readFileSync(join(temporario, 'isolado.ok'), 'utf8').trim() === plano.teste + ' ' + digest;
    } catch { /* Sem aprovação do ensaio local. */ }
    if (!confere) throw new Error('APK isolado sem validação local correspondente.');
  }
  const nome = plano.nome + (plano.isolado ? '-Isolado' : '') + '.apk';
  const enviar = material => enviarArquivo(farm, projeto, id, arquivoAws, pausa, material);
  const appArn = await enviar({ nome, arquivo: plano.arquivo, tipoUpload: 'ANDROID_APP' });
  resumo(`${nome} — SHA-256 ${digest} — ${appArn}`);
  if (!plano.teste) return;
  if (plano.rodadas) return executarFaixa(plano, pendentes, temporario, appArn, enviar, conferirGrupo, pausa,
    (p, test) => agendar(farm, projeto, id, p, appArn, resumo, test), resumo);
  let test;
  if (plano.appium) {
    const materiais = pacoteAppium(temporario, plano.variante, plano.isolado, plano);
    const [testPackageArn, testSpecArn] = await Promise.all(materiais.map(enviar));
    if (new Set([testPackageArn, testSpecArn, appArn]).size !== 3) throw new Error('Identificadores de envio repetidos.');
    test = { type: 'APPIUM_NODE', testPackageArn, testSpecArn };
  }
  if (jaAgendado(farm, projeto, id, plano.teste, resumo)) return;
  validarFranquia(farm('get-account-settings').accountSettings);
  agendar(farm, projeto, id, plano, appArn, resumo, test);
}

async function enviarArquivo(farm, projeto, id, arquivoAws, pausa, { nome, arquivo, tipoUpload }) {
  const { upload } = farm('create-upload', '--project-arn', projeto, '--name', nome, '--type', tipoUpload, '--content-type', tipo);
  const inicio = prefixo + 'upload:' + id + '/';
  if (!upload?.arn?.startsWith(inicio) || !uuid.test(upload.arn.slice(inicio.length))) throw new Error('Upload de outro projeto.');
  await arquivoAws(upload.url, null, arquivo);
  let listar = false;
  for (let i = 0; i < 48; i++) {
    let atual;
    if (!listar) {
      try {
        atual = farm('get-upload', '--arn', upload.arn).upload;
      } catch {
        listar = true;
      }
    }
    if (listar) {
      const { uploads } = farm('list-uploads', '--arn', projeto, '--type', tipoUpload);
      atual = uploads.find(u => u.arn === upload.arn);
      if (!atual) {
        await pausa(5000);
        continue;
      }
    }
    if (atual?.arn !== upload.arn || atual.type !== tipoUpload) throw new Error('Upload divergente.');
    if (atual.status === 'SUCCEEDED') return upload.arn;
    if (!['INITIALIZED', 'PROCESSING'].includes(atual.status)) throw new Error((tipoUpload === 'ANDROID_APP' ? 'APK' : tipoUpload) + ' recusado pelo Device Farm.');
    await pausa(5000);
  }
  throw new Error('Tempo esgotado ao conferir o envio.');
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
