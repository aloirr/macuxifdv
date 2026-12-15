import { describe, expect, it } from 'vitest';
import { contexto, prod } from './__fixtures__/busca-bap';
import { buscarComTotal } from './busca-consulta';
import { interpretarConsulta, referenciaPedida } from './consulta';
import { interpretarBusca, mesclarFiltros } from './ia';
import { candidatosDaBusca } from './indice-busca';
import { buscarProdutos, SEM_FILTRO, vocabularioDe } from './vitrine';

const mahle = (codigo: string) => ({ marca_nome: 'MAHLE', marca_id: 'm', codigo });
const outra = (codigo: string) => ({ marca_nome: 'Outra', marca_id: 'o', codigo });
const alvo = prod('Amortecedor', 'VW Gol 2005 a 2010', { referencias: [mahle('33000'), mahle('CB-3401')] });
const misturada = prod('Amortecedor', 'VW Gol 2005 a 2010', { referencias: [mahle('99999'), outra('33000'), outra('CB-3401')] });
const novo = prod('Amortecedor', 'VW Gol 2015', { referencias: [mahle('33000')] });
const avulso = prod('Amortecedor', 'VW Gol 2005 a 2010', { marca: 'MAHLE', sku: 'SK-5050' });
const produtos = [alvo, misturada, novo, avulso];
const vocabulario = vocabularioDe(produtos);
const base = { produtos, contexto, anoAtual: 2026, sinonimos: [], limit: 20, offset: 0 };

describe('RN-CAT-09/12: referência explícita com aplicação', () => {
  it.each([
    ['MAHLE AMORTECEDOR GOL 2007 33000', '33000'],
    ['AMORTECEDOR GOL 2007 MAHLE CB-3401', 'CB-3401'],
    ['CB3401 AMORTECEDOR GOL 2007 MAHLE', 'CB-3401'],
    ['AMORTECEDOR GOL 2007 MAHLE CB 3401', 'CB-3401'],
  ])('exige marca e código da mesma referência em "%s"', (q, codigo) => {
    const filtros = interpretarConsulta(q, vocabulario);
    const pre = candidatosDaBusca({ ...base, filtros, minimo: 0 })!;
    const vitrine = buscarProdutos({ ...base, filtros });
    const reduzida = buscarProdutos({ ...base, filtros, produtos: pre.produtos, maxVendas: pre.maxVendas, veiculos: pre.veiculos });
    const seletor = buscarComTotal({ ...base, parametros: contexto.parametros, q, limite: 20 });
    expect(vitrine.items.map((p) => p.id)).toEqual([alvo.id]);
    expect(vitrine.items[0]?.equivale_a).toMatchObject({ marca_nome: 'MAHLE', codigo });
    expect(reduzida).toEqual(vitrine);
    expect(seletor.itens.map((p) => p.produto_id)).toEqual([alvo.id]);
    expect(filtros.text).toBe('amortecedor gol 2007');
  });

  it('o código alfanumérico não substitui ano, modelo ou geração incompatível', () => {
    for (const veiculo of ['GOL 2015', 'POLO 2007', 'GOL G6 2007']) {
      const q = 'AMORTECEDOR ' + veiculo + ' MAHLE CB-3401';
      expect(buscarComTotal({ ...base, parametros: contexto.parametros, q, limite: 20 }).itens).toEqual([]);
    }
  });

  it('o provedor não pode retirar o modelo e o ano nem acrescentar filtros ao pedido explícito', async () => {
    const texto = 'AMORTECEDOR GOL 2007 MAHLE 33000';
    const regras = interpretarConsulta(texto, vocabulario);
    const resposta = { ...SEM_FILTRO, text: 'amortecedor' };
    const r = await interpretarBusca({
      tenant_id: 't', texto, vocabulario, online: true, ia: { permitido: true, mensagem: null },
      porta: { interpretar: async () => resposta },
    });
    expect(buscarProdutos({ ...base, filtros: r.filtros }).items.map((p) => p.id)).toEqual([alvo.id]);
    expect(mesclarFiltros(regras, { ...resposta, line: 'Filtros', measures: ['500ml'] })).toEqual(regras);
  });

  it('preserva o SKU avulso e deixa datas, versões, motor e medidas fora do código', () => {
    for (const detalhe of ['2015', '2010-2015', '07-11', '06/2008', 'G6', 'HB20S', '1.6', '1,6', '500 ml', '500mm', '16V', '100CV', 'SK-5050']) {
      expect(interpretarConsulta('MAHLE ' + detalhe, vocabulario).code).toBeNull();
    }
    const filtros = interpretarConsulta('SK-5050', vocabulario);
    expect(referenciaPedida({ ...filtros, brand: 'MAHLE' })).toBeNull();
    expect(buscarProdutos({ ...base, filtros }).items.map((p) => p.id)).toEqual([avulso.id]);
  });
});
