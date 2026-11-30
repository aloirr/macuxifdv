/**
 * T-0221 (RN-CORE-97): pedido público de exclusão da conta. O `id` nasce na página (UUID), a resposta da API (sempre 202) vira a
 * mesma mensagem para todos, e só a falha do envio vira erro com "Tentar de novo".
 */
import { describe, expect, it, vi } from 'vitest';
import { ApiRequestError, mensagemSemConexao, MODO_API } from '@macuxi/platform-sdk/web';

import { novoIdDoPedido, pedirExclusao, validarExclusao, type PedidoExclusaoPublico } from './excluir-conta';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('RN-CORE-97: página pública de exclusão de conta', () => {
  it('o id do pedido é um UUID v4 gerado na página, novo a cada pedido', () => {
    const a = novoIdDoPedido();
    expect(a).toMatch(UUID);
    expect(novoIdDoPedido()).not.toBe(a);
  });

  it('envia { id, email, senha } (e-mail sem espaços nas pontas) e devolve "enviado" na resposta 202', async () => {
    const enviar = vi.fn(async (_c: PedidoExclusaoPublico) => undefined);
    const id = novoIdDoPedido();
    const r = await pedirExclusao({ email: '  ana@empresa.com.br ', senha: 'Senha-123' }, id, enviar);
    expect(enviar).toHaveBeenCalledWith({ id, email: 'ana@empresa.com.br', senha: 'Senha-123' });
    expect(r).toEqual({ tipo: 'enviado' });
  });

  it('sem conexão: erro com o texto do SDK (o "Tentar de novo" repete o mesmo id)', async () => {
    const semRede = new ApiRequestError(0, 'network', mensagemSemConexao(MODO_API));
    const enviar = vi.fn(async (_c: PedidoExclusaoPublico) => {
      throw semRede;
    });
    const id = novoIdDoPedido();
    const r = await pedirExclusao({ email: 'ana@empresa.com.br', senha: 'x' }, id, enviar);
    expect(r).toEqual({ tipo: 'erro', mensagem: semRede.message });
    await pedirExclusao({ email: 'ana@empresa.com.br', senha: 'x' }, id, enviar);
    expect(enviar.mock.calls.map(([c]) => c.id)).toEqual([id, id]);
  });

  it('valida e-mail e senha antes de enviar (mesma conferência do Entrar)', () => {
    expect(validarExclusao({ email: '', senha: '' })).toEqual({ email: 'Informe o seu e-mail.', senha: 'Informe a sua senha.' });
    expect(validarExclusao({ email: 'ana@empresa.com.br', senha: 'x' })).toEqual({});
  });
});
