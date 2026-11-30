import { describe, expect, it } from 'vitest';
import { ENTIDADE_SYNC_CONTA_EXCLUSAO, PedirExclusaoContaSchema } from '../../contracts';
import { estadoDoPedido, itemDoPedidoDeExclusao, podePedirExclusao } from './conta-exclusao';

const ID = '11111111-1111-4111-8111-111111111111';

describe('RN-CORE-97 (a): o pedido sai pela fila do aparelho, com o UUID dele', () => {
  it('RN-CORE-97 (a): o item da fila usa a entidade conta_exclusao e o payload só tem o id', () => {
    const item = itemDoPedidoDeExclusao(ID);
    expect(item).toMatchObject({ id: ID, entidade: 'conta_exclusao', payload: { id: ID } });
    expect(PedirExclusaoContaSchema.safeParse(item.payload).success).toBe(true);
    expect(ENTIDADE_SYNC_CONTA_EXCLUSAO.nome).toBe('conta_exclusao');
    expect(ENTIDADE_SYNC_CONTA_EXCLUSAO.direcao).toBe('push');
  });
});

describe('RN-CORE-97 (b): o estado do pedido na tela', () => {
  it('RN-CORE-97 (b): sem item e sem pedido guardado, o usuário pode pedir', () => {
    const e = estadoDoPedido([], null);
    expect(e).toEqual({ tipo: 'nenhum' });
    expect(podePedirExclusao(e)).toBe(true);
  });
  it('RN-CORE-97 (b): item pendente na fila = na fila, sem novo pedido', () => {
    const e = estadoDoPedido([{ entidade: 'conta_exclusao', situacao: 'pendente', ultimo_erro: '' }], null);
    expect(e).toEqual({ tipo: 'na_fila' });
    expect(podePedirExclusao(e)).toBe(false);
  });
  it('RN-CORE-97 (d): o único administrador volta com a mensagem do servidor (o app tenta o mesmo pedido de novo, sem pedido novo)', () => {
    const e = estadoDoPedido([{ entidade: 'conta_exclusao', situacao: 'falhou', ultimo_erro: 'Antes de excluir sua conta, defina outro administrador.' }], null);
    expect(e).toEqual({ tipo: 'recusado', mensagem: 'Antes de excluir sua conta, defina outro administrador.' });
    expect(podePedirExclusao(e)).toBe(false);
  });
  it('RN-CORE-97 (b): aceito pelo servidor = enviado ao administrador, sem novo pedido', () => {
    const e = estadoDoPedido([{ entidade: 'visita', situacao: 'pendente', ultimo_erro: '' }], { id: ID, pedido_em: '2026-11-30T20:00:00.000Z' });
    expect(e).toEqual({ tipo: 'enviado', pedido_em: '2026-11-30T20:00:00.000Z' });
    expect(podePedirExclusao(e)).toBe(false);
  });
});
