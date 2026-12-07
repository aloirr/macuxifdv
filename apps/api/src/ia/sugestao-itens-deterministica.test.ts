/**
 * Testes unitários da função pura `montarSugestaoItensDeterministica` (`RN-VEN-22`, `RN-IA-13`, `RN-VEN-15`, `RN-VEN-43`).
 */
import { describe, expect, it } from 'vitest';
import type { CandidatoMixSugestaoIa } from './ferramentas';
import {
  calcularMetasComerciaisSugestao,
  calcularSubtotalCarrinhoAtualCents,
  montarSugestaoItensDeterministica,
} from './sugestao-itens-deterministica';

const P1 = '11111111-1111-4111-8111-111111111101';
const P2 = '11111111-1111-4111-8111-111111111102';
const P3 = '11111111-1111-4111-8111-111111111103';
const P4 = '11111111-1111-4111-8111-111111111104';

function cand(
  id: string,
  sku: string,
  precoUnitCents: number,
  op: Partial<CandidatoMixSugestaoIa> = {},
): CandidatoMixSugestaoIa {
  return {
    product_id: id,
    sku,
    nome: `Produto ${sku}`,
    aplicacao: null,
    unidade_base: 'UN',
    caixa_master_unidade: null,
    caixa_master_fator: null,
    preco_unitario_cents: precoUnitCents,
    preco_caixa_master_cents: null,
    estoque_disponivel_base: 100,
    origem_candidato: 'perfil_regiao',
    frequencia_pedidos: 5,
    quantidade_media_sugerida: 1,
    clientes_distintos_anonimos: 4,
    motivo_anonimo: 'Alto giro em clientes do mesmo perfil no bairro e cidade',
    ...op,
  };
}

describe('montarSugestaoItensDeterministica (RN-VEN-22, RN-IA-13)', () => {
  it('RN-VEN-22 / RN-IA-13: calcula piso_minimo, piso_estrito (+25%) e alvo_comercial (limitando crédito somente quando bloqueante)', () => {
    const semBloqueio = calcularMetasComerciaisSugestao({
      pedido_minimo_cents_tenant: 100_000,
      valor_minimo_prazo_cents: 120_000,
      ticket_medio_historico_cliente_cents: 0,
      ticket_medio_perfil_regiao_cents: 180_000,
      credito_disponivel_cents: 140_000,
      politica_credito_bloqueante: false,
    });
    expect(semBloqueio.piso_minimo_cents).toBe(120_000);
    expect(semBloqueio.referencia_ticket_cents).toBe(180_000);
    expect(semBloqueio.piso_estrito_acima_minimo_cents).toBe(150_000);
    // Política não bloqueante: alvo permanece R$ 1.800,00 mesmo com crédito R$ 1.400,00
    expect(semBloqueio.alvo_comercial_cents).toBe(180_000);
    expect(semBloqueio.limitado_por_credito_bloqueante).toBe(false);

    const comBloqueio = calcularMetasComerciaisSugestao({
      pedido_minimo_cents_tenant: 100_000,
      valor_minimo_prazo_cents: 120_000,
      ticket_medio_historico_cliente_cents: 220_000,
      ticket_medio_perfil_regiao_cents: 180_000,
      credito_disponivel_cents: 160_000,
      politica_credito_bloqueante: true,
    });
    // Histórico do próprio cliente prevalece sobre região; crédito bloqueante limita alvo
    expect(comBloqueio.referencia_ticket_cents).toBe(220_000);
    expect(comBloqueio.alvo_comercial_cents).toBe(160_000);
    expect(comBloqueio.limitado_por_credito_bloqueante).toBe(true);
  });

  it('test_RN_VEN_22_sugestao_ia_sempre_acima_do_pedido_minimo: complementa deterministicamente acima de piso_estrito (+25%) mesmo quando o LLM devolve itens abaixo ou iguais ao mínimo', () => {
    const res = montarSugestaoItensDeterministica({
      subtotal_carrinho_atual_cents: 40_000, // R$ 400 no carrinho
      product_ids_no_carrinho: new Set([P1]),
      pedido_minimo_cents_tenant: 100_000, // R$ 1.000 mínimo do tenant
      valor_minimo_prazo_cents: 80_000,
      ticket_medio_historico_cliente_cents: 0,
      ticket_medio_perfil_regiao_cents: 110_000,
      credito_disponivel_cents: 500_000,
      politica_credito_bloqueante: false,
      fonte_mix: 'perfil_bairro_cidade',
      // LLM tenta duplicar P1 (que já está no carrinho) e devolve P2 com só R$ 600 (total = R$ 1.000 = exatamente no piso mínimo!)
      escolhas_llm: [
        { product_id: P1, unidade: 'UN', quantidade: 2, justificativa_curta: 'Duplicado indevido' },
        { product_id: P2, unidade: 'UN', quantidade: 3, justificativa_curta: 'Escolha inicial LLM' },
      ],
      candidatos: [
        cand(P1, 'SKU-NO-CARRINHO', 10_000),
        cand(P2, 'SKU-P2', 20_000),
        cand(P3, 'SKU-P3', 15_000, { caixa_master_unidade: 'CX', caixa_master_fator: 6, preco_caixa_master_cents: 84_000 }),
        cand(P4, 'SKU-P4', 10_000),
      ],
    });

    // Nunca duplica SKU já presente no carrinho
    expect(res.itens.map((i) => i.product_id)).not.toContain(P1);
    // Sem SKUs repetidos na resposta
    expect(new Set(res.itens.map((i) => i.product_id)).size).toBe(res.itens.length);
    // RN-VEN-22: total projetado SEMPRE estritamente acima do piso mínimo e >= piso_estrito (+25% = R$ 1.250,00)
    expect(res.resumo.piso_minimo_cents).toBe(100_000);
    expect(res.resumo.piso_estrito_acima_minimo_cents).toBe(125_000);
    expect(res.resumo.alvo_comercial_cents).toBe(125_000);
    expect(res.resumo.total_projetado_cents).toBeGreaterThan(res.resumo.piso_minimo_cents);
    expect(res.resumo.total_projetado_cents).toBeGreaterThanOrEqual(res.resumo.piso_estrito_acima_minimo_cents);
    expect(res.resumo.total_projetado_cents).toBe(
      res.resumo.subtotal_carrinho_atual_cents + res.resumo.subtotal_sugerido_cents,
    );
    expect(res.alertas).toEqual([]);
  });

  it('RN-IA-13 / RN-VEN-15: promove para Caixa Master com preço próprio quando fecha o gap do alvo comercial', () => {
    const res = montarSugestaoItensDeterministica({
      subtotal_carrinho_atual_cents: 0,
      product_ids_no_carrinho: [],
      pedido_minimo_cents_tenant: 50_000,
      valor_minimo_prazo_cents: 100_000, // prazo 30/60 exige mínimo R$ 1.000 → piso estrito R$ 1.250
      ticket_medio_historico_cliente_cents: 150_000,
      ticket_medio_perfil_regiao_cents: 90_000,
      credito_disponivel_cents: null,
      politica_credito_bloqueante: false,
      fonte_mix: 'historico_cliente',
      candidatos: [
        cand(P2, 'FILTRO-CM', 5_000, {
          origem_candidato: 'historico_cliente',
          caixa_master_unidade: 'CX',
          caixa_master_fator: 12,
          preco_caixa_master_cents: 55_000, // preço próprio da Caixa Master (RN-VEN-15)
          estoque_disponivel_base: 48, // 4 caixas disponíveis
        }),
      ],
    });

    expect(res.itens).toHaveLength(1);
    expect(res.itens[0]!.unidade).toBe('CX');
    expect(res.itens[0]!.preco_unitario_cents).toBe(55_000);
    expect(res.itens[0]!.caixa_master_unidade).toBe('CX');
    expect(res.itens[0]!.caixa_master_quantidade).toBe(12);
    expect(res.resumo.total_projetado_cents).toBeGreaterThanOrEqual(150_000);
    expect(res.resumo.fonte_mix).toBe('historico_cliente');
  });

  it('RN-VEN-22: quando falta estoque ou catálogo para superar o piso mínimo, devolve máximo disponível e emite alerta claro', () => {
    const res = montarSugestaoItensDeterministica({
      subtotal_carrinho_atual_cents: 10_000,
      product_ids_no_carrinho: [],
      pedido_minimo_cents_tenant: 200_000, // mínimo R$ 2.000
      valor_minimo_prazo_cents: 0,
      ticket_medio_historico_cliente_cents: 0,
      ticket_medio_perfil_regiao_cents: 0,
      credito_disponivel_cents: null,
      politica_credito_bloqueante: false,
      fonte_mix: 'catalogo_filial',
      candidatos: [
        cand(P2, 'ULTIMO-2', 15_000, { origem_candidato: 'catalogo_filial', estoque_disponivel_base: 2 }), // máx R$ 300
        cand(P3, 'SEM-ESTOQUE', 50_000, { origem_candidato: 'catalogo_filial', estoque_disponivel_base: 0 }),
      ],
    });

    expect(res.itens).toHaveLength(1);
    expect(res.itens[0]!.product_id).toBe(P2);
    expect(res.itens[0]!.quantidade).toBe(2);
    expect(res.resumo.subtotal_sugerido_cents).toBe(30_000);
    expect(res.resumo.total_projetado_cents).toBe(40_000);
    expect(res.alertas.length).toBeGreaterThan(0);
    expect(res.alertas[0]).toMatch(/insuficiente para superar o valor mínimo/i);
  });

  it('RN-IA-13: respeita teto de crédito disponível quando política de crédito é bloqueante e emite alerta quando crédito não bloqueante é excedido', () => {
    const bloqueante = montarSugestaoItensDeterministica({
      subtotal_carrinho_atual_cents: 30_000,
      product_ids_no_carrinho: [],
      pedido_minimo_cents_tenant: 100_000,
      valor_minimo_prazo_cents: 0,
      ticket_medio_historico_cliente_cents: 200_000,
      ticket_medio_perfil_regiao_cents: 0,
      credito_disponivel_cents: 80_000, // teto bloqueante R$ 800
      politica_credito_bloqueante: true,
      fonte_mix: 'perfil_cidade',
      candidatos: [cand(P2, 'ITEM-A', 25_000)],
    });

    expect(bloqueante.resumo.total_projetado_cents).toBeLessThanOrEqual(80_000);
    expect(bloqueante.alertas.some((a) => /crédito disponível bloqueante/i.test(a))).toBe(true);

    const naoBloqueante = montarSugestaoItensDeterministica({
      subtotal_carrinho_atual_cents: 30_000,
      product_ids_no_carrinho: [],
      pedido_minimo_cents_tenant: 100_000,
      valor_minimo_prazo_cents: 0,
      ticket_medio_historico_cliente_cents: 0,
      ticket_medio_perfil_regiao_cents: 130_000,
      credito_disponivel_cents: 80_000,
      politica_credito_bloqueante: false,
      fonte_mix: 'perfil_cidade',
      candidatos: [cand(P2, 'ITEM-A', 25_000)],
    });

    expect(naoBloqueante.resumo.total_projetado_cents).toBeGreaterThanOrEqual(130_000);
    expect(naoBloqueante.alertas.some((a) => /acima do crédito disponível/i.test(a))).toBe(true);
  });

  it('RN-VEN-43 / RN-VEN-15: calcula subtotal do carrinho atual aplicando Caixa Master e ajuste percentual do prazo', () => {
    const mapa = new Map([
      [
        P1,
        cand(P1, 'SKU-1', 10_000, {
          caixa_master_unidade: 'CX',
          caixa_master_fator: 10,
          preco_caixa_master_cents: 90_000,
        }),
      ],
      [P2, cand(P2, 'SKU-2', 5_000)],
    ]);

    const semAjuste = calcularSubtotalCarrinhoAtualCents(
      [
        { product_id: P1, unidade: 'CX', quantidade: 1 },
        { product_id: P2, unidade: 'UN', quantidade: 2 },
      ],
      mapa,
      0,
    );
    expect(semAjuste).toBe(100_000);

    const comAcrescimo5Pct = calcularSubtotalCarrinhoAtualCents(
      [
        { product_id: P1, unidade: 'CX', quantidade: 1 },
        { product_id: P2, unidade: 'UN', quantidade: 2 },
      ],
      mapa,
      5,
    );
    expect(comAcrescimo5Pct).toBe(105_000);
  });
});
