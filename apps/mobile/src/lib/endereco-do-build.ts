/**
 * Endereço fixo do build (T-0038, R-20261101-164531-alexandre; doc 04, "Domínio e endereços"; 1A-01). Puro, para teste.
 *
 * Perfis do build (`EXPO_PUBLIC_PERFIL_BUILD`):
 *  - `desenvolvimento` (bundle local do `expo start`): o endereço salvo no aparelho (Perfil, cartão Servidor) vale, para
 *    apontar para a API na rede local. No login, o seletor só aparece se `EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR=1` (T-0209).
 *  - `homologacao` (perfis `*-homologacao` do `apps/mobile/eas.json`, 1A-01): permite alterar o endereço do servidor tanto
 *    no Login (`Alterar servidor`) quanto no Perfil, para testes em ambiente isolado de homologação.
 *  - `producao` (perfis `*-producao` do `apps/mobile/eas.json`, que levam `EXPO_PUBLIC_API_URL`): SEM campo Servidor, mesmo
 *    se `EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR` estiver definido. O app usa sempre o endereço do build; o endereço salvo por
 *    uma versão antiga do app é ignorado. Se o `/v1/saude` falhar, a mensagem é só "Servidor indisponível — tente mais tarde".
 * Sem a variável (ex.: `expo start` local sem o perfil): bundle de desenvolvimento (`__DEV__`) = `desenvolvimento`;
 * bundle de release = endereço fixo (o lado seguro). A decisão é pela flag do build, nunca pelo endereço.
 */
import { ErroHttp, ErroSemConexao } from '@macuxi/platform-sdk';

export type PerfilBuild = 'desenvolvimento' | 'homologacao' | 'producao';

export interface EnvServidorBuild {
  EXPO_PUBLIC_PERFIL_BUILD?: string | undefined;
  EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR?: string | undefined;
}

export const MENSAGEM_SERVIDOR_INDISPONIVEL = 'Servidor indisponível — tente mais tarde';

/** Código do erro do shell quando o servidor do build não passou na verificação (só nos builds de endereço fixo). */
export const CODIGO_SERVIDOR_INDISPONIVEL = 'SERVIDOR_INDISPONIVEL';

function flagAlterarServidorAtiva(env?: Pick<EnvServidorBuild, 'EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR'>): boolean {
  const v = env?.EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR?.trim().toLowerCase();
  return v === '1' || v === 'true';
}

export function lerPerfilBuild(env: { EXPO_PUBLIC_PERFIL_BUILD?: string | undefined }, bundleDeDesenvolvimento: boolean): PerfilBuild {
  const v = env.EXPO_PUBLIC_PERFIL_BUILD?.trim().toLowerCase();
  if (v === 'desenvolvimento' || v === 'homologacao' || v === 'producao') return v;
  return bundleDeDesenvolvimento ? 'desenvolvimento' : 'producao';
}

/** O usuário pode trocar o endereço do servidor? Em `desenvolvimento` e `homologacao` (nunca em `producao`). */
export function servidorEditavel(
  perfil: PerfilBuild,
  env?: Pick<EnvServidorBuild, 'EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR'>,
): boolean {
  if (perfil === 'producao') return false;
  return perfil === 'desenvolvimento' || perfil === 'homologacao' || flagAlterarServidorAtiva(env);
}

/**
 * O seletor `Alterar servidor` aparece já na tela de Login?
 * - `producao`: NUNCA (trava absoluta de produção).
 * - `homologacao`: SIM (destrava testes em homologação isolada sem depender de DNS externo, 1A-01).
 * - `desenvolvimento`: somente quando `EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR=1` (mantém entrada limpa no dev padrão, T-0209).
 */
export function servidorEditavelNoLogin(
  perfil: PerfilBuild,
  env?: Pick<EnvServidorBuild, 'EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR'>,
): boolean {
  if (perfil === 'producao') return false;
  return perfil === 'homologacao' || flagAlterarServidorAtiva(env);
}

/** Endereço salvo no aparelho que vale neste build (o de versão antiga é ignorado quando o endereço é fixo). */
export function enderecoSalvoValido(
  perfil: PerfilBuild,
  salvo: string | null | undefined,
  env?: Pick<EnvServidorBuild, 'EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR'>,
): string | null {
  if (!servidorEditavel(perfil, env)) return null;
  const s = salvo?.trim();
  return s ? s : null;
}

/** Endereço em uso: o salvo (se valer neste build) ou o do build. */
export function enderecoEmUso(
  perfil: PerfilBuild,
  salvo: string | null | undefined,
  doBuild: string,
  env?: Pick<EnvServidorBuild, 'EXPO_PUBLIC_PERMITIR_ALTERAR_SERVIDOR'>,
): string {
  return enderecoSalvoValido(perfil, salvo, env) ?? doBuild;
}

/**
 * Mensagem quando o servidor não passou na verificação de `/saude` antes do login. Endereço fixo: sempre
 * "Servidor indisponível — tente mais tarde" (o usuário não tem o que corrigir). Desenvolvimento: `null` (a tela do
 * Core mostra a mensagem detalhada, que manda conferir o endereço).
 */
export function mensagemServidorFalhou(perfil: PerfilBuild): string | null {
  return servidorEditavel(perfil) ? null : MENSAGEM_SERVIDOR_INDISPONIVEL;
}

/**
 * Erro da verificação do servidor (`/saude`) no build de endereço fixo: troca qualquer falha (falha de conexão, tempo
 * esgotado, 404, 5xx, não é Macuxi) por `SERVIDOR_INDISPONIVEL`, sem endereço nem dica de "/v1". No desenvolvimento
 * devolve o erro original (a mensagem detalhada ajuda a acertar o endereço da rede local).
 */
export function erroDaVerificacao(perfil: PerfilBuild, erro: unknown): unknown {
  return servidorEditavel(perfil) ? erro : new ErroHttp(503, CODIGO_SERVIDOR_INDISPONIVEL, MENSAGEM_SERVIDOR_INDISPONIVEL);
}

/**
 * Mensagem que o shell mostra no lugar da do Core, no build de endereço fixo, quando o login falhou por servidor
 * (verificação reprovada ou sem conexão no meio do login). `null` = deixa a tela do Core tratar (credencial etc.).
 */
export function avisoDeServidorNoLogin(perfil: PerfilBuild, erro: unknown): string | null {
  if (servidorEditavel(perfil)) return null;
  if (erro instanceof ErroSemConexao) return MENSAGEM_SERVIDOR_INDISPONIVEL;
  if (erro instanceof ErroHttp && erro.codigo === CODIGO_SERVIDOR_INDISPONIVEL) return MENSAGEM_SERVIDOR_INDISPONIVEL;
  return null;
}
