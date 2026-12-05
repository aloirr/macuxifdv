import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ModalOrcamentoIa } from './modal-orcamento-ia';

(globalThis as { React?: typeof React }).React = React;
import {
  ATALHOS_RAPIDOS_ORCAMENTO_IA,
  COLUNAS_PREVIA_ORCAMENTO_IA,
  podeExibirBotaoOrcamentoIa,
} from '../../../domain/assistente-ia';

describe('ModalOrcamentoIa (BKO Web — RF-IA-06..08, Parecer de enxugamento 05/12/2026)', () => {
  it('renderiza exatamente os 3 atalhos rápidos autorizados, cota do mês sem subtítulo de bastidores e barra única de botões no rodapé', () => {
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

    // Exatamente os 3 atalhos autorizados
    expect(ATALHOS_RAPIDOS_ORCAMENTO_IA).toHaveLength(3);
    for (const atalho of ATALHOS_RAPIDOS_ORCAMENTO_IA) {
      expect(html).toContain(atalho.rotulo);
    }

    // Barra única no rodapé com botão principal à esquerda
    expect(html).toContain('data-testid="ia-orcamento.rodape"');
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
});
