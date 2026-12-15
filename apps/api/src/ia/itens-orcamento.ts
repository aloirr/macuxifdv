/** Validação da interpretação do provedor. Preço, saldo, carteira, aplicação e escolha são do servidor. */
import { apelidosDeMontadora, codigoCompacto, interpretarConsulta, tokensDeBuscaSemMemo, type OpcaoOrcamento, type PecaSolicitada, type ResultadoPeca } from '@macuxi/catalogo/api';
import { VeiculoParcial, veiculoDaEscolha } from '@macuxi/catalogo/contracts';
import { ESCALA_QUANTIDADE, quantidadeValida, somarQuantidades } from '@macuxi/comum/quantidade';
import { DEFINICOES_ATALHOS_IA } from '@macuxi/platform-sdk';
import { ATALHOS_MOBILE, motivoDaLinhaIa, precoOrcamentoIa } from '@macuxi/vendedor/api';
import { z } from 'zod';
import type { ProdutoCatalogoIa } from './ferramentas';

const termo = z.string().trim().min(1).max(120);
const unidade = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,10}$/);
const quantidade = z.number().finite().min(1 / ESCALA_QUANTIDADE).max(1_000_000).refine(quantidadeValida);
const pecaSchema = z.object({
  consulta: termo, codigo: termo.optional(), quantidade: quantidade.optional(), unidade: unidade.optional(),
  tipo_codigo: z.enum(['sku', 'erp', 'ean', 'referencia']).optional(), marca_referencia: termo.optional(),
  marca: termo.optional(), preferidas: z.array(termo).max(10).optional(),
  equivalentes: z.boolean().optional(), complementares: z.boolean().optional(),
  comparar_precos: z.boolean().optional(), somente_com_estoque: z.boolean().optional(),
  limite: z.number().int().min(1).max(20).optional(),
  veiculo: VeiculoParcial.extend({ modelo: z.string().trim().min(1).max(80) }).strict().optional(),
}).strict();
const listaSchema = z.array(pecaSchema).min(1).max(20);
const itemSchema = z.object({ product_id: z.string().uuid(), unidade, quantidade });
const itensSchema = z.array(itemSchema).max(20);
type Item = z.infer<typeof itemSchema> & { justificativa_curta?: string };

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const decimal = (s: string) => s.replace(',', '.');
const unicos = (s: string, re: RegExp) => [...new Set((s.match(re) ?? []).map(decimal))];

type Interpretacao = { pecas: PecaSolicitada[]; erro?: never } | { erro: string; pecas?: never };
type Entrada = z.infer<typeof pecaSchema>;
const numeros: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
};
const unidades: Record<string, string> = {
  caixa: 'CX', caixas: 'CX', cx: 'CX', unidade: 'UN', unidades: 'UN', un: 'UN', und: 'UN',
  jogo: 'JG', jogos: 'JG', jg: 'JG', par: 'PAR', pares: 'PAR', litro: 'L', litros: 'L', l: 'L',
  quilo: 'KG', quilos: 'KG', kg: 'KG', metro: 'M', metros: 'M', m: 'M',
};
const anoOuMotor = /^(?:19[5-9]\d|20\d\d|2100|\d[.,]\d|g\d{1,2})$/i;
const modeloConhecido = /\b(?:veiculo|carro|moto|hilux|gol|onix|strada|corolla|hb20[sx]?|s10|ka|palio|civic|fox|uno)\b/;
const dinheiro = /(?:r\$\s*[\d,.]+|[\d,.]+\s*reais)\b/g;
const indicioCodigo = /\b(?:codigo|sku|ean|gtin|erp|referencia|ref)\b/;
const tipoExplicito = /\b(sku|ean|gtin|erp|referencia|ref)\b/;
const referenciaTecnica = /\b(?=[a-z0-9./_-]*\d)(?:[a-z]{1,8}[-._/]\d[a-z0-9./_-]*|[a-z]{1,8}\d{3,}[a-z0-9./_-]*|\d{2,}[-/]\d[a-z0-9./_-]*|\d{6,})\b/g;
const espacos = (s: string) => semAcento(s).trim().replace(/\s+/g, ' ');

/** Um atalho editado com peça, veículo ou referência jamais libera um mix de códigos diferentes. */
export function atalhoComercial(texto: string, atalho?: string): {
  modo: 'mix_valor_alvo' | 'cross_sell_ultima_compra'; valorAlvoCents?: number;
} | null {
  const bruto = espacos(texto).replace(/[.!]$/, '');
  for (const modelo of [...ATALHOS_MOBILE, ...DEFINICOES_ATALHOS_IA]) {
    if (atalho !== modelo.codigo) continue;
    const prefixo = espacos(modelo.modeloPrompt).replace(/[.!]$/, '');
    if (atalho === 'cross_sell_ultima_compra' && bruto === prefixo) return { modo: atalho };
    if (atalho !== 'mix_valor_alvo' || !bruto.startsWith(prefixo)) continue;
    const valor = bruto.slice(prefixo.length).trim();
    const partes = /^(\d{1,9}|\d{1,3}(?:\.\d{3}){1,2})(?:[,.](\d{1,2}))?$/.exec(valor);
    if (!partes) return null;
    const reais = Number(partes[1]!.replace(/\./g, ''));
    const cents = reais * 100 + Number((partes[2] ?? '').padEnd(2, '0'));
    return cents >= 100 ? { modo: atalho, valorAlvoCents: cents } : null;
  }
  return null;
}

/** Procura tokens completos, sem cruzar uma linha nem consumir apenas parte de uma referência. */
function localizar(s: string, valor: string): string | undefined {
  const alvo = codigoCompacto(valor);
  if (!alvo) return;
  const partes = [...s.matchAll(/[a-z0-9]+(?:[./_-][a-z0-9]+)*/g)];
  for (const [i, token] of partes.entries()) {
    let candidato = '';
    let fim = token.index!;
    for (const parte of partes.slice(i, i + 8)) {
      if (!/^[ \t]*$/.test(s.slice(fim, parte.index))) break;
      candidato += codigoCompacto(parte[0]);
      if (!alvo.startsWith(candidato)) break;
      fim = parte.index! + parte[0].length;
      if (candidato === alvo) return s.slice(token.index, fim);
    }
  }
}

/** Só há multiplicação com um separador inequívoco. 5X100 e P301X2 são códigos inteiros. */
function listaDeCodigos(pedido: string): PecaSolicitada[] | null {
  const linhas = pedido.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (linhas.length < 2) return null;
  const pecas: PecaSolicitada[] = [];
  for (const linha of linhas) {
    const m = /^(?:(\d{1,6})(?:\s*x\s+|\s+x\s*|\s*×\s*))?([a-z0-9][a-z0-9./_-]{1,59}?)(?:(?:\s*x\s+|\s+x\s*|\s*×\s*)(\d{1,6}))?$/i.exec(linha);
    if (!m || (m[1] && m[3]) || !/\d/.test(m[2]!)) return null;
    if (anoOuMotor.test(m[2]!) || modeloConhecido.test(semAcento(m[2]!)) || /^\d+(?:kg|cm|mm|v|w|l|m)$/i.test(m[2]!)) return null;
    pecas.push({ consulta: m[2]!, codigo: m[2]!, quantidade: Number(m[1] ?? m[3] ?? 1) });
  }
  return pecas;
}

function contextoDoVeiculo(s: string, v: PecaSolicitada['veiculo']): string | undefined {
  const anos = unicos(s, /\b(?:19[5-9]\d|20\d\d|2100)\b/g);
  const motores = unicos(s.replace(/\d+[.,]\d+\s*(?:litros?|l|kg|mm|cm|m)\b/g, ''), /(?<![\d.,])\b\d[.,]\d\b(?![.,]\d)/g);
  const geracoes = unicos(s, /\bg\d{1,2}\b/g);
  const informado = anos.length || motores.length || geracoes.length || modeloConhecido.test(s);
  if (!v) return informado ? 'Informe o modelo para conferir a aplicação.' : undefined;
  const modelo = localizar(s, v.modelo);
  if (!modelo) return 'Confirme o modelo do veículo.';
  const aliases = apelidosDeMontadora();
  const antes = s.slice(0, s.indexOf(modelo)).trim().split(/\s+/);
  const montadora = aliases.get(antes.slice(-2).join(' ')) ?? aliases.get(antes.at(-1) ?? '');
  if (v.montadora) {
    const nome = aliases.get(espacos(v.montadora)) ?? v.montadora;
    if (montadora ? nome !== montadora : !localizar(s, v.montadora)) return 'Confirme a montadora do veículo.';
  } else if (montadora) v.montadora = montadora;
  if (anos.length === 1 && !v.ano) v.ano = Number(anos[0]);
  if (motores.length === 1 && !v.motor) v.motor = motores[0]!;
  if (geracoes.length === 1 && !v.versao) v.versao = geracoes[0]!;
  if (v.motor) v.motor = decimal(v.motor);
  if (anos.length > 1 || motores.length > 1 || geracoes.length > 1 ||
    (v.ano && !anos.includes(String(v.ano))) || (v.motor && !motores.includes(v.motor)) ||
    (v.versao && !localizar(s, v.versao)) || (geracoes.length && geracoes[0] !== semAcento(v.versao ?? ''))) {
    return 'Confirme o ano, o motor e a versão de cada veículo.';
  }
}

/** O número da venda tem que constar no pedido. Medidas de uma peça já quantificada
 * ("1 balde de graxa 2 kg") permanecem na descrição, sem aumentar a quantidade. */
function conferirQuantidade(fonte: string, item: Entrada): { texto: string; erro?: string } {
  if (/(?:^|\s)[−-]\s*\d/.test(fonte)) return { texto: fonte, erro: 'Informe uma quantidade positiva.' };
  const s = fonte.replace(dinheiro, ' ')
    .replace(/\b[1-9]\d{0,2}(?:\.\d{3})+(?=(?:,\d{1,4})?\s*(?:kg|m|l|cx|un|metros?|unidades?|quilos?|litros?)\b)/g,
      (numero) => numero.replace(/\./g, ''))
    .replace(/\b(\d{1,6})[x×](?=\s)/g, '$1 ')
    .replace(/\b(?:ate|entre|acima de|abaixo de|no maximo)\s*\d+(?:[.,]\d+)?(?:\s+e\s+\d+(?:[.,]\d+)?)?/g, '')
    .replace(/\b(?:\d+|tres)\s*(?:opcoes|alternativas)\b/g, '');
  const q = /\b(\d{1,7}(?:[.,]\d{1,4})?|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)(?=\b|kg\b|m\b|l\b|cx\b|un\b)\s*(?:x\s+)?(caixas?|cx|unidades?|und?|jogos?|jg|pares|par|litros?|l|kg|quilos?|m|metros?)?\b/g;
  const candidatas = [...s.matchAll(q)].filter((m) => {
    const depois = s.slice(m.index! + m[0].length).trimStart();
    if (/^uma?$/.test(m[1]!) && /^(?:orcamento|veiculo|cliente|pedido|carro|modelo|mix|kit de)\b/.test(depois)) return false;
    if (/^(?:mm|cm|furos|dentes|valvulas|polegadas|v|w|pol)\b/.test(depois)) return false;
    return true;
  });
  const declarada = candidatas.find((m) => !/^uma?$/.test(m[1]!) || m[2]) ?? candidatas[0];
  const medidaDescritiva = (m: RegExpMatchArray) => /^(kg|m|l|litros?|quilos?|metros?)$/.test(m[2] ?? '');
  const primeira = candidatas[0];
  const venda = primeira && declarada && medidaDescritiva(declarada) ? primeira : declarada;
  if (candidatas.some((m) => m !== venda && !medidaDescritiva(m) && !/^uma?$/.test(m[1]!)) ||
    (venda && /^0\d|^\d{4,}$/.test(venda[1]!) && !venda[2] && venda.index! > 0) ||
    /\b(?:caixas?|jogos?|cx|kit|pacotes?)\s+(?:com|de)\s+\d+/.test(s)) {
    return { texto: s, erro: 'Separe a quantidade da embalagem, das medidas e do código.' };
  }
  const qtd = venda ? numeros[venda[1]!] ?? Number(decimal(venda[1]!)) : 1;
  const unidadeFonte = venda ? venda[2] : s.match(/\b(caixas?|cx|unidades?|und?|jogos?|jg|pares|par|litros?|quilos?|metros?)\b/)?.[1];
  const medida = unidadeFonte && unidades[unidadeFonte];
  if (!quantidade.safeParse(qtd).success || (item.quantidade !== undefined && qtd !== item.quantidade) ||
    (item.unidade && (medida ? item.unidade !== medida : !localizar(s, item.unidade)))) {
    return { texto: s, erro: 'Confira a quantidade e a embalagem desta peça.' };
  }
  if (medida) item.unidade = medida;
  item.quantidade = qtd;
  return { texto: venda ? s.slice(0, venda.index) + ' ' + s.slice(venda.index! + venda[0].length) : s };
}

/** Só se compartilha o veículo de um cabeçalho explícito. Um modelo numa linha
 * nunca é herdado por outra peça, mesmo quando o provedor o repetir. */
function separar(pedido: string, total: number, modelo?: string) {
  let fontes = pedido.split(/\s*(?:\r?\n|;)\s*/).filter(Boolean);
  if (fontes.length === 1 && !/\bentre\s+[\d., ]+\s+e\s+[\d., ]+(?:reais)?/.test(pedido)) {
    const doisPontos = pedido.indexOf(':');
    const cabecalhoComModelo = modelo && doisPontos > 0 && localizar(pedido.slice(0, doisPontos), modelo);
    let lista = cabecalhoComModelo ? pedido.replace(/:\s*/, ', ') : pedido;
    // “Gol 2015, com duas velas” é cabeçalho. “Correia com dois tensores” é a peça inteira.
    const com = /(?:,\s*|\s+)com\s+(?=(?:\d+|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\b)/.exec(lista);
    if (modelo && com && localizar(lista.slice(0, com.index), modelo)) {
      lista = lista.slice(0, com.index) + ', ' + lista.slice(com.index + com[0].length);
    }
    fontes = lista.split(/(?:,\s+|(?<!\d),|\s+e\s+)(?=(?:\d+|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\b(?![.,]\d|\s*reais\b))/);
  }
  const inicio = fontes[0] ?? '';
  const cabecalho = fontes.length === total + 1 && modelo && localizar(inicio, modelo) &&
    !indicioCodigo.test(inicio) && !/\b(?:\d+|dois|duas|tres|quatro|cinco)\s+[a-z]+/.test(
      inicio.replace(/\b(?:19\d\d|20\d\d|2100|\d[.,]\d)\b/g, ''),
    ) ? inicio : '';
  if (cabecalho) fontes = fontes.slice(1);
  return { fontes, cabecalho };
}

function retirar(texto: string, valor?: string | null) {
  const parte = valor ? localizar(texto, valor) : undefined;
  return parte ? texto.replace(parte, ' ') : texto;
}

function semVeiculo(texto: string, v: PecaSolicitada['veiculo']) {
  if (!v) return texto;
  let s = texto;
  const modelo = localizar(s, v.modelo);
  if (modelo) {
    const prefixo = s.slice(0, s.indexOf(modelo)).trimEnd();
    const alias = apelidosDeMontadora();
    for (const n of [2, 1]) {
      const nome = prefixo.split(/\s+/).slice(-n).join(' ');
      if (nome && alias.has(nome)) {
        s = retirar(s, nome);
        break;
      }
    }
  }
  s = retirar(retirar(retirar(s, v.modelo), v.versao), v.montadora);
  if (v.ano) s = retirar(s, String(v.ano));
  if (v.motor) s = s.replace(/\b\d[.,]\d\b(?!\s*(?:litros?|l|kg|mm|cm|m)\b)/g, (m) => decimal(m) === v.motor ? ' ' : m);
  return s;
}

/** RN-CAT-09: só o marcador da referência permite pontuação técnica fora dos tokens de localizar.
 * Confira o par inteiro antes de separar quantidade, filtros e veículo. Não compacte o texto para este caso. */
function referenciaLiteral(linha: string, p: Entrada) {
  if (p.tipo_codigo !== 'referencia' || !p.codigo) return;
  const marcador = /\b(?:referencia|ref)\b[\s.:#]+/.exec(linha);
  if (!marcador) return;
  const codigo = espacos(p.codigo);
  const marca = espacos(p.marca_referencia ?? '');
  const codigoComposto = /[:=#()]|[./_-]{2}|[./_-] | [./_-]/.test(codigo);
  const sigla = /^\d+-([a-z]+)$/.exec(marca)?.[1];
  const marcaComposta = !!sigla || /&|[./] | [./]/.test(marca);
  if (!codigoComposto && !marcaComposta) return;
  if (sigla && (sigla === 'x' || sigla in unidades)) return;
  const inicio = marcador.index + marcador[0].length;
  const par = marca ? marca + ' ' + codigo : codigo;
  if (!linha.startsWith(par, inicio) || /[a-z0-9]/.test(linha[inicio + par.length] ?? '')) return;
  if (!/^[a-z0-9][a-z0-9./_:#=() -]*$/.test(codigo) || !/\d/.test(codigo)) return;
  if (marca && !/^(?:[a-z][a-z &./-]*|\d+-[a-z]+)$/.test(marca)) return;
  // "TX 023" admite um bloco com dígitos após o prefixo. Outro bloco pode ser ano, motor ou quantidade.
  if (!codigoComposto && /^(?:\d{1,3} |[a-z0-9./_-]*\d \d+$)/.test(codigo)) return;
  if (codigoComposto && codigo.split(/[./_:#=()-]+/).some((bruto) => {
    const [prefixo, numero, ...resto] = bruto.trim().split(' ');
    if (!numero) return false;
    return !/^[a-z]+$/.test(prefixo!) || !/\d/.test(numero) || resto.some((parte) => parte === 'x' || /\d/.test(parte));
  })) return;
  // O provedor não pode incorporar ao par termos do pedido que precisam de validação própria.
  if (indicioCodigo.test(par) || modeloConhecido.test(par) ||
    /\b(?:\d+x|cx|un|kg|unidades?|caixas?|jogos?|litros?|reais|para|com|sem|ate|estoque|marca|precos?|comparar|opcoes|economica|premium|ou|equivalentes?|similares?|complementares?|complementos?)\b/.test(par)) return;
  const posicao = inicio + par.length - codigo.length;
  return { inicio: marcaComposta ? inicio : posicao, codigo, marca, posicao };
}

function validarCodigo(linha: string, p: Entrada) {
  if (!p.codigo && /^[a-z0-9./_-]*\d[a-z0-9./_-]*$/i.test(p.consulta)) p.codigo = p.consulta;
  if (!p.codigo) {
    if (indicioCodigo.test(linha) || p.tipo_codigo || p.marca_referencia) return null;
    return linha;
  }
  const ref = referenciaLiteral(linha, p);
  const literal = ref?.codigo ?? localizar(linha, p.codigo);
  if (!literal) return null;
  const posicao = ref?.posicao ?? linha.indexOf(literal);
  const antes = linha.slice(0, posicao);
  const depois = linha.slice(posicao + literal.length);
  // RN-CAT-09: "amortecedor Gol 2007 MAHLE 33000" é um par indivisível.
  // O catálogo precisa confirmar a marca e o número na MESMA referência.
  const marcaRef = p.marca_referencia && (ref?.marca ?? localizar(antes, p.marca_referencia));
  const pareada = marcaRef && antes.trimEnd().endsWith(marcaRef) && /[a-z]/.test(marcaRef) &&
    !/^(?:unidades?|un|cx|kg|m|caixas?|jogos?|litros?)$/.test(marcaRef);
  // localizar admite grafias compactas de códigos, mas o hífen e os espaços distinguem marcas.
  if (p.marca_referencia && (!pareada || marcaRef !== espacos(p.marca_referencia))) return null;
  if (!indicioCodigo.test(antes)) {
    // Sem "SKU"/"código", juntar tokens pode transformar marca + referência
    // ou multiplicador + peça em um SKU de outro produto. 5X100 é um só token.
    if (!/\d/.test(literal) || /\s/.test(literal) || /^\d+(?:x|cx|un|und|jg|par|kg|m|l|caixas?|unidades?|jogos?|litros?|metros?|quilos?)$/.test(literal)) return null;
    // Sem marcador, um ano, motor, modelo, medida ou número solto não é evidência de código.
    if (/^\d+$/.test(literal) && (/[.,]\d/.test(depois.slice(0, 2)) || /\d[.,]$/.test(antes))) return null;
    if (anoOuMotor.test(literal) || modeloConhecido.test(literal) || /^\d+(?:kg|cm|mm|v|w|l|m)$/.test(literal)) return null;
    if (/^\d+$/.test(literal) && linha.trim() !== literal && !/^\d{6,}$/.test(literal) && !pareada) return null;
    if (/^\d+$/.test(literal) && /^\s*(?:unidades?|un|caixas?|cx|litros?|kg|mm|cm|m|x)\b/.test(depois)) return null;
    if (/^\s*\d+\s+$/.test(antes) && /^\d/.test(literal)) return null;
  }
  if (indicioCodigo.test(linha) && (!indicioCodigo.test(antes) || indicioCodigo.test(depois))) return null;
  // Não aceite o sufixo "123" de "00 123", nem "CB" de "CB 3401".
  if (/^\s+\d{2,}\b/.test(depois) && !/^\s+(?:19[5-9]\d|20\d\d|2100)\b/.test(depois)) return null;
  const prefixo = antes.split(indicioCodigo).at(-1)!.replace(/^[\s:#.]+/, '').trim();
  if (indicioCodigo.test(antes) && prefixo && prefixo !== marcaRef) return null;
  const tipo = tipoExplicito.exec(antes)?.[1];
  const origem = tipo === 'ref' || (!tipo && pareada) ? 'referencia' : tipo === 'gtin' ? 'ean' : tipo;
  if (p.tipo_codigo && p.tipo_codigo !== origem) return null;
  if (origem === 'referencia' || origem === 'sku' || origem === 'ean' || origem === 'erp') p.tipo_codigo = origem;
  if (p.marca_referencia && p.tipo_codigo !== 'referencia') return null;
  if (tipo === 'referencia' || tipo === 'ref') {
    // Confira o trecho escrito tanto para a marca composta quanto para os códigos localizados por tokens.
    // "TX 023 x 2" tem multiplicador, "TX 023X2" é o código inteiro.
    const partes = literal.split(' ');
    if (partes.length > 1) {
      const sigla = /^\d+([a-z]+)$/.exec(partes[0]!)?.[1];
      if ((sigla && (sigla === 'x' || sigla in unidades)) || /\s+x\s*\d+$/.test(literal) || anoOuMotor.test(partes.at(-1)!)) return null;
    }
    // Em "ref AZ01:321", o sufixo faz parte do código, não é uma venda de 321 unidades.
    if (/^\s*(?:[:/_=#(-][\s.:/_=#(-]*[a-z0-9]|\.(?:[.a-z0-9]|\s+\d))/.test(depois)) return null;
  }
  return (ref ? linha.slice(0, ref.inicio) : antes) + ' ' + depois;
}

/** Compare nos dois sentidos com o mesmo singular e as mesmas medidas da busca manual.
 * Palavras técnicas não podem desaparecer nem ser acrescentadas pelo provedor. */
function conferirTermos(s: string, item: Entrada) {
  if (item.marca && !localizar(s, item.marca)) return 'Confirme a marca desejada.';
  const bruto = retirar(retirar(s, item.marca), item.marca_referencia)
    .replace(/\b(?:faca|favor|monte|montar|orcamentos?|cotacao|cote|cotar|quero|preciso|gostaria|pedido|inclua|incluir|coloque|liste|busque|sugira|itens?|pecas?|veiculos?|carro|modelo|valor|preco|estoque|disponiveis|disponivel|venda|somente|ate|entre|cada|reais|marca|fabricante|sku|erp|codigo|referencia|ref|ean|gtin|unidades?|cx|caixas?|un|und|jogos?|jg|pares|par|x|ou|outra|equivalentes?|similares?|complementares?|complementos?|opcoes|economica|intermediaria|premium|alternativas?|comparar|fob|cif)\b/g, ' ');
  const fonte = new Set(tokensDeBuscaSemMemo(bruto));
  if (item.codigo && !fonte.size) {
    item.consulta = item.codigo;
    return;
  }
  const termos = new Set(tokensDeBuscaSemMemo(retirar(semAcento(item.consulta), item.codigo)));
  if (!termos.size || [...termos].some((t) => !fonte.has(t))) return 'Confira o nome da peça e a aplicação.';
  const exigencias = (texto: string) => new Set([...espacos(texto).matchAll(/\b(com|sem)\s+([a-z0-9]+)\b/g)]
    .filter((m) => m[2] !== 'estoque')
    .map((m) => m[1] + ' ' + (tokensDeBuscaSemMemo(m[2]!)[0] ?? m[2])));
  const pedido = exigencias(s);
  const consulta = exigencias(item.consulta);
  if (pedido.size !== consulta.size || [...pedido].some((e) => !consulta.has(e))) {
    return 'Confira os acessórios e as características da peça.';
  }
  if ([...fonte].some((t) => !termos.has(t))) return 'Confira a descrição, a posição, a marca e as medidas de cada peça.';
}

/** O texto original determina os filtros. O provedor não fornece preços ou saldo. */
export function interpretarPecas(args: Record<string, unknown>, solicitacao: string): Interpretacao {
  const individual = { ...args };
  delete individual.cliente_id;
  delete individual.pecas;
  const coladas = listaDeCodigos(solicitacao);
  const r = listaSchema.safeParse(coladas ?? args.pecas ?? [individual]);
  if (!r.success) return { erro: 'Confira os itens, quantidades e modelos. Use até 20 peças por orçamento.' };
  if (coladas) return { pecas: coladas };
  // Contatos não são códigos de peças, medidas ou quantidades.
  const pedido = semAcento(solicitacao).replace(/\bpara\s+[a-z]+\s+(?=cpf\b|cnpj\b|tel\b)/g, ' ')
    .replace(/\b(?:cpf|cnpj|tel|telefone|celular|whatsapp)\s*[:.]?\s*[\d() .+/-]+/g, ' ')
    .replace(/\S+@\S+\.\S+/g, ' ').trim();
  const preferencias = /\b(?:prefira|preferencia (?:por|para)|preferencialmente)\s+([a-z0-9 ,._-]+)\.?$/i.exec(pedido);
  const marcas = preferencias ? preferencias[1]!.replace(/\.$/, '').split(/\s+(?:e|ou)\s+|,\s*/).filter(Boolean) : [];
  // Nunca converta uma segunda peça ou uma aplicação em marca nem elimine seu texto.
  if (preferencias && (!marcas.length || marcas.length > 10 || marcas.some((m) =>
    m.length > 120 || /\b(?:para|com|sem|ano|modelo|motor|veiculo|uma?|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\b|\d/.test(m)))) {
    return { erro: 'Separe a lista de peças e deixe só os nomes das marcas depois de “Prefira”.' };
  }
  const { fontes, cabecalho } = separar(preferencias ? pedido.slice(0, preferencias.index).trimEnd() : pedido, r.data.length, r.data[0]?.veiculo?.modelo);
  if (fontes.length !== r.data.length) return { erro: 'Confira a lista. Coloque uma peça por linha com a quantidade desejada.' };
  const saida: PecaSolicitada[] = [];
  for (const [i, item] of r.data.entries()) {
    const falha = (mensagem: string) => ({ erro: (i + 1) + '. ' + mensagem });
    const fonte = espacos(fontes[i]!);
    const s = validarCodigo(fonte, item);
    if (s === null || (s.replace(dinheiro, '').match(referenciaTecnica) ?? []).length) {
      return falha('Confira o código completo, inclusive os zeros iniciais.');
    }
    const v = item.veiculo && veiculoDaEscolha(item.veiculo);
    const contexto = espacos(cabecalho + ' ' + s).replace(dinheiro, ' ');
    const erroVeiculo = contextoDoVeiculo(contexto, v ?? undefined);
    if (erroVeiculo) return falha(erroVeiculo);
    const semCabecalho = cabecalho && v
      ? semVeiculo(cabecalho, v).replace(/\b(?:faca|um|uma|orcamento|de|para|o|a|veiculo|carro|com|monte|montar|preciso|quero)\b/g, '').replace(/[\s.,:;]+/g, '')
      : '';
    if (semCabecalho) return falha('Confira a peça e o veículo do início da lista.');
    const quant = conferirQuantidade(semVeiculo(s.replace(dinheiro, ' '), v ?? undefined), item);
    const erro = quant.erro ?? conferirTermos(quant.texto, item);
    if (erro) return falha(erro);
    if (marcas.length) item.preferidas = marcas;
    const filtros = interpretarConsulta(s, { marcas: [], linhas: [] });
    const { veiculo: _veiculo, somente_com_estoque: _saldo, equivalentes: _similares, complementares: _complementos,
      comparar_precos: _comparar, ...resto } = item;
    if (filtros.stock === 'sem') return falha('Consulte peças sem estoque no catálogo.');
    const p: PecaSolicitada = { ...resto, ...(v ? { veiculo: v } : {}) };
    if (filtros.min_price_cents !== null) p.minimo_cents = filtros.min_price_cents;
    if (filtros.max_price_cents !== null) p.maximo_cents = filtros.max_price_cents;
    if (filtros.stock === 'com') p.somente_com_estoque = true;
    if (p.preferidas?.some((marca) => !localizar(pedido, marca))) return falha('Confira as marcas preferidas.');
    if (/\b(equivalentes?|similares?|outra marca)\b/.test(s)) p.equivalentes = true;
    if (/\b(complementares?|complementos?)\b/.test(s)) p.complementares = true;
    if (/\b(?:opcoes|economica|premium|comparar)\b/.test(s)) p.comparar_precos = true;
    saida.push(p);
  }
  return { pecas: saida };
}

const rotulo = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 120);
function mostrarOpcao(o: OpcaoOrcamento, medida?: string): string {
  const u = o.medida ?? medida ?? o.unidade_base;
  const valor = o.preco_medida_cents ?? precoOrcamentoIa(o, u, 1)?.precoEmbalagemCents;
  const preco = valor ? (valor / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) + '/' + u : '';
  return rotulo([o.sku, o.marca, preco, o.nome, o.motivo && o.motivo !== o.marca ? motivoDaLinhaIa(o.motivo, o.sku) : ''].filter(Boolean).join(' · '));
}

export interface Selecionados {
  produtos: Map<string, ProdutoCatalogoIa>;
  itens: Item[];
  avisos: string[];
}

/** A busca determinística é a única fonte de identificadores e de itens confirmados. */
export function selecionarPecas(pecas: readonly PecaSolicitada[], resultados: readonly ResultadoPeca[], prazo = 0): Selecionados {
  const produtos = new Map<string, ProdutoCatalogoIa>();
  const itens: Item[] = [];
  const avisos = new Set<string>();
  const opcoes = new Map<string, { id: string; medida: string }>();
  const exigemSaldo = new Set<string>();
  const limites = new Map<Item, { minimo: number; maximo: number }>();
  const alternativas: Array<{ origem: string; alvo: string; texto: string }> = [];
  for (const [i, p] of pecas.entries()) {
    const r = resultados[i];
    if (!r || r.situacao !== 'confirmada' || r.produtos.length !== 1) {
      const alvo = [p.consulta, p.veiculo?.modelo, p.veiculo?.ano, p.veiculo?.motor].filter(Boolean).join(' ');
      avisos.add(rotulo((i + 1) + '. ' + alvo.slice(0, 44) + ' — ' + (r?.pendencia ?? 'Confira o código.')));
      for (const o of r?.produtos ?? []) {
        const texto = mostrarOpcao(o, p.unidade);
        avisos.add(texto);
        opcoes.set(texto, { id: o.product_id, medida: o.medida ?? p.unidade ?? o.unidade_base });
      }
      continue;
    }
    const produto = r.produtos[0]!;
    if (p.somente_com_estoque) exigemSaldo.add(produto.product_id);
    const qtd = p.quantidade;
    const u = p.unidade ?? produto.unidade_base;
    if (!qtd || (u !== produto.unidade_base && u !== produto.caixa_master_unidade)) {
      avisos.add(rotulo(produto.sku + ' — Confira a quantidade e a unidade.'));
      continue;
    }
    const existente = itens.find((x) => x.product_id === produto.product_id && x.unidade === u);
    const linha = existente ?? { product_id: produto.product_id, unidade: u, quantidade: qtd, justificativa_curta: produto.motivo };
    if (existente) linha.quantidade = somarQuantidades(linha.quantidade, qtd);
    else itens.push(linha);
    const anterior = limites.get(linha);
    limites.set(linha, { minimo: Math.max(anterior?.minimo ?? 0, p.minimo_cents ?? 0),
      maximo: Math.min(anterior?.maximo ?? Infinity, p.maximo_cents ?? Infinity) });
    produtos.set(produto.product_id, produto);
    for (const o of r.alternativas) {
      const tipo = o.origem === 'similar' ? 'Similar de ' : 'Complementar de ';
      alternativas.push({ origem: produto.product_id, alvo: o.product_id,
        texto: rotulo(tipo + produto.sku + ' · ' + mostrarOpcao(o, p.unidade)) });
    }
  }
  // A faixa pode mudar quando duas linhas da mesma medida viram uma só.
  for (const [linha, { minimo, maximo }] of limites) {
    const produto = produtos.get(linha.product_id);
    if (!produto) continue;
    const valor = precoOrcamentoIa(produto, linha.unidade, linha.quantidade, prazo);
    if (!valor || linha.quantidade > 1_000_000 || valor.precoEmbalagemCents < minimo || valor.precoEmbalagemCents > maximo) {
      produtos.delete(linha.product_id);
      avisos.add(rotulo(produto.sku + ' — Confira a quantidade total e a faixa de preço.'));
    }
  }
  for (const id of exigemSaldo) {
    const produto = produtos.get(id);
    if (!produto) continue;
    const saldo = produto.saldo_interno ?? produto.estoque_disponivel_base;
    const demanda = itens.filter((l) => l.product_id === id).reduce((s, l) => {
      const preco = precoOrcamentoIa(produto, l.unidade, l.quantidade);
      return preco && Number.isFinite(s) ? somarQuantidades(s, preco.quantidadeBase) : Infinity;
    }, 0);
    if (saldo === null || Number(demanda.toFixed(4)) > saldo) {
      produtos.delete(id);
      avisos.add(rotulo(produto.sku + ' — Estoque insuficiente para a quantidade total.'));
    }
  }
  for (const [texto, o] of opcoes) {
    if (produtos.has(o.id) && itens.some((i) => i.product_id === o.id && i.unidade === o.medida)) avisos.delete(texto);
  }
  for (const a of alternativas) if (produtos.has(a.origem) && !produtos.has(a.alvo)) avisos.add(a.texto);
  return { produtos, itens: itens.filter((i) => produtos.has(i.product_id)), avisos: [...avisos] };
}

/** Apenas sugestões provenientes da ferramenta do modo mix/última compra. */
export function selecionarMix(
  autorizados: readonly ProdutoCatalogoIa[], brutos: unknown, valorAlvoCents?: number, prazo = 0,
): Selecionados {
  const r = itensSchema.safeParse(brutos);
  const produtos = new Map(autorizados.map((p) => [p.product_id, p]));
  const itens: Item[] = [];
  const avisos = new Map<string, string>();
  const vistos = new Set<string>();
  let restante = valorAlvoCents ?? Number.MAX_SAFE_INTEGER;
  if (r.success) for (const i of r.data) {
    const p = produtos.get(i.product_id);
    if (!p || vistos.has(i.product_id)) continue;
    const preco = precoOrcamentoIa(p, i.unidade, i.quantidade, prazo);
    const saldo = p.saldo_interno ?? p.estoque_disponivel_base;
    if (!preco || saldo === null || preco.quantidadeBase > saldo || preco.subtotalCents > restante) {
      avisos.set(p.product_id, rotulo(p.sku + ' — Confira o valor, a embalagem ou o estoque para a quantidade sugerida.'));
      continue;
    }
    avisos.delete(p.product_id);
    vistos.add(p.product_id);
    itens.push(i);
    restante -= preco.subtotalCents;
  }
  return { produtos, itens, avisos: [...avisos.values()] };
}
