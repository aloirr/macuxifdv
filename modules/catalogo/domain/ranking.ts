/**
 * Ranking híbrido da busca do Catálogo (RF-CAT-01, RF-CAT-02): pontuação textual com tolerância a erro de
 * digitação e sinônimos, combinação com a nota semântica (quando existe), boosts por estoque, mais vendido e
 * campanha, filtros estruturados e desempate determinístico. Tudo função pura: roda no app, na web e na API.
 *
 * Nota final = (nota-base) + boosts, com nota-base = (1 − w) × texto + w × semântica (w = `peso_semantico`).
 * Boost só soma quando a nota-base é maior que zero: nunca ressuscita produto sem relevância.
 */
import type { FiltrosInterpretados, Referencia } from '../contracts';
import { anoForaDaAplicacao, ehAnoDaConsulta, expandirAplicacao } from './aplicacao';
import { codigoCompacto } from './codigo-busca';
import { referenciaPedida } from './consulta';
import type { ParametrosCatalogo } from './parametros';
import { chaveDeTermo, chaveSemAcento, expandirSinonimos, semAcento, tokensComInteiros, tokensDeBusca, tokensDeBuscaSemMemo, type SinonimoDoTenant } from './texto';
import { separarAplicacoes, SEPARADOR_SEGMENTO } from './trechos-aplicacao';
import { fonteDoProduto, nomesDeVeiculo, NomesDeVeiculo, soLetras } from './veiculos';

/** Documento da busca: cadastro do Core + preço/estoque já resolvidos para o usuário e sinais de venda. */
export interface DocBusca {
  id: string;
  /** Código ERP/SKU. */
  sku: string;
  ean: string | null;
  /** Código do produto no ERP (RN-CAT-08: a busca acha por ele, como pelo SKU). */
  external_id?: string | null | undefined;
  nome: string;
  marca: string;
  categoria: string;
  /** Atributos técnicos em texto livre (quanto menos peso, mais genérico). */
  atributos: string;
  /** Descrição longa do conteúdo (RN-CAT-08): entra na busca com o peso dos atributos, o menor. */
  descricao?: string | null | undefined;
  /** RN-CAT-19: só produto ativo entra na base de nomes de veículo; ausente = ativo. */
  ativo?: boolean | undefined;
  /** RN-CAT-11: Aplicação (descrição 2) do cadastro; '' = sem aplicação (o ranking fica igual ao de antes). */
  aplicacao: string;
  /** RN-CAT-09: referências cruzadas ativas (até 32); marca inativa já fica de fora. */
  referencias: readonly Referencia[];
  /** Saldo visível ao usuário (filiais dele). Maior que zero = tem estoque. */
  estoque: number;
  /** Vendas recentes (qualquer escala; normalizadas pelo maior valor dos candidatos). */
  vendas: number;
  campanha: boolean;
  /** Preço na tabela do cliente; nulo = sem preço. */
  preco_cents: number | null;
  /** T-0119: termos já calculados na carga do índice (mesmo resultado de `tokensDoDoc`); ausente = calcula na hora. */
  tokens?: TokensDoDoc | undefined;
}

/** Termos de cada campo do documento (a busca tolerante compara a palavra da consulta com eles). */
export interface TokensDoDoc {
  nome: string[];
  /** SKU, EAN, chaves do SKU/EAN, código compacto e códigos das referências cruzadas. */
  codigo: string[];
  marca: string[];
  categoria: string[];
  atributos: string[];
  /**
   * RN-CAT-19: as mesmas palavras sem o singular, só dos campos em que o singular mudou alguma palavra (nome de veículo casa a
   * palavra inteira). Campo ausente = igual aos termos.
   */
  inteiros?: { nome?: string[]; marca?: string[]; categoria?: string[]; atributos?: string[] } | undefined;
}

/** Termos dos campos do documento. `semMemo` evita encher a memória de textos normalizados na carga de 20 mil produtos. */
export function tokensDoDoc(d: Pick<DocBusca, 'sku' | 'ean' | 'nome' | 'marca' | 'categoria' | 'atributos' | 'referencias'> & Partial<Pick<DocBusca, 'external_id' | 'descricao'>>, semMemo = false): TokensDoDoc {
  const tk = semMemo ? tokensDeBuscaSemMemo : tokensDeBusca;
  const referencias = d.referencias ?? [];
  const nome = tokensComInteiros(d.nome, semMemo);
  const marca = tokensComInteiros(`${d.marca} ${marcasDasReferencias(referencias)}`.trim(), semMemo);
  const categoria = tokensComInteiros(d.categoria, semMemo);
  const atributos = tokensComInteiros(`${d.atributos} ${textoDescricaoParaBusca(d.descricao)}`.trim(), semMemo);
  const inteiros = nome.inteiros || marca.inteiros || categoria.inteiros || atributos.inteiros ? { ...(nome.inteiros ? { nome: nome.inteiros } : {}), ...(marca.inteiros ? { marca: marca.inteiros } : {}), ...(categoria.inteiros ? { categoria: categoria.inteiros } : {}), ...(atributos.inteiros ? { atributos: atributos.inteiros } : {}) } : undefined;
  const termosRef = referencias.flatMap((r) => tk(r.codigo));
  const codigoErp = d.external_id?.trim() ?? '';
  return {
    nome: nome.termos,
    codigo: tk(`${d.sku} ${d.ean ?? ''} ${codigoErp}`.trim()).concat([d.sku, d.ean ?? '', codigoErp].map((c) => chaveDeTermo(c)).filter(Boolean), codigosCompactosDoProduto(d.sku, codigoErp, referencias.map((r) => r.codigo)), termosRef),
    marca: marca.termos,
    categoria: categoria.termos,
    atributos: atributos.termos,
    inteiros,
  };
}

/** Tamanho máximo da descrição longa que entra na busca (20 mil produtos: o índice não pode crescer sem limite). */
export const LIMITE_DESCRICAO_BUSCA = 400;

/** RN-CAT-08: descrição longa do conteúdo como entra na busca (primeiros 400 caracteres; vazia = ''). */
export function textoDescricaoParaBusca(descricao: string | null | undefined): string {
  return (descricao ?? '').trim().slice(0, LIMITE_DESCRICAO_BUSCA);
}

/** RN-CAT-09: marcas concorrentes das referências cruzadas (sem repetir) como texto de busca; sem marca = ''. */
export function marcasDasReferencias(referencias: readonly { marca_nome?: string | null | undefined }[]): string {
  return [...new Set(referencias.map((r) => r.marca_nome?.trim() ?? '').filter(Boolean))].join(' ');
}

/** RN-CAT-09: chaves de comparação da marca própria e das marcas concorrentes das referências (sem repetir nem vazias). Uma regra para o filtro e o índice. */
export function chavesDeMarcaDoProduto(marca: string, referencias: readonly { marca_nome?: string | null | undefined }[] = []): string[] {
  return [...new Set([marca, ...referencias.map((r) => r.marca_nome ?? '')].map(chaveDeTermo).filter(Boolean))];
}

/** RN-CAT-08/09: códigos compactos do produto no índice (SKU, código ERP e códigos das referências), sem repetir nem vazios. Uma função para o índice do app e o da API. */
export function codigosCompactosDoProduto(sku: string, externalId: string | null | undefined, codigosReferencias: readonly string[]): string[] {
  return [...new Set([codigoCompacto(sku), codigoCompacto(externalId ?? ''), ...codigosReferencias.map((c) => codigoCompacto(c))].filter(Boolean))];
}

/** Termos já preparados por produto (carga do índice); a vida da entrada é a do objeto do produto. */
export const TOKENS_DO_PRODUTO = new WeakMap<object, TokensDoDoc>();

/** `aplicacao` é o padrão de `peso_aplicacao` (RN-CAT-12); o ranking usa o do tenant. */
const PESO_CAMPO = { nome: 1, codigo: 1, marca: 0.6, categoria: 0.4, atributos: 0.3, aplicacao: 0.5 } as const;
/** RN-CAT-09: tamanho do código (já compactado) para casar por n-grama. */
const CODIGO_MIN = 3;
const CODIGO_MAX = 30;

/**
 * RN-CAT-09: n-gramas compactos da consulta (1 a 3 palavras seguidas, de 3 a 30 caracteres depois de compactadas) que
 * podem ser um código. Um termo só precisa de letra E dígito ("cb3401"); 2 ou 3 termos, de ao menos um dígito
 * ("cb 3401"). "3401" sozinho não conta: casa só pelo termo.
 */
export function codigosDaConsulta(texto: string): string[] {
  const palavras = String(texto ?? '').split(/\s+/).filter(Boolean);
  const achados = new Set<string>();
  for (const { colada, n } of coladas(palavras, 3)) {
    if (colada.length < CODIGO_MIN || colada.length > CODIGO_MAX || !/\d/.test(colada)) continue;
    if (n === 1 && !/[a-z]/.test(colada)) continue;
    achados.add(colada);
  }
  return [...achados];
}

/** Um n-grama da consulta: `n` palavras seguidas a partir da posição `de`, coladas e compactadas (`codigoCompacto`). */
interface Colada {
  de: number;
  n: number;
  colada: string;
}

/**
 * Núcleo único dos n-gramas colados (RN-CAT-09 código e RN-CAT-20 vizinhas no texto): de 1 a `max` palavras seguidas, coladas.
 * Quem chama filtra o que vale (código pede dígito; texto pede letras, 3 ou mais em cada palavra).
 */
function coladas(palavras: readonly string[], max: number): Colada[] {
  const saida: Colada[] = [];
  for (let de = 0; de < palavras.length; de++) {
    for (let n = 1; n <= max && de + n <= palavras.length; n++) saida.push({ de, n, colada: codigoCompacto(palavras.slice(de, de + n).join('')) });
  }
  return saida;
}

/**
 * RN-CAT-20: as palavras vizinhas da busca, coladas, que podem ser a palavra grudada do texto ou da aplicação ("space fox" → "spacefox").
 * Um par por grupo vizinho (a palavra digitada de cada grupo, sem sinônimo de várias palavras); cada palavra só de letras, com 3 ou mais.
 * `modo`: a palavra junta é a última digitada quando o segundo grupo é o último ("space fo" → começo de palavra); senão só inteira.
 * `grupos` guarda os dois grupos que a palavra junta cobre de uma vez.
 */
interface ParColado {
  grupos: readonly [number, number];
  palavra: PalavraPlano;
}
export function paresColados(grupos: readonly (readonly string[])[]): ParColado[] {
  const digitadas = grupos.map((g) => g[0] ?? '');
  const pares: ParColado[] = [];
  for (const { de, n, colada } of coladas(digitadas, 2)) {
    if (n !== 2) continue;
    const duas = [digitadas[de]!, digitadas[de + 1]!];
    if (!duas.every((w) => soLetras(w))) continue;
    pares.push({ grupos: [de, de + 1], palavra: { q: colada, modo: de + 1 === grupos.length - 1 ? 'p' : 'v' } });
  }
  return pares;
}
const NIVEL = { exato: 1, prefixo: 0.7, digitacao: 0.5 } as const;

/** Termos da aplicação para casar por igualdade e prefixo (sem tolerância de digitação: ela fica nos campos curtos). */
interface TermosAplicacao {
  /** Ordenados e sem repetição; as cadeias vêm do vocabulário compartilhado (cada termo existe uma vez só na memória). */
  ordenados: readonly string[];
  /** RN-CAT-19: as palavras sem o singular (nome de veículo), ordenadas; ausente = iguais às de `ordenados`. */
  inteiros?: readonly string[];
}
/** Vocabulário compartilhado: "dianteiro" de 20 mil aplicações é uma cadeia só (a memória guarda ponteiros, não cópias). */
const VOCABULARIO = new Map<string, string>();
const LIMITE_VOCABULARIO = 50_000;
function internar(t: string): string {
  const v = VOCABULARIO.get(t);
  if (v !== undefined) return v;
  if (VOCABULARIO.size >= LIMITE_VOCABULARIO) VOCABULARIO.clear();
  VOCABULARIO.set(t, t);
  return t;
}
function termosDaAplicacao(texto: string): TermosAplicacao {
  const { termos, inteiros } = tokensComInteiros(texto, true);
  return { ordenados: [...new Set(termos)].map(internar).sort(), ...(inteiros ? { inteiros: [...new Set(inteiros)].map(internar).sort() } : {}) };
}

/** Posição do primeiro termo >= q (busca binária). */
function primeiroNaoMenor(o: readonly string[], q: string): number {
  let a = 0;
  let b = o.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (o[m]! < q) a = m + 1;
    else b = m;
  }
  return a;
}

/** Mesmo critério de `nivelDaPalavra` para exato e prefixo (medidas e códigos só exatos), em O(log n) sobre os termos ordenados. */
function nivelNaAplicacao(p: PalavraPlano, t: TermosAplicacao): number {
  const q = p.q;
  // nome de veículo: palavra inteira, sem o singular
  const o = p.modo === 'v' ? (t.inteiros ?? t.ordenados) : t.ordenados;
  const i = primeiroNaoMenor(o, q);
  if (i < o.length && o[i] === q) return NIVEL.exato;
  // RN-CAT-20: nome de veículo também casa a palavra grudada da base
  if (p.ou) for (const w of p.ou) {
    const k = primeiroNaoMenor(o, w);
    if (k < o.length && o[k] === w) return NIVEL.exato;
  }
  // RN-CAT-19: na aplicação só a última palavra digitada vale por começo de palavra, e nome de veículo só inteiro
  if (p.modo !== 'p' || q.length < 3 || /\d/.test(q) || MEDIDA_RE.test(q)) return 0;
  // o primeiro termo >= q é o único candidato a prefixo (um termo maior que q e que começa com q fica logo depois de q)
  return i < o.length && o[i]!.startsWith(q) ? NIVEL.prefixo : 0;
}

function melhorNivelAplicacao(palavras: readonly PalavraPlano[], t: TermosAplicacao): number {
  if (palavras.length === 0) return 0;
  let menor = 1;
  for (const q of palavras) {
    menor = Math.min(menor, nivelNaAplicacao(q, t));
    if (menor === 0) return 0;
  }
  return menor;
}

interface AnaliseAplicacao {
  /** Texto de origem: a entrada só vale enquanto o cadastro não muda (mesma função de `updated_at` do produto, sem depender dele). */
  texto: string;
  anos: number[];
  /** Termos do texto inteiro: só calculados quando a busca não precisa casar por trecho. */
  todos?: TermosAplicacao;
  /** Consulta com ano, motor ou geração. A lista vazia sinaliza uma aplicação sem divisões. */
  trechos?: { anos: number[]; termos: TermosAplicacao }[];
}
type Trecho = { anos: number[]; termos: TermosAplicacao };
/**
 * Memória da análise por produto: chave curta `produto_id|ano` (T-0084 §4.5), validada pelo texto da aplicação (que só muda
 * quando o `updated_at` do produto muda). Teto de 800 entradas (2 × 400 candidatos) com LRU: sai o menos usado, nunca tudo de uma vez.
 * A chave pelo texto inteiro, com 3.000 entradas, mediu 90 MB.
 */
const MEMO_APLICACAO = new Map<string, AnaliseAplicacao>();
export const LIMITE_MEMO_APLICACAO = 800;
/** Trechos iguais se repetem entre produtos ("Fiat Uno 1.0 2010–2014"): a análise de cada trecho sai uma vez só. */
const MEMO_TRECHOS = new Map<string, Trecho>();
export const LIMITE_MEMO_TRECHOS = 2000;
export function esquecerMemoriaRanking(): void {
  MEMO_APLICACAO.clear();
  MEMO_TRECHOS.clear();
  VOCABULARIO.clear();
}

const bytesDeTermos = (t: TermosAplicacao | undefined) => (t ? 48 + 8 * (t.ordenados.length + (t.inteiros?.length ?? 0)) : 0); // ponteiros: as cadeias são do vocabulário
/** Estimativa determinística (bytes) da memória do ranking: cadeias a 2 bytes/caractere, sobrecarga fixa por termo e por entrada. */
export function estimarMemoriaRanking(): { entradas: number; trechos: number; bytes: number } {
  let bytes = 0;
  const vistos = new Set<Trecho>();
  for (const [k, a] of MEMO_APLICACAO) {
    bytes += 200 + k.length * 2 + a.texto.length * 2 + 8 * a.anos.length + bytesDeTermos(a.todos);
    for (const t of a.trechos ?? []) if (!vistos.has(t)) { vistos.add(t); bytes += 64 + 8 * t.anos.length + bytesDeTermos(t.termos); }
  }
  for (const [k, t] of MEMO_TRECHOS) if (!vistos.has(t)) bytes += 200 + k.length * 2 + 8 * t.anos.length + bytesDeTermos(t.termos);
  for (const v of VOCABULARIO.keys()) bytes += 40 + v.length * 2;
  return { entradas: MEMO_APLICACAO.size, trechos: MEMO_TRECHOS.size, bytes };
}

function analisarTrecho(seg: string, anoAtual: number): Trecho {
  const chave = `${anoAtual}|${seg}`;
  let t = MEMO_TRECHOS.get(chave);
  if (!t) {
    const e = expandirAplicacao(seg, { anoAtual });
    t = { anos: e.anos, termos: termosDaAplicacao(e.textoIndice) };
    if (MEMO_TRECHOS.size >= LIMITE_MEMO_TRECHOS) MEMO_TRECHOS.delete(MEMO_TRECHOS.keys().next().value!);
    MEMO_TRECHOS.set(chave, t);
  }
  return t;
}
function analisarAplicacao(id: string, aplicacao: string, anoAtual: number, comTrechos: boolean): AnaliseAplicacao & { todos: TermosAplicacao } {
  const chave = `${id}|${anoAtual}`;
  let novo: ReturnType<typeof expandirAplicacao> | undefined;
  let a = MEMO_APLICACAO.get(chave);
  if (a && a.texto !== aplicacao) a = undefined; // cadastro mudou
  if (a) {
    MEMO_APLICACAO.delete(chave); // LRU: o usado agora vira o mais novo
    MEMO_APLICACAO.set(chave, a);
  } else {
    const e = expandirAplicacao(aplicacao, { anoAtual });
    novo = e;
    a = { texto: aplicacao, anos: e.anos };
    MEMO_APLICACAO.delete(chave);
    if (MEMO_APLICACAO.size >= LIMITE_MEMO_APLICACAO) MEMO_APLICACAO.delete(MEMO_APLICACAO.keys().next().value!);
    MEMO_APLICACAO.set(chave, a);
  }
  if (comTrechos && !a.trechos) {
    const partes = separarAplicacoes(aplicacao)
      .split(SEPARADOR_SEGMENTO)
      .map((x) => x.trim())
      .filter((x) => x !== '');
    a.trechos = partes.length > 1 ? partes.map((seg) => analisarTrecho(seg, anoAtual)) : [];
  }
  // o texto expandido não fica na memória (só os termos): reexpandir custa pouco perto de guardar ~2× o cadastro
  if ((!comTrechos || !a.trechos?.length) && !a.todos) a.todos = termosDaAplicacao(novo?.textoIndice ?? expandirAplicacao(aplicacao, { anoAtual }).textoIndice);
  return a as AnaliseAplicacao & { todos: TermosAplicacao };
}
const MEDIDA_RE = /^\d+(\.\d+)?(ml|g|cm|mm|un)$/;
const arred6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Distância de edição (inserção, remoção, troca e transposição de letras vizinhas). */
export function distanciaEdicao(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const custo = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + custo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

/**
 * `distanciaEdicao(a, b) <= max` sem montar a matriz inteira (T-0119, D-T0107b): só a faixa |i-j| <= max e saída assim que a
 * linha e a anterior (por causa da troca de vizinhas) passam de `max`. Mesmo resultado da distância completa.
 */
export function dentroDaDistancia(a: string, b: string, max: number): boolean {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return false;
  const INF = max + 1;
  if (lb + 1 > LINHA_A.length) {
    LINHA_A = new Int32Array(lb + 1);
    LINHA_B = new Int32Array(lb + 1);
    LINHA_C = new Int32Array(lb + 1);
  }
  let ant2 = LINHA_C;
  let ant = LINHA_A;
  let atual = LINHA_B;
  for (let j = 0; j <= lb; j++) ant[j] = j <= max ? j : INF;
  let minAnt = 0;
  for (let i = 1; i <= la; i++) {
    atual.fill(INF, 0, lb + 1);
    if (i <= max) atual[0] = i;
    let minAtual = atual[0]!;
    const de = Math.max(1, i - max);
    const ate = Math.min(lb, i + max);
    for (let j = de; j <= ate; j++) {
      const custo = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      let v = Math.min(ant[j]! + 1, atual[j - 1]! + 1, ant[j - 1]! + custo);
      if (i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) v = Math.min(v, ant2[j - 2]! + 1);
      if (v > INF) v = INF;
      atual[j] = v;
      if (v < minAtual) minAtual = v;
    }
    if (minAtual > max && minAnt > max) return false;
    const velha = ant2;
    ant2 = ant;
    ant = atual;
    atual = velha;
    minAnt = minAtual;
  }
  return ant[lb]! <= max;
}
let LINHA_A = new Int32Array(64);
let LINHA_B = new Int32Array(64);
let LINHA_C = new Int32Array(64);

/** Medidas e códigos (com dígito) só casam exatos (usado pelo ranking e pelo índice de pré-seleção). */
export const soCasaExato = (q: string): boolean => /\d/.test(q) || MEDIDA_RE.test(q);
/** Erros de digitação aceitos para a palavra (4 a 7 letras: 1; 8 ou mais: 2; menos de 4: nenhum). */
export const toleranciaDaPalavra = (q: string): number => (q.length >= 8 ? 2 : q.length >= 4 ? 1 : 0);

/** Quanto a palavra da consulta casa com um termo do campo: exato 1; prefixo (3+ letras) 0,7; erro de digitação 0,5. */
export function nivelDaPalavra(q: string, termo: string, opcoes: { prefixo?: boolean; digitacao?: boolean } = {}): number {
  if (q === termo) return NIVEL.exato;
  if (soCasaExato(q)) return 0; // medidas e códigos só casam exatos
  if (opcoes.prefixo !== false && q.length >= 3 && termo.length > q.length && termo.startsWith(q)) return NIVEL.prefixo;
  if (opcoes.digitacao !== false && q.length >= 4) {
    const tolerancia = toleranciaDaPalavra(q);
    // T-0052-B4: a distância é no mínimo a diferença de tamanho; evita montar a matriz para quase todos os termos
    if (Math.abs(q.length - termo.length) <= tolerancia && dentroDaDistancia(q, termo, tolerancia)) return NIVEL.digitacao;
  }
  return 0;
}

/**
 * RN-CAT-19: como cada palavra da consulta casa. `v` = nome de veículo (só inteira, sem singular, em qualquer campo); `p` = última palavra
 * digitada (começo de palavra e erro de digitação, como antes); `i` = as outras (inteira, mais o erro de digitação nos campos de texto).
 */
export interface PalavraPlano {
  q: string;
  modo: 'v' | 'p' | 'i';
  /** RN-CAT-20: nome de veículo (`modo` `v`) também casa estas palavras grudadas da base (CrossFox, SpaceFox para "fox"). */
  ou?: readonly string[];
}
/** Plano de cada alternativa de cada grupo (mesma forma de `grupos`). */
type PlanoDosGrupos = PalavraPlano[][][];
const SEM_VEICULOS: ReadonlySet<string> = new Set();

/** RN-CAT-19: só a última palavra (de cada alternativa do último grupo) vale por começo de palavra; nome de veículo, só inteiro. */
export function planejarGrupos(grupos: readonly (readonly string[])[], veiculos: ReadonlySet<string> = SEM_VEICULOS): PlanoDosGrupos {
  return grupos.map((g, gi) =>
    g.map((alt) => {
      const ws = alt.split(' ').filter(Boolean);
      return ws.map((q, wi): PalavraPlano => {
        if (!veiculos.has(q)) return { q, modo: gi === grupos.length - 1 && wi === ws.length - 1 ? 'p' : 'i' };
        const ou = veiculos instanceof NomesDeVeiculo ? veiculos.derivadas.get(q) : undefined;
        return ou ? { q, modo: 'v', ou } : { q, modo: 'v' };
      });
    }),
  );
}

interface CampoTermos {
  termos: readonly string[];
  /** Termos sem o singular (nome de veículo); ausente = os próprios termos. */
  inteiros?: readonly string[] | undefined;
}

function nivelNoCampo(p: PalavraPlano, c: CampoTermos): number {
  if (p.modo === 'v') {
    const palavras = c.inteiros ?? c.termos;
    return palavras.includes(p.q) || (p.ou?.some((w) => palavras.includes(w)) ?? false) ? NIVEL.exato : 0;
  }
  const o = { prefixo: p.modo === 'p' };
  let melhor = 0;
  for (const t of c.termos) {
    const n = nivelDaPalavra(p.q, t, o);
    if (n > melhor) {
      melhor = n;
      if (n === NIVEL.exato) break;
    }
  }
  return melhor;
}

function melhorNivel(palavras: readonly PalavraPlano[], campo: CampoTermos): number {
  if (palavras.length === 0) return 0;
  let menor = 1;
  for (const p of palavras) {
    menor = Math.min(menor, nivelNoCampo(p, campo));
    if (menor === 0) return 0;
  }
  return menor;
}

export interface PontuacaoTextual {
  /** 0..1: média, entre os termos da consulta, do melhor acerto (nível × peso do campo). */
  pontos: number;
  casados: number;
  total: number;
  /** RN-CAT-12: todo grupo que casou só casou no campo Aplicação (nenhum no nome, código, marca, categoria ou atributos). */
  so_aplicacao: boolean;
  /** RN-CAT-09: índice (em `doc.referencias`) da referência cruzada que casou com a consulta, ou nulo. */
  referencia_casada: number | null;
}

export interface OpcoesPontuacao {
  /** RN-CAT-19: nomes de veículo da base do tenant (`nomesDeVeiculo`); ausente = nenhum. */
  veiculos?: ReadonlySet<string>;
  /** Plano já montado por `planejarGrupos` (o ranking monta uma vez para todos os documentos). */
  plano?: PlanoDosGrupos;
  /** Vizinhas juntas já montadas por `paresColados` (RN-CAT-20); ausente = montadas aqui. */
  pares?: readonly ParColado[];
  /** RN-CAT-12: `peso_aplicacao` do tenant (padrão 0,5). */
  pesoAplicacao?: number;
  /** Ano civil no fuso do tenant (relógio injetado, ADR 0015): expande as faixas da aplicação. */
  anoAtual?: number;
}

const SEM_PONTOS = (total: number): PontuacaoTextual => ({ pontos: 0, casados: 0, total, so_aplicacao: false, referencia_casada: null });

/** RN-CAT-09: primeira referência cujo código casa exato com um termo da consulta (cru ou compacto). */
function referenciaCasada(grupos: readonly (readonly string[])[], referencias: readonly Referencia[]): number | null {
  if (referencias.length === 0) return null;
  const termos = new Set<string>();
  for (const g of grupos) for (const alt of g) termos.add(alt);
  const ngramas = codigosDaConsulta(grupos.map((g) => g[0] ?? '').join(' '));
  for (let i = 0; i < referencias.length; i++) {
    const cod = codigoCompacto(referencias[i]!.codigo);
    if (cod && (termos.has(cod) || ngramas.includes(cod))) return i;
    const toks = tokensDeBusca(referencias[i]!.codigo);
    if (toks.length > 0 && (toks.every((t) => termos.has(t)) || toks.some((t) => /\d/.test(t) && termos.has(t)))) return i;
  }
  return null;
}

/** Pontuação textual de um documento para os grupos de alternativas da consulta (ver `expandirSinonimos`). */
export function pontuacaoTextual(grupos: readonly (readonly string[])[], doc: DocBusca, opcoes: OpcoesPontuacao = {}): PontuacaoTextual {
  if (grupos.length === 0) return SEM_PONTOS(0);
  const referencias = doc.referencias ?? [];
  const tk = doc.tokens ?? tokensDoDoc(doc);
  const plano = opcoes.plano ?? planejarGrupos(grupos, opcoes.veiculos);
  const campos: (CampoTermos & { peso: number })[] = [
    { termos: tk.nome, inteiros: tk.inteiros?.nome, peso: PESO_CAMPO.nome },
    { termos: tk.codigo, peso: PESO_CAMPO.codigo },
    { termos: tk.marca, inteiros: tk.inteiros?.marca, peso: PESO_CAMPO.marca },
    { termos: tk.categoria, inteiros: tk.inteiros?.categoria, peso: PESO_CAMPO.categoria },
    { termos: tk.atributos, inteiros: tk.inteiros?.atributos, peso: PESO_CAMPO.atributos },
  ];
  // RN-CAT-12: sem aplicação o campo nem entra (resultado e custo iguais aos de antes)
  const aplicacao = doc.aplicacao ?? '';
  const pesoAplicacao = opcoes.pesoAplicacao ?? PESO_CAMPO.aplicacao;
  const anoAtual = opcoes.anoAtual ?? 0;
  const porTrecho = grupos.some((g) => g.some((alt) => ehAnoDaConsulta(alt) || /^(?:g\d{1,2}|\d\.\d)$/.test(alt)));
  // RN-CAT-20: a palavra grudada do texto casa as duas vizinhas de uma vez; vale para os dois grupos
  const pares = opcoes.pares ?? paresColados(grupos);
  const paresDoGrupo = grupos.map((_g, gi) => pares.filter((x) => x.grupos[0] === gi || x.grupos[1] === gi).map((x) => x.palavra));
  const outros = grupos.map((_g, gi) => {
    let m = 0;
    for (const alt of plano[gi]!) for (const c of campos) m = Math.max(m, melhorNivel(alt, c) * c.peso);
    for (const w of paresDoGrupo[gi]!) for (const c of campos) m = Math.max(m, nivelNoCampo(w, c) * c.peso);
    return m;
  });
  let refMemo: number | null | undefined;
  const refCasada = () => (refMemo === undefined ? (refMemo = referenciaCasada(grupos, referencias)) : refMemo);
  const montar = (soma: number, casados: number, casadosSoAplicacao: number, casouPalavra: boolean): PontuacaoTextual => {
    // número solto ("50") não basta para o produto ser relevante quando a consulta também tem palavras
    const temPalavra = grupos.some((g) => g.some((alt) => /[a-z]/.test(alt)));
    const s = temPalavra && !casouPalavra ? 0 : soma;
    return { pontos: arred6(s / grupos.length), casados, total: grupos.length, so_aplicacao: casados > 0 && casadosSoAplicacao === casados, referencia_casada: refCasada() };
  };
  /** `termosApl` nulo = sem campo aplicação. `exigirAno`: o ano da consulta fora dos anos desse trecho faz o grupo do ano não casar. */
  const avaliar = (termosApl: TermosAplicacao | null, anosApl: number[], exigirAno: boolean): PontuacaoTextual => {
    let soma = 0;
    let casados = 0;
    let casadosSoAplicacao = 0;
    let casouPalavra = false;
    for (let gi = 0; gi < grupos.length; gi++) {
      const grupo = grupos[gi]!;
      const melhorOutros = outros[gi]!;
      let melhor = melhorOutros;
      if (termosApl) {
        let melhorAplicacao = 0;
        for (const alt of plano[gi]!) melhorAplicacao = Math.max(melhorAplicacao, melhorNivelAplicacao(alt, termosApl) * pesoAplicacao);
        for (const w of paresDoGrupo[gi]!) melhorAplicacao = Math.max(melhorAplicacao, nivelNaAplicacao(w, termosApl) * pesoAplicacao);
        melhor = Math.max(melhor, melhorAplicacao);
        // RN-CAT-12 + R-20261120-103142: ano da consulta fora dos anos da aplicação = o grupo do ano não casa, salvo se casar em outro campo
        const anosDoGrupo = grupo.filter((alt) => ehAnoDaConsulta(alt));
        if (exigirAno && melhorOutros === 0 && anoForaDaAplicacao(anosDoGrupo.map(Number), anosApl)) melhor = 0;
      }
      if (melhor > 0) {
        casados++;
        if (melhorOutros === 0) casadosSoAplicacao++;
        if (grupo.some((alt) => /[a-z]/.test(alt))) casouPalavra = true;
      }
      soma += melhor;
    }
    return montar(soma, casados, casadosSoAplicacao, casouPalavra);
  };

  if (aplicacao === '') return avaliar(null, [], false);
  // atalho: se todo termo já casa nos outros campos com nota >= à máxima possível da aplicação (o peso), ela não muda nada
  // (nem a nota, nem `so_aplicacao`, nem o grupo do ano, que só zera onde os outros campos zeram): mesmo resultado, sem analisar
  if (outros.every((o) => o > 0 && o >= pesoAplicacao)) return avaliar(null, [], false);
  const analise = analisarAplicacao(doc.id, aplicacao, anoAtual, porTrecho);
  const trechos = porTrecho ? analise.trechos : undefined;
  if (!trechos?.length) {
    return avaliar(analise.todos, analise.anos, analise.anos.length > 0);
  }
  // RN-CAT-12 (T-0084-A4): ano, motor ou geração e modelo têm de casar no MESMO trecho: cada trecho é
  // avaliado sozinho e vale o que cobre mais grupos (R-20261120-194335: a cobertura manda na regra de exibição), depois a nota
  let melhorResultado: PontuacaoTextual | null = null;
  for (const t of trechos) {
    const r = avaliar(t.termos, t.anos, true);
    if (melhorResultado === null || r.casados > melhorResultado.casados || (r.casados === melhorResultado.casados && r.pontos > melhorResultado.pontos)) melhorResultado = r;
  }
  return melhorResultado ?? SEM_PONTOS(grupos.length);
}

/** Combina a nota textual com a semântica (0..1). Sem nota semântica vale só o texto. */
export function combinarNotas(textual: number, semantica: number | null, pesoSemantico: number): number {
  if (semantica === null) return textual;
  const s = Math.min(1, Math.max(0, semantica));
  return arred6((1 - pesoSemantico) * textual + pesoSemantico * s);
}

export interface SinaisDeBoost {
  estoque: number;
  /** Vendas normalizadas 0..1 (vendas ÷ maior venda dos candidatos). */
  vendas_norm: number;
  campanha: boolean;
}

/** Nota final: nota-base + boosts por estoque, mais vendido e campanha (só se a nota-base > 0). */
export function notaFinal(base: number, sinais: SinaisDeBoost, p: Pick<ParametrosCatalogo, 'peso_estoque' | 'peso_mais_vendido' | 'peso_campanha'>): number {
  if (!(base > 0)) return 0;
  const vendas = Math.min(1, Math.max(0, sinais.vendas_norm));
  return arred6(base + (sinais.estoque > 0 ? p.peso_estoque : 0) + p.peso_mais_vendido * vendas + (sinais.campanha ? p.peso_campanha : 0));
}

export interface ItemRankeado {
  doc: DocBusca;
  nota: number;
  textual: number;
  semantica: number | null;
  /** Veio do código exato (SKU/EAN/referência cruzada). */
  exato: boolean;
  /** RN-CAT-12: casou só pela aplicação; na ordenação por relevância vem depois de quem casou pelo nome. */
  so_aplicacao: boolean;
  /** RN-CAT-09: índice da referência cruzada que casou ("Equivale a"), ou nulo. */
  referencia_casada: number | null;
  /** R-20261120-103142: quantas palavras (grupos de sinônimos) da consulta o produto casa; o exato por código casa todas. */
  casados: number;
}

export interface EntradaRanking {
  filtros: FiltrosInterpretados;
  sinonimos: readonly SinonimoDoTenant[];
  parametros: ParametrosCatalogo;
  /** Nota semântica 0..1 por id de produto (quando há busca vetorial). Se o mapa tem alguma nota, quem não tem leva 0. */
  semantica?: ReadonlyMap<string, number>;
  /** Ano civil no fuso do tenant (relógio injetado, ADR 0015): expande as faixas de anos da aplicação. */
  anoAtual: number;
  /** T-0119: maior `vendas` do universo completo, quando `docs` já veio pré-selecionado (normaliza o boost sem mudar a nota). */
  maxVendas?: number;
  /** RN-CAT-19: nomes de veículo da base inteira do tenant. Ausente = calculado dos próprios `docs` (só serve quando `docs` é a base inteira). */
  veiculos?: ReadonlySet<string>;
}

const mesmaChave = (a: string, b: string) => chaveDeTermo(a) === chaveDeTermo(b);

export { codigoCompacto };

/** RN-CAT-09: marca e código inteiros precisam estar no mesmo registro, inclusive para exibir "Equivale a". */
export function indiceReferenciaExata(referencias: readonly Referencia[] | undefined, compacto: string, marca?: string): number {
  if (!compacto || !referencias?.length) return -1;
  const chave = marca === undefined ? null : chaveSemAcento(marca);
  if (chave === '') return -1;
  return referencias.findIndex((r) => codigoCompacto(r.codigo) === compacto && (chave === null || chaveSemAcento(r.marca_nome) === chave));
}

/** Mesma igualdade na vitrine, no seletor e no orçamento. Um trecho da referência nunca é prova. */
export function origemDoCodigo(d: Pick<DocBusca, 'ean' | 'sku' | 'external_id'> & { referencias?: DocBusca['referencias'] }, compacto: string, tipo?: 'ean' | 'sku' | 'erp' | 'referencia') {
  if (!compacto) return null;
  if ((!tipo || tipo === 'sku') && codigoCompacto(d.sku) === compacto) return 'sku';
  if ((!tipo || tipo === 'ean') && codigoCompacto(d.ean) === compacto) return 'ean';
  if ((!tipo || tipo === 'erp') && codigoCompacto(d.external_id) === compacto) return 'erp';
  return (!tipo || tipo === 'referencia') && indiceReferenciaExata(d.referencias, compacto) >= 0 ? 'referencia' : null;
}

export function casaComCodigo(d: Pick<DocBusca, 'ean' | 'sku' | 'external_id'> & { referencias?: DocBusca['referencias'] }, code: NonNullable<FiltrosInterpretados['code']>): boolean {
  const alvo = codigoCompacto(code.value);
  if (code.type === 'ean') return alvo !== '' && codigoCompacto(d.ean) === alvo;
  return origemDoCodigo(d, alvo) !== null;
}

/** Filtros estruturados (RN-CAT-01): marca, categoria, faixa de preço e estoque. O código é tratado à parte. */
export function casaComFiltros(d: Pick<DocBusca, 'marca' | 'categoria' | 'preco_cents' | 'estoque'> & { referencias?: DocBusca['referencias'] | undefined }, f: FiltrosInterpretados): boolean {
  if (f.brand !== null && !chavesDeMarcaDoProduto(d.marca, d.referencias).includes(chaveDeTermo(f.brand))) return false;
  if (f.line !== null && !mesmaChave(d.categoria, f.line)) return false;
  if (f.min_price_cents !== null || f.max_price_cents !== null) {
    if (d.preco_cents === null) return false;
    if (f.min_price_cents !== null && d.preco_cents < f.min_price_cents) return false;
    if (f.max_price_cents !== null && d.preco_cents > f.max_price_cents) return false;
  }
  if (f.stock === 'com' && !(d.estoque > 0)) return false;
  if (f.stock === 'sem' && d.estoque > 0) return false;
  return true;
}

/** RN-CAT-09: referência cruzada cujo código compacto é o código/n-grama da consulta. */
function referenciaPorCodigo(doc: DocBusca, filtros: FiltrosInterpretados, ngramas: readonly string[]): number | null {
  const alvos = filtros.code ? [...ngramas, codigoCompacto(filtros.code.value)] : ngramas;
  return indiceDaReferenciaCruzada(alvos, doc.referencias ?? []);
}

/** RN-CAT-09: menor pedaço de código (compacto) que já acha uma referência cruzada. */
const MINIMO_PEDACO_REFERENCIA = 4;

/**
 * RN-CAT-09: índice da referência cruzada cujo código compacto é, ou contém, algum dos trechos compactos da consulta
 * (inteiro ou pedaço de 4+ caracteres com dígito). Nulo quando nenhuma casa. Usada pela busca do aparelho e pela da API.
 */
export function indiceDaReferenciaCruzada(trechos: readonly string[], referencias: readonly { codigo: string }[]): number | null {
  const pedacos = trechos.filter((t) => t.length >= MINIMO_PEDACO_REFERENCIA && /\d/.test(t));
  const i = referencias.findIndex((r) => {
    const cod = codigoCompacto(r.codigo);
    return cod !== '' && (trechos.includes(cod) || pedacos.some((t) => cod.includes(t)));
  });
  return i >= 0 ? i : null;
}
export const referenciaCruzadaContem = (trechos: readonly string[], referencias: readonly { codigo: string }[]): boolean => indiceDaReferenciaCruzada(trechos, referencias) !== null;

/** Chave do nome para o desempate; calculada uma vez por objeto (o sort comparava o mesmo nome dezenas de vezes). */
const CHAVE_DO_NOME = new WeakMap<object, string>();
export const nomeChave = (d: Pick<DocBusca, 'nome'>): string => {
  let k = CHAVE_DO_NOME.get(d);
  if (k === undefined) {
    k = semAcento(d.nome).toLowerCase();
    CHAVE_DO_NOME.set(d, k);
  }
  return k;
};
export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Aplica código exato, filtros e ranking. Devolve a lista completa ordenada (quem corta é o chamador).
 * Desempate (nesta ordem): código exato → nota final ↓ → nota textual ↓ → tem estoque → mais vendas → nome
 * (sem acento, ordem de código) → id. Com `sort` de preço, o preço manda e o resto desempata na mesma ordem.
 */
export function rankear(docs: readonly DocBusca[], entrada: EntradaRanking): ItemRankeado[] {
  const { filtros, parametros: p } = entrada;
  const grupos = expandirSinonimos(filtros.text, entrada.sinonimos);
  const comTexto = grupos.length > 0;
  const comSemantica = (entrada.semantica?.size ?? 0) > 0;
  const plano = planejarGrupos(grupos, comTexto ? (entrada.veiculos ?? nomesDeVeiculo(docs.filter((d) => d.ativo !== false).map(fonteDoProduto))) : SEM_VEICULOS);

  const pares = paresColados(grupos);
  const referencia = referenciaPedida(filtros);
  const codigoRef = codigoCompacto(referencia?.codigo);
  const paresExatos = new Map<string, number>();
  let candidatos = docs.filter((d) => {
    if (!casaComFiltros(d, filtros)) return false;
    if (!referencia) return true;
    const ref = indiceReferenciaExata(d.referencias, codigoRef, referencia.marca);
    if (ref < 0) return false;
    paresExatos.set(d.id, ref);
    return true;
  });
  let exatos = new Set<string>();
  if (filtros.code && !referencia) {
    const achados = candidatos.filter((d) => casaComCodigo(d, filtros.code!));
    if (achados.length > 0) {
      candidatos = achados;
      exatos = new Set(achados.map((d) => d.id));
    } else if (!comTexto) {
      return [];
    }
  }

  // RN-CAT-09: n-grama da consulta que bate com o SKU ou com uma referência cruzada também deixa o produto exato
  const ngramas = comTexto && !referencia ? codigosDaConsulta(filtros.text) : [];
  if (ngramas.length > 0) {
    for (const d of candidatos) {
      if (ngramas.includes(codigoCompacto(d.sku)) || referenciaCruzadaContem(ngramas, d.referencias ?? [])) exatos.add(d.id);
    }
  }

  const maxVendas = entrada.maxVendas ?? candidatos.reduce((m, d) => Math.max(m, d.vendas), 0);
  const itens: ItemRankeado[] = [];
  for (const doc of candidatos) {
    const pt = pontuacaoTextual(grupos, doc, { pesoAplicacao: p.peso_aplicacao, anoAtual: entrada.anoAtual, plano, pares });
    // Confirmar a referência não dispensa as outras palavras da consulta, inclusive modelo e ano.
    if (referencia && pt.casados < grupos.length) continue;
    const textual = pt.pontos;
    const semantica = comSemantica ? (entrada.semantica!.get(doc.id) ?? 0) : null;
    const exato = exatos.has(doc.id);
    const base = exato ? 1 : comTexto || comSemantica ? combinarNotas(textual, semantica, p.peso_semantico) : 1;
    const nota = notaFinal(base, { estoque: doc.estoque, vendas_norm: maxVendas > 0 ? doc.vendas / maxVendas : 0, campanha: doc.campanha }, p);
    const exata = exato && filtros.code ? indiceReferenciaExata(doc.referencias, codigoCompacto(filtros.code.value)) : -1;
    const ref = referencia ? paresExatos.get(doc.id) : exata < 0 ? null : exata;
    if (nota > 0) itens.push({ doc, nota, textual, semantica, exato, so_aplicacao: pt.so_aplicacao && !exato, referencia_casada: ref ?? pt.referencia_casada ?? (exato ? referenciaPorCodigo(doc, filtros, ngramas) : null), casados: exato ? grupos.length : pt.casados });
  }
  // R-20261120-194335 (substitui os "mais próximos" do R-20261120-103142): com texto, só aparece quem casa TODAS as palavras (o exato por código conta
  // como casa-tudo); se ninguém casa tudo, a lista é vazia. Só vale sem nota semântica (a vetorial traz quem não casa palavra).
  let lista = itens;
  if (comTexto && !comSemantica) lista = itens.filter((i) => i.casados === grupos.length);

  const preco = filtros.sort;
  return lista.sort((a, b) => {
    if (a.exato !== b.exato) return a.exato ? -1 : 1;
    if (preco) {
      const pa = a.doc.preco_cents;
      const pb = b.doc.preco_cents;
      if (pa !== pb) {
        if (pa === null) return 1;
        if (pb === null) return -1;
        return preco === 'preco_asc' ? pa - pb : pb - pa;
      }
    }
    return (
      Number(a.so_aplicacao) - Number(b.so_aplicacao) ||
      b.nota - a.nota ||
      b.textual - a.textual ||
      Number(b.doc.estoque > 0) - Number(a.doc.estoque > 0) ||
      b.doc.vendas - a.doc.vendas ||
      cmp(nomeChave(a.doc), nomeChave(b.doc)) ||
      cmp(a.doc.id, b.doc.id)
    );
  });
}
