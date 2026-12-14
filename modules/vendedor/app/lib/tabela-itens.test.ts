import { describe, expect, it } from 'vitest';
import { CODIGO_MAX_DP, CODIGO_MIN_DP, faturamentoDosItens, identificacaoDaLinha, identificarItensDaTela, larguraDoCodigo, medidasDosItens } from './tabela-itens';
import { linhaDeItemEmTabela } from './detalhe-pedido';

describe('RF-VEN-05: itens de pedidos antigos no Campo e no Gestão', () => {
  const produto = { id: 'produto-2', sku: 'ALFA-002', nome: 'Filtro de óleo', marca: 'FiltraMax', deleted_at: null };
  const item = { product_id: produto.id, erp_code: ' ', description: '', quantity: 1, unit_price_cents: 100_000, total_cents: 95_000, discount_pct: 5 };
  it('recupera somente dados ausentes do mesmo produto sincronizado sem alterar o pedido', () => {
    const [exibido] = identificarItensDaTela([item], [{ ...produto, id: 'outro', sku: 'ERRADO' }, produto]);
    expect(exibido).toMatchObject({ ...item, erp_code: 'ALFA-002', description: 'Filtro de óleo', brand: 'FiltraMax' });
    expect(linhaDeItemEmTabela(exibido!)).toMatchObject({ codigo: 'ALFA-002', nomeComMarca: 'Filtro de óleo - FiltraMax', total: '950,00', ajuste: '−5,0%' });
    expect(item).toMatchObject({ erp_code: ' ', description: '' });
  });
  it('preserva o código, o nome e a marca gravados mesmo se o cadastro atual mudou', () => {
    const historico = { ...item, erp_code: 'ANT-01', description: 'Filtro original', brand: 'Marca original' };
    expect(identificarItensDaTela([historico], [produto])).toEqual([historico]);
    expect(identificarItensDaTela([{ ...item, description: 'Nome gravado', brand: 'Original' }], [produto])[0]).toMatchObject({ erp_code: 'ALFA-002', description: 'Nome gravado', brand: 'Original' });
  });
  it('não usa outro produto, registro excluído nem UUID para preencher dados ausentes', () => {
    const [exibido] = identificarItensDaTela([item], [{ ...produto, id: 'outro' }, { ...produto, deleted_at: '2026-12-13' }]);
    const vazio = linhaDeItemEmTabela({ ...exibido!, brand: 'Marca sem nome' });
    expect(vazio).toMatchObject({ codigo: '', nomeComMarca: '' });
    expect(identificacaoDaLinha(vazio, 1)).toEqual({ valor: 'Item 2', id: 'item-2', balao: null });
    expect(identificacaoDaLinha({ codigo: '', nomeComMarca: 'Filtro de óleo' }, 0)).toEqual({ valor: 'Filtro de óleo', id: 'item-1', balao: null });
    expect(identificacaoDaLinha({ codigo: 'SKU-1', nomeComMarca: '' }, 0)).toEqual({ valor: 'SKU-1', id: 'SKU-1', balao: null });
    expect(identificacaoDaLinha({ codigo: 'SKU-1', nomeComMarca: 'Filtro' }, 0)).toEqual({ valor: 'SKU-1', id: 'SKU-1', balao: 'Filtro' });
  });
  it('RN-VEN-42: dois zeros explícitos geram uma situação comum, sem repetição por item', () => {
    const zero = { quantity: 2, quantity_invoiced: 0 };
    expect(faturamentoDosItens([zero, zero], false)).toEqual({ comum: 'Não faturado', porItem: [null, null] });
    expect(faturamentoDosItens([zero, zero], true)).toEqual({ comum: null, porItem: ['Não faturado', 'Não faturado'] });
    expect(faturamentoDosItens([zero, { quantity: 1 }], false)).toEqual({ comum: null, porItem: ['Não faturado', null] });
    expect(faturamentoDosItens([], false)).toEqual({ comum: null, porItem: [] });
  });
  it('RF-VEN-05: considera a nona linha oculta e compara o faturado na unidade base', () => {
    const linhas = Array.from({ length: 8 }, () => ({ quantity: 1, quantity_invoiced: 0 }));
    const situacao = faturamentoDosItens([...linhas, { quantity: 2, quantity_base: 24, quantity_invoiced: 6 }], false);
    expect(situacao.comum).toBeNull();
    expect(situacao.porItem[0]).toBe('Não faturado');
    expect(situacao.porItem[8]).toBe('Faturado 6 de 24');
  });
});

it('agrupa quantidade com embalagem e tabela com ajuste quando a tela, o código ou a fonte apertam as colunas', () => {
  expect(medidasDosItens(320, 1, 48, true).compacta).toBe(true);
  expect(medidasDosItens(390, 1, 48, true).compacta).toBe(false);
  expect(medidasDosItens(390, 1, 96, true).compacta).toBe(true);
  expect(medidasDosItens(390, 1.3, 48, false)).toMatchObject({ larguraCodigo: 63, compacta: true });
});

it('reserva a linha inteira a valores grandes ou sem largura suficiente nas três colunas', () => {
  expect(medidasDosItens(320, 2, 96, true, 6).empilhada).toBe(true);
  expect(medidasDosItens(320, 1, 48, true, 6).empilhada).toBe(false);
  expect(medidasDosItens(390, 1, 48, false, '1.234.567,89'.length).empilhada).toBe(true);
  expect(medidasDosItens(390, 1, 48, true, 6).empilhada).toBe(false);
});

describe('tabela de itens: largura do Código pelo conteúdo', () => {
  it('AGU-1500 (8 caracteres) cabe em cerca de 60 dp', () => {
    const l = larguraDoCodigo(['AGU-1500', 'LPO-400']);
    expect(l).toBeGreaterThanOrEqual(58);
    expect(l).toBeLessThanOrEqual(62);
  });
  it('sem linhas, vale o cabeçalho "Código" e nunca fica abaixo do mínimo', () => {
    expect(larguraDoCodigo([])).toBeGreaterThanOrEqual(CODIGO_MIN_DP);
  });
  it('código muito longo é preso no máximo', () => {
    expect(larguraDoCodigo(['X'.repeat(30)])).toBe(CODIGO_MAX_DP);
  });
});
