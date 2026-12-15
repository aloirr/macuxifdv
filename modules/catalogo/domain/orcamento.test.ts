import { describe, expect, it } from 'vitest';
import { criarPesquisaOrcamento } from './orcamento';
import { PARAMETROS_PADRAO } from './parametros';
import { construirIndiceVeiculos } from './veiculo-indice';
import { veiculosDe } from './veiculos';
import type { ProdutoCatalogo } from './vitrine';

const gol = { modelo: 'Gol', montadora: 'VW', ano: 2015, motor: '1,6', versao: 'G6' };
const peca = (id: string, extra: Partial<ProdutoCatalogo> = {}): ProdutoCatalogo => ({
  id, sku: 'AM-' + id, ean: null, nome: 'Amortecedor dianteiro', marca: 'Cofap',
  categoria: 'Suspensão', unidade: 'UN', ativo: true, atributos: [], thumbnail_url: null,
  campanha: false, vendas: 0, aplicacao: 'Volkswagen Gol G6 1.6 2013 a 2017', ...extra,
});
const produtos = [
  peca('1', { sku: '00-01', ean: '7891234567895', external_id: 'ERP/009', descricao: 'Pressurizado a gás',
    referencias: [{ marca_id: 'm', marca_nome: 'Outra', codigo: 'CB / 3401' }] }),
  peca('2', { aplicacao: 'VW Gol G6 1.0 2015 • VW Gol G5 1.6 2014' }),
  peca('3', { nome: 'Vela de ignição', marca: 'NGK' }),
  peca('4', { nome: 'Disco de freio', aplicacao: 'Hyundai HB20 1.6 2014 a 2016' }),
  peca('5', { ativo: false, nome: 'Filtro' }),
  peca('6', { aplicacao: null, nome: 'Chave' }),
];
function pesquisa(lista: ProdutoCatalogo[] = produtos) {
  return criarPesquisaOrcamento({
    produtos: lista, anoAtual: 2026,
    contexto: { perfil: 'vendedor', parametros: PARAMETROS_PADRAO, agora: '2026-01-01T00:00:00Z' },
    sinonimos: [{ term: 'amortecedor', synonyms: ['amorteça'] }, { term: 'extinto', synonyms: ['vela'], active: false }],
    indiceVeiculos: construirIndiceVeiculos(lista, { veiculos: veiculosDe(lista), anoAtual: 2026 }),
  });
}

describe('Orçamento IA usa o catálogo do vendedor', () => {
  it.each([['00.01', 'sku'], ['7891234567895', 'ean'], ['erp-009', 'erp'], ['cb 34.01', 'referencia']])(
    '%s só casa pelo código inteiro',
    (consulta, origem) => {
      const r = pesquisa().pesquisar({ consulta });
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ origem, produto: { id: '1' }, conferir: false });
    },
  );
  it('preserva zeros, não amplia código ausente e não duplica SKU igual ao EAN', () => {
    const b = pesquisa();
    expect(b.pesquisar({ consulta: 'amortecedor', codigo: '1' })).toEqual([]);
    expect(b.pesquisar({ consulta: 'CB-34', codigo: 'CB-34' })).toEqual([]);
    expect(pesquisa([peca('7', { sku: '0012', ean: '0012' })]).pesquisar({ consulta: '0012' })).toHaveLength(1);
  });
  it('não mistura ano, motor e geração de trechos diferentes nem inclui o universal', () => {
    const b = pesquisa();
    const r = b.pesquisar({ consulta: 'amortecedores dianteiros', veiculo: gol });
    expect(r.map((x) => x.produto.id)).toEqual(['1']);
    expect(r[0]!.conferir).toBe(false);
    expect(r[0]!.motivo).toContain('2013 a 2017');
    expect(b.pesquisar({ consulta: 'AM-2', veiculo: gol })).toEqual([]);
    expect(b.pesquisar({ consulta: 'AM-6', veiculo: gol })).toEqual([]);
    expect(b.pesquisar({ consulta: '00-01', veiculo: { ...gol, ano: 2018 } })).toEqual([]);
    expect(b.pesquisar({ consulta: 'AM-5' })).toEqual([]);
  });
  it('reconhece modelo alfanumérico explicitamente ligado à montadora', () => {
    expect(pesquisa().pesquisar({ consulta: 'disco', veiculo: { ...gol, modelo: 'HB20', montadora: 'Hyundai', versao: null } })[0]?.produto.id).toBe('4');
  });
  it('distingue HB20, HB20S e HB20X', () => {
    const b = pesquisa(['HB20', 'HB20S', 'HB20X'].map((nome) => peca(nome, { aplicacao: 'Hyundai ' + nome + ' 1,6 2015' })));
    for (const modelo of ['HB20', 'HB20S', 'HB20X']) {
      const veiculo = { ...gol, modelo, montadora: 'Hyundai', versao: null };
      expect(b.pesquisar({ consulta: 'amortecedor', veiculo }).map((c) => c.produto.id)).toEqual([modelo]);
    }
  });
  it('respeita marca, descrição, acentos e sinônimos ativos', () => {
    const b = pesquisa();
    expect(b.pesquisar({ consulta: 'ignicao', marca: 'ngk' })[0]?.conferir).toBe(false);
    expect(b.pesquisar({ consulta: 'gás pressurizado' })[0]?.produto.id).toBe('1');
    expect(b.pesquisar({ consulta: 'amorteca', veiculo: gol })[0]?.conferir).toBe(false);
    expect(b.pesquisar({ consulta: 'AM-3', marca: 'Cofap' })).toEqual([]);
    expect(b.pesquisar({ consulta: 'extinto' })).toEqual([]);
  });
  it('não aceita um SKU por um EAN nem o contrário, mesmo com código idêntico', () => {
    const b = pesquisa([peca('1', { sku: '7891234567895' }), peca('2', { ean: '7891234567895' })]);
    expect(b.pesquisar({ consulta: '7891234567895' }).map((c) => c.produto.id)).toEqual(['2']);
    expect(b.pesquisar({ consulta: '789 1234 567895' }).map((c) => c.produto.id)).toEqual(['2']);
    expect(b.pesquisar({ consulta: 'amortecedor', codigo: '7891234567895' }).map((c) => c.produto.id)).toEqual(['2']);
    expect(b.pesquisar({ consulta: '7891234567895', tipo_codigo: 'sku' }).map((c) => c.produto.id)).toEqual(['1']);
  });
  it('não aceita a troca de com por sem nem lado oposto', () => {
    const b = pesquisa([peca('a', { nome: 'Pastilha sem sensor', descricao: 'Freio esquerdo' })]);
    expect(b.pesquisar({ consulta: 'pastilha com sensor' }).some((c) => !c.conferir)).toBe(false);
    expect(b.pesquisar({ consulta: 'pastilha sem sensor' })[0]?.conferir).toBe(false);
    expect(b.pesquisar({ consulta: 'pastilha direita', codigo: 'AM-a' })[0]?.conferir).toBe(true);
  });
  it('RN-CAT-08: a presença de uma palavra parcial ou da linha errada não comprova a especificação', () => {
    const b = pesquisa([peca('a', { nome: 'Pastilha com absorvedor', descricao: 'Módulo ABS' }), peca('b', { categoria: 'Freios' })]);
    expect(b.pesquisar({ consulta: 'pastilha com ABS', codigo: 'AM-a' })[0]?.conferir).toBe(true);
    expect(b.pesquisar({ consulta: 'pastilha linha Freios', codigo: 'AM-a' })[0]?.conferir).toBe(true);
  });
  it('não atribui ano e motor do HB20S ao HB20 citado antes da vírgula', () => {
    const b = pesquisa([peca('1', { aplicacao: 'Hyundai HB20 1,0 2014, HB20S 1,6 2015' })]);
    const veiculo = { montadora: 'Hyundai', modelo: 'HB20', motor: '1.6', ano: 2015, versao: null };
    expect(b.pesquisar({ consulta: 'AM-1', veiculo })).toEqual([]);
    expect(b.pesquisar({ consulta: 'AM-1', veiculo: { ...veiculo, modelo: 'HB20S' } })).toHaveLength(1);
  });
  it('considera um único registro de aplicação com montadora, modelo e ano', () => {
    expect(pesquisa([peca('1')]).pesquisar({ consulta: 'amortecedor', veiculo: gol })).toHaveLength(1);
  });
  it.each(['Motor', 'Flex'])('mantém o motor e o ano do Gol após a vírgula em Gol, %s', (termo) => {
    const lista = ['1', '2', '3'].map((id) => peca(id, { aplicacao: `VW Gol, ${termo} 1.6 2015` }));
    const b = pesquisa(lista);
    const v = { ...gol, versao: null };
    expect(b.pesquisar({ consulta: 'amortecedor', veiculo: v })).toHaveLength(3);
    expect(b.pesquisar({ consulta: 'AM-1', veiculo: v })).toHaveLength(1);
  });
  it('não atribui o ano do Polo Highline ao Gol mesmo se for a única aplicação do produto', () => {
    const b = pesquisa([peca('1', { aplicacao: 'VW Gol G5 1,0 2014, Polo Highline 1,6 2015' })]);
    for (const consulta of ['AM-1', 'amortecedor']) {
      expect(b.pesquisar({ consulta, veiculo: { ...gol, versao: 'G5' } })).toEqual([]);
      expect(b.pesquisar({ consulta, veiculo: { ...gol, modelo: 'Polo', versao: null } })[0]?.motivo).toContain('Polo Highline 1,6 2015');
    }
  });
  it.each([
    ['VW Gol G5 1,0 2014', 'Polo G6 1,6 2015', 'Polo'],
    ['VW Gol G5 1.0 2014', 'Gol G6 1.6 2015', 'Gol'],
  ])('RN-CAT-22: separa %s de %s mesmo com um único produto', (primeiro, segundo, modelo) => {
    const b = pesquisa([peca('1', { aplicacao: primeiro + ', ' + segundo })]);
    const g5 = { ...gol, ano: 2014, motor: '1.0', versao: 'G5' };
    const g6 = { ...gol, modelo };
    for (const consulta of ['AM-1', 'amortecedor']) {
      for (const [certo, outro, trecho] of [[g5, g6, primeiro], [g6, g5, segundo]] as const) {
        expect(b.pesquisar({ consulta, veiculo: certo })[0]?.motivo).toContain(trecho);
        expect(b.pesquisar({ consulta, veiculo: { ...certo, ano: outro.ano } })).toEqual([]);
        expect(b.pesquisar({ consulta, veiculo: { ...certo, motor: outro.motor } })).toEqual([]);
        expect(b.pesquisar({ consulta, veiculo: { ...certo, versao: outro.versao } })).toEqual([]);
      }
    }
  });
  it('RN-CAT-22: preserva a vírgula antes do ano e a vírgula decimal', () => {
    const aplicacao = 'VW Gol, 2015 1,6';
    const b = pesquisa([peca('1', { aplicacao })]);
    expect(b.pesquisar({ consulta: 'amortecedor', veiculo: { ...gol, versao: null } })[0]?.motivo).toBe(aplicacao);
  });
  it('RN-CAT-09: marca de referência exige o par mesmo sem tipo explícito ou com SKU idêntico', () => {
    const ref = { marca_id: 'm', marca_nome: 'MAHLE', codigo: '33000' };
    const b = pesquisa([peca('1', { sku: '33000', referencias: [ref] }), peca('2', { sku: '33000' })]);
    const pedido = { consulta: 'amortecedor', marca_referencia: 'mahle' };
    expect(b.pesquisar({ ...pedido, codigo: '33000' }).map((r) => [r.produto.id, r.origem])).toEqual([['1', 'referencia']]);
    expect(b.pesquisar(pedido)).toEqual([]);
    expect(b.pesquisar({ ...pedido, codigo: '33000', tipo_codigo: 'sku' })).toEqual([]);
    expect(b.pesquisar({ ...pedido, consulta: 'amortecedor mahle 33001', codigo: '33000' })).toEqual([]);
  });
  it('a vírgula não mistura aplicações nem divide a cilindrada', () => {
    const aplicacao = 'VW Gol G5 1,0 2013 a 2014, Gol G6 1,6 2015 a 2016';
    const b = pesquisa(['1', '2', '3'].map((id) => peca(id, { aplicacao })));
    expect(b.pesquisar({ consulta: 'AM-1', veiculo: { ...gol, versao: 'G5' } })).toEqual([]);
    expect(b.pesquisar({ consulta: 'AM-1', veiculo: gol })[0]?.motivo).toContain('Gol G6 1,6 2015 a 2016');
  });
  it('exige revisão para texto em conflito, aplicação isolada, prefixos e similares', () => {
    const b = pesquisa();
    expect(b.pesquisar({ consulta: 'pastilha', codigo: '00-01' })[0]?.conferir).toBe(true);
    expect(b.pesquisar({ consulta: 'Gol' }).some((x) => !x.conferir)).toBe(false);
    expect(b.pesquisar({ consulta: 'amortec' }).some((x) => !x.conferir)).toBe(false);
    expect(b.similar('3', { consulta: 'vela', veiculo: gol })?.conferir).toBe(true);
    expect(b.similar('2', { consulta: 'vela', veiculo: gol })).toBeNull();
    expect(b.similar('5', { consulta: 'vela' })).toBeNull();
  });
});
