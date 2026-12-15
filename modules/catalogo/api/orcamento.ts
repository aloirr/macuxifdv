/** RN-CORE-04, RN-CAT-05/06/07/08/09/22. O vendedor usa a mesma transação e as consultas oficiais. */
import { ErroHttpModulo, type ClienteBanco, type ContextoBase, type TransacaoTenant } from '@macuxi/platform-sdk';
import { CONSULTA_ESTOQUE_FILIAL, CONSULTA_PRECOS_CLIENTE, type FaixaEscalonada } from '../contracts';
import { anoCivilNoFuso } from '../domain/ano-civil';
import { filiaisDoEstoque } from '../domain/estoque-campo';
import { criarPesquisaOrcamento, type CandidatoOrcamento, type PecaSolicitada } from '../domain/orcamento';
import { parametrosDoTenant } from '../domain/parametros';
import { normalizarTexto } from '../domain/texto';
import { construirIndiceVeiculosEmLotes, definirIndiceVeiculos, indiceVeiculosDe } from '../domain/veiculo-indice';
import { veiculosDe } from '../domain/veiculos';
import { podeVerPrecoEstoque } from '../domain/visibilidade';
import type { ProdutoCatalogo } from '../domain/vitrine';
import type { RepositorioCatalogo } from './repositorio';
import { criarRepositorioPostgres, esquecerRetratoCatalogo } from './repositorio-postgres';

export type { PecaSolicitada };

interface ClienteOrcamento {
  id: string;
  filial_id: string;
  tabela_preco_id: string | null;
}

export interface ProdutoOrcamento {
  product_id: string;
  sku: string;
  nome: string;
  marca: string;
  aplicacao: string | null;
  unidade_base: string;
  caixa_master_unidade: string | null;
  caixa_master_fator: number | null;
  preco_unitario_cents: number;
  preco_caixa_master_cents: number | null;
  estoque_disponivel_base: number | null;
  saldo_interno?: number | null;
  faixas?: readonly FaixaEscalonada[];
}

export interface OpcaoOrcamento extends ProdutoOrcamento {
  origem: CandidatoOrcamento['origem'] | 'complementar';
  motivo: string;
  preco_medida_cents?: number;
  medida?: string;
}

export interface ResultadoPeca {
  consulta: string;
  situacao: 'confirmada' | 'conferir' | 'ausente';
  produtos: OpcaoOrcamento[];
  alternativas: OpcaoOrcamento[];
  pendencia: string | null;
}

function ausente(consulta: string, pendencia: string): ResultadoPeca {
  return { consulta, situacao: 'ausente', produtos: [], alternativas: [], pendencia };
}

const unidade = (u: string | undefined | null) => u?.trim().toUpperCase() || 'UN';

interface Oferta {
  item: ProdutoOrcamento;
  saldo: number | null;
}

/** Use o saldo para conferir a soma das embalagens, sem serializá-lo na resposta nem em cópias. */
function comSaldo<T extends ProdutoOrcamento>(produto: T, saldo: number | null): T {
  return Object.defineProperty(produto, 'saldo_interno', { value: saldo, enumerable: false });
}

/** Lê uma vez cada ID do conjunto. Nunca envia o cadastro bruto, custos ou saldos de outras filiais. */
async function precificar(
  de: readonly string[], porId: ReadonlyMap<string, ProdutoCatalogo>, cliente: ClienteOrcamento,
  tx: TransacaoTenant, repo: RepositorioCatalogo, em: string, mostrarSaldo: boolean,
): Promise<Map<string, Oferta> | null> {
  const resultado = new Map<string, Oferta>();
  const ids = [...new Set(de)];
  if (!ids.length || !cliente.tabela_preco_id) return resultado;
  const ativos = await repo.ativosNoCore?.(ids);
  const vigentes = ativos ? ids.filter((id) => ativos.has(id)) : ids;
  for (let inicio = 0; inicio < vigentes.length; inicio += 500) {
    const lote = vigentes.slice(inicio, inicio + 500);
    const tabela = await tx.consultar(CONSULTA_PRECOS_CLIENTE, { cliente_id: cliente.id, produto_ids: lote, em });
    if (tabela.tabela_preco_id !== cliente.tabela_preco_id) return null;
    const precos = new Map(tabela.itens.map((linha) => [linha.produto_id, linha]));
    const comPreco = lote.filter((id) => (precos.get(id)?.preco_cents ?? 0) > 0);
    for (let i = 0; i < comPreco.length; i += 200) {
      const pedidas = comPreco.slice(i, i + 200);
      const estoque = await tx.consultar(CONSULTA_ESTOQUE_FILIAL, { produto_ids: pedidas, filial_id: cliente.filial_id });
      const saldos = new Map(estoque.itens.map((s) => [s.produto_id, s.quantidade_base]));
      for (const id of pedidas) {
        const preco = precos.get(id);
        const p = porId.get(id);
        if (!p?.ativo || !preco?.preco_cents) continue;
        const saldo = saldos.get(id) ?? null;
        const caixa = p.caixa_master_unidade ? unidade(p.caixa_master_unidade) : null;
        const valorCaixa = preco.embalagens?.find((x) => unidade(x.unidade) === caixa);
        resultado.set(id, { saldo, item: comSaldo({
          product_id: id, nome: p.nome, sku: p.sku, marca: p.marca, aplicacao: p.aplicacao ?? null,
          unidade_base: unidade(p.unidade), caixa_master_unidade: caixa, caixa_master_fator: p.caixa_master_quantidade ?? null,
          preco_unitario_cents: preco.preco_cents, preco_caixa_master_cents: valorCaixa?.preco_cents ?? null,
          estoque_disponivel_base: mostrarSaldo ? saldo : null, faixas: preco.faixas,
        }, saldo) });
      }
    }
  }
  return resultado;
}

// Cálculo fornecido pelo Vendedor, que aplica as faixas e o prazo da venda (RN-VEN-23/43).
export type CalcularMedida = (p: ProdutoOrcamento, unidade: string, quantidade: number) =>
  { precoEmbalagemCents: number; quantidadeBase: number } | null;

function classificar(
  peca: PecaSolicitada, tecnicos: CandidatoOrcamento[], ofertas: ReadonlyMap<string, Oferta>,
  historico: ReadonlySet<string>, calcular: CalcularMedida,
): ResultadoPeca {
  const { consulta, veiculo } = peca;
  const marcas = new Set((peca.preferidas ?? []).map(normalizarTexto));
  let comUnidade = false;
  let comValor = false;
  const opcoes = tecnicos.flatMap(({ produto, origem, motivo, conferir, skuLiteral = false }) => {
    const oferta = ofertas.get(produto.id);
    if (!oferta) return [];
    const { item, saldo } = oferta;
    const medida = peca.unidade ? unidade(peca.unidade) : item.unidade_base;
    const valores = calcular(item, medida, peca.quantidade ?? 1);
    if (!valores) return [];
    comUnidade = true;
    const preco = valores.precoEmbalagemCents;
    if (preco < (peca.minimo_cents ?? 0) || preco > (peca.maximo_cents ?? Infinity)) return [];
    comValor = true;
    const disponivel = saldo !== null && saldo >= valores.quantidadeBase;
    if (peca.somente_com_estoque && !disponivel) return [];
    const opcao: OpcaoOrcamento = comSaldo({ ...item, origem, motivo: motivo.slice(0, 160), medida, preco_medida_cents: preco }, saldo);
    return [{ opcao, conferir, skuLiteral, disponivel, preferida: marcas.has(normalizarTexto(produto.marca)),
      habitual: historico.has(produto.id), preco }];
  });
  if (!opcoes.length) {
    if (comValor) return ausente(consulta, 'Sem estoque suficiente nesta filial.');
    if (comUnidade) return ausente(consulta, 'Nenhuma opção na faixa de preço solicitada.');
    if (tecnicos.some((c) => ofertas.has(c.produto.id))) return ausente(consulta, 'Confira a unidade ou a embalagem.');
    if (tecnicos.length) return ausente(consulta, 'Sem preço vigente na tabela do cliente.');
    return ausente(consulta, veiculo ? 'Confira o código e a aplicação no veículo informado.' : 'Confira o código, a descrição ou a marca.');
  }
  opcoes.sort((a, b) => Number(a.conferir) - Number(b.conferir) || Number(b.skuLiteral) - Number(a.skuLiteral) ||
    Number(b.disponivel) - Number(a.disponivel) || Number(b.preferida) - Number(a.preferida) ||
    Number(b.habitual) - Number(a.habitual));
  const comprovadas = opcoes.filter((o) => !o.conferir);
  const lista = comprovadas.length ? comprovadas : opcoes;
  const comparar = peca.comparar_precos && lista.length > 1 && (peca.limite ?? 3) > 1;
  if (comparar) lista.sort((a, b) => a.preco - b.preco);
  const limite = Math.max(1, Math.min(peca.limite ?? 3, 3));
  const escolhidas = comparar && lista.length > limite
    ? limite === 2 ? [lista[0]!, lista[lista.length - 1]!]
      : [lista[0]!, lista[Math.floor(lista.length / 2)]!, lista[lista.length - 1]!]
    : lista.slice(0, limite);
  // Ordenação comercial não resolve dúvida técnica. Só existe confirmação com uma única prova.
  const unica = comprovadas.length === 1;
  const pendencia = unica ? null : !comprovadas.length
    ? 'Confirme o código ou detalhe a peça.'
    : comparar ? 'Escolha uma das opções de preço.'
    : veiculo && !veiculo.ano ? 'Informe o ano ou escolha o código.'
    : veiculo && !veiculo.motor ? 'Informe o motor ou escolha o código.'
    : 'Confirme o código, a versão ou a medida.';
  return { consulta, situacao: unica ? 'confirmada' : 'conferir', produtos: escolhidas.map((x) => x.opcao),
    alternativas: [], pendencia };
}

/** Orçamento assistido e sugestões seguem as mesmas regras da filial efetiva. */
async function filialPermitida(repo: RepositorioCatalogo, cliente: ClienteOrcamento): Promise<boolean> {
  if (!cliente.tabela_preco_id) return false;
  const filial = await repo.filialDoCliente(cliente.id);
  if (filial !== cliente.filial_id) return false;
  return filiaisDoEstoque(await repo.filiaisDeVenda(), { filialDoCliente: filial, filtro: null }).includes(filial);
}

/** Uma alteração de aplicação, código ou embalagem entre o índice e a venda exige nova busca. */
async function conferirCadastro(
  ctx: ContextoBase, repo: RepositorioCatalogo, retrato: ReadonlyMap<string, ProdutoCatalogo>, opcoes: ProdutoOrcamento[],
) {
  const ids = [...new Set(opcoes.map((p) => p.product_id))];
  if (!ids.length || !repo.produtosAtuais) return;
  const atuais = new Map((await repo.produtosAtuais(ids)).map((p) => [p.id, p]));
  const tecnico = (p: ProdutoCatalogo) => JSON.stringify([
    p.ativo, p.sku, p.external_id, p.ean, p.nome, p.marca, p.categoria, p.descricao, p.aplicacao, p.unidade,
    p.caixa_master_unidade, p.caixa_master_quantidade, p.caixa_master_ean, p.atributos, p.referencias,
  ]);
  for (const id of ids) {
    const antes = retrato.get(id);
    const agora = atuais.get(id);
    if (!antes || !agora?.ativo || tecnico(agora) !== tecnico(antes)) {
      esquecerRetratoCatalogo(ctx.usuario.tenant_id);
      throw new ErroHttpModulo(409, 'CATALOGO_ALTERADO', 'O cadastro da peça mudou. Confira a aplicação e consulte novamente.');
    }
  }
}

export async function confirmarSugestoesOrcamento(
  ctx: ContextoBase, db: ClienteBanco, tx: TransacaoTenant, cliente: ClienteOrcamento, ids: readonly string[],
  exigirSaldo = true,
): Promise<ProdutoOrcamento[]> {
  const parametros = parametrosDoTenant(ctx.parametros());
  if (!ids.length || !podeVerPrecoEstoque(ctx.usuario.perfil, parametros)) return [];
  const repo = criarRepositorioPostgres()(ctx, db, tx);
  if (!(await filialPermitida(repo, cliente))) return [];
  const produtos = await (repo.produtosEmCache?.() ?? repo.produtos());
  const porId = new Map(produtos.map((p) => [p.id, p]));
  const ofertas = await precificar(ids, porId, cliente, tx, repo, ctx.agora().toISOString(), parametros.estoque_mostrar_quantidade);
  if (ofertas === null) return [];
  const candidatas = [...ofertas.values()].filter((o) => !exigirSaldo || (o.saldo ?? 0) > 0).map((o) => o.item);
  await conferirCadastro(ctx, repo, porId, candidatas);
  return candidatas;
}

/** Uma lista por vez no mesmo retrato do tenant. O limite de exibição vem depois dos filtros. */
export async function buscarPecasOrcamento(
  ctx: ContextoBase, db: ClienteBanco, tx: TransacaoTenant, cliente: ClienteOrcamento,
  pecas: readonly PecaSolicitada[], habituais: readonly string[], calcular: CalcularMedida,
): Promise<ResultadoPeca[]> {
  return consultarPecas(ctx, db, tx, cliente, pecas, habituais, criarRepositorioPostgres()(ctx, db, tx), calcular);
}

export async function consultarPecas(
  ctx: ContextoBase, db: ClienteBanco, tx: TransacaoTenant, cliente: ClienteOrcamento,
  pecas: readonly PecaSolicitada[], habituais: readonly string[], repo: RepositorioCatalogo, calcular: CalcularMedida,
): Promise<ResultadoPeca[]> {
  if (!pecas.length) return [];
  const contexto = { perfil: ctx.usuario.perfil, parametros: parametrosDoTenant(ctx.parametros()), agora: ctx.agora().toISOString() };
  const indisponivel = () => pecas.map((p) => ausente(p.consulta, 'Confira a tabela e a filial de venda do cliente.'));
  if (!cliente.tabela_preco_id || !podeVerPrecoEstoque(contexto.perfil, contexto.parametros)) return indisponivel();
  if (!(await filialPermitida(repo, cliente))) return indisponivel();

  const produtos = await (repo.produtosEmCache?.() ?? repo.produtos());
  if (pecas.some((p) => p.preferidas?.length)) {
    const marcas = new Set(produtos.filter((p) => p.ativo).map((p) => normalizarTexto(p.marca)));
    if (pecas.some((p) => p.preferidas?.some((m) => !marcas.has(normalizarTexto(m))))) {
      return pecas.map((p) => ausente(p.consulta, 'Confira as marcas preferidas e coloque cada peça em uma linha.'));
    }
  }
  const sinonimos = await repo.sinonimos();
  const anoAtual = anoCivilNoFuso(contexto.agora, ctx.fuso());
  let indiceVeiculos = indiceVeiculosDe(produtos, anoAtual);
  if (!indiceVeiculos && pecas.some((p) => p.veiculo)) {
    indiceVeiculos = await construirIndiceVeiculosEmLotes(produtos.filter((p) => p.ativo), { anoAtual, veiculos: veiculosDe(produtos) });
    definirIndiceVeiculos(produtos, indiceVeiculos);
  }
  const busca = criarPesquisaOrcamento({ produtos, contexto, anoAtual, sinonimos, indiceVeiculos });
  const porConsulta = new Map<string, CandidatoOrcamento[]>();
  const listas = pecas.map((p) => {
    const chave = JSON.stringify([p.consulta, p.codigo, p.tipo_codigo, p.veiculo, p.marca, p.marca_referencia]);
    if (!porConsulta.has(chave)) porConsulta.set(chave, busca.pesquisar(p));
    return porConsulta.get(chave)!;
  });
  const ler = (itens: string[]) => precificar(itens, busca.porId, cliente, tx, repo, contexto.agora, contexto.parametros.estoque_mostrar_quantidade);
  const historico = new Set(habituais);
  const ofertas = new Map<string, Oferta>();
  const consultados = new Set<string>();
  // Percorre todos os candidatos técnicos. Se já há opções suficientes com estoque na melhor ordem
  // possível, preços adicionais não mudam a lista nem a situação. Para confirmar um único item e
  // comparar preços, a leitura continua até o fim. Uma oferta lida serve a todas as linhas.
  const buscas = pecas.map((peca, i) => {
    const marcas = new Set((peca.preferidas ?? []).map(normalizarTexto));
    const prioridade = (c: CandidatoOrcamento) => (c.conferir ? 0 : 4) +
      (marcas.has(normalizarTexto(c.produto.marca)) ? 2 : 0) + Number(historico.has(c.produto.id));
    const ordem = listas[i]!.map((c) => ({ c, peso: prioridade(c) })).sort((a, b) => b.peso - a.peso).map((x) => x.c);
    return { peca, ordem, posicao: 0, disponiveis: 0, fim: false };
  });
  const proximo = new Set<string>();
  do {
    proximo.clear();
    for (const b of buscas) {
      if (b.fim) continue;
      const { peca, ordem } = b;
      const minimo = Math.max(2, Math.min(peca.limite ?? 3, 3));
      while (b.posicao < ordem.length) {
        const c = ordem[b.posicao]!;
        const id = c.produto.id;
        if (!consultados.has(id)) break;
        b.posicao++;
        if (c.conferir || peca.comparar_precos) continue;
        const oferta = ofertas.get(id);
        if (!oferta || !oferta.saldo) continue;
        const v = calcular(oferta.item, peca.unidade ? unidade(peca.unidade) : oferta.item.unidade_base, peca.quantidade ?? 1);
        if (v && v.quantidadeBase <= oferta.saldo && v.precoEmbalagemCents >= (peca.minimo_cents ?? 0)
          && v.precoEmbalagemCents <= (peca.maximo_cents ?? Infinity)) b.disponiveis++;
        if (b.disponiveis >= minimo) break;
      }
      b.fim = b.posicao === ordem.length || b.disponiveis >= minimo;
      if (!b.fim) for (const c of ordem.slice(b.posicao, b.posicao + 500)) {
        if (!consultados.has(c.produto.id)) proximo.add(c.produto.id);
      }
    }
    if (proximo.size) {
      const lote = await ler([...proximo]);
      if (lote === null) return indisponivel();
      for (const id of proximo) consultados.add(id);
      for (const [id, oferta] of lote) ofertas.set(id, oferta);
    }
  } while (proximo.size);
  const resultados = buscas.map((b) =>
    classificar(b.peca, b.ordem.slice(0, b.posicao), ofertas, historico, calcular));

  const origens = (aceita: (p: PecaSolicitada) => boolean) => [...new Set(resultados.flatMap((r, i) =>
    r.situacao === 'confirmada' && aceita(pecas[i]!) ? r.produtos.map((p) => p.product_id) : []))];
  const similares = origens((p) => Boolean(p.equivalentes));
  const adicionais = origens((p) => Boolean(p.complementares));
  const concluir = async () => {
    await conferirCadastro(ctx, repo, busca.porId, resultados.flatMap((r) => [...r.produtos, ...r.alternativas]));
    return resultados;
  };
  if (!similares.length && !adicionais.length) return concluir();
  const vinculos: Array<{ origem: string; id: string; tipo: 'similar' | 'complementar' }> = [];
  if (similares.length) {
    const r = await db.query<{ produto_id: string; similar_produto_id: string }>(
      `select produto_id, similar_produto_id from catalogo.produto_similar
       where produto_id = any($1::uuid[]) and ativo and deleted_at is null
       order by produto_id, ordem, similar_produto_id`, [similares]);
    for (const v of r.rows) vinculos.push({ origem: v.produto_id, id: v.similar_produto_id, tipo: 'similar' });
  }
  if (adicionais.length) {
    const r = await db.query<{ produto_id: string; relacionado_id: string }>(
      `select produto_id, relacionado_id from catalogo.produto_relacao
       where produto_id = any($1::uuid[]) and tipo = 'complementar' and ativo and deleted_at is null
       order by produto_id, ordem, relacionado_id`, [adicionais]);
    for (const s of r.rows) vinculos.push({ origem: s.produto_id, id: s.relacionado_id, tipo: 'complementar' });
  }
  const extras = await ler(vinculos.map((v) => v.id).filter((id) => !consultados.has(id)));
  if (extras === null) return indisponivel();
  for (const [i, r] of resultados.entries()) {
    if (r.situacao !== 'confirmada') continue;
    const item = pecas[i]!;
    const original = r.produtos[0]!;
    for (const v of vinculos) {
      if (original.product_id !== v.origem || original.product_id === v.id || r.alternativas.some((a) => a.product_id === v.id)) continue;
      if (v.tipo === 'similar' ? !item.equivalentes : !item.complementares) continue;
      const opcao = busca.similar(v.id, { ...item, marca: undefined });
      const oferta = extras.get(v.id) ?? ofertas.get(v.id);
      if (!opcao || !oferta || !oferta.saldo) continue;
      const medida = v.tipo === 'similar' ? original.medida ?? original.unidade_base : oferta.item.unidade_base;
      const valor = calcular(oferta.item, medida, v.tipo === 'similar' ? item.quantidade ?? 1 : 1);
      if (!valor || valor.quantidadeBase > oferta.saldo) continue;
      if (v.tipo === 'similar' && (valor.precoEmbalagemCents < (item.minimo_cents ?? 0) ||
        valor.precoEmbalagemCents > (item.maximo_cents ?? Infinity))) continue;
      r.alternativas.push({ ...oferta.item, origem: v.tipo, motivo: '', medida, preco_medida_cents: valor.precoEmbalagemCents });
      if (r.alternativas.length >= 3) break;
    }
  }
  return concluir();
}
