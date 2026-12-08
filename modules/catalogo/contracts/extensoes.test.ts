import { describe, expect, it, vi } from 'vitest';
import { acoesDaTela, executarAcaoProduto, propsDaFolhaAcaoProduto, resolverAcaoProduto, type AcaoProduto } from './index';

const base = { rotulo: 'x', testID: 't', abrir: () => undefined };
const acoes: { id: string; payload: AcaoProduto }[] = [
  { id: 'ambas', payload: base },
  { id: 'so-pedido', payload: { ...base, onde: 'pedido' } },
  { id: 'so-consulta', payload: { ...base, onde: 'consulta' } },
];

const ctx = { produtoId: 'p', sku: 's', nomeProduto: 'n', clienteId: null, vendavel: true };

describe('RF-CAT-04: executarAcaoProduto avisa o texto devolvido pela ação', () => {
  it('RF-CAT-04: texto síncrono vira aviso', async () => {
    const av: string[] = [];
    await executarAcaoProduto({ abrir: () => 'Adicionado ao pedido' }, ctx, (t) => av.push(t));
    expect(av).toEqual(['Adicionado ao pedido']);
  });
  it('RF-CAT-04: texto de Promise resolvida vira aviso', async () => {
    const av: string[] = [];
    await executarAcaoProduto({ abrir: async () => 'Volte ao pedido' }, ctx, (t) => av.push(t));
    expect(av).toEqual(['Volte ao pedido']);
  });
  it('RF-CAT-04: void, vazio, ausente ou Promise<void> não avisam', async () => {
    const av: string[] = [];
    await executarAcaoProduto({ abrir: () => undefined }, ctx, (t) => av.push(t));
    await executarAcaoProduto({ abrir: async () => undefined }, ctx, (t) => av.push(t));
    await executarAcaoProduto({ abrir: () => ' ' }, ctx, (t) => av.push(t));
    await executarAcaoProduto({}, ctx, (t) => av.push(t));
    expect(av).toEqual([]);
  });
});

describe('extensão produto.acoes: onde a ação aparece (RF-CAT-04)', () => {
  it('RF-CAT-04: dentro do pedido, só as de pedido e as sem "onde"', () => {
    expect(acoesDaTela(acoes, true).map((a) => a.id)).toEqual(['ambas', 'so-pedido']);
  });
  it('RF-CAT-04: na consulta, só as de consulta e as sem "onde"', () => {
    expect(acoesDaTela(acoes, false).map((a) => a.id)).toEqual(['ambas', 'so-consulta']);
  });
  it('RF-CAT-04: lista vazia dá vazio e a entrada não é alterada', () => {
    expect(acoesDaTela([], true)).toEqual([]);
    const copia = [...acoes];
    acoesDaTela(acoes, true);
    expect(acoes).toEqual(copia);
  });
});

describe('APP-UI-03: folha modal opcional em produto.acoes', () => {
  it('resolve para folha quando AcaoProduto declara Folha e para abrir quando não declara', () => {
    const FolhaFake = () => null;
    const comFolha: AcaoProduto<typeof FolhaFake> = { rotulo: 'Adicionar ao orçamento', testID: 'produto-adicionar-orcamento', Folha: FolhaFake, abrir: vi.fn() };
    const semFolha: AcaoProduto = { rotulo: 'Adicionar', testID: 'produto-adicionar-pedido', abrir: () => 'Adicionado' };

    expect(resolverAcaoProduto(comFolha, ctx)).toEqual({ tipo: 'folha', Folha: FolhaFake, ctx });
    expect(resolverAcaoProduto(semFolha, ctx)).toEqual({ tipo: 'abrir', acao: semFolha, ctx });
  });

  it('monta PropsFolhaAcaoProduto preservando produto, cliente, contexto e callbacks', () => {
    const aoFechar = vi.fn();
    const aoConcluir = vi.fn();
    const ctxComCliente = { ...ctx, produtoId: 'prod-1', nomeProduto: 'Pastilha dianteira', clienteId: 'cli-9' };
    const props = propsDaFolhaAcaoProduto(ctxComCliente, aoFechar, aoConcluir);

    expect(props).toEqual({
      produtoId: 'prod-1',
      produtoNome: 'Pastilha dianteira',
      clienteId: 'cli-9',
      contexto: ctxComCliente,
      aoFechar,
      aoConcluir,
    });
  });
});

