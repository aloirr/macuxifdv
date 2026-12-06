/**
 * Compressão HTTP GZIP / Brotli ponta a ponta nas rotas de integração (`/integracao/v1/*`) com trava anti-zip-bomb
 * (T-0241):
 *  - Entrada (`Content-Encoding: gzip | br`): descompressão em streaming com teto estrito pós-descompressão (8 MiB =
 *    `8 * 1024 * 1024` bytes), abortando o stream imediatamente com 413 `corpo_grande` sem acumular além do limite.
 *  - Saída (`Accept-Encoding: br, gzip`): negociação conforme RFC 9110 (preferência por `br`, depois `gzip`, respeitando
 *    `q=0`), adicionando `Vary: Accept-Encoding`.
 */
import type { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { brotliCompress, constants as zlibConstants, createBrotliDecompress, createGunzip, gzip } from 'node:zlib';

const gzipAsync = promisify(gzip);
const brotliCompressAsync = promisify(brotliCompress);

/** Teto estrito pós-descompressão para rotas de integração e lotes: 8 MiB (T-0241). */
export const TETO_DESCOMPRESSAO_BYTES = 8 * 1024 * 1024;
/** Teto estrito pós-descompressão para compatibilidade maxPedido: 10 MiB exatos (10.485.760 bytes — ADR 0092, RN-INT-37). */
export const TETO_DESCOMPRESSAO_COMPAT_BYTES = 10 * 1024 * 1024;
/** Teto de corpo comprimido (wire) para compatibilidade maxPedido: 2 MiB (ADR 0092, RN-INT-37). */
export const TETO_CORPO_COMPRIMIDO_COMPAT_BYTES = 2 * 1024 * 1024;
/** Timeout máximo de descompressão no Modo 3 (slowloris / stream stall — ADR 0092, RN-INT-37). */
export const TIMEOUT_DESCOMPRESSAO_COMPAT_MS = 5_000;
/** Limiar mínimo de bytes para comprimir resposta (evita overhead em payloads minúsculos). */
export const LIMIAR_COMPRESSAO_RESPOSTA_BYTES = 256;

export type EncodingEntrada = 'identity' | 'gzip' | 'br' | 'nao_suportado';
export type EncodingResposta = 'br' | 'gzip';

export class ErroDescompressaoCorpo extends Error {
  constructor(
    readonly statusCode: 400 | 408 | 413 | 415,
    readonly codigo: string,
    message: string,
  ) {
    super(message);
    this.name = 'ErroDescompressaoCorpo';
  }
}

/** Interpreta `Content-Encoding` da requisição (rejeita encadeamentos múltiplos ou codecs não suportados). */
export function lerEncodingEntrada(header: string | string[] | undefined): EncodingEntrada {
  const bruto = (Array.isArray(header) ? header.join(',') : header)?.trim().toLowerCase() ?? '';
  if (!bruto || bruto === 'identity') return 'identity';
  if (bruto === 'gzip' || bruto === 'x-gzip') return 'gzip';
  if (bruto === 'br') return 'br';
  return 'nao_suportado';
}

/**
 * Negocia o encoding da resposta a partir de `Accept-Encoding` (RFC 9110):
 *  - respeita `q=0` (recusa explícita);
 *  - escolhe maior `q` entre `br` e `gzip`; em empate prefere `br` > `gzip`;
 *  - aceita `*` (desde que `q > 0` e não explicitamente rejeitado).
 */
export function negociarEncodingResposta(acceptEncoding: string | string[] | undefined): EncodingResposta | null {
  const bruto = (Array.isArray(acceptEncoding) ? acceptEncoding.join(',') : acceptEncoding)?.trim().toLowerCase() ?? '';
  if (!bruto) return null;

  let qBr: number | null = null;
  let qGzip: number | null = null;
  let qCuringa: number | null = null;

  for (const parte of bruto.split(',')) {
    const tokens = parte.trim().split(';').map((t) => t.trim()).filter(Boolean);
    const nome = tokens[0];
    if (!nome) continue;
    let q = 1;
    for (const param of tokens.slice(1)) {
      const m = /^q=([01](?:\.\d{1,3})?)$/.exec(param);
      if (m) {
        const parsed = Number(m[1]);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) q = parsed;
      }
    }
    if (nome === 'br') qBr = qBr === null ? q : Math.max(qBr, q);
    else if (nome === 'gzip' || nome === 'x-gzip') qGzip = qGzip === null ? q : Math.max(qGzip, q);
    else if (nome === '*') qCuringa = qCuringa === null ? q : Math.max(qCuringa, q);
  }

  const efetivoBr = qBr !== null ? qBr : (qCuringa ?? 0);
  const efetivoGzip = qGzip !== null ? qGzip : (qCuringa ?? 0);
  if (efetivoBr <= 0 && efetivoGzip <= 0) return null;
  return efetivoBr >= efetivoGzip ? 'br' : 'gzip';
}

export interface OpcoesDescompressao {
  /** Teto superior absoluto permitido para `limiteBytes` (padrão: `TETO_DESCOMPRESSAO_BYTES` = 8 MiB). */
  tetoMaximoBytes?: number;
  /** Timeout de leitura/descompressão em milissegundos (quando excedido, falha com 408). */
  timeoutMs?: number;
}

/**
 * Descomprime um stream `gzip` ou `br` impondo teto estrito de bytes APÓS descompressão (`limiteBytes`, limitado a
 * `opcoes.tetoMaximoBytes ?? TETO_DESCOMPRESSAO_BYTES`). Aborta imediatamente ao cruzar o teto sem acumular a zip-bomb em memória.
 */
export function descomprimirStreamComTeto(
  entrada: Readable,
  encoding: 'gzip' | 'br',
  limiteBytes: number = TETO_DESCOMPRESSAO_BYTES,
  opcoes?: OpcoesDescompressao,
): Promise<Buffer> {
  const maximo = Math.max(1, opcoes?.tetoMaximoBytes ?? TETO_DESCOMPRESSAO_BYTES);
  const teto = Math.max(1, Math.min(limiteBytes, maximo));
  const decomp = encoding === 'br' ? createBrotliDecompress() : createGunzip();

  return new Promise<Buffer>((resolve, reject) => {
    const partes: Buffer[] = [];
    let total = 0;
    let encerrado = false;
    let temporizador: ReturnType<typeof setTimeout> | null = null;

    const limparTimer = () => {
      if (temporizador !== null) {
        clearTimeout(temporizador);
        temporizador = null;
      }
    };

    const falhar = (err: ErroDescompressaoCorpo) => {
      if (encerrado) return;
      encerrado = true;
      limparTimer();
      entrada.unpipe(decomp);
      entrada.destroy();
      decomp.destroy();
      reject(err);
    };

    if (opcoes?.timeoutMs && opcoes.timeoutMs > 0) {
      temporizador = setTimeout(() => {
        falhar(new ErroDescompressaoCorpo(408, 'tempo_esgotado', 'Tempo limite de descompressão excedido.'));
      }, opcoes.timeoutMs);
      if (typeof temporizador === 'object' && temporizador !== null && 'unref' in temporizador) {
        (temporizador as { unref(): void }).unref();
      }
    }

    decomp.on('data', (chunk: Buffer) => {
      if (encerrado) return;
      total += chunk.length;
      if (total > teto) {
        falhar(
          new ErroDescompressaoCorpo(
            413,
            'corpo_grande',
            `O corpo descomprimido passa do limite de ${Math.round((teto / (1024 * 1024)) * 10) / 10} MiB desta rota.`,
          ),
        );
        return;
      }
      partes.push(chunk);
    });

    decomp.on('end', () => {
      if (encerrado) return;
      encerrado = true;
      limparTimer();
      resolve(Buffer.concat(partes));
    });

    decomp.on('error', () => {
      falhar(new ErroDescompressaoCorpo(400, 'requisicao_invalida', `Corpo comprimido (${encoding}) inválido ou corrompido.`));
    });

    entrada.on('error', () => {
      falhar(new ErroDescompressaoCorpo(400, 'requisicao_invalida', 'Falha ao ler o corpo comprimido da requisição.'));
    });

    entrada.pipe(decomp);
  });
}

/** Comprime a resposta em `br` (qualidade 4, rápida para JSON) ou `gzip` (nível 6). */
export async function comprimirResposta(payload: string | Buffer, encoding: EncodingResposta): Promise<Buffer> {
  const buf = typeof payload === 'string' ? Buffer.from(payload, 'utf8') : payload;
  if (encoding === 'br') {
    return brotliCompressAsync(buf, {
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 },
    });
  }
  return gzipAsync(buf, { level: 6 });
}
