/**
 * Catálogo OFFLINE no aparelho (RF-CAT-02, T-0052): lê as linhas locais do sync (produto do Core; preço, estoque,
 * atributos, sinônimos e conteúdo do Catálogo) e roda o MESMO domain da API (vitrine, busca, ficha). Puro: recebe um
 * leitor (o motor de sync no app, um mapa nos testes); nada de React Native aqui.
 * Sem sinal a busca é textual (regras locais, sem IA) e vem com o aviso discreto `AVISO_BUSCA_OFFLINE`.
 */
import type { ConsultaTexto, DesfechoBusca, LinhaSync, Perfil, ResultadoBusca as ResultadoFts } from '@macuxi/platform-sdk';
import type { ClienteSync, FilialSync, ProdutoSync } from '@macuxi/core/contracts';
import type {
  CatalogoNoSync,
  ClienteTabelaPrecoSync,
  DepositoSync,
  EstoqueSaldoSync,
  EstoqueVisivel,
  FichaProduto,
  ItemTabelaPreco,
  ProdutoAtributoSync,
  ProdutoConteudoSync,
  ProdutoNoSync,
  ProdutoRelacaoSync,
  ProdutoReferenciaSync,
  Referencia,
  SinonimoSync,
  StockByBranch,
  TabelaPrecoItemSync,
  TabelaPrecoSync,
} from '../../contracts';
import { montarArvore, produtosDoNo, produtosVendaveisNaTabela, type Arvore, type VinculoProdutoNo } from '../../domain/arvore';
import { montarFicha, type ConteudoGuardado } from '../../domain/conteudo';
import { interpretarConsulta } from '../../domain/consulta';
import { AVISO_BUSCA_OFFLINE } from '../../domain/ia';
import { nomeMarcaDaReferencia, type MapaMarcas } from '../../domain/marcas';
import { parametrosDoTenant } from '../../domain/parametros';
import { filialDoClienteLocal, filialDoPreco, precosDaFilialSemCliente, type FilialLocalDoCliente } from '../../domain/preco-filial';
import { expandirSinonimos, type SinonimoDoTenant } from '../../domain/texto';
import { nomeDaFilialOuCodigo } from '../../domain/estoque';
import { filiaisDaFolha, filiaisDoEstoque, lerFiliaisDoUsuario, type FiliaisDoUsuario, type FiltroFilial } from '../../domain/estoque-campo';
import { podeVerPrecoEstoque } from '../../domain/visibilidade';
import { buscarProdutos, itemDaVitrine, listarVitrine, paginaDaOrdem, vocabularioDe, type ChipsVitrine, type ContextoVitrine, type PaginaProdutos, type ProdutoCatalogo } from '../../domain/vitrine';
import { codigoCompacto, paresColados } from '../../domain/ranking';
import { ordemDaVitrine } from '../../domain/vitrine-pagina';
import { definirVeiculos, fonteDoProduto, NomesDeVeiculo, nomesDeVeiculo, veiculosDe } from '../../domain/veiculos';

/** Id do índice FTS5 do Catálogo no aparelho (`app/indice.ts`). */
export const ID_INDICE_BUSCA = 'catalogo.produto';
/**
 * Acima disto a busca local pré-seleciona candidatos pelo FTS5 antes do ranking (abaixo, o ranking varre tudo).
 * T-0052-B4: o ranking do domain custa ~0,3 a 1 ms por produto no aparelho; com 500 produtos a varredura cabe no orçamento.
 */
export const LIMIAR_PRESELECAO_FTS = 500;
/** Candidatos que cada termo (com sinônimos) pede ao FTS5, em ordem de relevância (`bm25`). */
export const CANDIDATOS_POR_TERMO = 150;
/** Teto de candidatos que chegam ao ranking do domain. */
export const MAXIMO_CANDIDATOS = 400;
/**
 * T-0052 (R-20261105-142853): acima disto, consulta sem nenhum acerto no FTS5 (nem pelo prefixo de 4/3 letras) devolve
 * vazio sem varrer o catálogo (a varredura de 20 mil produtos levava ~93 s). Só vale quando TODAS as buscas disseram
 * `buscou: true`; qualquer `buscou: false` (módulo indisponível, erro, consulta curta) mantém a varredura.
 */
export const LIMIAR_SEM_VARREDURA = 5000;
/** RN-CAT-20: palavras derivadas de um nome de veículo que entram na consulta ao FTS5 (o resto o ranking ainda acha na varredura pequena). */
const MAXIMO_DERIVADAS_FTS = 40;

/** O que a busca local precisa do motor de sync (`useMotorSync().motor`). */
export interface LeitorLocal {
  linhas<L extends LinhaSync>(entidade: string): Promise<L[]>;
  buscar?(indice: string, consulta: ConsultaTexto): Promise<ResultadoFts[] | null>;
  /** Separa 'buscou e não achou' de 'não consegui buscar' (SDK). Sem ele, a regra do vazio sem varredura não se aplica. */
  buscarComDesfecho?(indice: string, consulta: ConsultaTexto): Promise<DesfechoBusca>;
  /**
   * Leituras do motor de sync (T-0052-B4, opcionais: sem elas — leitor de mapa dos testes — cai em `linhas`). Com as três
   * últimas o custo de ler o catálogo inteiro cai para uma vez por sync, e preço/estoque só dos candidatos.
   */
  linhasPorIds?<L extends LinhaSync>(entidade: string, ids: readonly string[]): Promise<L[]>;
  linhasPorCampo?<L extends LinhaSync>(entidade: string, campo: string, valores: readonly string[]): Promise<L[]>;
  contarLinhas?(entidade: string): Promise<number>;
  versaoLinhas?(entidade: string): number;
}

/**
 * Memória de uma posição, chaveada pela versão das linhas (`versaoLinhas`, única no processo: outro motor ou outro
 * usuário = outra versão). Guarda só o derivado (o SDK não guarda linhas; ADR 0003). Sem `versaoLinhas`, não memoriza.
 */
const chaveDasVersoes = (leitor: LeitorLocal, entidades: readonly string[]): string => entidades.map((e) => leitor.versaoLinhas!(e)).join('|');
function memorizar<T>(posicao: Map<string, { chave: string; valor: T }>, nome: string, leitor: LeitorLocal, entidades: readonly string[]) {
  return async (calcular: () => Promise<T>): Promise<T> => {
    if (!leitor.versaoLinhas) return calcular();
    // a versão é lida ANTES das linhas: se o sync gravar durante a leitura, a próxima busca relê
    const chave = chaveDasVersoes(leitor, entidades);
    const guardado = posicao.get(nome);
    if (guardado && guardado.chave === chave) return guardado.valor;
    const valor = await calcular();
    posicao.set(nome, { chave, valor });
    return valor;
  };
}
const memoria = new Map<string, { chave: string; valor: unknown }>();
const lembrar = <T>(nome: string, leitor: LeitorLocal, entidades: readonly string[], calcular: () => Promise<T>) =>
  memorizar(memoria as Map<string, { chave: string; valor: T }>, nome, leitor, entidades)(calcular);
/** O derivado já memorizado e ainda válido (mesma versão das linhas), sem calcular; `undefined` se não há. */
function lembrado<T>(nome: string, leitor: LeitorLocal, entidades: readonly string[]): T | undefined {
  if (!leitor.versaoLinhas) return undefined;
  const guardado = memoria.get(nome);
  return guardado && guardado.chave === chaveDasVersoes(leitor, entidades) ? (guardado.valor as T) : undefined;
}
/** Só para testes: esquece o que foi memorizado. */
export function esquecerMemoriaLocal(): void {
  memoria.clear();
  aplicacoesLidas.clear();
  versaoAplicacoesLidas = '';
  vocabularios = new WeakMap();
  ordemGuardada = null;
}
let vocabularios = new WeakMap<readonly ProdutoCatalogo[], ReturnType<typeof vocabularioDe>>();
export const vocabularioMemorizado = (produtos: readonly ProdutoCatalogo[]) => {
  let v = vocabularios.get(produtos);
  if (!v) {
    v = vocabularioDe(produtos);
    vocabularios.set(produtos, v);
  }
  return v;
};

export interface EntradaLocal {
  perfil: Perfil | null;
  /** Parâmetros crus do Catálogo (`useParametros('catalogo')`). */
  parametros: Readonly<Record<string, unknown>>;
  agora: string;
  clienteId: string | null;
  /** Fuso do tenant (ano civil das faixas abertas da aplicação); padrão America/Manaus. */
  fuso?: string;
  /** Usuário logado: a linha `usuario` do sync traz as filiais de venda (T-0176), base do estoque por filial. Ausente = sem a lista (estoque como recebido). */
  usuarioId?: string | null;
  /** Filtro de filial da tela (catalogo-campo-v2 §3): uma filial, `todas` ou nenhum (o padrão do perfil). */
  filtroFilial?: FiltroFilial;
}

const vivas = <L extends LinhaSync>(l: L[]) => l.filter((x) => !x.deleted_at);

/** RN-CORE-39: filial efetiva do cliente sobre as linhas locais de `cliente` e `filial` (Core, pull). Nulo = filiais ainda não sincronizadas. */
async function filialLocalDoCliente(leitor: LeitorLocal, clienteId: string): Promise<FilialLocalDoCliente | null> {
  const filiais = await leitor.linhas<FilialSync & LinhaSync>('filial');
  if (filiais.length === 0) return null;
  const [cliente] = leitor.linhasPorIds ? await leitor.linhasPorIds<ClienteSync & LinhaSync>('cliente', [clienteId]) : (await leitor.linhas<ClienteSync & LinhaSync>('cliente')).filter((c) => c.id === clienteId);
  return filialDoClienteLocal(cliente?.filial_id, filiais);
}

const SALDOS_DE_TODOS = 'saldosDeTodos';
const ENTIDADES_DOS_SALDOS = ['estoque_saldo', 'deposito', 'filial'] as const;
/** Filiais em que cada tabela de preço tem item vivo, memorizado por versão do sync (RN-CORE-39: base do fallback por tabela). */
function filiaisPorTabela(leitor: LeitorLocal): Promise<Map<string, Set<string>>> {
  return lembrar('filiaisPorTabela', leitor, ['tabela_preco_item'], async () => {
    const mapa = new Map<string, Set<string>>();
    for (const i of vivas(await leitor.linhas<TabelaPrecoItemSync & LinhaSync>('tabela_preco_item'))) {
      if (!i.filial_id) continue;
      const set = mapa.get(i.tabela_preco_id) ?? new Set<string>();
      set.add(i.filial_id);
      mapa.set(i.tabela_preco_id, set);
    }
    return mapa;
  });
}

/** Nome do cliente para o voltar da faixa (fantasia, senão razão social); nulo = não está no aparelho. */
export async function nomeDoClienteLocal(leitor: LeitorLocal, clienteId: string): Promise<string | null> {
  const [c] = leitor.linhasPorIds ? await leitor.linhasPorIds<ClienteSync & LinhaSync>('cliente', [clienteId]) : (await leitor.linhas<ClienteSync & LinhaSync>('cliente')).filter((x) => x.id === clienteId);
  return c ? c.nome_fantasia || c.razao_social : null;
}

/** RN-VEN-01 (T-0173): itens da tabela da filial padrão (a de mais itens nela), memorizados por versão do sync; vazio = "Sem preço". */
function itensDaFilialPadrao(leitor: LeitorLocal): Promise<ItemTabelaPreco[]> {
  return lembrar('itensFilialPadrao', leitor, ['tabela_preco_item', 'tabela_preco', 'filial'], async () => {
    const padrao = vivas(await leitor.linhas<FilialSync & LinhaSync>('filial')).find((f) => f.padrao)?.id;
    if (!padrao) return [];
    const daFilial = vivas(await leitor.linhas<TabelaPrecoItemSync & LinhaSync>('tabela_preco_item')).filter((i) => i.filial_id === padrao);
    return precosDaFilialSemCliente(
      vivas(await leitor.linhas<TabelaPrecoSync & LinhaSync>('tabela_preco')),
      daFilial.map((i) => ({ tabela_preco_id: i.tabela_preco_id, produto_id: i.produto_id, preco_cents: i.preco_cents, vigencia_inicio: i.vigencia_inicio ?? null, vigencia_fim: i.vigencia_fim ?? null })),
    );
  });
}

/**
 * Marcas concorrentes (cadastro do próprio Catálogo, entidade `marca_concorrente`; RN-CAT-09, RN-CAT-13, ADR 0034): a lista é
 * única do tenant, com ou sem o Promotor. Antes lia a `concorrente` do Promotor, que a API deixou de enviar. Sem a entidade
 * (primeiro sync): sem nome de marca a referência não aparece, salvo pelo retrato `marca_nome`.
 */
export async function marcasConcorrentesLocais(leitor: LeitorLocal): Promise<Map<string, { nome: string; ativo: boolean }>> {
  try {
    return new Map(vivas(await leitor.linhas<{ nome: string; ativo: boolean } & LinhaSync>('marca_concorrente')).map((c) => [c.id, { nome: c.nome, ativo: c.ativo }]));
  } catch {
    return new Map();
  }
}

interface BaseProdutosLocais {
  itens: ProdutoCatalogo[];
  sobDemanda: boolean;
  veiculos: NomesDeVeiculo;
}

/**
 * A-2C-04: leitura e montagem pesada (`produto`, `produto_atributo`, `produto_conteudo` + `nomesDeVeiculo`)
 * separada da resolução de `marca_concorrente`, para nunca reler 20k linhas nem recalcular veículos duas vezes.
 */
function baseProdutosLocais(leitor: LeitorLocal): Promise<BaseProdutosLocais> {
  return lembrar('produtos-base', leitor, ['produto', 'produto_atributo', 'produto_conteudo'], async () => {
    const produtos = vivas(await leitor.linhas<ProdutoSync & LinhaSync>('produto'));
    const atributos = vivas(await leitor.linhas<ProdutoAtributoSync & LinhaSync>('produto_atributo'));
    const conteudos = vivas(await leitor.linhas<ProdutoConteudoSync & LinhaSync>('produto_conteudo'));
    const porProduto = new Map<string, ProdutoAtributoSync[]>();
    for (const a of atributos) {
      let lista = porProduto.get(a.produto_id);
      if (!lista) {
        lista = [];
        porProduto.set(a.produto_id, lista);
      }
      lista.push(a);
    }
    const campanha = new Set<string>();
    const aplicacoes = new Map<string, string>();
    const descricoes = new Map<string, string>();
    for (const c of conteudos) {
      if (c.campanha) campanha.add(c.produto_id);
      if (c.aplicacao) aplicacoes.set(c.produto_id, c.aplicacao);
      if (c.descricao) descricoes.set(c.produto_id, c.descricao);
    }
    // catálogo grande com leitura por campo: a aplicação (até 20.000 caracteres por produto) não fica na memória; entra só dos candidatos (`comAplicacao`)
    const sobDemanda = !!leitor.linhasPorCampo && produtos.length > LIMIAR_PRESELECAO_FTS;
    const itens: ProdutoCatalogo[] = produtos.map((p) => {
      const attrs = porProduto.get(p.id);
      if (attrs && attrs.length > 1) attrs.sort((a, b) => a.ordem - b.ordem);
      return {
        id: p.id,
        sku: p.sku,
        ean: p.ean,
        external_id: p.external_id,
        nome: p.nome,
        marca: p.marca ?? '',
        categoria: p.categoria ?? '',
        unidade: p.unidade,
        ativo: p.ativo,
        atributos: attrs ? attrs.map((a) => ({ name: a.nome, value: a.valor })) : [],
        aplicacao: sobDemanda ? '' : aplicacoes.get(p.id) ?? '',
        descricao: descricoes.get(p.id) ?? '',
        referencias: [],
        thumbnail_url: null,
        campanha: campanha.has(p.id),
        vendas: 0,
      };
    });
    // RN-CAT-19: nomes de veículo da base inteira, calculados uma única vez por versão das linhas
    const veiculos = nomesDeVeiculo(itens.filter((m) => m.ativo).map((m) => ({ ...fonteDoProduto(m), aplicacao: aplicacoes.get(m.id) ?? '' })));
    return { itens, sobDemanda, veiculos };
  });
}

function referenciasBrutasLocais(leitor: LeitorLocal): Promise<ProdutoReferenciaSync[]> {
  return lembrar('referencias-brutas', leitor, ['produto_referencia'], async () =>
    vivas(await leitor.linhas<ProdutoReferenciaSync & LinhaSync>('produto_referencia')).sort((a, b) => a.ordem - b.ordem),
  );
}

/** Tenta reaproveitar o cache da aba (`'produtos'`), válido mesmo quando `marca_concorrente` está preenchida (A-2C-04). */
function produtosDaAbaEmMemoria(leitor: LeitorLocal, entidades: readonly string[]): ProdutoCatalogo[] | undefined {
  try {
    return lembrado<ProdutoCatalogo[]>('produtos', leitor, [...entidades, 'marca_concorrente']);
  } catch {
    return undefined;
  }
}

/** Produtos do Core enriquecidos com atributos, aplicação, referências cruzadas e campanha do Catálogo. */
export function produtosLocais(leitor: LeitorLocal, opcoes: { lerConcorrente?: boolean } = {}): Promise<ProdutoCatalogo[]> {
  const entidades = ['produto', 'produto_atributo', 'produto_conteudo', 'produto_referencia'];
  // C9 não consulta o cadastro de marcas. Sem marcas, a aba usa o mesmo retrato e a mesma contagem de veículos (RN-CAT-19).
  const retrato = () => lembrar('produtos-retrato', leitor, entidades, () => montarProdutosLocais(leitor, new Map()));
  if (opcoes.lerConcorrente === false) {
    // A-2C-04: se o retrato já foi montado (C9 primeiro), reutiliza; senão, se a aba já montou `'produtos'`
    // (inclusive quando `marca_concorrente` não é vazia — 100% das bases reais!), reutiliza diretamente em < 1 ms.
    const retratoGuardado = lembrado<ProdutoCatalogo[]>('produtos-retrato', leitor, entidades);
    if (retratoGuardado) return Promise.resolve(retratoGuardado);
    const abaGuardada = produtosDaAbaEmMemoria(leitor, entidades);
    if (abaGuardada) return Promise.resolve(abaGuardada);
    return retrato();
  }
  return lembrar('produtos', leitor, [...entidades, 'marca_concorrente'], async () => {
    const marcas = await marcasConcorrentesLocais(leitor);
    return marcas.size === 0 ? retrato() : montarProdutosLocais(leitor, marcas);
  });
}

async function montarProdutosLocais(leitor: LeitorLocal, marcas: MapaMarcas): Promise<ProdutoCatalogo[]> {
  const [base, refsBrutas] = await Promise.all([baseProdutosLocais(leitor), referenciasBrutasLocais(leitor)]);
  const referencias = new Map<string, Referencia[]>();
  for (const x of refsBrutas) {
    // concorrente legível: manda (inativa/ausente esconde); vendedor sem o Promotor: retrato marca_nome; sem retrato, sem marca (RN-CAT-09)
    const nome = nomeMarcaDaReferencia(x.marca_id, x.marca_nome, marcas);
    if (nome === null) continue;
    let lista = referencias.get(x.produto_id);
    if (!lista) {
      lista = [];
      referencias.set(x.produto_id, lista);
    }
    lista.push({ marca_id: x.marca_id, marca_nome: nome, codigo: x.codigo });
  }
  const montados = base.itens.map((p) => {
    const refs = referencias.get(p.id);
    return refs ? { ...p, referencias: refs } : { ...p };
  });
  if (base.sobDemanda) for (const m of montados) semAplicacaoCarregada.add(m);
  definirVeiculos(montados, base.veiculos);
  return montados;
}

/** Produtos montados sem a aplicação (catálogo grande); `comAplicacao` completa só os que o ranking vai ler. */
const semAplicacaoCarregada = new WeakSet<ProdutoCatalogo>();

/**
 * Aplicações já lidas dos candidatos (`produto_id` -> texto), válidas enquanto a versão de `produto_conteudo` não muda.
 * Teto de 800 entradas com LRU: a busca seguinte, que repete boa parte dos candidatos, não relê o SQLite.
 */
export const LIMITE_MEMO_APLICACOES_LIDAS = 800;
const aplicacoesLidas = new Map<string, string>();
let versaoAplicacoesLidas = '';

/** Completa a aplicação dos produtos dados (os candidatos da pré-seleção), lendo `produto_conteudo` por `produto_id`. */
export async function comAplicacao(leitor: LeitorLocal, produtos: readonly ProdutoCatalogo[]): Promise<ProdutoCatalogo[]> {
  const faltam = produtos.filter((p) => semAplicacaoCarregada.has(p));
  if (faltam.length === 0) return [...produtos];
  // a versão é lida ANTES das linhas (como em `memorizar`): sync durante a leitura = a próxima busca relê
  const versao = leitor.versaoLinhas ? String(leitor.versaoLinhas('produto_conteudo')) : null;
  if (versao === null || versao !== versaoAplicacoesLidas) {
    aplicacoesLidas.clear();
    versaoAplicacoesLidas = versao ?? '';
  }
  const aplicacoes = new Map<string, string>();
  const ids: string[] = [];
  for (const p of faltam) {
    const guardada = versao === null ? undefined : aplicacoesLidas.get(p.id);
    if (guardada === undefined) ids.push(p.id);
    else {
      aplicacoes.set(p.id, guardada);
      aplicacoesLidas.delete(p.id);
      aplicacoesLidas.set(p.id, guardada); // reinserção: o mais usado sai por último
    }
  }
  if (ids.length > 0) {
    const linhas =
      leitor.linhasPorCampo && ids.length <= MAXIMO_POR_CAMPO
        ? await leitor.linhasPorCampo<ProdutoConteudoSync & LinhaSync>('produto_conteudo', 'produto_id', ids)
        : await leitor.linhas<ProdutoConteudoSync & LinhaSync>('produto_conteudo');
    const lidas = new Map(vivas(linhas).filter((c) => c.aplicacao).map((c) => [c.produto_id, c.aplicacao!]));
    for (const id of ids) {
      const texto = lidas.get(id) ?? '';
      aplicacoes.set(id, texto);
      if (versao !== null) {
        aplicacoesLidas.set(id, texto);
        if (aplicacoesLidas.size > LIMITE_MEMO_APLICACOES_LIDAS) aplicacoesLidas.delete(aplicacoesLidas.keys().next().value!);
      }
    }
  }
  return produtos.map((p) => (semAplicacaoCarregada.has(p) ? { ...p, aplicacao: aplicacoes.get(p.id) ?? '' } : p));
}

export function sinonimosLocais(leitor: LeitorLocal): Promise<SinonimoDoTenant[]> {
  return lembrar('sinonimos', leitor, ['sinonimo'], async () =>
    vivas(await leitor.linhas<SinonimoSync & LinhaSync>('sinonimo')).map((s) => ({ term: s.termo, synonyms: s.sinonimos, active: s.ativo })),
  );
}

/** Acima disto (ex.: a vitrine inteira) ler tudo é mais barato que pedir por campo. */
const MAXIMO_POR_CAMPO = 1000;

/** Saldos por produto; o saldo é da FILIAL do depósito (RN-CORE-39: o domain soma os depósitos da mesma filial); depósito sem filial (pull antigo) fica como estava. */
function saldosPorProduto(depositos: ReadonlyMap<string, { nome: string; filial: string | null }>, nomesFilial: Readonly<Record<string, string>>, linhas: readonly EstoqueSaldoSync[]): Map<string, StockByBranch[]> {
  const saldos = new Map<string, StockByBranch[]>();
  for (const s of linhas) {
    const l = saldos.get(s.produto_id) ?? [];
    const dep = depositos.get(s.deposito_id);
    const filial = dep?.filial ?? s.deposito_id;
    l.push({ branch_id: filial, branch_name: nomeDaFilialOuCodigo(filial, (dep?.filial && nomesFilial[dep.filial]) || dep?.nome), quantity: Math.trunc(s.quantidade), updated_at: s.atualizado_em });
    saldos.set(s.produto_id, l);
  }
  return saldos;
}

/** RN-CAT-21: com o mapa de estoque de todos já guardado, a página usa a parte dos seus ids (não lê o estoque de novo). */
function saldosDaPagina(todos: Map<string, StockByBranch[]> | undefined, produtos: readonly ProdutoCatalogo[]): Map<string, StockByBranch[]> | undefined {
  if (!todos) return undefined;
  const parte = new Map<string, StockByBranch[]>();
  for (const p of produtos) {
    const l = todos.get(p.id);
    if (l) parte.set(p.id, l);
  }
  return parte;
}

/**
 * Preço e estoque locais do usuário. RN-CAT-05: o aparelho do promotor nem recebe preço (o pull devolve vazio); mesmo
 * assim, sem a permissão nada é lido. RN-CAT-06: tabela = a viva e ativa do cliente, sem cair em outra.
 */
export async function contextoLocal(leitor: LeitorLocal, e: EntradaLocal, produtos: readonly ProdutoCatalogo[], opcoes: { soEstoque?: boolean } = {}): Promise<ContextoVitrine> {
  const parametros = parametrosDoTenant(e.parametros);
  // sem usuário logado não há perfil para liberar preço (falha fechada): trata como promotor
  const perfil: Perfil = e.perfil ?? 'promotor';
  const base = { perfil, parametros, agora: e.agora, clienteId: e.clienteId };
  if (e.perfil === null) return { ...base, tabelaClienteId: null, itensPreco: [], promocoes: [], saldos: new Map(), filiais: [], filiaisFolha: [] };
  // RN-CAT-05 (revista): promotor sem direito ao preço lê o estoque, nunca o preço (as linhas de preço nem chegam ao aparelho)
  // RN-CAT-21: a ordem da vitrine só usa o estoque; com `soEstoque` o preço nem é lido (o cartão da página lê o seu depois)
  const lePreco = podeVerPrecoEstoque(perfil, parametros) && !opcoes.soEstoque;

  // só os candidatos (busca com FTS5) leem por campo; a vitrine inteira lê tudo (T-0052-B4)
  const porCampo = !!leitor.linhasPorCampo && produtos.length <= MAXIMO_POR_CAMPO;
  let tabelaClienteId: string | null = null;
  let itensPreco: ItemTabelaPreco[] = [];
  let filialDoCliente: FilialLocalDoCliente | null = null;
  let filialPreco: string | null = null;
  if (lePreco && e.clienteId) {
    const vinculos = porCampo
      ? await leitor.linhasPorCampo!<ClienteTabelaPrecoSync & LinhaSync>('cliente_tabela_preco', 'cliente_id', [e.clienteId])
      : await leitor.linhas<ClienteTabelaPrecoSync & LinhaSync>('cliente_tabela_preco');
    const vinculo = vivas(vinculos).find((v) => v.cliente_id === e.clienteId);
    const tabelas = !vinculo ? [] : leitor.linhasPorIds ? await leitor.linhasPorIds<TabelaPrecoSync & LinhaSync>('tabela_preco', [vinculo.tabela_preco_id]) : await leitor.linhas<TabelaPrecoSync & LinhaSync>('tabela_preco');
    const tabela = vinculo ? vivas(tabelas).find((t) => t.id === vinculo.tabela_preco_id && t.ativo) : undefined;
    if (tabela) {
      tabelaClienteId = tabela.id;
      // RN-CORE-39: filial do preço (cliente, ou padrão por fallback de tabela); "a tabela tem item na filial?" vem de uma varredura
      // memorizada por versão do sync (derivado pequeno: filiais por tabela), sem reler os itens a cada busca
      filialDoCliente = await filialLocalDoCliente(leitor, e.clienteId);
      if (filialDoCliente) {
        const comItens = await filiaisPorTabela(leitor);
        filialPreco = filialDoPreco({ tabelaId: tabela.id, filialCliente: filialDoCliente.filialCliente, filialPadrao: filialDoCliente.filialPadrao, filiaisComItens: [...(comItens.get(tabela.id) ?? [])] }).filialId;
      }
      const ids = new Set(produtos.map((p) => p.id));
      const linhasPreco = porCampo
        ? await leitor.linhasPorCampo!<TabelaPrecoItemSync & LinhaSync>('tabela_preco_item', 'produto_id', [...ids])
        : await leitor.linhas<TabelaPrecoItemSync & LinhaSync>('tabela_preco_item');
      itensPreco = vivas(linhasPreco)
        .filter((i) => i.tabela_preco_id === tabela.id && ids.has(i.produto_id) && (filialPreco === null || i.filial_id === undefined || i.filial_id === filialPreco))
        .map((i) => ({ price_table_id: tabela.id, product_id: i.produto_id, price_cents: i.preco_cents, valid_from: i.vigencia_inicio, valid_to: i.vigencia_fim }));
    }
  }
  // RN-VEN-01 (T-0173), sem cliente: preço da tabela da filial padrão (itens sem tabela no contexto = "padrão" do domain)
  if (lePreco && !e.clienteId) {
    const ids = new Set(produtos.map((p) => p.id));
    itensPreco = (await itensDaFilialPadrao(leitor)).filter((i) => ids.has(i.product_id));
  }
  const depositos = await lembrar('depositos', leitor, ['deposito'], async () => new Map(vivas(await leitor.linhas<DepositoSync & LinhaSync>('deposito')).map((d) => [d.id, { nome: d.nome, filial: d.filial_id ?? null }])));
  // nome da filial no rótulo do estoque (RN-CORE-39); sem as filiais no aparelho, o do depósito
  const nomesFilial: Readonly<Record<string, string>> = filialDoCliente?.nomes ?? (await lembrar('nomesFilial', leitor, ['filial'], async () => Object.fromEntries(vivas(await leitor.linhas<FilialSync & LinhaSync>('filial')).map((f) => [f.id, f.nome]))));
  const saldos = opcoes.soEstoque
    ? await lembrar(SALDOS_DE_TODOS, leitor, ENTIDADES_DOS_SALDOS, async () => saldosPorProduto(depositos, nomesFilial, vivas(await leitor.linhas<EstoqueSaldoSync & LinhaSync>('estoque_saldo'))))
    : saldosDaPagina(lembrado<Map<string, StockByBranch[]>>(SALDOS_DE_TODOS, leitor, ENTIDADES_DOS_SALDOS), produtos) ??
      saldosPorProduto(depositos, nomesFilial, vivas(porCampo ? await leitor.linhasPorCampo!<EstoqueSaldoSync & LinhaSync>('estoque_saldo', 'produto_id', produtos.map((p) => p.id)) : await leitor.linhas<EstoqueSaldoSync & LinhaSync>('estoque_saldo')));
  // o pull de estoque já vem filtrado pelas filiais da carteira (escopo do servidor, RN-CORE-39). Com cliente no contexto vale só a filial
  // dele (sem saldo nela = 0); sem cliente, todas as recebidas. A filial do cliente também vale sem tabela de preço.
  if (e.clienteId && !filialDoCliente) filialDoCliente = await filialLocalDoCliente(leitor, e.clienteId);
  // catalogo-campo-v2 §3 e §4: filiais do N e da folha (as de venda do usuário), a filial do cliente e o filtro da tela
  const doUsuario = await filiaisDoUsuarioLocal(leitor, e.usuarioId ?? null);
  if (doUsuario === null) return { ...base, tabelaClienteId, itensPreco, promocoes: [], saldos, filiais: filialDoCliente ? [filialDoCliente.filialCliente] : null };
  // RN-CORE-39: usuário sem filial = preço e estoque vazios
  if (doUsuario.semFilial) return { ...base, tabelaClienteId: null, itensPreco: [], promocoes: [], saldos, filiais: [], filiaisFolha: [] };
  const filiais = filiaisDoEstoque(doUsuario, { filialDoCliente: filialDoCliente?.filialCliente ?? null, filtro: e.filtroFilial ?? null });
  return { ...base, tabelaClienteId, itensPreco, promocoes: [], saldos, filiais, filiaisFolha: filiaisDaFolha(doUsuario), filialCadastro: doUsuario.filialCadastro, nomesFilial };
}

/** Filiais de venda da linha `usuario` do sync (T-0176, via `lerFiliaisDoUsuario`); `null` = sem a lista (emissor antigo ou usuário fora do aparelho). */
export async function filiaisDoUsuarioLocal(leitor: LeitorLocal, usuarioId: string | null): Promise<FiliaisDoUsuario | null> {
  if (!usuarioId) return null;
  const linhas = await lembrar('usuarioFiliais', leitor, ['usuario'], async () => new Map(vivas(await leitor.linhas<LinhaSync>('usuario')).map((u) => [u.id, lerFiliaisDoUsuario(u)] as const)));
  return linhas.get(usuarioId) ?? null;
}

/** Filial de CADASTRO do usuário e o nome dela, pelas linhas locais (`usuario` e `filial`); só para a faixa do Catálogo (decisão 2 do R-20261115-100000). */
export async function filialDeCadastroLocal(leitor: LeitorLocal, usuarioId: string | null): Promise<{ id: string; nome: string | null } | null> {
  const id = (await filiaisDoUsuarioLocal(leitor, usuarioId))?.filialCadastro ?? null;
  if (id === null) return null;
  const nomes = await lembrar('nomesFilial', leitor, ['filial'], async () => Object.fromEntries(vivas(await leitor.linhas<FilialSync & LinhaSync>('filial')).map((f) => [f.id, f.nome])));
  const nome = nomes[id];
  return { id, nome: nome || null };
}

/**
 * Decisão 4 do R-20261115-100000: na busca online o estoque mostrado é o do APARELHO (a mesma `filiaisDoEstoque` sobre o saldo local),
 * não o da API. Devolve o estoque local dos produtos pedidos; produto que o aparelho não tem fica de fora (o item segue como veio).
 */
export async function estoqueLocalDosProdutos(leitor: LeitorLocal, e: EntradaLocal, ids: readonly string[]): Promise<Map<string, EstoqueVisivel | null>> {
  const quer = new Set(ids);
  const produtos = (await produtosLocais(leitor)).filter((p) => quer.has(p.id));
  const contexto = await contextoLocal(leitor, e, produtos);
  return new Map(produtos.map((p) => [p.id, itemDaVitrine(p, contexto).availability] as const));
}

/** Filiais vivas do tenant no aparelho (id e nome), para o filtro e o chip; vazio = ainda não sincronizadas. */
export async function filiaisLocais(leitor: LeitorLocal): Promise<{ id: string; nome: string }[]> {
  const l = await lembrar('filiaisLocais', leitor, ['filial'], async () => vivas(await leitor.linhas<FilialSync & LinhaSync>('filial')).filter((f) => f.ativo).map((f) => ({ id: f.id, nome: f.nome })));
  return [...l];
}

export interface ResultadoLocal extends PaginaProdutos {
  /** Aviso discreto (sem sinal: a busca inteligente volta com a internet). */
  aviso: string | null;
  /** O FTS5 está sendo refeito: a busca varreu o catálogo; a aba mostra `AVISO_CATALOGO_ORGANIZANDO` (a C9 não mostra). */
  indexando?: boolean;
}

/** Tamanhos de prefixo tentados quando o termo inteiro não acha nada (erro de digitação perto do fim da palavra). */
const PREFIXOS_TOLERANTES = [4, 3] as const;

/** Resultado de uma consulta ao FTS5; `certo` = o aparelho garantiu que buscou (lista vazia = nada achado de fato). */
interface Consultado {
  lista: ResultadoFts[];
  certo: boolean;
}

/** Sinal de que o SDK respondeu `indexando` (o índice FTS5 está sendo refeito); a busca varre e a aba avisa (T-0088). */
export interface SinalIndexacao {
  indexando: boolean;
}

async function consultar(leitor: LeitorLocal, consulta: ConsultaTexto, sinal?: SinalIndexacao): Promise<Consultado> {
  if (leitor.buscarComDesfecho) {
    const d = await leitor.buscarComDesfecho(ID_INDICE_BUSCA, consulta);
    if (!d.buscou && d.motivo === 'indexando' && sinal) sinal.indexando = true;
    return d.buscou ? { lista: d.resultados, certo: true } : { lista: [], certo: false };
  }
  return { lista: (await leitor.buscar!(ID_INDICE_BUSCA, consulta)) ?? [], certo: false };
}

async function porPrefixo(leitor: LeitorLocal, grupo: readonly string[], sinal?: SinalIndexacao): Promise<Consultado> {
  let certo = true;
  for (const n of PREFIXOS_TOLERANTES) {
    const prefixos = [...new Set(grupo.filter((t) => t.length > n).map((t) => t.slice(0, n)))];
    if (prefixos.length === 0) continue;
    const r = await consultar(leitor, { grupos: [prefixos], prefixoNoUltimo: true, limite: CANDIDATOS_POR_TERMO }, sinal);
    certo &&= r.certo;
    if (r.lista.length > 0) return r;
  }
  return { lista: [], certo };
}

const comecaAlguma = (palavras: ReadonlySet<string>, comeco: string): boolean => {
  for (const b of palavras) if (b.startsWith(comeco)) return true;
  return false;
};

/**
 * Candidatos pelo FTS5 quando o catálogo é grande; `null` = varrer todos (catálogo pequeno, sem índice ou FTS5 sem
 * nenhum acerto). Mesma semântica do domain em qualquer tamanho (T-0052-B2): o domain pontua quem casa QUALQUER termo
 * e o ranking decide; por isso cada termo (com seus sinônimos) vira uma consulta própria e o conjunto é a união, com
 * quem casa mais termos primeiro e o `bm25` desempatando. O ranking só roda sobre esses candidatos (T-0052-B4).
 */
export async function preselecionar(
  leitor: LeitorLocal,
  texto: string,
  codigo: string | null,
  sinonimos: readonly SinonimoDoTenant[],
  total: number,
  sinal?: SinalIndexacao,
  veiculos?: ReadonlySet<string>,
): Promise<Set<string> | null> {
  if (total <= LIMIAR_PRESELECAO_FTS || !(leitor.buscar || leitor.buscarComDesfecho)) return null;
  const grupos = expandirSinonimos(texto, sinonimos);
  // RN-CAT-20: o FTS5 só acha a palavra inteira; as derivadas de nome de veículo (CrossFox, SpaceFox para "fox") entram como alternativas
  // do grupo, e as vizinhas juntas ("space fox" → "spacefox") viram consultas próprias, somadas ao resultado (o AND dos grupos não as acharia)
  const nv = veiculos instanceof NomesDeVeiculo ? veiculos : null;
  if (nv) for (const g of grupos) for (const alt of [...g]) for (const d of (nv.derivadas.get(alt) ?? []).slice(0, MAXIMO_DERIVADAS_FTS)) if (!g.includes(d)) g.push(d);
  // só a palavra junta que existe na base (a carga guarda as palavras longas): sem ela não há o que achar e a consulta ao FTS5 seria à toa
  const juntas = nv ? paresColados(grupos).map((x) => x.palavra).filter((w) => (nv.palavrasLongas.has(w.q) || (w.modo === 'p' && comecaAlguma(nv.palavrasLongas, w.q)))) : [];
  // A coluna codigos do FTS5 guarda o código inteiro sem pontuação, inclusive barras e espaços.
  if (codigo) grupos.push([codigoCompacto(codigo).toUpperCase() || codigo]);
  if (grupos.length === 0) return null;
  const extras = new Set<string>();
  let juntasCertas = true;
  for (const w of juntas) {
    const r = await consultar(leitor, { grupos: [[w.q]], prefixoNoUltimo: w.modo === 'p', limite: CANDIDATOS_POR_TERMO }, sinal);
    juntasCertas &&= r.certo;
    for (const x of r.lista) extras.add(x.chave);
  }
  const com = (c: Set<string>): Set<string> => {
    for (const e of extras) c.add(e);
    return c;
  };
  // 1º todos os termos juntos (AND, uma consulta só: ~25 ms contra ~36 ms por termo comum); só cai na união termo a termo
  // quando o AND traz menos que o necessário. Quem casa todos os termos já vem primeiro no ranking do domain.
  if (grupos.length > 1) {
    const juntos = await consultar(leitor, { grupos: grupos.slice(0, 8), prefixoNoUltimo: true, limite: MAXIMO_CANDIDATOS }, sinal);
    if (juntos.lista.length >= CANDIDATOS_POR_TERMO) return com(new Set(juntos.lista.slice(0, MAXIMO_CANDIDATOS).map((x) => x.chave)));
  }
  const achados = new Map<string, { termos: number; melhor: number }>();
  let tudoCerto = juntasCertas;
  for (const grupo of grupos.slice(0, 8)) {
    let r = await consultar(leitor, { grupos: [grupo], prefixoNoUltimo: true, limite: CANDIDATOS_POR_TERMO }, sinal);
    // sem acerto = provável erro de digitação (T-0052, caso lento): o prefixo do termo aproxima a tolerância do domain
    // sem cair na varredura de todo o catálogo
    tudoCerto &&= r.certo;
    if (r.lista.length === 0) r = await porPrefixo(leitor, grupo, sinal);
    tudoCerto &&= r.certo;
    r.lista.forEach((x, posicao) => {
      const a = achados.get(x.chave);
      if (a) {
        a.termos++;
        a.melhor = Math.min(a.melhor, posicao);
      } else achados.set(x.chave, { termos: 1, melhor: posicao });
    });
  }
  if (achados.size === 0) return extras.size > 0 ? extras : tudoCerto && total > LIMIAR_SEM_VARREDURA ? new Set() : null;
  const ordem = [...achados.entries()].sort(([, x], [, y]) => y.termos - x.termos || x.melhor - y.melhor);
  return com(new Set(ordem.slice(0, MAXIMO_CANDIDATOS).map(([chave]) => chave)));
}

/** Busca no aparelho (sem IA): regras locais + sinônimos + ranking do domain; com `offline`, devolve o aviso. */
export async function buscarLocal(leitor: LeitorLocal, e: EntradaLocal & { q: string; chips?: ChipsVitrine; limit: number; offset: number; offline: boolean }): Promise<ResultadoLocal> {
  const produtos = await produtosLocais(leitor);
  const sinonimos = await sinonimosLocais(leitor);
  const filtros = interpretarConsulta(e.q, vocabularioMemorizado(produtos));
  const sinal: SinalIndexacao = { indexando: false };
  const veiculos = veiculosDe(produtos);
  const candidatos = await preselecionar(leitor, filtros.text, filtros.code?.value ?? null, sinonimos, produtos.length, sinal, veiculos);
  const universo = await comAplicacao(leitor, candidatos ? produtos.filter((p) => candidatos.has(p.id)) : produtos);
  const contexto = await contextoLocal(leitor, e, universo);
  const pagina = buscarProdutos({ produtos: universo, contexto, filtros, chips: e.chips ?? {}, sinonimos, veiculos, limit: e.limit, offset: e.offset, ...(e.fuso ? { fuso: e.fuso } : {}) });
  return { ...pagina, aviso: e.offline && e.q.trim() !== '' ? AVISO_BUSCA_OFFLINE : null, indexando: sinal.indexando };
}

/** Ordem da vitrine guardada (RN-CAT-21): "Mostrar mais" só corta a página de novo; muda quando muda o sync, o usuário, o cliente ou os filtros. */
const produtosPorId = new WeakMap<readonly ProdutoCatalogo[], Map<string, ProdutoCatalogo>>();
let ordemGuardada: { chave: string; ordem: string[] } | null = null;
const ENTIDADES_DA_ORDEM = ['produto', 'produto_atributo', 'produto_conteudo', 'produto_referencia', 'marca_concorrente', ...ENTIDADES_DOS_SALDOS, 'usuario', 'cliente'] as const;
function chaveDaOrdem(leitor: LeitorLocal, e: EntradaLocal & { chips?: ChipsVitrine }): string | null {
  if (!leitor.versaoLinhas) return null;
  const c = e.chips ?? {};
  return JSON.stringify([chaveDasVersoes(leitor, ENTIDADES_DA_ORDEM), e.perfil, e.parametros, e.clienteId, e.usuarioId ?? null, e.filtroFilial ?? null, c.line ?? null, c.brand ?? null, c.only_in_stock ?? false, c.campaign ?? false, c.only_product_ids ? [...c.only_product_ids].join(',') : null, e.fuso ?? null, e.agora.slice(0, 4)]);
}

/**
 * Vitrine no aparelho (sem texto). RN-CAT-21: a ordem sai de documentos leves (estoque, vendas, campanha) e só os cartões da página leem
 * preço (tabela do cliente ou da filial padrão, RN-VEN-01) e estoque por IN (ids). Dentro do pedido (`only_sellable`) o preço decide quem entra:
 * o caminho completo continua valendo.
 */
export async function vitrineLocal(leitor: LeitorLocal, e: EntradaLocal & { chips?: ChipsVitrine; limit: number; offset: number }): Promise<PaginaProdutos> {
  const produtos = await produtosLocais(leitor);
  if (e.chips?.only_sellable) return listarVitrine({ produtos, contexto: await contextoLocal(leitor, e, produtos), chips: e.chips, sinonimos: [], limit: e.limit, offset: e.offset });
  const chave = chaveDaOrdem(leitor, e);
  let ordem = chave !== null && ordemGuardada?.chave === chave ? ordemGuardada.ordem : null;
  if (!ordem) {
    ordem = ordemDaVitrine({ produtos, contexto: await contextoLocal(leitor, e, produtos, { soEstoque: true }), chips: e.chips ?? {}, ...(e.fuso ? { fuso: e.fuso } : {}) });
    ordemGuardada = chave === null ? null : { chave, ordem };
  }
  const pag = paginaDaOrdem(ordem, e.limit, e.offset);
  let porId = produtosPorId.get(produtos);
  if (!porId) produtosPorId.set(produtos, (porId = new Map(produtos.map((p) => [p.id, p] as const))));
  const daPagina = pag.itens.flatMap((id) => porId.get(id) ?? []);
  const contexto = await contextoLocal(leitor, e, daPagina);
  return { items: daPagina.map((p) => itemDaVitrine(p, contexto)), total: pag.total, next_offset: pag.next_offset };
}

/** Marcas e categorias locais (chips). */
export async function filtrosLocais(leitor: LeitorLocal): Promise<{ marcas: string[]; linhas: string[] }> {
  const v = vocabularioMemorizado(await produtosLocais(leitor));
  return { marcas: [...v.marcas], linhas: [...v.linhas] };
}

/** Ficha no aparelho (RF-CAT-03): o produto inativo ou que não está no aparelho = `null` ("produto não encontrado"). */
export async function fichaLocal(leitor: LeitorLocal, e: EntradaLocal & { produtoId: string }): Promise<FichaProduto | null> {
  const todos = await produtosLocais(leitor);
  const achado = todos.find((p) => p.id === e.produtoId && p.ativo);
  if (!achado) return null;
  const conteudos = leitor.linhasPorCampo
    ? await leitor.linhasPorCampo<ProdutoConteudoSync & LinhaSync>('produto_conteudo', 'produto_id', [achado.id])
    : await leitor.linhas<ProdutoConteudoSync & LinhaSync>('produto_conteudo');
  const c = conteudos.find((x) => !x.deleted_at && x.produto_id === achado.id);
  // O conteúdo da ficha já traz a aplicação sob demanda. A cópia mantém o catálogo em memória leve.
  const produto = semAplicacaoCarregada.has(achado) ? { ...achado, aplicacao: c?.aplicacao ?? '' } : achado;
  const contexto = await contextoLocal(leitor, e, [produto]);
  const conteudo: ConteudoGuardado | null = c ? { description: c.descricao, selling_points: c.argumentos, faq: c.faq.map((f) => ({ question: f.pergunta, answer: f.resposta })), updated_at: c.updated_at } : null;
  // T-0085: "oferece junto" = relação complementar viva e ativa (até 5); etiquetas do conteúdo
  const relacoes = vivas(await leitor.linhas<ProdutoRelacaoSync & LinhaSync>('produto_relacao'))
    .filter((r) => r.produto_id === produto.id && r.tipo === 'complementar' && r.ativo)
    .sort((a, b) => a.ordem - b.ordem || a.id.localeCompare(b.id));
  const ofereceJunto = relacoes.flatMap((r) => {
    const o = todos.find((p) => p.id === r.relacionado_id && p.ativo);
    return o ? [{ produto_id: o.id, erp_code: o.sku, description: o.nome }] : [];
  });
  return montarFicha(produto, itemDaVitrine(produto, contexto), conteudo, [], { ofereceJunto, etiquetas: c?.etiquetas ?? [] });
}

/** Árvore do catálogo no aparelho (RF-CAT-04): nós e vínculos do sync; sem sinal navega igual. */
export async function arvoreLocal(leitor: LeitorLocal): Promise<{ arvore: Arvore; vinculos: VinculoProdutoNo[] }> {
  const nos = await leitor.linhas<CatalogoNoSync & LinhaSync>('catalogo_no');
  const vinculos = vivas(await leitor.linhas<ProdutoNoSync & LinhaSync>('produto_no'));
  return { arvore: montarArvore(nos), vinculos };
}

/**
 * Produtos que a navegação pode mostrar (RF-CAT-04). `noId` limita ao nó e aos níveis abaixo (`null` = toda a árvore, ou
 * sem filtro de nó se o tenant não tem árvore). Dentro do pedido (`soDaTabelaDoCliente`), só os com preço vigente na tabela
 * do cliente (RN-CAT-06). `undefined` = sem restrição por esta via.
 */
/**
 * T-0197: o que a tela precisa para dizer por que a lista de dentro do pedido ficou vazia (`causaDoVazioNoPedido`): quantos
 * produtos vivos o aparelho tem e se o cliente tem tabela ativa (o mesmo critério de `contextoLocal`, RN-CAT-06).
 */
export async function situacaoDoCatalogoNoPedido(leitor: LeitorLocal, clienteId: string | null): Promise<{ produtosNoAparelho: number; clienteTemTabela: boolean }> {
  // a mesma lista memorizada da vitrine (sem reler `produto` a cada abertura) e o vínculo por campo quando o leitor tem
  const produtosNoAparelho = (await produtosLocais(leitor)).length;
  if (!clienteId) return { produtosNoAparelho, clienteTemTabela: false };
  const vinculos = leitor.linhasPorCampo
    ? await leitor.linhasPorCampo<ClienteTabelaPrecoSync & LinhaSync>('cliente_tabela_preco', 'cliente_id', [clienteId])
    : await leitor.linhas<ClienteTabelaPrecoSync & LinhaSync>('cliente_tabela_preco');
  const vinculo = vivas(vinculos).find((v) => v.cliente_id === clienteId);
  if (!vinculo) return { produtosNoAparelho, clienteTemTabela: false };
  const tabelas = leitor.linhasPorIds
    ? await leitor.linhasPorIds<TabelaPrecoSync & LinhaSync>('tabela_preco', [vinculo.tabela_preco_id])
    : await leitor.linhas<TabelaPrecoSync & LinhaSync>('tabela_preco');
  return { produtosNoAparelho, clienteTemTabela: vivas(tabelas).some((t) => t.id === vinculo.tabela_preco_id && t.ativo) };
}

export async function produtosDaNavegacao(leitor: LeitorLocal, e: EntradaLocal & { noId: string | null; soDaTabelaDoCliente: boolean }): Promise<ReadonlySet<string> | undefined> {
  const { arvore, vinculos } = await arvoreLocal(leitor);
  let ids: Set<string> | undefined = e.noId === null ? undefined : produtosDoNo(arvore, vinculos, e.noId);
  if (e.soDaTabelaDoCliente) {
    const produtos = await produtosLocais(leitor);
    const ctx = await contextoLocal(leitor, e, produtos);
    const vendaveis = produtosVendaveisNaTabela(ctx.itensPreco, ctx.tabelaClienteId, e.agora);
    ids = ids ? new Set([...ids].filter((p) => vendaveis.has(p))) : vendaveis;
  }
  return ids;
}
