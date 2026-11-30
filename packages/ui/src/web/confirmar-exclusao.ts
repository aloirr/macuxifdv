/**
 * Regras puras do `ConfirmarExclusao` (T-0213; docs/design/componentes.md §5.7; manual da marca §4.3, F4 e F12): o diálogo
 * pequeno de Excluir e de Inativar, só com o título (a ação e o nome) e os botões, a ação à esquerda e o Cancelar ao lado.
 */

/** Os nomes aprovados (F4): Excluir (saem Apagar e Remover) e Inativar (saem Desativar e Arquivar). */
export type AcaoDeExclusao = 'Excluir' | 'Inativar';

/** "Inativar a transportadora Rodoviária Norte Cargas?" — `objeto` traz o artigo ("a transportadora", "o usuário"). */
export function tituloDaConfirmacao(acao: AcaoDeExclusao, objeto: string, nome: string): string {
  return [acao, objeto.trim(), nome.trim()].filter(Boolean).join(' ') + '?';
}

/** Texto do botão da ação, com o andamento enquanto a tela espera a API. */
export function rotuloDaConfirmacao(acao: AcaoDeExclusao, executando = false): string {
  if (!executando) return acao;
  return acao === 'Excluir' ? 'Excluindo…' : 'Inativando…';
}
