/** RN-CAT-08/09/22. Mesmos produtos, termos, referências e trechos da busca manual. */
import type { Perfil } from '@macuxi/platform-sdk';
import type { VeiculoEscolhido } from '../contracts';
import { gtinValido, interpretarTermos, parReferenciaLiteral, referenciaPedida } from './consulta';
import { candidatosDaBusca, indiceDe } from './indice-busca';
import type { ParametrosCatalogo } from './parametros';
import { codigoCompacto, indiceReferenciaExata, origemDoCodigo, rankear } from './ranking';
import { chaveSemAcento, expandirSinonimos, normalizarTexto, tokensDeBusca, type SinonimoDoTenant } from './texto';
import { compatibilidadeDoProduto, produtosCompativeis } from './veiculo-filtro';
import type { IndiceVeiculos } from './veiculo-indice';
import { docDeBusca, vocabularioDe, type ProdutoCatalogo } from './vitrine';

export interface PecaSolicitada {
  consulta: string;
  codigo?: string;
  tipo_codigo?: 'ean' | 'sku' | 'erp' | 'referencia';
  veiculo?: VeiculoEscolhido;
  marca?: string;
  marca_referencia?: string;
  minimo_cents?: number;
  maximo_cents?: number;
  preferidas?: readonly string[];
  equivalentes?: boolean;
  complementares?: boolean;
  comparar_precos?: boolean;
  somente_com_estoque?: boolean;
  limite?: number;
  quantidade?: number;
  unidade?: string;
}

export interface CandidatoOrcamento {
  produto: ProdutoCatalogo;
  origem: NonNullable<ReturnType<typeof origemDoCodigo>> | 'texto' | 'similar';
  motivo: string;
  conferir: boolean;
  skuLiteral?: boolean;
}

export interface BaseOrcamento {
  produtos: readonly ProdutoCatalogo[];
  contexto: { perfil: Perfil; parametros: ParametrosCatalogo; agora: string };
  anoAtual: number;
  sinonimos: readonly SinonimoDoTenant[];
  indiceVeiculos?: IndiceVeiculos;
}

const origens = { sku: 'Código', ean: 'EAN', erp: 'Código ERP', referencia: 'Referência cruzada' } as const;

function evidencia(p: ProdutoCatalogo, item: PecaSolicitada, indice?: IndiceVeiculos): string | null {
  if (item.marca && normalizarTexto(item.marca) !== normalizarTexto(p.marca)) return null;
  if (!item.veiculo) return '';
  if (!indice) return null;
  const trecho = compatibilidadeDoProduto(indice, p.id, item.veiculo).segmento;
  if (!trecho) return null;
  return (p.aplicacao ?? '').slice(trecho.inicio, trecho.fim);
}

/** Não deixe a retirada de palavras comuns inverter uma restrição técnica. */
function conflitoTecnico(p: ProdutoCatalogo, q: string, trecho: string): boolean {
  const pedido = normalizarTexto(q);
  const atributos = p.atributos.map((a) => a.name + ' ' + a.value).join(' ');
  const cadastro = ' ' + normalizarTexto([p.nome, p.descricao, atributos, trecho].join(' ')) + ' ';
  for (const m of pedido.matchAll(/\b(com|sem)\s+([a-z0-9]+)\b/g)) {
    const oposto = m[1] === 'com' ? 'sem' : 'com';
    if (cadastro.includes(' ' + oposto + ' ' + m[2] + ' ') || !cadastro.includes(' ' + m[0] + ' ')) return true;
  }
  for (const [a, b] of [['direit', 'esquerd'], ['dianteir', 'traseir']] as const) {
    if ((pedido.includes(a) && cadastro.includes(b)) || (pedido.includes(b) && cadastro.includes(a))) return true;
  }
  return false;
}

/** Um prefixo ou uma correção de digitação pode sugerir uma peça, nunca aprová-la. */
function textoComprovado(p: ProdutoCatalogo, grupos: string[][]): boolean {
  if (!grupos.length) return false;
  const atributos = p.atributos.map((a) => a.name + ' ' + a.value).join(' ');
  const termos = new Set(tokensDeBusca([p.nome, p.descricao, p.categoria, atributos].join(' ')));
  return grupos.every((g) => g.some((frase) => frase.split(' ').every((t) => termos.has(t))));
}

export function criarPesquisaOrcamento(base: BaseOrcamento) {
  const { produtos, anoAtual, contexto, sinonimos } = base;
  const indice = indiceDe(produtos, anoAtual);
  const vocabulario = vocabularioDe(produtos);
  const porId = new Map(produtos.map((p) => [p.id, p]));

  // Uma referência com aparência de GTIN ou uma sigla interna só pode sugerir a grafia cadastrada.
  // Um EAN, SKU ou código ERP do catálogo tem prioridade sobre essa interpretação.
  function avulsaParaConferir(q: string, inteiro: string): boolean {
    const posicoes = indice.porRefCodigo.get(inteiro);
    if (!posicoes || indice.porCodigo.get(inteiro)?.some((i) => origemDoCodigo(produtos[i]!, inteiro) !== 'referencia')) return false;
    const literal = q.toLowerCase();
    return posicoes.some((i) => produtos[i]!.ativo && produtos[i]!.referencias?.some((r) => r.codigo.trim().toLowerCase() === literal));
  }

  function pesquisar(item: PecaSolicitada): CandidatoOrcamento[] {
    const q = item.consulta.trim();
    const filtros = interpretarTermos(q, vocabulario);
    const inteiro = codigoCompacto(q);
    // O intérprete da IA também preenche codigo quando a consulta contém só o próprio código.
    const livre = (!item.codigo || item.codigo.trim().toLowerCase() === q.toLowerCase()) && !item.tipo_codigo && !item.marca_referencia;
    const par = item.codigo && inteiro === codigoCompacto(item.codigo) ? undefined : parReferenciaLiteral(q, vocabulario);
    if (par === null) return [];
    const ambigua = gtinValido(inteiro) || Boolean(filtros.code && codigoCompacto(filtros.code.value) !== inteiro);
    const avulsa = livre && !par && ambigua && avulsaParaConferir(q, inteiro);
    const literal = (item.codigo ?? par?.codigo ?? (avulsa ? q : filtros.code?.value ?? q)).trim().toLowerCase();
    const codigo = codigoCompacto(literal);
    const referencia = avulsa ? null : par ?? referenciaPedida(filtros);
    if (par && item.marca_referencia && chaveSemAcento(item.marca_referencia) !== chaveSemAcento(par.marca)) return [];
    const conflitoRef = referencia && (codigoCompacto(referencia.codigo) !== codigo ||
      (item.marca_referencia && chaveSemAcento(item.marca_referencia) !== chaveSemAcento(referencia.marca)));
    // Uma marca dentro de um código composto só é parte do código se a consulta reproduz a referência cadastrada.
    if (conflitoRef && !(item.tipo_codigo === 'referencia' && item.codigo && q.toLowerCase() === literal)) return [];
    const marcaRef = item.marca_referencia ?? (conflitoRef ? undefined : referencia?.marca);
    if (marcaRef && item.tipo_codigo && item.tipo_codigo !== 'referencia') return [];
    const tipo = marcaRef || avulsa ? 'referencia' : item.tipo_codigo ?? (gtinValido(codigo) ? 'ean' : undefined);
    const posicoes = new Set((tipo === 'referencia' ? indice.porRefCodigo : indice.porCodigo).get(codigo));
    const saida: CandidatoOrcamento[] = [];
    // Se um código foi informado, nem o filtro de veículo nem a falta de preço autorizam
    // uma segunda tentativa mais ampla que troque a peça.
    if (item.codigo || tipo || posicoes.size) {
      // A grafia desempata a exibição. Preço, estoque ou aplicação não autorizam trocar um SKU por outro.
      const colisao = posicoes.size > 1 && (tipo === 'sku'
        ? [...posicoes].filter((i) => codigoCompacto(produtos[i]!.sku) === codigo).length > 1
        : !tipo && [...posicoes].some((i) => codigoCompacto(produtos[i]!.sku) === codigo || codigoCompacto(produtos[i]!.external_id) === codigo));
      const semCodigo = item.codigo ? q.split(/\s+/).filter((s) => codigoCompacto(s) !== codigo).join(' ') : q;
      const descricao = inteiro === codigo ? '' : interpretarTermos(semCodigo, vocabulario).text;
      const grupos = expandirSinonimos(descricao, sinonimos);
      for (const i of posicoes) {
        const produto = produtos[i]!;
        const origem = tipo === 'referencia' ? tipo : origemDoCodigo(produto, codigo, tipo);
        if (!origem || !produto.ativo) continue;
        const trecho = evidencia(produto, item, base.indiceVeiculos);
        if (trecho === null) continue;
        const refs = conflitoRef || avulsa ? produto.referencias?.filter((r) => r.codigo.trim().toLowerCase() === literal) : produto.referencias;
        const ref = origem === 'referencia' ? refs?.[indiceReferenciaExata(refs, codigo, marcaRef)] : null;
        if (origem === 'referencia' && !ref) continue;
        const detalhe = ref ? [ref.marca_nome, ref.codigo].filter(Boolean).join(' ') : item.codigo ?? q;
        const conferir = avulsa || colisao || Boolean(par && !/\d/.test(par.codigo)) || conflitoTecnico(produto, q, trecho) || Boolean(descricao && !textoComprovado(produto, grupos)) ||
          Boolean(filtros.line && normalizarTexto(filtros.line) !== normalizarTexto(produto.categoria)) ||
          Boolean(filtros.brand && normalizarTexto(filtros.brand) !== normalizarTexto(referencia?.marca ?? produto.marca));
        const motivo = origem === 'sku' ? (colisao ? 'Confira o código' : 'Código confirmado') : origens[origem] + ' ' + detalhe;
        const candidato: CandidatoOrcamento = { produto, origem, motivo: [motivo, trecho].filter(Boolean).join(' · '), conferir };
        if (colisao && produto.sku.trim().toLowerCase() === literal) {
          candidato.skuLiteral = true;
          saida.unshift(candidato);
        } else saida.push(candidato);
      }
      return saida;
    }
    if ((!filtros.text && !filtros.brand && !filtros.line) || (item.veiculo && !base.indiceVeiculos)) return [];
    const consulta = { ...filtros, min_price_cents: null, max_price_cents: null, sort: null, stock: null };
    const pre = candidatosDaBusca({ produtos, contexto, filtros: consulta, sinonimos, anoAtual });
    const compativeis = item.veiculo && base.indiceVeiculos
      ? produtosCompativeis(base.indiceVeiculos, item.veiculo) : null;
    const aptos = (pre?.produtos ?? produtos).filter((p) =>
      p.ativo && (!compativeis || compativeis.has(p.id)) && (!item.marca || normalizarTexto(p.marca) === normalizarTexto(item.marca)));
    const classificados = rankear(aptos.map((p) => docDeBusca(p, null)), {
      filtros: consulta, sinonimos, anoAtual, parametros: contexto.parametros, veiculos: indice.veiculos,
    });
    const grupos = expandirSinonimos(filtros.text || filtros.line || '', sinonimos);
    for (const r of classificados) {
      const produto = porId.get(r.doc.id)!;
      const trecho = evidencia(produto, item, base.indiceVeiculos);
      if (trecho === null) continue;
      const conferir = r.so_aplicacao || r.exato || conflitoTecnico(produto, q, trecho) || !textoComprovado(produto, grupos) ||
        Boolean(filtros.brand && normalizarTexto(filtros.brand) !== normalizarTexto(produto.marca));
      saida.push({ produto, origem: 'texto', motivo: trecho || (conferir ? 'Confira a descrição' : 'Descrição confirmada'), conferir });
    }
    return saida;
  }

  function similar(id: string, item: PecaSolicitada): CandidatoOrcamento | null {
    const produto = porId.get(id);
    if (!produto?.ativo) return null;
    const trecho = evidencia(produto, item, base.indiceVeiculos);
    return trecho === null || conflitoTecnico(produto, item.consulta, trecho) ? null : { produto, origem: 'similar', motivo: trecho || 'Similar cadastrado', conferir: true };
  }

  return { pesquisar, similar, porId };
}
