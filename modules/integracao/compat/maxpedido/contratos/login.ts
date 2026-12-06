/**
 * Contrato literal de `POST /compat/maxpedido/Login` (MáximaTech v2026.10.08 — ADR 0092 §4.2, RN-INT-36).
 * ATENÇÃO: a grafia literal `Sucess` (com um único `c`) é exigida pelo integrador do cliente.
 */

export interface LoginCompatEntrada {
  readonly login: string;
  readonly password: string;
}

export interface LoginCompatResposta {
  readonly Sucess: boolean;
  readonly Data_Criacao: string | null;
  readonly Data_Expiracao: string | null;
  readonly Token_De_Acesso: string | null;
  readonly Resposta: string;
}

export function extrairLoginCompat(corpo: unknown): LoginCompatEntrada | null {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return null;
  const obj = corpo as Record<string, unknown>;
  let login: unknown;
  let password: unknown;
  for (const [k, v] of Object.entries(obj)) {
    const low = k.trim().toLowerCase();
    if (low === 'login' || low === 'usuario' || low === 'user') login = v;
    if (low === 'password' || low === 'senha') password = v;
  }
  if (typeof login !== 'string' || typeof password !== 'string') return null;
  const l = login.trim();
  if (!l || l.length > 64 || password.length === 0 || password.length > 256) return null;
  return { login: l, password };
}

export function respostaLoginOk(dados: {
  criadoEmIso: string;
  expiraEmIso: string;
  token: string;
}): LoginCompatResposta {
  return {
    Sucess: true,
    Data_Criacao: dados.criadoEmIso,
    Data_Expiracao: dados.expiraEmIso,
    Token_De_Acesso: dados.token,
    Resposta: 'OK',
  };
}

export function respostaLoginInvalido(mensagem = 'Credenciais inválidas'): LoginCompatResposta {
  return {
    Sucess: false,
    Data_Criacao: null,
    Data_Expiracao: null,
    Token_De_Acesso: null,
    Resposta: mensagem,
  };
}
