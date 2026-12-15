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
  it('RN-CAT-09: o código literal inteiro não é repartido entre a marca e o código de outras referências', () => {
    const codigo = 'ORIGINAL 23108445';
    const alvo = prod('A', '', { referencias: [{ marca_nome: 'Volvo', marca_id: 'v', codigo }] });
    const outra = prod('B', '', { referencias: [mahle('23108445'), { marca_nome: 'Original', marca_id: 'o', codigo: '46450678' }] });
    const produtos = [alvo, outra];
    const vocabulario = vocabularioDe(produtos);
    for (const q of [codigo, 'Volvo ' + codigo, codigo + ' Volvo']) {
      const filtros = interpretarConsulta(q, vocabulario);
      const pre = candidatosDaBusca({ ...base, produtos, filtros, minimo: 0 })!;
      const vitrine = buscarProdutos({ ...base, produtos, filtros });
      const seletor = buscarComTotal({ ...base, produtos: pre.produtos, vocabulario, parametros: contexto.parametros, q, limite: 20 });
      expect(vitrine.items).toMatchObject([{ id: alvo.id, equivale_a: { codigo, marca_nome: 'Volvo' } }]);
      expect(seletor.itens).toMatchObject([{ produto_id: alvo.id, equivale_a: { codigo, marca_nome: 'Volvo' } }]);
    }
  });
  it('RN-CAT-09: a marca mantém a pontuação, inclusive com código composto, nas duas ordens', () => {
    const r1 = { marca_nome: '3RHO', marca_id: 'a', codigo: '44000' };
    const r2 = { marca_nome: '3-RHO', marca_id: 'b', codigo: '44000' };
    const composto = { ...r2, codigo: 'A 001 / B-22' };
    const a = prod('Peça A', '', { referencias: [r1] });
    const b = prod('Peça B', '', { referencias: [r2, composto] });
    const c = prod('Peça C', '', { referencias: [r1, r2] });
    const produtos = [a, b, c];
    const vocabulario = vocabularioDe(produtos);
    for (const [ref, ids] of [[r1, [a.id, c.id]], [r2, [b.id, c.id]], [composto, [b.id]]] as const) {
      for (const q of [ref.marca_nome + ' ' + ref.codigo, ref.codigo + ' ' + ref.marca_nome]) {
        const filtros = interpretarConsulta(q, vocabulario);
        const pre = candidatosDaBusca({ ...base, produtos, filtros, minimo: 0 })!;
        const vitrine = buscarProdutos({ ...base, produtos, filtros });
        const seletor = buscarComTotal({ ...base, produtos: pre.produtos, vocabulario, parametros: contexto.parametros, q, limite: 20 });
        expect(vitrine.items.map((p) => p.id)).toEqual(ids);
        expect(seletor.itens.map((p) => p.produto_id)).toEqual(ids);
        for (const p of [...vitrine.items, ...seletor.itens]) expect(p.equivale_a).toMatchObject(ref);
      }
    }
    const filtros = interpretarConsulta('3RHO A 001 / B-22', vocabulario);
    expect(buscarProdutos({ ...base, produtos, filtros }).items).toEqual([]);
  });

  it('RN-CAT-09: descrição e marca ausente no catálogo não autorizam trocar 3-RHO por 3RHO', () => {
    const a = prod('Amortecedor', '', { referencias: [{ marca_id: 'a', marca_nome: '3RHO', codigo: '44000' }] });
    const b = prod('Amortecedor', '', { referencias: [{ marca_id: 'b', marca_nome: '3-RHO', codigo: '44000' }] });
    for (const produtos of [[a], [b], [a, b], [b, a]]) {
      const vocabulario = vocabularioDe(produtos);
      for (const [nome, alvo] of [['3RHO', a], ['3-RHO', b]] as const) {
        for (const q of [nome + ' 44000', 'Amortecedor ' + nome + ' 44000', '44000 ' + nome + ' Amortecedor']) {
          const filtros = interpretarConsulta(q, vocabulario);
          const vitrine = buscarProdutos({ ...base, produtos, filtros });
          const seletor = buscarComTotal({ ...base, produtos, vocabulario, parametros: contexto.parametros, q, limite: 20 });
          const ids = produtos.includes(alvo) ? [alvo.id] : [];
          expect(vitrine.items.map((p) => p.id)).toEqual(ids);
          expect(seletor.itens.map((p) => p.produto_id)).toEqual(ids);
        }
      }
    }
  });

  it('RN-CAT-09: duas divisões possíveis da frase não escolhem um produto pela ordem de cadastro', () => {
    const a = prod('A', '', { referencias: [{ marca_id: 'a', marca_nome: 'F123', codigo: 'B456' }] });
    const b = prod('B', '', { referencias: [{ marca_id: 'b', marca_nome: 'B456', codigo: 'F123' }] });
    const produtos = [a, b];
    const vocabulario = vocabularioDe(produtos);
    const q = 'F123 B456';
    const filtros = interpretarConsulta(q, vocabulario);
    expect(buscarProdutos({ ...base, produtos, filtros }).items).toEqual([]);
    expect(buscarComTotal({ ...base, produtos, vocabulario, parametros: contexto.parametros, q, limite: 20 }).itens).toEqual([]);
  });

  it('RN-CAT-09: Original 46450678 é um par exato, o EAN cadastrado vence só no código avulso', () => {
    const codigo = '46450678';
    const ref = { marca_id: 'm', marca_nome: 'Original', codigo };
    const alvo = prod('Original', '', { referencias: [ref] });
    const ean = prod('Outro', '', { ean: codigo });
    for (const produtos of [[alvo], [alvo, ean]]) {
      const vocabulario = vocabularioDe(produtos);
      for (const q of [codigo, 'Original ' + codigo, codigo + ' Original']) {
        const filtros = interpretarConsulta(q, vocabulario);
        const pre = candidatosDaBusca({ ...base, produtos, filtros, minimo: 0 })!;
        const vitrine = buscarProdutos({ ...base, produtos, filtros });
        const seletor = buscarComTotal({ ...base, produtos: pre.produtos, vocabulario, parametros: contexto.parametros, q, limite: 20 });
        const esperado = q === codigo && produtos.includes(ean) ? ean : alvo;
        expect(vitrine.items.map((p) => p.id)).toEqual([esperado.id]);
        expect(seletor.itens.map((p) => p.produto_id)).toEqual([esperado.id]);
        if (esperado === alvo) expect(seletor.itens[0]?.equivale_a).toMatchObject(ref);
      }
    }
    const semMarca = prod('Peça avulsa', '', { referencias: [{ marca_id: null, marca_nome: '', codigo }] });
    const itens = buscarComTotal({ ...base, produtos: [semMarca], parametros: contexto.parametros, q: codigo, limite: 20 }).itens;
    expect(itens).toMatchObject([{ produto_id: semMarca.id, equivale_a: { marca_id: null, marca_nome: '', codigo } }]);
  });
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
