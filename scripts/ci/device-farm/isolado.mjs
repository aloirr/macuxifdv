// Executado em processo próprio. Recebe apenas o diretório do pacote e a variante.
// Nenhuma URL, senha ou base persistente é aceita do ambiente.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as pausa } from 'node:timers/promises';
import { iniciar, observarLoginLocal, saude, simularDisponibilidade } from './roteiro.mjs';
import { distribuir, selecionar, loteDoHost } from './plano.mjs';
import { arquivoPdf, documento } from './documento.mjs';

const host = '127.0.0.1', porta = 18443;
const senha = () => 'T!' + randomBytes(14).toString('hex');
// O fetch do React Native acrescenta ?_=<milissegundos> ao GET com cache: 'no-store'.
const rotaPdf = new RegExp('^/v1/arquivos/' + arquivoPdf + '(?:\\?_=[0-9]{13})?$');

function consultar(ca, caminho, corpo, token) {
  return new Promise((ok, falhar) => {
    const req = request({ host, port: porta, ca, path: '/v1/' + caminho,
      method: corpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) },
      signal: AbortSignal.timeout(8000) }, res => {
      const partes = [];
      res.on('error', falhar);
      res.on('data', parte => partes.push(parte));
      res.on('end', () => ok(new Response(Buffer.concat(partes), { status: res.statusCode })));
    });
    req.on('error', falhar);
    req.end(corpo && JSON.stringify(corpo));
  });
}

// Só o tráfego da consulta da própria variante conta como prova de rede.
// Uma resposta iniciada antes da interrupção não vale como reconexão.
export function controleRede(variante) {
  const consultasVersao = { interrompidas: 0, respondidas: 0 };
  let desligado = false, ciclo = 0;
  return {
    consultasVersao,
    offline(valor) { desligado = valor; ciclo++; },
    interromper(req, res) {
      const versao = req.method === 'GET' && req.url === '/v1/app/versao?variante=' + variante + '&contrato=3';
      if (desligado) {
        if (versao) consultasVersao.interrompidas++;
        req.destroy();
        return true;
      }
      if (versao) {
        const inicio = ciclo;
        res.once('finish', () => {
          if (inicio === ciclo && res.statusCode === 200) consultasVersao.respondidas++;
        });
      }
      return false;
    },
  };
}

// Lê só a API descartável. A projeção da aprovação e o catálogo precisam estar
// acessíveis ao perfil pelo contrato do app, não apenas gravados no banco.
export async function validarMassaVisual(perfil, ler, aguardar = pausa) {
  for (let i = 0; ; i++) {
    const { itens } = await ler('sync/pull?entidade=produto_conteudo');
    const modelos = itens.filter(x => !x.deleted_at && ['Fiat Uno','Fiat Palio','Ford Fiesta']
      .every(nome => x.aplicacao?.includes(nome)));
    if (new Set(modelos.map(x => x.produto_id)).size === 3) break;
    if (i === 10) throw Error('Modelos de teste indisponíveis.');
    await aguardar(500);
  }
  const { items } = await ler('catalogo/produtos');
  const saldo = sku => items.find(i => i.erp_code === sku)?.availability;
  const filiais = ['vendedor','supervisor'].includes(perfil) ? 2 : 1;
  if (saldo('ALFA-001')?.by_branch?.length !== filiais || saldo('ALFA-002')?.quantity !== 0 ||
      saldo('ALFA-002')?.band !== 'sem_estoque') throw Error('Saldos de teste divergentes.');
  if (perfil === 'gerente' || perfil === 'supervisor') {
    const { itens } = await ler('gestor/aprovacoes');
    if (perfil === 'gerente' ? itens.length !== 1 || !itens[0].pode_decidir : itens.length !== 0)
      throw Error('Fila de aprovação incompatível.');
  }
}

async function executar() {
  const dir = process.cwd();
  const limite = Date.now() + 235000;
  const { variante, versao, sha, lote: autorizado, aparelhos } = JSON.parse(readFileSync('app.json'));
  const lote = loteDoHost(autorizado, process.argv.slice(2));
  const numero = process.env.DEVICEFARM_JOB_NUMBER;
  const parte = lote ? distribuir(selecionar(variante, lote, aparelhos), numero) : null;
  if (!['campo', 'gestao'].includes(variante)) throw Error();
  const validar = process.argv[2] === '--validar';
  const udid = process.env.DEVICEFARM_DEVICE_UDID;
  if (!validar && (!udid || !process.env.DEVICEFARM_APP_PATH)) throw Error();
  const temp = mkdtempSync(join(tmpdir(), 'fdv-pg-'));
  const pg = (cmd, ...args) => execFileSync(join(dir, 'pg/bin', cmd), ['-D', join(temp, 'base'), ...args],
    { timeout: 45000, stdio: 'ignore', env: { PATH: process.env.PATH, LC_ALL: 'C' } });
  const conexao = ['-s', udid, 'reverse'];
  let subiu = false, ligado = false, servidor, api;
  let etapa = 'inicialização do PostgreSQL';
  try {
    const admin = senha();
    writeFileSync(join(temp, 'senha'), admin, { mode: 0o600 });
    pg('initdb', '-U', 'postgres', '-A', 'scram-sha-256', '--pwfile=' + join(temp, 'senha'), '--no-locale', '-E', 'UTF8');
    pg('pg_ctl', '-l', join(temp, 'postgres.log'), '-o', '-h 127.0.0.1 -p 15432 -k ' + temp, '-w', 'start');
    subiu = true;
    etapa = 'migrações e dados fictícios';
    for (const chave of Object.keys(process.env)) if (chave.startsWith('MACUXI_') || chave.startsWith('PG')) delete process.env[chave];
    Object.assign(process.env, { MACUXI_PG_TESTES_URL: 'postgres://postgres:' + encodeURIComponent(admin) + '@127.0.0.1:15432/postgres',
      MACUXI_PG_MODELO: '0', MACUXI_PG_APP_SENHA: senha(), MACUXI_PG_WORKER_SENHA: senha(), MACUXI_PG_PORTAL_SENHA: senha() });
    const { criarApi } = await import(pathToFileURL(join(dir, 'db/src/api.mjs')));
    const acesso = senha();
    const iaVisual = validar || simularDisponibilidade(parte?.casos);
    api = await criarApi(variante, acesso, validar ? process.argv[3] : parte?.perfil, iaVisual);
    etapa = 'HTTPS local';
    const cert = readFileSync('localhost.crt');
    const { consultasVersao, offline, interromper } = controleRede(variante);
    servidor = createServer({ cert, key: readFileSync('localhost.key') }, async (req, res) => {
      if (interromper(req, res)) return;
      if ((lote || validar) && req.method === 'GET' && rotaPdf.test(req.url)) {
        try {
          const autenticado = await api.app.inject({ method: 'GET', url: '/v1/me/modulos',
            headers: { authorization: req.headers.authorization ?? '' } });
          if (autenticado.statusCode === 200) {
            res.writeHead(200, { 'content-type': 'application/pdf', 'cache-control': 'no-store' });
            return res.end(documento());
          }
        } catch { /* Falha fechada. */ }
        res.writeHead(401);
        return res.end();
      }
      return api.app.server.emit('request', req, res);
    });
    servidor.listen(porta, host);
    await once(servidor, 'listening');
    const estado = await saude(() => consultar(cert, 'saude'));
    if (estado.falha) throw Error();
    if (validar) {
      etapa = 'autenticação de teste';
      const r = await consultar(cert, 'auth/login', { email: api.email, senha: acesso, app: variante });
      const { access_token: token, usuario } = await r.json();
      if (r.status !== 200 || !token || usuario?.perfil !== api.perfil) throw Error();
      etapa = 'licenças da conta de teste';
      const permissoes = await consultar(cert, 'me/modulos', null, token);
      const lista = (await permissoes.json()).modulos;
      if (permissoes.status !== 200 || !api.modulos.every(id => lista.some(m => m.id === id))) throw Error();
      etapa = 'disponibilidade simulada de IA';
      const statusIa = await consultar(cert, 'vendedor/orcamentos/ia/status', null, token);
      if (api.perfil === 'promotor') {
        if (statusIa.status !== 403 && (statusIa.status !== 200 || (await statusIa.json()).disponivel !== false)) throw Error();
      } else if (statusIa.status !== 200 || (await statusIa.json()).disponivel !== true) throw Error();
      etapa = 'visor de documento de teste';
      for (const caminho of ['arquivos/' + arquivoPdf, 'arquivos/' + arquivoPdf + '?_=' + Date.now()]) {
        if ((await consultar(cert, caminho)).status !== 401) throw Error();
        const pdf = await consultar(cert, caminho, null, token);
        if (pdf.status !== 200 || !(await pdf.text()).startsWith('%PDF-')) throw Error();
      }
      etapa = 'sincronização de clientes';
      // A margem do horizonte de sincronização exclui as inserções dos últimos 2 s.
      for (let i = 0; ; i++) {
        const clientes = await consultar(cert, 'sync/pull?entidade=cliente', null, token);
        if (clientes.status !== 200) throw Error();
        if ((await clientes.json()).itens?.length) break;
        if (i === 10) throw Error();
        await pausa(500);
      }
      etapa = 'massa visual de catálogo e aprovações';
      await validarMassaVisual(api.perfil, async caminho => {
        const resposta = await consultar(cert, caminho, null, token);
        if (resposta.status !== 200) throw Error();
        return resposta.json();
      });
      console.log('API, PostgreSQL, login, sincronização e massa visual validados para ' + api.perfil + '.');
      return;
    }
    // A validação do runner terminou em outro processo. Só conta o login do APK.
    observarLoginLocal(servidor, estado);
    etapa = 'conexão com o Android';
    execFileSync('adb', [...conexao, '--no-rebind', 'tcp:18443', 'tcp:18443'], { timeout: 10000, stdio: 'ignore' });
    ligado = true;
    etapa = 'roteiro Appium';
    await iniciar({ ...process.env, FDV_E2E_EMAIL: api.email, FDV_E2E_SENHA: acesso }, estado, {
      identificacao: { versao, sha, lote, aparelho: numero, perfil: api.perfil, consultasVersao },
      casos: parte?.casos, limite, consultasVersao, offline,
    });
  } catch {
    throw new Error('Falha na etapa de ' + etapa + '.');
  } finally {
    try {
      if (ligado) execFileSync('adb', [...conexao, '--remove', 'tcp:18443'], { timeout: 10000, stdio: 'ignore' });
    } finally {
      try {
        servidor?.close();
        await api?.fechar();
      } finally {
        if (subiu) pg('pg_ctl', '-m', 'fast', '-w', 'stop');
        rmSync(temp, { recursive: true, force: true });
      }
    }
  }
}

if (import.meta.main) executar().catch(e => {
  console.error(e.message.startsWith('Falha na etapa de ') ? e.message : 'Falha no ambiente isolado.');
  process.exitCode = 1;
});
