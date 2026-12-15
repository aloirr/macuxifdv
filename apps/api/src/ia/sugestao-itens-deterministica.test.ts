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
  const entrada = {
    subtotal_carrinho_atual_cents: 0,
    product_ids_no_carrinho: [],
    valor_minimo_prazo_cents: 0,
    ticket_medio_historico_cliente_cents: 0,
    ticket_medio_perfil_regiao_cents: 0,
    credito_disponivel_cents: null,
    politica_credito_bloqueante: false,
    fonte_mix: 'perfil_bairro_cidade',
  } as const;

  const comTeto = {
    ...entrada, pedido_minimo_cents_tenant: 800, credito_disponivel_cents: 1000, politica_credito_bloqueante: true,
  };

  it.each([[400, 1000, 1], [600, 500, 2]])('RN-VEN-22: troca o primeiro SKU de %i centavos pelo que alcança a meta', (a, b, saldo) => {
    const r = montarSugestaoItensDeterministica({
      ...comTeto, candidatos: [
        cand(P1, 'A', a, { estoque_disponivel_base: 1 }),
        cand(P2, 'B', b, { estoque_disponivel_base: saldo }),
      ],
    });
    expect(r.itens).toHaveLength(1);
    expect(r.itens[0]).toMatchObject({ product_id: P2, quantidade: saldo, subtotal_cents: 1000 });
    expect(r.alertas).toEqual([]);
  });

  it('RN-IA-13: substitui o primeiro candidato por dois outros sem duplicar SKU, nem usar crédito do carrinho', () => {
    const candidatos = [
      cand(P1, 'A', 700, { estoque_disponivel_base: 1 }),
      cand(P2, 'B', 550, { estoque_disponivel_base: 1 }),
      cand(P3, 'C', 450, { estoque_disponivel_base: 1 }),
      cand(P3, 'C', 450, { estoque_disponivel_base: 1 }),
      cand(P4, 'NO-CARRINHO', 1000),
    ];
    const e = {
      ...comTeto, candidatos, product_ids_no_carrinho: [P4], subtotal_carrinho_atual_cents: 200,
      pedido_minimo_cents_tenant: 960, credito_disponivel_cents: 1200, escolhas_llm: [{ product_id: P1 }],
    };
    const r = montarSugestaoItensDeterministica(e);
    expect(r.itens.map((i) => i.product_id)).toEqual([P2, P3]);
    expect(r.resumo.total_projetado_cents).toBe(1200);
    expect(r.alertas).toEqual([]);
    const restrita = montarSugestaoItensDeterministica({ ...e, max_itens: 1 });
    expect(restrita.resumo.total_projetado_cents).toBe(900);
    expect(restrita.alertas[0]).toMatch(/mínimo/i);
    expect(restrita.alertas[0]).not.toMatch(/estoque|catálogo|máximo disponível/i);
  });

  it('RN-VEN-23/43: ao substituir, usa a faixa e o preço do prazo, mesmo se uma unidade não couber no crédito', () => {
    const r = montarSugestaoItensDeterministica({
      ...comTeto, percentual_ajuste_prazo: 10, candidatos: [
        cand(P1, 'A', 500, { estoque_disponivel_base: 1 }),
        cand(P2, 'B', 1000, { estoque_disponivel_base: 3, faixas: [{ medida: null, quantidade_minima: 3, preco_unidade_cents: 300 }] }),
      ],
    });
    expect(r.itens[0]).toMatchObject({ product_id: P2, quantidade: 3, preco_unitario_cents: 330, subtotal_cents: 990 });
    expect(r.resumo.total_projetado_cents).toBe(990);
    expect(r.alertas.join(' ')).not.toMatch(/estoque|catálogo|máximo disponível/i);
  });

  it('RN-VEN-22: reduz uma quantidade intermediária para que os dois SKUs caibam no teto', () => {
    const r = montarSugestaoItensDeterministica({
      ...comTeto, pedido_minimo_cents_tenant: 980, candidatos: [
        cand(P1, 'A', 110, { estoque_disponivel_base: 7 }),
        cand(P2, 'B', 170, { estoque_disponivel_base: 5 }),
      ],
    });
    expect(r.itens.map((i) => [i.product_id, i.quantidade])).toEqual([[P1, 6], [P2, 2]]);
    expect(r.resumo.total_projetado_cents).toBe(1000);
    expect(r.alertas).toEqual([]);
  });

  it.each(['KG', 'M'])('RN-VEN-02: usa o saldo fracionário de %s quando nenhuma unidade inteira cabe', (unidade) => {
    const produto = cand(P1, 'A', 3000, { unidade_base: unidade, saldo_interno: 0.5, estoque_disponivel_base: null });
    const r = montarSugestaoItensDeterministica({ ...comTeto, credito_disponivel_cents: 1500, candidatos: [produto] });
    expect(r.itens[0]).toMatchObject({ unidade, quantidade: 0.5, subtotal_cents: 1500, estoque_disponivel_base: null });
    expect(r.itens[0]?.faixas_de_preco).toBeUndefined();
    expect(r.alertas).toEqual([]);
    expect(JSON.stringify(r)).not.toContain('saldo_interno');
  });

  it.each(['UN', 'CX', 'L'])('RN-VEN-02: não sugere fração de %s e não atribui a causa ao estoque', (unidade) => {
    const candidatos = [cand(P1, 'A', 3000, { unidade_base: unidade, estoque_disponivel_base: 0.5 })];
    const r = montarSugestaoItensDeterministica({ ...comTeto, candidatos });
    expect(r.itens).toEqual([]);
    expect(r.alertas[0]).toMatch(/mínimo/i);
    expect(r.alertas[0]).not.toMatch(/estoque|catálogo|máximo disponível/i);
  });

  it('RN-VEN-02/23/43: aplica a faixa à fração adequada e recalcula pelo mesmo preço do carrinho', () => {
    const produto = cand(P1, 'A', 3000, {
      unidade_base: 'KG', estoque_disponivel_base: 1.9,
      faixas: [{ medida: null, quantidade_minima: 1, preco_unidade_cents: 2000 }],
    });
    const r = montarSugestaoItensDeterministica({
      ...comTeto, pedido_minimo_cents_tenant: 2400, credito_disponivel_cents: 2750, percentual_ajuste_prazo: 10,
      candidatos: [produto],
    });
    expect(r.itens[0]).toMatchObject({ quantidade: 1.25, preco_unitario_cents: 2200, subtotal_cents: 2750 });
    expect(calcularSubtotalCarrinhoAtualCents(r.itens, new Map([[P1, produto]]), 10)).toBe(2750);
    const abaixoDaFaixa = montarSugestaoItensDeterministica({
      ...comTeto, credito_disponivel_cents: 1500, candidatos: [{ ...produto, estoque_disponivel_base: 0.5 }],
    });
    expect(abaixoDaFaixa.itens[0]).toMatchObject({ quantidade: 0.5, preco_unitario_cents: 3000, subtotal_cents: 1500 });
  });

  it('RN-VEN-02: preserva a quarta casa e o arredondamento de meio centavo sem exceder o teto', () => {
    const candidatos = [cand(P1, 'A', 5000, { unidade_base: 'M', estoque_disponivel_base: 0.5001 })];
    const e = { ...comTeto, pedido_minimo_cents_tenant: 2400, candidatos };
    const limitado = montarSugestaoItensDeterministica({ ...e, credito_disponivel_cents: 2500 });
    expect(limitado.itens[0]).toMatchObject({ quantidade: 0.5, subtotal_cents: 2500 });
    const livre = montarSugestaoItensDeterministica({ ...e, credito_disponivel_cents: 2501 });
    expect(livre.itens[0]).toMatchObject({ quantidade: 0.5001, subtotal_cents: 2501 });
  });

  it('RN-IA-13: completa com dois saldos fracionáveis sem repetir a mesma mercadoria', () => {
    const r = montarSugestaoItensDeterministica({
      ...comTeto, candidatos: [
        cand(P1, 'A', 900, { unidade_base: 'KG', estoque_disponivel_base: 0.5 }),
        cand(P2, 'B', 1100, { unidade_base: 'M', estoque_disponivel_base: 0.5 }),
      ],
    });
    expect(r.itens.map((i) => [i.product_id, i.quantidade])).toEqual([[P1, 0.5], [P2, 0.5]]);
    expect(r.resumo.total_projetado_cents).toBe(1000);
    expect(r.alertas).toEqual([]);
  });

  it('RN-VEN-02: prefere unidades inteiras quando estas já superam o piso', () => {
    const r = montarSugestaoItensDeterministica({
      ...comTeto, candidatos: [
        cand(P1, 'A', 2000, { unidade_base: 'KG', estoque_disponivel_base: 0.5 }),
        cand(P2, 'B', 900, { estoque_disponivel_base: 1 }),
      ],
    });
    expect(r.itens.map((i) => [i.product_id, i.quantidade])).toEqual([[P2, 1]]);
  });

  it.each([1, 5])('RN-VEN-22 / RN-VEN-23: conserva 4 × R$ 10 antes da queda para 5 × R$ 5 (início em %i)', (quantidade) => {
    const produto = cand(P1, '001', 1000, {
      estoque_disponivel_base: 5,
      faixas: [{ medida: null, quantidade_minima: 5, preco_unidade_cents: 500 }],
    });
    const r = montarSugestaoItensDeterministica({
      ...entrada,
      pedido_minimo_cents_tenant: 3800,
      candidatos: [produto],
      escolhas_llm: [{ product_id: P1, quantidade, justificativa_curta: 'Preço especial sem limite de crédito' }],
    });
    expect(r.itens[0]).toMatchObject({
      quantidade: 4, preco_unitario_cents: 1000, subtotal_cents: 4000, justificativa_curta: produto.motivo_anonimo,
    });
    expect(r.resumo.total_projetado_cents).toBe(4000);
    expect(r.alertas).toHaveLength(1);
    expect(r.alertas[0]).toMatch(/superou o mínimo/i);
  });

  it('RN-IA-13: 3 × R$ 5 cabem no crédito de R$ 15 mesmo quando 2 × R$ 10 excedem o teto', () => {
    const r = montarSugestaoItensDeterministica({
      ...entrada,
      pedido_minimo_cents_tenant: 1200,
      credito_disponivel_cents: 1500,
      politica_credito_bloqueante: true,
      candidatos: [cand(P1, '001', 1000, {
        faixas: [{ medida: null, quantidade_minima: 3, preco_unidade_cents: 500 }],
      })],
    });
    expect(r.itens[0]).toMatchObject({ quantidade: 3, preco_unitario_cents: 500, subtotal_cents: 1500 });
    expect(r.resumo.total_projetado_cents).toBe(1500);
    expect(r.alertas).toEqual([]);
  });

  it('RN-VEN-22: chega diretamente ao alvo de 375 unidades quando há saldo de 500', () => {
    const r = montarSugestaoItensDeterministica({
      ...entrada,
      pedido_minimo_cents_tenant: 30_000,
      candidatos: [cand(P1, '001', 100, { estoque_disponivel_base: 500 })],
    });
    expect(r.itens[0]?.quantidade).toBe(375);
    expect(r.resumo.total_projetado_cents).toBe(37_500);
    expect(r.alertas).toEqual([]);
  });

  it('RN-VEN-23 / RN-VEN-43: aceita a faixa que cabe no crédito restante mesmo quando a primeira unidade não cabe', () => {
    const r = montarSugestaoItensDeterministica({
      ...entrada,
      subtotal_carrinho_atual_cents: 1000,
      pedido_minimo_cents_tenant: 1592,
      credito_disponivel_cents: 1990,
      politica_credito_bloqueante: true,
      percentual_ajuste_prazo: 10,
      candidatos: [cand(P1, '001', 1000, {
        faixas: [
          { medida: null, quantidade_minima: 5, preco_unidade_cents: 200 },
          { medida: null, quantidade_minima: 3, preco_unidade_cents: 300 },
        ],
      })],
    });
    expect(r.itens[0]).toMatchObject({ quantidade: 3, preco_unitario_cents: 330, subtotal_cents: 990 });
    expect(r.resumo.total_projetado_cents).toBe(1990);
    expect(r.alertas).toEqual([]);
  });

  it('RN-VEN-15 / RN-VEN-43: respeita o fator, o saldo e o preço no prazo ao saltar uma faixa de caixas', () => {
    const r = montarSugestaoItensDeterministica({
      ...entrada,
      pedido_minimo_cents_tenant: 2640,
      credito_disponivel_cents: 3300,
      politica_credito_bloqueante: true,
      percentual_ajuste_prazo: 10,
      candidatos: [cand(P1, '001', 1000, {
        caixa_master_unidade: 'CX', caixa_master_fator: 2, preco_caixa_master_cents: 1800,
        saldo_interno: 7, estoque_disponivel_base: null,
        faixas: [
          { medida: null, quantidade_minima: 3, preco_unidade_cents: 200 },
          { medida: 'CX', quantidade_minima: 3, preco_unidade_cents: 500 },
        ],
      })],
    });
    expect(r.itens[0]).toMatchObject({
      unidade: 'CX', quantidade: 3, preco_unitario_cents: 1100, subtotal_cents: 3300,
      faixas_de_preco: [{ quantidade_minima: 1, preco_cents: 1980 }, { quantidade_minima: 3, preco_cents: 1100 }],
    });
    expect(r.resumo.total_projetado_cents).toBe(3300);
    expect(r.alertas).toEqual([]);
  });

  it('RN-VEN-15: ignora a caixa fracionária e só publica as faixas da unidade base', () => {
    const r = montarSugestaoItensDeterministica({
      ...entrada,
      pedido_minimo_cents_tenant: 1600,
      escolhas_llm: [{ product_id: P1, unidade: 'CX', quantidade: 1 }],
      candidatos: [cand(P1, '001', 1000, {
        caixa_master_unidade: 'CX', caixa_master_fator: 1.5, preco_caixa_master_cents: 1450,
        faixas: [{ medida: 'CX', quantidade_minima: 2, preco_unidade_cents: 500 }],
      })],
    });
    expect(r.itens[0]).toMatchObject({
      unidade: 'UN', quantidade: 2, preco_unitario_cents: 1000, subtotal_cents: 2000,
      caixa_master_unidade: null, caixa_master_quantidade: null,
      faixas_de_preco: [{ quantidade_minima: 1, preco_cents: 1000 }],
    });
  });

  it('RN-VEN-22: prefere o menor excedente entre faixas que alcançam o alvo', () => {
    const r = montarSugestaoItensDeterministica({
      ...entrada,
      pedido_minimo_cents_tenant: 1900,
      candidatos: [cand(P1, '001', 1000, {
        faixas: [{ medida: null, quantidade_minima: 4, preco_unidade_cents: 600 }],
      })],
    });
    expect(r.itens[0]).toMatchObject({ quantidade: 4, preco_unitario_cents: 600, subtotal_cents: 2400 });
  });

  it('RN-VEN-22: mantém o limite de um milhão de unidades quando o alvo e o saldo são maiores', () => {
    const r = montarSugestaoItensDeterministica({
      ...entrada,
      pedido_minimo_cents_tenant: 2_000_000,
      candidatos: [cand(P1, '001', 1, { estoque_disponivel_base: 3_000_000 })],
    });
    expect(r.itens[0]?.quantidade).toBe(1_000_000);
    expect(r.resumo.total_projetado_cents).toBe(1_000_000);
  });

  it('RN-IA-13: desconta o carrinho e os outros SKUs do teto antes de escolher a faixa', () => {
    const r = montarSugestaoItensDeterministica({
      ...entrada,
      subtotal_carrinho_atual_cents: 500,
      pedido_minimo_cents_tenant: 2000,
      credito_disponivel_cents: 2500,
      politica_credito_bloqueante: true,
      candidatos: [
        cand(P1, '001', 1000, { faixas: [{ medida: null, quantidade_minima: 3, preco_unidade_cents: 500 }] }),
        cand(P2, '002', 500),
      ],
    });
    expect(r.itens.map((i) => [i.product_id, i.quantidade, i.subtotal_cents])).toEqual([[P1, 3, 1500], [P2, 1, 500]]);
    expect(r.resumo.total_projetado_cents).toBe(2500);
    expect(r.alertas).toEqual([]);
  });

  it('respeita o saldo oculto e usa a tabela por quantidade no carrinho e na sugestão', () => {
    const p = cand(P1, '001', 1000, {
      estoque_disponivel_base: null, saldo_interno: 3,
      faixas: [{ medida: null, quantidade_minima: 2, preco_unidade_cents: 800 }],
    });
    expect(calcularSubtotalCarrinhoAtualCents([{ product_id: P1, quantidade: 2, unidade: 'UN' }], new Map([[P1, p]]), 10)).toBe(1760);
    expect(calcularSubtotalCarrinhoAtualCents([
      { product_id: P1, quantidade: 1, unidade: 'UN' }, { product_id: P1, quantidade: 1, unidade: ' un ' },
    ], new Map([[P1, p]]))).toBe(1600);
    const r = montarSugestaoItensDeterministica({
      subtotal_carrinho_atual_cents: 0, product_ids_no_carrinho: [], pedido_minimo_cents_tenant: 4000,
      valor_minimo_prazo_cents: 0, ticket_medio_historico_cliente_cents: 0, ticket_medio_perfil_regiao_cents: 0,
      credito_disponivel_cents: null, politica_credito_bloqueante: false, fonte_mix: 'perfil_bairro_cidade',
      candidatos: [p], escolhas_llm: [{ product_id: P1, quantidade: 1 }],
    });
    expect(r.itens[0]).toMatchObject({ quantidade: 3, preco_unitario_cents: 800, subtotal_cents: 2400, estoque_disponivel_base: null });
    expect(r.itens[0]?.faixas_de_preco).toEqual([
      { quantidade_minima: 1, preco_cents: 1000 }, { quantidade_minima: 2, preco_cents: 800 },
    ]);
    expect(JSON.stringify(r)).not.toContain('saldo_interno');
  });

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

  it('RN-VEN-22: quando não supera o piso, informa o resultado sem atribuir uma causa não demonstrada', () => {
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
    expect(res.alertas[0]).toMatch(/mínimo/i);
    expect(res.alertas[0]).not.toMatch(/estoque|catálogo|máximo disponível/i);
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
