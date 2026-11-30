/**
 * Entrada só com e-mail e senha (RN-CORE-32; ADR 0078, D1 e D3). Funções puras: a empresa vem do e-mail
 * (`plataforma.tenant_por_email`) e a ordem de checagem do login fica aqui, para a API só executar.
 */

/** E-mail comparado sem diferenciar maiúsculas nem espaços nas pontas (a mesma forma do índice único global). */
export const normalizarEmailDeEntrada = (email: string): string => email.trim().toLowerCase();

export type PassoDaEntrada =
  /** Sem empresa, ou empresa encerrada: duas conferências contra hash nulo (mesmo tempo) e 401. */
  | 'credenciais_sem_usuario'
  /** Há empresa que aceita a conferência: confere a senha sob o tenant. */
  | 'conferir_no_tenant';

/** D3.2: o que fazer com a linha devolvida por `tenant_por_email`. Só `ativo` e `suspenso` chegam à conferência da senha. */
export function decidirEntradaPorEmail(empresa: { status: string } | null): PassoDaEntrada {
  if (!empresa) return 'credenciais_sem_usuario';
  return empresa.status === 'ativo' || empresa.status === 'suspenso' ? 'conferir_no_tenant' : 'credenciais_sem_usuario';
}

export type PassoAposASenha = 'credenciais' | 'empresa_suspensa' | 'seguir';

/**
 * D3.3 e D3.4: senha errada é 401 também com a empresa suspensa; senha certa com a empresa suspensa é 403 `EMPRESA_SUSPENSA`
 * (sem sessão e sem `ultimo_login_em`), ANTES do bloqueio do usuário. Daí em diante vale a ordem de hoje.
 */
export function decidirAposSenhaCerta(statusDaEmpresa: string, senhaCerta: boolean): PassoAposASenha {
  if (!senhaCerta) return 'credenciais';
  return statusDaEmpresa === 'suspenso' ? 'empresa_suspensa' : 'seguir';
}
