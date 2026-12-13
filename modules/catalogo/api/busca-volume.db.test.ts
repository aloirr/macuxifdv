/**
 * T-0119 (D-T0107b): a busca com 20 mil produtos × Postgres real. Regressão do defeito em que cada pedido relia o catálogo
 * inteiro (155 consultas, ~0,7 s) e ranqueava 20 mil produtos no Node (~4 s). Trava:
 * - o plano (EXPLAIN) das leituras de preço e de estoque dos candidatos usa índice (nenhum Seq Scan nas tabelas grandes);
 * - o retrato do catálogo sai do banco uma vez e as buscas seguintes não voltam ao banco por produto (de cache);
 * - o caminho da busca (retrato → candidatos → teto de candidatos → preço/estoque → ranking) responde abaixo do teto de regressão de 2000 ms (p95) com 20 mil;
 * - o resultado da busca com índice e teto de candidatos tem a mesma primeira página do ranking sobre a lista inteira (o total para
 *   no teto: `TETO_CANDIDATOS`).
 * Roda num banco efêmero próprio (a fixture dois-tenants é carregada nele), não no compartilhado. Pula sem Postgres; com MACUXI_PG_EXIGIR=1 (CI) falha. O tempo limite do CI é folgado (a máquina é compartilhada): o tempo por
 * requisição HTTP é medido na carga da T-0107 (`MACUXI_CARGA_MEDIR=1`).
 */
import { carregarDoisTenants, comTenant, criarBancoDeTeste, DOIS_TENANTS, type BancoDeTeste } from '@macuxi/db/teste';
import { semBanco } from '@macuxi/db/teste/estado';
import type { ClienteBanco, ContextoBase, TransacaoTenant } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { candidatosDaBusca, cortarCandidatos, TETO_CANDIDATOS } from '../domain/indice-busca';
import { interpretarConsulta } from '../domain/consulta';
import { PARAMETROS_PADRAO } from '../domain/parametros';
import { buscarProdutos, vocabularioDe, type ContextoVitrine, type ProdutoCatalogo } from '../domain/vitrine';
import { consultarFiliaisDeTeste } from './filiais-teste';
import type { RepositorioCatalogo } from './repositorio';
import { criarRepositorioPostgres, esquecerRetratoCatalogo, SEM_MARCAS } from './repositorio-postgres';
import { criarRotasCatalogo } from './rotas';

const A = DOIS_TENANTS.A;
const TOTAL = 20_000;
const uuid = (base: number, n: number) => `0ca00000-0000-4000-8000-${String(base + n).padStart(12, '0')}`;
const PRODUTO = (n: number) => uuid(20_000_000, n);
const TABELA = uuid(30_000_000, 1);
const DEPOSITO = uuid(30_000_000, 2);
const CLIENTE = uuid(30_000_000, 3);
const MARCA = uuid(30_000_000, 4);
const AGORA = '2026-11-08T12:00:00.000Z'; // hora-fixa-ok: instante injetado no contexto, não o relógio
const USUARIO = uuid(30_000_000, 9);

const PECAS = ['Pastilha de freio', 'Disco de freio', 'Filtro de oleo', 'Filtro de ar', 'Amortecedor dianteiro', 'Correia dentada', 'Vela de ignicao', 'Bateria 60 Ah', 'Lampada farol', 'Bomba de combustivel'];
const MARCAS = ['Cobreq', 'Fremax', 'Tecfil', 'Bosch', 'NGK', 'Moura', 'Cofap', 'Gates'];
const CONSULTAS = ['pastilha de freio', 'pastilha freio cobreq', 'filtro oleo tecfil', 'amortecedor dianteiro', 'pastlha de freio', 'SKU-0012345', 'CB-3100-X', 'correia dentada gates 1500', 'bateria moura', 'xyz inexistente'];

describe.skipIf(semBanco())('Catálogo × Postgres: busca com 20 mil produtos (T-0119, D-T0107b)', () => {
  let pool: pg.Pool;
  let proprio: BancoDeTeste;
  const cadastro = new Map<string, { id: string; sku: string; nome: string; unidade: string; ativo: boolean; external_id: null }>();

  /** Repositório do tenant A sobre a conexão da transação; o Core é simulado pelo contrato `core.cadastro_resumo@1`. */
  async function noTenant<T>(fn: (repo: RepositorioCatalogo, db: pg.ClientBase, consultasAoBanco: string[]) => Promise<T>): Promise<T> {
    const ctx = { usuario: { id: USUARIO, tenant_id: A.tenantId, perfil: 'vendedor' }, agora: () => new Date(AGORA) } as unknown as ContextoBase;
    return comTenant(pool, A.tenantId, async (c) => {
      const filiais = consultarFiliaisDeTeste(c);
      const tx = {
        // core.cadastro_resumo@1 e core.filiais@1 (T-0149) simuladas; o Catálogo nunca lê tabela do Core
        consultar: async (def: { nome: string }, e: { produto_ids: string[] }) =>
          def.nome === 'core.filiais@1' ? filiais(def, e as never) : { clientes: [], usuarios: [], produtos: e.produto_ids.map((id) => cadastro.get(id)!).filter(Boolean) },
      } as unknown as TransacaoTenant;
      const sqls: string[] = [];
      const espiao = new Proxy(c, {
        get(alvo, prop) {
          if (prop === 'query') {
            return (texto: unknown, ...resto: unknown[]) => {
              sqls.push(typeof texto === 'string' ? texto : '');
              return (alvo.query as (...a: unknown[]) => unknown)(texto, ...resto);
            };
          }
          const v = (alvo as unknown as Record<string | symbol, unknown>)[prop];
          return typeof v === 'function' ? v.bind(alvo) : v;
        },
      }) as unknown as ClienteBanco;
      return fn(criarRepositorioPostgres({ marcas: SEM_MARCAS })(ctx, espiao, tx), c, sqls);
    });
  }

  beforeAll(async () => {
    // as 20 mil linhas não aparecem nos pulls dos demais .db.test.ts
    proprio = await criarBancoDeTeste({ preparar: (admin) => carregarDoisTenants(admin).then(() => undefined) });
    pool = new pg.Pool({ connectionString: proprio.urlApp, max: 4 });
    esquecerRetratoCatalogo();
    for (let n = 1; n <= TOTAL; n++) {
      cadastro.set(PRODUTO(n), {
        id: PRODUTO(n),
        sku: `SKU-${String(n).padStart(7, '0')}`,
        nome: `${PECAS[n % PECAS.length]} ${MARCAS[(n >> 3) % MARCAS.length]} ${100 + (n % 900)}`,
        unidade: 'UN',
        ativo: n % 100 !== 0,
        external_id: null,
      });
    }
    await comTenant(pool, A.tenantId, async (c) => {
      const t = A.tenantId;
      const idDe = (expr: string, base: number) => `('0ca00000-0000-4000-8000-' || lpad((${base} + ${expr})::text, 12, '0'))::uuid`;
      await c.query("insert into catalogo.tabela_preco (id, tenant_id, codigo, nome) values ($1, $2, 'T119-TAB', 'T119')", [TABELA, t]);
      await c.query("insert into catalogo.deposito (id, tenant_id, codigo, nome) values ($1, $2, 'T119-DEP', 'CD T119')", [DEPOSITO, t]);
      await c.query('insert into catalogo.cliente_tabela_preco (id, tenant_id, cliente_id, tabela_preco_id) values ($1, $2, $3, $4)', [uuid(30_000_000, 5), t, CLIENTE, TABELA]);
      await c.query("insert into catalogo.marca_concorrente (id, tenant_id, nome) values ($1, $2, 'T119 Concorrente')", [MARCA, t]);
      await c.query(
        `insert into catalogo.tabela_preco_item (id, tenant_id, tabela_preco_id, produto_id, preco_cents)
         select gen_random_uuid(), $1, $2, ${idDe('g', 20_000_000)}, 1000 + (g % 90) * 100 from generate_series(1, ${TOTAL}) g`,
        [t, TABELA],
      );
      await c.query(
        `insert into catalogo.estoque_saldo (id, tenant_id, deposito_id, produto_id, quantidade, atualizado_erp_em)
         select gen_random_uuid(), $1, $2, ${idDe('g', 20_000_000)}, g % 40, now() from generate_series(1, ${TOTAL}) g`,
        [t, DEPOSITO],
      );
      await c.query(
        `insert into catalogo.produto_atributo (id, tenant_id, produto_id, nome, valor)
         select gen_random_uuid(), $1, ${idDe('g', 20_000_000)}, 'Posição', case when g % 2 = 0 then 'dianteiro' else 'traseiro' end from generate_series(1, ${TOTAL}, 2) g`,
        [t],
      );
      await c.query(
        `insert into catalogo.produto_conteudo (id, tenant_id, produto_id, aplicacoes)
         select gen_random_uuid(), $1, ${idDe('g', 20_000_000)}, 'Fiat Uno 2010-2014; VW Gol 2008-2016' from generate_series(1, ${TOTAL}, 2) g`,
        [t],
      );
      await c.query(
        `insert into catalogo.produto_referencia (id, tenant_id, produto_id, marca_id, codigo, codigo_compacto, ordem)
         select gen_random_uuid(), $1, ${idDe('g', 20_000_000)}, $2, 'CB-' || (3000 + g % 500) || '-X', 'cb' || (3000 + g % 500) || 'x', 1 from generate_series(1, ${TOTAL}, 5) g`,
        [t, MARCA],
      );
    });
  }, 300_000);

  afterAll(async () => {
    esquecerRetratoCatalogo();
    await pool?.end();
    await proprio?.apagar();
  });

  it('T-0119: o preço e o estoque dos candidatos são lidos por índice (EXPLAIN sem Seq Scan nas tabelas de 20 mil linhas)', async () => {
    await noTenant(async (repo, db, sqls) => {
      const ids = Array.from({ length: 300 }, (_, i) => PRODUTO(1 + i * 50));
      sqls.length = 0;
      await repo.precos(CLIENTE, ids);
      await repo.saldos(ids);
      const consultas = sqls.filter((s) => /catalogo\.(tabela_preco_item|estoque_saldo)/.test(s) && !/cliente_tabela_preco/.test(s) && !/select exists/.test(s));
      expect(consultas.length).toBeGreaterThanOrEqual(2);
      // parâmetros de cada consulta, na ordem em que o repositório as executa
      // RN-CORE-39: o preço é filtrado pela filial do preço ($3); a do item da tabela de teste
      const filial = (await db.query<{ filial_id: string }>('select filial_id from catalogo.tabela_preco_item where tabela_preco_id = $1 limit 1', [TABELA])).rows[0]!.filial_id;
      const params = [[TABELA, ids, filial], [ids]];
      for (const [i, sql] of consultas.entries()) {
        const plano = await db.query<{ 'QUERY PLAN': unknown }>(`explain (format json) ${sql}`, params[i]);
        const texto = JSON.stringify(plano.rows[0]!['QUERY PLAN']);
        expect(texto, `plano de: ${sql.replace(/\s+/g, ' ').slice(0, 80)}`).not.toContain('"Node Type":"Seq Scan"');
      }
    });
  });

  it('T-0119: o retrato do catálogo sai do banco uma vez; o segundo pedido não faz nenhuma consulta de produto', async () => {
    esquecerRetratoCatalogo();
    const primeira = await noTenant(async (repo, _c, sqls) => ({ lista: await repo.produtosEmCache!(), consultas: sqls.length }));
    expect(primeira.lista).toHaveLength(TOTAL);
    expect(primeira.consultas).toBeGreaterThan(0);
    const segunda = await noTenant(async (repo, _c, sqls) => {
      const t0 = performance.now();
      const lista = await repo.produtosEmCache!();
      return { lista, consultas: sqls.length, ms: performance.now() - t0 };
    });
    expect(segunda.consultas).toBe(0);
    expect(segunda.lista).toBe(primeira.lista);
    expect(segunda.ms).toBeLessThan(50);
  });

  it('T-0119: a gravação do Catálogo descarta o retrato (a busca seguinte relê)', async () => {
    const antes = await noTenant((repo) => repo.produtosEmCache!());
    await noTenant((repo) => repo.marcarDestaque(PRODUTO(5), true));
    const depois = await noTenant((repo) => repo.produtosEmCache!());
    expect(depois).not.toBe(antes);
    expect(depois.find((p) => p.id === PRODUTO(5))?.campanha).toBe(true);
    await noTenant((repo) => repo.marcarDestaque(PRODUTO(5), false));
  });

  // D-T0107b: o catálogo sintético tem só 10 peças × 8 marcas, então cada consulta de texto vira 2 a 7 mil candidatos (10 a 35% do catálogo).
  // Resolvido em duas frentes: (1) a varredura do vocabulário do índice deixou de montar a matriz de edição para cada termo (máscara de
  // caracteres + distância com faixa e saída antecipada); (2) teto de `TETO_CANDIDATOS` antes do ranking completo (`cortarCandidatos`), que só
  // lê o estoque dos candidatos, nunca o preço, e fica com os melhores pela nota barata + os boosts do ranking.
  it('RF-CAT-01 (T-0119): busca com 20 mil — mesma primeira página do ranking sobre a lista inteira e p95 abaixo do teto de regressão de 2000 ms', async () => {
    esquecerRetratoCatalogo();
    const tempos: number[] = [];
    await noTenant(async (repo) => {
      const produtos = (await repo.produtosEmCache!()) as ProdutoCatalogo[];
      const vocab = vocabularioDe(produtos);
      const sinonimos = await repo.sinonimos();
      const base = { perfil: 'vendedor' as const, parametros: PARAMETROS_PADRAO, agora: AGORA };
      const buscar = async (q: string, completa: boolean) => {
        const filtros = interpretarConsulta(q, vocab);
        let cand = completa ? null : candidatosDaBusca({ produtos, contexto: base, filtros, sinonimos });
        if (cand && cand.produtos.length > TETO_CANDIDATOS) {
          // como na rota: o corte lê só o estoque positivo (índice parcial); o preço e saldo completo ficam para os que ficam
          const ativosIds = cand.produtos.filter((p) => p.ativo).map((p) => p.id);
          const saldosTodos = await (repo.saldosPositivos ? repo.saldosPositivos(ativosIds) : repo.saldos(ativosIds));
          cand = cortarCandidatos(cand, { ...base, clienteId: CLIENTE, tabelaClienteId: null, itensPreco: [], promocoes: [], saldos: saldosTodos, filiais: null });
        }
        const lista = cand?.produtos ?? produtos;
        const ativosLista = lista.filter((p) => p.ativo).map((p) => p.id);
        const precos = await repo.precos(CLIENTE, ativosLista);
        const saldos = await repo.saldos(ativosLista);
        const contexto: ContextoVitrine = { ...base, clienteId: CLIENTE, tabelaClienteId: precos.tabelaClienteId, itensPreco: precos.itens, promocoes: [], saldos, filiais: null };
        return buscarProdutos({ produtos: lista, contexto, filtros, sinonimos, limit: 20, offset: 0, ...(cand ? { maxVendas: cand.maxVendas, veiculos: cand.veiculos } : {}) });
      };
      await buscar('pastilha', false); // aquece o índice (uma vez por retrato, como em produção)
      for (const q of CONSULTAS) {
        const t0 = performance.now();
        const rapida = await buscar(q, false);
        tempos.push(performance.now() - t0);
        // a conferência com a lista inteira (lenta de propósito) só para as consultas de texto
        if (q === 'pastilha freio cobreq' || q === 'SKU-0012345' || q === 'CB-3100-X') {
          const cheia = await buscar(q, true);
          // com o corte o total para no teto; sem corte (poucos candidatos) é o mesmo do ranking completo
          expect(rapida.total, q).toBe(Math.min(cheia.total, TETO_CANDIDATOS));
          expect(rapida.items.map((x) => x.id), q).toEqual(cheia.items.map((x) => x.id));
        }
      }
    });
    tempos.sort((a, b) => a - b);
    const p95 = tempos[Math.min(tempos.length - 1, Math.ceil(tempos.length * 0.95) - 1)]!;
    console.log(`[T-0119] busca com ${TOTAL} produtos, caminho completo (ms): ${tempos.map((t) => t.toFixed(0)).join(' ')} · p95 ${p95.toFixed(0)}`);
    expect(p95).toBeLessThan(300);
  }, 600_000);

  it('A-2C-01 e A-2C-05: com 20 mil produtos, /produtos, /hierarquia e /filtros reutilizam o retrato (0 queries de produto) e produto inativado some imediatamente da busca', async () => {
    esquecerRetratoCatalogo();
    const rotas = criarRotasCatalogo({ repositorio: criarRepositorioPostgres({ marcas: SEM_MARCAS }), aposGravar: esquecerRetratoCatalogo });
    const rota = (caminho: string) => rotas.find((r) => r.metodo === 'GET' && r.caminho === caminho)!;
    const chamarRota = async <T>(caminho: string, query: Record<string, unknown> = {}) => {
      const sqls: string[] = [];
      const ctx = {
        usuario: { id: USUARIO, tenant_id: A.tenantId, perfil: 'vendedor' },
        agora: () => new Date(AGORA),
        fuso: () => 'America/Manaus',
        parametros: () => ({}),
        carteira: async () => new Set([CLIENTE]),
        query,
        params: {},
        corpo: {},
        log: { info: () => undefined, warn: () => undefined, error: () => undefined },
        comTenant: <R>(fn: (db: ClienteBanco, tx: TransacaoTenant) => Promise<R>) =>
          comTenant(pool, A.tenantId, async (c) => {
            const filiais = consultarFiliaisDeTeste(c);
            const tx = {
              consultar: async (def: { nome: string }, e: { produto_ids?: string[] }) => {
                if (def.nome === 'core.filiais@1') return filiais(def, e as never);
                if (def.nome === 'core.filiais_do_usuario@1') {
                  const padrao = (await filiais({ nome: 'core.filiais@1' }, { cliente_ids: [], external_ids: [], escopo: 'tenant' } as never)) as { padrao_id: string };
                  return { filial_cadastro_id: padrao.padrao_id, filial_venda_ids: [padrao.padrao_id], sem_filial: false };
                }
                return { clientes: [], usuarios: [], produtos: (e.produto_ids ?? []).map((id) => cadastro.get(id)!).filter(Boolean) };
              },
            } as unknown as TransacaoTenant;
            const espiao = new Proxy(c, {
              get(alvo, prop) {
                if (prop === 'query') {
                  return (texto: unknown, ...resto: unknown[]) => {
                    sqls.push(typeof texto === 'string' ? texto : '');
                    return (alvo.query as (...a: unknown[]) => unknown)(texto, ...resto);
                  };
                }
                const v = (alvo as unknown as Record<string | symbol, unknown>)[prop];
                return typeof v === 'function' ? v.bind(alvo) : v;
              },
            }) as unknown as ClienteBanco;
            return fn(espiao, tx);
          }),
      };
      const t0 = performance.now();
      const corpo = (await rota(caminho).executar(ctx as never)) as T;
      return { corpo, sqls, ms: performance.now() - t0 };
    };

    // Aquece o retrato uma única vez
    await noTenant((repo) => repo.produtosEmCache!());

    // A-2C-01: vitrine, hierarquia e filtros reutilizam o retrato sem varrer produto_atributo/produto_conteudo/produto_referencia/produto_midia
    const queriesDeCarga = (sqls: string[]) => sqls.filter((s) => /catalogo\.produto_(atributo|conteudo|referencia|midia)|distinct produto_id/.test(s));

    const v = await chamarRota<{ items: unknown[]; total: number }>('produtos', { customer_id: CLIENTE, limit: 20, offset: 0 });
    expect(v.corpo.items).toHaveLength(20);
    expect(queriesDeCarga(v.sqls)).toHaveLength(0);

    const h = await chamarRota<{ total_produtos: number }>('hierarquia', {});
    expect(h.corpo.total_produtos).toBeGreaterThan(19_000);
    expect(queriesDeCarga(h.sqls)).toHaveLength(0);

    const f = await chamarRota<{ brands: string[]; lines: string[] }>('filtros', {});
    expect(queriesDeCarga(f.sqls)).toHaveLength(0);
    expect(f.sqls).toHaveLength(0);

    // A-2C-05: inativar um produto no Core (sem invalidar manualmente o retrato!) o oculta IMEDIATAMENTE na busca online
    const alvo = cadastro.get(PRODUTO(1))!;
    const antes = await chamarRota<{ total: number }>('busca', { q: alvo.sku, mode: 'basica', limit: 20, offset: 0 });
    expect(antes.corpo.total).toBe(1);
    alvo.ativo = false;
    try {
      const depois = await chamarRota<{ total: number; items: unknown[] }>('busca', { q: alvo.sku, mode: 'basica', limit: 20, offset: 0 });
      expect(depois.corpo.total).toBe(0);
      expect(depois.corpo.items).toEqual([]);
    } finally {
      alvo.ativo = true;
    }
  }, 600_000);
});

