/**
 * Regras puras do Assistente IA no módulo Vendedor (BKO Web e App Android Macuxi Campo) —
 * ADR 0090, RF-IA-06..08, RN-IA-06..12, RN-VEN-15, RN-VEN-38/39, RN-VEN-42.
 *
 * Aplica 100% dos cortes obrigatórios do Parecer de Enxugamento (05/12/2026):
 * - Promotor nunca vê o botão nem acessa o fluxo (RN-IA-06 / Regra 7);
 * - Apenas os 3 atalhos rápidos expressamente autorizados;
 * - Aviso de internet exibido SOMENTE quando offline (zero banner quando online);
 * - Alertas exibidos exclusivamente na barra `Alertas:` (RN-VEN-42, nunca repetidos na linha do item);
 * - Prévia enxuta com exatamente 6 colunas: Código | Produto | Medida | Qtd | Preço | Subtotal.
 */
import { formatBRL } from '@macuxi/comum';
import { quantidadeValida, somarQuantidades, totalDaLinhaCents } from '@macuxi/comum/quantidade';
import {
  DEFINICOES_ATALHOS_IA,
  type DefinicaoAtalhoIa,
  type ItemAtualPedidoIa,
  type RascunhoOrcamentoIaResposta,
  type SugerirItensIaResposta,
} from '@macuxi/platform-sdk';

// RN-IA-12: o SDK define os códigos e a ordem dos três atalhos.
export const ATALHOS_MOBILE = DEFINICOES_ATALHOS_IA.map(({ codigo }) => {
  switch (codigo) {
    case 'cross_sell_ultima_compra':
      return {
        codigo,
        rotulo: 'Complementar última compra',
        modeloPrompt: 'Sugira itens compatíveis em estoque para complementar a última compra do cliente.',
      };
    case 'mix_valor_alvo':
      return { codigo, rotulo: 'Por valor', modeloPrompt: 'Sugira produtos para atingir o total de R$ ' };
    case 'veiculo_peca':
      return { codigo, rotulo: 'Por veículo ou peça', modeloPrompt: 'Monte um orçamento para ' };
  }
});

export const ATALHOS_RAPIDOS_ORCAMENTO_IA: readonly DefinicaoAtalhoIa[] = ATALHOS_MOBILE;
export const EXEMPLO_ORCAMENTO_IA = 'Ex.: 2 filtros de óleo e 4 jogos de pastilhas de freio';

/** A intenção do atalho só vale enquanto o seu texto estiver em uso. Ao apagar o complemento, aguarde outro. */
export function complementoDoModelo(modelo: Pick<DefinicaoAtalhoIa, 'codigo' | 'modeloPrompt'>, texto: string): string | null {
  const prefixo = modelo.modeloPrompt.trim().toLowerCase();
  const entrada = texto.trim().toLowerCase().replace(/\s+/g, ' ');
  if (entrada.startsWith(prefixo)) return entrada.slice(prefixo.length);
  return entrada && prefixo.startsWith(entrada) ? '' : null;
}

export function complementoPendente(modelo: Pick<DefinicaoAtalhoIa, 'codigo' | 'modeloPrompt'> | undefined, texto: string): string | null {
  if (!modelo || modelo.codigo === 'cross_sell_ultima_compra') return null;
  const complemento = complementoDoModelo(modelo, texto);
  if (complemento === null) return null;
  if (modelo.codigo === 'mix_valor_alvo') {
    if (!complemento.trim()) return 'Informe o valor em reais';
    // Só a quantia logo após R$ determina o mínimo. O restante pode especificar as peças.
    const partes = /^(\d{1,9}|\d{1,3}(?:\.\d{3}){1,2})(?:[,.]\d{1,2})?(?:\s|$)/.exec(complemento.trim());
    return partes && Number(partes[1]!.replace(/\./g, '')) >= 1 ? null : 'Informe um valor de pelo menos R$ 1,00';
  }
  return /[0-9a-zà-öø-ÿ]/.test(complemento) ? null : 'Informe o veículo ou a peça';
}

/** Colunas enxutas obrigatórias da prévia do rascunho IA (Parecer de enxugamento item 3). */
export const COLUNAS_PREVIA_ORCAMENTO_IA = Object.freeze([
  'Código',
  'Produto',
  'Medida',
  'Qtd',
  'Preço',
  'Subtotal',
] as const);

/** Texto curto exibido SOMENTE quando o aparelho está offline (RN-IA-11; Parecer item 4). */
export const AVISO_OFFLINE_ASSISTENTE_IA =
  'Sem conexão. Monte o orçamento manualmente ou aguarde o sinal.';

/**
 * Regra 7 inegociável (`RN-PRO-01`): Promotor NUNCA vê o botão "Novo pedido"
 * em nenhuma tela (BKO Web, App Campo ou App Gestão).
 */
export function podeExibirNovoPedido(entrada: {
  perfil?: string | null;
  cargo?: string | null;
  podeCriar: boolean;
}): boolean {
  const cargo = (entrada.cargo ?? entrada.perfil ?? '').trim().toLowerCase();
  if (cargo === 'promotor') return false;
  return Boolean(entrada.podeCriar);
}

/**
 * Regra 7 inegociável (`RN-IA-06`): Promotor NUNCA vê o botão "Gerar orçamento com IA"
 * nem "Gerar sugestão com IA" em nenhuma tela (BKO Web, App Campo ou App Gestão),
 * independente de licença ou cota.
 */
export function podeExibirBotaoOrcamentoIa(entrada: {
  perfil?: string | null;
  cargo?: string | null;
  disponivel: boolean;
  podeCriar: boolean;
}): boolean {
  if (!podeExibirNovoPedido(entrada)) return false;
  return Boolean(entrada.disponivel);
}

/**
 * Parecer de enxugamento item 4 (`RN-IA-11`): retorna o aviso de internet SOMENTE quando offline.
 * Quando online, retorna `null` (zero banner de explicação).
 */
export function avisoOfflineAssistenteIa(offline: boolean): string | null {
  return offline ? AVISO_OFFLINE_ASSISTENTE_IA : null;
}

/** Rótulo objetivo da cota mensal (sem subtítulos de bastidores — Parecer itens 3 e 4). */
export function rotuloCotaMesIa(usado: number, limite: number, compacto = false): string {
  const u = Math.max(0, Math.trunc(usado));
  const l = Math.max(0, Math.trunc(limite));
  return compacto ? `${u} / ${l} no mês` : `Cota do mês: ${u} / ${l}`;
}

/**
 * Chave da linha no rascunho local (`product_id` para unidade base ou `product_id@UNIDADE` para Caixa Master),
 * seguindo o mesmo formato de `chaveDaLinha` em `app/lib/novo-pedido.ts` (RN-VEN-15, RN-VEN-38/39).
 */
export function chaveDaLinhaIa(productId: string, unidade: string | null | undefined, ehCaixaMaster: boolean): string {
  const u = unidade?.trim().toUpperCase() ?? '';
  return ehCaixaMaster && u ? `${productId}@${u}` : productId;
}

/**
 * Converte o rascunho retornado pela API para o mapa `lines` offline-first do App Campo
 * (`product_id` na unidade base ou `product_id@UNIDADE` para Caixa Master — RN-VEN-15, RN-VEN-38/39).
 */
export function converterRascunhoIaParaLinhasLocais(
  rascunho: Pick<RascunhoOrcamentoIaResposta, 'itens'>,
): Record<string, number> {
  const lines: Record<string, number> = {};
  for (const item of rascunho.itens) {
    const chave = chaveDaLinhaIa(item.product_id, item.unidade, item.fator_embalagem > 1);
    lines[chave] = somarQuantidades(lines[chave] ?? 0, item.quantidade);
  }
  return lines;
}

export interface ItemSugeridoParaMescla {
  product_id: string;
  unidade: string;
  quantidade: number;
  caixa_master_unidade?: string | null;
  caixa_master_quantidade?: number | null;
}

/**
 * Mescla os itens sugeridos por `POST /v1/vendedor/orcamentos/sugerir-itens-ia` no mapa `lines` atual:
 * - Preserva 100% intactos os itens que já estavam no carrinho;
 * - Nunca duplica SKU (`product_id` já presente em `linhasAtuais` com `qtd > 0` é ignorado);
 * - Insere cada novo item usando `chaveDaLinhaIa` (`product_id` para unidade base ou `${product_id}@${unidade}` para Caixa Master);
 * - Retorna `{ linhas, adicionados }`.
 */
export function mesclarItensSugeridosNoRascunho(
  linhasAtuais: Readonly<Record<string, number>>,
  itensSugeridos: readonly ItemSugeridoParaMescla[],
): { linhas: Record<string, number>; adicionados: number } {
  const linhas: Record<string, number> = { ...linhasAtuais };
  const presentes = new Set<string>();
  for (const [chave, qtd] of Object.entries(linhasAtuais)) {
    if (Number.isFinite(qtd) && qtd > 0) {
      const idx = chave.indexOf('@');
      const pid = idx < 0 ? chave : chave.slice(0, idx);
      presentes.add(pid);
    }
  }

  let adicionados = 0;
  for (const item of itensSugeridos) {
    if (!Number.isFinite(item.quantidade) || item.quantidade <= 0) continue;
    if (presentes.has(item.product_id)) continue;
    const unidadeNorm = item.unidade.trim().toUpperCase();
    const cmUnidade = item.caixa_master_unidade?.trim().toUpperCase() ?? null;
    const ehCaixaMaster = Boolean(
      cmUnidade &&
      item.caixa_master_quantidade != null &&
      item.caixa_master_quantidade > 1 &&
      unidadeNorm === cmUnidade,
    );
    const chave = chaveDaLinhaIa(item.product_id, unidadeNorm, ehCaixaMaster);
    linhas[chave] = item.quantidade;
    presentes.add(item.product_id);
    adicionados += 1;
  }

  return { linhas, adicionados };
}

/** Converte o mapa `lines` local para `itens_atuais` exigido por `POST /v1/vendedor/orcamentos/sugerir-itens-ia`. */
export function linhasLocaisParaItensAtuaisIa(
  linhasAtuais: Readonly<Record<string, number>>,
  unidadeBasePorProduto: (productId: string) => string | undefined,
): ItemAtualPedidoIa[] {
  const itens: ItemAtualPedidoIa[] = [];
  for (const [chave, qtd] of Object.entries(linhasAtuais)) {
    if (!Number.isFinite(qtd) || qtd <= 0) continue;
    const idx = chave.indexOf('@');
    const product_id = idx < 0 ? chave : chave.slice(0, idx);
    const unidadeChave = idx < 0 ? null : chave.slice(idx + 1).trim();
    const unidade = (unidadeChave || unidadeBasePorProduto(product_id) || 'UN').trim().toUpperCase().slice(0, 16);
    itens.push({ product_id, unidade, quantidade: qtd });
  }
  return itens;
}

/** Aviso curto após aplicar a sugestão de itens da IA na aba Itens (RN-IA-10). */
export function textoAvisoSugestaoIa(adicionados: number): string {
  const n = Math.max(0, Math.trunc(adicionados));
  if (n === 0) return 'Nenhum novo item sugerido para adicionar.';
  if (n === 1) return '1 item sugerido adicionado.';
  return `${n} itens sugeridos adicionados.`;
}

/** Antes de mostrar preços ou abrir a revisão, confira a seleção que originou esta requisição. */
export function correspondeASelecaoIa(
  r: Pick<RascunhoOrcamentoIaResposta, 'cliente' | 'forma_pagamento_id' | 'prazo_pagamento_id'>,
  cliente: string, forma?: string | null, prazo?: string | null,
): boolean {
  return r?.cliente?.id === cliente && (!forma || r.forma_pagamento_id === forma) && (!prazo || r.prazo_pagamento_id === prazo);
}

export const ORIENTACAO_OPCOES_IA = 'Fora do total';

export const avisoMinimoPrazoIa = (texto: string) => /^mínimo do prazo\b/i.test(texto.trim());

export function avisosComMinimoPrazoIa(avisos: readonly string[], minimo?: number, total?: number): string[] {
  const unicos = new Set(avisos.map((s) => s.trim()).filter(Boolean));
  if (minimo !== undefined && total !== undefined) {
    for (const texto of unicos) if (avisoMinimoPrazoIa(texto)) unicos.delete(texto);
    if (total < minimo) unicos.add(`Mínimo do prazo — faltam ${formatBRL(minimo - total)}. Ajuste os itens ou o prazo.`);
  }
  return [...unicos];
}

/** RN-VEN-48: versões anteriores da API usam a mesma lista para pendências e alternativas. */
export function opcoesDoRascunhoIa(pendencias: readonly string[]): string[] {
  return [...new Set(pendencias.map((s) => s.trim()).filter((s) => s && !avisoMinimoPrazoIa(s)))];
}

/** A confirmação do código ou da descrição já está na linha. Uma aplicação ou referência é evidência distinta. */
export function motivoDaLinhaIa(texto: string, sku: string): string {
  return texto.split(' · ').map((t) => t.trim()).filter((t) =>
    t && t !== 'Descrição confirmada' && t !== 'Código confirmado' &&
    t !== 'Item compatível na tabela do cliente' && t !== 'Código ' + sku && t !== sku,
  ).join(' · ');
}

/** RN-VEN-15/23: não incorpore um preço novo a uma revisão com valores de outra consulta. */
export function valoresDaSugestaoConferem(
  atual: number,
  projetado: number,
  itens: readonly Pick<SugerirItensIaResposta['itens'][number], 'preco_unitario_cents' | 'quantidade' | 'subtotal_cents'>[],
  resumo: Pick<SugerirItensIaResposta['resumo'], 'subtotal_carrinho_atual_cents' | 'subtotal_sugerido_cents' | 'total_projetado_cents'>,
): boolean {
  if (!Number.isSafeInteger(atual) || !Number.isSafeInteger(projetado) ||
      atual !== resumo.subtotal_carrinho_atual_cents || projetado !== resumo.total_projetado_cents ||
      projetado - atual !== resumo.subtotal_sugerido_cents) return false;
  let soma = 0;
  for (const item of itens) {
    if (!quantidadeValida(item.quantidade) || item.quantidade <= 0 ||
        !Number.isSafeInteger(item.preco_unitario_cents) || item.preco_unitario_cents <= 0 ||
        item.quantidade * item.preco_unitario_cents > Number.MAX_SAFE_INTEGER ||
        totalDaLinhaCents(item.preco_unitario_cents, item.quantidade) !== item.subtotal_cents) return false;
    soma += item.subtotal_cents;
  }
  return soma === resumo.subtotal_sugerido_cents;
}

/** A mesma área de avisos nas três superfícies, antes da lista e fora da soma. */
export function avisosDoRascunhoIa(
  r: Pick<RascunhoOrcamentoIaResposta, 'alertas' | 'nao_encontrados'> & { minimo_prazo_cents?: number; total_cents?: number },
): string[] {
  return avisosComMinimoPrazoIa([...r.alertas.map((a) => a.mensagem), ...r.nao_encontrados], r.minimo_prazo_cents, r.total_cents);
}

/** Cada linha do editor Web mantém o preço da unidade efetivamente escolhida (inclusive caixa). */
export function prepararItensDeRevisaoIa(itens: RascunhoOrcamentoIaResposta['itens']) {
  return itens.map((it) => ({
    chave: chaveDaLinhaIa(it.product_id, it.unidade, it.fator_embalagem > 1),
    product_id: it.product_id, sku: it.sku, nome: it.nome, unidade: it.unidade,
    embalagem_rotulo: it.fator_embalagem > 1 ? it.unidade + ' c/ ' + it.fator_embalagem : it.embalagem_rotulo || it.unidade,
    justificativa_curta: motivoDaLinhaIa(it.justificativa_curta, it.sku),
    quantidade: it.quantidade, preco_unitario_cents: it.preco_embalagem_cents,
    estoque_disponivel_base: it.estoque_disponivel_base, estoque_suficiente: it.estoque_suficiente,
    fator_embalagem: it.fator_embalagem,
  }));
}
