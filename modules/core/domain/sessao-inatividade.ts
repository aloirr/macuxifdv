/**
 * RN-CORE-82 (ADR 0079 D1; T-0211): a sessão do BKO e a do portal `config.` terminam depois de 60 min sem uso ou no teto desde o
 * login (12 h no BKO, 8 h no portal). Funções puras; quem lê e grava o uso é a API (`autenticacao.ts`, `super-admin.ts`).
 * Os limites vêm do SDK (`SESSAO_WEB`), para o cliente web e o servidor falarem dos mesmos números. Campo e Gestão não usam nada
 * daqui (ADR 0079 D6).
 */
import { SESSAO_WEB, type ExpiracoesSessao } from '@macuxi/platform-sdk';

export type EstadoDaSessaoWeb = 'viva' | 'inativa' | 'teto';

const MIN = 60_000;
const HORA = 60 * MIN;

/** Teto desde o login: 12 h no BKO, 8 h no portal. */
export function tetoDaSessaoWebHoras(canal: 'bko' | 'portal'): number {
  return canal === 'portal' ? SESSAO_WEB.tetoHorasPortal : SESSAO_WEB.tetoHorasBko;
}

/**
 * `teto` quando `agora >= iniciadaEm + tetoHoras` (vem antes: "Continuar" não adiantaria); senão `inativa` quando passaram MAIS de
 * 60 min desde o último uso; senão `viva`.
 */
export function estadoDaSessaoWeb(e: { iniciadaEm: Date; ultimoUsoEm: Date; agora: Date; tetoHoras: number }): EstadoDaSessaoWeb {
  if (e.agora.getTime() >= e.iniciadaEm.getTime() + e.tetoHoras * HORA) return 'teto';
  if (e.agora.getTime() - e.ultimoUsoEm.getTime() > SESSAO_WEB.inatividadeMin * MIN) return 'inativa';
  return 'viva';
}

/** O uso só é gravado quando já passou 1 min ou mais desde a última marca (no máximo uma escrita por minuto por sessão). */
export function deveMarcarUso(ultimoUsoEm: Date, agora: Date): boolean {
  return agora.getTime() - ultimoUsoEm.getTime() >= SESSAO_WEB.marcarUsoS * 1000;
}

export type QuandoMarcarUso = 'nunca' | 'se_passou_1_min' | 'sempre';
export type DecisaoDeUso = { acao: 'seguir' } | { acao: 'marcar' } | { acao: 'encerrar'; fim: Exclude<EstadoDaSessaoWeb, 'viva'> };

/**
 * RN-CORE-82: a decisão única sobre o uso de uma sessão web (BKO e portal). `encerrar` (inativa ou no teto: a API revoga e responde
 * 401); `marcar` (viva e `sempre`, ou `se_passou_1_min` com 1 min ou mais desde a última marca); `seguir` (viva, sem escrita).
 */
export function avaliarUsoDaSessao(e: { iniciadaEm: Date; ultimoUsoEm: Date; agora: Date; tetoHoras: number; marcar: QuandoMarcarUso }): DecisaoDeUso {
  const estado = estadoDaSessaoWeb(e);
  if (estado !== 'viva') return { acao: 'encerrar', fim: estado };
  if (e.marcar === 'sempre' || (e.marcar === 'se_passou_1_min' && deveMarcarUso(e.ultimoUsoEm, e.agora))) return { acao: 'marcar' };
  return { acao: 'seguir' };
}

/** Quando a sessão acaba sem uso (último uso + 60 min) e o teto (início + teto), em ISO UTC. */
export function expiracoesDaSessao(e: { iniciadaEm: Date; ultimoUsoEm: Date; tetoHoras: number }): ExpiracoesSessao {
  return {
    expira_inatividade_em: new Date(e.ultimoUsoEm.getTime() + SESSAO_WEB.inatividadeMin * MIN).toISOString(),
    expira_teto_em: new Date(e.iniciadaEm.getTime() + e.tetoHoras * HORA).toISOString(),
  };
}
