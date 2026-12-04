/**
 * SHA-256 (FIPS 180-4) em TS puro: o SDK roda no Hermes e no navegador, sem `node:crypto` nem `crypto.subtle` síncrono.
 * Usado no nome do banco SQLite do usuário (`sqlite/arquivo.ts`), na chave da geocodificação (`geocodificador.ts`) e, pelo subcaminho `@macuxi/platform-sdk/sha256`, no Integração.
 */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** UTF-8 do texto (par substituto vira 4 bytes; substituto solto vira U+FFFD, como o TextEncoder). */
export function utf8Bytes(s: string): Uint8Array {
  const b: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x80) b.push(c);
    else if (c < 0x800) b.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) b.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else b.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(b);
}

/** SHA-256 (FIPS 180-4) sobre bytes crus, devolvendo 32 bytes. */
export function sha256Bytes(entrada: Uint8Array): Uint8Array {
  const m = Array.from(entrada);
  const bits = m.length * 8;
  m.push(0x80);
  while (m.length % 64 !== 56) m.push(0);
  // comprimento em 64 bits big-endian (os 32 bits altos vêm de Math.floor)
  const alto = Math.floor(bits / 0x100000000);
  m.push((alto >>> 24) & 255, (alto >>> 16) & 255, (alto >>> 8) & 255, alto & 255);
  m.push((bits >>> 24) & 255, (bits >>> 16) & 255, (bits >>> 8) & 255, bits & 255);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rot = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < m.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = (m[o + 4 * i]! << 24) | (m[o + 4 * i + 1]! << 16) | (m[o + 4 * i + 2]! << 8) | m[o + 4 * i + 3]!;
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!;
      const b = w[i - 2]!;
      const s0 = rot(a, 7) ^ rot(a, 18) ^ (a >>> 3);
      const s1 = rot(b, 17) ^ rot(b, 19) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!];
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) >>> 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0;
    h[1] = (h[1]! + b) >>> 0;
    h[2] = (h[2]! + c) >>> 0;
    h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0;
    h[5] = (h[5]! + f) >>> 0;
    h[6] = (h[6]! + g) >>> 0;
    h[7] = (h[7]! + hh) >>> 0;
  }
  const saida = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    const v = h[i]!;
    saida[4 * i] = (v >>> 24) & 255;
    saida[4 * i + 1] = (v >>> 16) & 255;
    saida[4 * i + 2] = (v >>> 8) & 255;
    saida[4 * i + 3] = v & 255;
  }
  return saida;
}

function bytesParaHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i]!.toString(16).padStart(2, '0');
  return out;
}

/** SHA-256 do texto (UTF-8) em hexadecimal minúsculo. */
export function sha256Hex(texto: string): string {
  return bytesParaHex(sha256Bytes(utf8Bytes(texto)));
}

const BLOCO_HMAC_SHA256 = 64;

/** HMAC-SHA256 (RFC 2104) sobre bytes crus, devolvendo 32 bytes. */
export function hmacSha256Bytes(chave: Uint8Array, mensagem: Uint8Array): Uint8Array {
  const k = chave.length > BLOCO_HMAC_SHA256 ? sha256Bytes(chave) : chave;
  const bloco = new Uint8Array(BLOCO_HMAC_SHA256);
  bloco.set(k);
  const ipad = new Uint8Array(BLOCO_HMAC_SHA256 + mensagem.length);
  const opad = new Uint8Array(BLOCO_HMAC_SHA256 + 32);
  for (let i = 0; i < BLOCO_HMAC_SHA256; i++) {
    ipad[i] = bloco[i]! ^ 0x36;
    opad[i] = bloco[i]! ^ 0x5c;
  }
  ipad.set(mensagem, BLOCO_HMAC_SHA256);
  opad.set(sha256Bytes(ipad), BLOCO_HMAC_SHA256);
  return sha256Bytes(opad);
}

/** HMAC-SHA256 (RFC 2104) de texto UTF-8 com segredo UTF-8 em hexadecimal minúsculo. */
export function hmacSha256Hex(segredo: string, mensagem: string): string {
  return bytesParaHex(hmacSha256Bytes(utf8Bytes(segredo), utf8Bytes(mensagem)));
}

/** Comparação em tempo constante (sem curto-circuito por conteúdo) entre dois buffers de bytes do mesmo tamanho. */
export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}
