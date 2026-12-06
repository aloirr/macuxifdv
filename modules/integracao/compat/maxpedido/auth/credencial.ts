/**
 * Credencial Argon2id exclusiva do Modo 3 (ADR 0092 §4.2, RN-INT-36):
 * - Argon2id nativo Node >= 24.7 (`m=65536` KiB, `t=3`, `p=1`, `salt=16` bytes, `tag=32` bytes) + pepper de ambiente
 *   (`MACUXI_COMPAT_PEPPER_V<n>` / `MACUXI_COMPAT_PEPPER`);
 * - Verificação em tempo constante (`timingSafeEqual`) + hash dummy para login inexistente (anti-enumeração);
 * - Rate-limit dedicado por `(ip, login)`: 10 falhas em 5 min -> `429 Too Many Requests`.
 */
import * as crypto from 'node:crypto';

interface ParametrosArgon2 {
  message: string | Buffer;
  nonce: Buffer;
  parallelism: number;
  tagLength: number;
  memory: number;
  passes: number;
}
type Argon2Sync = (algoritmo: 'argon2id', p: ParametrosArgon2) => Buffer;

/** Parâmetros oficiais da ADR 0092 §4.2 (64 MiB, 3 passadas, 1 thread). */
export const PARAMETROS_ARGON2_COMPAT = {
  memory: 65_536,
  passes: 3,
  parallelism: 1,
  tagLength: 32,
  saltLength: 16,
} as const;

export interface ParametrosHashCompat {
  readonly memory: number;
  readonly passes: number;
  readonly parallelism: number;
  readonly tagLength: number;
  readonly saltLength: number;
}

function obterArgon2Sync(): Argon2Sync {
  const fn = (crypto as unknown as { argon2Sync?: Argon2Sync }).argon2Sync;
  if (!fn) {
    throw new Error('Node >= 24.7 com crypto.argon2Sync é obrigatório para o Modo 3.');
  }
  return fn;
}

const b64 = (b: Buffer) => b.toString('base64').replace(/=+$/, '');

function aplicarPepper(senha: string, pepper: string): Buffer {
  return crypto.createHmac('sha256', pepper).update(senha, 'utf8').digest();
}

/** Lê o pepper de versão `n` (`MACUXI_COMPAT_PEPPER_V<n>` ou `MACUXI_COMPAT_PEPPER`). */
export function lerPepperCompat(
  env: Readonly<Record<string, string | undefined>> = process.env,
  versao: number = 1,
): { versao: number; pepper: string } {
  const v = Math.max(1, Math.trunc(versao));
  const bruto =
    env[`MACUXI_COMPAT_PEPPER_V${v}`] ??
    env[`MACUXI_COMPAT_PEPPER_v${v}`] ??
    env.MACUXI_COMPAT_PEPPER ??
    env.MACUXI_HUB_CHAVE_PEPPER;
  if (bruto && bruto.trim().length >= 16) {
    return { versao: v, pepper: bruto.trim() };
  }
  throw new Error(`MACUXI_COMPAT_PEPPER_V${v} ausente ou curto (mínimo 16 caracteres).`);
}

/** Gera hash PHC `$argon2id$v=19$m=...,t=...,p=...$sal$tag` combinando senha + pepper. */
export function gerarHashSenhaCompat(
  senha: string,
  pepper: string,
  opcoes?: { sal?: Buffer; parametros?: ParametrosHashCompat },
): string {
  const p = opcoes?.parametros ?? PARAMETROS_ARGON2_COMPAT;
  const sal = opcoes?.sal ?? crypto.randomBytes(p.saltLength);
  const entrada = aplicarPepper(senha, pepper);
  const tag = obterArgon2Sync()('argon2id', {
    message: entrada,
    nonce: sal,
    memory: p.memory,
    passes: p.passes,
    parallelism: p.parallelism,
    tagLength: p.tagLength,
  });
  return `$argon2id$v=19$m=${p.memory},t=${p.passes},p=${p.parallelism}$${b64(sal)}$${b64(tag)}`;
}

/** Verifica senha contra hash PHC Argon2id em tempo constante. */
export function verificarSenhaCompat(senha: string, phc: string, pepper: string): boolean {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(phc);
  if (!m) return false;
  const [, mem, t, p, salB64, hashB64] = m as unknown as [string, string, string, string, string, string];
  const esperado = Buffer.from(hashB64, 'base64');
  const sal = Buffer.from(salB64, 'base64');
  const entrada = aplicarPepper(senha, pepper);
  const calculado = obterArgon2Sync()('argon2id', {
    message: entrada,
    nonce: sal,
    memory: Number(mem),
    passes: Number(t),
    parallelism: Number(p),
    tagLength: esperado.length,
  });
  if (calculado.length !== esperado.length) return false;
  return crypto.timingSafeEqual(calculado, esperado);
}

let hashDummyCache: string | null = null;

/** Executa verificação dummy em caso de login inexistente para evitar enumeração por temporização. */
export function verificarDummyTempoConstante(
  senha: string,
  pepper: string,
  parametros: ParametrosHashCompat = PARAMETROS_ARGON2_COMPAT,
): void {
  if (!hashDummyCache) {
    hashDummyCache = gerarHashSenhaCompat('__dummy_macuxi_compat__', pepper, {
      sal: Buffer.alloc(parametros.saltLength, 0x5a),
      parametros,
    });
  }
  verificarSenhaCompat(senha, hashDummyCache, pepper);
}

const ALFABETO_SENHA = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*';

/** Gera senha forte aleatória de 24 caracteres (exibida uma única vez no modal). */
export function gerarSenhaForteCompat(tamanho = 24): string {
  const bytes = crypto.randomBytes(tamanho * 2);
  let out = '';
  for (let i = 0; i < bytes.length && out.length < tamanho; i++) {
    const idx = bytes[i]! % ALFABETO_SENHA.length;
    out += ALFABETO_SENHA[idx]!;
  }
  return out;
}

/** Gera login determinístico e legível a partir do código do tenant (`mx_compat_<codigo>`). */
export function gerarLoginCompat(codigoTenant: string): string {
  const limpo = codigoTenant
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 48);
  const base = limpo || 'empresa';
  return `mx_compat_${base}`.slice(0, 64);
}

/** Limitador de tentativas falhas de login por `(ip, login)` — 10 falhas em 5 min -> 429. */
export class LimitadorLoginCompat {
  private readonly registros = new Map<string, { falhas: number; janelaInicioMs: number }>();

  constructor(
    private readonly maxFalhas = 10,
    private readonly janelaMs = 5 * 60 * 1000,
  ) {}

  private chave(ip: string, login: string): string {
    return `${ip.trim().toLowerCase()}|${login.trim().toLowerCase()}`;
  }

  estaBloqueado(ip: string, login: string, agoraMs: number): boolean {
    const reg = this.registros.get(this.chave(ip, login));
    if (!reg) return false;
    if (agoraMs - reg.janelaInicioMs >= this.janelaMs) {
      this.registros.delete(this.chave(ip, login));
      return false;
    }
    return reg.falhas >= this.maxFalhas;
  }

  registrarFalha(ip: string, login: string, agoraMs: number): boolean {
    const k = this.chave(ip, login);
    const reg = this.registros.get(k);
    if (!reg || agoraMs - reg.janelaInicioMs >= this.janelaMs) {
      this.registros.set(k, { falhas: 1, janelaInicioMs: agoraMs });
      return 1 >= this.maxFalhas;
    }
    reg.falhas += 1;
    return reg.falhas >= this.maxFalhas;
  }

  limpar(ip: string, login: string): void {
    this.registros.delete(this.chave(ip, login));
  }
}
