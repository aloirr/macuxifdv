/**
 * ADR 0079 (T-0211, RN-CORE-82): a sessão do BKO e a do portal terminam depois de 60 min sem uso ou no teto desde o login
 * (12 h no BKO, 8 h no portal). Quem decide é o servidor (`autenticar` e `autenticarPortal` do Core, com a regra pura no
 * `domain` do Core); aqui ficam só as constantes, os nomes dos cabeçalhos, os códigos e textos do 401 e as funções puras que a
 * API e os clientes web compartilham. Os apps Campo e Gestão não usam nada disto (ADR 0079 D6).
 *
 * - **Uso** (D2): requisição autenticada com `x-macuxi-uso: 1`. O cliente web manda o cabeçalho nos métodos diferentes de
 *   `GET` e no primeiro `GET` depois de um `pointerdown`/`keydown`; nunca no refresh, no `renovar` nem nas consultas
 *   automáticas.
 * - **Expirações** (D5): toda resposta autenticada do BKO e do portal leva `x-macuxi-expira-inatividade` e
 *   `x-macuxi-expira-teto` (ISO UTC). O navegador acerta o relógio pelo cabeçalho `Date`.
 * Os nomes e textos são os da lista de compatibilidade da ADR 0079 D9: renomear é mudança incompatível (nova versão e ADR).
 */
import { z } from 'zod';
import { SESSAO_PLATAFORMA } from './plataforma';

/** Limites da sessão web (ADR 0079 D1). O `SESSAO_PLATAFORMA.maximaHoras` (8) continua sendo o teto do portal. */
export const SESSAO_WEB = Object.freeze({
  /** Sem uso por mais que isto, a sessão acaba (`SESSAO_INATIVA`). */
  inatividadeMin: 60,
  /** Teto desde o login no BKO (`SESSAO_TETO`). */
  tetoHorasBko: 12,
  /** Teto desde o login no portal (`SESSAO_TETO`); igual ao `SESSAO_PLATAFORMA.maximaHoras`. */
  tetoHorasPortal: SESSAO_PLATAFORMA.maximaHoras,
  /** O servidor grava o uso no máximo uma vez por este intervalo (o "Continuar" grava sempre). */
  marcarUsoS: 60,
  /** O aviso "Sua sessão vai expirar" aparece este tanto antes da menor expiração. */
  avisoAntesS: 120,
});

/** Cabeçalho da requisição que diz "o usuário agiu" (em minúsculas, como o Node entrega). */
export const CABECALHO_USO = 'x-macuxi-uso';
/** Único valor do `CABECALHO_USO` que conta como uso. */
export const VALOR_USO = '1';
/** Cabeçalho da resposta: quando a sessão acaba se não houver uso (ISO UTC). */
export const CABECALHO_EXPIRA_INATIVIDADE = 'x-macuxi-expira-inatividade';
/** Cabeçalho da resposta: o teto desde o login (ISO UTC). */
export const CABECALHO_EXPIRA_TETO = 'x-macuxi-expira-teto';

/** 401 da sessão sem uso por mais de 60 min (BKO e portal). O `CODIGOS_AUTH.sessaoInativa` do Core usa este valor. */
export const CODIGO_SESSAO_INATIVA = 'SESSAO_INATIVA';
/** 401 da sessão no teto desde o login (12 h no BKO, 8 h no portal). O `CODIGOS_AUTH.sessaoTeto` do Core usa este valor. */
export const CODIGO_SESSAO_TETO = 'SESSAO_TETO';
/** Texto do `SESSAO_INATIVA`, sem prefixo (ADR 0078 D6). */
export const MENSAGEM_SESSAO_INATIVA = 'Sua sessão expirou por inatividade.';
/** Texto do `SESSAO_TETO`, o mesmo no BKO e no portal, sem prefixo (ADR 0078 D6). */
export const MENSAGEM_SESSAO_TETO = 'Sua sessão chegou ao limite de tempo. Entre novamente.';

export type CodigoFimDeSessao = typeof CODIGO_SESSAO_INATIVA | typeof CODIGO_SESSAO_TETO;

/** Os 401 que encerram a sessão sem tentar renovar: o cliente limpa a sessão e vai ao Entrar com a mensagem. */
export function ehFimDeSessao(codigo: unknown): codigo is CodigoFimDeSessao {
  return codigo === CODIGO_SESSAO_INATIVA || codigo === CODIGO_SESSAO_TETO;
}

/** Texto do fim da sessão pelo código. */
export function mensagemDoFimDeSessao(codigo: CodigoFimDeSessao): string {
  return codigo === CODIGO_SESSAO_TETO ? MENSAGEM_SESSAO_TETO : MENSAGEM_SESSAO_INATIVA;
}

/** As duas expirações da sessão web (ISO UTC), no corpo (`expira_inatividade_em`, `expira_teto_em`) e nos cabeçalhos. */
export const ExpiracoesSessaoSchema = z.object({
  expira_inatividade_em: z.string().datetime({ offset: true }),
  expira_teto_em: z.string().datetime({ offset: true }),
});
export type ExpiracoesSessao = z.output<typeof ExpiracoesSessaoSchema>;

/**
 * Lado do servidor: a requisição pediu para contar como uso? Os cabeçalhos chegam em minúsculas (como em
 * `ServicosCore.autenticar`). Só `1` conta; o resto (ausente, `0`, `true`) não.
 */
export function pediuUso(cabecalhos: Readonly<Record<string, string | undefined>>): boolean {
  return cabecalhos[CABECALHO_USO]?.trim() === VALOR_USO;
}

/** Lado do servidor: os dois cabeçalhos da resposta autenticada. */
export function cabecalhosDeExpiracao(exp: ExpiracoesSessao): Record<string, string> {
  return { [CABECALHO_EXPIRA_INATIVIDADE]: exp.expira_inatividade_em, [CABECALHO_EXPIRA_TETO]: exp.expira_teto_em };
}

/** As expirações no relógio local do navegador (milissegundos desde a época). */
export interface ExpiracoesLocais {
  inatividadeEm: number;
  tetoEm: number;
}

function instante(v: string | null | undefined): number | null {
  if (!v) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Lado do cliente: converte as expirações do servidor para o relógio local, com o `Date` da resposta (`agoraLocal - Date`
 * é o desvio entre os dois relógios). Sem `Date` válido, usa os instantes como vieram. Sem as duas expirações, `null`.
 */
export function expiracoesNoRelogioLocal(
  exp: { expira_inatividade_em?: string | null; expira_teto_em?: string | null },
  dataDoServidor: string | null | undefined,
  agoraLocal: number,
): ExpiracoesLocais | null {
  const inatividade = instante(exp.expira_inatividade_em);
  const teto = instante(exp.expira_teto_em);
  if (inatividade === null || teto === null) return null;
  const servidor = instante(dataDoServidor);
  const desvio = servidor === null ? 0 : agoraLocal - servidor;
  return { inatividadeEm: inatividade + desvio, tetoEm: teto + desvio };
}

/** Lado do cliente: lê os cabeçalhos `x-macuxi-expira-*` e o `Date` de uma resposta. Sem os dois cabeçalhos, `null`. */
export function lerExpiracoesDaResposta(cabecalhos: { get(nome: string): string | null }, agoraLocal: number): ExpiracoesLocais | null {
  return expiracoesNoRelogioLocal(
    { expira_inatividade_em: cabecalhos.get(CABECALHO_EXPIRA_INATIVIDADE), expira_teto_em: cabecalhos.get(CABECALHO_EXPIRA_TETO) },
    cabecalhos.get('date'),
    agoraLocal,
  );
}

/**
 * Lado do cliente (ADR 0079 D5): o aviso "Sua sessão vai expirar".
 * - `mostrar`: faltam `SESSAO_WEB.avisoAntesS` ou menos para a menor das duas expirações;
 * - `motivo`: qual das duas vence primeiro (no empate, o teto: "Continuar" não adiantaria);
 * - `continuar`: o botão "Continuar" só aparece quando a menor é a de inatividade;
 * - `restanteMs`: até a menor (0 quando já passou).
 */
export interface AvisoDeExpiracao {
  mostrar: boolean;
  motivo: 'inatividade' | 'teto';
  continuar: boolean;
  expiraEm: number;
  restanteMs: number;
}

export function avisoDeExpiracao(exp: ExpiracoesLocais, agoraLocal: number): AvisoDeExpiracao {
  const motivo = exp.inatividadeEm < exp.tetoEm ? 'inatividade' : 'teto';
  const expiraEm = Math.min(exp.inatividadeEm, exp.tetoEm);
  const restanteMs = Math.max(0, expiraEm - agoraLocal);
  return { mostrar: restanteMs <= SESSAO_WEB.avisoAntesS * 1000, motivo, continuar: motivo === 'inatividade', expiraEm, restanteMs };
}
