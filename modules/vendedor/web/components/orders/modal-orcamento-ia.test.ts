import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ModalNovoPedidoWeb, mesclarItensSugeridosWeb } from './modal-novo-pedido';
import { ModalOrcamentoIa } from './modal-orcamento-ia';

(globalThis as { React?: typeof React }).React = React;
import {
  ATALHOS_RAPIDOS_ORCAMENTO_IA,
  COLUNAS_PREVIA_ORCAMENTO_IA,
  podeExibirBotaoOrcamentoIa,
} from '../../../domain/assistente-ia';

describe('ModalOrcamentoIa (BKO Web — RF-IA-06..08, Parecer de enxugamento 05/12/2026)', () => {
  it('renderiza Cliente + Forma + Prazo ANTES da linguagem natural, 3 atalhos, estrelas brilhando e barra única no rodapé', () => {
    const html = renderToStaticMarkup(
      createElement(ModalOrcamentoIa, {
        aberto: true,
        usadoMes: 14,
        limiteMes: 300,
        onFechar: vi.fn(),
        onGerar: vi.fn(),
      }),
    );

    expect(html).toContain('Gerar orçamento com IA');
    expect(html).toContain('Cota do mês: 14 / 300');
    // Parecer item 3: subtítulo proibido de bastidores não existe
    expect(html).not.toContain('Ferramentas oficiais do catálogo');
    expect(html).not.toContain('AES-256-GCM');

    // Seletores obrigatórios de Cliente + Forma + Prazo ANTES do campo de linguagem natural
    const idxClientePag = html.indexOf('data-testid="ia-orcamento.cliente-pagamento"');
    const idxCampo = html.indexOf('data-testid="ia-orcamento.campo"');
    expect(idxClientePag).toBeGreaterThan(-1);
    expect(idxCampo).toBeGreaterThan(idxClientePag);
    expect(html).toContain('data-testid="ia-orcamento.forma"');
    expect(html).toContain('data-testid="ia-orcamento.prazo"');

    // Exatamente os 3 atalhos autorizados
    expect(ATALHOS_RAPIDOS_ORCAMENTO_IA).toHaveLength(3);
    for (const atalho of ATALHOS_RAPIDOS_ORCAMENTO_IA) {
      expect(html).toContain(atalho.rotulo);
    }

    // Barra única no rodapé com botão principal (estrelas brilhando) à esquerda
    expect(html).toContain('data-testid="ia-orcamento.rodape"');
    expect(html).toContain('data-icone="ia-estrelas"');
    expect(html).toContain('Gerar orçamento');
    expect(html).toContain('Fechar');
    expect(html).toContain('Voz');
  });

  it('RN-IA-06 / Regra 7: oculta o botão para Promotor em qualquer cenário e confirma colunas enxutas da prévia', () => {
    expect(
      podeExibirBotaoOrcamentoIa({ perfil: 'promotor', disponivel: true, podeCriar: true }),
    ).toBe(false);
    expect(
      podeExibirBotaoOrcamentoIa({ perfil: 'vendedor', disponivel: true, podeCriar: true }),
    ).toBe(true);
    expect(COLUNAS_PREVIA_ORCAMENTO_IA).toEqual([
      'Código',
      'Produto',
      'Medida',
      'Qtd',
      'Preço',
      'Subtotal',
    ]);
  });

  it('ModalNovoPedidoWeb: etapa 1 exige Cliente + Forma + Prazo; etapa 2 exibe Gerar sugestão com IA (estrelas) e mescla sem duplicar SKU', () => {
    const htmlEtapa1 = renderToStaticMarkup(
      createElement(ModalNovoPedidoWeb, {
        aberto: true,
        iaDisponivel: true,
        onFechar: vi.fn(),
        onSugerirItens: vi.fn(),
      }),
    );
    expect(htmlEtapa1).toContain('data-testid="novo-pedido-web.cliente-pagamento"');
    expect(htmlEtapa1).toContain('data-testid="novo-pedido-web.avancar-itens"');

    const htmlEtapa2 = renderToStaticMarkup(
      createElement(ModalNovoPedidoWeb, {
        aberto: true,
        iaDisponivel: true,
        etapaInicial: 'itens',
        pagamentoInicial: {
          cliente: { id: '11111111-1111-4111-8111-111111111111', nome: 'Oficina Central', codigo: 'C001', filial_id: null },
          forma: { id: '22222222-2222-4222-8222-222222222222', codigo: 'BOL', nome: 'Boleto', ativo: true, ordem: 1, external_id: null, updated_at: '2026-12-07T00:00:00Z' },
          prazo: { id: '33333333-3333-4333-8333-333333333333', forma_pagamento_id: '22222222-2222-4222-8222-222222222222', codigo: '28-56', descricao: '28/56 dias', parcelas_dias: [28, 56], prazo_medio_dias: 42, valor_minimo_cents: 50_000, ativo: true, ordem: 1, external_id: null, updated_at: '2026-12-07T00:00:00Z' },
        },
        onFechar: vi.fn(),
        onSugerirItens: vi.fn(),
      }),
    );
    expect(htmlEtapa2).toContain('data-testid="novo-pedido-web.sugerir-ia"');
    expect(htmlEtapa2).toContain('Gerar sugestão com IA');
    expect(htmlEtapa2).toContain('data-icone="ia-estrelas"');

    // Mescla preserva itens atuais e nunca duplica SKU
    const p1 = '11111111-1111-4111-8111-111111111111';
    const p2 = '22222222-2222-4222-8222-222222222222';
    const mescla = mesclarItensSugeridosWeb(
      [{ chave: p1, product_id: p1, sku: 'FLT-1', nome: 'Filtro Óleo', unidade: 'UN', quantidade: 4, preco_unitario_cents: 2500 }],
      [
        { product_id: p1, sku: 'FLT-1', nome: 'Filtro Óleo', unidade: 'CX', quantidade: 2, preco_unitario_cents: 2400, subtotal_cents: 4800, caixa_master_unidade: 'CX', caixa_master_quantidade: 12, estoque_disponivel_base: 50, justificativa_curta: 'Já no carrinho' },
        { product_id: p2, sku: 'PST-2', nome: 'Pastilha Freio', unidade: 'CX', quantidade: 1, preco_unitario_cents: 12000, subtotal_cents: 12000, caixa_master_unidade: 'CX', caixa_master_quantidade: 6, estoque_disponivel_base: 20, justificativa_curta: 'Mix regional' },
      ],
    );
    expect(mescla.adicionados).toBe(1);
    expect(mescla.itens).toHaveLength(2);
    expect(mescla.itens[0]).toMatchObject({ product_id: p1, quantidade: 4, unidade: 'UN' });
    expect(mescla.itens[1]).toMatchObject({ chave: `${p2}@CX`, product_id: p2, quantidade: 1, unidade: 'CX' });
  });
});
