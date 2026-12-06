/**
 * JWT dedicado do Modo 3 (ADR 0092 §4.2, RN-INT-36):
 * - Subchave derivada via HKDF-SHA256 (`finalidade = 'compat_maxpedido.jwt@v1'`) a partir da chave-mestra do cofre
 *   (`MACUXI_CHAVE_SEGREDOS_V<n>`), completamente separada da assinatura JWT de usuários;
 * - Claims obrigatórias: `iss = 'macuxi-fdv-compat'`, `aud = 'macuxi-compat-maxpedido'`, `typ = 'compat_jwt'`,
 *   `sub = credencial_id`, `tid = tenant_id`, `ver = versao_senha`, `iat`, `exp` (TTL padrão 12 h = 43.200 s).
 */
import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import {
  AUD_JWT_COMPAT_MAXPEDIDO,
  FINALIDADE_HKDF_COMPAT_JWT,
  ISS_JWT_COMPAT_MAXPEDIDO,
  TYP_JWT_COMPAT_MAXPEDIDO,
} from '@macuxi/platform-sdk';
import { carregarChavesSegredos, type ChavesSegredos } from '@macuxi/platform-sdk/cofre-segredos';

export const TTL_JWT_COMPAT_SEGUNDOS = 12 * 60 * 60; // 12 horas (43.200 s)

export interface ClaimsJwtCompat {
  readonly iss: typeof ISS_JWT_COMPAT_MAXPEDIDO;
  readonly aud: typeof AUD_JWT_COMPAT_MAXPEDIDO;
  readonly typ: typeof TYP_JWT_COMPAT_MAXPEDIDO;
  readonly sub: string;
  readonly tid: string;
  readonly ver: number;
  readonly kid: number;
  readonly iat: number;
  readonly exp: number;
}

const SALT_HKDF = Buffer.from('macuxi-fdv::compat-maxpedido::jwt', 'utf8');

function derivarSubchaveJwt(chaveMestra: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', chaveMestra, SALT_HKDF, Buffer.from(FINALIDADE_HKDF_COMPAT_JWT, 'utf8'), 32));
}

function b64Url(dado: string | Buffer): string {
  const buf = typeof dado === 'string' ? Buffer.from(dado, 'utf8') : dado;
  return buf.toString('base64url');
}

function lerJsonB64Url(parte: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(parte, 'base64url').toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function resolverChavesJwtCompat(
  opcoes?: { chaves?: ChavesSegredos; env?: Readonly<Record<string, string | undefined>> },
): ChavesSegredos {
  if (opcoes?.chaves) return opcoes.chaves;
  return carregarChavesSegredos(opcoes?.env ?? process.env);
}

/** Emite um JWT HS256 de escopo fechado para `/compat/maxpedido/*`. */
export function emitirJwtCompat(entrada: {
  credencialId: string;
  tenantId: string;
  versaoSenha: number;
  chaves: ChavesSegredos;
  agora?: Date;
  ttlSegundos?: number;
}): { token: string; criadoEmIso: string; expiraEmIso: string; claims: ClaimsJwtCompat } {
  const agora = entrada.agora ?? new Date();
  const ttl = entrada.ttlSegundos ?? TTL_JWT_COMPAT_SEGUNDOS;
  const iat = Math.floor(agora.getTime() / 1000);
  const exp = iat + ttl;
  const kid = entrada.chaves.atual;
  const chaveMestra = entrada.chaves.chave(kid);
  if (!chaveMestra) {
    throw new Error(`Chave-mestra v${kid} indisponível para assinatura do JWT compat.`);
  }
  const subchave = derivarSubchaveJwt(chaveMestra);

  const header = { alg: 'HS256', typ: TYP_JWT_COMPAT_MAXPEDIDO, kid };
  const claims: ClaimsJwtCompat = {
    iss: ISS_JWT_COMPAT_MAXPEDIDO,
    aud: AUD_JWT_COMPAT_MAXPEDIDO,
    typ: TYP_JWT_COMPAT_MAXPEDIDO,
    sub: entrada.credencialId,
    tid: entrada.tenantId,
    ver: entrada.versaoSenha,
    kid,
    iat,
    exp,
  };

  const corpo = `${b64Url(JSON.stringify(header))}.${b64Url(JSON.stringify(claims))}`;
  const assinatura = createHmac('sha256', subchave).update(corpo).digest('base64url');
  return {
    token: `${corpo}.${assinatura}`,
    criadoEmIso: new Date(iat * 1000).toISOString(),
    expiraEmIso: new Date(exp * 1000).toISOString(),
    claims,
  };
}

export type ResultadoVerificacaoJwtCompat =
  | { readonly ok: true; readonly claims: ClaimsJwtCompat }
  | { readonly ok: false; readonly motivo: 'formato' | 'assinatura' | 'escopo' | 'expirado' };

/** Verifica assinatura HKDF-HS256, `iss`, `aud`, `typ` e `exp` em tempo constante. */
export function verificarJwtCompat(
  tokenBruto: string,
  chaves: ChavesSegredos,
  agora: Date = new Date(),
): ResultadoVerificacaoJwtCompat {
  const partes = tokenBruto.trim().split('.');
  if (partes.length !== 3) return { ok: false, motivo: 'formato' };
  const [hStr, pStr, sigStr] = partes as [string, string, string];
  const header = lerJsonB64Url(hStr);
  const payload = lerJsonB64Url(pStr);
  if (!header || !payload) return { ok: false, motivo: 'formato' };
  if (header.alg !== 'HS256' || header.typ !== TYP_JWT_COMPAT_MAXPEDIDO) {
    return { ok: false, motivo: 'escopo' };
  }
  if (
    payload.iss !== ISS_JWT_COMPAT_MAXPEDIDO ||
    payload.aud !== AUD_JWT_COMPAT_MAXPEDIDO ||
    payload.typ !== TYP_JWT_COMPAT_MAXPEDIDO ||
    typeof payload.sub !== 'string' ||
    typeof payload.tid !== 'string' ||
    typeof payload.ver !== 'number' ||
    typeof payload.iat !== 'number' ||
    typeof payload.exp !== 'number'
  ) {
    return { ok: false, motivo: 'escopo' };
  }

  const kid = typeof payload.kid === 'number' ? payload.kid : typeof header.kid === 'number' ? header.kid : chaves.atual;
  const chaveMestra = chaves.chave(kid);
  if (!chaveMestra) return { ok: false, motivo: 'assinatura' };
  const subchave = derivarSubchaveJwt(chaveMestra);

  const esperado = createHmac('sha256', subchave).update(`${hStr}.${pStr}`).digest();
  let recebido: Buffer;
  try {
    recebido = Buffer.from(sigStr, 'base64url');
  } catch {
    return { ok: false, motivo: 'assinatura' };
  }
  if (recebido.length !== esperado.length || !timingSafeEqual(recebido, esperado)) {
    return { ok: false, motivo: 'assinatura' };
  }

  const agoraS = Math.floor(agora.getTime() / 1000);
  if (agoraS >= payload.exp) {
    return { ok: false, motivo: 'expirado' };
  }

  return {
    ok: true,
    claims: {
      iss: ISS_JWT_COMPAT_MAXPEDIDO,
      aud: AUD_JWT_COMPAT_MAXPEDIDO,
      typ: TYP_JWT_COMPAT_MAXPEDIDO,
      sub: payload.sub,
      tid: payload.tid,
      ver: payload.ver,
      kid,
      iat: payload.iat,
      exp: payload.exp,
    },
  };
}
