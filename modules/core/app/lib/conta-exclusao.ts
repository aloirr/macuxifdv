/**
 * "Excluir minha conta" no app (RN-CORE-97; T-0221). Puro: o item da fila (entidade `conta_exclusao`, UUID do aparelho) e o estado do
 * pedido que a tela mostra. O pedido sai pela fila, também sem sinal; a sessão só cai quando o administrador executa.
 */
import type { NovoItemOutbox } from '@macuxi/platform-sdk';
import { ENTIDADE_CONTA_EXCLUSAO, TEXTOS_EXCLUSAO_CONTA, type PedirExclusaoConta } from '../../contracts';

/** Chave do armazenamento do módulo: o pedido que este aparelho já mandou e o servidor aceitou. */
export const CHAVE_PEDIDO_EXCLUSAO = 'conta_exclusao.pedido';

export interface PedidoGuardado {
  id: string;
  pedido_em: string;
}

interface ItemDaFila {
  entidade: string;
  situacao: string;
  ultimo_erro: string;
}

export type EstadoDoPedido =
  | { tipo: 'nenhum' }
  /** Gravado no aparelho, ainda sem chegar ao servidor. */
  | { tipo: 'na_fila' }
  /** O servidor recusou (ex.: único administrador); a mensagem diz o que fazer. */
  | { tipo: 'recusado'; mensagem: string }
  /** O servidor aceitou: o administrador decide. */
  | { tipo: 'enviado'; pedido_em: string };

export function itemDoPedidoDeExclusao(id: string): NovoItemOutbox {
  const payload: PedirExclusaoConta = { id };
  return { id, entidade: ENTIDADE_CONTA_EXCLUSAO, payload, rotulo: 'Pedido de exclusão da conta' };
}

/** A fila manda: item pendente = na fila; item que falhou = recusado com a mensagem do servidor; sem item, vale o que o aparelho guardou. */
export function estadoDoPedido(fila: readonly ItemDaFila[], guardado: PedidoGuardado | null): EstadoDoPedido {
  const item = fila.find((i) => i.entidade === ENTIDADE_CONTA_EXCLUSAO);
  if (item) return item.situacao === 'falhou' && item.ultimo_erro ? { tipo: 'recusado', mensagem: item.ultimo_erro } : { tipo: 'na_fila' };
  return guardado ? { tipo: 'enviado', pedido_em: guardado.pedido_em } : { tipo: 'nenhum' };
}

/** O botão de pedir só vale sem pedido na fila (o servidor também devolve o pedido aberto, RN-CORE-97 b). O recusado tenta de novo o mesmo item. */
export const podePedirExclusao = (e: EstadoDoPedido): boolean => e.tipo === 'nenhum';

/** Texto do estado: na fila ainda não chegou ao servidor (não diz "enviado"); `null` quando não há o que dizer. */
export function textoDoPedido(e: EstadoDoPedido): string | null {
  if (e.tipo === 'na_fila') return TEXTOS_EXCLUSAO_CONTA.naFila;
  return e.tipo === 'enviado' ? TEXTOS_EXCLUSAO_CONTA.enviado : null;
}

/** Repetir não resolve a recusa do único administrador (RN-CORE-97 d): só o aviso; as outras falhas se resolvem repetindo. */
export const podeTentarDeNovo = (e: Extract<EstadoDoPedido, { tipo: 'recusado' }>): boolean => e.mensagem !== TEXTOS_EXCLUSAO_CONTA.unicoAdmin;
