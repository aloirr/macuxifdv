/**
 * Catálogo → "Adicionar ao orçamento" (decisão do dono do produto, R-20261114-151000). Função pura: quais orçamentos o
 * vendedor pode escolher. Premissa: não há RN própria de "em aberto"; vale a RN-VEN-18 (o orçamento não vence) e o ciclo
 * da RN-VEN-30 (aberto → convertido ou cancelado), via `orcamentoEmAberto` (a mesma regra do card do Início). Só os do próprio vendedor (RN-VEN-18: a
 * Gestão só vê o orçamento de outro vendedor, não o edita).
 */
import { orcamentoEmAberto } from './resumo-inicio';

export const TEXTO_SEM_ORCAMENTO_EM_ABERTO = 'Nenhum orçamento em aberto.';

export interface DocumentoParaEscolha {
  id: string;
  /** ausente = pedido */
  tipo?: string | null;
  status: string;
  convertido_pedido_id?: string | null;
  vendedor_id: string;
  /** vazio enquanto o orçamento está só na fila do aparelho */
  numero: string;
  /** Id do cliente do orçamento (opcional para retrocompatibilidade com testes/chamadores antigos). */
  cliente_id?: string | null;
  cliente_nome: string;
  /** instante UTC de criação (a tela mostra no fuso do tenant) */
  criado_em: string;
}

export interface OrcamentoParaEscolha {
  id: string;
  numero: string;
  cliente_id?: string | null;
  cliente_nome: string;
  criado_em: string;
}

export interface OrcamentosOrganizados {
  /** Orçamentos abertos compatíveis com o `clienteId` em contexto no Catálogo. */
  compativeis: OrcamentoParaEscolha[];
  /** Demais orçamentos abertos do vendedor (ou todos, quando sem `clienteId`). */
  outros: OrcamentoParaEscolha[];
  /** Lista final ordenada: compatíveis do cliente primeiro, depois os demais. */
  ordenados: OrcamentoParaEscolha[];
  /** Pré-seleção automática só quando há escolha inequívoca (1 compatível ou 1 aberto no total). */
  selecaoInicialId: string | null;
}

/** RN-VEN-18 / RN-VEN-30: orçamentos em aberto do vendedor, do mais novo ao mais antigo. */
export function orcamentosEmAberto(docs: readonly DocumentoParaEscolha[], vendedorId: string): OrcamentoParaEscolha[] {
  return docs
    .filter((d) => d.vendedor_id === vendedorId && orcamentoEmAberto({ tipo: d.tipo === 'orcamento' ? 'orcamento' : 'pedido', status: d.status, total_cents: 0, convertido_pedido_id: d.convertido_pedido_id }))
    .map((d) => ({
      id: d.id,
      numero: d.numero,
      ...(d.cliente_id !== undefined ? { cliente_id: d.cliente_id } : {}),
      cliente_nome: d.cliente_nome,
      criado_em: d.criado_em,
    }))
    .sort((a, b) => b.criado_em.localeCompare(a.criado_em));
}

/**
 * APP-UI-03: destaca primeiro os orçamentos abertos do cliente em contexto no Catálogo (quando `clienteId` está presente),
 * mantendo os demais orçamentos abertos logo abaixo para não bloquear o vendedor.
 */
export function organizarOrcamentosParaProduto(
  lista: readonly OrcamentoParaEscolha[],
  clienteId?: string | null,
): OrcamentosOrganizados {
  const alvo = clienteId?.trim() || null;
  if (!alvo) {
    const outros = [...lista];
    return {
      compativeis: [],
      outros,
      ordenados: outros,
      selecaoInicialId: outros.length === 1 ? (outros[0]?.id ?? null) : null,
    };
  }
  const compativeis = lista.filter((o) => o.cliente_id === alvo);
  const outros = lista.filter((o) => o.cliente_id !== alvo);
  const ordenados = [...compativeis, ...outros];
  const selecaoInicialId =
    compativeis.length === 1
      ? (compativeis[0]?.id ?? null)
      : compativeis.length === 0 && outros.length === 1
        ? (outros[0]?.id ?? null)
        : null;
  return { compativeis, outros, ordenados, selecaoInicialId };
}
