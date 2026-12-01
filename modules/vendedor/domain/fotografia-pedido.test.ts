import { describe, expect, it } from 'vitest';
import { fotografiaDoPedido } from './fotografia-pedido';

const V = '00000000-0000-4000-8000-000000000001';
const S = '00000000-0000-4000-8000-000000000002';
const G = '00000000-0000-4000-8000-000000000003';

describe('RN-CORE-88: fotografia da hierarquia no pedido (H3)', () => {
  it('RN-CORE-88: vendedor com supervisor e gerente grava o trio do momento', () => {
    expect(fotografiaDoPedido(V, { usuario_id: V, supervisor_id: S, gerente_id: G })).toEqual({ vendedor_id: V, supervisor_id: S, gerente_id: G });
  });
  it('RN-CORE-88: vendedor abaixo direto do gerente grava supervisor vazio', () => {
    expect(fotografiaDoPedido(V, { usuario_id: V, supervisor_id: null, gerente_id: G })).toEqual({ vendedor_id: V, supervisor_id: null, gerente_id: G });
  });
  it('RN-CORE-88: usuário inexistente (tudo nulo) ou consulta indisponível grava sem fotografia, sem falhar', () => {
    const vazio = { vendedor_id: V, supervisor_id: null, gerente_id: null };
    expect(fotografiaDoPedido(V, { usuario_id: V, supervisor_id: null, gerente_id: null })).toEqual(vazio);
    expect(fotografiaDoPedido(V, null)).toEqual(vazio);
  });
  it('RN-CORE-88: resposta de outro usuário não vira fotografia deste pedido', () => {
    expect(fotografiaDoPedido(V, { usuario_id: S, supervisor_id: null, gerente_id: G })).toEqual({ vendedor_id: V, supervisor_id: null, gerente_id: null });
  });
});
