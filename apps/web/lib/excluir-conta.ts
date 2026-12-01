/**
 * Página pública "Excluir minha conta" (T-0221, RN-CORE-97; desenho docs/desenho/T-0221.md §3.2 e §3.6). Puro, para teste.
 * Exigência da Play ("Account deletion"): a URL desta página vai no Play Console. Sem login.
 * - `POST /v1/publico/conta/exclusao` com `{ id, email, senha }`: o `id` (UUID) nasce na página, uma vez por preenchimento, e o
 *   "Tentar de novo" repete o mesmo (escrita idempotente).
 * - A API responde sempre 202 `{}` e não revela se o e-mail existe: a página mostra a mesma mensagem em todos os casos.
 * - Só a falha do envio (sem conexão, limite de pedidos, erro do servidor) mostra o erro, com "Tentar de novo".
 * A senha fica só no estado da tela (nunca em storage, URL ou log).
 */
import { TEXTOS_EXCLUSAO_CONTA, validarLogin, type CamposLogin } from '@macuxi/core/contracts';
import { FRASE_GUARDA_LEGAL_CONTA, ROTA_CONTA_EXCLUSAO_PUBLICA, type PedirExclusaoContaPublica } from '@macuxi/platform-sdk';
import { errorMessage } from '@macuxi/platform-sdk/web';

import { semV1 } from './portal-rotas';

/** Rota pública do Core, do SDK, sem o `/v1` (o cliente do SDK já põe a base). */
export const CAMINHO_EXCLUSAO_PUBLICA = semV1(ROTA_CONTA_EXCLUSAO_PUBLICA);

/** "Esqueci a senha": abre o Entrar direto nessa etapa. */
export const ROTA_ESQUECI_SENHA = '/login?etapa=esqueci';

/** Política de privacidade (página pública da T-0220). */
export const ROTA_PRIVACIDADE = '/privacidade';

/**
 * Título, o que é apagado, a guarda legal e o botão vêm das fontes únicas (Core e SDK, iguais no app, no BKO e no e-mail).
 * Locais só os textos que existem apenas nesta página.
 */
export const TEXTOS_EXCLUIR_CONTA = Object.freeze({
  titulo: TEXTOS_EXCLUSAO_CONTA.menu,
  apagado: TEXTOS_EXCLUSAO_CONTA.apagado,
  guardaLegal: FRASE_GUARDA_LEGAL_CONTA,
  pedir: TEXTOS_EXCLUSAO_CONTA.confirmar,
  enviando: 'Enviando…',
  enviado: 'Se os dados conferirem, o pedido foi enviado ao administrador da sua empresa.',
  tentarDeNovo: 'Tentar de novo',
  esqueci: 'Esqueci a senha',
  privacidade: 'Política de privacidade',
});

export type ResultadoDaExclusao = { tipo: 'enviado' } | { tipo: 'erro'; mensagem: string };

/** UUID do pedido, gerado na página. */
export function novoIdDoPedido(): string {
  return crypto.randomUUID();
}

/** Mesma conferência do Entrar (e-mail e senha preenchidos; fonte única do Core). */
export const validarExclusao = (c: CamposLogin) => validarLogin(c);

/**
 * Envia o pedido. Resposta da API (sempre 202, exista ou não a conta) = `enviado`; falha do envio = `erro` com o texto do SDK
 * (sem conexão, muitos pedidos ou erro do servidor), para o "Tentar de novo".
 */
export async function pedirExclusao(c: CamposLogin, id: string, enviar: (corpo: PedirExclusaoContaPublica) => Promise<void>): Promise<ResultadoDaExclusao> {
  try {
    await enviar({ id, email: c.email.trim(), senha: c.senha });
    return { tipo: 'enviado' };
  } catch (e) {
    return { tipo: 'erro', mensagem: errorMessage(e) };
  }
}
