import type { ClienteBanco, ContextoBase, TransacaoTenant } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { CONSULTA_ESTOQUE_FILIAL, CONSULTA_PRECOS_CLIENTE } from '../contracts';
import { construirIndiceVeiculos, definirIndiceVeiculos } from '../domain/veiculo-indice';
import type { ProdutoCatalogo } from '../domain/vitrine';
import { consultarPecas, type PecaSolicitada } from './orcamento';
import type { RepositorioCatalogo } from './repositorio';

const gol = { modelo: 'Gol', montadora: 'VW', ano: 2015, motor: '1.6', versao: 'G6' };
const aplicacao = 'VW Gol G6 1.6 2013 a 2017';
const peca = (id: string, extra: Partial<ProdutoCatalogo> = {}): ProdutoCatalogo => ({
  id, sku: '00-' + id, nome: 'Vela', ean: null, marca: 'NGK', unidade: 'UN', ativo: true,
  aplicacao, campanha: false, categoria: 'Ignição', thumbnail_url: null, vendas: 0, atributos: [], ...extra,
});
function base(op: { lista?: ProdutoCatalogo[]; filial?: string; visivel?: boolean; semTabela?: boolean;
  atuais?: ProdutoCatalogo[]; semPreco?: string[]; semSaldo?: string[]; inativos?: string[]; trocou?: boolean; perfil?: string } = {}) {
  const lista = op.lista ?? [
    peca('1', { caixa_master_unidade: 'CX', caixa_master_quantidade: 10 }),
    peca('2', { marca: 'Bosch' }), peca('3', { aplicacao: 'VW Gol G5 1.0 2015' }), peca('4', { nome: 'Filtro' }),
  ];
  definirIndiceVeiculos(lista, construirIndiceVeiculos(lista, { veiculos: new Set(['gol']), anoAtual: 2026 }));
  const cliente = { id: 'cliente', filial_id: 'A', tabela_preco_id: op.semTabela ? null : 't' };
  const ctx = { usuario: { perfil: op.perfil ?? 'vendedor', tenant_id: 'teste' }, fuso: () => 'America/Manaus',
    parametros: () => ({ estoque_mostrar_quantidade: op.visivel ?? true }), agora: () => new Date('2026-01-10T01:20:00Z') } as unknown as ContextoBase;
  const repo = {
    filialDoCliente: async () => 'A',
    filiaisDeVenda: async () => ({ filiaisVenda: [op.filial ?? 'A'], filialCadastro: 'A', semFilial: false }),
    produtosEmCache: async () => lista, sinonimos: async () => [],
    produtosAtuais: async (ids: string[]) => (op.atuais ?? lista).filter((p) => ids.includes(p.id)),
    ativosNoCore: async (ids: string[]) => new Set(ids.filter((id) => !op.inativos?.includes(id))),
  } as unknown as RepositorioCatalogo;
  const precos: string[][] = [];
  const saldos: string[][] = [];
  const tx = { async consultar(c: unknown, e: { produto_ids: string[]; filial_id?: string; cliente_id?: string }) {
    if (c === CONSULTA_PRECOS_CLIENTE) {
      expect(e.cliente_id).toBe(cliente.id);
      precos.push(e.produto_ids);
      return { tabela_preco_id: op.trocou ? 'outra' : 't', itens: e.produto_ids.map((id) => ({
        produto_id: id, preco_cents: op.semPreco?.includes(id) ? null : 1000 + Number(id),
        embalagens: [{ unidade: 'CX', preco_cents: 9000 }],
      })) };
    }
    if (c === CONSULTA_ESTOQUE_FILIAL) {
      expect(e.filial_id).toBe('A');
      saldos.push(e.produto_ids);
      return { itens: e.produto_ids.map((id) => ({ produto_id: id, quantidade_base: op.semSaldo?.includes(id) ? 0 : 20 })) };
    }
    throw new Error('Consulta inesperada');
  } } as unknown as TransacaoTenant;
  const db = { query: async (sql: string) => ({ rows: sql.includes('produto_relacao')
    ? [{ produto_id: '1', relacionado_id: '4' }]
    : ['1', '2', '2', '3'].map((id) => ({ produto_id: '1', similar_produto_id: id })) }) } as unknown as ClienteBanco;
  return { precos, saldos, pedir: (pecas: PecaSolicitada[], hist: string[] = []) => consultarPecas(ctx, db, tx, cliente, pecas, hist, repo,
    (p, u, n) => u === 'UN' ? { precoEmbalagemCents: p.preco_unitario_cents, quantidadeBase: n } :
      u === p.caixa_master_unidade ? { precoEmbalagemCents: 9000, quantidadeBase: n * 10 } : null) };
}

describe('Orçamento IA na tabela do cliente', () => {
  it('faz uma leitura de preço e saldo para a lista inteira, sem repetir IDs e sem custo', async () => {
    const b = base();
    const [a, c] = await b.pedir([{ consulta: '00-1' }, { consulta: 'vela', veiculo: gol, marca: 'NGK' }]);
    expect(b.precos).toEqual([['1']]);
    expect(b.saldos).toEqual([['1']]);
    expect(a!.situacao).toBe('confirmada');
    expect(c!.produtos[0]).toMatchObject({ sku: '00-1', preco_unitario_cents: 1001, preco_caixa_master_cents: 9000 });
    expect(Object.keys(a!.produtos[0]!)).not.toContain('custo_cents');
  });
  it('não descarta o fim do pedido como se fosse uma marca cadastrada', async () => {
    const b = base();
    const [r] = await b.pedir([{ consulta: 'vela', preferidas: ['NGK', 'filtro'] }]);
    expect(r?.situacao).toBe('ausente');
    expect(b.precos).toHaveLength(0);
  });
  it('não devolve o SKU se o ano de aplicação, a caixa ou a referência mudou durante a consulta', async () => {
    const antes = peca('1', { caixa_master_unidade: 'CX', caixa_master_quantidade: 12 });
    for (const mudanca of [{ aplicacao: 'Outro 2025' }, { caixa_master_quantidade: 24 }, { sku: 'novo' },
      { referencias: [{ marca_id: 'm', marca_nome: 'Mahle', codigo: 'novo' }] }]) {
      const b = base({ lista: [antes], atuais: [{ ...antes, ...mudanca }] });
      await expect(b.pedir([{ consulta: '00-1' }])).rejects.toMatchObject({ codigo: 'CATALOGO_ALTERADO' });
    }
  });
  it('duas peças aptas continuam pendentes com limite 1, mesmo com marca preferida e histórico', async () => {
    const b = base();
    const [r, s] = await b.pedir([{ consulta: 'vela', veiculo: gol, limite: 1, preferidas: ['bosch'] },
      { consulta: 'vela', veiculo: gol, limite: 1 }], ['1']);
    expect(r!.situacao).toBe('conferir');
    expect(r!.produtos[0]!.product_id).toBe('2');
    expect(s!.produtos[0]!.product_id).toBe('1');
    expect(s!.situacao).toBe('conferir');
  });
  it('RN-CAT-08: preferência, limite e preço não autorizam trocar o SKU literal por outra grafia', async () => {
    const lista = [peca('1', { sku: 'PAF.2208' }), peca('2', { sku: 'PAF2208', marca: 'Outra' })];
    const pedido = { consulta: 'PAF2208', limite: 1, preferidas: ['NGK'] };
    const [r] = await base({ lista }).pedir([pedido], ['1']);
    expect(r).toMatchObject({ situacao: 'conferir', produtos: [{ sku: 'PAF2208' }] });
    const [s] = await base({ lista, semPreco: ['2'] }).pedir([pedido]);
    expect(s).toMatchObject({ situacao: 'conferir', produtos: [{ sku: 'PAF.2208' }] });
  });
  it('RN-CAT-09: código de referência com dígito verificador de EAN exige conferência sem marca ou tipo', async () => {
    const codigo = '46450678';
    const lista = [peca('1', { referencias: [{ marca_id: 'm', marca_nome: 'Original', codigo }] })];
    const [avulsa, ean, referencia, inferida] = await base({ lista }).pedir([
      { consulta: codigo }, { consulta: codigo, codigo, tipo_codigo: 'ean' }, { consulta: codigo, codigo, tipo_codigo: 'referencia' }, { consulta: codigo, codigo },
    ]);
    expect(avulsa).toMatchObject({ situacao: 'conferir', produtos: [{ origem: 'referencia', product_id: '1' }] });
    expect(inferida).toMatchObject({ situacao: 'conferir', produtos: [{ origem: 'referencia', product_id: '1' }] });
    expect(ean).toMatchObject({ situacao: 'ausente', produtos: [] });
    expect(referencia).toMatchObject({ situacao: 'confirmada', produtos: [{ origem: 'referencia', product_id: '1' }] });
  });
  it('RN-CAT-08/09: a falta de preço no SKU não confirma o produto que usa o mesmo código como referência', async () => {
    const ref = { marca_id: 'm', marca_nome: 'Outra', codigo: 'PAF2208' };
    const lista = [peca('1', { referencias: [ref] }), peca('2', { sku: 'PAF-2208' })];
    const pedido = { consulta: 'PAF-2208', codigo: 'PAF-2208' };
    const [todos] = await base({ lista }).pedir([pedido]);
    expect(todos).toMatchObject({ situacao: 'conferir', produtos: [{ product_id: '2' }, { product_id: '1' }] });
    const [unica, sku, explicita, par] = await base({ lista, semPreco: ['2'] }).pedir([
      pedido, { ...pedido, tipo_codigo: 'sku' }, { ...pedido, tipo_codigo: 'referencia' }, { consulta: 'Outra PAF2208' },
    ]);
    expect(unica).toMatchObject({ situacao: 'conferir', produtos: [{ product_id: '1' }] });
    expect(sku?.situacao).toBe('ausente');
    expect(explicita).toMatchObject({ situacao: 'confirmada', produtos: [{ product_id: '1' }] });
    expect(par).toMatchObject({ produtos: [{ product_id: '1' }] });
  });
  it('não confirma produto conflitante ou inativo, nem tenta outro SKU', async () => {
    const b = base({ inativos: ['1'] });
    const r = await b.pedir([{ consulta: '00-1' }, { consulta: '00-3', veiculo: gol }]);
    expect(r.map((x) => x.situacao)).toEqual(['ausente', 'ausente']);
    expect(b.precos).toEqual([]);
  });
  it('filial indevida, perfil sem acesso, cliente sem tabela ou tabela trocada não expõem dados', async () => {
    for (const op of [{ filial: 'B' }, { semTabela: true }, { trocou: true }, { perfil: 'promotor' }]) {
      const b = base(op);
      const [r] = await b.pedir([{ consulta: '00-1' }]);
      expect(r!.produtos).toEqual([]);
      expect(b.saldos).toEqual([]);
    }
  });
  it('filtra a quantidade de caixas na filial mesmo quando o perfil só vê disponibilidade', async () => {
    const b = base({ visivel: false });
    const r = await b.pedir([2, 3].map((quantidade) => ({ consulta: '00-1', somente_com_estoque: true, unidade: 'CX', quantidade })));
    expect(r[0]!.produtos[0]!.estoque_disponivel_base).toBeNull();
    expect(r[0]!.produtos[0]!.saldo_interno).toBe(20);
    expect(JSON.stringify(r)).not.toContain('saldo_interno');
    expect(r[1]!.produtos).toEqual([]);
  });
  it('compara apenas os preços reais e não soma as opções', async () => {
    const [r] = await base({ lista: [7, 4, 3, 2, 9].map((n) => peca(String(n))) }).pedir([{ consulta: 'vela', comparar_precos: true }]);
    expect(r!.situacao).toBe('conferir');
    expect(r!.produtos.map((o) => o.preco_unitario_cents)).toEqual([1002, 1004, 1009]);
  });
  it('só oferece similares e complementares vinculados, compatíveis e disponíveis', async () => {
    const [r] = await base().pedir([{ consulta: '00-1', veiculo: gol, equivalentes: true, complementares: true }]);
    expect(r!.produtos.map((x) => x.product_id)).toEqual(['1']);
    expect(r!.alternativas.map((x) => x.product_id)).toEqual(['2', '4']);
    const [s] = await base({ semPreco: ['2'], semSaldo: ['4'] }).pedir([{ consulta: '00-1', veiculo: gol, equivalentes: true, complementares: true }]);
    expect(s!.alternativas).toHaveLength(0);
  });
  it('conserva as preferências em toda a base e verifica ambiguidades mesmo com limite um', async () => {
    const lista = Array.from({ length: 1001 }, (_, i) => peca(String(i + 1), { marca: i === 1000 ? 'Cofap' : 'Outra' }));
    const [a] = await base({ lista }).pedir([{ consulta: 'vela', limite: 1, preferidas: ['Cofap'] }]);
    expect(a!.situacao).toBe('conferir');
    expect(a!.produtos[0]!.product_id).toBe('1001');
    const [b] = await base({ lista }).pedir([{ consulta: 'vela', limite: 2, comparar_precos: true }]);
    expect(b!.produtos.map((x) => x.product_id)).toEqual(['1', '1001']);
    const [c] = await base({ lista, semSaldo: lista.slice(0, -1).map((p) => p.id) }).pedir([{ consulta: 'vela', somente_com_estoque: true }]);
    expect(c!.situacao).toBe('confirmada');
    expect(c!.produtos[0]!.product_id).toBe('1001');
  });
  it('procura além dos primeiros 500 sem preço e respeita os tetos das consultas', async () => {
    const lista = Array.from({ length: 612 }, (_, i) => peca(String(i + 1)));
    const b = base({ lista, semPreco: lista.slice(0, -1).map((p) => p.id) });
    const [r] = await b.pedir([{ consulta: 'vela', limite: 1 }]);
    expect(r!.produtos[0]!.product_id).toBe('612');
    expect(b.precos.map((x) => x.length)).toEqual([500, 112]);
    expect(b.saldos).toEqual([['612']]);
    const todos = base({ lista });
    await todos.pedir([{ consulta: 'vela' }]);
    expect(todos.precos).toHaveLength(1);
    expect(Math.max(...todos.saldos.map((x) => x.length))).toBeLessThanOrEqual(200);
  });
});
