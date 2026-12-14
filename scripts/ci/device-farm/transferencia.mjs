import { createWriteStream, openAsBlob } from 'node:fs';
import { pipeline } from 'node:stream/promises';

export const tipo = 'application/octet-stream';
const rede = new Set(['UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT', 'ETIMEDOUT', 'ECONNRESET', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN']);

// Não registrar a URL, o corpo, as mensagens do servidor nem a causa original.
export async function transferir(url, destino, arquivo) {
  let motivo = '';
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !u.hostname.endsWith('.amazonaws.com') || u.username || u.password || u.port)
      throw new Error();
    // A CLI síncrona bloqueia o processamento do fechamento de conexões ociosas
    // entre lotes. Cada transferência encerra a sua, sem repetir PUT ou ScheduleRun.
    const headers = { Connection: 'close' };
    const opcoes = { headers, redirect: 'error', signal: AbortSignal.timeout(120000) };
    if (arquivo) {
      headers['Content-Type'] = tipo;
      opcoes.method = 'PUT';
      opcoes.body = await openAsBlob(arquivo);
    }
    const resposta = await fetch(u, opcoes);
    if (!resposta.ok) {
      if (Number.isInteger(resposta.status) && resposta.status >= 100 && resposta.status <= 599)
        motivo = 'HTTP ' + resposta.status;
      await resposta.body?.cancel();
      throw new Error();
    }
    if (arquivo) await resposta.body?.cancel();
    else await pipeline(resposta.body, createWriteStream(destino, { flags: 'wx', mode: 0o600 }));
  } catch (erro) {
    const codigo = erro?.cause?.code;
    if (!motivo && rede.has(codigo)) motivo = codigo;
    if (!motivo && erro?.name === 'TimeoutError') motivo = 'tempo esgotado';
    throw new Error('Falha na transferência do arquivo pelo endereço temporário da AWS' +
      (motivo ? ' (' + motivo + ')' : '') + '.');
  }
}
