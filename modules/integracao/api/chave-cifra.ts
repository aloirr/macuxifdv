/**
 * Cópia da chave (RN-INT-23, ADR 0080): a chave gerada fica também cifrada com AES-256-GCM, só para o botão "Copiar chave" do portal.
 * A autenticação segue só pelo HMAC (`chave.ts`). O segredo vem de `MACUXI_HUB_CHAVE_CIFRA` (`versao:base64,versao:base64`, 32 bytes
 * cada; a maior versão cifra, as outras só decifram). Nonce de 12 bytes novo por registro; AAD `integracao.credencial|<tenant>|<id>`
 * (cifra levada para outra linha ou outro tenant não abre); a tag de 16 bytes vai no fim do texto cifrado.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export const CIFRA_CHAVE_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export type SegredosCifra = ReadonlyMap<number, Buffer>;

/** Lê `MACUXI_HUB_CHAVE_CIFRA`; ausente, vazio ou com qualquer entrada inválida (versão, base64, 32 bytes, versão repetida) = `null`. */
export function lerSegredosCifra(texto: string | undefined): SegredosCifra | null {
  if (typeof texto !== 'string' || texto.trim() === '') return null;
  const mapa = new Map<number, Buffer>();
  for (const parte of texto.split(',')) {
    const m = /^\s*(\d{1,5}):([A-Za-z0-9+/]+={0,2})\s*$/.exec(parte);
    if (!m) return null;
    const versao = Number(m[1]);
    const chave = Buffer.from(m[2] as string, 'base64');
    if (versao < 1 || versao > 32767 || chave.length !== CIFRA_CHAVE_BYTES || mapa.has(versao)) return null;
    mapa.set(versao, chave);
  }
  return mapa;
}

const aad = (tenantId: string, credencialId: string): Buffer => Buffer.from(`integracao.credencial|${tenantId}|${credencialId}`, 'utf8');

export interface ChaveCifrada {
  cifrada: Buffer;
  nonce: Buffer;
  versao: number;
}

/** Cifra a chave com a maior versão do segredo. */
export function cifrarChave(segredos: SegredosCifra, tenantId: string, credencialId: string, chave: string): ChaveCifrada {
  const versao = Math.max(...segredos.keys());
  const nonce = randomBytes(NONCE_BYTES);
  const c = createCipheriv('aes-256-gcm', segredos.get(versao) as Buffer, nonce);
  c.setAAD(aad(tenantId, credencialId));
  const cifrada = Buffer.concat([c.update(chave, 'utf8'), c.final(), c.getAuthTag()]);
  return { cifrada, nonce, versao };
}

/** Decifra; `null` se a versão não existe no segredo, a AAD não confere (outra linha ou tenant) ou o texto foi alterado. */
export function decifrarChave(segredos: SegredosCifra, tenantId: string, credencialId: string, guardada: ChaveCifrada): string | null {
  const segredo = segredos.get(guardada.versao);
  if (!segredo || guardada.nonce.length !== NONCE_BYTES || guardada.cifrada.length <= TAG_BYTES) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', segredo, guardada.nonce);
    d.setAAD(aad(tenantId, credencialId));
    d.setAuthTag(guardada.cifrada.subarray(guardada.cifrada.length - TAG_BYTES));
    return Buffer.concat([d.update(guardada.cifrada.subarray(0, guardada.cifrada.length - TAG_BYTES)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
