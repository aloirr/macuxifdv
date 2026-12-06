import { describe, expect, it } from 'vitest';
import {
  avaliarElegibilidadePrazosPorValor,
  validarPagamento,
  validarValorMinimoPrazo,
  type FormaDePagamento,
  type PrazoDePagamento,
} from './pagamento';

const FORMA_BOLETO: FormaDePagamento = {
  id: 'forma-1',
  codigo: 'BOL',
  nome: 'Boleto',
  ativo: true,
  ordem: 1,
};

const PRAZO_AV: PrazoDePagamento = {
  id: 'prazo-av',
  forma_pagamento_id: 'forma-1',
  codigo: 'AV',
  descricao: 'À vista',
  parcelas_dias: [0],
  prazo_medio_dias: 0,
  valor_minimo_cents: 0,
  ordem: 1,
  ativo: true,
};

const PRAZO_30_60: PrazoDePagamento = {
  id: 'prazo-30-60',
  forma_pagamento_id: 'forma-1',
  codigo: '30/60',
  descricao: '30/60 dias',
  parcelas_dias: [30, 60],
  prazo_medio_dias: 45,
  valor_minimo_cents: 150_000, // R$ 1.500,00
  ordem: 2,
  ativo: true,
};

const PRAZO_30_60_90: PrazoDePagamento = {
  id: 'prazo-30-60-90',
  forma_pagamento_id: 'forma-1',
  codigo: '30/60/90',
  descricao: '30/60/90 dias',
  parcelas_dias: [30, 60, 90],
  prazo_medio_dias: 60,
  valor_minimo_cents: 300_000, // R$ 3.000,00
  ordem: 3,
  ativo: true,
};

describe('RN-VEN-48: valor_minimo_cents do prazo de pagamento (base sem ST/IPI)', () => {
  it('RN-VEN-48: libera prazo sem mínimo (0 ou ausente) para qualquer valor', () => {
    expect(validarValorMinimoPrazo(PRAZO_AV, 1_000)).toEqual({
      prazo_id: 'prazo-av',
      elegivel: true,
      valor_base_pedido_cents: 1_000,
      valor_minimo_cents: 0,
      faltante_cents: 0,
    });
    expect(validarValorMinimoPrazo({ id: 'sem-min' }, 0).elegivel).toBe(true);
  });

  it('RN-VEN-48: calcula elegibilidade e diferença faltante exata em centavos sobre valor base sem ST/IPI', () => {
    // Base = R$ 1.200,00 (mesmo que com ST/IPI fosse R$ 1.600,00, vale só a base = 120.000)
    const res = validarValorMinimoPrazo(PRAZO_30_60, 120_000);
    expect(res).toEqual({
      prazo_id: 'prazo-30-60',
      elegivel: false,
      valor_base_pedido_cents: 120_000,
      valor_minimo_cents: 150_000,
      faltante_cents: 30_000,
    });

    // Exatamente igual ao mínimo = elegível com faltante 0
    expect(validarValorMinimoPrazo(PRAZO_30_60, 150_000)).toEqual({
      prazo_id: 'prazo-30-60',
      elegivel: true,
      valor_base_pedido_cents: 150_000,
      valor_minimo_cents: 150_000,
      faltante_cents: 0,
    });
  });

  it('RN-VEN-48: avalia lista de prazos mostrando elegíveis e faltante para prazos mais longos', () => {
    const lista = avaliarElegibilidadePrazosPorValor([PRAZO_AV, PRAZO_30_60, PRAZO_30_60_90], 180_000);
    expect(lista.map((x) => ({ id: x.prazo_id, elegivel: x.elegivel, faltante: x.faltante_cents }))).toEqual([
      { id: 'prazo-av', elegivel: true, faltante: 0 },
      { id: 'prazo-30-60', elegivel: true, faltante: 0 },
      { id: 'prazo-30-60-90', elegivel: false, faltante: 120_000 },
    ]);
  });

  it('RN-VEN-48: validarPagamento recusa quando valor_base_pedido_cents está abaixo do mínimo do prazo e aceita quando atinge', () => {
    const bloqueado = validarPagamento({
      forma: FORMA_BOLETO,
      prazo: PRAZO_30_60,
      cliente: { formas_pagamento: ['BOL'], prazo_medio_max_dias: 90 },
      valor_base_pedido_cents: 100_000,
    });
    expect(bloqueado).toMatchObject({
      ok: false,
      codigo: 'RN-VEN-48',
      motivo: 'valor_abaixo_do_minimo_do_prazo',
      faltante_cents: 50_000,
    });

    const liberado = validarPagamento({
      forma: FORMA_BOLETO,
      prazo: PRAZO_30_60,
      cliente: { formas_pagamento: ['BOL'], prazo_medio_max_dias: 90 },
      valor_base_pedido_cents: 150_000,
    });
    expect(liberado).toEqual({ ok: true });
  });
});
