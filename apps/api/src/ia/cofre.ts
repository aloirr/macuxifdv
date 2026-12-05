/**
 * Cofre AES-256-GCM + HKDF-SHA256 das chaves de API dos provedores de IA (`plataforma.ia_provedor_config`,
 * ADR 0090, RN-IA-02 — mesmo padrão ADR 0066/0080/0089).
 *
 * - Chave-mestra: `MACUXI_CHAVE_SEGREDOS_V<n>` (fora do banco e do backup);
 * - Subchave derivada via HKDF-SHA256 com `info = HKDF_IA_PROVEDOR_CHAVE_API` (`plataforma.ia_provedor.chave_api@v1`);
 * - AAD obrigatório: `montarAadProvedorIa(provedor, configId)` (`plataforma.ia_provedor|<provedor>|<config_id>`);
 * - Subchave zerada em memória (`subchave.fill(0)`) ao sair do escopo;
 * - Nenhuma função ou mensagem de erro expõe a chave-mestra, subchave ou chave de API em claro.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import {
  HKDF_IA_PROVEDOR_CHAVE_API,
  montarAadProvedorIa,
  type ProvedorIa,
} from '@macuxi/platform-sdk';
import { carregarChavesSegredos, ErroCofre, type ChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';

const ALGORITMO = 'aes-256-gcm';
const TAM_SUBCHAVE = 32;
const TAM_IV = 12;
const TAM_TAG = 16;

export interface ChaveProvedorIaCifrada {
  readonly cifrado: Buffer;
  readonly iv: Buffer;
  readonly tag: Buffer;
  readonly versao: number;
}

export function carregarChavesCofreIa(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ChavesSegredos | null {
  try {
    return carregarChavesSegredos(env);
  } catch (e) {
    if (e instanceof ErroCofre) return null;
    throw e;
  }
}

function derivarSubchave(mestra: Buffer): Buffer {
  return Buffer.from(
    hkdfSync('sha256', mestra, Buffer.alloc(0), Buffer.from(HKDF_IA_PROVEDOR_CHAVE_API, 'utf8'), TAM_SUBCHAVE),
  );
}

/** Cifra uma chave de API de provedor IA (AES-256-GCM + HKDF-SHA256 + AAD imutável). */
export function cifrarChaveProvedorIa(
  chaves: ChavesSegredos,
  entrada: { provedor: ProvedorIa; configId: string; chaveApi: string },
): ChaveProvedorIaCifrada {
  const segredo = entrada.chaveApi.trim();
  if (!segredo) {
    throw new ErroCofre('COFRE_ENTRADA_INVALIDA', 'Chave de API vazia não pode ser cifrada.');
  }
  const mestra = chaves.chave(chaves.atual);
  if (!mestra) {
    throw new ErroCofre('COFRE_VERSAO_AUSENTE', `Chave-mestra v${chaves.atual} indisponível no cofre.`);
  }
  const subchave = derivarSubchave(mestra);
  try {
    const aad = Buffer.from(montarAadProvedorIa(entrada.provedor, entrada.configId), 'utf8');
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
  } finally {
    subchave.fill(0);
  }
}

/** Decifra uma chave de API de provedor IA em memória; retorna `null` em qualquer adulteração ou versão ausente. */
export function decifrarChaveProvedorIa(
  chaves: ChavesSegredos,
  entrada: {
    provedor: ProvedorIa;
    configId: string;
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
  const subchave = derivarSubchave(mestra);
  try {
    const aad = Buffer.from(montarAadProvedorIa(entrada.provedor, entrada.configId), 'utf8');
    const decipher = createDecipheriv(ALGORITMO, subchave, iv, { authTagLength: TAM_TAG });
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(cifrado), decipher.final()]).toString('utf8');
  } catch {
    return null;
  } finally {
    subchave.fill(0);
  }
}
