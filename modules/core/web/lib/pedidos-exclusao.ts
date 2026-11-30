/**
 * Visão da tela "Pedidos de exclusão" do BKO (RN-CORE-97; T-0221): funções puras sobre `GET /v1/core/conta/exclusao/pedidos`.
 * Sem React e sem rede.
 */
import { BOM_CSV, celulaCsv } from '@macuxi/comum/csv';
import { MOTIVO_RECUSA_MAX, MOTIVO_RECUSA_MIN, type PedidoExclusaoItem, type SituacaoContaExclusao } from '../../contracts';

export const ROTULO_SITUACAO: Readonly<Record<SituacaoContaExclusao, string>> = { pedida: 'Aguardando', executada: 'Excluída', recusada: 'Recusada' };
export const ROTULO_ORIGEM: Readonly<Record<PedidoExclusaoItem['origem'], string>> = { app: 'App ou BKO', web: 'Página pública' };

/** Filtro da URL: só valores conhecidos; qualquer outro volta a "pedida". */
export function situacaoDaUrl(v: string | null): SituacaoContaExclusao {
  return v === 'executada' || v === 'recusada' ? v : 'pedida';
}

/** RN-CORE-97 (c): o motivo da recusa tem de 10 a 500 letras depois de aparado; devolve o texto do problema ou `null`. */
export function problemaDoMotivo(motivo: string): string | null {
  const n = motivo.trim().length;
  if (n < MOTIVO_RECUSA_MIN) return `Escreva o motivo com pelo menos ${MOTIVO_RECUSA_MIN} letras.`;
  if (n > MOTIVO_RECUSA_MAX) return `Escreva o motivo com até ${MOTIVO_RECUSA_MAX} letras.`;
  return null;
}

export function quandoEmPortugues(iso: string | null, fuso: string): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
}

/** CSV com ponto e vírgula (Excel pt-BR). */
export function csvDePedidos(itens: readonly PedidoExclusaoItem[], fuso: string): string {
  const cab = ['Usuário', 'E-mail', 'Perfil', 'Origem', 'Situação', 'Pedido em', 'Decidido em', 'Motivo da recusa'];
  const linhas = itens.map((p) =>
    [p.nome, p.email, p.perfil, ROTULO_ORIGEM[p.origem], ROTULO_SITUACAO[p.situacao], quandoEmPortugues(p.pedida_em, fuso), quandoEmPortugues(p.decidida_em, fuso), p.motivo_recusa ?? ''].map(celulaCsv).join(';'),
  );
  return BOM_CSV + `${[cab.map(celulaCsv).join(';'), ...linhas].join('\r\n')}\r\n`;
}
