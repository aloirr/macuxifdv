import { describe, expect, it } from 'vitest';
import {
  ATALHOS_RAPIDOS_ORCAMENTO_IA,
  AVISO_OFFLINE_ASSISTENTE_IA,
  avisoOfflineAssistenteIa,
  avisosDoRascunhoIa,
  correspondeASelecaoIa,
  ATALHOS_MOBILE,
  complementoPendente,
  motivoDaLinhaIa,
  opcoesDoRascunhoIa,
  prepararItensDeRevisaoIa,
  valoresDaSugestaoConferem,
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
  it('RN-IA-12: valida a primeira quantia desde R$ 1,00, mesmo quando a descrição inclui uma peça', () => {
    for (const modelo of [...ATALHOS_MOBILE, ...ATALHOS_RAPIDOS_ORCAMENTO_IA]) {
      if (modelo.codigo !== 'mix_valor_alvo') continue;
      for (const valor of ['0', '0,99', '-2', '0,99 para 3 filtros', '1,234', '2.34,56', 'filtro 10']) {
        expect(complementoPendente(modelo, modelo.modeloPrompt + valor), valor).toBeTruthy();
      }
      for (const valor of ['1', '1,00', '1.234,56', '500 para 3 filtros']) {
        expect(complementoPendente(modelo, modelo.modeloPrompt + valor), valor).toBeNull();
      }
    }
  });
  it('RN-VEN-42: descarta confirmações genéricas e conserva evidências de referência e aplicação', () => {
    expect(motivoDaLinhaIa('Código confirmado', '001')).toBe('');
    expect(motivoDaLinhaIa('Código 001', '001')).toBe('');
    expect(motivoDaLinhaIa('Descrição confirmada', '001')).toBe('');
    expect(motivoDaLinhaIa('Item compatível na tabela do cliente', '001')).toBe('');
    expect(motivoDaLinhaIa('Código confirmado · Motor 1,6', '001')).toBe('Motor 1,6');
    expect(motivoDaLinhaIa('Referência AB-11 · Motor 1,6', '001')).toBe('Referência AB-11 · Motor 1,6');
    expect(opcoesDoRascunhoIa(['Mínimo do prazo — faltam R$ 50,00.', 'Vela', ' Vela '])).toEqual(['Vela']);
  });
  it('RN-VEN-15: exige preços e totais coerentes antes de incorporar as sugestões', () => {
    const item = { preco_unitario_cents: 1999, quantidade: 1.25, subtotal_cents: 2499 };
    const resumo = { subtotal_carrinho_atual_cents: 1000, subtotal_sugerido_cents: 2499, total_projetado_cents: 3499 };
    expect(valoresDaSugestaoConferem(1000, 3499, [item], resumo)).toBe(true);
    expect(valoresDaSugestaoConferem(1001, 3499, [item], resumo)).toBe(false);
    expect(valoresDaSugestaoConferem(1000, 1000, [item], resumo)).toBe(false);
    expect(valoresDaSugestaoConferem(1000, 3499, [{ ...item, preco_unitario_cents: 2000 }], resumo)).toBe(false);
    for (const campo of Object.keys(resumo)) {
      expect(valoresDaSugestaoConferem(1000, 3499, [item], { ...resumo, [campo]: 0 })).toBe(false);
    }
  });
  it('mantém os mesmos três atalhos no Campo e no painel e exige os complementos necessários', () => {
    expect(ATALHOS_MOBILE.map((a) => a.codigo)).toEqual(ATALHOS_RAPIDOS_ORCAMENTO_IA.map((a) => a.codigo));
    for (const a of [...ATALHOS_MOBILE, ...ATALHOS_RAPIDOS_ORCAMENTO_IA]) {
      if (a.codigo !== 'cross_sell_ultima_compra') {
        expect(complementoPendente(a, a.modeloPrompt)).toBeTruthy();
        expect(complementoPendente(a, a.modeloPrompt + (a.codigo === 'mix_valor_alvo' ? '200' : 'Gol'))).toBeNull();
      }
      expect(complementoPendente(a, '2 velas')).toBeNull();
    }
  });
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

describe('Revisão de peças do orçamento IA', () => {
  it('não mistura a prévia com outro cliente, forma ou prazo', () => {
    const previa = {
      cliente: { id: 'c', nome: 'Loja', codigo: '01', filial_id: 'f', tabela_preco_nome: 'Atacado', bloqueado_so_orcamento: false },
      forma_pagamento_id: 'a', prazo_pagamento_id: 'p',
    };
    expect(correspondeASelecaoIa(previa, 'c', 'a', 'p')).toBe(true);
    expect(correspondeASelecaoIa({} as typeof previa, 'c', 'a', 'p')).toBe(false);
    expect(correspondeASelecaoIa(previa, 'b', 'a', 'p')).toBe(false);
    expect(correspondeASelecaoIa(previa, 'c', 'b', 'p')).toBe(false);
    expect(correspondeASelecaoIa(previa, 'c', 'a', 'b')).toBe(false);
  });
  it('mostra avisos e alternativas uma vez, preservando a ordem', () => {
    const avisos = avisosDoRascunhoIa({
      alertas: [{ tipo: 'estoque', severidade: 'aviso', mensagem: 'Saldo insuficiente.' }],
      nao_encontrados: ['Vela — Informe o motor.', 'NGK 01', 'NGK 01', 'Saldo insuficiente.'],
    });
    expect(avisos).toEqual(['Saldo insuficiente.', 'Vela — Informe o motor.', 'NGK 01']);
  });
  it('RN-VEN-48: informa uma única diferença positiva do mínimo do prazo e aceita respostas antigas', () => {
    const resposta = { alertas: [], nao_encontrados: [], total_cents: 1050 };
    expect(avisosDoRascunhoIa(resposta)).toEqual([]);
    expect(avisosDoRascunhoIa({ ...resposta, minimo_prazo_cents: 1050 })).toEqual([]);
    expect(avisosDoRascunhoIa({ ...resposta, minimo_prazo_cents: 950 })).toEqual([]);
    const abaixo = { ...resposta, minimo_prazo_cents: 2500 };
    const avisos = avisosDoRascunhoIa(abaixo);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]!.replace(/\s/g, ' ')).toBe('Mínimo do prazo — faltam R$ 14,50. Ajuste os itens ou o prazo.');
    expect(avisosDoRascunhoIa({ ...abaixo, nao_encontrados: ['Mínimo do prazo — faltam R$ 25,00.'] })).toEqual(avisos);
  });
  it('a revisão conserva o preço da caixa e a chave da linha', () => {
    const [item] = prepararItensDeRevisaoIa([{
      product_id: 'p', sku: '001', nome: 'Vela', aplicacao: 'Gol', unidade: 'CX', embalagem_rotulo: 'CX',
      quantidade: 2, fator_embalagem: 10, quantidade_base: 20, preco_unitario_cents: 1200,
      preco_embalagem_cents: 11000, subtotal_cents: 22000, estoque_disponivel_base: 30,
      estoque_suficiente: true, justificativa_curta: 'Código 001',
    }]);
    expect(item).toMatchObject({ chave: 'p@CX', embalagem_rotulo: 'CX c/ 10', preco_unitario_cents: 11000, quantidade: 2 });
  });
});
