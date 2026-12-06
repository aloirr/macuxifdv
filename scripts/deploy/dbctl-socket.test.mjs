import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { iniciarServidorDbctl } from './producao/dbctl-servidor.mjs';

const raiz = mkdtempSync(path.join(tmpdir(), 'macuxi-fdv-dbctl-sock-test-'));
after(() => rmSync(raiz, { recursive: true, force: true }));

function enviarUnix(socketPath, payload) {
  return new Promise((resolve, reject) => {
    const conn = net.createConnection(socketPath);
    let data = '';
    conn.setEncoding('utf8');
    conn.on('connect', () => conn.write(`${JSON.stringify(payload)}\n`));
    conn.on('data', (c) => {
      data += c;
    });
    conn.on('end', () => {
      try {
        resolve(JSON.parse(data.trim()));
      } catch (e) {
        reject(e);
      }
    });
    conn.on('error', reject);
  });
}

describe('macuxi-fdv-dbctl — timeout de socket após recebimento da linha JSON', () => {
  it('desliga conn.setTimeout(0) após receber \\n para não derrubar operações longas de preparar/ativar', async () => {
    const socketPath = path.join(raiz, 'fdv.sock');
    const srv = await iniciarServidorDbctl({
      socketPath,
      timeoutLeituraMs: 120,
      controlador: {
        async processarMensagem(req) {
          await new Promise((r) => setTimeout(r, 350));
          return { ok: true, verbo: req.verbo };
        },
      },
    });
    try {
      const res = await enviarUnix(socketPath, { verbo: 'preparar' });
      assert.deepEqual(res, { ok: true, verbo: 'preparar' });
    } finally {
      await srv.fechar();
    }
  });
});
