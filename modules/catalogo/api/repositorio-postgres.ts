/**
 * Repositório do Catálogo no Postgres (T-0052). Só SQL no schema `catalogo` (regra 1), dentro da transação do tenant
 * (RLS). O cadastro base do produto é do Core: vem pela consulta `core.cadastro_resumo@1` (ADR 0012), nunca pela tabela.
 *
 * Tudo ligado na migração 0013: preço, estoque e depósito, atributos, mídia, conteúdo, sinônimos, destaque, cota de IA
 * (funções `catalogo.debitar_cota_ia` e `consultas_ia_do_dia`) e registro de buscas. Produtos = os que têm item de
 * tabela de preço no tenant (cadastro pelo Core: sku, nome, unidade, ativo; marca, categoria e EAN vêm na consulta como campos
 * aditivos opcionais, T-0119).
 */
import { randomUUID } from 'node:crypto';
import { montarUrlMiniatura } from './miniatura';
import { ErroHttpModulo, ErroRegraNegocio, type ClienteBanco, type ContextoBase, type TransacaoTenant } from '@macuxi/platform-sdk';
import { CONSULTA_CADASTRO_RESUMO } from '@macuxi/core/contracts';
import { anoCivilNoFuso } from '../domain/ano-civil';
import { cederLaco, prepararIndice } from '../domain/indice-busca';
import { precosDaTabelaSemCliente, tabelaPorContagem } from '../domain/preco-filial';
import { filialDaTabela, filialDoClienteNoCore, filiaisDaCarteiraNoCore, filiaisDeVendaDoProprioUsuario, nomeDaFilial } from './filiais-core';
import type { ItemTabelaPreco, MidiaProduto, Referencia, SalvarFaixa, Sinonimo, StockByBranch } from '../contracts';
import type { NoCatalogo, VinculoProdutoNo } from '../domain/arvore';
import { nomeMarcaDaReferencia } from '../domain/marcas';
import { codigoCompacto } from '../domain/ranking';
import { produtoDoCadastroCore } from './cadastro-core';
import { definirFotoPrincipal } from './miniatura';
import type { ProdutoCatalogo } from '../domain/vitrine';
import { validarFichaParaSubstituir, type FabricaRepositorio, type MarcaGuardada, type RepositorioCatalogo, type VersaoFicha } from './repositorio';

const UTC = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const LOTE_CONSULTA = 500;

const quebrar = (t: string | null): string[] =>
  (t ?? '')
    .split('\n')
    .map((x) => x.trim())
    .filter((x) => x !== '');

async function idsComPreco(db: ClienteBanco): Promise<string[]> {
  const r = await db.query<{ produto_id: string }>(`select distinct produto_id from catalogo.tabela_preco_item where deleted_at is null order by produto_id`);
  return r.rows.map((x) => x.produto_id);
}

async function lerArvore(db: ClienteBanco): Promise<{ nos: NoCatalogo[]; vinculos: VinculoProdutoNo[] }> {
  const nos = await db.query<NoCatalogo>(`select id, pai_id, nivel, codigo, nome, ordem, ativo from catalogo.catalogo_no where deleted_at is null`);
  const vinculos = await db.query<VinculoProdutoNo>(`select produto_id, no_id from catalogo.produto_no where deleted_at is null`);
  return { nos: nos.rows, vinculos: vinculos.rows };
}

async function cadastroDoCore(tx: TransacaoTenant, ids: readonly string[]): Promise<ProdutoCatalogo[]> {
  const saida: ProdutoCatalogo[] = [];
  for (let i = 0; i < ids.length; i += LOTE_CONSULTA) {
    const r = await tx.consultar(CONSULTA_CADASTRO_RESUMO, { cliente_ids: [], usuario_ids: [], produto_ids: ids.slice(i, i + LOTE_CONSULTA) });
    for (const p of r.produtos) {
      saida.push(produtoDoCadastroCore(p));
    }
  }
  return saida;
}

/**
 * RN-CAT-09: ERP e BKO substituem o conjunto dentro da transação. Cada posição idêntica mantém id e updated_at,
 * para não enviar ao aparelho uma exclusão e uma inclusão em toda reentrega do ERP.
 */
export async function substituirReferencias(
  db: ClienteBanco,
  produtoId: string,
  referencias: readonly { marca_id: string | null; codigo: string; marca_nome: string | null }[],
  versao: VersaoFicha = 'ampliada',
): Promise<void> {
  // A trava cobre também o conjunto vazio. A leitura em outro comando já enxerga o commit de quem estava gravando.
  await db.query(`select pg_advisory_xact_lock(hashtextextended('catalogo.produto_referencia:' || plataforma.tenant_atual()::text || ':' || $1::uuid::text, 0))`, [produtoId]);
  const desejadas = referencias.map((r, i) => ({
    marca_id: r.marca_id,
    marca_nome: r.marca_nome?.trim().slice(0, 120) || null,
    codigo: r.codigo.trim(),
    codigo_compacto: codigoCompacto(r.codigo),
    ordem: i + 1,
  }));
  const atuais = await db.query<(typeof desejadas)[number]>(
    `select marca_id, marca_nome, codigo, codigo_compacto, ordem from catalogo.produto_referencia where produto_id = $1::uuid and deleted_at is null`,
    [produtoId],
  );
  validarFichaParaSubstituir(versao, referencias.length, atuais.rows);
  const manter = new Set<number>();
  for (const atual of atuais.rows) {
    const nova = desejadas[atual.ordem - 1];
    if (nova && nova.marca_id === atual.marca_id && nova.marca_nome === atual.marca_nome && nova.codigo === atual.codigo && nova.codigo_compacto === atual.codigo_compacto) manter.add(atual.ordem);
  }
  // Libera primeiro as posições e os pares de marca/código que mudaram, inclusive em trocas de ordem.
  if (manter.size < atuais.rows.length) {
    await db.query(
      `update catalogo.produto_referencia set deleted_at = now() where produto_id = $1::uuid and deleted_at is null and ordem <> all($2::smallint[])`,
      [produtoId, [...manter]],
    );
  }
  const novas = desejadas.filter((r) => !manter.has(r.ordem));
  if (novas.length === 0) return;
  await db.query(
    `insert into catalogo.produto_referencia (tenant_id, produto_id, marca_id, codigo, codigo_compacto, ordem, marca_nome)
     select plataforma.tenant_atual(), $1::uuid, r.marca_id, r.codigo, r.codigo_compacto, r.ordem, r.marca_nome
       from unnest($2::uuid[], $3::text[], $4::text[], $5::smallint[], $6::text[]) as r(marca_id, codigo, codigo_compacto, ordem, marca_nome)`,
    [produtoId, novas.map((r) => r.marca_id), novas.map((r) => r.codigo), novas.map((r) => r.codigo_compacto), novas.map((r) => r.ordem), novas.map((r) => r.marca_nome)],
  );
}

/** Marcas concorrentes (id → nome e ativo), do cadastro do próprio Catálogo (RN-CAT-13, ADR 0034). */
export type ResolvedorMarcas = (tx: TransacaoTenant, db: ClienteBanco) => Promise<Map<string, { nome: string; ativo: boolean }>>;

/** Sem cadastro: lista vazia (testes). */
export const SEM_MARCAS: ResolvedorMarcas = async () => new Map();

/** Todas as marcas vivas do tenant, inclusive inativas (para dizer "inativa" em vez de "desconhecida"; quem lista filtra). */
export const MARCAS_DO_CATALOGO: ResolvedorMarcas = async (_tx, db) => {
  const r = await db.query<{ id: string; nome: string; ativo: boolean }>(`select id, nome, ativo from catalogo.marca_concorrente where deleted_at is null`);
  return new Map(r.rows.map((c) => [c.id, { nome: c.nome, ativo: c.ativo }]));
};

/** Atributos, destaque, aplicação, referências cruzadas e miniatura do próprio Catálogo (0013, 0033) sobre o cadastro do Core. */
async function enriquecer(db: ClienteBanco, produtos: ProdutoCatalogo[], marcas: Map<string, { nome: string; ativo: boolean }>, todosDoTenant = false): Promise<ProdutoCatalogo[]> {
  if (produtos.length === 0) return produtos;
  const ids = todosDoTenant ? null : produtos.map((p) => p.id);
  const at = todosDoTenant
    ? await db.query<{ produto_id: string; nome: string; valor: string }>(
        `select produto_id, nome, valor from catalogo.produto_atributo where deleted_at is null order by ordem, nome`,
      )
    : await db.query<{ produto_id: string; nome: string; valor: string }>(
        `select produto_id, nome, valor from catalogo.produto_atributo where produto_id = any($1::uuid[]) and deleted_at is null order by ordem, nome`,
        [ids],
      );
  const co = todosDoTenant
    ? await db.query<{ produto_id: string; campanha: boolean; aplicacao: string | null; descricao: string | null }>(
        `select produto_id, (campanha or destaque) as campanha, aplicacoes as aplicacao, descricao from catalogo.produto_conteudo where deleted_at is null`,
      )
    : await db.query<{ produto_id: string; campanha: boolean; aplicacao: string | null; descricao: string | null }>(
        `select produto_id, (campanha or destaque) as campanha, aplicacoes as aplicacao, descricao from catalogo.produto_conteudo where produto_id = any($1::uuid[]) and deleted_at is null`,
        [ids],
      );
  const rf = todosDoTenant
    ? await db.query<{ produto_id: string; marca_id: string | null; codigo: string; marca_nome: string | null }>(
        `select produto_id, marca_id, codigo, marca_nome from catalogo.produto_referencia where deleted_at is null order by ordem`,
      )
    : await db.query<{ produto_id: string; marca_id: string | null; codigo: string; marca_nome: string | null }>(
        `select produto_id, marca_id, codigo, marca_nome from catalogo.produto_referencia where produto_id = any($1::uuid[]) and deleted_at is null order by ordem`,
        [ids],
      );
  const mi = todosDoTenant
    ? await db.query<{ produto_id: string; url: string | null; arquivo_id: string | null }>(
        `select produto_id, url, arquivo_id from catalogo.produto_midia where principal and deleted_at is null`,
      )
    : await db.query<{ produto_id: string; url: string | null; arquivo_id: string | null }>(
        `select produto_id, url, arquivo_id from catalogo.produto_midia where produto_id = any($1::uuid[]) and principal and deleted_at is null`,
        [ids],
      );
  const atributos = new Map<string, { name: string; value: string }[]>();
  for (const r of at.rows) {
    let lista = atributos.get(r.produto_id);
    if (!lista) {
      lista = [];
      atributos.set(r.produto_id, lista);
    }
    lista.push({ name: r.nome, value: r.valor });
  }
  const campanha = new Map<string, boolean>();
  const aplicacao = new Map<string, string>();
  const descricao = new Map<string, string>();
  for (const r of co.rows) {
    campanha.set(r.produto_id, r.campanha);
    if (r.aplicacao) aplicacao.set(r.produto_id, r.aplicacao);
    if (r.descricao) descricao.set(r.produto_id, r.descricao);
  }
  const referencias = new Map<string, Referencia[]>();
  for (const r of rf.rows) {
    // cadastro de marcas disponível: manda (marca inativa/ausente esconde); vazio: retrato marca_nome (RN-CAT-09)
    const nome = nomeMarcaDaReferencia(r.marca_id, r.marca_nome, marcas);
    if (nome === null) continue;
    let lista = referencias.get(r.produto_id);
    if (!lista) {
      lista = [];
      referencias.set(r.produto_id, lista);
    }
    lista.push({ marca_id: r.marca_id, marca_nome: nome, codigo: r.codigo });
  }
  const thumb = new Map(mi.rows.map((r) => [r.produto_id, montarUrlMiniatura(r.arquivo_id, r.url)]));
  return produtos.map((p) => ({
    ...p,
    atributos: atributos.get(p.id) ?? [],
    aplicacao: aplicacao.get(p.id) ?? '',
    descricao: descricao.get(p.id) ?? '',
    referencias: referencias.get(p.id) ?? [],
    campanha: campanha.get(p.id) ?? false,
    thumbnail_url: thumb.get(p.id) ?? null,
  }));
}

/**
 * Retrato do catálogo por tenant em memória (T-0119, D-T0107b): a busca lia os 20 mil produtos (155 consultas, ~0,7 s) a cada
 * pedido. O retrato vale `TTL_RETRATO_MS`; as gravações do próprio Catálogo o descartam na hora; quem renova é uma só
 * requisição por vez (as outras esperam a mesma leitura). O que muda por usuário (preço, estoque) NUNCA entra aqui.
 */
export const TTL_RETRATO_MS = 60_000;
/** Sem mudança de versão, o cadastro do Core (que a versão não enxerga) é relido ao menos a cada 2 minutos (A-2C-05). */
export const RECONFERENCIA_RETRATO_MS = 120_000;
/** A renovação em segundo plano espera a transação da requisição fechar antes de pedir a sua (guarda de conexão da API). */
const ATRASO_RENOVACAO_MS = 1_000;
/** Debounce da antecipação no pull de `produto_conteudo`: evita competir com as páginas seguintes do próprio pull (A-2C-03). */
const ATRASO_ANTECIPACAO_MS = 1_500;
/** Falha ao renovar ou conferir: o retrato antigo segue e a nova tentativa vem em 5 s. */
const NOVA_TENTATIVA_RETRATO_MS = 5_000;
const adiarConferencia = (r: { em: number }): void => {
  r.em = Date.now() - TTL_RETRATO_MS + NOVA_TENTATIVA_RETRATO_MS;
};
const MAX_TENANTS_RETRATO = 20;
interface Retrato {
  /** Quando o retrato foi conferido pela última vez (carga ou renovação sem mudança). */
  em: number;
  /** Quando a lista foi lida de fato do banco e do Core. */
  carregadoEm: number;
  produtos: readonly ProdutoCatalogo[] | null;
  /** Versão barata do Catálogo no momento da leitura (`versaoDoCatalogo`); nulo = desconhecida. */
  versao: string | null;
  /** Assinatura do conteúdo da lista, calculada na primeira renovação que precisar compará-la. */
  assinatura: string | null;
  carregando: Promise<readonly ProdutoCatalogo[]> | null;
  /** Uma só renovação por tenant: enquanto true, as requisições seguem servindo o retrato antigo. */
  renovando: boolean;
}
const RETRATOS = new Map<string, Retrato>();
/** T-0119: cache curto de sinônimos por tenant (evita 1 query SQL em toda busca; invalidado em salvarSinonimo/removerSinonimo). */
const SINONIMOS_CACHE = new Map<string, { em: number; itens: readonly Sinonimo[] }>();
/**
 * Geração do retrato por tenant: cada descarte a incrementa. Uma carga anota a geração ao começar e só guarda o resultado se ela não
 * mudou — senão uma carga que já estava em andamento quando chegou o descarte gravaria de volta o dado velho (ou sobrescreveria uma
 * carga mais nova). Quem pediu a carga velha recebe a lista dela (leu o catálogo antes da gravação), mas ela não vira retrato.
 */
const GERACAO = new Map<string, number>();
let geracaoGlobal = 0;
const geracaoDe = (tenant: string): number => geracaoGlobal + (GERACAO.get(tenant) ?? 0);

interface AntecipacaoPendente {
  timer: ReturnType<typeof setTimeout>;
  geracao: number;
  disparar: () => void;
}
/** A-2C-03: controle por tenant (sem flag global que bloqueia outros tenants) com debounce + single-flight. */
const ANTECIPACAO_PENDENTE = new Map<string, AntecipacaoPendente>();
const ANTECIPACAO_EM_CURSO = new Set<string>();

function cancelarAntecipacaoPendente(tenantId?: string): void {
  if (tenantId === undefined) {
    for (const p of ANTECIPACAO_PENDENTE.values()) clearTimeout(p.timer);
    ANTECIPACAO_PENDENTE.clear();
  } else {
    const p = ANTECIPACAO_PENDENTE.get(tenantId);
    if (p) {
      clearTimeout(p.timer);
      ANTECIPACAO_PENDENTE.delete(tenantId);
    }
  }
}

/** Descarta o retrato (do tenant, ou todos). Chamado antes da gravação e, pela rota, DEPOIS do commit (`aposGravar`). */
export function esquecerRetratoCatalogo(tenantId?: string): void {
  cancelarAntecipacaoPendente(tenantId);
  if (tenantId === undefined) {
    geracaoGlobal++;
    RETRATOS.clear();
    SINONIMOS_CACHE.clear();
  } else {
    GERACAO.set(tenantId, (GERACAO.get(tenantId) ?? 0) + 1);
    RETRATOS.delete(tenantId);
    SINONIMOS_CACHE.delete(tenantId);
  }
}

/**
 * A-2C-03: antecipa o retrato por tenant com debounce e single-flight.
 * - Isolado por `tenantId`: dois tenants sincronizando juntos não se bloqueiam.
 * - Debounce: páginas seguintes do mesmo pull (`adiarAntecipacaoRetrato`) empurram o disparo para depois do fim do pull,
 *   evitando competir por CPU e conexões PG no meio da sincronização inicial.
 * - Single-flight: enquanto uma antecipação (ou carga de `produtosEmCache`) está em curso para o tenant, não duplica.
 */
export function anteciparRetratoCatalogo(ctx: ContextoBase): void {
  const tenant = ctx.usuario.tenant_id;
  const geracao = geracaoDe(tenant);
  const precisa = () => geracaoDe(tenant) === geracao && RETRATOS.size < MAX_TENANTS_RETRATO && !RETRATOS.has(tenant);
  if (ANTECIPACAO_EM_CURSO.has(tenant) || !precisa()) return;
  const existente = ANTECIPACAO_PENDENTE.get(tenant);
  if (existente) {
    clearTimeout(existente.timer);
    const timer = setTimeout(existente.disparar, ATRASO_ANTECIPACAO_MS);
    (timer as unknown as { unref?: () => void }).unref?.();
    existente.timer = timer;
    return;
  }
  const disparar = () => {
    ANTECIPACAO_PENDENTE.delete(tenant);
    if (ANTECIPACAO_EM_CURSO.has(tenant) || !precisa()) return;
    ANTECIPACAO_EM_CURSO.add(tenant);
    void (async () => {
      try {
        if (!precisa()) return;
        // Transação própria com a RLS da empresa. A busca normal pode ter começado enquanto esperávamos a conexão.
        await ctx.comTenant(async (db, tx) => {
          if (precisa()) await criarRepositorioPostgres()(ctx, db, tx).produtosEmCache!();
        });
      } catch {
        ctx.log.warn({ evento: 'catalogo.antecipacao_falhou' }, 'A busca vai carregar o catálogo sob demanda.');
      } finally {
        ANTECIPACAO_EM_CURSO.delete(tenant);
      }
    })();
  };
  const timer = setTimeout(disparar, ATRASO_ANTECIPACAO_MS);
  (timer as unknown as { unref?: () => void }).unref?.();
  ANTECIPACAO_PENDENTE.set(tenant, { timer, geracao, disparar });
}

/**
 * A-2C-03: enquanto novas páginas cheias de `produto_conteudo` ainda estão sendo puxadas, adia a antecipação pendente
 * do tenant para não competir com o pull. Nunca inicia antecipação nova (deltas/páginas sem 1ª página cheia são ignorados).
 */
export function adiarAntecipacaoRetrato(ctx: ContextoBase): void {
  const tenant = ctx.usuario.tenant_id;
  const existente = ANTECIPACAO_PENDENTE.get(tenant);
  if (!existente) return;
  if (geracaoDe(tenant) !== existente.geracao || RETRATOS.has(tenant)) {
    cancelarAntecipacaoPendente(tenant);
    return;
  }
  clearTimeout(existente.timer);
  const timer = setTimeout(existente.disparar, ATRASO_ANTECIPACAO_MS);
  (timer as unknown as { unref?: () => void }).unref?.();
  existente.timer = timer;
}

async function lerProdutos(db: ClienteBanco, tx: TransacaoTenant, marcas: ResolvedorMarcas): Promise<ProdutoCatalogo[]> {
  return enriquecer(db, await cadastroDoCore(tx, await idsComPreco(db)), await marcas(tx, db), true);
}

/**
 * Versão barata do Catálogo (T-0119, proposta do banco-dados): a maior `updated_at` das tabelas que mudam o retrato, por varredura
 * de índice (`*_sync_ix`). A mudança do cadastro no Core não passa por aqui (ver `ativosNoCore`, `RECONFERENCIA_RETRATO_MS` e `aposGravar`).
 */
async function versaoDoCatalogo(db: ClienteBanco): Promise<string | null> {
  const r = await db.query<{ versao: string | null }>(
    `select greatest(
       (select max(updated_at) from catalogo.tabela_preco_item),
       (select max(updated_at) from catalogo.produto_atributo),
       (select max(updated_at) from catalogo.produto_conteudo),
       (select max(updated_at) from catalogo.produto_referencia),
       (select max(updated_at) from catalogo.produto_midia),
       (select max(updated_at) from catalogo.marca_concorrente))::text as versao`,
  );
  return r.rows[0]?.versao ?? null;
}

/** Assinatura do conteúdo da lista (dois FNV-1a de 32 bits sobre o JSON de cada produto), em pedaços que cedem o laço de eventos. */
async function assinaturaDaLista(produtos: readonly ProdutoCatalogo[]): Promise<string> {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < produtos.length; i++) {
    const s = JSON.stringify(produtos[i]);
    for (let k = 0; k < s.length; k++) {
      const c = s.charCodeAt(k);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 + c, 0x85ebca6b) ^ (h2 >>> 13);
    }
    if (i % 250 === 249) await cederLaco();
  }
  return `${produtos.length}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}

/** Ano do índice (a aplicação expande faixas de anos); o relógio é o da requisição (ADR 0015). */
const anoDoIndice = (ctx: ContextoBase): number => anoCivilNoFuso(ctx.agora());

export function criarRepositorioPostgres(opcoes: { marcas?: ResolvedorMarcas } = {}): FabricaRepositorio {
  const resolverMarcas = opcoes.marcas ?? MARCAS_DO_CATALOGO;
  return (ctx, db, tx): RepositorioCatalogo => {
    const tenant = ctx.usuario.tenant_id;

    /** Relê o catálogo e, se mudou, troca o retrato só depois de o índice novo estar pronto (stale-while-revalidate). */
    async function renovar(r: Retrato, geracao: number, executar: <T>(fn: (db: ClienteBanco, tx: TransacaoTenant) => Promise<T>) => Promise<T>): Promise<void> {
      try {
        const lido = await executar(async (db2, tx2) => ({ versao: await versaoDoCatalogo(db2), produtos: await lerProdutos(db2, tx2, resolverMarcas) }));
        const antiga = (r.assinatura ??= await assinaturaDaLista(r.produtos!));
        const nova = await assinaturaDaLista(lido.produtos);
        if (geracaoDe(tenant) !== geracao || RETRATOS.get(tenant) !== r) return; // descartado no meio: a próxima requisição carrega do zero
        if (nova === antiga) {
          // nada mudou: mantém a lista e o índice (o mesmo objeto) e só confirma o retrato
          r.em = Date.now();
          r.carregadoEm = r.em;
          r.versao = lido.versao;
          return;
        }
        if (typeof ctx.agora === 'function') await prepararIndice(lido.produtos, anoDoIndice(ctx));
        if (geracaoDe(tenant) !== geracao || RETRATOS.get(tenant) !== r) return;
        const agora = Date.now();
        RETRATOS.set(tenant, { em: agora, carregadoEm: agora, produtos: lido.produtos, versao: lido.versao, assinatura: nova, carregando: null, renovando: false });
      } catch {
        // falha na renovação: segue com o retrato antigo e tenta de novo em 5 s
        adiarConferencia(r);
      } finally {
        r.renovando = false;
      }
    }

    /** TTL vencido: confere a versão (uma consulta de índice) e, se preciso, renova em segundo plano. Quem pediu recebe o retrato antigo. */
    async function conferir(r: Retrato): Promise<void> {
      if (r.renovando) return;
      r.renovando = true;
      let precisa = true;
      try {
        const versao = await versaoDoCatalogo(db);
        precisa = !(versao !== null && versao === r.versao && Date.now() - r.carregadoEm < RECONFERENCIA_RETRATO_MS);
        if (!precisa) r.em = Date.now();
      } catch {
        adiarConferencia(r);
        precisa = false;
      }
      if (!precisa) {
        r.renovando = false;
        return;
      }
      const geracao = geracaoDe(tenant);
      if (typeof ctx.comTenant !== 'function') {
        await renovar(r, geracao, (fn) => fn(db, tx));
        return;
      }
      const executar = <T>(fn: (db: ClienteBanco, tx: TransacaoTenant) => Promise<T>): Promise<T> => ctx.comTenant(fn);
      const temporizador = setTimeout(() => void renovar(r, geracao, executar), ATRASO_RENOVACAO_MS);
      (temporizador as unknown as { unref?: () => void }).unref?.();
    }

    return {
    async produtos() {
      return lerProdutos(db, tx, resolverMarcas);
    },
    async produtosEmCache() {
      const r = RETRATOS.get(tenant);
      if (r?.produtos) {
        if (Date.now() - r.em < TTL_RETRATO_MS) return r.produtos;
        await conferir(r);
        const atual = RETRATOS.get(tenant);
        if (atual?.produtos) return atual.produtos;
        if (atual?.carregando) return atual.carregando;
        // descartado durante a conferência: carrega do zero, abaixo
      } else if (r?.carregando) return r.carregando;
      const geracao = geracaoDe(tenant);
      const carregando: Promise<readonly ProdutoCatalogo[]> = (async () => {
        const versao = await versaoDoCatalogo(db).catch(() => null);
        const produtos = await lerProdutos(db, tx, resolverMarcas);
        // o índice nasce aqui, em pedaços que cedem o laço de eventos, e não na primeira busca (T-0119)
        if (typeof ctx.agora === 'function') await prepararIndice(produtos, anoDoIndice(ctx));
        return { versao, produtos };
      })().then(
        ({ versao, produtos }) => {
          // só guarda se nada foi descartado durante a carga e se esta carga ainda é a registrada (não há uma mais nova)
          if (geracaoDe(tenant) === geracao && RETRATOS.get(tenant)?.carregando === carregando) {
            if (RETRATOS.size >= MAX_TENANTS_RETRATO && !RETRATOS.has(tenant)) RETRATOS.delete(RETRATOS.keys().next().value!);
            const agora = Date.now();
            RETRATOS.set(tenant, { em: agora, carregadoEm: agora, produtos, versao, assinatura: null, carregando: null, renovando: false });
          }
          return produtos;
        },
        (e: unknown) => {
          if (RETRATOS.get(tenant)?.carregando === carregando) RETRATOS.delete(tenant);
          throw e;
        },
      );
      RETRATOS.set(tenant, { em: 0, carregadoEm: 0, produtos: null, versao: null, assinatura: null, carregando, renovando: false });
      return carregando;
    },
    async produtosAtuais(ids) {
      return enriquecer(db, await cadastroDoCore(tx, ids), await resolverMarcas(tx, db));
    },
    async produto(id) {
      const [p] = await enriquecer(db, await cadastroDoCore(tx, [id]), await resolverMarcas(tx, db));
      return p ?? null;
    },
    async marcasConcorrentes() {
      return resolverMarcas(tx, db);
    },
    async marcasCadastro() {
      const r = await db.query<MarcaGuardada>(
        `select m.id, m.nome, m.ativo, m.external_id,
                (select count(*)::int from catalogo.produto_referencia r where r.tenant_id = m.tenant_id and r.marca_id = m.id and r.deleted_at is null) as referencias
           from catalogo.marca_concorrente m where m.deleted_at is null order by lower(m.nome), m.id`,
      );
      return r.rows;
    },
    async gravarMarca(id, m) {
      esquecerRetratoCatalogo(ctx.usuario.tenant_id);
      const gravou = await db
        .query(
          `insert into catalogo.marca_concorrente (id, tenant_id, nome, ativo, external_id)
           values ($1::uuid, plataforma.tenant_atual(), $2, $3, $4)
           on conflict (id) do update set nome = excluded.nome, ativo = excluded.ativo, external_id = excluded.external_id
             where catalogo.marca_concorrente.deleted_at is null`,
          [id, m.nome, m.ativo, m.external_id],
        )
        .catch((e: unknown) => {
          const err = e as { code?: string; constraint?: string };
          if (err.code === '23505' && err.constraint === 'marca_concorrente_nome_uk') throw new ErroRegraNegocio('RN-CAT-13', `Já existe a marca "${m.nome}". Use a que existe ou escolha outro nome.`, { campo: 'nome' });
          if (err.code === '23505' && err.constraint === 'marca_concorrente_external_uk') throw new ErroRegraNegocio('RN-CAT-13', 'Este código do ERP já está em outra marca. Confira o código e salve de novo.', { campo: 'external_id' });
          // 42501: o id existe em OUTRO tenant (linha invisível pela RLS no conflito); trata como id em uso, sem dizer de quem
          if (err.code === '42501') return null;
          throw e;
        });
      // 0 linhas = o id é de uma marca apagada deste tenant (o `where deleted_at is null` do upsert não grava); 42501 = de outro tenant
      if (gravou === null || gravou.rowCount === 0) return false;
      // retrato do nome e toque nas referências (sync: some/volta conforme a marca estiver ativa, ADR 0034 §6), na mesma transação
      await db.query(`update catalogo.produto_referencia set marca_nome = $2 where marca_id = $1::uuid and deleted_at is null`, [id, m.nome.trim().slice(0, 120)]);
      return true;
    },
    async ativosNoCore(produtoIds) {
      const ativos = new Set<string>();
      if (produtoIds.length === 0) return ativos;
      for (let i = 0; i < produtoIds.length; i += LOTE_CONSULTA) {
        const r = await tx.consultar(CONSULTA_CADASTRO_RESUMO, { cliente_ids: [], usuario_ids: [], produto_ids: produtoIds.slice(i, i + LOTE_CONSULTA) });
        for (const p of r.produtos) {
          if (p.ativo) ativos.add(p.id);
        }
      }
      return ativos;
    },
    async arvoreCatalogo() {
      return lerArvore(db);
    },
    async dadosExportacao() {
      const { nos, vinculos } = await lerArvore(db);
      const rel = await db.query<{ produto_id: string; relacionado_id: string }>(
        `select produto_id, relacionado_id from catalogo.produto_relacao where tipo = 'complementar' and ativo and deleted_at is null order by produto_id, ordem, id`,
      );
      const ofereceJunto = new Map<string, string[]>();
      for (const r of rel.rows) {
        let lista = ofereceJunto.get(r.produto_id);
        if (!lista) {
          lista = [];
          ofereceJunto.set(r.produto_id, lista);
        }
        lista.push(r.relacionado_id);
      }
      return { nos, vinculos, ofereceJunto };
    },
    async extrasFicha(produtoId) {
      const rel = await db.query<{ relacionado_id: string }>(
        `select relacionado_id from catalogo.produto_relacao where produto_id = $1::uuid and tipo = 'complementar' and ativo and deleted_at is null order by ordem, id limit 5`,
        [produtoId],
      );
      const cadastro = new Map((await cadastroDoCore(tx, rel.rows.map((x) => x.relacionado_id))).map((p) => [p.id, p]));
      const ofereceJunto = rel.rows.flatMap((x) => {
        const p = cadastro.get(x.relacionado_id);
        return p && p.ativo ? [{ produto_id: p.id, erp_code: p.sku, description: p.nome }] : [];
      });
      const et = await db.query<{ etiquetas: string[] }>(`select etiquetas from catalogo.produto_conteudo where produto_id = $1::uuid and deleted_at is null`, [produtoId]);
      return { ofereceJunto, etiquetas: et.rows[0]?.etiquetas ?? [] };
    },
    async filiaisDaTela() {
      const r = await filiaisDaCarteiraNoCore(tx.consultar);
      return { padraoId: r.filialPadrao, filiais: [...r.filiais.values()].filter((f) => f.ativo).map((f) => ({ id: f.id, nome: f.nome, padrao: f.id === r.filialPadrao })) };
    },
    async tabelasPreco(filialId) {
      // RN-CORE-39 / RN-CAT-20: contagem dos itens vivos (por produto + unidade) na filial escolhida
      const r = await db.query<{ id: string; codigo: string; nome: string; ativo: boolean; itens: string }>(
        `select t.id, t.codigo, t.nome, t.ativo,
                (select count(*) from catalogo.tabela_preco_item i where i.tabela_preco_id = t.id and i.filial_id = $1::uuid and i.deleted_at is null) as itens
           from catalogo.tabela_preco t where t.deleted_at is null order by lower(t.nome), t.id`,
        [filialId],
      );
      return r.rows.map((x) => ({ id: x.id, codigo: x.codigo, nome: x.nome, ativo: x.ativo, itens: Number(x.itens) }));
    },
    async precosUnidade(tabelaId, filialId) {
      // RN-CAT-20 / RN-VEN-15: devolve todos os preços cadastrados (unidade base e Caixa Master) da tabela na filial
      const r = await db.query<{ produto_id: string; unidade: string; preco_cents: number; vigencia_inicio: string | null; vigencia_fim: string | null }>(
        `select produto_id, unidade, preco_cents::float8 as preco_cents,
                to_char(vigencia_inicio at time zone 'UTC', ${UTC}) as vigencia_inicio, to_char(vigencia_fim at time zone 'UTC', ${UTC}) as vigencia_fim
           from catalogo.tabela_preco_item where tabela_preco_id = $1::uuid and filial_id = $2::uuid and deleted_at is null order by produto_id, unidade`,
        [tabelaId, filialId],
      );
      return r.rows;
    },
    async salvarPrecoItem(tabelaId, filialId, dados) {
      esquecerRetratoCatalogo(ctx.usuario.tenant_id);
      const unidade = dados.unidade.trim().toUpperCase();
      const existente = await db.query<{ id: string }>(
        `select id from catalogo.tabela_preco_item
          where tabela_preco_id = $1::uuid and filial_id = $2::uuid and produto_id = $3::uuid
            and upper(unidade) = $4 and deleted_at is null
          order by vigencia_inicio desc nulls last, id
          limit 1`,
        [tabelaId, filialId, dados.produto_id, unidade],
      );
      if (existente.rows[0]) {
        await db.query(
          `update catalogo.tabela_preco_item set preco_cents = $2::bigint, unidade = $3 where id = $1::uuid`,
          [existente.rows[0].id, dados.preco_cents, unidade],
        );
        return { id: existente.rows[0].id, criado: false };
      }
      const novo = await db.query<{ id: string }>(
        `insert into catalogo.tabela_preco_item (tenant_id, tabela_preco_id, filial_id, produto_id, unidade, preco_cents)
         values (plataforma.tenant_atual(), $1::uuid, $2::uuid, $3::uuid, $4, $5::bigint)
         returning id`,
        [tabelaId, filialId, dados.produto_id, unidade, dados.preco_cents],
      );
      return { id: novo.rows[0]!.id, criado: true };
    },
    async removerPrecoItem(tabelaId, filialId, produtoId, unidade) {
      esquecerRetratoCatalogo(ctx.usuario.tenant_id);
      const r = await db.query(
        `update catalogo.tabela_preco_item set deleted_at = now()
          where tabela_preco_id = $1::uuid and filial_id = $2::uuid and produto_id = $3::uuid
            and upper(unidade) = $4 and deleted_at is null`,
        [tabelaId, filialId, produtoId, unidade.trim().toUpperCase()],
      );
      return (r.rowCount ?? 0) > 0;
    },
    async faixas() {
      const r = await db.query<{ id: string; external_id: string | null; produto_id: string; medida: string | null; quantidade_minima: number; preco_unidade_cents: number; vigencia_inicio: string; vigencia_fim: string | null; tabela_preco_id: string | null; ativo: boolean }>(
        `select id, external_id, produto_id, medida, quantidade_minima::int as quantidade_minima, preco_unidade_cents::float8 as preco_unidade_cents,
                vigencia_inicio::text as vigencia_inicio, vigencia_fim::text as vigencia_fim, tabela_preco_id, ativo
           from catalogo.tabela_escalonada where deleted_at is null order by produto_id, medida nulls first, quantidade_minima, vigencia_inicio, id`,
      );
      return r.rows;
    },
    async salvarFaixa(id: string, f: SalvarFaixa) {
      const r = await db
        .query<{ criado: boolean }>(
          `insert into catalogo.tabela_escalonada (id, tenant_id, produto_id, medida, quantidade_minima, preco_unidade_cents, vigencia_inicio, vigencia_fim, tabela_preco_id, ativo)
           values ($1::uuid, plataforma.tenant_atual(), $2::uuid, $3, $4::int, $5::bigint, $6::date, $7::date, $8::uuid, $9)
           on conflict (id) do update set produto_id = excluded.produto_id, medida = excluded.medida, quantidade_minima = excluded.quantidade_minima,
             preco_unidade_cents = excluded.preco_unidade_cents, vigencia_inicio = excluded.vigencia_inicio, vigencia_fim = excluded.vigencia_fim,
             tabela_preco_id = excluded.tabela_preco_id, ativo = excluded.ativo, deleted_at = null
             where catalogo.tabela_escalonada.external_id is null
           returning (xmax = 0) as criado`,
          [id, f.produto_id, f.medida, f.quantidade_minima, f.preco_unidade_cents, f.vigencia_inicio, f.vigencia_fim, f.tabela_preco_id, f.ativo],
        )
        .catch((e: unknown) => {
          const err = e as { code?: string; constraint?: string };
          // a rota checa antes; a corrida cai aqui (tabela_escalonada_faixa_uk) e a tabela inexistente na FK
          if (err.code === '23505' && err.constraint === 'tabela_escalonada_faixa_uk') throw new ErroHttpModulo(409, 'FAIXA_EM_CONFLITO', 'Já existe uma faixa para este produto, medida, quantidade mínima, tabela e início de vigência.');
          if (err.code === '23503') throw new ErroHttpModulo(422, 'TABELA_PRECO_INEXISTENTE', 'A tabela de preço escolhida não existe mais. Atualize a lista e escolha outra.');
          throw e;
        });
      // nada devolvido = o id é de uma faixa do ERP (viva ou apagada): não reabre
      if (r.rows.length === 0) throw new ErroHttpModulo(409, 'FAIXA_DO_ERP', 'Esta faixa vem do ERP e é alterada lá. Cadastre outra faixa aqui se precisar de uma exceção.');
      return { criado: r.rows[0]?.criado ?? false };
    },
    async removerFaixa(id: string) {
      const r = await db.query(`update catalogo.tabela_escalonada set deleted_at = now() where id = $1::uuid and deleted_at is null`, [id]);
      return (r.rowCount ?? 0) > 0;
    },
    async salvarCadastroCatalogo(produtoId, c, em, versao) {
      esquecerRetratoCatalogo(ctx.usuario.tenant_id);
      // Ausente mantém o conjunto. Lista vazia explícita apaga todas as referências.
      if (c.referencias !== undefined) {
        const marcas = c.referencias.some((ref) => ref.marca_id !== null) ? await resolverMarcas(tx, db) : null;
        await substituirReferencias(db, produtoId, c.referencias.map((ref) => ({ ...ref, marca_nome: ref.marca_id ? marcas?.get(ref.marca_id)?.nome ?? null : null })), versao);
      }
      const r = await db.query<{ criado: boolean }>(
        `insert into catalogo.produto_conteudo (tenant_id, produto_id, aplicacoes, etiquetas, updated_at)
         values (plataforma.tenant_atual(), $1::uuid, $2, $3::text[], $4::timestamptz)
         on conflict (tenant_id, produto_id) where deleted_at is null
         do update set aplicacoes = excluded.aplicacoes, etiquetas = excluded.etiquetas
         where catalogo.produto_conteudo.aplicacoes is distinct from excluded.aplicacoes
            or catalogo.produto_conteudo.etiquetas is distinct from excluded.etiquetas
         returning (xmax = 0) as criado`,
        [produtoId, c.aplicacao?.trim() ? c.aplicacao.trim() : null, c.etiquetas.map((e) => e.trim()), em],
      );
      // oferece junto: relação complementar, até 5, na ordem recebida
      await db.query(`update catalogo.produto_relacao set deleted_at = now() where produto_id = $1::uuid and tipo = 'complementar' and deleted_at is null and relacionado_id <> all($2::uuid[])`, [
        produtoId,
        c.oferece_junto,
      ]);
      let posicao = 0;
      for (const outro of c.oferece_junto) {
        await db.query(
          `insert into catalogo.produto_relacao (tenant_id, produto_id, relacionado_id, tipo, ordem, ativo)
           values (plataforma.tenant_atual(), $1::uuid, $2::uuid, 'complementar', $3::int, true)
           on conflict (tenant_id, produto_id, relacionado_id, tipo) where deleted_at is null do update set ordem = excluded.ordem, ativo = true`,
          [produtoId, outro, posicao++],
        );
      }
      return { criado: r.rows[0]?.criado ?? false };
    },
    async sinonimos() {
      const guardado = SINONIMOS_CACHE.get(tenant);
      if (guardado && Date.now() - guardado.em < TTL_RETRATO_MS) return [...guardado.itens];
      const r = await db.query<{ id: string; termo: string; sinonimos: string[]; ativo: boolean; external_id: string | null }>(
        `select id, termo, sinonimos, ativo, external_id from catalogo.sinonimo where deleted_at is null order by lower(termo), id`,
      );
      const itens = r.rows.map((x): Sinonimo => ({ id: x.id, term: x.termo, synonyms: x.sinonimos, active: x.ativo, external_id: x.external_id }));
      if (SINONIMOS_CACHE.size >= MAX_TENANTS_RETRATO && !SINONIMOS_CACHE.has(tenant)) SINONIMOS_CACHE.delete(SINONIMOS_CACHE.keys().next().value!);
      SINONIMOS_CACHE.set(tenant, { em: Date.now(), itens });
      return [...itens];
    },
    async precos(clienteId, produtoIds, filialId) {
      if (produtoIds.length === 0) return { tabelaClienteId: null, itens: [] };
      if (clienteId === null) {
        // RN-VEN-01: sem cliente, a tabela ativa de mais itens vivos na filial (a padrão do tenant ou a escolhida), a mesma regra do app
        if (!filialId) return { tabelaClienteId: null, itens: [] };
        const contagem = await db.query<{ tabela_preco_id: string; codigo: string; ativo: boolean; itens: string }>(
          `select t.id as tabela_preco_id, t.codigo, t.ativo, count(*) as itens
             from catalogo.tabela_preco_item i
             join catalogo.tabela_preco t on t.tenant_id = i.tenant_id and t.id = i.tabela_preco_id and t.ativo and t.deleted_at is null
            where i.filial_id = $1::uuid and i.deleted_at is null
            group by t.id, t.codigo, t.ativo`,
          [filialId],
        );
        const tabelaId = tabelaPorContagem(
          contagem.rows.map((x) => ({ id: x.tabela_preco_id, codigo: x.codigo, ativo: x.ativo })),
          new Map(contagem.rows.map((x) => [x.tabela_preco_id, Number(x.itens)])),
        );
        if (!tabelaId) return { tabelaClienteId: null, itens: [] };
        const linhas = await db.query<{ produto_id: string; preco_cents: number; vigencia_inicio: string | null; vigencia_fim: string | null }>(
          `select produto_id, preco_cents::float8 as preco_cents,
                  to_char(vigencia_inicio at time zone 'UTC', ${UTC}) as vigencia_inicio,
                  to_char(vigencia_fim at time zone 'UTC', ${UTC}) as vigencia_fim
             from catalogo.tabela_preco_item
            where tabela_preco_id = $1::uuid and filial_id = $3::uuid and produto_id = any($2::uuid[]) and deleted_at is null`,
          [tabelaId, [...produtoIds], filialId],
        );
        const itens = precosDaTabelaSemCliente(
          tabelaId,
          linhas.rows.map((x) => ({ tabela_preco_id: tabelaId, produto_id: x.produto_id, preco_cents: x.preco_cents, vigencia_inicio: x.vigencia_inicio, vigencia_fim: x.vigencia_fim })),
        );
        return { tabelaClienteId: null, itens };
      }
      // RN-CAT-06: só a tabela viva e ativa do cliente
      const t = await db.query<{ tabela_preco_id: string }>(
        `select ct.tabela_preco_id
           from catalogo.cliente_tabela_preco ct
           join catalogo.tabela_preco t on t.tenant_id = ct.tenant_id and t.id = ct.tabela_preco_id and t.ativo and t.deleted_at is null
          where ct.cliente_id = $1::uuid and ct.deleted_at is null`,
        [clienteId],
      );
      const tabela = t.rows[0]?.tabela_preco_id ?? null;
      if (!tabela) return { tabelaClienteId: null, itens: [] };
      // RN-CORE-39: itens da filial do preço (a do cliente; a padrão se a tabela não tem item nenhum na filial dele)
      const filial = await filialDaTabela(db, tabela, await filialDoClienteNoCore(tx.consultar, clienteId));
      const r = await db.query<{ produto_id: string; preco_cents: number; vigencia_inicio: string | null; vigencia_fim: string | null }>(
        `select produto_id, preco_cents::float8 as preco_cents,
                to_char(vigencia_inicio at time zone 'UTC', ${UTC}) as vigencia_inicio,
                to_char(vigencia_fim at time zone 'UTC', ${UTC}) as vigencia_fim
           from catalogo.tabela_preco_item
          where tabela_preco_id = $1::uuid and filial_id = $3::uuid and produto_id = any($2::uuid[]) and deleted_at is null`,
        [tabela, [...produtoIds], filial.filialId],
      );
      const itens: ItemTabelaPreco[] = r.rows.map((x) => ({ price_table_id: tabela, product_id: x.produto_id, price_cents: x.preco_cents, valid_from: x.vigencia_inicio, valid_to: x.vigencia_fim }));
      return { tabelaClienteId: tabela, itens };
    },
    async promocoes() {
      return [];
    },
    async saldos(produtoIds) {
      const saida = new Map<string, StockByBranch[]>();
      if (produtoIds.length === 0) return saida;
      const filiais = (await filiaisDaCarteiraNoCore(tx.consultar)).filiais;
      const r = await db.query<{ produto_id: string; filial_id: string; deposito_id: string; quantidade: number; atualizado_em: Date | string | null }>(
        `select s.produto_id, d.filial_id, d.id as deposito_id, s.quantidade::float8 as quantidade,
                s.atualizado_erp_em as atualizado_em
           from catalogo.estoque_saldo s
           join catalogo.deposito d on d.tenant_id = s.tenant_id and d.id = s.deposito_id and d.ativo and d.deleted_at is null
          where s.produto_id = any($1::uuid[]) and s.deleted_at is null`,
        [[...produtoIds]],
      );
      const chaves = new Map<StockByBranch, string>();
      for (const x of r.rows) {
        let lista = saida.get(x.produto_id);
        if (!lista) {
          lista = [];
          saida.set(x.produto_id, lista);
        }
        const atualizado = x.atualizado_em instanceof Date ? x.atualizado_em.toISOString() : (x.atualizado_em ?? null);
        // RN-CORE-39: o saldo é da FILIAL do depósito (o domain soma os depósitos da mesma filial)
        const item: StockByBranch = { branch_id: x.filial_id, branch_name: nomeDaFilial(filiais, x.filial_id), quantity: Math.round(x.quantidade), updated_at: atualizado };
        chaves.set(item, `${x.filial_id}\0${x.deposito_id}`);
        lista.push(item);
      }
      for (const lista of saida.values()) {
        if (lista.length > 1) lista.sort((a, b) => (chaves.get(a)! < chaves.get(b)! ? -1 : chaves.get(a)! > chaves.get(b)! ? 1 : 0));
      }
      return saida;
    },
    async saldosPositivos(produtoIds) {
      const saida = new Map<string, StockByBranch[]>();
      if (produtoIds.length === 0) return saida;
      // A-2C-01: acima de 2.000 ids (ex.: vitrine completa), lê direto pelo índice parcial de saldos positivos sem serializar 20k UUIDs
      const filtroSet = produtoIds.length > 2_000 ? new Set(produtoIds) : null;
      const r = filtroSet
        ? await db.query<{ produto_id: string; filial_id: string }>(
            `select s.produto_id, d.filial_id
               from catalogo.estoque_saldo s
               join catalogo.deposito d on d.tenant_id = s.tenant_id and d.id = s.deposito_id and d.ativo and d.deleted_at is null
              where s.deleted_at is null and s.quantidade > 0`,
          )
        : await db.query<{ produto_id: string; filial_id: string }>(
            `select s.produto_id, d.filial_id
               from catalogo.estoque_saldo s
               join catalogo.deposito d on d.tenant_id = s.tenant_id and d.id = s.deposito_id and d.ativo and d.deleted_at is null
              where s.produto_id = any($1::uuid[]) and s.deleted_at is null and s.quantidade > 0`,
            [[...produtoIds]],
          );
      for (const x of r.rows) {
        if (filtroSet && !filtroSet.has(x.produto_id)) continue;
        let lista = saida.get(x.produto_id);
        if (!lista) {
          lista = [];
          saida.set(x.produto_id, lista);
        }
        lista.push({ branch_id: x.filial_id, branch_name: '', quantity: 1, updated_at: null });
      }
      return saida;
    },
    async filialDoCliente(clienteId) {
      return (await filialDoClienteNoCore(tx.consultar, clienteId)).filialCliente;
    },
    async filiaisDeVenda() {
      return filiaisDeVendaDoProprioUsuario(tx.consultar, ctx.usuario.id);
    },
    async conteudo(produtoId) {
      const c = await db.query<{ descricao: string | null; argumentos_venda: string | null; faq: { pergunta: string; resposta: string }[]; updated_at: string }>(
        `select descricao, argumentos_venda, faq, to_char(updated_at at time zone 'UTC', ${UTC}) as updated_at
           from catalogo.produto_conteudo where produto_id = $1::uuid and deleted_at is null`,
        [produtoId],
      );
      const m = await db.query<{ id: string; tipo: 'foto' | 'video' | 'pdf'; url: string | null; arquivo_id: string | null; titulo: string | null; ordem: number }>(
        `select id, tipo, url, arquivo_id, titulo, ordem from catalogo.produto_midia where produto_id = $1::uuid and deleted_at is null order by ordem, id`,
        [produtoId],
      );
      const midias: MidiaProduto[] = m.rows.map((x) => ({ id: x.id, type: x.tipo, url: x.url ?? `/v1/arquivos/${x.arquivo_id}`, title: x.titulo, order: x.ordem }));
      const l = c.rows[0];
      if (!l) return { conteudo: null, midias };
      return {
        conteudo: { description: l.descricao, selling_points: quebrar(l.argumentos_venda), faq: l.faq.map((f) => ({ question: f.pergunta, answer: f.resposta })), updated_at: l.updated_at },
        midias,
      };
    },
    async usoIa(dia) {
      const r = await db.query<{ n: number }>(`select catalogo.consultas_ia_do_dia($1::uuid, $2::timestamptz) as n`, [ctx.usuario.id, ctx.agora().toISOString()]);
      return { dia, consultas: Number(r.rows[0]?.n ?? 0) };
    },
    async debitarIa(_dia, limite) {
      // RN-CAT-03: incremento atômico e condicional no banco; nulo = limite atingido (ou IA desligada)
      const r = await db.query<{ n: number | null }>(`select catalogo.debitar_cota_ia($1::uuid, $2::int, $3::timestamptz) as n`, [ctx.usuario.id, limite, ctx.agora().toISOString()]);
      return r.rows[0]?.n != null;
    },
    async registrarBusca(r) {
      // RF-CAT-07: termo normalizado, sem texto livre; 'nenhum' (sem interpretação) conta como regras
      await db.query(
        `insert into catalogo.busca_log (tenant_id, usuario_id, termo, origem, resultados, ocorrido_em)
         values (plataforma.tenant_atual(), $1::uuid, left($2, 200), $3, $4::int, $5::timestamptz)`,
        [ctx.usuario.id, r.termo, r.interpretado_por === 'llm' ? 'llm' : 'regras', r.resultados, r.em],
      );
    },
    async termosSemResultado(desde, limite) {
      const r = await db.query<{ termo: string; n: number; ultimo: string }>(
        `select termo, count(*)::int as n, to_char(max(ocorrido_em) at time zone 'UTC', ${UTC}) as ultimo
           from catalogo.busca_log where resultados = 0 and ocorrido_em >= $1::timestamptz and deleted_at is null
          group by termo order by n desc, max(ocorrido_em) desc, termo limit $2::int`,
        [desde, limite],
      );
      return r.rows.map((x) => ({ term: x.termo, count: x.n, last_searched_at: x.ultimo }));
    },
    async salvarSinonimo(id, s) {
      SINONIMOS_CACHE.delete(tenant);
      // sinonimo_termo_uk (tenant, lower(termo)) vale também para inativo: a rota checa antes, a corrida cai aqui
      const r = await db
        .query<{ criado: boolean }>(
        `insert into catalogo.sinonimo (id, tenant_id, termo, sinonimos, ativo)
         values ($1::uuid, plataforma.tenant_atual(), $2, $3::text[], $4)
         on conflict (id) do update set termo = excluded.termo, sinonimos = excluded.sinonimos, ativo = excluded.ativo, deleted_at = null
         returning (xmax = 0) as criado`,
        [id, s.term, s.synonyms, s.active],
        )
        .catch((e: unknown) => {
          const err = e as { code?: string; constraint?: string };
          if (err.code === '23505' && err.constraint === 'sinonimo_termo_uk') {
            throw new ErroHttpModulo(409, 'SINONIMO_EM_CONFLITO', `Já existe um grupo para "${s.term}". Edite esse grupo antes de criar outro.`);
          }
          throw e;
        });
      return { criado: r.rows[0]?.criado ?? false };
    },
    async removerSinonimo(id) {
      SINONIMOS_CACHE.delete(tenant);
      const r = await db.query(`update catalogo.sinonimo set deleted_at = now() where id = $1::uuid and deleted_at is null`, [id]);
      return (r.rowCount ?? 0) > 0;
    },
    async marcarDestaque(produtoId, destaque) {
      esquecerRetratoCatalogo(ctx.usuario.tenant_id);
      await db.query(
        `insert into catalogo.produto_conteudo (tenant_id, produto_id, campanha, destaque) values (plataforma.tenant_atual(), $1::uuid, $2, $2)
         on conflict (tenant_id, produto_id) where deleted_at is null do update set campanha = excluded.campanha, destaque = excluded.destaque`,
        [produtoId, destaque],
      );
    },
    async definirFotoPrincipal(produtoId, arquivoId, titulo) {
      const atual = await db.query<{ arquivo_id: string | null }>(
        `select arquivo_id from catalogo.produto_midia where produto_id = $1::uuid and principal and tipo = 'foto' and deleted_at is null limit 1`,
        [produtoId],
      );
      if (atual.rows[0]?.arquivo_id === arquivoId) return { alterou: false };
      esquecerRetratoCatalogo(ctx.usuario.tenant_id);
      await definirFotoPrincipal({ db, publicar: tx.publicar }, ctx.usuario.tenant_id, produtoId, { id: randomUUID(), arquivoId, titulo: titulo ?? null }, ctx.agora());
      return { alterou: true };
    },
    async salvarConteudo(produtoId, c, em) {
      esquecerRetratoCatalogo(ctx.usuario.tenant_id);
      const r = await db.query<{ criado: boolean }>(
        `insert into catalogo.produto_conteudo (tenant_id, produto_id, descricao, argumentos_venda, faq, updated_at, aplicacoes)
         values (plataforma.tenant_atual(), $1::uuid, $2, $3, $4::jsonb, $5::timestamptz, $6)
         on conflict (tenant_id, produto_id) where deleted_at is null
         do update set descricao = excluded.descricao, argumentos_venda = excluded.argumentos_venda, faq = excluded.faq,
                       aplicacoes = case when $7::boolean then excluded.aplicacoes else catalogo.produto_conteudo.aplicacoes end
         returning (xmax = 0) as criado`,
        [produtoId, c.description, c.selling_points.join('\n'), JSON.stringify(c.faq.map((f) => ({ pergunta: f.question, resposta: f.answer }))), em, c.aplicacao?.trim() ? c.aplicacao.trim() : null, c.aplicacao !== undefined],
      );
      // atributos: a lista enviada substitui a anterior (sai o que não veio, entra ou atualiza o que veio)
      await db.query(`update catalogo.produto_atributo set deleted_at = now() where produto_id = $1::uuid and deleted_at is null and nome <> all($2::text[])`, [
        produtoId,
        c.attributes.map((a) => a.name),
      ]);
      let ordem = 0;
      for (const a of c.attributes) {
        await db.query(
          `insert into catalogo.produto_atributo (tenant_id, produto_id, nome, valor, ordem) values (plataforma.tenant_atual(), $1::uuid, $2, $3, $4::int)
           on conflict (tenant_id, produto_id, nome) where deleted_at is null do update set valor = excluded.valor, ordem = excluded.ordem`,
          [produtoId, a.name, a.value, ordem++],
        );
      }
      return { criado: r.rows[0]?.criado ?? false };
    },
    };
  };
}
