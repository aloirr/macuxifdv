/**
 * Consultas `catalogo.textos_produto@1`, `catalogo.busca_produtos@1`, `catalogo.veiculos@1` e `catalogo.foto_produto@1` na API
 * (T-0084 C8/C9, T-0193; RN-CAT-06, RN-CAT-09, RN-CAT-12, RN-CAT-19, RN-CAT-22). Só SQL em `catalogo.*`, na transação de quem
 * consulta (RLS do tenant); o cadastro base de produtos fora de `catalogo.produto_busca` vem pela consulta `core.cadastro_resumo@1`
 * (`ctx.consultar`, ADR 0012, como em `repositorio-postgres.ts`), e a decisão é do mesmo núcleo puro do aparelho.
 *
 * As referências cruzadas (código e marca do concorrente, RN-CAT-09) vêm de `catalogo.produto_referencia` e o nome da marca do
 * cadastro `catalogo.marca_concorrente` (ADR 0034), com o retrato `marca_nome` quando a marca sumiu do cadastro. O escopo de
 * `produto_ids` / `cliente_id` usa `escopoDaApi` (RN-CAT-06: `produto_ids` vale mais que `cliente_id`; perfil sem preço = vazio).
 *
 * Fora de rota quente: nenhum código do servidor chama `busca_produtos@1` (o seletor do Novo pedido usa a do aparelho). Quem ligar
 * no servidor precisa antes do índice e do cache da T-0119 (`indice-busca.ts` e o retrato do repositório): esta versão lê e ranqueia
 * o catálogo a cada chamada. A guarda disso está em tests/modulos/defeitos-corretor-r173739.test.ts (D3).
 */
import { CONSULTA_CADASTRO_RESUMO } from '@macuxi/core/contracts';
import { implementarConsulta, type ContextoConsulta } from '@macuxi/platform-sdk';
import { CONSULTA_BUSCA_PRODUTOS, CONSULTA_FOTO_PRODUTO, CONSULTA_TEXTOS_PRODUTO, CONSULTA_VEICULOS, textoDaBuscaComVeiculo, type Referencia, type VeiculosSaida } from '../contracts';
import { anoCivilNoFuso } from '../domain/ano-civil';
import { buscarComTotal, TETO_RANKING_BUSCA, textosParaConsulta } from '../domain/busca-consulta';
import { nomeMarcaDaReferencia } from '../domain/marcas';
import { parametrosDoTenant } from '../domain/parametros';
import { saidaDaCascata } from '../domain/veiculo-filtro';
import { construirIndiceVeiculos, restringirIndice, type IndiceVeiculos } from '../domain/veiculo-indice';
import { fonteDoProduto, nomesDeVeiculo, type NomesDeVeiculo } from '../domain/veiculos';
import type { ProdutoCatalogo } from '../domain/vitrine';
import { produtoDoCadastroCore, type ProdutoDoCore } from './cadastro-core';
import { escopoDaApi } from './escopo-cliente';

const LOTE_CADASTRO_CORE = 500;

interface LinhaBusca {
  produto_id: string;
  sku: string | null;
  ean: string | null;
  nome: string;
  marca: string | null;
  categoria: string | null;
  atributos: string | null;
  aplicacao: string | null;
  ativo: boolean;
  conteudo_id?: string | null;
  conteudo_aplicacao?: string | null;
  conteudo_descricao?: string | null;
}

type Db = { query: (sql: string, valores?: unknown[]) => Promise<{ rows: unknown[] }> };
type Consultar = NonNullable<ContextoConsulta['consultar']>;

/**
 * Regra pura: quando existe linha viva em `catalogo.produto_conteudo` (`conteudoId` preenchido), a aplicação dela vence
 * (inclusive quando limpa para `null`); sem linha em `produto_conteudo` (ou em mocks só de `produto_busca`), vale a da `produto_busca`.
 */
export function aplicacaoEfetiva(
  conteudoId: string | null | undefined,
  conteudoAplicacao: string | null | undefined,
  buscaAplicacao: string | null | undefined,
): string | null {
  return conteudoId ? (conteudoAplicacao ?? null) : (buscaAplicacao ?? null);
}

/** Regra pura: deduplica os `produto_id`s candidatos que ainda não têm linha ativa em `catalogo.produto_busca`. */
export function idsFaltantesParaCore(candidatos: Iterable<string>, emProdutoBusca: ReadonlySet<string>): string[] {
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const id of candidatos) {
    if (!id || emProdutoBusca.has(id) || vistos.has(id)) continue;
    vistos.add(id);
    saida.push(id);
  }
  return saida;
}

/** Cadastro base de produtos ativos no Core (`core.cadastro_resumo@1`, lotes de 500; fronteira ADR 0012). */
async function produtosAtivosDoCore(consultar: Consultar, ids: readonly string[]): Promise<ProdutoDoCore[]> {
  if (ids.length === 0) return [];
  const saida: ProdutoDoCore[] = [];
  for (let i = 0; i < ids.length; i += LOTE_CADASTRO_CORE) {
    const r = await consultar(CONSULTA_CADASTRO_RESUMO, {
      cliente_ids: [],
      cliente_external_ids: [],
      produto_ids: ids.slice(i, i + LOTE_CADASTRO_CORE),
      produto_external_ids: [],
      usuario_ids: [],
      endereco_ids: [],
    });
    for (const p of r?.produtos ?? []) if (p.ativo) saida.push(p);
  }
  return saida;
}

/** Produtos conhecidos em `catalogo.*` (ou no escopo pedido) que não estão em `catalogo.produto_busca`, completados pelo Core. */
async function produtosForaDeBusca(
  db: Db,
  consultar: Consultar,
  idsEscopo: readonly string[] | undefined,
  emProdutoBusca: ReadonlySet<string>,
): Promise<ProdutoCatalogo[]> {
  const candidatos = idsEscopo
    ? idsEscopo
    : (
        (
          await db.query(
            `select distinct produto_id from (
               select produto_id from catalogo.produto_conteudo where deleted_at is null
               union
               select produto_id from catalogo.tabela_preco_item where deleted_at is null
               union
               select produto_id from catalogo.produto_referencia where deleted_at is null
               union
               select produto_id from catalogo.produto_atributo where deleted_at is null
             ) x`,
          )
        ).rows as Array<{ produto_id: string }>
      ).map((x) => x.produto_id);
  const faltantes = idsFaltantesParaCore(candidatos, emProdutoBusca);
  if (faltantes.length === 0) return [];
  const ativos = await produtosAtivosDoCore(consultar, faltantes);
  if (ativos.length === 0) return [];
  const ativosIds = ativos.map((p) => p.id);
  const co = await db.query(
    'select produto_id, aplicacoes as aplicacao, descricao from catalogo.produto_conteudo where produto_id = any($1::uuid[]) and deleted_at is null',
    [ativosIds],
  );
  const at = await db.query(
    'select produto_id, nome, valor from catalogo.produto_atributo where produto_id = any($1::uuid[]) and deleted_at is null order by ordem, nome',
    [ativosIds],
  );
  const conteudos = new Map((co.rows as Array<{ produto_id: string; aplicacao: string | null; descricao: string | null }>).map((x) => [x.produto_id, x]));
  const atributos = new Map<string, { name: string; value: string }[]>();
  for (const x of at.rows as Array<{ produto_id: string; nome: string; valor: string }>) {
    const lista = atributos.get(x.produto_id) ?? [];
    lista.push({ name: x.nome, value: x.valor });
    atributos.set(x.produto_id, lista);
  }
  return ativos.map((p): ProdutoCatalogo => {
    const c = conteudos.get(p.id);
    return {
      ...produtoDoCadastroCore(p),
      atributos: atributos.get(p.id) ?? [],
      aplicacao: c?.aplicacao ?? '',
      descricao: c?.descricao ?? '',
      referencias: [],
    };
  });
}

/** RN-CAT-09: referências cruzadas por produto, na ordem do cadastro; marca ausente ou inativa no cadastro esconde a referência. */
async function referenciasDosProdutos(db: Db, produtoIds: readonly string[] | undefined): Promise<Map<string, Referencia[]>> {
  const filtro = produtoIds ? 'and produto_id = any($1::uuid[])' : '';
  const r = await db.query(
    `select produto_id, marca_id, codigo, marca_nome from catalogo.produto_referencia where deleted_at is null ${filtro} order by ordem`,
    produtoIds ? [produtoIds] : [],
  );
  const m = await db.query('select id, nome, ativo from catalogo.marca_concorrente where deleted_at is null');
  const marcas = new Map((m.rows as Array<{ id: string; nome: string; ativo: boolean }>).map((x) => [x.id, { nome: x.nome, ativo: x.ativo }]));
  const saida = new Map<string, Referencia[]>();
  for (const x of r.rows as Array<{ produto_id: string; marca_id: string; codigo: string; marca_nome: string | null }>) {
    const nome = nomeMarcaDaReferencia(x.marca_id, x.marca_nome, marcas);
    if (nome === null) continue;
    saida.set(x.produto_id, [...(saida.get(x.produto_id) ?? []), { marca_id: x.marca_id, marca_nome: nome, codigo: x.codigo }]);
  }
  return saida;
}

export const consultaTextosProduto = implementarConsulta(CONSULTA_TEXTOS_PRODUTO, async (entrada, ctx) => {
  const r = await ctx.db.query(`select produto_id, aplicacoes as aplicacao from catalogo.produto_conteudo where produto_id = any($1::uuid[]) and deleted_at is null`, [entrada.produto_ids]);
  const aplicacao = new Map((r.rows as Array<{ produto_id: string; aplicacao: string | null }>).map((x) => [x.produto_id, x.aplicacao ?? '']));
  const produtos = entrada.produto_ids.map((id): ProdutoCatalogo => ({ id, sku: '', ean: null, nome: '', marca: '', categoria: '', unidade: '', ativo: true, atributos: [], aplicacao: aplicacao.get(id) ?? '', referencias: [], thumbnail_url: null, campanha: false, vendas: 0 }));
  return { itens: textosParaConsulta(produtos, entrada.produto_ids) };
});

const MAXIMO_TENANTS_EM_MEMORIA = 64;
const VEICULOS_DO_TENANT = new Map<string, { versao: string; veiculos: NomesDeVeiculo }>();

/**
 * RN-CAT-19: nomes de veículo da base ativa inteira do tenant, para a busca (com `produto_ids` ela lê só parte da base; sem ele, a leitura não traz a descrição). A memória é por
 * tenant e vale enquanto a "versão da carga" (contagem e última alteração de `produto_busca` e `produto_conteudo`) for a mesma; a versão é uma leitura agregada
 * barata, e a base só é relida quando ela muda. Sem tenant no contexto (teste), calcula sem guardar.
 */
async function versaoDaCarga(db: Db): Promise<string> {
  const v = await db.query(
    `select
       (select count(*)::text from catalogo.produto_busca where deleted_at is null and ativo) as n,
       (select coalesce(max(updated_at)::text, '') from catalogo.produto_busca where deleted_at is null and ativo) as ate,
       (select count(*)::text from catalogo.produto_conteudo where deleted_at is null) as cn,
       (select coalesce(max(updated_at)::text, '') from catalogo.produto_conteudo where deleted_at is null) as cate`,
  );
  const linha = (v.rows[0] ?? {}) as { n?: string; ate?: string; cn?: string; cate?: string };
  return `${linha.n ?? ''}|${linha.ate ?? ''}|${linha.cn ?? ''}|${linha.cate ?? ''}`;
}

async function veiculosDaBase(db: Db, tenant: string | undefined, versao: string, consultar: Consultar | undefined): Promise<NomesDeVeiculo> {
  const guardado = tenant ? VEICULOS_DO_TENANT.get(tenant) : undefined;
  if (guardado && guardado.versao === versao) return guardado.veiculos;
  const r = await db.query(
    `select b.nome, b.aplicacao, c.descricao, b.produto_id, c.produto_id as conteudo_id, c.aplicacoes as conteudo_aplicacao
       from catalogo.produto_busca b
       left join catalogo.produto_conteudo c on c.produto_id = b.produto_id and c.deleted_at is null
      where b.deleted_at is null and b.ativo`,
  );
  const linhasBusca = r.rows as Array<{
    produto_id?: string;
    nome: string;
    aplicacao: string | null;
    descricao: string | null;
    conteudo_id?: string | null;
    conteudo_aplicacao?: string | null;
  }>;
  const fontes: Array<{ nome: string; aplicacao: string | null; descricao: string | null }> = linhasBusca.map((x) => ({
    nome: x.nome,
    aplicacao: aplicacaoEfetiva(x.conteudo_id, x.conteudo_aplicacao, x.aplicacao),
    descricao: x.descricao,
  }));
  if (consultar) {
    const emProdutoBusca = new Set(linhasBusca.map((x) => x.produto_id).filter((id): id is string => Boolean(id)));
    const co = await db.query('select produto_id, aplicacoes as aplicacao, descricao from catalogo.produto_conteudo where deleted_at is null');
    const extras = (co.rows as Array<{ produto_id: string; aplicacao: string | null; descricao: string | null }>).filter((x) => !emProdutoBusca.has(x.produto_id));
    if (extras.length > 0) {
      const porId = new Map(extras.map((x) => [x.produto_id, x]));
      for (const p of await produtosAtivosDoCore(consultar, [...porId.keys()])) {
        const c = porId.get(p.id);
        fontes.push({ nome: p.nome, aplicacao: c?.aplicacao ?? null, descricao: c?.descricao ?? null });
      }
    }
  }
  const veiculos = nomesDeVeiculo(fontes.map(fonteDoProduto));
  if (tenant) {
    VEICULOS_DO_TENANT.delete(tenant);
    VEICULOS_DO_TENANT.set(tenant, { versao, veiculos });
    if (VEICULOS_DO_TENANT.size > MAXIMO_TENANTS_EM_MEMORIA) VEICULOS_DO_TENANT.delete(VEICULOS_DO_TENANT.keys().next().value!);
  }
  return veiculos;
}

const INDICE_DO_TENANT = new Map<string, { versao: string; anoAtual: number; indice: IndiceVeiculos }>();

/** Só para testes: limpa a memória por tenant de nomes de veículo e do índice de veículos. */
export function esquecerMemoriaConsultasTexto(): void {
  VEICULOS_DO_TENANT.clear();
  INDICE_DO_TENANT.clear();
}

/** RN-CAT-22: o índice de veículos da base ativa do tenant, pela "versão da carga" (lida uma vez pelo chamador) e pelo ano civil (a faixa aberta "2015+" muda com ele). */
async function indiceDaBase(
  db: Db,
  tenant: string | undefined,
  anoAtual: number,
  versao: string,
  consultar: Consultar | undefined,
  veiculosCalculados?: NomesDeVeiculo,
): Promise<IndiceVeiculos> {
  const guardado = tenant ? INDICE_DO_TENANT.get(tenant) : undefined;
  if (guardado && guardado.versao === versao && guardado.anoAtual === anoAtual) return guardado.indice;
  const r = await db.query(
    `select b.produto_id, b.aplicacao, c.produto_id as conteudo_id, c.aplicacoes as conteudo_aplicacao
       from catalogo.produto_busca b
       left join catalogo.produto_conteudo c on c.produto_id = b.produto_id and c.deleted_at is null
      where b.deleted_at is null and b.ativo`,
  );
  const linhasBusca = r.rows as Array<{ produto_id: string; aplicacao: string | null; conteudo_id?: string | null; conteudo_aplicacao?: string | null }>;
  const entradas: Array<{ id: string; aplicacao: string | null }> = linhasBusca.map((x) => ({
    id: x.produto_id,
    aplicacao: aplicacaoEfetiva(x.conteudo_id, x.conteudo_aplicacao, x.aplicacao),
  }));
  if (consultar) {
    const emProdutoBusca = new Set(linhasBusca.map((x) => x.produto_id));
    const co = await db.query(
      "select produto_id, aplicacoes as aplicacao from catalogo.produto_conteudo where deleted_at is null and aplicacoes is not null and btrim(aplicacoes) <> ''",
    );
    const extras = (co.rows as Array<{ produto_id: string; aplicacao: string | null }>).filter((x) => !emProdutoBusca.has(x.produto_id));
    if (extras.length > 0) {
      const ativos = new Set((await produtosAtivosDoCore(consultar, idsFaltantesParaCore(extras.map((x) => x.produto_id), emProdutoBusca))).map((p) => p.id));
      for (const x of extras) if (ativos.has(x.produto_id)) entradas.push({ id: x.produto_id, aplicacao: x.aplicacao });
    }
  }
  const indice = construirIndiceVeiculos(entradas, { anoAtual, veiculos: veiculosCalculados ?? (await veiculosDaBase(db, tenant, versao, consultar)) });
  if (tenant) {
    INDICE_DO_TENANT.delete(tenant);
    INDICE_DO_TENANT.set(tenant, { versao, anoAtual, indice });
    if (INDICE_DO_TENANT.size > MAXIMO_TENANTS_EM_MEMORIA) INDICE_DO_TENANT.delete(INDICE_DO_TENANT.keys().next().value!);
  }
  return indice;
}

/** `catalogo.veiculos@1` na API: a mesma cascata do aparelho, sem Recentes (`[]`). Sem preço nem estoque: responde a todo perfil. */
export const consultaVeiculos = implementarConsulta(CONSULTA_VEICULOS, async (entrada, ctx): Promise<VeiculosSaida> => {
  const todo = await indiceDaBase(ctx.db, ctx.usuario?.tenant_id, anoCivilNoFuso(ctx.agora(), ctx.fuso?.()), await versaoDaCarga(ctx.db), ctx.consultar);
  // RN-CAT-22: com escopo (`produto_ids` ou `cliente_id`), só o que se pode vender conta; as mesmas funções do aparelho
  const escopo = await escopoDaApi(ctx, entrada);
  return saidaDaCascata(escopo ? restringirIndice(todo, escopo) : todo, entrada, []);
});

export const consultaBuscaProdutos = implementarConsulta(CONSULTA_BUSCA_PRODUTOS, async (entrada, ctx) => {
  // RN-CAT-06 / RN-CAT-22: `produto_ids` vale mais que `cliente_id`; com `cliente_id`, só os vendáveis na tabela do cliente (igual a `veiculos@1` e ao aparelho)
  const escopo = await escopoDaApi(ctx, entrada);
  if (escopo !== null && escopo.size === 0) return { itens: [] };
  const idsEscopo = escopo ? [...escopo] : undefined;
  const r = await ctx.db.query(
    `select b.produto_id, b.sku, b.ean, b.nome, b.marca, b.categoria, b.atributos, b.aplicacao, b.ativo,
            c.produto_id as conteudo_id, c.aplicacoes as conteudo_aplicacao, c.descricao as conteudo_descricao
       from catalogo.produto_busca b
       left join catalogo.produto_conteudo c on c.produto_id = b.produto_id and c.deleted_at is null
      where b.deleted_at is null and b.ativo ${idsEscopo ? 'and b.produto_id = any($1::uuid[])' : ''}`,
    idsEscopo ? [idsEscopo] : [],
  );
  const linhasBusca = r.rows as unknown as LinhaBusca[];
  const emProdutoBusca = new Set(linhasBusca.map((x) => x.produto_id));
  const extras = ctx.consultar ? await produtosForaDeBusca(ctx.db, ctx.consultar, idsEscopo, emProdutoBusca) : [];
  const s = await ctx.db.query(`select termo, sinonimos, ativo from catalogo.sinonimo where deleted_at is null`);
  const referencias = await referenciasDosProdutos(ctx.db, idsEscopo);
  const produtos: ProdutoCatalogo[] = [
    ...linhasBusca.map((x): ProdutoCatalogo => ({
      id: x.produto_id,
      sku: x.sku ?? '',
      ean: x.ean,
      nome: x.nome,
      marca: x.marca ?? '',
      categoria: x.categoria ?? '',
      unidade: '',
      ativo: x.ativo,
      atributos: x.atributos ? [{ name: '', value: x.atributos }] : [],
      aplicacao: aplicacaoEfetiva(x.conteudo_id, x.conteudo_aplicacao, x.aplicacao) ?? '',
      descricao: x.conteudo_descricao ?? '',
      referencias: referencias.get(x.produto_id) ?? [],
      thumbnail_url: null,
      campanha: false,
      vendas: 0,
    })),
    ...extras.map((p): ProdutoCatalogo => ({ ...p, referencias: referencias.get(p.id) ?? [] })),
  ];
  const sinonimos = (s.rows as Array<{ termo: string; sinonimos: string[]; ativo: boolean }>).map((x) => ({ term: x.termo, synonyms: x.sinonimos, active: x.ativo }));
  const anoAtual = anoCivilNoFuso(ctx.agora(), ctx.fuso?.());
  const q = textoDaBuscaComVeiculo(entrada.q, entrada.veiculo);
  const versao = await versaoDaCarga(ctx.db);
  const veiculos = await veiculosDaBase(ctx.db, ctx.usuario?.tenant_id, versao, ctx.consultar);
  const indiceVeiculos = entrada.veiculo ? await indiceDaBase(ctx.db, ctx.usuario?.tenant_id, anoAtual, versao, ctx.consultar, veiculos) : undefined;
  const { itens } = buscarComTotal({
    produtos,
    q,
    produtoIds: idsEscopo,
    limite: entrada.lista_completa ? TETO_RANKING_BUSCA : entrada.limite,
    sinonimos,
    veiculos,
    parametros: parametrosDoTenant(ctx.parametros()),
    anoAtual,
    ...(entrada.veiculo && indiceVeiculos ? { veiculo: entrada.veiculo, indiceVeiculos } : {}),
  });
  return { itens: itens.map(({ aplicacao: _aplicacao, ...resto }) => resto) };
});

/** `catalogo.foto_produto@1` na API (T-0148): só `tem_foto` (foto principal viva); quem baixa a foto é o aparelho, `uri` sempre nulo. */
export const consultaFotoProduto = implementarConsulta(CONSULTA_FOTO_PRODUTO, async (entrada, ctx) => {
  const r = await ctx.db.query(`select distinct produto_id from catalogo.produto_midia where produto_id = any($1::uuid[]) and principal and tipo = 'foto' and deleted_at is null`, [entrada.produto_ids]);
  const com = new Set((r.rows as Array<{ produto_id: string }>).map((x) => x.produto_id));
  return { itens: entrada.produto_ids.map((id) => ({ produto_id: id, tem_foto: com.has(id), uri: null })) };
});
