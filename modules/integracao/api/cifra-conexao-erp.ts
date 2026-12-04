/**
 * Cifra AES-256-GCM com derivação HKDF-SHA256 para `integracao.conexao_erp_rest` (ADR 0089 §3.1, RN-INT-28).
 *
 * - Chave-mestra: `MACUXI_CHAVE_SEGREDOS_V<n>` (via `carregarChavesSegredos` de `@macuxi/platform-sdk/cofre-segredos`);
 * - Subchave por finalidade fechada via HKDF-SHA256:
 *     - `HKDF_ERP_REST_CHAVE_API` (`erp_rest.chave_api@v1`)
 *     - `HKDF_ERP_REST_WEBHOOK_SEGREDO` (`erp_rest.webhook_segredo@v1`)
 * - AAD obrigatório: `montarAadConexaoErp(tenantId, conexaoId)` (`integracao.conexao_erp|<tenant_id>|<conexao_id>`);
 * - IV aleatório de 12 bytes, tag de autenticação de 16 bytes;
 * - Nenhuma função ou erro expõe a chave-mestra, subchave, texto claro ou bytes cifrados.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import {
  HKDF_ERP_REST_CHAVE_API,
  HKDF_ERP_REST_WEBHOOK_SEGREDO,
  montarAadConexaoErp,
  type FinalidadeHkdfErpRest,
} from '@macuxi/platform-sdk';
import { carregarChavesSegredos, ErroCofre, type ChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';

export { HKDF_ERP_REST_CHAVE_API, HKDF_ERP_REST_WEBHOOK_SEGREDO, type FinalidadeHkdfErpRest };

const ALGORITMO = 'aes-256-gcm';
const TAM_SUBCHAVE = 32;
const TAM_IV = 12;
const TAM_TAG = 16;

export interface SegredoConexaoCifrado {
  readonly cifrado: Buffer;
  readonly iv: Buffer;
  readonly tag: Buffer;
  readonly versao: number;
}

/** Gera um segredo HMAC de webhook com prefixo `whsec_` e 192 bits de entropia (`RN-INT-28`, `RN-INT-30`). */
export function gerarSegredoWebhookErp(): string {
  return `whsec_${randomBytes(24).toString('hex')}`;
}

/**
 * Carrega as chaves-mestras do cofre (`MACUXI_CHAVE_SEGREDOS_V<n>`); retorna `null` se ausentes ou inválidas
 * (nunca vaza o valor do ambiente).
 */
export function carregarChavesConexaoErp(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ChavesSegredos | null {
  try {
    return carregarChavesSegredos(env);
  } catch (e) {
    if (e instanceof ErroCofre) return null;
    throw e;
  }
}

function derivarSubchaveHkdf(chaveMestra: Buffer, finalidade: FinalidadeHkdfErpRest): Buffer {
  return Buffer.from(hkdfSync('sha256', chaveMestra, Buffer.alloc(0), Buffer.from(finalidade, 'utf8'), TAM_SUBCHAVE));
}

/**
 * Cifra um segredo da conexão com o Macuxi ERP usando AES-256-GCM + HKDF-SHA256 + AAD da conexão (`RN-INT-28`).
 */
export function cifrarSegredoConexaoErp(
  chaves: ChavesSegredos,
  entrada: {
    tenantId: string;
    conexaoId: string;
    finalidade: FinalidadeHkdfErpRest;
    segredo: string;
  },
): SegredoConexaoCifrado {
  const segredo = entrada.segredo.trim();
  if (!segredo) {
    throw new ErroCofre('COFRE_ENTRADA_INVALIDA', 'Segredo vazio não pode ser cifrado.');
  }
  const mestra = chaves.chave(chaves.atual);
  if (!mestra) {
    throw new ErroCofre('COFRE_VERSAO_AUSENTE', `Chave-mestra v${chaves.atual} indisponível no cofre.`);
  }
  const subchave = derivarSubchaveHkdf(mestra, entrada.finalidade);
  const aad = Buffer.from(montarAadConexaoErp(entrada.tenantId, entrada.conexaoId), 'utf8');
  const iv = randomBytes(TAM_IV);
  const cipher = createCipheriv(ALGORITMO, subchave, iv, { authTagLength: TAM_TAG });
  cipher.setAAD(aad);
  const cifrado = Buffer.concat([cipher.update(segredo, 'utf8'), cipher.final()]);
  return {
    cifrado,
    iv,
    tag: cipher.getAuthTag(),
    versao: chaves.atual,
  };
}

/**
 * Decifra um segredo de `integracao.conexao_erp_rest`; devolve `null` em qualquer falha de versão, AAD, finalidade ou tag
 * (nunca lança dados sensíveis).
 */
export function decifrarSegredoConexaoErp(
  chaves: ChavesSegredos,
  entrada: {
    tenantId: string;
    conexaoId: string;
    finalidade: FinalidadeHkdfErpRest;
    cifrado: Buffer | Uint8Array;
    iv: Buffer | Uint8Array;
    tag: Buffer | Uint8Array;
    versao: number;
  },
): string | null {
  const mestra = chaves.chave(entrada.versao);
  if (!mestra) return null;
  const iv = Buffer.from(entrada.iv);
  const tag = Buffer.from(entrada.tag);
  const cifrado = Buffer.from(entrada.cifrado);
  if (iv.length !== TAM_IV || tag.length !== TAM_TAG || cifrado.length === 0) return null;
  try {
    const subchave = derivarSubchaveHkdf(mestra, entrada.finalidade);
    const aad = Buffer.from(montarAadConexaoErp(entrada.tenantId, entrada.conexaoId), 'utf8');
    const decipher = createDecipheriv(ALGORITMO, subchave, iv, { authTagLength: TAM_TAG });
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(cifrado), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
