import { describe, expect, it } from 'vitest';
import type { OpcaoOrcamento, ResultadoPeca } from '@macuxi/catalogo/api';
import { montarRascunhoDeterministico } from '../src/ia/ferramentas';
import { atalhoComercial, interpretarPecas, selecionarMix, selecionarPecas } from '../src/ia/itens-orcamento';

const id = '11111111-1111-4111-8111-111111111111';
const outro = '22222222-2222-4222-8222-222222222222';
const produto: OpcaoOrcamento = {
  product_id: id, sku: '001-23', nome: 'Vela', marca: 'NGK', aplicacao: 'VW Gol 2013-2016',
  unidade_base: 'UN', caixa_master_unidade: 'CX', caixa_master_fator: 10, preco_unitario_cents: 1234,
  preco_caixa_master_cents: 9900, estoque_disponivel_base: 18, origem: 'sku', motivo: 'Código 001-23',
};
const consulta = 'Vela';
const confirmada: ResultadoPeca = { consulta, situacao: 'confirmada', pendencia: null, produtos: [produto], alternativas: [] };
const opcao = { ...produto, sku: '456', product_id: outro, motivo: 'Código 456' };
const incerta: ResultadoPeca = { ...confirmada, produtos: [produto, opcao], situacao: 'conferir', pendencia: 'Informe o motor.' };

describe('Lista e comprovantes do orçamento IA', () => {
  it('preserva código, embalagem, veículo, motor e geração na mesma lista', () => {
    const pecas = ['amortecedor dianteiro', 'pastilha', 'disco', 'vela'].map((nome, i) => ({
      consulta: nome, quantidade: [2, 1, 2, 4][i], veiculo: { modelo: 'Gol' }, preferidas: ['Cofap', 'NGK'],
    }));
    const r = interpretarPecas({ pecas }, 'Gol G6 1.6 2015, 2 amortecedores dianteiros, 1 jogo de pastilhas, 2 discos, 4 velas. Prefira Cofap e NGK.');
    expect(r.pecas?.map((p) => p.quantidade)).toEqual([2, 1, 2, 4]);
    for (const p of r.pecas!) expect(p.veiculo).toMatchObject({ ano: 2015, motor: '1.6', versao: 'g6' });
  });
  it('entende o pedido completo com o veículo antes da lista por extenso', () => {
    const pecas = ['amortecedor dianteiro', 'pastilha', 'disco de freio', 'vela'].map((consulta) => ({
      consulta, veiculo: { modelo: 'Gol' },
    }));
    for (const separador of [', com ', ' com ']) {
      const pedido = 'Faça um orçamento para um Gol G6 1.6 2015' + separador +
        'dois amortecedores dianteiros, um jogo de pastilhas, dois discos de freio e quatro velas. Prefira Cofap e NGK.';
      const r = interpretarPecas({ pecas }, pedido);
      expect(r.pecas?.map((p) => p.quantidade)).toEqual([2, 1, 2, 4]);
      expect(r.pecas?.[1]?.unidade).toBe('JG');
      for (const p of r.pecas!) {
        expect(p.veiculo).toMatchObject({ ano: 2015, motor: '1.6', versao: 'g6' });
        expect(p.preferidas).toEqual(['cofap', 'ngk']);
      }
    }
  });
  it('não omite as linhas de WhatsApp mesmo se o modelo devolver só a primeira', () => {
    const r = interpretarPecas({ consulta: '096' }, '2x 00-123\nCB3401 x 3\n7891234567895');
    expect(r.pecas?.map((p) => [p.codigo, p.quantidade])).toEqual([['00-123', 2], ['CB3401', 3], ['7891234567895', 1]]);
  });
  it('bloqueia código inventado, referência alterada e substituição por texto', () => {
    for (const args of [{ consulta, codigo: '9123' }, { consulta, codigo: '123' }, { consulta }]) {
      expect(interpretarPecas(args, 'código 001-23').erro).toBeTruthy();
    }
    expect(interpretarPecas({ consulta, codigo: '001.23' }, 'código 001-23').pecas).toHaveLength(1);
  });
  it('recusa o veículo ausente, trocado ou incompleto e não aceita ano e motor em conflito', () => {
    for (const veiculo of [undefined, {}, { ano: 2015 }, { modelo: 'Fox' }, { modelo: 'Gol', ano: 2014 }, { modelo: 'Gol', motor: '1.0' }]) {
      expect(interpretarPecas({ consulta, veiculo }, 'vela Gol G6 1,6 2015').erro).toBeTruthy();
    }
    expect(interpretarPecas({ consulta, veiculo: { modelo: 'Gol' } }, 'vela Gol 2014 ou 2015').erro).toBeTruthy();
  });
  it('confere as palavras da peça nos dois sentidos, inclusive quando há código', () => {
    for (const [texto, pedido] of [
      ['filtro de combustível Bosch', { consulta: 'filtro' }],
      ['filtro de óleo', { consulta: 'filtro de ar' }],
      ['filtro código 001-23', { consulta: '001-23', codigo: '001-23' }],
      ['vela e filtro', { consulta: 'vela' }],
      ['2 velas', { consulta: '2', codigo: '2', quantidade: 1 }],
      ['vela Gol 2015', { consulta: 'vela', codigo: '2015', veiculo: { modelo: 'Gol' } }],
      ['vela Gol 1.6', { consulta: 'vela', codigo: '1.6', veiculo: { modelo: 'Gol' } }],
      ['caixa com 12 filtros', { consulta: 'filtro', quantidade: 12, unidade: 'CX' }],
    ] as const) expect(interpretarPecas(pedido, texto).erro).toBeTruthy();
    expect(interpretarPecas({ consulta: 'filtro de oleo', marca: 'Bosch' }, '1 filtro de óleo Bosch').pecas).toHaveLength(1);
    expect(interpretarPecas({ consulta, codigo: '001.23' }, 'código 001-23').pecas?.[0]?.consulta).toBe('001.23');
    expect(interpretarPecas({ consulta: 'vela', codigo: '2015' }, 'vela SKU 2015').pecas).toHaveLength(1);
  });
  it('preserva cada modelo na própria linha e o cabeçalho comum quando expresso', () => {
    const gol = { modelo: 'Gol' };
    const a = { consulta: 'vela', veiculo: gol };
    const b = { consulta: 'filtro', veiculo: gol };
    const pedido = '1 vela para Gol 2015\n1 filtro para Onix 2015';
    expect(interpretarPecas({ pecas: [a, b] }, pedido).erro).toBeTruthy();
    expect(interpretarPecas({ pecas: [a, { ...b, veiculo: { modelo: 'Onix' } }] }, pedido).pecas).toHaveLength(2);
    expect(interpretarPecas({ pecas: [a, b] }, 'Gol G6 1,6 2015:\n1 vela\n1 filtro').pecas).toHaveLength(2);
    for (const texto of ['HB20\nCB-3401', 'CB-12\n2015', '1.6\nCB-11']) {
      expect(interpretarPecas({ consulta }, texto).erro).toBeTruthy();
    }
  });
  it('preserva SKU e EAN com dois-pontos e bloqueia perda ou inversão de termos', () => {
    expect(interpretarPecas({ consulta: '001-23' }, 'SKU: 001-23').pecas?.[0]?.tipo_codigo).toBe('sku');
    expect(interpretarPecas({ consulta: '7891234567895' }, 'EAN: 7891234567895').pecas?.[0]?.tipo_codigo).toBe('ean');
    expect(interpretarPecas({ consulta: 'bomba com polia' }, 'Bomba sem polia').erro).toBeTruthy();
    expect(interpretarPecas({ consulta: 'bomba sem tampa' }, 'Bomba com tampa').erro).toBeTruthy();
    expect(interpretarPecas({ consulta: 'bomba sem polia' }, 'Bomba sem polia com estoque').pecas).toHaveLength(1);
    expect(interpretarPecas({ consulta }, '1 vela, prefira NGK, 2 filtros').erro).toBeTruthy();
    expect(interpretarPecas({ consulta }, '1 vela. Prefira NGK para Gol 2015').erro).toBeTruthy();
    for (const q of ['balde de graxa 2 quilos', 'frasco de óleo 2 litros']) {
      const item = interpretarPecas({ consulta: q }, '1 ' + q).pecas?.[0];
      expect(item?.quantidade).toBe(1);
      expect(item?.unidade).toBeUndefined();
    }
  });
  it('usa quilos e metros da venda, sem multiplicar pelo tamanho da embalagem', () => {
    for (const [texto, quantidade, unidade, nome] of [
      ['2 kg de graxa', 2, 'KG', 'graxa'], ['1,5 kg de graxa', 1.5, 'KG', 'graxa'],
      ['1,2345 m de mangueira', 1.2345, 'M', 'mangueira'],
    ] as const) {
      expect(interpretarPecas({ consulta: nome }, texto).pecas?.[0]).toMatchObject({ quantidade, unidade });
      expect(interpretarPecas({ consulta: nome, quantidade: 1 }, texto).erro).toBeTruthy();
    }
    const b = interpretarPecas({ consulta: 'balde de graxa 2 kg' }, '1 balde de graxa 2 kg').pecas?.[0];
    expect(b?.quantidade).toBe(1);
    expect(b?.unidade).toBeUndefined();
    expect(interpretarPecas({ consulta: 'pastilha com sensor', veiculo: { modelo: 'HB20S' } },
      '2 pastilhas com sensor para HB20S 2014 até R$ 40,00').pecas?.[0]?.maximo_cents).toBe(4000);
  });
  it('RN-CAT-09 conserva marca e código adjacentes, veículo e ano sem misturar com quantidade', () => {
    const pedido = { consulta: 'amortecedor', veiculo: { modelo: 'Gol' }, codigo: '33000', marca_referencia: 'MAHLE' };
    const texto = 'AMORTECEDOR GOL 2007 MAHLE 33000';
    expect(interpretarPecas(pedido, texto).pecas?.[0]).toMatchObject({
      codigo: '33000', marca_referencia: 'MAHLE', tipo_codigo: 'referencia',
      consulta: 'amortecedor', veiculo: { ano: 2007 }, quantidade: 1,
    });
    expect(interpretarPecas({ ...pedido, marca_referencia: 'Outra' }, texto).erro).toBeTruthy();
    expect(interpretarPecas({ ...pedido, tipo_codigo: 'sku' }, texto).erro).toBeTruthy();
    expect(interpretarPecas(pedido, 'AMORTECEDOR GOL 2007 MAHLE 00200 OUTRA 33000').erro).toBeTruthy();
    expect(interpretarPecas({ ...pedido, codigo: '2007' }, texto).erro).toBeTruthy();
  });
  it('RN-CAT-09: preserva a referência literal com pontuação, sem transformar seus trechos em quantidade', () => {
    for (const codigo of ['FT0012:345', 'CZ..02', 'FX123/ 2', '00002RR / .BR', 'BD 04 AZUL (TX023)', 'K1--02', '078900 = AZ 123', 'AB-20#L', 'PE123. PE321', '00031 02###']) {
      const pedido = { consulta: codigo, codigo, tipo_codigo: 'referencia' };
      expect(interpretarPecas(pedido, 'referência ' + codigo).pecas, codigo).toEqual([{ ...pedido, quantidade: 1 }]);
    }
  });
  it('RN-CAT-09: a marca literal precede o código e não altera unidade, quantidade ou aplicação', () => {
    for (const marca_referencia of ['Eixo. Norte', 'A & B', 'T&J', 'ABC / Motores', '7-ABC']) {
      const pedido = { consulta: 'AB001', codigo: 'AB001', tipo_codigo: 'referencia', marca_referencia };
      expect(interpretarPecas(pedido, 'referência ' + marca_referencia + ' AB001').pecas, marca_referencia).toEqual([{ ...pedido, quantidade: 1 }]);
    }
    const item = { consulta: 'BR..001', codigo: 'BR..001', marca_referencia: '7-ABC', tipo_codigo: 'referencia', veiculo: { modelo: 'Gol' } };
    const texto = '2 caixas ref. 7-ABC BR..001 para Gol 2015';
    expect(interpretarPecas(item, texto).pecas?.[0]).toMatchObject({ ...item, quantidade: 2, unidade: 'CX', veiculo: { modelo: 'Gol', ano: 2015 } });
    expect(interpretarPecas({ ...item, quantidade: 7 }, texto).erro).toBeTruthy();
  });
  it.each([['3-RHO', '3RHO'], ['AC-ME', 'ACME']])('RN-CAT-09: diferencia as marcas %s e %s no mesmo código', (a, b) => {
    const item = { consulta: 'AB123', codigo: 'AB123', tipo_codigo: 'referencia' };
    for (const [marca_referencia, outra] of [[a, b], [b, a]] as const) {
      const pedido = { ...item, marca_referencia };
      const texto = 'ref ' + marca_referencia + ' AB123';
      expect(interpretarPecas(pedido, texto).pecas).toEqual([{ ...pedido, quantidade: 1 }]);
      expect(interpretarPecas({ ...pedido, marca_referencia: outra }, texto).erro).toBeTruthy();
    }
  });
  it('RN-CAT-09: ignora caixa, acentos e espaços repetidos da marca, preservando seus separadores', () => {
    const item = { consulta: 'AB123', codigo: 'AB123', tipo_codigo: 'referencia', marca_referencia: 'Água Boa' };
    const texto = 'REFERÊNCIA agua   BOA AB123';
    expect(interpretarPecas(item, texto).pecas).toEqual([{ ...item, quantidade: 1 }]);
    expect(interpretarPecas({ ...item, marca_referencia: 'AguaBoa' }, texto).erro).toBeTruthy();
  });
  it('RN-CAT-09: recusa sufixo cortado, marca trocada, tipo divergente e código inventado na referência literal', () => {
    const codigo = 'AZ01:321';
    const pedido = { consulta: codigo, codigo, tipo_codigo: 'referencia' };
    const texto = 'referência R & T ' + codigo;
    for (const parte of ['AZ01', '321', 'AZ1:321', 'AZ01:32', 'AZ01=321']) {
      expect(interpretarPecas({ ...pedido, consulta: parte, codigo: parte }, 'referência ' + codigo).erro, parte).toBeTruthy();
    }
    for (const sufixo of ['..22', '/ 2', ' = 123', '#4', '. 321', ' (AB012)']) {
      expect(interpretarPecas({ ...pedido, codigo: 'AZ01', consulta: 'AZ01' }, 'ref AZ01' + sufixo).erro, sufixo).toBeTruthy();
    }
    for (const marca_referencia of ['R & Z', 'T', 'RT', undefined]) {
      expect(interpretarPecas({ ...pedido, marca_referencia }, texto).erro).toBeTruthy();
    }
    for (const outro of ['SKU ' + codigo, 'referência ' + codigo + ' ref AB123', 'referência ' + codigo + ' sem estoque', 'referência R & T\n' + codigo, codigo]) {
      expect(interpretarPecas(pedido, outro).erro, outro).toBeTruthy();
    }
    for (const erro of [{ tipo_codigo: 'sku' }, { quantidade: 321 }, { unidade: 'CX' }, { preco_unitario_cents: 1 }]) {
      expect(interpretarPecas({ ...pedido, ...erro }, 'referência ' + codigo).erro).toBeTruthy();
    }
  });
  it('RN-CAT-09: a referência pontuada não pode engolir uma quantidade, veículo, valor ou filtro', () => {
    for (const codigo of [
      '2 caixas AZ..123', '2x AZ..123', '2 AZ..123', '2cx AZ..123', 'AZ..123 2', 'AZ..123 x 2',
      'AZ..123 com estoque', 'AZ..123 Gol 2015', 'AZ..123 até 40 reais', 'AZ..123 outra marca',
      'AZ..123 2018', 'AZ..123 1.6', 'AZ..123 G5', 'AZ..123 ou BC..123', 'AZ..123 premium',
    ]) {
      expect(interpretarPecas({ consulta: codigo, codigo, tipo_codigo: 'referencia' }, 'referência ' + codigo).erro, codigo).toBeTruthy();
    }
  });
  it('RN-CAT-09: o grupo técnico não incorpora outro número, um multiplicador ou dados de veículo', () => {
    for (const codigo of ['AZ..K 002 x 2', 'AZ..K 012 2014', 'AZ..K 012 1.6', 'AZ..K 012 G5', 'AZ..K 012 x', 'AZ..K 012 2cx']) {
      expect(interpretarPecas({ consulta: codigo, codigo, tipo_codigo: 'referencia' }, 'ref ' + codigo).erro, codigo).toBeTruthy();
    }
    const item = { consulta: 'AZ..K 002', codigo: 'AZ..K 002', tipo_codigo: 'referencia' };
    expect(interpretarPecas(item, 'ref AZ..K 002 x 2').pecas).toEqual([{ ...item, quantidade: 2 }]);
  });
  it('RN-CAT-09: marca composta não permite confundir sufixos de veículo ou multiplicadores com a referência', () => {
    for (const marca_referencia of ['3-RHO', 'A & B', 'Eixo']) {
      for (const codigo of ['TX 023 x 2', 'TX 023 X2', 'TX 023 2014', 'TX 023 G5', 'TX 023 1.6', '2jg AZ012', '2l AZ012', '2pares AZ012']) {
        const pedido = { consulta: codigo, codigo, tipo_codigo: 'referencia', marca_referencia };
        expect(interpretarPecas(pedido, 'ref ' + marca_referencia + ' ' + codigo).erro, codigo).toBeTruthy();
      }
    }
    const item = { consulta: 'TX 023', codigo: 'TX 023', tipo_codigo: 'referencia', marca_referencia: '3-RHO' };
    expect(interpretarPecas(item, 'ref 3-RHO TX 023 x 2').pecas).toEqual([{ ...item, quantidade: 2 }]);
    expect(interpretarPecas(item, '2 jogos ref 3-RHO TX 023').pecas).toEqual([{ ...item, quantidade: 2, unidade: 'JG' }]);
    const inteiro = { ...item, consulta: 'TX 023X2', codigo: 'TX 023X2' };
    expect(interpretarPecas(inteiro, 'ref 3-RHO TX 023X2').pecas).toEqual([{ ...inteiro, quantidade: 1 }]);
  });
  it('RN-CAT-09: um número seguido de unidade não é uma marca composta', () => {
    for (const codigo of ['2 AZ123', '2cx AZ123', 'AZ123 2', 'AZ123 x 2']) {
      const pedido = { consulta: codigo, codigo, tipo_codigo: 'referencia', marca_referencia: 'A & B' };
      expect(interpretarPecas(pedido, 'referência A & B ' + codigo).erro, codigo).toBeTruthy();
    }
    for (const marca_referencia of ['2-CX', '2-UN', '2-KG', '2-PAR', '2-JG', '2-X']) {
      const pedido = { consulta: 'AZ..12', codigo: 'AZ..12', tipo_codigo: 'referencia', marca_referencia };
      expect(interpretarPecas(pedido, 'referência ' + marca_referencia + ' AZ..12').erro).toBeTruthy();
    }
  });
  it('o código não pode consumir a quantidade, a unidade ou a marca de referência', () => {
    for (const [texto, codigo] of [
      ['2x 001-23', '2x001-23'], ['2 001-23', '2001-23'], ['2 cx de vela', '2CX'],
      ['2CX de vela', '2CX'], ['2 un de vela', '2UN'], ['2 kg de vela', '2KG'],
    ] as const) {
      expect(interpretarPecas({ consulta, codigo, quantidade: 1 }, texto).erro, texto).toBeTruthy();
    }
    const base = { consulta: 'amortecedor', veiculo: { modelo: 'Gol' } };
    for (const marca of ['MAHLE', 'Nakata']) {
      expect(interpretarPecas({ ...base, codigo: marca + '33000' }, 'AMORTECEDOR GOL 2007 ' + marca + ' 33000').erro).toBeTruthy();
    }
    expect(interpretarPecas({ consulta: '001-23' }, '2x 001-23').pecas?.[0]).toMatchObject({ codigo: '001-23', quantidade: 2 });
    expect(interpretarPecas({ consulta: '5X100' }, '5X100').pecas?.[0]).toMatchObject({ codigo: '5X100', quantidade: 1 });
    expect(interpretarPecas({ consulta: 'CB3401' }, 'SKU CB 3401').pecas?.[0]).toMatchObject({ codigo: 'CB3401', tipo_codigo: 'sku' });
  });
  it('conserva quatro casas em peso e comprimento sem aceitar fração em unidade inteira', () => {
    for (const quantidade of [0.005, 0.0001]) {
      const texto = String(quantidade).replace('.', ',') + ' kg de graxa';
      for (const item of [{ consulta: 'graxa' }, { consulta: 'graxa', quantidade }]) {
        expect(interpretarPecas(item, texto).pecas?.[0]).toMatchObject({ quantidade, unidade: 'KG' });
      }
      const fracao = { product_id: id, quantidade, unidade: 'KG' };
      const kg = { ...produto, unidade_base: 'KG', preco_unitario_cents: 10_000 };
      expect(selecionarMix([kg], [fracao]).itens).toHaveLength(1);
      expect(selecionarMix([produto], [{ ...fracao, unidade: 'UN' }]).itens).toHaveLength(0);
      expect(selecionarMix([produto], [{ ...fracao, unidade: 'CX' }]).itens).toHaveLength(0);
    }
  });
  it('bloqueia unidades negativas, distingue milhar de decimal e rejeita código sem marcador inventado', () => {
    expect(interpretarPecas({ consulta }, '-2 velas').erro).toBeTruthy();
    expect(interpretarPecas({ consulta }, '−2 velas').erro).toBeTruthy();
    expect(interpretarPecas({ consulta: 'vela', codigo: '2x' }, '2x vela').erro).toBeTruthy();
    expect(interpretarPecas({ consulta: 'filtro', codigo: 'de ar' }, '1 filtro de ar').erro).toBeTruthy();
    expect(interpretarPecas({ consulta: 'mangueira' }, '1.500 m de mangueira').pecas?.[0]).toMatchObject({ quantidade: 1500, unidade: 'M' });
    expect(interpretarPecas({ consulta: 'mangueira' }, '1.500,25 m de mangueira').pecas?.[0]?.quantidade).toBe(1500.25);
    expect(interpretarPecas({ consulta: 'mangueira' }, '1,500 m de mangueira').pecas?.[0]?.quantidade).toBe(1.5);
  });
  it('o modelo não ativa os filtros de estoque e alternativas por conta própria', () => {
    const p = interpretarPecas({ consulta, somente_com_estoque: true, comparar_precos: true, equivalentes: true, complementares: true }, '1 Vela').pecas?.[0];
    expect(p).toBeDefined();
    expect(p?.somente_com_estoque).toBeFalsy();
    expect(p?.comparar_precos).toBeFalsy();
    expect(p?.equivalentes).toBeFalsy();
    expect(p?.complementares).toBeFalsy();
    expect(interpretarPecas({ consulta }, '1 vela com estoque').pecas?.[0]?.somente_com_estoque).toBe(true);
    expect(interpretarPecas({ consulta }, '1 vela sem estoque').erro).toBeTruthy();
  });
  it('revalida faixa de preço e prazo após consolidar o mesmo código na mesma unidade', () => {
    const item = { consulta, quantidade: 1, minimo_cents: 900, maximo_cents: 1100 };
    const a = { ...confirmada, produtos: [{ ...produto, preco_unitario_cents: 1000,
      faixas: [{ medida: null, quantidade_minima: 2, preco_unidade_cents: 800 }] }] };
    const r = selecionarPecas([item, item], [a, a]);
    expect(r.itens).toHaveLength(0);
    expect(r.avisos.join(' ')).toContain('faixa de preço');
    expect(selecionarPecas([item, item], [a, a], 25).itens[0]?.quantidade).toBe(2);
  });
  it('não sugere como alternativa o item já confirmado em outra linha', () => {
    const r = selecionarPecas([{ consulta, quantidade: 1 }, { consulta, quantidade: 1 }], [
      { ...confirmada, alternativas: [{ ...opcao, origem: 'similar' }] }, { ...confirmada, produtos: [opcao] },
    ]);
    expect(r.itens).toHaveLength(2);
    expect(r.avisos).toHaveLength(0);
  });
  it('recusa corpo vazio, lista excessiva, quantidades inválidas e parâmetros de preço', () => {
    for (const args of [{ consulta: '' }, { pecas: [] }, { pecas: Array(21).fill({ consulta }) },
      { consulta, quantidade: -1 }, { consulta, quantidade: NaN }, { consulta, quantidade: Infinity },
      { consulta, codigo: 123 }, { consulta, preco_unitario_cents: 1 }, { consulta, unidade: 'CX?' }]) {
      expect(interpretarPecas(args, 'Vela').erro).toBeTruthy();
    }
  });
  it('soma somente a peça confirmada e mantém as opções e pendências fora do total', () => {
    const a = selecionarPecas([{ consulta, quantidade: 2, unidade: 'CX' }, { consulta: 'outra' }],
      [{ ...confirmada, alternativas: [{ ...opcao, origem: 'similar' }] }, incerta]);
    expect(a.produtos.size).toBe(1);
    expect(a.produtos.has(outro)).toBe(false);
    expect(a.itens).toHaveLength(1);
    expect(a.avisos.join(' ')).toContain('Informe o motor.');
    expect(a.avisos.join(' ')).toContain('Similar');
    const r = montarRascunhoDeterministico({
      telemetriaId: id, cliente: { id, filial_id: id, codigo: 'c', nome: 'Loja', tabela_preco_id: id,
        tabela_preco_nome: 'Atacado', bloqueado: false, cadastro_incompleto: false, limite_disponivel_cents: null, inadimplente: false },
      produtosPorId: a.produtos, itensSolicitados: a.itens, naoEncontrados: a.avisos,
      pagamento: { forma_pagamento_id: null, forma_pagamento_nome: null, prazo_pagamento_id: null, prazo_pagamento_nome: null },
      cotaUsuario: { usado_mes: 1, limite_mes: 50 },
    });
    expect(r.total_cents).toBe(19800);
    expect(r.itens[0]!.justificativa_curta).toBe('Código 001-23');
    expect(r.itens[0]!.quantidade_base).toBe(20);
    expect(r.alertas[0]?.tipo).toBe('estoque');
  });
  it('mantém a pendência mas não repete como opção o código e a unidade já incluídos', () => {
    const un = { consulta, quantidade: 1 };
    for (const respostas of [[incerta, confirmada], [confirmada, incerta]]) {
      const r = selecionarPecas([un, un], respostas);
      expect(r.avisos.join(' ')).toContain('Informe o motor.');
      expect(r.avisos.join(' ')).toContain('456');
      expect(r.avisos.join(' ')).not.toContain('001-23');
      expect(r.avisos.join(' ').match(/456/g)).toHaveLength(1);
    }
    const r = selecionarPecas([un, { ...un, unidade: 'CX' }], [confirmada, incerta]);
    expect(r.avisos.join(' ')).toContain('99,00/CX');
  });
  it('não aceita id inventado, sugestão como produto ou produto sem quantidade validada', () => {
    const forjado = [{ product_id: outro, quantidade: 3, unidade: 'UN' }];
    expect(selecionarPecas([{ consulta }], [confirmada]).itens).toHaveLength(0);
    expect(selecionarPecas([{ consulta }], [incerta]).itens).toHaveLength(0);
    expect(selecionarMix([produto], forjado).itens).toHaveLength(0);
    const r = selecionarPecas([{ consulta, quantidade: 1 }], [confirmada]);
    expect(r.itens[0]).toMatchObject({ quantidade: 1, unidade: 'UN' });
  });
  it('confirma preços de opções na unidade pedida e não inventa níveis de qualidade', () => {
    const r = selecionarPecas([{ consulta, unidade: 'CX', comparar_precos: true }], [incerta]);
    expect(r.itens).toHaveLength(0);
    expect(r.avisos.join(' ')).toContain('99,00/CX');
    expect(r.avisos.join(' ')).not.toContain('premium');
  });
  it('só usa o atalho de mix no texto correto e respeita o teto em centavos e o saldo', () => {
    const texto = 'Sugira produtos para atingir o total de R$ 1.234,56';
    expect(atalhoComercial(texto, 'mix_valor_alvo')?.valorAlvoCents).toBe(123456);
    expect(atalhoComercial(texto, 'cross_sell_ultima_compra')).toBeNull();
    expect(atalhoComercial(texto + ' com filtros para Gol', 'mix_valor_alvo')).toBeNull();
    const cx = { product_id: id, quantidade: 1, unidade: 'CX' };
    expect(selecionarMix([produto], [cx], 9900).itens).toHaveLength(1);
    expect(selecionarMix([produto], [cx], 9899).itens).toHaveLength(0);
    const recuperado = selecionarMix([produto], [cx, { ...cx, unidade: 'UN' }], 9899);
    expect(recuperado.itens).toHaveLength(1);
    expect(recuperado.avisos).toHaveLength(0);
    expect(selecionarMix([produto], [cx], 10000, 10).itens).toHaveLength(0);
    expect(selecionarMix([produto], [{ ...cx, quantidade: 2 }], 20000).itens).toHaveLength(0);
    expect(selecionarMix([produto], [cx, { ...cx, unidade: 'UN' }], 20000).itens).toHaveLength(1);
  });
  it('mantém a unidade e a caixa do mesmo SKU e soma quantidades antes de liberar estoque', () => {
    const cx = { consulta, quantidade: 1, unidade: 'CX', somente_com_estoque: true };
    const mesma = { ...confirmada, produtos: [{ ...produto, saldo_interno: 18, estoque_disponivel_base: null }] };
    const a = selecionarPecas([cx, { ...cx, unidade: 'UN' }], [mesma, mesma]);
    expect(a.itens.map((i) => i.unidade)).toEqual(['CX', 'UN']);
    const b = selecionarPecas([cx, cx], [mesma, mesma]);
    expect(b.itens).toEqual([]);
    expect(b.avisos[0]).toContain('Estoque insuficiente');
    const c = selecionarPecas([{ ...cx, quantidade: 2 }, { ...cx, quantidade: 3 }], [mesma, mesma]);
    expect(c.produtos.size).toBe(0);
  });
  it('não descarta pendências depois da décima e bloqueia unidade desconhecida', () => {
    const pecas = Array.from({ length: 15 }, (_, i) => ({ consulta: 'Peça ' + i }));
    expect(selecionarPecas(pecas, []).avisos).toHaveLength(15);
    expect(selecionarPecas([{ consulta, quantidade: 3, unidade: 'PAR' }], [confirmada]).itens).toEqual([]);
  });
});
