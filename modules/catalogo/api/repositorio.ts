/**
 * Repositório do Catálogo na API (T-0052): o que as rotas leem e gravam, atrás de uma interface. Duas implementações:
 * - `criarRepositorioMemoria` (este arquivo): testes do módulo e base demo sem banco; isolada por tenant (RN-CAT-01).
 * - `criarRepositorioPostgres` (`repositorio-postgres.ts`): preço real (0008) e cadastro base pela consulta do Core
 *   (ADR 0012); estoque, conteúdo, sinônimos, cota de IA e registro de buscas pelas tabelas da 0013 (RLS do tenant).
 * Toda leitura/escrita acontece dentro de `ctx.comTenant` (RLS do tenant do token); a fábrica recebe o cliente e a
 * transação da requisição.
 */
import { ErroRegraNegocio, type ClienteBanco, type ContextoBase, type TransacaoTenant } from '@macuxi/platform-sdk';
import { REFERENCIAS_FICHA_ANTIGA } from '../contracts';
import type { ItemTabelaPreco, MidiaProduto, OfereceJunto, Promocao, Referencia, SalvarCadastroCatalogo, SalvarConteudo, SalvarFaixa, SalvarSinonimo, Sinonimo, StockByBranch, TermoSemResultado } from '../contracts';
import type { NoCatalogo, VinculoProdutoNo } from '../domain/arvore';
import { agruparTermosSemResultado, type ConteudoGuardado, type RegistroBusca } from '../domain/conteudo';
import type { LinhaEscalonada } from '../domain/escalonada';
import type { FiliaisDoUsuario } from '../domain/estoque-campo';
import { precosDaFilialSemCliente } from '../domain/preco-filial';
import type { UsoIa } from '../domain/limite-ia';
import type { ProdutoCatalogo } from '../domain/vitrine';
import { compararPtBr } from '@macuxi/comum/ordem';

export interface PrecosDoCliente {
  /** Tabela ativa do cliente; nula = cliente sem tabela (ou sem cliente). */
  tabelaClienteId: string | null;
  /** Itens da tabela do cliente para os produtos pedidos (sem cliente: itens da tabela padrão, se o tenant tiver). */
  itens: ItemTabelaPreco[];
}

export interface RegistroBuscaNovo extends RegistroBusca {
  interpretado_por: 'llm' | 'regras' | 'nenhum';
}

export type VersaoFicha = 'antiga' | 'ampliada';

/** O BKO antigo recebe até três referências com marca. Verifique o conjunto atual dentro da substituição. */
export function validarFichaParaSubstituir(versao: VersaoFicha, quantidade: number, atuais: readonly Pick<Referencia, 'marca_id'>[]): void {
  if (versao === 'antiga' && quantidade <= REFERENCIAS_FICHA_ANTIGA && (atuais.length > REFERENCIAS_FICHA_ANTIGA || atuais.some((r) => r.marca_id === null))) {
    throw new ErroRegraNegocio('RN-CAT-09', 'Esta ficha não carregou todas as referências. Atualize a página e abra o produto de novo.', { campo: 'referencias' });
  }
}

export interface RepositorioCatalogo {
  /** Todos os produtos do tenant (ativos e inativos) com o enriquecimento do Catálogo. */
  produtos(): Promise<ProdutoCatalogo[]>;
  /**
   * T-0119: o mesmo que `produtos()`, do retrato em memória do tenant (renovado a cada 60 s e a cada gravação do Catálogo). A lista
   * devolvida NÃO pode ser alterada; é o mesmo objeto entre pedidos (a busca guarda o índice dela). Opcional: sem ela, vale `produtos()`.
   */
  produtosEmCache?(): Promise<readonly ProdutoCatalogo[]>;
  produto(id: string): Promise<ProdutoCatalogo | null>;
  /** Nova leitura em lote das peças a propor, sem recorrer ao retrato em memória. */
  produtosAtuais?(ids: readonly string[]): Promise<readonly ProdutoCatalogo[]>;
  sinonimos(): Promise<Sinonimo[]>;
  /**
   * Sem cliente (`clienteId` nulo) vale a tabela da filial `filialId` (RN-VEN-01: a de mais itens nela; `precosDaFilialSemCliente`);
   * sem filial, nada vendável.
   */
  precos(clienteId: string | null, produtoIds: readonly string[], filialId?: string | null): Promise<PrecosDoCliente>;
  promocoes(produtoIds: readonly string[]): Promise<Promocao[]>;
  /** Saldos por produto em todas as filiais (o domínio filtra pelas do usuário). */
  saldos(produtoIds: readonly string[]): Promise<Map<string, StockByBranch[]>>;
  /** T-0119: saldos resumidos só com `quantidade > 0` (usa `estoque_saldo_positivo_ix`), para o corte rápido de candidatos. */
  saldosPositivos?(produtoIds: readonly string[]): Promise<Map<string, StockByBranch[]>>;
  /** Filial efetiva do cliente (RN-CORE-39; sem informação, a padrão). Quais filiais o usuário vê é de `domain/estoque-campo.ts`. */
  filialDoCliente(clienteId: string): Promise<string>;
  /** Filiais de VENDA do PRÓPRIO usuário (`core.filiais_do_usuario@1`, T-0176, RN-CORE-39): base de preço, estoque, filtro e folha de todo perfil. */
  filiaisDeVenda(): Promise<FiliaisDoUsuario>;
  conteudo(produtoId: string): Promise<{ conteudo: ConteudoGuardado | null; midias: MidiaProduto[] }>;
  /** RN-CAT-03: uso de IA do usuário no dia do tenant; `'indisponivel'` = sem onde guardar a cota (IA não é chamada). */
  usoIa(dia: string): Promise<UsoIa | null | 'indisponivel'>;
  /** RN-CAT-03: débito atômico condicional (`usadas < limite`); `false` = limite já atingido. */
  debitarIa(dia: string, limite: number): Promise<boolean>;
  /** RF-CAT-07: registro da busca (termo normalizado e nº de resultados; sem usuário). */
  registrarBusca(r: RegistroBuscaNovo): Promise<void>;
  termosSemResultado(desde: string, limite: number): Promise<TermoSemResultado[]>;
  /** Idempotente pelo `id` (cria ou substitui). */
  salvarSinonimo(id: string, s: SalvarSinonimo): Promise<{ criado: boolean }>;
  removerSinonimo(id: string): Promise<boolean>;
  marcarDestaque(produtoId: string, destaque: boolean): Promise<void>;
  salvarConteudo(produtoId: string, c: SalvarConteudo, em: string): Promise<{ criado: boolean }>;
  /** T-0097: foto principal do produto (aposenta a anterior e toca o conteúdo para o pull); repetir o mesmo arquivo não muda nada. */
  definirFotoPrincipal(produtoId: string, arquivoId: string, titulo?: string): Promise<{ alterou: boolean }>;
  /** T-0085: "oferece junto" (até 5, relação complementar viva e ativa) e etiquetas do produto, para a ficha. */
  extrasFicha(produtoId: string): Promise<{ ofereceJunto: OfereceJunto[]; etiquetas: string[] }>;
  /**
   * RN-CAT-09: marcas concorrentes do tenant, do cadastro do Catálogo (RN-CAT-13, ADR 0034), com ou sem o Promotor.
   */
  marcasConcorrentes(): Promise<Map<string, { nome: string; ativo: boolean }>>;
  /** RN-CAT-13 (T-0113): todas as marcas vivas, inclusive inativas, com a contagem de referências vivas; ordem `lower(nome), id`. */
  marcasCadastro(): Promise<MarcaGuardada[]>;
  /**
   * RN-CAT-13: cria ou altera a marca (idempotente pelo id) e, na MESMA transação, regrava `marca_nome` das referências dela
   * (renomear, inativar e reativar tocam o `updated_at` delas para o sync). A rota já validou nome e unicidade.
   * Devolve `false` (sem gravar nada) quando o id já é de uma marca apagada ou de outro tenant: a rota responde 409 ID_EM_USO,
   * sem publicar evento e sem revelar de quem é (não restaura marca apagada).
   */
  gravarMarca(id: string, m: { nome: string; ativo: boolean; external_id: string | null }): Promise<boolean>;
  /**
   * RN-CAT-01 (A-2C-05): confere no Core (`core.cadastro_resumo@1`) quais destes ids continuam ativos.
   * Evita servir produto recém-inativado que ainda está no retrato em cache (0 s de janela stale).
   */
  ativosNoCore?(produtoIds: readonly string[]): Promise<ReadonlySet<string>>;
  /** T-0085 fatia C: árvore, vínculos e "oferece junto" de todos os produtos, para a exportação do catálogo (RF-CAT-09). */
  dadosExportacao(): Promise<{ nos: NoCatalogo[]; vinculos: VinculoProdutoNo[]; ofereceJunto: Map<string, string[]> }>;
  /** A-2C-01: apenas nós e vínculos da árvore (para hierarquia e vitrine por nó, sem ler `produto_relacao`). */
  arvoreCatalogo?(): Promise<{ nos: NoCatalogo[]; vinculos: VinculoProdutoNo[] }>;
  /**
   * T-0085 K9: substitui aplicação, referências, "oferece junto" e etiquetas do produto de uma vez (a rota já validou com
   * `validarCadastroCatalogo`). Grava `codigo_compacto` com `codigoCompacto` do domain.
   */
  salvarCadastroCatalogo(produtoId: string, c: SalvarCadastroCatalogo, em: string, versao?: VersaoFicha): Promise<{ criado: boolean }>;
  /** T-0089 / Frente B: tabelas vivas com a contagem de itens por unidade. */
  tabelasPreco(filialId: string): Promise<TabelaPrecoBko[]>;
  /** Preços cadastrados (unidade base e Caixa Master) da tabela na filial pedida (RN-CAT-20 / RN-VEN-15, RN-CORE-39). */
  precosUnidade(tabelaId: string, filialId: string): Promise<PrecoUnidadeGuardado[]>;
  /** RN-CAT-20 / RN-VEN-15: grava preço próprio para (tabela, filial, produto, unidade). */
  salvarPrecoItem(tabelaId: string, filialId: string, dados: { produto_id: string; unidade: string; preco_cents: number }): Promise<{ id: string; criado: boolean }>;
  /** RN-CAT-20 / RN-VEN-15: remove preço próprio de uma unidade (ex.: Caixa Master voltando ao cálculo automático). */
  removerPrecoItem(tabelaId: string, filialId: string, produtoId: string, unidade: string): Promise<boolean>;
  /** RN-CORE-39: filial padrão e filiais do tenant (`core.filiais@1`), para a tela escolher a filial dos preços. */
  filiaisDaTela(): Promise<{ padraoId: string; filiais: { id: string; nome: string; padrao: boolean }[] }>;
  /** RN-VEN-23: todas as faixas vivas (qualquer vigência, ativas ou não). */
  faixas(): Promise<FaixaGuardada[]>;
  salvarFaixa(id: string, f: SalvarFaixa): Promise<{ criado: boolean }>;
  /** Remove (soft delete); falso se não existia. */
  removerFaixa(id: string): Promise<boolean>;
}

/** Marca concorrente (Marcas concorrentes) com o número de referências vivas que a usam. */
export interface MarcaGuardada {
  id: string;
  nome: string;
  ativo: boolean;
  external_id: string | null;
  referencias: number;
}

/** Faixa guardada: a linha do domain + id e `external_id` (nulo = cadastrada à mão no BKO). */
export type FaixaGuardada = LinhaEscalonada & { id: string; external_id: string | null };
export interface TabelaPrecoBko {
  id: string;
  codigo: string;
  nome: string;
  ativo: boolean;
  itens: number;
}
export interface PrecoUnidadeGuardado {
  produto_id: string;
  unidade?: string | null;
  preco_cents: number;
  vigencia_inicio: string | null;
  vigencia_fim: string | null;
}

/** Filial padrão do repositório em memória (testes e demo sem banco). */
export const FILIAL_PADRAO_MEMORIA = '0f000000-0000-4000-8000-0000000000a0';

/** Fábrica por requisição (dentro de `ctx.comTenant`). */
export type FabricaRepositorio = (ctx: ContextoBase, db: ClienteBanco, tx: TransacaoTenant) => RepositorioCatalogo;

// ---------------------------------------------------------------------------------------------------------------
// Implementação em memória (testes e demo sem banco)

export interface DadosTenantMemoria {
  produtos: ProdutoCatalogo[];
  /** Marcas concorrentes do Catálogo (id → nome e ativo). */
  marcas?: Map<string, { nome: string; ativo: boolean }>;
  /** `external_id` das marcas (memória). */
  marcasExternas?: Map<string, string | null>;
  /** ids que o banco recusaria no insert (marca apagada ou de outro tenant): `gravarMarca` devolve false */
  marcasIdsEmUso?: Set<string>;
  /** Referências por produto (memória), só para contar o uso da marca. */
  referencias?: Map<string, { marca_id: string }[]>;
  /** "Oferece junto" por produto (ids na ordem) e etiquetas por produto. */
  ofereceJunto?: Map<string, string[]>;
  etiquetas?: Map<string, string[]>;
  sinonimos?: Sinonimo[];
  /** T-0089: tabelas de preço (BKO) e tabela escalonada. */
  tabelas?: { id: string; codigo: string; nome: string; ativo: boolean }[];
  faixas?: FaixaGuardada[];
  /** Árvore do catálogo e vínculos produto → nó (exportação). */
  nos?: NoCatalogo[];
  vinculos?: VinculoProdutoNo[];
  itensPreco?: ItemTabelaPreco[];
  /** Filiais do tenant (memória); ausente = só a padrão `FILIAL_PADRAO_MEMORIA`. Item sem `filial_id` é da padrão. */
  filiaisDaTela?: { padraoId: string; filiais: { id: string; nome: string; padrao: boolean }[] };
  promocoes?: Promocao[];
  /** cliente_id → tabela_preco_id. */
  tabelaDoCliente?: Record<string, string>;
  saldos?: Map<string, StockByBranch[]>;
  /** cliente_id → filial efetiva (ausente = a primeira filial de venda do usuário, ou a padrão). */
  filialDoCliente?: Record<string, string>;
  /** usuario_id → filiais de venda do próprio usuário (`core.filiais_do_usuario@1`); ausente = a filial padrão (como o banco de teste); lista vazia = sem filial (bloqueado). */
  filiaisDeVenda?: Record<string, string[]>;
  conteudos?: Map<string, ConteudoGuardado>;
  midias?: Map<string, MidiaProduto[]>;
  /** Sem onde guardar a cota (simula banco sem a 0013). */
  semCotaIa?: boolean;
}

export interface EstadoMemoria {
  dados: DadosTenantMemoria;
  /** `${usuario}:${dia}` → consultas usadas. */
  usoIa: Map<string, number>;
  buscas: RegistroBuscaNovo[];
}

/** Repositório em memória por tenant: um tenant nunca enxerga o outro (RN-CAT-01). Devolve a fábrica e o estado (para os testes). */
export function criarRepositorioMemoria(porTenant: Record<string, DadosTenantMemoria>): { fabrica: FabricaRepositorio; estado: (tenant: string) => EstadoMemoria } {
  const estados = new Map<string, EstadoMemoria>();
  const estado = (tenant: string): EstadoMemoria => {
    let e = estados.get(tenant);
    if (!e) {
      e = { dados: porTenant[tenant] ?? { produtos: [] }, usoIa: new Map(), buscas: [] };
      estados.set(tenant, e);
    }
    return e;
  };

  const fabrica: FabricaRepositorio = (ctx) => {
    const e = estado(ctx.usuario.tenant_id);
    const d = e.dados;
    const usuario = ctx.usuario.id;
    const copia = <T>(v: T): T => structuredClone(v);
    return {
      async produtos() {
        return copia(d.produtos);
      },
      async produto(id) {
        return copia(d.produtos.find((p) => p.id === id) ?? null);
      },
      async sinonimos() {
        return copia(d.sinonimos ?? []);
      },
      async precos(clienteId, produtoIds, filialId) {
        const ids = new Set(produtoIds);
        if (clienteId === null && filialId) {
          const padraoId = d.filiaisDaTela?.padraoId ?? FILIAL_PADRAO_MEMORIA;
          const daFilial = (d.itensPreco ?? []).filter((i) => i.price_table_id !== null && (i.filial_id ?? padraoId) === filialId);
          const tabelas = (d.tabelas ?? []).map((t) => ({ id: t.id, codigo: t.codigo, ativo: t.ativo }));
          const itens = precosDaFilialSemCliente(tabelas, daFilial.map((i) => ({ tabela_preco_id: i.price_table_id!, produto_id: i.product_id, preco_cents: i.price_cents, vigencia_inicio: i.valid_from ?? null, vigencia_fim: i.valid_to ?? null }))).filter((i) => ids.has(i.product_id));
          return { tabelaClienteId: null, itens: copia(itens) };
        }
        const tabela = clienteId === null ? null : (d.tabelaDoCliente?.[clienteId] ?? null);
        const itens = (d.itensPreco ?? []).filter((i) => ids.has(i.product_id) && i.price_table_id === tabela);
        return { tabelaClienteId: tabela, itens: copia(itens) };
      },
      async promocoes(produtoIds) {
        const ids = new Set(produtoIds);
        return copia((d.promocoes ?? []).filter((p) => ids.has(p.product_id)));
      },
      async saldos(produtoIds) {
        const ids = new Set(produtoIds);
        return new Map([...(d.saldos ?? new Map<string, StockByBranch[]>()).entries()].filter(([k]) => ids.has(k)).map(([k, v]) => [k, copia(v)]));
      },
      async filialDoCliente(clienteId) {
        return d.filialDoCliente?.[clienteId] ?? d.filiaisDeVenda?.[usuario]?.[0] ?? d.filiaisDaTela?.padraoId ?? FILIAL_PADRAO_MEMORIA;
      },
      async filiaisDeVenda() {
        const ids = [...(d.filiaisDeVenda?.[usuario] ?? [d.filiaisDaTela?.padraoId ?? FILIAL_PADRAO_MEMORIA])];
        return { filiaisVenda: ids, filialCadastro: ids[0] ?? null, semFilial: ids.length === 0 };
      },
      async conteudo(produtoId) {
        return { conteudo: copia(d.conteudos?.get(produtoId) ?? null), midias: copia(d.midias?.get(produtoId) ?? []) };
      },
      async usoIa(dia) {
        if (d.semCotaIa) return 'indisponivel';
        const n = e.usoIa.get(`${usuario}:${dia}`);
        return n === undefined ? null : { dia, consultas: n };
      },
      async debitarIa(dia, limite) {
        // atômico no event loop: lê e grava sem await no meio (como o UPDATE ... WHERE usadas < limite do banco)
        const k = `${usuario}:${dia}`;
        const n = e.usoIa.get(k) ?? 0;
        if (n >= limite) return false;
        e.usoIa.set(k, n + 1);
        return true;
      },
      async registrarBusca(r) {
        e.buscas.push({ ...r });
      },
      async termosSemResultado(desde, limite) {
        return agruparTermosSemResultado(e.buscas, desde, limite);
      },
      async salvarSinonimo(id, s) {
        const lista = (d.sinonimos ??= []);
        const i = lista.findIndex((x) => x.id === id);
        const novo: Sinonimo = { id, term: s.term, synonyms: [...s.synonyms], active: s.active };
        if (i >= 0) lista[i] = { ...lista[i], ...novo };
        else lista.push(novo);
        return { criado: i < 0 };
      },
      async removerSinonimo(id) {
        const lista = d.sinonimos ?? [];
        const i = lista.findIndex((x) => x.id === id);
        if (i < 0) return false;
        lista.splice(i, 1);
        return true;
      },
      async marcarDestaque(produtoId, destaque) {
        const p = d.produtos.find((x) => x.id === produtoId);
        if (p) p.campanha = destaque;
      },
      async definirFotoPrincipal(produtoId, arquivoId) {
        const p = d.produtos.find((x) => x.id === produtoId);
        const url = `/v1/arquivos/${arquivoId}`;
        if (!p || p.thumbnail_url === url) return { alterou: false };
        p.thumbnail_url = url;
        return { alterou: true };
      },
      async extrasFicha(produtoId) {
        const ids = d.ofereceJunto?.get(produtoId) ?? [];
        const ofereceJunto = ids.flatMap((id) => {
          const p = d.produtos.find((x) => x.id === id);
          return p ? [{ produto_id: p.id, erp_code: p.sku, description: p.nome }] : [];
        });
        return { ofereceJunto, etiquetas: [...(d.etiquetas?.get(produtoId) ?? [])] };
      },
      async marcasConcorrentes() {
        return new Map(d.marcas ?? []);
      },
      async marcasCadastro() {
        const refs = d.referencias ?? new Map<string, { marca_id: string }[]>();
        return [...(d.marcas ?? new Map()).entries()]
          .map(([id, m]) => ({ id, nome: m.nome, ativo: m.ativo, external_id: d.marcasExternas?.get(id) ?? null, referencias: [...refs.values()].flat().filter((r) => r.marca_id === id).length }))
          .sort((a, b) => compararPtBr(a.nome, b.nome) || a.id.localeCompare(b.id));
      },
      async gravarMarca(id, m) {
        if (d.marcasIdsEmUso?.has(id)) return false;
        (d.marcas ??= new Map()).set(id, { nome: m.nome, ativo: m.ativo });
        (d.marcasExternas ??= new Map()).set(id, m.external_id);
        return true;
      },
      async dadosExportacao() {
        return { nos: copia(d.nos ?? []), vinculos: copia(d.vinculos ?? []), ofereceJunto: new Map([...(d.ofereceJunto ?? new Map<string, string[]>()).entries()].map(([k, v]) => [k, [...v]])) };
      },
      async filiaisDaTela() {
        return d.filiaisDaTela ?? { padraoId: FILIAL_PADRAO_MEMORIA, filiais: [{ id: FILIAL_PADRAO_MEMORIA, nome: 'Filial padrão', padrao: true }] };
      },
      async tabelasPreco(filialId) {
        const padrao = (d.filiaisDaTela?.padraoId ?? FILIAL_PADRAO_MEMORIA) === filialId;
        const daFilial = (i: ItemTabelaPreco) => (i.filial_id ?? (d.filiaisDaTela?.padraoId ?? FILIAL_PADRAO_MEMORIA)) === filialId || (padrao && i.filial_id === undefined);
        return (d.tabelas ?? []).map((t) => ({ ...t, itens: (d.itensPreco ?? []).filter((i) => i.price_table_id === t.id && daFilial(i)).length }));
      },
      async precosUnidade(tabelaId, filialId) {
        const padraoId = d.filiaisDaTela?.padraoId ?? FILIAL_PADRAO_MEMORIA;
        return (d.itensPreco ?? [])
          .filter((i) => i.price_table_id === tabelaId && (i.filial_id ?? padraoId) === filialId)
          .map((i) => ({ produto_id: i.product_id, unidade: i.unit ?? null, preco_cents: i.price_cents, vigencia_inicio: i.valid_from ?? null, vigencia_fim: i.valid_to ?? null }));
      },
      async salvarPrecoItem(tabelaId, filialId, dados) {
        const lista = (d.itensPreco ??= []);
        const padraoId = d.filiaisDaTela?.padraoId ?? FILIAL_PADRAO_MEMORIA;
        const u = dados.unidade.trim().toUpperCase();
        const idx = lista.findIndex(
          (i) =>
            i.price_table_id === tabelaId &&
            (i.filial_id ?? padraoId) === filialId &&
            i.product_id === dados.produto_id &&
            (i.unit ?? 'UN').trim().toUpperCase() === u,
        );
        if (idx >= 0) {
          lista[idx] = { ...lista[idx]!, unit: u, price_cents: dados.preco_cents };
          return { id: `${tabelaId}:${dados.produto_id}:${u}`, criado: false };
        }
        lista.push({ price_table_id: tabelaId, filial_id: filialId, product_id: dados.produto_id, unit: u, price_cents: dados.preco_cents, valid_from: null, valid_to: null });
        return { id: `${tabelaId}:${dados.produto_id}:${u}`, criado: true };
      },
      async removerPrecoItem(tabelaId, filialId, produtoId, unidade) {
        const lista = d.itensPreco ?? [];
        const padraoId = d.filiaisDaTela?.padraoId ?? FILIAL_PADRAO_MEMORIA;
        const u = unidade.trim().toUpperCase();
        const idx = lista.findIndex(
          (i) =>
            i.price_table_id === tabelaId &&
            (i.filial_id ?? padraoId) === filialId &&
            i.product_id === produtoId &&
            (i.unit ?? 'UN').trim().toUpperCase() === u,
        );
        if (idx < 0) return false;
        lista.splice(idx, 1);
        return true;
      },
      async faixas() {
        return copia(d.faixas ?? []);
      },
      async salvarFaixa(id, f) {
        const lista = (d.faixas ??= []);
        const i = lista.findIndex((x) => x.id === id);
        const nova: FaixaGuardada = { id, external_id: i >= 0 ? lista[i]!.external_id : null, produto_id: f.produto_id, medida: f.medida, quantidade_minima: f.quantidade_minima, preco_unidade_cents: f.preco_unidade_cents, vigencia_inicio: f.vigencia_inicio, vigencia_fim: f.vigencia_fim, tabela_preco_id: f.tabela_preco_id, ativo: f.ativo };
        if (i >= 0) lista[i] = nova;
        else lista.push(nova);
        return { criado: i < 0 };
      },
      async removerFaixa(id) {
        const lista = d.faixas ?? [];
        const i = lista.findIndex((x) => x.id === id);
        if (i >= 0) lista.splice(i, 1);
        return i >= 0;
      },
      async salvarCadastroCatalogo(produtoId, c, _em, versao = 'ampliada') {
        const p = d.produtos.find((x) => x.id === produtoId);
        const criado = !!p && !p.aplicacao && (p.referencias ?? []).length === 0;
        const marcas = d.marcas ?? new Map();
        if (p) {
          if (c.referencias !== undefined) validarFichaParaSubstituir(versao, c.referencias.length, p.referencias ?? []);
          p.aplicacao = c.aplicacao?.trim() ?? '';
          if (c.referencias !== undefined) {
            p.referencias = c.referencias.flatMap<Referencia>((r) => {
              if (r.marca_id === null) return [{ marca_id: null, marca_nome: '', codigo: r.codigo.trim() }];
              const m = marcas.get(r.marca_id);
              return m ? [{ marca_id: r.marca_id, marca_nome: m.nome, codigo: r.codigo.trim() }] : [];
            });
          }
        }
        (d.ofereceJunto ??= new Map()).set(produtoId, [...c.oferece_junto]);
        (d.etiquetas ??= new Map()).set(produtoId, c.etiquetas.map((e) => e.trim()));
        return { criado };
      },
      async salvarConteudo(produtoId, c, em) {
        const conteudos = (d.conteudos ??= new Map());
        const criado = !conteudos.has(produtoId);
        conteudos.set(produtoId, { description: c.description, selling_points: [...c.selling_points], faq: c.faq.map((f) => ({ ...f })), updated_at: em });
        const p = d.produtos.find((x) => x.id === produtoId);
        if (p && c.aplicacao !== undefined) p.aplicacao = c.aplicacao?.trim() ?? '';
        if (p) p.atributos = c.attributes.map((a) => ({ ...a }));
        return { criado };
      },
    };
  };
  return { fabrica, estado };
}
