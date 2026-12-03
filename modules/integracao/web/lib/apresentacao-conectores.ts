import { formatInt, type BadgeTone } from '@macuxi/ui/web';
import type { ConectorDetalhe, Entidade } from '../../contracts';

/** Nome de cada base do Hub, como a aba Integração do portal mostra nas Bases de um Conector e de uma credencial de API. */
export const NOME_DA_BASE: Record<Entidade, string> = {
  vendedor: 'Vendedores do ERP',
  catalogo_no: 'Árvore do catálogo',
  forma_pagamento: 'Formas de pagamento',
  prazo_pagamento: 'Prazos de pagamento',
  filial: 'Filiais',
  produto: 'Produtos',
  produto_unidade: 'Unidades',
  preco: 'Tabelas de preço',
  tabela_escalonada: 'Tabela escalonada',
  estoque: 'Estoque',
  cliente: 'Clientes',
  cliente_endereco: 'Endereços',
  transportadora: 'Transportadoras',
  rota: 'Rotas e carteira',
  titulo: 'Títulos',
  nota: 'Notas e histórico',
};

/** Saúde do Conector (`avaliarSaudeConector` da API): rótulo e tom do selo. */
export const SAUDE_DO_CONECTOR: Readonly<Record<ConectorDetalhe['saude'], { rotulo: string; tom: BadgeTone }>> = Object.freeze({
  ok: { rotulo: 'Em dia', tom: 'success' },
  atrasado: { rotulo: 'Atrasado', tom: 'warning' },
  sem_sinal: { rotulo: 'Sem sinal', tom: 'danger' },
  parado_por_versao: { rotulo: 'Parado pela versão', tom: 'danger' },
  nunca_conectou: { rotulo: 'Nunca conectou', tom: 'neutral' },
  desativado: { rotulo: 'Desativado', tom: 'neutral' },
});

export type AcaoConector = 'chave' | 'desativar';

/** Selo único de situação: credencial de API (`nuvem`) usa Ativo/Desativado; Conector usa a saúde. */
export function situacaoDoConector(c: Pick<ConectorDetalhe, 'tipo' | 'ativo' | 'saude'>): { rotulo: string; tom: BadgeTone } {
  if (c.tipo === 'nuvem') return c.ativo ? { rotulo: 'Ativo', tom: 'success' } : { rotulo: 'Desativado', tom: 'neutral' };
  return SAUDE_DO_CONECTOR[c.ativo ? c.saude : 'desativado'];
}

/** Fila do Conector no último sinal: "2 lotes · 380 linhas", "Vazia" ou "—" (sem sinal). */
export function textoFila(sinal: ConectorDetalhe['sinal']): string {
  if (!sinal) return '—';
  const lotes = sinal.fila.reduce((a, f) => a + f.lotes, 0);
  const linhas = sinal.fila.reduce((a, f) => a + f.linhas, 0);
  if (lotes === 0) return 'Vazia';
  return `${formatInt(lotes)} ${lotes === 1 ? 'lote' : 'lotes'} · ${formatInt(linhas)} ${linhas === 1 ? 'linha' : 'linhas'}`;
}
