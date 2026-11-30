/**
 * Regras puras do login do BKO (T-0003 F2): mensagem a partir do erro da API, em português e com a ação seguinte. A
 * validação campo a campo é a `validarLoginNovo` da fonte única do Core (`@macuxi/core/contracts`, RD-0020), a mesma do app.
 */
import { CODIGOS_AUTH, MENSAGEM_BLOQUEADO_ADMIN, MENSAGEM_CREDENCIAIS, mensagemBloqueioPorTentativas, mensagemMuitasTentativas, TEXTOS_LOGIN_SENHA } from '@macuxi/core/contracts';
import { CODIGO_PERFIL_FORA_DO_APP } from '@macuxi/platform-sdk';

/**
 * T-0209 (ADR 0078 D4): até a v1.0.43 o BKO lembrava o código da empresa nesta chave do navegador. A entrada é só e-mail e
 * senha (a empresa vem do usuário); a chave é apagada e a sessão aberta (acesso na aba, renovação no cookie) continua valendo.
 */
export const CHAVE_LEGADA_CODIGO_EMPRESA = 'macuxi.web.codigo_empresa';

/** Apaga a chave legada do código da empresa; nunca lança e não mexe na sessão. */
export function esquecerCodigoDaEmpresa(armazenamento: Pick<Storage, 'removeItem'> | null = typeof window === 'undefined' ? null : window.localStorage): void {
  try {
    armazenamento?.removeItem(CHAVE_LEGADA_CODIGO_EMPRESA);
  } catch {
    // navegador sem storage
  }
}

/** Código da API para a empresa suspensa (ADR 0078 D3): só chega com a senha certa. */
export const CODIGO_EMPRESA_SUSPENSA = 'EMPRESA_SUSPENSA';

/** Tom do aviso do erro do login (docs/design/v1044-entrada-sem-empresa.md §1): a empresa suspensa é atenção; o resto, perigo. */
export function tomDoErroDoLogin(e: unknown): 'danger' | 'warning' {
  return (e as { code?: unknown } | null)?.code === CODIGO_EMPRESA_SUSPENSA ? 'warning' : 'danger';
}

/** Frase da API que serve para a tela (nem JSON nem pilha). */
function fraseDaApi(m: unknown): string | null {
  const t = typeof m === 'string' ? m.trim() : '';
  return t && !t.startsWith('{') && !t.startsWith('[') && !/\n\s+at\s/.test(t) ? t : null;
}

/**
 * Erro da API (`ApiRequestError`: `status`, `code`, `details`) ou de rede (status 0) → mensagem para o usuário. RN-CORE-01: o 423
 * por tentativas traz `details.minutos_restantes` e diz quanto falta; sem ele, o bloqueio é do administrador.
 */
export function mensagemDoLogin(e: unknown): string {
  const x = (e ?? {}) as { status?: unknown; code?: unknown; message?: unknown; details?: Record<string, unknown> };
  if (x.status === 0) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  switch (x.code) {
    case CODIGOS_AUTH.credenciais:
      return MENSAGEM_CREDENCIAIS;
    // ADR 0078 D3: senha certa e empresa suspensa; a frase vem da API (fonte única no Core)
    case CODIGO_EMPRESA_SUSPENSA:
      return fraseDaApi(x.message) ?? 'Sua empresa está suspensa. Fale com o administrador da Macuxi.';
    case CODIGOS_AUTH.bloqueado:
      return x.details?.minutos_restantes !== undefined ? mensagemBloqueioPorTentativas(x.details.minutos_restantes) : MENSAGEM_BLOQUEADO_ADMIN;
    case CODIGOS_AUTH.muitasTentativas:
      return mensagemMuitasTentativas(x.details?.retry_after_s);
    // T-0094 (spec ciclo-de-senha §1): a temporária passou de 72 h; o link "Esqueci a senha" fica logo abaixo
    case CODIGOS_AUTH.senhaVencida:
      return TEXTOS_LOGIN_SENHA.senhaVencida;
    // RN-CORE-33: a API diz onde entrar (`mensagemPerfilForaDoApp` do SDK)
    case CODIGO_PERFIL_FORA_DO_APP:
      return fraseDaApi(x.message) ?? TEXTOS_LOGIN_SENHA.semBko;
    case 'AUTENTICACAO_INDISPONIVEL':
      return 'O login está indisponível no momento. Tente de novo em alguns minutos; se continuar, avise o suporte.';
    default:
      return 'Não foi possível entrar agora. Tente de novo; se continuar, avise o suporte.';
  }
}
