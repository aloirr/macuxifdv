/**
 * Processo do despachante da outbox (`pnpm --filter api worker`; ADR 0007, "Implementação (T-0022)").
 * Processo SEPARADO da API: dois pools — `macuxi_worker` (lê e marca `plataforma.evento` de todos os tenants) e
 * `macuxi_app` (licenças e handlers em `comTenant`). Senhas só no `.env` (`MACUXI_PG_WORKER_SENHA`, `MACUXI_PG_APP_SENHA`;
 * no Postgres local do db/docker-compose.yml valem as padrão). Falha fechada: não sobe com papel errado.
 * Variáveis: `MACUXI_DESPACHANTE_INTERVALO_MS` (padrão 1000), `MACUXI_DESPACHANTE_LOTE` (padrão 20),
 * `MACUXI_API_LOG` (nível do log), e as dos handlers (ex.: `MACUXI_PUSH_ATIVO=1` liga o push do Core).
 * T-0078: a cada `MACUXI_METRICAS_INTERVALO_MS` (padrão 5 min; 0 desliga) registra o resumo da outbox (`tipo: metricas`,
 * só contagens) e, se passar do limite (`observabilidade.ts`), a mesma linha em `warn` com `alertas`.
 * ADR 0022: o agendador das tarefas periódicas dos módulos (`ModuloApi.tarefas`, a cada 15 min, por tenant ativo) roda
 * aqui também; os tenants vêm de `plataforma.tenants_ativos()` (papel `macuxi_worker`). Sem a função no banco (migração
 * ainda não aplicada) ou sem tarefa instalada, o agendador não liga e o despachante segue.
 * T-0094 (ADR 0032; desenho §10 item 3): o despachante da outbox de e-mail (`plataforma.email_saida`) roda aqui também, no mesmo
 * pool do `macuxi_worker`, com o adaptador da configuração (`MACUXI_SMTP_*` ou `MACUXI_EMAIL_ARQUIVO_DIR`; chave HKDF do
 * `MACUXI_JWT_SEGREDO`, o mesmo da API). Sem adaptador: desligado. Variável: `MACUXI_EMAIL_INTERVALO_MS` (padrão 5000).
 * T-0158 (ADR 0043; `diagnosticos-worker.ts`): com `MACUXI_DIAGNOSTICOS=1` (padrão DESLIGADO) e a migração 0058 no banco, o
 * alerta (recado automático do remetente `diagnostico`, só com `MACUXI_RECADOS_TOKEN_SERVIDOR`; sem ele as linhas viram
 * `desligado`) e o expurgo de 90 dias rodam aqui também. `MACUXI_DIAGNOSTICOS_INTERVALO_MS` (padrão 60000) e
 * `MACUXI_DIAGNOSTICOS_PORTAL_URL` (base do link do recado; padrão pela `MACUXI_HOSTS_ANTIGOS`, `ENDERECOS_WEB` e
 * `urlPortalDiagnosticos` em `config.ts`, ADR 0071 decisão 8).
 * ADR 0054 (`sync-pacotes-gerador.ts`): com `MACUXI_SYNC_PACOTES=1` (padrão DESLIGADO) e a migração 0074 no banco, o gerador do
 * pacote pronto da primeira carga roda aqui também, a cada `MACUXI_SYNC_PACOTES_INTERVALO_MS` (padrão 60000), num pool próprio do
 * `macuxi_worker` (2 conexões: a trava de sessão da partição segura uma durante a geração). Arquivos no mesmo armazenamento das
 * fotos (`MACUXI_ARQUIVOS_DRIVER`; no disco, o mesmo `MACUXI_ARQUIVOS_DIR` da API), montados em `MACUXI_SYNC_PACOTES_DIR_TEMP`
 * (padrão: a pasta temporária do sistema). Variável inválida = o worker não sobe (falha fechada).
 * T-0174 (ADR 0058; `trabalhos.ts`): o laço dos trabalhos sob demanda dos módulos (`ModuloApi.trabalhos`, ex.: o lote de fotos do
 * Catálogo) roda aqui também, com o mesmo armazenamento de arquivos da API. Liga só com trabalho instalado e a função
 * `plataforma.trabalho_reservar` no banco (migração 0079). Variáveis: `MACUXI_TRABALHOS_INTERVALO_MS` (padrão 2000) e
 * `MACUXI_TRABALHOS_TMP` (pasta dos temporários do ZIP; padrão o temporário do sistema; precisa de ~600 MB livres por lote).
 * T-0200 (`expurgo-arquivos.ts`): remove da guarda os bytes dos arquivos descartados (a 4ª foto do item, RN-CORE-81), a cada
 * `MACUXI_EXPURGO_ARQUIVOS_MS` (padrão 600000; 0 desliga). Liga só com `plataforma.arquivos_descartados` (0110) no banco.
 * T-0227 (ADR 0089; `consumidor-erp-agendador.ts`): laço periódico do consumidor REST do Macuxi ERP (webhooks recebidos,
 * deltas na ordem canônica `ORDEM_DELTA_RECURSOS_ERP` e filas de saída). Variável: `MACUXI_CONSUMIDOR_ERP_INTERVALO_MS`
 * (padrão 30000; 0 desliga). Fica inativo sem `MACUXI_CHAVE_SEGREDOS_V*` ou sem a migração 0123 no banco.
 */
import { lerConfigApp, urlApp, urlWorker } from '@macuxi/db';
import pg from 'pg';
import pino from 'pino';
import { criarAgendador } from './agendador';
import type { ArmazenamentoArquivos } from './arquivos';
import { lerArmazenamentoDoAmbiente } from './armazenamento-s3';
import { CAMINHOS_REDIGIDOS_LOG, diagnosticosLigados, lerConfigSyncPacotes, syncPacotesLigados, urlPortalDiagnosticos } from './config';
import { criarAgendadorConsumidorErp, lerIntervaloConsumidorErpMs, SQL_EXISTE_CONSUMIDOR_ERP } from './consumidor-erp-agendador';
import { criarWorkerDiagnosticos, SQL_EXISTE_0058 } from './diagnosticos-worker';
import { criarBancoApp } from './banco';
import { CONCORRENCIA_PADRAO, criarDespachante, LOTE_PADRAO, MAX_TENTATIVAS_PADRAO, verificarPapelWorker } from './despachante';
import { criarCifraEmail, criarDespachanteEmail, criarTransporteDaConfig, descreverConfigEmail, lerConfigEmail } from './email';
import { MODULOS_API } from './modulos';
import { mensagemSegura, serializarErro } from './log-seguro';
import { registrarMetricasWorker, SQL_RESUMO_OUTBOX } from './observabilidade';
import { criarClienteRecadosGithub } from './recados-github';
import { armazenamentoPacotesSyncDoAmbiente } from './sync-pacotes';
import { criarGeradorPacotes, criarRepositorioPacotesSql } from './sync-pacotes-gerador';
import { criarLacoTrabalhos } from './trabalhos';
import { expurgarRastreamento, INTERVALO_EXPURGO_MS, SQL_EXISTE_EXPURGO } from './expurgo-rastreamento';
import { expurgarArquivos, INTERVALO_EXPURGO_ARQUIVOS_MS, SQL_EXISTE_EXPURGO_ARQUIVOS } from './expurgo-arquivos';
import {
  expurgarOutbox,
  expurgarRetencaoIntegracao,
  INTERVALO_EXPURGO_RETENCAO_MS,
  SQL_EXISTE_EXPURGO_INTEGRACAO,
  SQL_EXISTE_EXPURGO_OUTBOX,
} from './expurgo-retencao';
import { iniciarZerarEmpresa } from './empresa-zerar-worker';
import { detectarModoServidor } from './setup/estado';

// ADR 0066: a mesma redação da API (a coleta na API do ERP roda aqui, com a credencial decifrada em memória)
const log = pino({
  level: process.env.MACUXI_API_LOG ?? 'info',
  base: { processo: 'despachante' },
  redact: { paths: [...CAMINHOS_REDIGIDOS_LOG], censor: '[omitido]' },
  serializers: { err: serializarErro },
});

const modoWorker = detectarModoServidor(process.env);
if (modoWorker !== 'operacao') {
  log.info({ modo: modoWorker }, 'despachante em espera limpa aguardando ativacao do banco de dados');
  const espera = setInterval(() => undefined, 60_000);
  const encerrarEspera = () => {
    clearInterval(espera);
    process.exit(0);
  };
  process.on('SIGINT', encerrarEspera);
  process.on('SIGTERM', encerrarEspera);
} else {
const cfg = lerConfigApp(); // carrega o .env (raiz e db/); fora do local não exige a senha do admin

// o lote fica travado no worker enquanto os handlers rodam: sem idle_in_transaction curto aqui
// 3 conexões: o lote travado do despachante, o e-mail/diagnósticos e o laço dos trabalhos (ADR 0058)
const poolWorker = new pg.Pool({ connectionString: urlWorker(cfg), max: 3, options: '-c statement_timeout=30000' });
const poolApp = new pg.Pool({
  connectionString: urlApp(cfg),
  max: Number(process.env.MACUXI_DESPACHANTE_POOL ?? 8),
  options: '-c idle_in_transaction_session_timeout=60000 -c statement_timeout=30000',
});
const app = criarBancoApp(poolApp);

async function principal(): Promise<void> {
  await verificarPapelWorker(poolWorker);
  await app.verificar();
  const despachante = criarDespachante({
    worker: poolWorker,
    app,
    modulos: MODULOS_API,
    lote: Number(process.env.MACUXI_DESPACHANTE_LOTE ?? LOTE_PADRAO),
    concorrencia: Number(process.env.MACUXI_DESPACHANTE_CONCORRENCIA ?? CONCORRENCIA_PADRAO),
    log: {
      info: (o, msg) => log.info(o, msg),
      warn: (o, msg) => log.warn(o, msg),
      error: (o, msg) => log.error(o, msg),
    },
  });
  log.info({ eventos: despachante.eventos() }, 'despachante no ar');
  const execucao = despachante.iniciar({ intervaloMs: Number(process.env.MACUXI_DESPACHANTE_INTERVALO_MS ?? 1_000) });
  const registrarMetricas = () =>
    registrarMetricasWorker(async () => (await poolWorker.query(SQL_RESUMO_OUTBOX, [despachante.eventos(), MAX_TENTATIVAS_PADRAO])).rows[0], log);
  const intervaloMetricas = Number(process.env.MACUXI_METRICAS_INTERVALO_MS ?? 300_000);
  const timerMetricas = intervaloMetricas > 0 ? setInterval(() => void registrarMetricas(), intervaloMetricas) : undefined;
  timerMetricas?.unref();
  const agendamento = await iniciarAgendador();
  const consumidorErp = await iniciarConsumidorErp();
  const envioEmail = iniciarEmail();
  const diagnosticos = await iniciarDiagnosticos();
  const pacotesSync = await iniciarPacotesSync();
  const trabalhos = await iniciarTrabalhos();
  const expurgo = await iniciarExpurgoRastreamento();
  const expurgoArquivos = await iniciarExpurgoArquivos();
  const expurgoOutbox = await iniciarExpurgoOutbox();
  const expurgoIntegracao = await iniciarExpurgoIntegracao();
  const zerar = iniciarZerarEmpresa(urlWorker(cfg), log); // ADR 0068
  const encerrar = async () => {
    expurgo?.parar();
    expurgoArquivos?.parar();
    expurgoOutbox?.parar();
    expurgoIntegracao?.parar();
    await zerar.parar();
    if (timerMetricas) clearInterval(timerMetricas);
    await trabalhos?.parar();
    await consumidorErp?.parar();
    await agendamento?.parar();
    await envioEmail?.parar();
    await diagnosticos?.parar();
    await pacotesSync?.parar();
    await execucao.parar();
    await Promise.all([poolWorker.end(), poolApp.end()]);
    process.exit(0);
  };
  process.on('SIGINT', encerrar);
  process.on('SIGTERM', encerrar);
}

/** T-0094: despachante da outbox de e-mail (falha fechada: configuração inválida derruba o worker na subida). */
function iniciarEmail(): { parar(): Promise<void> } | undefined {
  const logEmail = {
    info: (o: Record<string, unknown>, msg?: string) => log.info(o, msg),
    warn: (o: Record<string, unknown>, msg?: string) => log.warn(o, msg),
    error: (o: Record<string, unknown>, msg?: string) => log.error(o, msg),
  };
  const config = lerConfigEmail(process.env);
  log.info({ tipo: 'email', ...descreverConfigEmail(config), avisos: config.avisos }, 'e-mail transacional');
  const transporte = criarTransporteDaConfig(config, { log: logEmail });
  if (!transporte) return undefined;
  const despachante = criarDespachanteEmail({ worker: poolWorker, transporte, cifra: criarCifraEmail(config.chave), remetente: config.remetente, apresentacao: config.apresentacao, log: logEmail });
  return despachante.iniciar({ intervaloMs: Number(process.env.MACUXI_EMAIL_INTERVALO_MS ?? 5_000) });
}

/**
 * T-0158: alerta e expurgo dos diagnósticos. Desligado sem `MACUXI_DIAGNOSTICOS=1` ou sem a 0058 no banco (o despachante segue).
 * O token do repositório de recados fica só na memória deste processo (nunca em log).
 */
async function iniciarDiagnosticos(): Promise<{ parar(): Promise<void> } | undefined> {
  if (!diagnosticosLigados(process.env)) return undefined;
  const existe = await poolWorker.query<{ ok: boolean }>(SQL_EXISTE_0058);
  if (!existe.rows[0]?.ok) {
    log.warn({ tipo: 'diagnostico' }, 'diagnósticos desligados: falta a migração 0058 no banco');
    return undefined;
  }
  const token = (process.env.MACUXI_RECADOS_TOKEN_SERVIDOR ?? '').trim();
  const logDiag = {
    info: (o: Record<string, unknown>, msg?: string) => log.info(o, msg),
    warn: (o: Record<string, unknown>, msg?: string) => log.warn(o, msg),
    error: (o: Record<string, unknown>, msg?: string) => log.error(o, msg),
  };
  let armazenamento: ArmazenamentoArquivos | null = null;
  try {
    armazenamento = lerArmazenamentoDoAmbiente(process.env).armazenamento;
  } catch (e) {
    // sem armazenamento o expurgo apaga as linhas e não os bytes: avisa e segue (o despachante não cai por isso)
    log.warn({ tipo: 'diagnostico', erro: mensagemSegura(e) }, 'diagnósticos sem armazenamento de arquivos: o expurgo não remove os bytes dos prints');
  }
  const w = criarWorkerDiagnosticos({
    worker: poolWorker,
    recados: token ? criarClienteRecadosGithub({ token }) : null,
    armazenamento,
    urlPortal: urlPortalDiagnosticos(process.env),
    log: logDiag,
  });
  log.info({ tipo: 'diagnostico', alerta: token ? 'ligado' : 'desligado' }, 'diagnósticos no ar (alerta e expurgo)');
  return w.iniciar({ intervaloMs: Number(process.env.MACUXI_DIAGNOSTICOS_INTERVALO_MS ?? 60_000) });
}

/**
 * ADR 0054: gerador do pacote pronto da primeira carga. Desligado sem `MACUXI_SYNC_PACOTES=1`, sem a 0074 no banco ou sem módulo
 * com entidade no pacote (o despachante segue). Configuração inválida derruba o worker na subida (falha fechada).
 */
async function iniciarPacotesSync(): Promise<{ parar(): Promise<void> } | undefined> {
  if (!syncPacotesLigados(process.env)) return undefined;
  const config = lerConfigSyncPacotes(process.env);
  const { armazenamento, descricao } = armazenamentoPacotesSyncDoAmbiente(process.env);
  const existe = await poolWorker.query<{ ok: boolean }>("select to_regclass('plataforma.sync_pacote_pedido') is not null as ok");
  if (!existe.rows[0]?.ok) {
    log.warn({ tipo: 'sync_pacotes' }, 'pacotes da primeira carga desligados: falta a migração 0074 no banco');
    return undefined;
  }
  const poolPacotes = new pg.Pool({ connectionString: urlWorker(cfg), max: 2, options: '-c statement_timeout=30000' });
  const gerador = criarGeradorPacotes({
    app,
    repositorio: criarRepositorioPacotesSql(poolPacotes),
    modulos: MODULOS_API,
    armazenamento,
    ...(config.dirTemp ? { dirTemp: config.dirTemp } : {}),
    log: {
      info: (o, msg) => log.info({ tipo: 'sync_pacotes', ...o }, msg),
      warn: (o, msg) => log.warn({ tipo: 'sync_pacotes', ...o }, msg),
      error: (o, msg) => log.error({ tipo: 'sync_pacotes', ...o }, msg),
    },
  });
  if (gerador.modulos().length === 0) {
    await poolPacotes.end();
    log.info({ tipo: 'sync_pacotes' }, 'pacotes da primeira carga: nenhum módulo com entidade no pacote');
    return undefined;
  }
  log.info({ tipo: 'sync_pacotes', armazenamento: descricao, modulos: gerador.modulos() }, 'gerador de pacotes no ar');
  const execucao = gerador.iniciar({ intervaloMs: config.intervaloMs });
  return {
    async parar() {
      await execucao.parar();
      await poolPacotes.end();
    },
  };
}

/** ADR 0058: liga o laço dos trabalhos sob demanda se houver trabalho instalado e a migração 0079 no banco. */
async function iniciarTrabalhos(): Promise<{ parar(): Promise<void> } | undefined> {
  const logTrab = {
    info: (o: Record<string, unknown>, msg?: string) => log.info({ tipo: 'trabalho', ...o }, msg),
    warn: (o: Record<string, unknown>, msg?: string) => log.warn({ tipo: 'trabalho', ...o }, msg),
    error: (o: Record<string, unknown>, msg?: string) => log.error({ tipo: 'trabalho', ...o }, msg),
  };
  let armazenamento: ArmazenamentoArquivos | null = null;
  try {
    armazenamento = lerArmazenamentoDoAmbiente(process.env).armazenamento;
  } catch (e) {
    // sem armazenamento a fatia falha e volta com espera (o despachante não cai por isso)
    logTrab.warn({ erro: mensagemSegura(e) }, 'trabalhos sem armazenamento de arquivos');
  }
  const laco = criarLacoTrabalhos({ worker: poolWorker, app, modulos: MODULOS_API, armazenamento, log: logTrab });
  if (laco.trabalhos().length === 0) return undefined;
  const existe = await poolWorker.query<{ ok: boolean }>("select to_regprocedure('plataforma.trabalho_reservar(text,integer)') is not null as ok");
  if (!existe.rows[0]?.ok) {
    logTrab.warn({ trabalhos: laco.trabalhos() }, 'trabalhos desligados: falta a migração 0079 no banco');
    return undefined;
  }
  logTrab.info({ trabalhos: laco.trabalhos(), processo: laco.processo }, 'trabalhos no ar');
  return laco.iniciar();
}

/** ADR 0022: liga o agendador se houver tarefa instalada e a função de tenants ativos existir no banco. */
async function iniciarAgendador(): Promise<{ parar(): Promise<void> } | undefined> {
  const agendador = criarAgendador({
    app,
    modulos: MODULOS_API,
    tenantsAtivos: async () => (await poolWorker.query<{ id: string }>('select id from plataforma.tenants_ativos()')).rows.map((r) => r.id),
    log: {
      info: (o, msg) => log.info(o, msg),
      warn: (o, msg) => log.warn(o, msg),
      error: (o, msg) => log.error(o, msg),
    },
  });
  if (agendador.tarefas().length === 0) return undefined;
  const existe = await poolWorker.query<{ ok: boolean }>("select to_regprocedure('plataforma.tenants_ativos()') is not null as ok");
  if (!existe.rows[0]?.ok) {
    log.warn({ tarefas: agendador.tarefas() }, 'agendador desligado: falta plataforma.tenants_ativos() no banco');
    return undefined;
  }
  log.info({ tarefas: agendador.tarefas() }, 'agendador no ar');
  return agendador.iniciar();
}

/**
 * T-0227 (ADR 0089): liga o laço periódico do consumidor REST do Macuxi ERP. Fica inativo se `MACUXI_CONSUMIDOR_ERP_INTERVALO_MS=0`,
 * se `MACUXI_CHAVE_SEGREDOS_V*` estiver ausente/inválida ou se a migração 0123 ainda não tiver sido aplicada.
 */
async function iniciarConsumidorErp(): Promise<{ parar(): Promise<void> } | undefined> {
  const intervaloMs = lerIntervaloConsumidorErpMs(process.env);
  if (intervaloMs === 0) {
    log.info({ tipo: 'consumidor_erp' }, 'consumidor REST do Macuxi ERP desligado por MACUXI_CONSUMIDOR_ERP_INTERVALO_MS=0');
    return undefined;
  }
  const agendador = criarAgendadorConsumidorErp({
    app,
    modulos: MODULOS_API,
    tenantsAtivos: async () => (await poolWorker.query<{ id: string }>('select id from plataforma.tenants_ativos()')).rows.map((r) => r.id),
    envSegredos: () => process.env,
    intervaloMs,
    log: {
      info: (o, msg) => log.info(o, msg),
      warn: (o, msg) => log.warn(o, msg),
      error: (o, msg) => log.error(o, msg),
    },
  });
  if (!agendador.ativo()) {
    log.info({ tipo: 'consumidor_erp' }, 'consumidor REST do Macuxi ERP inativo: MACUXI_CHAVE_SEGREDOS_V* não definida ou inválida');
    return undefined;
  }
  const existe = await poolWorker.query<{ ok: boolean }>(SQL_EXISTE_CONSUMIDOR_ERP);
  if (!existe.rows[0]?.ok) {
    log.warn({ tipo: 'consumidor_erp' }, 'consumidor REST do Macuxi ERP desligado: falta migração 0027/0123 no banco');
    return undefined;
  }
  log.info({ tipo: 'consumidor_erp', intervalo_ms: intervaloMs }, 'consumidor REST do Macuxi ERP no ar');
  return agendador.iniciar();
}

/** ADR 0061 (tracking §5.4): expurgo diário do rastreamento; só liga com a função da 0089 no banco. Log só com contagens. */
async function iniciarExpurgoRastreamento(): Promise<{ parar(): void } | undefined> {
  const existe = await poolWorker.query<{ ok: boolean }>(SQL_EXISTE_EXPURGO);
  if (!existe.rows[0]?.ok) {
    log.info({}, 'expurgo do rastreamento desligado: falta core.expurgar_rastreamento no banco');
    return undefined;
  }
  let rodando = false;
  const rodar = async () => {
    if (rodando) return;
    rodando = true;
    try {
      log.info({ tipo: 'expurgo_rastreamento', ...(await expurgarRastreamento(poolWorker, new Date())) }, 'expurgo do rastreamento');
    } catch (e) {
      log.warn({ tipo: 'expurgo_rastreamento', erro: mensagemSegura(e) }, 'expurgo do rastreamento falhou; tenta no próximo dia');
    } finally {
      rodando = false;
    }
  };
  void rodar();
  const timer = setInterval(() => void rodar(), INTERVALO_EXPURGO_MS);
  timer.unref();
  return { parar: () => clearInterval(timer) };
}

/**
 * T-0200 (RN-CORE-81): a cada `MACUXI_EXPURGO_ARQUIVOS_MS` (padrão 10 min; 0 desliga) remove da guarda os bytes dos arquivos
 * descartados. Só liga com `plataforma.arquivos_descartados` (0110) no banco e com armazenamento. Log só com contagens.
 */
async function iniciarExpurgoArquivos(): Promise<{ parar(): void } | undefined> {
  const intervalo = Number(process.env.MACUXI_EXPURGO_ARQUIVOS_MS ?? INTERVALO_EXPURGO_ARQUIVOS_MS);
  if (!(intervalo > 0)) return undefined;
  const existe = await poolWorker.query<{ ok: boolean }>(SQL_EXISTE_EXPURGO_ARQUIVOS);
  if (!existe.rows[0]?.ok) {
    log.info({}, 'expurgo de arquivos desligado: falta plataforma.arquivos_descartados no banco');
    return undefined;
  }
  let armazenamento: ArmazenamentoArquivos;
  try {
    armazenamento = lerArmazenamentoDoAmbiente(process.env).armazenamento;
  } catch (e) {
    log.warn({ tipo: 'expurgo_arquivos', erro: mensagemSegura(e) }, 'expurgo de arquivos desligado: sem armazenamento de arquivos');
    return undefined;
  }
  let rodando = false;
  const rodar = async () => {
    if (rodando) return;
    rodando = true;
    try {
      const r = await expurgarArquivos(poolWorker, armazenamento);
      if (r.removidos > 0 || r.falhas > 0) log.info({ tipo: 'expurgo_arquivos', ...r }, 'expurgo de arquivos');
    } catch (e) {
      log.warn({ tipo: 'expurgo_arquivos', erro: mensagemSegura(e) }, 'expurgo de arquivos falhou; tenta no próximo laço');
    } finally {
      rodando = false;
    }
  };
  void rodar();
  const timer = setInterval(() => void rodar(), intervalo);
  timer.unref();
  return { parar: () => clearInterval(timer) };
}

/** 1D-07 (0011): expurgo diário de eventos já publicados e consumidos na outbox após a retenção do tenant. */
async function iniciarExpurgoOutbox(): Promise<{ parar(): void } | undefined> {
  const intervalo = Number(process.env.MACUXI_EXPURGO_RETENCAO_MS ?? INTERVALO_EXPURGO_RETENCAO_MS);
  if (!(intervalo > 0)) return undefined;
  const existe = await poolWorker.query<{ ok: boolean }>(SQL_EXISTE_EXPURGO_OUTBOX);
  if (!existe.rows[0]?.ok) {
    log.info({}, 'expurgo da outbox desligado: falta plataforma.expurgar_outbox no banco');
    return undefined;
  }
  let rodando = false;
  const rodar = async () => {
    if (rodando) return;
    rodando = true;
    try {
      const r = await expurgarOutbox(poolWorker, new Date());
      if (r.evento > 0 || r.evento_consumo > 0) log.info({ tipo: 'expurgo_outbox', ...r }, 'expurgo da outbox');
    } catch (e) {
      log.warn({ tipo: 'expurgo_outbox', erro: mensagemSegura(e) }, 'expurgo da outbox falhou; tenta no próximo ciclo');
    } finally {
      rodando = false;
    }
  };
  void rodar();
  const timer = setInterval(() => void rodar(), intervalo);
  timer.unref();
  return { parar: () => clearInterval(timer) };
}

/** 1D-07 (0010/0124): expurgo diário da retenção da integração (staging, idempotencia_api e payloads expirados). */
async function iniciarExpurgoIntegracao(): Promise<{ parar(): void } | undefined> {
  const intervalo = Number(process.env.MACUXI_EXPURGO_RETENCAO_MS ?? INTERVALO_EXPURGO_RETENCAO_MS);
  if (!(intervalo > 0)) return undefined;
  const existe = await poolWorker.query<{ ok: boolean }>(SQL_EXISTE_EXPURGO_INTEGRACAO);
  if (!existe.rows[0]?.ok) {
    log.info({}, 'expurgo da integracao desligado: falta integracao.expurgar_retencao no banco');
    return undefined;
  }
  let rodando = false;
  const rodar = async () => {
    if (rodando) return;
    rodando = true;
    try {
      const r = await expurgarRetencaoIntegracao(poolWorker, new Date());
      if (r.total > 0) log.info({ tipo: 'expurgo_integracao', ...r }, 'expurgo da integracao');
    } catch (e) {
      log.warn({ tipo: 'expurgo_integracao', erro: mensagemSegura(e) }, 'expurgo da integracao falhou; tenta no próximo ciclo');
    } finally {
      rodando = false;
    }
  };
  void rodar();
  const timer = setInterval(() => void rodar(), intervalo);
  timer.unref();
  return { parar: () => clearInterval(timer) };
}

principal().catch(async (e: unknown) => {
  log.error({ erro: mensagemSegura(e) }, 'o despachante não subiu');
  await Promise.all([poolWorker.end(), poolApp.end()]).catch(() => undefined);
  process.exit(1);
});
}
