import { describe, expect, it } from 'vitest';
import {
  ATALHOS_RAPIDOS_ORCAMENTO_IA,
  AVISO_OFFLINE_ASSISTENTE_IA,
  avisoOfflineAssistenteIa,
  COLUNAS_PREVIA_ORCAMENTO_IA,
  converterRascunhoIaParaLinhasLocais,
  linhasLocaisParaItensAtuaisIa,
  mesclarItensSugeridosNoRascunho,
  podeExibirBotaoOrcamentoIa,
  podeExibirNovoPedido,
  rotuloCotaMesIa,
  textoAvisoSugestaoIa,
} from './assistente-ia';

describe('Vendedor Domain — Assistente IA (RN-IA-06, RN-IA-11, RN-IA-12, RN-VEN-15, RN-VEN-42)', () => {
  it('RN-PRO-01 / Regra 7: oculta botão Novo pedido para Promotor em qualquer cenário', () => {
    expect(podeExibirNovoPedido({ perfil: 'promotor', podeCriar: true })).toBe(false);
    expect(podeExibirNovoPedido({ perfil: '  PROMOTOR ', podeCriar: true })).toBe(false);
    expect(podeExibirNovoPedido({ perfil: 'vendedor', cargo: 'promotor', podeCriar: true })).toBe(false);
    expect(podeExibirNovoPedido({ perfil: 'vendedor', podeCriar: false })).toBe(false);
    expect(podeExibirNovoPedido({ perfil: 'vendedor', podeCriar: true })).toBe(true);
    expect(podeExibirNovoPedido({ perfil: 'supervisor', podeCriar: true })).toBe(true);
    expect(podeExibirNovoPedido({ perfil: 'gerente', podeCriar: true })).toBe(true);
  });

  it('RN-IA-06 / Regra 7: oculta botão Gerar orçamento com IA para Promotor em qualquer cenário', () => {
    expect(podeExibirBotaoOrcamentoIa({ perfil: 'promotor', cargo: 'promotor', disponivel: true, podeCriar: true })).toBe(false);
    expect(podeExibirBotaoOrcamentoIa({ perfil: 'promotor', disponivel: true, podeCriar: true })).toBe(false);
    expect(podeExibirBotaoOrcamentoIa({ perfil: 'vendedor', cargo: 'vendedor', disponivel: true, podeCriar: true })).toBe(true);
    expect(podeExibirBotaoOrcamentoIa({ perfil: 'vendedor', cargo: 'vendedor', disponivel: false, podeCriar: true })).toBe(false);
    expect(podeExibirBotaoOrcamentoIa({ perfil: 'vendedor', cargo: 'vendedor', disponivel: true, podeCriar: false })).toBe(false);
  });

  it('RN-IA-11 (Enxugamento): exibe aviso de internet SOMENTE quando offline (zero banner quando online)', () => {
    expect(avisoOfflineAssistenteIa(false)).toBeNull();
    expect(avisoOfflineAssistenteIa(true)).toBe(AVISO_OFFLINE_ASSISTENTE_IA);
  });

  it('RN-IA-12: mantém exclusivamente os 3 atalhos rápidos autorizados, 6 colunas enxutas e rótulo objetivo de cota', () => {
    expect(ATALHOS_RAPIDOS_ORCAMENTO_IA.map((a) => a.codigo)).toEqual([
      'cross_sell_ultima_compra',
      'mix_valor_alvo',
      'veiculo_peca',
    ]);
    expect(COLUNAS_PREVIA_ORCAMENTO_IA).toEqual(['Código', 'Produto', 'Medida', 'Qtd', 'Preço', 'Subtotal']);
    expect(rotuloCotaMesIa(18, 300)).toBe('Cota do mês: 18 / 300');
    expect(rotuloCotaMesIa(18, 300, true)).toBe('18 / 300 no mês');
  });

  it('RN-VEN-15 / RN-VEN-38: converte rascunho IA para chaves locais preservando Caixa Master (product_id@UNIDADE)', () => {
    const linhas = converterRascunhoIaParaLinhasLocais({
      itens: [
        {
          product_id: '11111111-1111-4111-8111-111111111111',
          sku: 'FLT-1',
          nome: 'Filtro Óleo',
          aplicacao: null,
          unidade: 'CX',
          embalagem_rotulo: 'CX c/ 12 (Caixa Master)',
          fator_embalagem: 12,
          quantidade: 2,
          quantidade_base: 24,
          preco_unitario_cents: 2500,
          preco_embalagem_cents: 30_000,
          subtotal_cents: 60_000,
          estoque_disponivel_base: 50,
          estoque_suficiente: true,
          justificativa_curta: 'Item principal',
        },
        {
          product_id: '22222222-2222-4222-8222-222222222222',
          sku: 'PST-2',
          nome: 'Pastilha',
          aplicacao: null,
          unidade: 'UN',
          embalagem_rotulo: 'UN',
          fator_embalagem: 1,
          quantidade: 3,
          quantidade_base: 3,
          preco_unitario_cents: 4500,
          preco_embalagem_cents: 4500,
          subtotal_cents: 13_500,
          estoque_disponivel_base: 10,
          estoque_suficiente: true,
          justificativa_curta: 'Complemento',
        },
      ],
    });
    expect(linhas).toEqual({
      '11111111-1111-4111-8111-111111111111@CX': 2,
      '22222222-2222-4222-8222-222222222222': 3,
    });
  });

  it('RN-IA-10 / RN-VEN-15: mesclarItensSugeridosNoRascunho preserva carrinho intacto, nunca duplica SKU e usa chaveDaLinha para Caixa Master', () => {
    const p1 = '11111111-1111-4111-8111-111111111111';
    const p2 = '22222222-2222-4222-8222-222222222222';
    const p3 = '33333333-3333-4333-8333-333333333333';
    const p4 = '44444444-4444-4444-8444-444444444444';
    const atuais = {
      [p1]: 5,
      [`${p2}@CX`]: 2,
      [p4]: 0, // zerado não bloqueia inclusão
    };

    const res = mesclarItensSugeridosNoRascunho(atuais, [
      // SKU já presente na unidade base: ignorado (mesmo sugerido em CX)
      { product_id: p1, unidade: 'CX', quantidade: 1, caixa_master_unidade: 'CX', caixa_master_quantidade: 12 },
      // SKU já presente em Caixa Master: ignorado
      { product_id: p2, unidade: 'UN', quantidade: 10, caixa_master_unidade: 'CX', caixa_master_quantidade: 6 },
      // Novo SKU em Caixa Master: entra como product_id@CX
      { product_id: p3, unidade: 'CX', quantidade: 3, caixa_master_unidade: 'CX', caixa_master_quantidade: 12 },
      // Duplicata do p3 na mesma resposta: ignorada
      { product_id: p3, unidade: 'UN', quantidade: 4, caixa_master_unidade: 'CX', caixa_master_quantidade: 12 },
      // Novo SKU (antes zerado) na unidade base: entra como product_id
      { product_id: p4, unidade: 'UN', quantidade: 6, caixa_master_unidade: null, caixa_master_quantidade: null },
    ]);

    expect(res.adicionados).toBe(2);
    expect(res.linhas).toEqual({
      [p1]: 5,
      [`${p2}@CX`]: 2,
      [`${p3}@CX`]: 3,
      [p4]: 6,
    });
    // Não muta o objeto original
    expect(atuais).toEqual({ [p1]: 5, [`${p2}@CX`]: 2, [p4]: 0 });
  });

  it('linhasLocaisParaItensAtuaisIa e textoAvisoSugestaoIa formatam itens atuais e avisos curtos', () => {
    const p1 = '11111111-1111-4111-8111-111111111111';
    const p2 = '22222222-2222-4222-8222-222222222222';
    const itens = linhasLocaisParaItensAtuaisIa(
      { [p1]: 2, [`${p2}@CX`]: 3, '33333333-3333-4333-8333-333333333333': 0 },
      (id) => (id === p1 ? 'PC' : 'UN'),
    );
    expect(itens).toEqual([
      { product_id: p1, unidade: 'PC', quantidade: 2 },
      { product_id: p2, unidade: 'CX', quantidade: 3 },
    ]);
    expect(textoAvisoSugestaoIa(0)).toBe('Nenhum novo item sugerido para adicionar.');
    expect(textoAvisoSugestaoIa(1)).toBe('1 item sugerido adicionado.');
    expect(textoAvisoSugestaoIa(4)).toBe('4 itens sugeridos adicionados.');
  });
});
