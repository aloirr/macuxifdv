import { openAsBlob } from 'node:fs';
import { open, unlink } from 'node:fs/promises';
import https from 'node:https';
import { pipeline } from 'node:stream/promises';

export const tipo = 'application/octet-stream';
const rede = new Set(['UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT', 'ETIMEDOUT', 'ECONNRESET', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN']);

function http(status) {
  return Number.isInteger(status) && status >= 100 && status <= 599 ? 'HTTP ' + status : '';
}

async function gravar(resposta, arquivo, signal) {
  if (resposta.statusCode !== 200) {
    resposta.destroy();
    throw Object.assign(new Error(), { statusCode: resposta.statusCode });
  }
  const tamanho = resposta.headers['content-length'];
  // Sem tamanho declarado, exigir os blocos e o terminador HTTP. Só o fim do socket é ambíguo.
  const delimitada = tamanho === undefined
    ? resposta.headers['transfer-encoding']?.toLowerCase() === 'chunked'
    : /^\d+$/.test(tamanho) && Number.isSafeInteger(Number(tamanho));
  if (!delimitada || resposta.headers['content-range'] !== undefined) {
    resposta.destroy();
    throw new Error();
  }
  const saida = arquivo.createWriteStream();
  await pipeline(resposta, saida, { signal });
  if (!resposta.complete || !saida.bytesWritten || (tamanho !== undefined && Number(tamanho) !== saida.bytesWritten))
    throw new Error();
}

async function baixar(url, destino, { headers, signal }) {
  // Só remover um arquivo que acabamos de criar. Nunca sobrescrever uma evidência anterior.
  const arquivo = await open(destino, 'wx', 0o600);
  try {
    await new Promise((resolve, reject) => {
      let entrada;
      // O parser do fetch no Node 24 pode abortar o processo ao fechar um GET sob pressão de escrita.
      // https.get não segue redirecionamentos e agent:false isola a conexão deste arquivo.
      const pedido = https.get(url, { agent: false, headers, signal, rejectUnauthorized: true }, resposta => {
        entrada = resposta;
        resolve(gravar(resposta, arquivo, signal));
      });
      // Em 101, a conexão passa ao cliente sem resposta de arquivo. Nunca aceitar outro protocolo.
      pedido.once('upgrade', (resposta, socket) => {
        socket.destroy();
        reject(Object.assign(new Error(), { statusCode: resposta.statusCode }));
      });
      pedido.once('close', () => {
        if (!entrada) reject(new Error());
      });
      pedido.on('error', erro => {
        if (entrada) entrada.destroy(erro);
        else reject(erro);
      });
    }).finally(() => arquivo.close());
  } catch (erro) {
    await unlink(destino);
    throw erro;
  }
}

// Não registrar a URL, o corpo, as mensagens do servidor nem a causa original.
export async function transferir(url, destino, arquivo) {
  let motivo = '';
  let signal;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !u.hostname.endsWith('.amazonaws.com') || u.username || u.password || u.port)
      throw new Error();
    // A CLI síncrona bloqueia o processamento do fechamento de conexões ociosas
    // entre lotes. Cada transferência encerra a sua, sem repetir PUT ou ScheduleRun.
    const headers = { Connection: 'close' };
    signal = AbortSignal.timeout(120000);
    const opcoes = { headers, redirect: 'error', signal };
    if (!arquivo) return await baixar(u, destino, opcoes);
    headers['Content-Type'] = tipo;
    opcoes.method = 'PUT';
    opcoes.body = await openAsBlob(arquivo);
    const resposta = await fetch(u, opcoes);
    const falhou = !resposta.ok;
    if (falhou) motivo = http(resposta.status);
    await resposta.body?.cancel();
    if (falhou) throw new Error();
  } catch (erro) {
    const codigo = erro?.cause?.code ?? (!arquivo ? erro?.code : undefined);
    if (!motivo && !arquivo) motivo = http(erro?.statusCode);
    if (!motivo && rede.has(codigo)) motivo = codigo;
    if (!motivo && (erro?.name === 'TimeoutError' || (!arquivo && signal?.aborted))) motivo = 'tempo esgotado';
    throw new Error('Falha na transferência do arquivo pelo endereço temporário da AWS' +
      (motivo ? ' (' + motivo + ')' : '') + '.');
  }
}
