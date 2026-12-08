/**
 * Ponto de extensão de UI que o Catálogo OFERECE (ADR 0003; manifesto `ofereceExtensoes: ['produto.acoes']`).
 *
 * `produto.acoes` → botões no rodapé da ficha do produto e no cartão da vitrine (app Campo/Gestão). Exemplo: o Vendedor
 * registra "Adicionar ao orçamento" com `acao: 'pedido.criar'` — o shell esconde o item de quem não tem a ação (o
 * promotor nunca vê, RN-PRO-01; regra 7). O Catálogo não declara ação de pedido. `contracts` não depende de React.
 */

/** O que a ficha/vitrine entrega a quem registrou uma ação de produto. */
export interface ContextoProduto {
  /** Id do produto (= `core.produto.id`). */
  produtoId: string;
  /** SKU/código ERP, para mensagens. */
  sku: string;
  /** Nome do produto, para títulos e mensagens. */
  nomeProduto: string;
  /** Cliente em contexto (o catálogo foi aberto pela ficha do cliente ou pelo pedido), se houver. */
  clienteId: string | null;
  /** O item é vendável para o cliente em contexto (tem preço na tabela dele, RN-CAT-06). Nulo = sem cliente ou sem preço visível. */
  vendavel: boolean | null;
  /** Código opaco do pedido em curso (o catálogo foi aberto a partir do Novo pedido); só repassado, o Catálogo não o interpreta. */
  pedidoEmCurso?: string | null;
}

/** Props entregues pelo Catálogo à folha modal opcional declarada em `AcaoProduto.Folha` (APP-UI-03). */
export interface PropsFolhaAcaoProduto {
  /** Id do produto (= `core.produto.id`). */
  produtoId: string;
  /** Nome do produto, para títulos e mensagens. */
  produtoNome: string;
  /** Cliente em contexto (catálogo aberto pela ficha do cliente ou pelo pedido), se houver. */
  clienteId?: string | null;
  /** Contexto completo da ação do produto, opcional para folhas que precisem de SKU, vendabilidade ou pedido em curso. */
  contexto?: ContextoProduto;
  /** Fecha a folha diretamente sobre o Catálogo sem perder busca, filtros nem rolagem. */
  aoFechar: () => void;
  /** Fecha a folha e exibe a mensagem no `AvisoRodape` da tela atual do Catálogo. */
  aoConcluir: (mensagem: string) => void;
}

/** Slot `produto.acoes`: botão na ficha e no cartão do produto. `C` é o componente de folha modal (`ComponentType<PropsFolhaAcaoProduto>`); `contracts` não depende de React. */
export interface AcaoProduto<C = unknown> {
  /** Texto do botão. */
  rotulo: string;
  testID: string;
  /** Nome de ícone do kit `@macuxi/ui/mobile` (opcional). */
  icone?: string;
  /** Destaque visual (padrão: botão secundário). */
  destaque?: boolean;
  /** Em que tela aparece: `consulta` (catálogo/ficha avulsos) ou `pedido` (catálogo aberto do pedido). Ausente = nas duas. */
  onde?: 'consulta' | 'pedido';
  /**
   * Folha modal opcional (APP-UI-03): quando presente, o Catálogo (grade e ficha) abre esta folha diretamente sobre a tela
   * atual em vez de navegar, preservando produto, cliente, busca, filtros e posição de rolagem.
   */
  Folha?: C;
  /**
   * Fallback (ou ação direta sem folha): se devolver um texto (direto ou ao resolver), o Catálogo o avisa; `void` não avisa.
   * Mantido obrigatório para retrocompatibilidade com consumidores e testes; quando `Folha` está presente, a folha tem precedência.
   */
  abrir: (ctx: ContextoProduto) => void | string | Promise<void | string>;
}

export interface SlotsCatalogo<C = unknown> {
  'produto.acoes': AcaoProduto<C>;
}

export const SLOTS_CATALOGO = ['produto.acoes'] as const;

/** Ações visíveis na tela (regra em AcaoProduto.onde). */
export function acoesDaTela<T extends { payload: Pick<AcaoProduto, 'onde'> }>(acoes: readonly T[], dentroDoPedido: boolean): T[] {
  const alvo = dentroDoPedido ? 'pedido' : 'consulta';
  return acoes.filter((a) => a.payload.onde === undefined || a.payload.onde === alvo);
}

/** Decide se o toque abre a `Folha` modal sobre a tela atual ou segue o fallback `abrir(ctx)` (APP-UI-03). */
export function resolverAcaoProduto<C>(
  acao: AcaoProduto<C>,
  ctx: ContextoProduto,
): { tipo: 'folha'; Folha: NonNullable<C>; ctx: ContextoProduto } | { tipo: 'abrir'; acao: AcaoProduto<C>; ctx: ContextoProduto } {
  if (acao.Folha !== undefined && acao.Folha !== null) {
    return { tipo: 'folha', Folha: acao.Folha as NonNullable<C>, ctx };
  }
  return { tipo: 'abrir', acao, ctx };
}

/** Monta as props entregues pelo Catálogo para o componente `Folha` da ação (APP-UI-03). */
export function propsDaFolhaAcaoProduto(
  ctx: ContextoProduto,
  aoFechar: () => void,
  aoConcluir: (mensagem: string) => void,
): PropsFolhaAcaoProduto {
  return {
    produtoId: ctx.produtoId,
    produtoNome: ctx.nomeProduto,
    clienteId: ctx.clienteId,
    contexto: ctx,
    aoFechar,
    aoConcluir,
  };
}

/**
 * Executa a ação e entrega o texto devolvido (se houver) a `avisar`. Erro da ação
 * não vira aviso aqui (fica com quem registrou a ação); texto vazio não avisa.
 */
export async function executarAcaoProduto(acao: Partial<Pick<AcaoProduto, 'abrir'>>, ctx: ContextoProduto, avisar: (texto: string) => void): Promise<void> {
  if (!acao.abrir) return;
  const r = await acao.abrir(ctx);
  if (typeof r === 'string' && r.trim() !== '') avisar(r);
}

