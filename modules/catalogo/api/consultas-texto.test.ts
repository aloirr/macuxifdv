/**
 * RN-CAT-06, RN-CAT-09, RN-CAT-19 e RN-CAT-22: `catalogo.busca_produtos@1` e `catalogo.veiculos@1` na API (código do concorrente,
 * escopo de `cliente_id`, fallback para `catalogo.*` + `core.cadastro_resumo@1` quando `produto_busca` está vazia e memória por
 * tenant/versão). Banco falso por SQL; o ponta a ponta com Postgres é do agente testes.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { aplicacaoEfetiva, consultaBuscaProdutos, consultaTextosProduto, consultaVeiculos, esquecerMemoriaConsultasTexto, idsFaltantesParaCore } from './consultas-texto';
import { fonteDoProduto, nomesDeVeiculo } from '../domain/veiculos';

const PROD = '00000000-0000-4000-8000-000000000001';
const PROD2 = '00000000-0000-4000-8000-000000000003';
const PROD_INATIVO = '00000000-0000-4000-8000-000000000004';
const MARCA = '00000000-0000-4000-8000-000000000002';
const CLIENTE = '00000000-0000-4000-8000-00000000c101';
const TABELA = '00000000-0000-4000-8000-000000007ab1';
const FILIAL = '00000000-0000-4000-8000-00000000f101';
const ALVO = { produto_id: '00000000-0000-4000-8000-000000000199', sku: 'B1', ean: null, nome: 'Correia', marca: null, categoria: null, atributos: null, aplicacao: 'Palios 1.0', ativo: true };
const linha = { produto_id: PROD, sku: 'FO-100', ean: null, nome: 'Filtro de óleo', marca: 'Tecfil', categoria: 'Filtros', atributos: null, aplicacao: 'Gol 1.0', ativo: true };

function contexto(o: { referencias?: unknown[]; marcas?: unknown[] } = {}) {
  const consultas: string[] = [];
  const db = {
    query: async (sql: string) => {
      consultas.push(sql);
      if (/produto_busca/.test(sql)) return { rows: [linha] };
      if (/produto_referencia/.test(sql)) return { rows: o.referencias ?? [{ produto_id: PROD, marca_id: MARCA, marca_nome: 'Mann', codigo: 'W 712/75' }] };
      if (/marca_concorrente/.test(sql)) return { rows: o.marcas ?? [] };
      return { rows: [] };
    },
  };
  return { consultas, ctx: { db, parametros: () => ({}), agora: () => new Date('2026-11-10T13:00:00Z'), fuso: () => 'America/Manaus' } };
}
const impl = consultaBuscaProdutos as unknown as { executar: (e: unknown, c: unknown) => Promise<{ itens: Array<{ produto_id: string; equivale_a: { marca_nome: string; codigo: string } | null }> }> };
const implVeiculos = consultaVeiculos as unknown as { executar: (e: unknown, c: unknown) => Promise<{ disponivel: boolean; opcoes: Array<{ valor: string }> }> };

describe('RN-CAT-09 e RN-CAT-19: busca_produtos na API (código do concorrente e base de veículos)', () => {
  beforeEach(() => {
    esquecerMemoriaConsultasTexto();
  });

  it('RN-CAT-22: funções puras aplicacaoEfetiva e idsFaltantesParaCore preservam precedência do conteúdo vivo e deduplicam faltantes', () => {
    expect(aplicacaoEfetiva(PROD, 'VW Gol 2018', 'Antiga')).toBe('VW Gol 2018');
    expect(aplicacaoEfetiva(PROD, null, 'Antiga')).toBeNull();
    expect(aplicacaoEfetiva(null, null, 'Da busca')).toBe('Da busca');
    expect(idsFaltantesParaCore([PROD, PROD2, PROD2, '', PROD_INATIVO], new Set([PROD]))).toEqual([PROD2, PROD_INATIVO]);
  });

  it('RN-CAT-09: "w71275" acha o produto pela referência "Mann W 712/75" e devolve o Equivale a', async () => {
    const r = await impl.executar({ q: 'w71275', limite: 100 }, contexto().ctx);
    expect(r.itens.map((i) => i.produto_id)).toEqual([PROD]);
    expect(r.itens[0]!.equivale_a).toMatchObject({ marca_nome: 'Mann', codigo: 'W 712/75' });
  });

  it('RN-CAT-09: a consulta pelo código avulso mostra apenas o código destacado', async () => {
    const { ctx } = contexto({ referencias: [{ produto_id: PROD, marca_id: null, marca_nome: null, codigo: 'W 712/75' }], marcas: [{ id: MARCA, nome: 'Mann', ativo: true }] });
    const r = await impl.executar({ q: 'w71275', limite: 100, produto_ids: [PROD] }, ctx);
    expect(r.itens).toMatchObject([{ produto_id: PROD, equivale_a: { marca_id: null, marca_nome: '', codigo: 'W 712/75', marcas: [[0, 8]] } }]);
  });

  it('RN-CAT-09: textos_produto lê apenas os IDs pedidos, com códigos avulsos e marcas ativas', async () => {
    const { ctx, consultas } = contexto({
      referencias: [
        { produto_id: PROD, marca_id: null, marca_nome: null, codigo: 'A1' },
        { produto_id: PROD, marca_id: MARCA, marca_nome: 'Antiga', codigo: 'A1' },
        { produto_id: PROD, marca_id: PROD2, marca_nome: 'Inativa', codigo: 'B2' },
      ],
      marcas: [{ id: MARCA, nome: 'Mann', ativo: true }, { id: PROD2, nome: 'Inativa', ativo: false }],
    });
    const r = await consultaTextosProduto.executar({ produto_ids: [PROD] }, ctx as never);
    expect(r.itens).toEqual([{ produto_id: PROD, aplicacao: null, referencias: [
      { marca_id: null, marca_nome: '', codigo: 'A1' }, { marca_id: MARCA, marca_nome: 'Mann', codigo: 'A1' },
    ] }]);
    expect(consultas.some((s) => /from catalogo\.produto_referencia .*any\(\$1::uuid\[\]\)/.test(s))).toBe(true);
  });

  it('RN-CAT-09: o nome vem do cadastro de marcas concorrentes quando a marca existe; marca inativa esconde a referência', async () => {
    const ativa = await impl.executar({ q: 'w71275', limite: 100 }, contexto({ marcas: [{ id: MARCA, nome: 'Mann-Filter', ativo: true }] }).ctx);
    expect(ativa.itens[0]!.equivale_a).toMatchObject({ marca_nome: 'Mann-Filter' });
    const inativa = await impl.executar({ q: 'w71275', limite: 100 }, contexto({ marcas: [{ id: MARCA, nome: 'Mann-Filter', ativo: false }] }).ctx);
    expect(inativa.itens).toEqual([]);
  });

  it('RN-CAT-09: com produto_ids a leitura das referências é restrita a eles (não varre o cadastro todo)', async () => {
    const { ctx, consultas } = contexto();
    await impl.executar({ q: 'filtro', limite: 10, produto_ids: [PROD] }, ctx);
    expect(consultas.filter((s) => /produto_referencia/.test(s)).every((s) => /any\(\$1::uuid\[\]\)/.test(s))).toBe(true);
  });

  it('RN-CAT-19: com produto_ids o nome de veículo vem da base ativa inteira ("palio" não traz "Palios"), com memória por tenant e versão', async () => {
    const base = ['1', '2', '3'].map((n) => ({ produto_id: `00000000-0000-4000-8000-00000000010${n}`, sku: `A${n}`, ean: null, nome: `Filtro ${n}`, marca: null, categoria: null, atributos: null, aplicacao: 'Palio 1.0', ativo: true }));
    const consultas: string[] = [];
    const db = {
      query: async (sql: string) => {
        consultas.push(sql);
        if (/count\(\*\)/.test(sql)) return { rows: [{ n: '4', ate: '2026-11-01' }] };
        if (/select b\.nome, b\.aplicacao/.test(sql)) return { rows: [...base, ALVO] };
        if (/produto_busca/.test(sql)) return { rows: [ALVO] };
        return { rows: [] };
      },
    };
    const ctx = { db, usuario: { tenant_id: 'tenant-cat-18' }, parametros: () => ({}), agora: () => new Date('2026-11-10T13:00:00Z'), fuso: () => 'America/Manaus' };
    const r = await impl.executar({ q: 'palio', limite: 10, produto_ids: [ALVO.produto_id] }, ctx);
    expect(r.itens).toEqual([]);
    await impl.executar({ q: 'palio', limite: 10, produto_ids: [ALVO.produto_id] }, ctx);
    expect(consultas.filter((s) => /select b\.nome, b\.aplicacao/.test(s))).toHaveLength(1);
  });

  it.each([
    { caso: 'com produto_ids', produto_ids: [ALVO.produto_id] },
    { caso: 'sem produto_ids', produto_ids: undefined },
  ])('RN-CAT-19: $caso a API conta nome + descrição + aplicação na base de veículos, no mesmo conjunto do domínio', async ({ caso, produto_ids }) => {
    const linhas = ['1', '2', '3'].map((n) => ({ nome: `Filtro ${n}`, aplicacao: 'Palio 1.0', descricao: n === '1' ? 'Serve no Palio' : null }));
    const consultas: string[] = [];
    const db = {
      query: async (sql: string) => {
        consultas.push(sql);
        if (/count\(\*\)/.test(sql)) return { rows: [{ n: '4', ate: `2026-11-02-${caso}` }] };
        if (/select b\.nome, b\.aplicacao, c\.descricao/.test(sql)) return { rows: linhas };
        if (/produto_busca/.test(sql)) return { rows: [ALVO] };
        return { rows: [] };
      },
    };
    const ctx = { db, usuario: { tenant_id: `tenant-cat-18-${caso}` }, parametros: () => ({}), agora: () => new Date('2026-11-10T13:00:00Z'), fuso: () => 'America/Manaus' };
    const r = await impl.executar({ q: 'palio', limite: 10, produto_ids }, ctx);
    const semDescricao = nomesDeVeiculo(linhas.map((l) => fonteDoProduto({ ...l, descricao: null })));
    expect([...nomesDeVeiculo(linhas.map(fonteDoProduto))]).toEqual([]);
    expect(semDescricao.has('palio')).toBe(true);
    expect(consultas.some((q) => /c\.descricao/.test(q))).toBe(true);
    expect(r.itens.map((i) => i.produto_id)).toEqual([ALVO.produto_id]);
  });
});

describe('RN-CAT-06 e RN-CAT-22: escopo de cliente_id e fallback sem produto_busca na API', () => {
  beforeEach(() => {
    esquecerMemoriaConsultasTexto();
  });

  function contextoSemProdutoBusca(o: {
    perfil?: string;
    vendaveis?: string[];
    temTabela?: boolean;
    versaoConteudo?: { cn: string; cate: string };
    conteudos?: Array<{ produto_id: string; aplicacao: string | null; descricao: string | null }>;
    atributos?: Array<{ produto_id: string; nome: string; valor: string }>;
    referencias?: Array<{ produto_id: string; marca_id: string; codigo: string; marca_nome: string | null }>;
    produtosCore?: Array<{ id: string; sku: string; nome: string; unidade: string; ativo: boolean; marca?: string; categoria?: string; ean?: string | null }>;
  } = {}) {
    const consultas: string[] = [];
    // RN-CAT-19: um nome só vira veículo quando aparece na aplicação de pelo menos 3 produtos ativos
    const baseGol = ['a', 'b', 'c'].map((n, i) => ({
      id: `00000000-0000-4000-8000-00000000020${i + 1}`,
      sku: `BG-${i + 1}`,
      nome: `Peça base ${n}`,
      unidade: 'UN',
      ativo: true,
      marca: 'BAP',
      categoria: 'Linha',
      ean: null as string | null,
      aplicacao: 'VW Gol 2019 1.6',
    }));
    const conteudos = [
      ...baseGol.map((g) => ({ produto_id: g.id, aplicacao: g.aplicacao, descricao: null })),
      ...(o.conteudos ?? [{ produto_id: PROD2, aplicacao: 'VW Gol 2018 1.0', descricao: null }]),
    ];
    const produtosCore = [
      ...baseGol,
      ...(o.produtosCore ?? [
        { id: PROD, sku: 'FO-100', nome: 'Filtro de óleo', unidade: 'UN', ativo: true, marca: 'Tecfil', categoria: 'Filtros', ean: null },
        { id: PROD2, sku: 'CX-200', nome: 'Coxim do câmbio', unidade: 'UN', ativo: true, marca: 'BAP', categoria: 'Linha', ean: null },
        { id: PROD_INATIVO, sku: 'IN-300', nome: 'Coxim inativo', unidade: 'UN', ativo: false, marca: 'BAP', categoria: 'Linha', ean: null },
      ]),
    ];
    const vendaveis = o.vendaveis ?? [PROD2];
    const versaoConteudo = o.versaoConteudo ?? { cn: String(conteudos.length), cate: '2026-11-10T10:00:00Z' };
    const db = {
      query: async (sql: string, valores?: unknown[]) => {
        consultas.push(sql);
        if (/from catalogo\.cliente_tabela_preco/.test(sql)) return { rows: o.temTabela === false ? [] : [{ tabela_preco_id: TABELA }] };
        if (/from catalogo\.tabela_preco_item/.test(sql) && !/union/.test(sql)) {
          return { rows: vendaveis.map((produto_id) => ({ produto_id, preco_cents: 1000, vigencia_inicio: null, vigencia_fim: null })) };
        }
        if (/count\(\*\)/.test(sql)) return { rows: [{ n: '0', ate: '', cn: versaoConteudo.cn, cate: versaoConteudo.cate }] };
        if (/produto_busca/.test(sql)) return { rows: [] };
        if (/union/.test(sql)) {
          const ids = new Set<string>([...conteudos.map((c) => c.produto_id), ...vendaveis, ...(o.referencias ?? []).map((r) => r.produto_id), ...(o.atributos ?? []).map((a) => a.produto_id)]);
          return { rows: [...ids].map((produto_id) => ({ produto_id })) };
        }
        if (/from catalogo\.produto_conteudo/.test(sql)) {
          const filtro = Array.isArray(valores?.[0]) ? new Set(valores[0] as string[]) : null;
          return { rows: conteudos.filter((c) => !filtro || filtro.has(c.produto_id)) };
        }
        if (/from catalogo\.produto_atributo/.test(sql)) {
          const filtro = Array.isArray(valores?.[0]) ? new Set(valores[0] as string[]) : null;
          return { rows: (o.atributos ?? []).filter((a) => !filtro || filtro.has(a.produto_id)) };
        }
        if (/from catalogo\.produto_referencia/.test(sql)) {
          const filtro = Array.isArray(valores?.[0]) ? new Set(valores[0] as string[]) : null;
          return { rows: (o.referencias ?? []).filter((r) => !filtro || filtro.has(r.produto_id)) };
        }
        return { rows: [] };
      },
    };
    const consultar = async (def: { nome: string }, entrada: { produto_ids?: string[] }) => {
      if (def.nome === 'core.filiais@1') return { padrao_id: FILIAL, filiais: [], clientes: [] };
      if (def.nome === 'core.cadastro_resumo@1') {
        const pedidos = new Set(entrada.produto_ids ?? []);
        return { clientes: [], usuarios: [], enderecos: [], produtos: produtosCore.filter((p) => pedidos.has(p.id)) };
      }
      throw new Error(`consulta não esperada: ${def.nome}`);
    };
    return {
      consultas,
      conteudos,
      ctx: {
        db,
        consultar,
        usuario: { tenant_id: 'tenant-sem-busca', perfil: o.perfil ?? 'vendedor' },
        parametros: () => ({}),
        agora: () => new Date('2026-11-10T13:00:00Z'),
        fuso: () => 'America/Manaus',
      },
    };
  }

  it('RN-CAT-22: com produto_busca vazia, busca_produtos e veiculos acham produto ativo via catalogo.* + core.cadastro_resumo@1 e ignoram inativo', async () => {
    const { ctx } = contextoSemProdutoBusca({
      conteudos: [
        { produto_id: PROD2, aplicacao: 'VW Gol 2018 1.0', descricao: null },
        { produto_id: PROD_INATIVO, aplicacao: 'VW Gol 2018 1.0', descricao: null },
      ],
      atributos: [{ produto_id: PROD2, nome: 'Posição', valor: 'Traseiro' }],
      referencias: [{ produto_id: PROD2, marca_id: MARCA, codigo: 'CX 9900', marca_nome: 'Axios' }],
    });
    const porVeiculo = await impl.executar({ q: '', veiculo: { montadora: 'Volkswagen', modelo: 'Gol', ano: 2018, motor: null, versao: null }, limite: 100 }, ctx);
    expect(porVeiculo.itens.map((i) => i.produto_id)).toEqual([PROD2]);

    const porReferencia = await impl.executar({ q: 'cx9900', limite: 100 }, ctx);
    expect(porReferencia.itens.map((i) => i.produto_id)).toEqual([PROD2]);
    expect(porReferencia.itens[0]!.equivale_a).toMatchObject({ marca_nome: 'Axios', codigo: 'CX 9900' });

    const porAtributo = await impl.executar({ q: 'traseiro', limite: 100 }, ctx);
    expect(porAtributo.itens.map((i) => i.produto_id)).toEqual([PROD2]);

    const cascata = await implVeiculos.executar({}, ctx);
    expect(cascata.disponivel).toBe(true);
  });

  it('RN-CAT-06: busca_produtos com cliente_id retorna só vendáveis na tabela do cliente; produto_ids prevalece sobre cliente_id', async () => {
    const { ctx, consultas } = contextoSemProdutoBusca({
      vendaveis: [PROD2],
      conteudos: [
        { produto_id: PROD, aplicacao: 'VW Gol 2018 1.0', descricao: null },
        { produto_id: PROD2, aplicacao: 'VW Gol 2018 1.0', descricao: null },
      ],
    });
    const peloCliente = await impl.executar({ q: '', veiculo: { montadora: 'Volkswagen', modelo: 'Gol', ano: 2018, motor: null, versao: null }, cliente_id: CLIENTE, limite: 100 }, ctx);
    expect(peloCliente.itens.map((i) => i.produto_id)).toEqual([PROD2]);
    expect(consultas.filter((s) => /from catalogo\.produto_referencia/.test(s)).every((s) => /any\(\$1::uuid\[\]\)/.test(s))).toBe(true);

    const porIds = await impl.executar({ q: '', veiculo: { montadora: 'Volkswagen', modelo: 'Gol', ano: 2018, motor: null, versao: null }, cliente_id: CLIENTE, produto_ids: [PROD], limite: 100 }, ctx);
    expect(porIds.itens.map((i) => i.produto_id)).toEqual([PROD]);
  });

  it('RN-CAT-05 e RN-CAT-06: cliente sem tabela ativa ou perfil promotor (sem preço) devolvem lista vazia em busca_produtos com cliente_id', async () => {
    const semTabela = await impl.executar({ q: 'coxim', cliente_id: CLIENTE, limite: 100 }, contextoSemProdutoBusca({ temTabela: false }).ctx);
    expect(semTabela.itens).toEqual([]);

    const promotor = await impl.executar({ q: 'coxim', cliente_id: CLIENTE, limite: 100 }, contextoSemProdutoBusca({ perfil: 'promotor' }).ctx);
    expect(promotor.itens).toEqual([]);
  });

  it('RN-CAT-22: mudança em catalogo.produto_conteudo invalida o cache de índice mesmo sem alteração em produto_busca', async () => {
    const versao = { cn: '4', cate: '2026-11-10T10:00:00Z' };
    const { ctx, conteudos } = contextoSemProdutoBusca({
      versaoConteudo: versao,
      conteudos: [{ produto_id: PROD, aplicacao: 'VW Gol 2018 1.0', descricao: null }],
      vendaveis: [PROD, PROD2],
    });
    const gol = { montadora: 'Volkswagen', modelo: 'Gol', ano: 2018, motor: null, versao: null };

    const antes = await impl.executar({ q: '', veiculo: gol, limite: 100 }, ctx);
    expect(antes.itens.map((i) => i.produto_id)).toEqual([PROD]);

    conteudos.push({ produto_id: PROD2, aplicacao: 'VW Gol 2018 1.0', descricao: null });
    versao.cn = '5';
    versao.cate = '2026-11-10T10:05:00Z';

    const depois = await impl.executar({ q: '', veiculo: gol, limite: 100 }, ctx);
    expect(depois.itens.map((i) => i.produto_id)).toEqual([PROD2, PROD]);
  });
});
