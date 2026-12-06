import { describe, expect, it } from 'vitest';
import {
  expandirCategoriasLiberadas,
  filtrarCategoriasPermitidasParaCliente,
  filtrarProdutosPorCategoriasDoCliente,
  produtoPermitidoPorCategorias,
  type NoCategoriaCliente,
} from './categorias-cliente';

const ARVORE: NoCategoriaCliente[] = [
  { id: 'cat-freios', pai_id: null, ativo: true },
  { id: 'cat-pastilhas', pai_id: 'cat-freios', ativo: true },
  { id: 'cat-pastilhas-diant', pai_id: 'cat-pastilhas', ativo: true },
  { id: 'cat-discos', pai_id: 'cat-freios', ativo: true },
  { id: 'cat-freios-inativa', pai_id: 'cat-freios', ativo: false },
  { id: 'cat-filtros', pai_id: null, ativo: true },
  { id: 'cat-filtro-oleo', pai_id: 'cat-filtros', ativo: true },
  { id: 'cat-lub', pai_id: null, ativo: true },
];

describe('RN-CAT-24: restrição e liberação de categorias por cliente', () => {
  it('RN-CAT-24: quando restringirCategorias = false, todas as categorias ativas e produtos ficam liberados', () => {
    const permitidas = filtrarCategoriasPermitidasParaCliente(ARVORE, false, []);
    expect(permitidas.map((n) => n.id)).toEqual([
      'cat-freios',
      'cat-pastilhas',
      'cat-pastilhas-diant',
      'cat-discos',
      'cat-filtros',
      'cat-filtro-oleo',
      'cat-lub',
    ]);

    const produtos = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }];
    const filtrados = filtrarProdutosPorCategoriasDoCliente(produtos, [], ARVORE, false, []);
    expect(filtrados).toEqual(produtos);
    expect(produtoPermitidoPorCategorias([], new Set(), false)).toBe(true);
  });

  it('RN-CAT-24: quando restringirCategorias = true, libera categorias marcadas e todos os seus descendentes ativos', () => {
    const expandidas = expandirCategoriasLiberadas(ARVORE, ['cat-freios']);
    expect([...expandidas].sort()).toEqual([
      'cat-discos',
      'cat-freios',
      'cat-pastilhas',
      'cat-pastilhas-diant',
    ]);
    // Categoria filha inativa fica de fora
    expect(expandidas.has('cat-freios-inativa')).toBe(false);

    const permitidas = filtrarCategoriasPermitidasParaCliente(ARVORE, true, ['cat-freios']);
    expect(permitidas.map((n) => n.id)).toEqual([
      'cat-freios',
      'cat-pastilhas',
      'cat-pastilhas-diant',
      'cat-discos',
    ]);
  });

  it('RN-CAT-24: filtra produtos permitindo apenas aqueles vinculados a categorias liberadas ou descendentes', () => {
    const produtos = [
      { id: 'p-pastilha', sku: 'PAS-1' },
      { id: 'p-oleo', sku: 'FIL-1' },
      { id: 'p-sem-cat', sku: 'SEM-1' },
      { id: 'p-multi', sku: 'MUL-1' },
    ];
    const vinculos = [
      { produto_id: 'p-pastilha', no_id: 'cat-pastilhas-diant' },
      { produto_id: 'p-oleo', no_id: 'cat-filtro-oleo' },
      { produto_id: 'p-multi', no_id: 'cat-lub' },
      { produto_id: 'p-multi', no_id: 'cat-discos' },
    ];

    const liberados = filtrarProdutosPorCategoriasDoCliente(produtos, vinculos, ARVORE, true, ['cat-freios']);
    expect(liberados.map((p) => p.id)).toEqual(['p-pastilha', 'p-multi']);
  });

  it('RN-CAT-24: cliente restrito sem nenhuma categoria liberada não vê categorias nem produtos', () => {
    expect(filtrarCategoriasPermitidasParaCliente(ARVORE, true, [])).toEqual([]);
    expect(
      filtrarProdutosPorCategoriasDoCliente(
        [{ id: 'p1' }],
        [{ produto_id: 'p1', no_id: 'cat-freios' }],
        ARVORE,
        true,
        [],
      ),
    ).toEqual([]);
  });

  it('RN-CAT-24: protege contra ciclos na árvore sem entrar em loop infinito', () => {
    const ciclica: NoCategoriaCliente[] = [
      { id: 'a', pai_id: 'b', ativo: true },
      { id: 'b', pai_id: 'a', ativo: true },
    ];
    const res = expandirCategoriasLiberadas(ciclica, ['a']);
    expect([...res].sort()).toEqual(['a', 'b']);
  });
});
