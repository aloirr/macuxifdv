import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { atualizarQuantidadeSugerida, avisosDaRevisaoWeb, conferirSugestaoWeb, ModalNovoPedidoWeb, mesclarItensSugeridosWeb } from './modal-novo-pedido';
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

    expect(html).toContain('Orçamento com IA');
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
    expect(html.match(/data-campo-obrigatorio/g)).toHaveLength(4);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(3);
    expect(html).toContain('2 filtros de óleo e 4 jogos de pastilhas de freio');
    expect(html).toContain('text-[15px]');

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
    expect(html).toContain('Ditar por voz');
  });

  it('RN-IA-06: ao esgotar a cota deixa voltar à revisão e não oferece nova geração', () => {
    const html = renderToStaticMarkup(createElement(ModalOrcamentoIa, {
      aberto: true, emRevisao: true, usadoMes: 3, limiteMes: 3, onFechar: vi.fn(), onGerar: vi.fn(),
    }));
    expect(html).toContain('Cota mensal esgotada');
    expect(html).toContain('Voltar à revisão');
    expect(html).not.toContain('data-testid="ia-orcamento.gerar"');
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

  it('ao editar uma sugestão manual, recalcula o preço autorizado nos dois sentidos', () => {
    const item = { chave: 'v', product_id: 'v', sku: '1', nome: 'Vela', quantidade: 3, unidade: 'UN', preco_unitario_cents: 800,
      faixas_de_preco: [{ quantidade_minima: 1, preco_cents: 1000 }, { quantidade_minima: 2, preco_cents: 800 }] };
    const uma = atualizarQuantidadeSugerida(item, 1);
    expect(uma).toMatchObject({ quantidade: 1, preco_unitario_cents: 1000 });
    expect(atualizarQuantidadeSugerida(uma, 2)).toMatchObject({ quantidade: 2, preco_unitario_cents: 800 });
    expect(atualizarQuantidadeSugerida(item, 1.5)).toBe(item);
  });

  it('RN-VEN-15/23: recusa divergências da API sem mudar a lista, mesmo com o total projetado correto', () => {
    const atuais = [{ chave: 'p@CX', sku: 'V1', nome: 'Vedação', product_id: 'p', unidade: 'CX', quantidade: 2, preco_unitario_cents: 300 }];
    const sugestao = {
      product_id: 'f', sku: 'F1', nome: 'Filtro', unidade: 'UN', quantidade: 2, preco_unitario_cents: 250,
      subtotal_cents: 500, caixa_master_unidade: null, caixa_master_quantidade: null,
      estoque_disponivel_base: 4, justificativa_curta: 'Aplicação 2015',
    };
    const resumo = {
      subtotal_carrinho_atual_cents: 600, subtotal_sugerido_cents: 500, total_projetado_cents: 1100,
      piso_minimo_cents: 0, piso_estrito_acima_minimo_cents: 0, alvo_comercial_cents: 1200, fonte_mix: 'catalogo_filial' as const,
    };
    const original = structuredClone(atuais);
    const aceitar = conferirSugestaoWeb(atuais, { itens: [sugestao], resumo });
    expect(aceitar.adicionados).toBe(1);
    expect(aceitar.itens[0]).toEqual(atuais[0]);
    for (const invalida of [
      { itens: [sugestao], resumo: { ...resumo, subtotal_carrinho_atual_cents: 599 } },
      { itens: [sugestao], resumo: { ...resumo, total_projetado_cents: 1101 } },
      { itens: [{ ...sugestao, subtotal_cents: 501 }], resumo },
      { itens: [sugestao, sugestao], resumo },
    ]) {
      expect(() => conferirSugestaoWeb(atuais, invalida)).toThrow('Os preços mudaram');
      expect(atuais).toEqual(original);
    }
  });

  it('revisão sem cota preserva Ajustar, a quantidade fracionária e o rascunho temporário em Pedidos', () => {
    const html = renderToStaticMarkup(createElement(ModalNovoPedidoWeb, {
      aberto: true, iaDisponivel: false, etapaInicial: 'itens',
      onFechar: vi.fn(), onSugerirItens: vi.fn(), onAjustar: vi.fn(), onDescartar: vi.fn(),
      itensIniciais: [{ chave: 'v', sku: 'V1', nome: 'Vedação', product_id: 'v', unidade: 'M', quantidade: 1.2501, preco_unitario_cents: 2400 }],
      alertasIniciais: [{ tipo: 'estoque', severidade: 'aviso', mensagem: 'Similar de V1 · V2' }], foraDoTotal: ['Similar de V1 · V2'],
    }));
    expect(html).toContain('Manter em Pedidos');
    expect(html).toContain('Descartar');
    expect(html).toContain('Ajustar');
    expect(html).toContain('1,2501');
    expect(html).toContain('30,00');
    expect(html).toContain('Fora do total');
    expect(html.match(/Similar de V1/g)).toHaveLength(1);
    expect(html).not.toContain('Gerar sugestão com IA');
  });

  it('ao alterar ou excluir itens, mantém avisos do cliente e recalcula a diferença do mínimo do prazo', () => {
    const entrada: Parameters<typeof avisosDaRevisaoWeb>[0] = {
      alertas: [
        { tipo: 'inadimplencia', severidade: 'perigo', mensagem: 'Cliente bloqueado.' },
        { tipo: 'inadimplencia', severidade: 'aviso', mensagem: 'Títulos em aberto.' },
        { tipo: 'cadastro_incompleto', severidade: 'aviso', mensagem: 'Cadastro incompleto.' },
        { tipo: 'estoque', severidade: 'aviso', mensagem: 'Estoque do item removido.' },
        { tipo: 'credito', severidade: 'aviso', mensagem: 'Acima do limite anterior.' },
      ],
      alterado: true, pagamentoAlterado: false, opcoes: [], sugestao: [' Cadastro incompleto. '],
      minimo: 10000, total: 8000,
    };
    const cadastro = ['Cliente bloqueado.', 'Títulos em aberto.', 'Cadastro incompleto.'];
    expect(avisosDaRevisaoWeb(entrada)).toEqual([...cadastro, expect.stringContaining('20,00')]);
    expect(avisosDaRevisaoWeb({ ...entrada, total: 0 })).toEqual([...cadastro, expect.stringContaining('100,00')]);
    expect(avisosDaRevisaoWeb({ ...entrada, total: 10000 })).toEqual(cadastro);
    expect(avisosDaRevisaoWeb({ ...entrada, pagamentoAlterado: true })).toEqual([...cadastro, 'Confira o pagamento em Ajustar.']);
  });

  it('RN-VEN-20 mantém o aviso de A ao excluir B, soma CX e UN e limpa apenas quando há saldo', () => {
    const a = { chave: 'a', product_id: 'a', sku: '001', nome: 'Vela', unidade: 'UN', quantidade: 5,
      preco_unitario_cents: 100, estoque_disponivel_base: 12, estoque_suficiente: false };
    const cx = { ...a, chave: 'a@CX', unidade: 'CX', fator_embalagem: 10, quantidade: 1 };
    const entrada = { alertas: [], alterado: true, pagamentoAlterado: false, opcoes: [], sugestao: [], total: 1500 };
    expect(avisosDaRevisaoWeb({ ...entrada, itens: [a, cx] })).toEqual(['Quantidade acima do estoque da filial — 001.']);
    expect(avisosDaRevisaoWeb({ ...entrada, itens: [a] })).toEqual([]);
    expect(avisosDaRevisaoWeb({ ...entrada, itens: [{ ...a, estoque_disponivel_base: null }] })).toEqual(['Confira o estoque na filial — 001.']);
    expect(avisosDaRevisaoWeb({ ...entrada, itens: [{ ...a, estoque_disponivel_base: 0 }] })).toEqual(['Quantidade acima do estoque da filial — 001.']);
    const novo = 'Total projetado acima do crédito disponível do cliente.';
    expect(avisosDaRevisaoWeb({ ...entrada, itens: [a], alterado: false, sugestao: [novo],
      alertas: [{ tipo: 'credito', severidade: 'aviso', mensagem: 'Total estimado acima do limite.' }] })).toEqual([novo]);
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
        onAjustar: vi.fn(),
        alertasIniciais: [
          { tipo: 'estoque', severidade: 'aviso', mensagem: 'Confira o sensor antes de incluir a outra opção.' },
          { tipo: 'credito', severidade: 'aviso', mensagem: 'Mínimo do prazo — faltam R$ 280,00.' },
        ],
        itensIniciais: [{ chave: 'p@CX', sku: '0001', nome: 'Vela de teste', product_id: 'p', unidade: 'CX', embalagem_rotulo: 'CX c/ 12', quantidade: 2, preco_unitario_cents: 11000 }],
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
    expect(htmlEtapa2).toContain('Vela de teste');
    expect(htmlEtapa2).toContain('Revisar orçamento');
    expect(htmlEtapa2).toContain('Ajustar');
    expect(htmlEtapa2).not.toContain('novo-pedido-web.qtd-0001');
    expect(htmlEtapa2).toContain('Confira o sensor');
    expect(htmlEtapa2).toContain('220,00');
    expect(htmlEtapa2).toContain('CX c/ 12');
    expect(htmlEtapa2).toContain('novo-pedido-web.acoes-0001');
    expect(htmlEtapa2.match(/280,00/g)).toHaveLength(1);
    expect(htmlEtapa2).not.toContain('novo-pedido-web.etapas');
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
    expect(mescla.itens[1]).toMatchObject({ chave: `${p2}@CX`, product_id: p2, quantidade: 1, unidade: 'CX', embalagem_rotulo: 'CX c/ 6' });
  });
});
