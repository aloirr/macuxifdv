/**
 * RN-CAT-22 / P4 (desenho `docs/desenho/filtro-veiculo.md` §4.2): a consulta do aparelho e a da API dão o MESMO resultado com veículo:
 * os itens e a ordem de `catalogo.busca_produtos@1`, e a cascata de `catalogo.veiculos@1`.
 * O aparelho lê as linhas locais; a API, o banco falso por SQL. O ponta a ponta com Postgres é do agente testes.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ContextoConsultaAparelho } from '@macuxi/platform-sdk';
import { esquecerMemoriaLocal, type LeitorLocal } from '../app/lib/local';
import { esquecerMemoriaTextos, consultaBuscaProdutosAparelho } from '../app/texto-consultas';
import { consultaVeiculosAparelho, esquecerVeiculosRecentes, indiceVeiculosLocal } from '../app/veiculos-consulta';
import { consultaBuscaProdutos, consultaVeiculos, esquecerMemoriaConsultasTexto } from './consultas-texto';
import type { VeiculoEscolhido } from '../contracts';
import { ESCOLHAS, GOL_2018, LINHAS, VENDAVEIS, uuid } from '../fixtures/veiculo-massa';

const base = { deleted_at: null, external_id: null, updated_at: '2026-10-01T00:00:00.000000Z' };
const CLIENTE = '0ca00000-0000-4000-8000-0000000c1e01';
const TABELA = '0ca00000-0000-4000-8000-0000000007ab';

function aparelho(escopo = false) {
  const tabelas: Record<string, unknown[]> = {
    ...(escopo
      ? {
          cliente_tabela_preco: [{ id: uuid(2001), ...base, cliente_id: CLIENTE, tabela_preco_id: TABELA }],
          tabela_preco: [{ id: TABELA, ...base, codigo: 'T1', nome: 'Tabela 1', ativo: true }],
          tabela_preco_item: VENDAVEIS.map((produto_id, k) => ({ id: uuid(3000 + k), ...base, tabela_preco_id: TABELA, produto_id, preco_cents: 1000, vigencia_inicio: null, vigencia_fim: null })),
        }
      : {}),
    produto: LINHAS.map((l, i) => ({ id: l.id, ...base, sku: `SK-${i + 1}`, ean: null, nome: l.nome, marca: 'BAP', categoria: 'Linha', unidade: 'UN', ativo: true })),
    produto_atributo: [],
    produto_conteudo: LINHAS.map((l, i) => ({ id: uuid(1000 + i), ...base, produto_id: l.id, aplicacao: l.aplicacao || null, campanha: false })),
    produto_referencia: [],
    sinonimo: [],
  };
  return { linhas: async (e: string) => tabelas[e] ?? [], versaoLinhas: () => 1, agora: () => new Date('2026-11-06T12:00:00Z'), usuario: () => (escopo ? { perfil: 'vendedor', fuso: 'America/Manaus' } : null), parametros: () => ({}) } as unknown as ContextoConsultaAparelho;
}

function api(opcoes: { semProdutoBusca?: boolean } = {}) {
  const semBusca = opcoes.semProdutoBusca === true;
  const db = {
    query: async (sql: string, valores?: unknown[]) => {
      if (/from catalogo\.cliente_tabela_preco/.test(sql)) return { rows: [{ tabela_preco_id: TABELA }] };
      if (/from catalogo\.tabela_preco_item/.test(sql) && !/union/.test(sql)) {
        return { rows: VENDAVEIS.map((produto_id) => ({ produto_id, preco_cents: 1000, vigencia_inicio: null, vigencia_fim: null })) };
      }
      if (/count\(\*\)/.test(sql)) return { rows: [{ n: semBusca ? '0' : String(LINHAS.length), ate: semBusca ? '' : '2026-10-01', cn: String(LINHAS.length), cate: '2026-10-01' }] };
      if (/select b\.nome/.test(sql)) return { rows: semBusca ? [] : LINHAS.map((l) => ({ produto_id: l.id, nome: l.nome, aplicacao: l.aplicacao || null, descricao: null })) };
      if (/select b\.produto_id, b\.aplicacao/.test(sql)) return { rows: semBusca ? [] : LINHAS.map((l) => ({ produto_id: l.id, aplicacao: l.aplicacao || null })) };
      if (/produto_busca/.test(sql)) {
        if (semBusca) return { rows: [] };
        const filtro = Array.isArray(valores?.[0]) ? new Set(valores[0] as string[]) : null;
        return {
          rows: LINHAS.map((l, i) => ({ produto_id: l.id, sku: `SK-${i + 1}`, ean: null, nome: l.nome, marca: 'BAP', categoria: 'Linha', atributos: null, aplicacao: l.aplicacao || null, ativo: true })).filter(
            (x) => !filtro || filtro.has(x.produto_id),
          ),
        };
      }
      if (/select distinct produto_id from/.test(sql)) return { rows: LINHAS.map((l) => ({ produto_id: l.id })) };
      if (/from catalogo\.produto_conteudo/.test(sql)) {
        const filtro = Array.isArray(valores?.[0]) ? new Set(valores[0] as string[]) : null;
        return {
          rows: LINHAS.map((l) => ({ produto_id: l.id, aplicacao: l.aplicacao || null, descricao: null })).filter((x) => !filtro || filtro.has(x.produto_id)),
        };
      }
      return { rows: [] };
    },
  };
  const consultar = async (def: { nome: string }, entrada: { produto_ids?: string[] }) => {
    if (def.nome === 'core.cadastro_resumo@1') {
      const pedidos = new Set(entrada.produto_ids ?? []);
      return {
        clientes: [],
        usuarios: [],
        enderecos: [],
        produtos: LINHAS.map((l, i) => ({ id: l.id, sku: `SK-${i + 1}`, ean: null, nome: l.nome, marca: 'BAP', categoria: 'Linha', unidade: 'UN', ativo: true })).filter((p) => pedidos.has(p.id)),
      };
    }
    return { padrao_id: uuid(9), filiais: [], clientes: [] };
  };
  return { db, consultar, usuario: { perfil: 'vendedor' }, parametros: () => ({}), agora: () => new Date('2026-11-06T12:00:00Z'), fuso: () => 'America/Manaus' };
}

type Item = { produto_id: string; aplicacao?: unknown } & Record<string, unknown>;
type Saida = { itens: Item[]; total: number; disponivel: boolean; recentes: { veiculo: unknown; rotulos: { curto: string } }[] } & Record<string, unknown>;
type Exec = { executar(e: unknown, c: unknown): Promise<Saida> };
const buscaAparelho = (e: unknown, escopo = false) => (consultaBuscaProdutosAparelho as unknown as Exec).executar(e, aparelho(escopo));
const buscaApi = (e: unknown, opcoes?: { semProdutoBusca?: boolean }) => (consultaBuscaProdutos as unknown as Exec).executar(e, api(opcoes));
const executarVeiculosAparelho = (e: unknown, ctx: ContextoConsultaAparelho) => (consultaVeiculosAparelho as unknown as Exec).executar(e, ctx);
/** A consulta do aparelho espera a montagem do índice e já responde a cascata na 1ª chamada. */
const cascataAparelho = (e: unknown, escopo = false): Promise<Saida> => executarVeiculosAparelho(e, aparelho(escopo));
const cascataApi = (e: unknown, opcoes?: { semProdutoBusca?: boolean }) => (consultaVeiculos as unknown as Exec).executar(e, api(opcoes));
const itens = (r: Saida) => r.itens.map(({ aplicacao: _a, ...x }) => x);

describe('RN-CAT-22 / P4: aparelho e API dão o mesmo resultado com veículo', () => {
  beforeEach(() => {
    esquecerMemoriaLocal();
    esquecerMemoriaTextos();
    esquecerVeiculosRecentes();
    esquecerMemoriaConsultasTexto();
  });

  it.each(ESCOLHAS.map((v, i) => [i, v] as const))('busca_produtos sem texto, veículo #%i: mesmos itens e mesma ordem', async (_i, veiculo) => {
    const entrada = { q: '', veiculo, limite: 100 };
    const a = itens(await buscaAparelho(entrada));
    const b = itens(await buscaApi(entrada));
    expect(a).toEqual(b);
  });

  it.each(['amortecedor', 'freio', 'gol'])('busca_produtos com texto "%s" e veículo: mesmos itens', async (q) => {
    const entrada = { q, veiculo: GOL_2018, limite: 100 };
    expect(itens(await buscaAparelho(entrada))).toEqual(itens(await buscaApi(entrada)));
  });

  it('RN-CAT-22 (D4): com ano só entram as peças com o ano; sem ano entram todas as do modelo, inclusive a sem ano (aparelho = API)', async () => {
    const ids = async (veiculo: VeiculoEscolhido) => {
      const a = (await buscaAparelho({ q: '', veiculo, limite: 100 })).itens.map((i) => i.produto_id);
      expect((await buscaApi({ q: '', veiculo, limite: 100 })).itens.map((i) => i.produto_id)).toEqual(a);
      return a;
    };
    const semAno = LINHAS[7]!.id; // "VW Gol", sem ano
    const com = await ids(GOL_2018);
    expect(com).toHaveLength(7);
    expect(com).not.toContain(semAno);
    const sem = await ids({ ...GOL_2018, ano: null });
    expect(sem).toHaveLength(9);
    expect(sem).toContain(semAno);
    expect(await ids({ ...GOL_2018, motor: '1.6' })).toHaveLength(4);
    expect(await ids({ ...GOL_2018, versao: 'Trendline' })).toHaveLength(3);
    const r = await buscaAparelho({ q: '', veiculo: GOL_2018, limite: 100 });
    expect(r.total).toBe(r.itens.length);
  });

  it('RN-CAT-22: a busca não traz campo veiculo por item, com ou sem veículo', async () => {
    for (const e of [{ q: 'amortecedor', limite: 10 }, { q: '', veiculo: GOL_2018, limite: 10 }]) {
      const r = await buscaAparelho(e);
      expect(r.itens.every((i: Record<string, unknown>) => !('veiculo' in i))).toBe(true);
    }
  });

  it.each([
    [{}],
    [{ escolha: { montadora: 'Volkswagen' } }],
    [{ escolha: { montadora: 'Ford' } }],
    [{ escolha: { montadora: 'Volkswagen', modelo: 'Gol', ano: 2018 } }],
    [{ escolha: { montadora: 'Volkswagen', modelo: 'Gol', ano: 2018, motor: '1.0' } }],
    [{ busca: 'vw' }],
    [{ busca: 'gol' }],
    [{ busca: 'xyz' }],
  ])('catalogo.veiculos@1 %j: a mesma cascata', async (entrada) => {
    const { recentes: _r1, ...a } = await cascataAparelho(entrada);
    const { recentes: r2, ...b } = await cascataApi(entrada);
    expect(a).toEqual(b);
    expect(r2).toEqual([]);
    expect(a.disponivel).toBe(true);
  });

  it('RN-CAT-22: os Recentes ficam só no aparelho (até 3, o último no topo) e a API devolve vazio', async () => {
    for (const v of ESCOLHAS.slice(0, 4)) await buscaAparelho({ q: '', veiculo: v, limite: 10 });
    const r = await cascataAparelho({});
    expect(r.recentes).toHaveLength(3);
    expect(r.recentes[0]!.veiculo).toEqual(ESCOLHAS[3]);
    expect(r.recentes[0]!.rotulos.curto).toBe('Gol 2020');
  });

  it('RN-CAT-22: a 1ª chamada, com o índice ainda montando, espera a montagem e devolve a cascata (não SEM_VEICULO)', async () => {
    const ctx = aparelho();
    const montando = indiceVeiculosLocal(ctx as unknown as LeitorLocal, 2026); // a montagem começa e não terminou
    const r = await executarVeiculosAparelho({}, ctx);
    await montando;
    expect(r).toMatchObject({ disponivel: true, nivel: 'montadora' });
  });

  it('RN-CAT-22: tenant sem veículo nas aplicações: disponivel = false (sem o botão)', async () => {
    const vazio = { ...aparelho(), linhas: async (e: string) => (e === 'produto_conteudo' ? [] : await (aparelho() as unknown as { linhas(e: string): Promise<unknown[]> }).linhas(e)) } as unknown as ContextoConsultaAparelho;
    const r = await (consultaVeiculosAparelho as unknown as Exec).executar({}, vazio);
    expect(r).toMatchObject({ disponivel: false, opcoes: [], nivel: null });
  });

  describe('escopo do cliente em catalogo.veiculos@1', () => {
    const POR_CLIENTE = { cliente_id: CLIENTE };
    const POR_IDS = { produto_ids: [LINHAS[9]!.id, LINHAS[10]!.id, LINHAS[12]!.id] };
    const sem = ({ recentes: _r, ...x }: Saida) => x;

    it.each([
      ['cliente', POR_CLIENTE, {}],
      ['cliente', POR_CLIENTE, { escolha: { montadora: 'Volkswagen' } }],
      ['cliente', POR_CLIENTE, { escolha: { montadora: 'Volkswagen', modelo: 'Gol', ano: 2018 } }],
      ['cliente', POR_CLIENTE, { busca: 'gol' }],
      ['cliente', POR_CLIENTE, { busca: 'ecosport' }],
      ['produto_ids', POR_IDS, {}],
      ['produto_ids', POR_IDS, { busca: 'civic' }],
    ])('RN-CAT-22: escopo por %s, entrada %j: a mesma cascata no aparelho e na API', async (_n, escopo, resto) => {
      const entrada = { ...resto, ...escopo };
      const a = sem(await cascataAparelho(entrada, true));
      const b = sem(await cascataApi(entrada));
      expect(a).toEqual(b);
    });

    it('RN-CAT-22: com o cliente, só aparece o que se pode vender a ele (o Ford fora da tabela some; o Gol Highline fica)', async () => {
      const r = await cascataAparelho(POR_CLIENTE, true);
      expect(r.disponivel).toBe(true);
      expect((r.trilha as { nivel: string; valor: string; automatico: boolean }[]).map((p) => [p.nivel, p.valor, p.automatico])).toEqual([['montadora', 'Volkswagen', true], ['modelo', 'Gol', true]]);
      expect((await cascataAparelho({ ...POR_CLIENTE, busca: 'ecosport' }, true)).busca).toEqual([]);
      expect(((await cascataAparelho({ busca: 'ecosport' })).busca as unknown[]).length).toBeGreaterThan(0);
    });

    it('RN-CAT-22: cliente sem produto vendável com veículo = disponivel falso, igual no aparelho e na API', async () => {
      const so = { produto_ids: [LINHAS[15]!.id] };
      expect(sem(await cascataAparelho(so, true))).toEqual(sem(await cascataApi(so)));
      expect((await cascataAparelho(so, true)).disponivel).toBe(false);
    });

    it('RN-CAT-22: os Recentes não são filtrados pelo escopo', async () => {
      await buscaAparelho({ q: '', veiculo: { montadora: 'Ford', modelo: 'EcoSport', ano: 2014, motor: '1.6', versao: null }, limite: 10 });
      const r = await cascataAparelho(POR_CLIENTE, true);
      expect(r.recentes.map((x) => x.rotulos.curto)).toEqual(['EcoSport 2014 1.6']);
    });

    it('RN-CAT-22: produto_ids vale mais que cliente_id (a mesma regra de catalogo.busca_produtos@1)', async () => {
      const a = sem(await cascataAparelho({ ...POR_IDS, ...POR_CLIENTE }, true));
      expect(a).toEqual(sem(await cascataAparelho(POR_IDS, true)));
    });

    it('RN-CAT-06 e RN-CAT-22: busca_produtos@1 com cliente_id dá os mesmos itens no aparelho e na API (inclusive com produto_busca vazia)', async () => {
      const entradas = [
        { q: '', veiculo: GOL_2018, ...POR_CLIENTE, limite: 100 },
        { q: 'amortecedor', ...POR_CLIENTE, limite: 100 },
        { q: '', veiculo: { montadora: 'Ford', modelo: 'EcoSport', ano: 2014, motor: null, versao: null }, ...POR_CLIENTE, limite: 100 },
        { q: '', veiculo: GOL_2018, ...POR_IDS, ...POR_CLIENTE, limite: 100 },
      ];
      for (const entrada of entradas) {
        const a = itens(await buscaAparelho(entrada, true));
        expect(itens(await buscaApi(entrada))).toEqual(a);
        expect(itens(await buscaApi(entrada, { semProdutoBusca: true }))).toEqual(a);
      }
      // Ford fora da tabela do cliente some nos dois
      expect(itens(await buscaApi({ q: '', veiculo: { montadora: 'Ford', modelo: 'EcoSport', ano: 2014, motor: null, versao: null }, ...POR_CLIENTE, limite: 100 }))).toEqual([]);
    });

    it('RN-CAT-22: com produto_busca vazia na API, busca_produtos@1 e veiculos@1 dão o mesmo resultado do aparelho', async () => {
      expect(itens(await buscaApi({ q: '', veiculo: GOL_2018, limite: 100 }, { semProdutoBusca: true }))).toEqual(itens(await buscaAparelho({ q: '', veiculo: GOL_2018, limite: 100 })));
      expect(sem(await cascataApi({ escolha: { montadora: 'Volkswagen' } }, { semProdutoBusca: true }))).toEqual(sem(await cascataAparelho({ escolha: { montadora: 'Volkswagen' } })));
    });
  });
});
