/**
 * Índice de pré-seleção da busca (T-0119, D-T0107b): com 20 mil produtos, ranquear o catálogo inteiro a cada pedido
 * custava ~4 s de CPU. O índice invertido (termo → produtos) devolve, antes do ranking, um SUPERCONJUNTO exato dos
 * produtos que podem ter nota textual maior que zero ou casar por código; o ranking (`rankear`) segue igual e só roda
 * neles. Termo da consulta casa termo do índice pelos mesmos critérios de `nivelDaPalavra` (exato, prefixo, digitação).
 * Função pura; o índice vale para uma lista de produtos e um ano (a aplicação expande faixas de anos).
 */
import type { FiltrosInterpretados } from '../contracts';
import { anoCivilNoFuso } from './ano-civil';
import { anoForaDaAplicacao, ehAnoDaConsulta, expandirAplicacao } from './aplicacao';
import { referenciaPedida } from './consulta';
import { ContadorVeiculos, definirVeiculos, fonteDoProduto } from './veiculos';
import { casaComCodigo, chavesDeMarcaDoProduto, cmp, codigoCompacto, codigosCompactosDoProduto, codigosDaConsulta, indiceReferenciaExata, nivelDaPalavra, nomeChave, paresColados, planejarGrupos, type PalavraPlano, notaFinal, referenciaCruzadaContem, soCasaExato, TOKENS_DO_PRODUTO, tokensDoDoc, toleranciaDaPalavra } from './ranking';
import { chaveDeTermo, expandirSinonimos, tokensComInteiros, tokensDeBuscaSemMemo, type SinonimoDoTenant } from './texto';
import { aplicarChips, entraNaVitrine, temEstoqueParaBusca, type ChipsVitrine, type ContextoVitrine, type ProdutoCatalogo } from './vitrine';
import { filtrosParaPerfil } from './visibilidade';

/** Abaixo disto o ranking completo é barato e o índice não compensa. */
export const MINIMO_PARA_INDICE = 2000;
/**
 * Teto de candidatos que entram no ranking completo (T-0119, D-T0107b). Acima dele `cortarCandidatos` fica com os melhores por uma
 * nota barata (acertos no índice + os mesmos boosts do ranking). Com o corte, o `total` da busca para em `TETO_CANDIDATOS` (a tela pede
 * para refinar; sem corte ele para em `LIMITE_RESULTADOS_BUSCA`, 500). Medido: ~0,3 ms por candidato no ranking completo.
 */
export const TETO_CANDIDATOS = 200;

/** Termos → posições, mais o vocabulário ordenado por tamanho (varre só os termos de tamanho compatível) e a máscara de cada termo. */
export interface SubIndice {
  porTermo: ReadonlyMap<string, readonly number[]>;
  termos: readonly string[];
  /** Os mesmos termos em ordem alfabética: o prefixo da palavra é uma faixa contínua (busca binária), sem varrer o vocabulário. */
  alfa: readonly string[];
  /** Máscara de 32 bits dos caracteres de cada termo (mesma ordem de `termos`): descarta cedo o termo que não pode estar a `tolerancia` edições da palavra. */
  mascaras: Int32Array;
}

export interface IndiceBusca {
  produtos: readonly ProdutoCatalogo[];
  anoAtual: number;
  /** Termos de nome, código, marca, categoria e atributos → posições em `produtos`. */
  texto: SubIndice;
  /** Termos da aplicação (com os anos das faixas expandidos), separados porque a nota e a ordem tratam esse campo à parte (RN-CAT-12). */
  aplicacao: SubIndice;
  /** Anos que a aplicação cobre, por posição (`null` = sem aplicação ou sem ano): o ano da consulta fora deles faz o grupo do ano não casar (RN-CAT-12 + R-20261120-103142). */
  anos: readonly (readonly number[] | null)[];
  /** Códigos exatos (EAN, SKU, ERP e referências compactados) → posições. */
  porCodigo: ReadonlyMap<string, readonly number[]>;
  /** T-0119: apenas códigos compactos de referências cruzadas → posições (evita varrer 20 mil SKUs na busca por trecho). */
  porRefCodigo: ReadonlyMap<string, readonly number[]>;
  /** Chaves da marca própria e das marcas concorrentes (RN-CAT-09) e da categoria por posição: o filtro compara cadeias prontas, sem normalizar 20 mil produtos por consulta. */
  marcasChave: readonly (readonly string[])[];
  categoriaChave: readonly string[];
  /** Maior `vendas` entre os produtos ativos (o universo do ranking completo quando não há filtro de marca, linha nem chip). */
  maxVendasAtivos: number;
  /** RN-CAT-19: nomes de veículo da base inteira, calculados na carga junto do índice (a busca só consulta). */
  veiculos: ReadonlySet<string>;
}

/** Bit `código do caractere mod 32` de cada caractere do texto. */
function mascaraDe(t: string): number {
  let m = 0;
  for (let i = 0; i < t.length; i++) m |= 1 << (t.charCodeAt(i) & 31);
  return m;
}
function bits(n: number): number {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function acrescentar(m: Map<string, number[]>, termo: string, i: number): void {
  if (!termo) return;
  const l = m.get(termo);
  if (!l) m.set(termo, [i]);
  else if (l[l.length - 1] !== i) l.push(i);
}

/**
 * Construtor do índice em passos: a carga de 20 mil produtos custa segundos de CPU e, numa só volta, travaria o servidor inteiro
 * (T-0119). `passo` processa um pedaço e devolve se terminou; quem chama cede o laço de eventos entre os pedaços.
 * Cada produto guarda também os termos de seus campos (`TOKENS_DO_PRODUTO`), que o ranking reaproveita.
 */
export class ConstrutorIndice {
  private readonly porTermo = new Map<string, number[]>();
  private readonly porTermoApl = new Map<string, number[]>();
  private readonly porCodigo = new Map<string, number[]>();
  private readonly porRefCodigo = new Map<string, number[]>();
  private readonly anos: (readonly number[] | null)[];
  private readonly marcasChave: string[][] = [];
  private readonly categoriaChave: string[] = [];
  private maxVendasAtivos = 0;
  private proximo = 0;
  private readonly veiculos = new ContadorVeiculos();

  constructor(
    private readonly produtos: readonly ProdutoCatalogo[],
    private readonly anoAtual: number,
  ) {
    this.anos = new Array<readonly number[] | null>(produtos.length).fill(null);
  }

  get terminou(): boolean {
    return this.proximo >= this.produtos.length;
  }

  /** Processa até `quantos` produtos; `true` quando acabou. */
  passo(quantos: number): boolean {
    const fim = Math.min(this.produtos.length, this.proximo + quantos);
    for (; this.proximo < fim; this.proximo++) this.produto(this.proximo);
    return this.terminou;
  }

  private produto(i: number): void {
    const p = this.produtos[i]!;
    const atributos = p.atributos.map((x) => `${x.name} ${x.value}`).join(' ');
    const tk = tokensDoDoc({ sku: p.sku, ean: p.ean, external_id: p.external_id, descricao: p.descricao, nome: p.nome, marca: p.marca, categoria: p.categoria, atributos, referencias: p.referencias ?? [] }, true);
    TOKENS_DO_PRODUTO.set(p, tk);
    for (const campo of [tk.nome, tk.codigo, tk.marca, tk.categoria, tk.atributos]) for (const x of campo) acrescentar(this.porTermo, x, i);
    const apl = p.aplicacao ?? '';
    // RN-CAT-19 usa as palavras inteiras da mesma tokenização, antes da expansão dos anos.
    const palavras = apl !== '' ? tokensComInteiros(apl, true) : null;
    if (palavras) {
      for (const x of palavras.termos) acrescentar(this.porTermoApl, x, i);
      const e = expandirAplicacao(apl, { anoAtual: this.anoAtual });
      if (e.textoIndice !== apl) for (const x of tokensDeBuscaSemMemo(e.textoIndice)) acrescentar(this.porTermoApl, x, i);
      if (e.anos.length > 0) this.anos[i] = e.anos;
    }
    const refs = p.referencias ?? [];
    for (const c of codigosCompactosDoProduto(p.sku, p.external_id, refs.map((r) => r.codigo))) acrescentar(this.porCodigo, c, i);
    for (const r of refs) {
      const rc = codigoCompacto(r.codigo);
      if (rc) acrescentar(this.porRefCodigo, rc, i);
    }
    if (p.ean) acrescentar(this.porCodigo, codigoCompacto(p.ean), i);
    this.marcasChave[i] = chavesDeMarcaDoProduto(p.marca, p.referencias);
    this.categoriaChave[i] = chaveDeTermo(p.categoria);
    if (p.ativo && p.vendas > this.maxVendasAtivos) this.maxVendasAtivos = p.vendas;
    if (p.ativo) this.veiculos.acrescentar(fonteDoProduto(p), palavras?.inteiros ?? palavras?.termos);
  }

  concluir(): IndiceBusca {
    if (!this.terminou) throw new Error('Índice de busca incompleto.');
    const sub = (m: Map<string, number[]>): SubIndice => {
      const termos = [...m.keys()].sort((a, b) => a.length - b.length);
      return { porTermo: m, termos, alfa: [...m.keys()].sort(cmp), mascaras: Int32Array.from(termos, mascaraDe) };
    };
    const veiculos = this.veiculos.concluir();
    definirVeiculos(this.produtos, veiculos);
    return {
      produtos: this.produtos,
      anoAtual: this.anoAtual,
      texto: sub(this.porTermo),
      aplicacao: sub(this.porTermoApl),
      anos: this.anos,
      porCodigo: this.porCodigo,
      porRefCodigo: this.porRefCodigo,
      marcasChave: this.marcasChave,
      categoriaChave: this.categoriaChave,
      maxVendasAtivos: this.maxVendasAtivos,
      veiculos,
    };
  }
}

/** Índice de uma vez (testes e quem não tem retrato); a API usa `prepararIndice`, que cede o laço de eventos. */
export function construirIndiceBusca(produtos: readonly ProdutoCatalogo[], anoAtual: number): IndiceBusca {
  const c = new ConstrutorIndice(produtos, anoAtual);
  c.passo(produtos.length);
  return c.concluir();
}

/** Devolve o laço de eventos para as requisições entrarem. */
export const cederLaco = (): Promise<void> => new Promise((r) => setImmediate(r));
/** Fatia de CPU contínua de cada pedaço da carga: curta o bastante para as requisições entrarem entre um pedaço e outro. */
export const FATIA_MS_INDICE = 8;

/**
 * Aquecimento do índice fora da requisição (T-0119): constrói em pedaços de ~`FATIA_MS_INDICE` ms, cedendo o laço de eventos
 * entre eles com `setImmediate`, e guarda o resultado para `indiceDe`. `null` = catálogo pequeno demais para valer o índice.
 */
export async function prepararIndice(produtos: readonly ProdutoCatalogo[], anoAtual: number, opcoes: { minimo?: number; ceder?: () => Promise<void> } = {}): Promise<IndiceBusca | null> {
  if (produtos.length < (opcoes.minimo ?? MINIMO_PARA_INDICE)) return null;
  const existente = indices.get(produtos);
  if (existente && existente.anoAtual === anoAtual) return existente;
  const ceder = opcoes.ceder ?? cederLaco;
  const c = new ConstrutorIndice(produtos, anoAtual);
  let tamanho = 50;
  while (!c.terminou) {
    const t0 = performance.now();
    c.passo(tamanho);
    const gasto = performance.now() - t0;
    tamanho = Math.max(10, Math.min(2000, Math.round(tamanho * (FATIA_MS_INDICE / Math.max(0.5, gasto)))));
    await ceder();
  }
  const indice = c.concluir();
  indices.set(produtos, indice);
  return indice;
}

/**
 * Percorre os termos do índice que a palavra casa, com o nível do casamento (RN-CAT-19): `v` só inteira; `p` (última palavra digitada)
 * exata, começo de palavra e, nos campos de texto, erro de digitação; `i` exata e, nos campos de texto, erro de digitação.
 * `aplicacao` nunca aceita erro de digitação (como o ranking).
 */
function casamentos(indice: SubIndice, palavra: string, modo: PalavraPlano['modo'], aplicacao: boolean, aoCasar: (posicoes: readonly number[], nivel: number) => void): void {
  const exato = indice.porTermo.get(palavra);
  if (exato) aoCasar(exato, nivelDaPalavra(palavra, palavra));
  // medidas e códigos (com dígito) só casam exatos; palavras curtas só exatas (ver `nivelDaPalavra`)
  if (modo === 'v' || soCasaExato(palavra) || palavra.length < 3) return;
  const prefixo = modo === 'p';
  const digitacao = !aplicacao;
  if (!prefixo && !digitacao) return;
  const tolerancia = toleranciaDaPalavra(palavra);
  const menor = palavra.length - tolerancia;
  const maior = palavra.length + tolerancia;
  const primeiroComTamanho = (n: number): number => {
    let ini = 0;
    let fim = indice.termos.length;
    while (ini < fim) {
      const m = (ini + fim) >> 1;
      if (indice.termos[m]!.length < n) ini = m + 1;
      else fim = m;
    }
    return ini;
  };
  // 1) termos de tamanho dentro do alcance da digitação (o comprimento limita antes de qualquer distância): prefixo ou erro de digitação
  const mascaraP = mascaraDe(palavra);
  const fimJanela = primeiroComTamanho(maior + 1);
  for (let k = primeiroComTamanho(menor); k < fimJanela; k++) {
    const t = indice.termos[k]!;
    if (t === palavra) continue;
    // cada caractere da palavra que não existe no termo custa pelo menos uma edição
    if ((!prefixo || !t.startsWith(palavra)) && (!digitacao || bits(mascaraP & ~indice.mascaras[k]!) > tolerancia)) continue;
    const nivel = nivelDaPalavra(palavra, t, { prefixo, digitacao });
    if (nivel > 0) aoCasar(indice.porTermo.get(t)!, nivel);
  }
  // 2) termos além do alcance da digitação: só o prefixo conta, e quem tem o prefixo é uma faixa contínua da ordem alfabética
  if (!prefixo) return;
  let ini = 0;
  let fim = indice.alfa.length;
  while (ini < fim) {
    const m = (ini + fim) >> 1;
    if (indice.alfa[m]! < palavra) ini = m + 1;
    else fim = m;
  }
  for (let k = ini; k < indice.alfa.length; k++) {
    const t = indice.alfa[k]!;
    if (!t.startsWith(palavra)) break;
    if (t.length > maior) aoCasar(indice.porTermo.get(t)!, nivelDaPalavra(palavra, t, { prefixo, digitacao }));
  }
}

/** Posições dos produtos que têm algum termo que a palavra casa (exato, prefixo ou erro de digitação). */
export function posicoesDaPalavra(indice: IndiceBusca, palavra: string, destino: Set<number>): void {
  const modo = indice.veiculos.has(palavra) ? 'v' : 'p';
  for (const sub of [indice.texto, indice.aplicacao]) {
    casamentos(sub, palavra, modo, sub === indice.aplicacao, (posicoes) => {
      for (const i of posicoes) destino.add(i);
    });
  }
}

/** Melhor nível (1 exato, 0,7 prefixo, 0,5 digitação) da palavra em cada produto. */
function niveisDaPalavra(indice: SubIndice, w: PalavraPlano, aplicacao: boolean): Map<number, number> {
  const m = new Map<number, number>();
  const guardar = (posicoes: readonly number[], nivel: number) => {
    for (const i of posicoes) if ((m.get(i) ?? 0) < nivel) m.set(i, nivel);
  };
  casamentos(indice, w.q, w.modo, aplicacao, guardar);
  // RN-CAT-20: nome de veículo também casa as palavras grudadas da base (já calculadas na carga)
  for (const d of w.ou ?? []) casamentos(indice, d, 'v', aplicacao, guardar);
  return m;
}

const indices = new WeakMap<readonly ProdutoCatalogo[], IndiceBusca>();

/** Índice da lista (guardado enquanto a lista for o mesmo objeto; o repositório troca a lista quando o cadastro muda). */
export function indiceDe(produtos: readonly ProdutoCatalogo[], anoAtual: number): IndiceBusca {
  const i = indices.get(produtos);
  if (i && i.anoAtual === anoAtual) return i;
  const novo = construirIndiceBusca(produtos, anoAtual);
  indices.set(produtos, novo);
  return novo;
}

export interface EntradaCandidatos {
  produtos: readonly ProdutoCatalogo[];
  contexto: Pick<ContextoVitrine, 'perfil' | 'parametros' | 'agora'>;
  filtros: FiltrosInterpretados;
  chips?: ChipsVitrine;
  sinonimos: readonly SinonimoDoTenant[];
  semantica?: ReadonlyMap<string, number>;
  anoAtual?: number;
  fuso?: string;
  /** Padrão `MINIMO_PARA_INDICE`. */
  minimo?: number;
}

export interface Candidatos {
  produtos: ProdutoCatalogo[];
  /** Nota barata de cada candidato (mesma ordem de `produtos`), para `cortarCandidatos`: acertos no índice sem o peso do campo; a pré-seleção só deixa quem casa todas as palavras (R-20261120-194335). */
  pre?: { pontos: number; exato: boolean; soAplicacao: boolean }[];
  /** Maior `vendas` entre os candidatos do ranking completo (normaliza o boost; não pode mudar com a pré-seleção). */
  maxVendas: number;
  /** RN-CAT-19: nomes de veículo da base inteira (não dos candidatos); `buscarProdutos` precisa dele para casar igual ao ranking completo. */
  veiculos: ReadonlySet<string>;
}

/** Marca e linha do filtro (os de preço e estoque já foram descartados: nesses casos não há pré-seleção): compara as chaves prontas do índice. */
function passaCadastro(indice: IndiceBusca, i: number, marca: string | null, linha: string | null): boolean {
  return (marca === null || indice.marcasChave[i]!.includes(marca)) && (linha === null || indice.categoriaChave[i] === linha);
}

/**
 * Pré-seleção da busca (T-0119): os produtos ativos que podem aparecer no resultado e o `maxVendas` do ranking completo.
 * `null` = não vale pré-selecionar (catálogo pequeno, sem texto nem código, nota semântica, filtro de preço ou de estoque,
 * ou "só vendáveis", que dependem do cartão de cada produto): o chamador usa a lista inteira, como antes.
 * Invariante (testada contra `buscarProdutos` sobre a lista inteira): mesmos itens, mesma ordem, mesmo `total`.
 */
export function candidatosDaBusca(e: EntradaCandidatos): Candidatos | null {
  if (e.produtos.length < (e.minimo ?? MINIMO_PARA_INDICE)) return null;
  if ((e.semantica?.size ?? 0) > 0 || e.chips?.only_sellable) return null;
  const filtros = filtrosParaPerfil(aplicarChips(e.filtros, e.chips ?? {}), e.contexto.perfil, e.contexto.parametros);
  if (filtros.min_price_cents !== null || filtros.max_price_cents !== null || filtros.stock !== null) return null;
  const grupos = expandirSinonimos(filtros.text, e.sinonimos);
  if (grupos.length === 0 && !filtros.code) return null;
  const anoAtual = e.anoAtual ?? anoCivilNoFuso(e.contexto.agora, e.fuso);
  const indice = indiceDe(e.produtos, anoAtual);
  const marcaDoFiltro = filtros.brand === null ? null : chaveDeTermo(filtros.brand);
  const linhaDoFiltro = filtros.line === null ? null : chaveDeTermo(filtros.line);
  const entra = (i: number) => entraNaVitrine(e.produtos[i]!, e.chips) && passaCadastro(indice, i, marcaDoFiltro, linhaDoFiltro);
  const saida = (posicoes: Iterable<number>): Candidatos => {
    const produtos = [...posicoes].sort((a, b) => a - b).map((i) => e.produtos[i]!);
    return { produtos, maxVendas: produtos.reduce((m, p) => Math.max(m, p.vendas), 0), veiculos: indice.veiculos };
  };

  // código exato (SKU, EAN, referência): se achou, só eles entram (igual ao `rankear`)
  if (filtros.code) {
    const v = codigoCompacto(filtros.code.value);
    const referencia = referenciaPedida(filtros);
    if (referencia) {
      const validos = (indice.porRefCodigo.get(v) ?? []).filter((i) =>
        entra(i) && indiceReferenciaExata(e.produtos[i]!.referencias, v, referencia.marca) >= 0);
      return saida(validos);
    }
    const achados = new Set<number>();
    // o índice só aponta; quem decide se o código casa é a mesma função do ranking (`casaComCodigo`)
    for (const i of indice.porCodigo.get(filtros.code.value) ?? []) if (casaComCodigo(e.produtos[i]!, filtros.code)) achados.add(i);
    if (v && v !== filtros.code.value) for (const i of indice.porCodigo.get(v) ?? []) if (casaComCodigo(e.produtos[i]!, filtros.code)) achados.add(i);
    const validos = [...achados].filter(entra);
    if (validos.length > 0) return saida(validos);
    if (grupos.length === 0) return { produtos: [], maxVendas: 0, veiculos: indice.veiculos };
  }

  // maior venda do universo que o ranking completo enxergaria (todo ativo que passa nos filtros de cadastro)
  let maxVendas = 0;
  if (marcaDoFiltro === null && linhaDoFiltro === null && !e.chips?.campaign && !e.chips?.only_product_ids) maxVendas = indice.maxVendasAtivos;
  else for (let i = 0; i < e.produtos.length; i++) if (e.produtos[i]!.vendas > maxVendas && entra(i)) maxVendas = e.produtos[i]!.vendas;

  // por campo (texto × aplicação), por grupo: a melhor alternativa (todas as palavras dela casam; vale o menor nível). RN-CAT-19: o
  // modo de cada palavra (veículo, última digitada, inteira) é o do ranking
  const plano = planejarGrupos(grupos, indice.veiculos);
  const palavras = new Set<string>();
  for (const g of grupos) for (const alt of g) for (const w of alt.split(' ')) if (w) palavras.add(w);
  const niveisDe = (sub: SubIndice, aplicacao: boolean) => {
    const memo = new Map<string, Map<number, number>>();
    return (w: PalavraPlano): Map<number, number> => {
      const chave = `${w.modo}${w.q}`;
      let n = memo.get(chave);
      if (!n) memo.set(chave, (n = niveisDaPalavra(sub, w, aplicacao)));
      return n;
    };
  };
  const doGrupo = (niveis: (w: PalavraPlano) => Map<number, number>, gi: number): Map<number, number> => {
    const alts = plano[gi]!;
    if (alts.length === 1 && alts[0]!.length === 1) return niveis(alts[0]![0]!);
    const melhor = new Map<number, number>();
    for (const ws of alts) {
      if (ws.length === 0) continue;
      const atual = new Map(niveis(ws[0]!));
      for (const w of ws.slice(1)) {
        const outro = niveis(w);
        for (const [i, n] of atual) {
          const o = outro.get(i);
          if (o === undefined) atual.delete(i);
          else if (o < n) atual.set(i, o);
        }
      }
      for (const [i, n] of atual) if ((melhor.get(i) ?? 0) < n) melhor.set(i, n);
    }
    return melhor;
  };
  const niveisTexto = niveisDe(indice.texto, false);
  const niveisApl = niveisDe(indice.aplicacao, true);
  const porGrupo = grupos.map((g, gi) => ({ texto: doGrupo(niveisTexto, gi), aplicacao: doGrupo(niveisApl, gi), ano: g.filter((alt) => ehAnoDaConsulta(alt)).map(Number), palavra: g.some((alt) => /[a-z]/.test(alt)) }));
  // RN-CAT-20: a palavra grudada do texto casa as duas vizinhas de uma vez (mesma regra do ranking: vale para os dois grupos)
  const pares = paresColados(grupos);
  if (pares.length > 0) {
    // garante cópia mutável antes de acrescentar pares colados para não mutar o memo de `niveisDe`
    for (const par of pares) {
      for (const gi of par.grupos) {
        const g = porGrupo[gi]!;
        const tClone = new Map(g.texto);
        const aClone = new Map(g.aplicacao);
        for (const [i, nivel] of niveisTexto(par.palavra)) if ((tClone.get(i) ?? 0) < nivel) tClone.set(i, nivel);
        for (const [i, nivel] of niveisApl(par.palavra)) if ((aClone.get(i) ?? 0) < nivel) aClone.set(i, nivel);
        g.texto = tClone;
        g.aplicacao = aClone;
      }
    }
  }
  // T-0119: interseção exata começando pelo menor grupo (R-20261120-194335: fora de porCodigo, só sobrevive quem casa TODOS os grupos)
  const alvo = new Set<number>();
  if (porGrupo.length === 1) {
    const g0 = porGrupo[0]!;
    for (const i of g0.texto.keys()) alvo.add(i);
    for (const i of g0.aplicacao.keys()) alvo.add(i);
  } else if (porGrupo.length > 1) {
    let menorIdx = 0;
    let menorTam = porGrupo[0]!.texto.size + porGrupo[0]!.aplicacao.size;
    for (let gi = 1; gi < porGrupo.length; gi++) {
      const tam = porGrupo[gi]!.texto.size + porGrupo[gi]!.aplicacao.size;
      if (tam < menorTam) {
        menorTam = tam;
        menorIdx = gi;
      }
    }
    if (menorTam > 0) {
      const menor = porGrupo[menorIdx]!;
      const outros = porGrupo.filter((_, gi) => gi !== menorIdx);
      const casaTodos = (i: number): boolean => {
        for (let k = 0; k < outros.length; k++) {
          const o = outros[k]!;
          if (!o.texto.has(i) && !o.aplicacao.has(i)) return false;
        }
        return true;
      };
      for (const i of menor.texto.keys()) if (casaTodos(i)) alvo.add(i);
      for (const i of menor.aplicacao.keys()) if (!alvo.has(i) && casaTodos(i)) alvo.add(i);
    }
  }
  // n-gramas de código ("cb 3401" → "cb3401") e o código do filtro
  const porCodigo = new Set<number>();
  const ngramasDaConsulta = codigosDaConsulta(filtros.text);
  for (const c of ngramasDaConsulta) for (const i of indice.porCodigo.get(c) ?? []) { alvo.add(i); porCodigo.add(i); }
  // RN-CAT-09: pedaço do código do concorrente (varre apenas `porRefCodigo`, sem percorrer os 20 mil SKUs)
  for (const c of ngramasDaConsulta) {
    for (const [chave, ids] of indice.porRefCodigo) {
      if (chave === c || !chave.includes(c)) continue;
      for (const i of ids) if (referenciaCruzadaContem(ngramasDaConsulta, e.produtos[i]!.referencias ?? [])) { alvo.add(i); porCodigo.add(i); }
    }
  }
  const temPalavra = porGrupo.some((x) => x.palavra);
  const posicoes = [...alvo].filter(entra).sort((a, b) => a - b);
  const produtos: ProdutoCatalogo[] = [];
  const pre: { pontos: number; exato: boolean; soAplicacao: boolean }[] = [];
  const nGrupos = Math.max(1, grupos.length);
  for (let k = 0; k < posicoes.length; k++) {
    const i = posicoes[k]!;
    if (porCodigo.has(i)) {
      produtos.push(e.produtos[i]!);
      pre.push({ pontos: 1, exato: true, soAplicacao: false });
      continue;
    }
    let soma = 0;
    let casados = 0;
    let casadosSoAplicacao = 0;
    let casouPalavra = false;
    for (let gi = 0; gi < porGrupo.length; gi++) {
      const x = porGrupo[gi]!;
      const fora = x.texto.get(i) ?? 0;
      let melhor = Math.max(fora, (x.aplicacao.get(i) ?? 0) * PESO_APLICACAO);
      // RN-CAT-12 + R-20261120-103142: o ano da consulta que a aplicação (com anos) não cobre é "o grupo do ano não casa", salvo se casar em outro campo
      const anos = indice.anos[i];
      if (anos && fora === 0 && anoForaDaAplicacao(x.ano, anos)) melhor = 0;
      if (melhor > 0) {
        casados++;
        if (fora === 0) casadosSoAplicacao++;
        if (x.palavra) casouPalavra = true;
      }
      soma += melhor;
    }
    // R-20261120-194335: só aparece quem casa todas as palavras (ou o exato por código)
    if (casados < grupos.length) continue;
    const zerado = temPalavra && !casouPalavra;
    produtos.push(e.produtos[i]!);
    pre.push({ pontos: zerado ? 0 : arred(soma / nGrupos), exato: false, soAplicacao: casados > 0 && casadosSoAplicacao === casados });
  }
  return { produtos, pre, maxVendas, veiculos: indice.veiculos };
}

/** `peso_aplicacao` padrão (RN-CAT-12); a nota barata não lê o parâmetro do tenant. */
const PESO_APLICACAO = 0.5;
const arred = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * Corte dos candidatos antes do ranking completo (T-0119, D-T0107b): o ranking custa ~0,3 ms por produto, e num catálogo de 20 mil
 * uma consulta comum ("pastilha de freio") deixa milhares de candidatos. Acima de `teto`, ficam os melhores por uma nota barata:
 * a mesma conta do ranking (`notaFinal`: boosts de estoque, mais vendido e campanha, exato primeiro) sobre os acertos do índice,
 * com o desempate do ranking. O contexto só precisa do estoque (sem preço: preço não entra na nota, e quem filtra por preço não
 * pré-seleciona). DIFERENÇA ACEITA: a nota barata ignora o peso do campo (nome 1, marca 0,6, categoria 0,4, atributo 0,3,
 * aplicação 0,5), que só o ranking completo aplica; um produto fora do corte por isso pode ser trocado por outro de nota
 * textual um pouco menor. O `maxVendas` não muda e a primeira página de 20 itens bate com o ranking completo nos casos de teste.
 */
export function cortarCandidatos(c: Candidatos, contexto: ContextoVitrine, teto: number = TETO_CANDIDATOS): Candidatos {
  const pre = c.pre;
  if (!pre || c.produtos.length <= teto) return c;
  const p = contexto.parametros;
  // nota textual 0 no ranking (só número, sem palavra): o produto não entra
  const vivos = c.produtos.map((_, k) => k).filter((k) => pre[k]!.exato || pre[k]!.pontos > 0);
  // grupos da ordem do ranking (R-20261120-194335 + RN-CAT-12): exato/completo (a pré-seleção só deixa quem casa tudo); depois, quem casou
  // fora da aplicação antes de quem casou só por ela. Nenhum boost soma mais que `maiorBoost`: quem tem nota-base a mais que isso abaixo do
  // último que cabe no próprio grupo (e depois dos grupos melhores) não entra, e nem é medido.
  const maiorBoost = p.peso_estoque + p.peso_mais_vendido + p.peso_campanha;
  const chaveGrupo = (k: number) => (pre[k]!.exato ? 'e' : pre[k]!.soAplicacao ? '2' : '1');
  const chaves = [...new Set(vivos.map(chaveGrupo))].sort();
  const posGrupo = new Map(chaves.map((ch, g) => [ch, g]));
  const grupoDe = (k: number) => posGrupo.get(chaveGrupo(k))!;
  const bases: number[][] = chaves.map(() => []);
  for (const k of vivos) bases[grupoDe(k)]!.push(pre[k]!.pontos);
  for (const l of bases) l.sort((x, y) => y - x);
  const pisoDa = (g: number): number => {
    const adiante = bases.slice(0, g).reduce((acc, l) => acc + l.length, 0);
    const resta = teto - adiante;
    if (resta <= 0) return Infinity;
    return (bases[g]![resta - 1] ?? -Infinity) - maiorBoost;
  };
  const pisos = chaves.map((_, g) => pisoDa(g));
  const filiaisSet = contexto.filiais === null ? null : new Set(contexto.filiais);
  const linhas: { k: number; produto: ProdutoCatalogo; pontos: number; exato: boolean; soAplicacao: boolean; nota: number; tem: boolean; chave: string | null }[] = [];
  for (let idx = 0; idx < vivos.length; idx++) {
    const k = vivos[idx]!;
    const produto = c.produtos[k]!;
    const { pontos, exato, soAplicacao } = pre[k]!;
    if (!exato && pontos < pisos[grupoDe(k)]!) continue;
    const tem = temEstoqueParaBusca(produto, contexto, filiaisSet);
    const nota = notaFinal(exato ? 1 : pontos, { estoque: tem ? 1 : 0, vendas_norm: c.maxVendas > 0 ? produto.vendas / c.maxVendas : 0, campanha: produto.campanha }, p);
    linhas.push({ k, produto, pontos, exato, soAplicacao, nota, tem, chave: null });
  }
  const chaveDe = (x: (typeof linhas)[number]) => (x.chave ??= nomeChave(x.produto));
  const melhores = linhas
    .sort(
      (a, b) =>
        Number(b.exato) - Number(a.exato) ||
        Number(a.soAplicacao) - Number(b.soAplicacao) ||
        b.nota - a.nota ||
        b.pontos - a.pontos ||
        Number(b.tem) - Number(a.tem) ||
        b.produto.vendas - a.produto.vendas ||
        cmp(chaveDe(a), chaveDe(b)) ||
        cmp(a.produto.id, b.produto.id),
    )
    .slice(0, teto)
    .sort((a, b) => a.k - b.k);
  return { produtos: melhores.map((x) => x.produto), pre: melhores.map((x) => pre[x.k]!), maxVendas: c.maxVendas, veiculos: c.veiculos };
}
