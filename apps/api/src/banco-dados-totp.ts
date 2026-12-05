/**
 * Verificador TOTP RFC 6238 (HMAC-SHA1, 6 dígitos, período 30 s, janela ±1) e decifragem AES-256-GCM
 * (`v1.<iv>.<tag>.<cifra>`, AAD = `super_admin_id`) para confirmação forte de operações de Banco de Dados (RN-BD-14).
 */
import { createDecipheriv, createHmac, timingSafeEqual } from 'node:crypto';

const ALFABETO_BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Decodifica segredo Base32 RFC 4648 em bytes. */
export function decodificarBase32(texto: string): Buffer {
  const limpo = texto.replace(/[\s=-]+/g, '').toUpperCase();
  let bits = 0;
  let valor = 0;
  const bytes: number[] = [];
  for (let i = 0; i < limpo.length; i++) {
    const idx = ALFABETO_BASE32.indexOf(limpo[i]!);
    if (idx < 0) throw new Error('Segredo TOTP Base32 inválido.');
    valor = (valor << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((valor >>> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

/** Gera o código TOTP de 6 dígitos (RFC 6238, SHA-1) para um passo inteiro (`floor(epochSec / 30)`). */
export function gerarCodigoTotpPasso(segredoBytes: Buffer, passo: number): string {
  const contador = Buffer.alloc(8);
  const alto = Math.floor(passo / 0x1_0000_0000);
  const baixo = passo >>> 0;
  contador.writeUInt32BE(alto, 0);
  contador.writeUInt32BE(baixo, 4);
  const hmac = createHmac('sha1', segredoBytes).update(contador).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binario =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  return String(binario % 1_000_000).padStart(6, '0');
}

/**
 * Valida código TOTP de 6 dígitos na janela ±1 (90 s) sem permitir reuso de passo igual ou anterior.
 * Retorna o número do passo aceito, ou `null` se inválido/reutilizado.
 */
export function verificarCodigoTotp(
  segredoBase32: string,
  codigo: string,
  op: { agora?: Date; ultimoPasso?: number | null } = {},
): number | null {
  const limpo = codigo.trim();
  if (!/^\d{6}$/.test(limpo)) return null;
  let bytes: Buffer;
  try {
    bytes = decodificarBase32(segredoBase32);
  } catch {
    return null;
  }
  if (bytes.length === 0) return null;
  const passoAtual = Math.floor((op.agora ?? new Date()).getTime() / 30_000);
  const alvo = Buffer.from(limpo, 'utf8');
  for (const delta of [-1, 0, 1]) {
    const passo = passoAtual + delta;
    if (typeof op.ultimoPasso === 'number' && passo <= op.ultimoPasso) continue;
    const esperado = Buffer.from(gerarCodigoTotpPasso(bytes, passo), 'utf8');
    if (timingSafeEqual(alvo, esperado)) return passo;
  }
  return null;
}

/** Decifra `v1.<iv>.<tag>.<cifra>` (AES-256-GCM, AAD = super_admin_id) usando `MACUXI_CHAVE_TOTP`. */
export function decifrarSegredoTotp(cifrado: string, chaveBase64: string, superAdminId: string): string {
  const partes = cifrado.split('.');
  if (partes.length !== 4 || partes[0] !== 'v1') throw new Error('Formato de segredo TOTP cifrado inválido.');
  const chave = Buffer.from(chaveBase64.trim(), 'base64');
  if (chave.length !== 32) throw new Error('Chave TOTP inválida (esperado 32 bytes base64).');
  const iv = Buffer.from(partes[1]!, 'base64');
  const tag = Buffer.from(partes[2]!, 'base64');
  const dados = Buffer.from(partes[3]!, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', chave, iv);
  decipher.setAAD(Buffer.from(superAdminId, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(dados), decipher.final()]).toString('utf8');
}
