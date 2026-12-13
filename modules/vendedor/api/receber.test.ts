import { describe, expect, it } from 'vitest';

import { PedidoPush } from '../contracts';
import { combinarObservacoesParaPersistencia, conteudoDoEnvio } from '../domain';
import { SQL_PEDIDO_EXISTENTE } from './receber';

describe('RN-VEN-33: reenvio simultâneo do mesmo pedido', () => {
  it('RN-VEN-33: a leitura do pedido existente trava a linha (for update), para o segundo envio esperar e cair na idempotência', () => {
    expect(SQL_PEDIDO_EXISTENTE).toMatch(/from vendedor\.pedido where id = \$1 for update$/);
  });
});

describe('T-0165 (O1): observação do pedido e observação da entrega separadas no push', () => {
  it('PedidoPush aceita observacao (500) e observacao_entrega (500), rejeita 501 e muda o hash_envio', () => {
    const base = {
      id: '9f0c6b9e-6c3f-4b5f-8b3a-1f4a0f7d1c99',
      customer_id: '9f0c6b9e-6c3f-4b5f-8b3a-1f4a0f7d1c01',
      discount_pct: 0,
      payment_terms: 'À vista',
      created_offline_at: null,
      route_stop_id: null,
      total_cents: 1000,
      items: [{ product_id: '9f0c6b9e-6c3f-4b5f-8b3a-1f4a0f7d1c02', quantity: 1 }],
    };
    const obsP = 'P'.repeat(500);
    const obsE = 'E'.repeat(500);
    expect(PedidoPush.safeParse({ ...base, observacao: obsP, observacao_entrega: obsE }).success).toBe(true);
    expect(PedidoPush.safeParse({ ...base, observacao_entrega: 'E'.repeat(501) }).success).toBe(false);
    expect(combinarObservacoesParaPersistencia(obsP, obsE)).toBe(`${obsP}\nEntrega: ${obsE}`);
    expect(conteudoDoEnvio({ ...base, observacao: obsP, observacao_entrega: 'A' })).not.toBe(
      conteudoDoEnvio({ ...base, observacao: obsP, observacao_entrega: 'B' }),
    );
  });
});
