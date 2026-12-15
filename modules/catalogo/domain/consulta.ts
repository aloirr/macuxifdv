/**
 * Interpretação de consulta em filtros estruturados SEM LLM (RF-CAT-01, RF-CAT-02, RN-CAT-01).
 * É o caminho de contingência da busca inteligente (limite diário, falha do provedor, offline) e também o que o
 * LLM não pode contradizer: código exato, valores de preço escritos na frase.
 */
import { FiltrosInterpretados } from '../contracts';
import { ehAnoDaConsulta } from './aplicacao';
import { codigoCompacto } from './codigo-busca';
import { chaveDeTermo, chaveSemAcento, normalizarTexto, tokensDeBusca } from './texto';
import { compararPtBr } from '@macuxi/comum/ordem';

/** Vocabulário do tenant: só marcas e categorias cadastradas viram filtro (RN-CAT-01). */
export interface VocabularioTenant {
  marcas: readonly string[];
  /** RN-CAT-09: marcas das referências ativas. Só a dupla com código vira filtro de referência. */
  marcasReferencia?: readonly string[];
  /** RN-CAT-13: mantém a pontuação da marca, que distingue "3RHO" de "3-RHO". */
  marcasReferenciaExatas?: ReadonlyMap<string, string>;
  /** Códigos inteiros das referências ativas, para distinguir a referência de um modelo ou SKU avulso. */
  codigosReferencia?: ReadonlySet<string>;
  /** Grafias compostas que já são um código inteiro, mesmo quando começam com outra marca. */
  codigosComEspaco?: ReadonlySet<string>;
  /** O dígito verificador sozinho não distingue uma referência de um EAN cadastrado. */
  eans?: ReadonlySet<string>;
  /** Categorias/linhas de produto (`ProductBase.line`). */
  linhas: readonly string[];
}

/** Dígito verificador de GTIN (EAN-8, UPC-A/12, EAN-13, GTIN-14). */
export function gtinValido(codigo: string): boolean {
  if (!/^\d+$/.test(codigo) || ![8, 12, 13, 14].includes(codigo.length)) return false;
  const digitos = codigo.split('').map(Number);
  const dv = digitos.pop()!;
  const soma = digitos.reverse().reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (soma % 10)) % 10 === dv;
}

const MEDIDA_RE = /^\d+(\.\d+)?(ml|g|cm|mm|un)$/;
const NUMERO_RE = /^\d+(\.\d+)?$/;
const DINHEIRO_RE = /^brl(\d+)$/;

/** Número em formato brasileiro → centavos inteiros ("1.299,90" → 129990; "10" → 1000; "7.9" → 790). */
function paraCentavos(bruto: string): number {
  let inteiro: string;
  let decimal = '';
  if (bruto.includes(',')) {
    const [a, b = ''] = bruto.split(',');
    inteiro = a!.replace(/\./g, '');
    decimal = b;
  } else if (/^\d{1,3}(\.\d{3})+$/.test(bruto)) {
    inteiro = bruto.replace(/\./g, '');
  } else if (bruto.includes('.')) {
    const [a, b = ''] = bruto.split('.');
    inteiro = a!;
    decimal = b;
  } else {
    inteiro = bruto;
  }
  return Number(inteiro) * 100 + Number(decimal.padEnd(2, '0').slice(0, 2));
}

const NUM = String.raw`(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)`;
const MOEDA_PREFIXO = new RegExp(String.raw`(?:r\$|\brs\b\.?)\s*${NUM}`, 'gi');
const MOEDA_SUFIXO = new RegExp(String.raw`${NUM}\s*(?:reais|real)\b`, 'gi');

/** Troca "R$ 10,50" e "10 reais" por um marcador `brl1050` (centavos) antes da normalização. */
function marcarDinheiro(texto: string): string {
  const troca = (_m: string, n: string) => ` brl${paraCentavos(n)} `;
  return texto.replace(MOEDA_PREFIXO, troca).replace(MOEDA_SUFIXO, troca);
}

type Frase = readonly string[];

function acharFrase(partes: readonly string[], usados: readonly boolean[], frase: Frase): number {
  for (let i = 0; i + frase.length <= partes.length; i++) {
    if (frase.every((p, k) => partes[i + k] === p && !usados[i + k])) return i;
  }
  return -1;
}

function consumirFrase(partes: readonly string[], usados: boolean[], frases: readonly Frase[]): boolean {
  let achou = false;
  for (const frase of frases) {
    const i = acharFrase(partes, usados, frase);
    if (i >= 0) {
      for (let k = 0; k < frase.length; k++) usados[i + k] = true;
      achou = true;
    }
  }
  return achou;
}

const FRASES_COM_ESTOQUE: Frase[] = [['com', 'estoque'], ['em', 'estoque'], ['tem', 'estoque'], ['tenha', 'estoque'], ['disponivel'], ['disponiveis']];
const FRASES_SEM_ESTOQUE: Frase[] = [['sem', 'estoque'], ['esgotado'], ['esgotados'], ['em', 'falta']];
const FRASES_BARATO: Frase[] = [['mais', 'barato'], ['mais', 'barata'], ['menor', 'preco'], ['mais', 'em', 'conta'], ['barato'], ['barata']];
const FRASES_CARO: Frase[] = [['mais', 'caro'], ['mais', 'cara'], ['maior', 'preco']];
const FRASES_CLIENTE_ATUAL: Frase[] = [['cliente', 'atual'], ['do', 'cliente']];

const CUES_MAXIMO: Frase[] = [['por', 'ate'], ['ate'], ['menos', 'de'], ['abaixo', 'de'], ['no', 'maximo'], ['maximo'], ['inferior', 'a'], ['menor', 'que']];
const CUES_MINIMO: Frase[] = [['a', 'partir', 'de'], ['acima', 'de'], ['mais', 'de'], ['no', 'minimo'], ['minimo'], ['superior', 'a'], ['maior', 'que']];
const EMBALAGENS = new Set(['cx', 'pct']);

/** Valor em centavos de um token: marcador de dinheiro (`brl1050`) ou número solto (reais). */
function valorDe(token: string | undefined, seguinte: string | undefined): { cents: number; explicito: boolean } | null {
  if (token === undefined) return null;
  const m = DINHEIRO_RE.exec(token);
  if (m) return { cents: Number(m[1]), explicito: true };
  if (NUMERO_RE.test(token) && !(seguinte !== undefined && EMBALAGENS.has(seguinte))) return { cents: paraCentavos(token), explicito: false };
  return null;
}

function extrairPreco(partes: readonly string[], usados: boolean[]): { min: number | null; max: number | null } {
  let min: number | null = null;
  let max: number | null = null;
  const livre = (i: number) => i < partes.length && !usados[i];

  // faixa: "entre X e Y" e "de X a Y" (esta só com dinheiro explícito)
  for (let i = 0; i < partes.length; i++) {
    if (usados[i]) continue;
    const entre = partes[i] === 'entre';
    const de = partes[i] === 'de';
    if (!entre && !de) continue;
    const sep = entre ? 'e' : 'a';
    if (!(livre(i + 1) && livre(i + 2) && livre(i + 3) && partes[i + 2] === sep)) continue;
    const a = valorDe(partes[i + 1], partes[i + 2]);
    const b = valorDe(partes[i + 3], partes[i + 4]);
    if (!a || !b) continue;
    if (de && !(a.explicito || b.explicito)) continue;
    min = Math.min(a.cents, b.cents);
    max = Math.max(a.cents, b.cents);
    for (let k = i; k <= i + 3; k++) usados[k] = true;
  }

  // limites: "até X", "acima de X"…
  const aplicar = (cues: readonly Frase[], alvo: 'min' | 'max') => {
    for (const cue of cues) {
      for (let i = 0; i + cue.length < partes.length; i++) {
        if (!cue.every((p, k) => partes[i + k] === p && !usados[i + k])) continue;
        let j = i + cue.length;
        if (partes[j] === 'de' && !usados[j]) j++; // "mais de", "ate de"
        const v = livre(j) ? valorDe(partes[j], partes[j + 1]) : null;
        if (!v) continue;
        if (alvo === 'max') max = v.cents;
        else min = v.cents;
        for (let k = i; k <= j; k++) usados[k] = true;
      }
    }
  };
  aplicar(CUES_MAXIMO, 'max');
  aplicar(CUES_MINIMO, 'min');

  // dinheiro solto, sem palavra de apoio: não filtra, mas sai do texto
  partes.forEach((p, i) => {
    if (!usados[i] && DINHEIRO_RE.test(p)) usados[i] = true;
  });

  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  return { min, max };
}

/** Procura a maior marca/categoria do vocabulário nas partes livres; devolve a grafia cadastrada. */
function acharNoVocabulario(partes: readonly string[], usados: boolean[], vocabulario: readonly string[], cues: readonly string[], cueObrigatoria: boolean): string | null {
  const chaves = partes.map((p) => chaveDeTermo(p));
  const candidatos = vocabulario
    .map((original) => ({ original, palavras: chaveDeTermo(original).split(' ').filter(Boolean) }))
    .filter((c) => c.palavras.length > 0)
    .sort((a, b) => b.palavras.length - a.palavras.length || compararPtBr(a.original, b.original));
  for (let i = 0; i < partes.length; i++) {
    for (const c of candidatos) {
      const n = c.palavras.length;
      if (i + n > partes.length) continue;
      if (!c.palavras.every((w, k) => chaves[i + k] === w && !usados[i + k])) continue;
      // palavra de apoio logo antes ("marca", "categoria"…); "da/de/do" são stopwords e saem do texto sozinhas
      let inicio = i;
      let comCue = false;
      if (i > 0 && !usados[i - 1] && cues.includes(partes[i - 1]!)) {
        comCue = true;
        inicio = i - 1;
      }
      if (cueObrigatoria && !comCue) continue;
      for (let k = inicio; k < i + n; k++) usados[k] = true;
      return c.original;
    }
  }
  return null;
}

/** Candidato a código: SKU/ERP com dígito, que não seja medida. */
function candidatoACodigo(bruto: string): string | null {
  const t = bruto.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._\-/]{2,29}$/.test(t) || !/\d/.test(t)) return null;
  if (MEDIDA_RE.test(normalizarTexto(t).replace(/ /g, ''))) return null;
  if (/^\d+$/.test(t) && t.length < 4) return null;
  return t.toUpperCase();
}

/** Ano, faixa de anos e cilindrada são informações do veículo. */
function codigoNumericoDeReferencia(p: string): boolean {
  if (p.length > 30 || !/^\d+(?:[-./_]\d+)*$/.test(p) || /^\d{1,2}(?:[-./]\d{1,2})+$/.test(p)) return false;
  const blocos = p.split(/[-./_]/);
  return blocos.join('').length >= 3 && !blocos.some(ehAnoDaConsulta);
}

/** RN-CAT-09: primeiro o código inteiro cadastrado, inclusive "CB 3401", antes do número "3401". */
function codigosDaReferencia(brutas: string[], conhecidos?: ReadonlySet<string>) {
  const inteiros: string[] = [];
  const avulsos: string[] = [];
  for (let i = 0; i < brutas.length; i++) {
    const p = brutas[i]!;
    if (p.length > 30 || !/\d/.test(p) || MEDIDA_RE.test(normalizarTexto(p))) continue;
    const numero = codigoNumericoDeReferencia(p);
    if (numero) {
      const anterior = brutas[i - 1];
      if (anterior && /^[a-z]+$/i.test(anterior) && conhecidos?.has(codigoCompacto(anterior + p))) inteiros.push(anterior + ' ' + p);
    } else if (!/[a-z]/i.test(p) || p.replace(/\D/g, '').length < 3) continue;
    if (conhecidos?.has(codigoCompacto(p))) inteiros.push(p);
    else if (numero) avulsos.push(p);
  }
  return { inteiros, avulsos };
}

/** A busca por termos tira a pontuação. Recupere a grafia pedida antes de conferir a referência. */
function marcaNaFrase(brutas: string[], marca: string, vocabulario: VocabularioTenant) {
  const alvo = normalizarTexto(marca);
  for (let i = 0; i < brutas.length; i++) {
    let nome = brutas[i]!;
    for (let j = i + 1; j < brutas.length && alvo.startsWith(normalizarTexto(nome) + ' '); j++) nome += ' ' + brutas[j]!;
    // Uma marca não cadastrada com a mesma forma normalizada não pode tomar o lugar da outra.
    if (normalizarTexto(nome) === alvo) return vocabulario.marcasReferenciaExatas?.get(chaveSemAcento(nome)) ?? nome;
  }
  return marca;
}

/** R-20261120-101755: marca e código cadastrados podem aparecer em qualquer ordem na frase. */
function extrairReferencia(brutas: string[], partes: string[], usados: boolean[], vocabulario: VocabularioTenant) {
  if (!vocabulario.marcasReferencia?.length) return null;
  const { inteiros, avulsos } = codigosDaReferencia(brutas, vocabulario.codigosReferencia);
  if (!inteiros.length && !avulsos.length) return null;
  const ocupados = [...usados];
  const marca = acharNoVocabulario(partes, ocupados, vocabulario.marcasReferencia, ['marca', 'fabricante'], false);
  if (!marca) return null;
  for (const codigo of [...inteiros, ...avulsos]) {
    const frase = normalizarTexto(codigo).split(' ');
    const i = acharFrase(partes, ocupados, frase);
    if (i < 0) continue;
    // Número desconhecido só é uma tentativa de referência se a marca estiver junto.
    const vizinha = (k: number) => ocupados[k] && !usados[k];
    if (avulsos.includes(codigo) && !vizinha(i - 1) && !vizinha(i + frase.length)) continue;
    ocupados.fill(true, i, i + frase.length);
    return { marca: marcaNaFrase(brutas, marca, vocabulario), codigo: codigo.replace(/ /g, ''), ocupados };
  }
  return null;
}

/**
 * A marca e o código podem ter várias palavras. Considere a frase inteira, em qualquer ordem.
 * Duas divisões possíveis são ambíguas. Quem ranqueia ainda confere o par na mesma referência.
 */
export function parReferenciaLiteral(q: string, vocabulario: VocabularioTenant) {
  const marcas = vocabulario.marcasReferenciaExatas;
  if (!marcas?.size || !vocabulario.codigosReferencia?.size) return undefined;
  if (vocabulario.codigosComEspaco?.has(chaveSemAcento(q))) return undefined;
  let par: { marca: string; codigo: string } | undefined;
  for (const espaco of q.matchAll(/\s+/g)) {
    const a = q.slice(0, espaco.index);
    const b = q.slice(espaco.index + espaco[0].length);
    for (const [nome, codigo] of [[a, b], [b, a]] as const) {
      const marca = marcas.get(chaveSemAcento(nome));
      if (!marca || !vocabulario.codigosReferencia.has(codigoCompacto(codigo))) continue;
      if (par && (par.marca !== marca || par.codigo !== codigo)) return null;
      par = { marca, codigo };
    }
  }
  return par;
}

/** No código avulso o texto conserva o próprio SKU, inclusive ao aplicar um chip de marca. */
export function referenciaPedida(f: FiltrosInterpretados) {
  if (!f.brand || f.code?.type !== 'sku') return null;
  if (f.text && (f.text === tokensDeBusca(f.code.value).join(' ') || codigoCompacto(f.brand + f.text) === codigoCompacto(f.code.value))) return null;
  return { marca: f.brand, codigo: f.code.value };
}

/**
 * Interpreta a frase com regras locais: código/EAN exato, marca e categoria do vocabulário do tenant, faixa de
 * preço, estoque, ordenação por preço e medidas canônicas. O que sobra é o texto livre.
 */
export function interpretarConsulta(texto: string, vocabulario: VocabularioTenant): FiltrosInterpretados {
  const bruto = String(texto ?? '').trim();
  const par = parReferenciaLiteral(bruto, vocabulario);
  // Não escolha uma das duas marcas por ordem de cadastro. Só o código inteiro ainda pode ser comprovado.
  if (par === null) return FiltrosInterpretados.parse({ code: { type: 'sku', value: bruto } });
  if (par) return FiltrosInterpretados.parse({ brand: par.marca, code: { type: 'sku', value: par.codigo } });
  const compacto = codigoCompacto(bruto);
  if (vocabulario.codigosReferencia?.has(compacto)) {
    const ean = gtinValido(compacto) && vocabulario.eans?.has(compacto);
    return FiltrosInterpretados.parse({
      code: ean ? { type: 'ean', value: compacto } : { type: 'sku', value: bruto },
      text: ean ? '' : tokensDeBusca(bruto).join(' '),
    });
  }
  return interpretarTermos(bruto, vocabulario);
}

/** O orçamento confere separadamente a grafia completa e os termos inferidos para não substituir um código explícito. */
export function interpretarTermos(bruto: string, vocabulario: VocabularioTenant): FiltrosInterpretados {
  let code: FiltrosInterpretados['code'] = null;

  // 1. código exato (sobre o texto bruto: hífen e ponto fazem parte do SKU)
  const palavrasBrutas = bruto.split(/\s+/).filter(Boolean);
  let restoBruto = bruto;
  const ean = palavrasBrutas.find((p) => gtinValido(p));
  if (ean) {
    code = { type: 'ean', value: ean };
    restoBruto = palavrasBrutas.filter((p) => p !== ean).join(' ');
  } else if (palavrasBrutas.length === 1) {
    const sku = candidatoACodigo(palavrasBrutas[0]!);
    if (sku) code = { type: 'sku', value: sku };
  }

  const partes = normalizarTexto(marcarDinheiro(restoBruto)).split(' ').filter(Boolean);
  let usados: boolean[] = partes.map(() => false);

  const preco = extrairPreco(partes, usados);
  const estoqueCom = consumirFrase(partes, usados, FRASES_COM_ESTOQUE);
  const estoqueSem = consumirFrase(partes, usados, FRASES_SEM_ESTOQUE);
  const barato = consumirFrase(partes, usados, FRASES_BARATO);
  const caro = consumirFrase(partes, usados, FRASES_CARO);
  consumirFrase(partes, usados, FRASES_CLIENTE_ATUAL);
  const referencia = code ? null : extrairReferencia(palavrasBrutas, partes, usados, vocabulario);
  if (referencia) {
    code = { type: 'sku', value: referencia.codigo };
    usados = referencia.ocupados;
  }
  const brand = referencia?.marca ?? acharNoVocabulario(partes, usados, vocabulario.marcas, ['marca', 'fabricante'], false);
  const line = acharNoVocabulario(partes, usados, vocabulario.linhas, ['categoria', 'linha', 'departamento', 'setor'], true);

  const livres = partes.filter((_p, i) => !usados[i]);
  const measures = livres.filter((p) => MEDIDA_RE.test(p));

  return FiltrosInterpretados.parse({
    text: tokensDeBusca(livres.join(' ')).join(' '),
    brand,
    line,
    min_price_cents: preco.min,
    max_price_cents: preco.max,
    stock: estoqueSem ? 'sem' : estoqueCom ? 'com' : null,
    code,
    measures,
    sort: caro && !barato ? 'preco_desc' : barato ? 'preco_asc' : null,
  });
}
