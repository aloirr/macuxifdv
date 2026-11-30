/**
 * Tabelas de preço (Escalonada) no padrão de cadastro do BKO (T-0213; RN-VEN-23). Funções puras: as ações da linha, o
 * Duplicar, a janela que a URL pede e o "alterado" do "Descartar as alterações?". A API revalida (faixa do ERP: 409
 * `FAIXA_DO_ERP` no PUT e no DELETE).
 */
import type { FaixaCadastrada } from '../../contracts';
import { formDaFaixa, type FiltrosTabelas, type FormFaixa } from './tabelas-preco';

export interface AcaoDaFaixa {
  id: 'duplicar' | 'excluir';
  rotulo: string;
  perigo: boolean;
}

/**
 * Ações da linha (F4, F10). Faixa cadastrada aqui: Editar + Duplicar e Excluir. Faixa do ERP é só leitura (a API recusa
 * Editar e Excluir): só Duplicar, que cria uma exceção cadastrada aqui. O registro não tem movimento próprio (o pedido
 * guarda o preço no item), então Excluir não vira Inativar; "Ativa" é um campo da janela de edição.
 */
export function acoesDaFaixa(f: Pick<FaixaCadastrada, 'origem'>): { principal: 'editar' | null; extras: AcaoDaFaixa[] } {
  const duplicar: AcaoDaFaixa = { id: 'duplicar', rotulo: 'Duplicar', perigo: false };
  if (f.origem !== 'manual') return { principal: null, extras: [duplicar] };
  return { principal: 'editar', extras: [duplicar, { id: 'excluir', rotulo: 'Excluir', perigo: true }] };
}

/** Duplicar novo: os campos copiados e a quantidade mínima em branco (parte da chave da faixa). Sempre nasce ativa e cadastrada aqui. */
export function formDuplicado(f: FaixaCadastrada): FormFaixa {
  return { ...formDaFaixa(f), quantidade_minima: '', ativo: true };
}

/** Há alteração não salva: fechar a janela pede "Descartar as alterações?". */
export function formAlterado(atual: FormFaixa, inicial: FormFaixa): boolean {
  return (Object.keys(inicial) as (keyof FormFaixa)[]).some((k) => atual[k] !== inicial[k]);
}

export type JanelaDaUrl =
  | { tipo: 'nenhuma' }
  | { tipo: 'novo' }
  | { tipo: 'editar'; faixa: FaixaCadastrada }
  | { tipo: 'duplicar'; faixa: FaixaCadastrada }
  | { tipo: 'aviso'; texto: string };

export const AVISO_FAIXA_NAO_ACHADA = 'Faixa não encontrada.';
export const AVISO_FAIXA_DO_ERP = 'Faixa do ERP: alterada só no ERP.';

/**
 * Qual janela a URL pede: `?editar=<id>`, `?novo=1` e `?novo=1&de=<id>` (só na Escalonada). Com id inexistente, ou de faixa
 * do ERP no `editar`, não abre janela e devolve um aviso curto; com a lista ainda carregando, espera.
 */
export function janelaDaUrl(f: Pick<FiltrosTabelas, 'aba' | 'editar' | 'novo' | 'de'>, faixas: readonly FaixaCadastrada[], carregada: boolean): JanelaDaUrl {
  if (f.aba !== 'escalonada') return { tipo: 'nenhuma' };
  if (f.editar) {
    if (!carregada) return { tipo: 'nenhuma' };
    const faixa = faixas.find((x) => x.id === f.editar);
    if (!faixa) return { tipo: 'aviso', texto: AVISO_FAIXA_NAO_ACHADA };
    if (faixa.origem !== 'manual') return { tipo: 'aviso', texto: AVISO_FAIXA_DO_ERP };
    return { tipo: 'editar', faixa };
  }
  if (f.novo && f.de) {
    if (!carregada) return { tipo: 'nenhuma' };
    const faixa = faixas.find((x) => x.id === f.de);
    return faixa ? { tipo: 'duplicar', faixa } : { tipo: 'aviso', texto: AVISO_FAIXA_NAO_ACHADA };
  }
  return f.novo ? { tipo: 'novo' } : { tipo: 'nenhuma' };
}

export function tituloDaJanela(tipo: 'novo' | 'editar' | 'duplicar'): string {
  return tipo === 'novo' ? 'Nova faixa' : tipo === 'editar' ? 'Editar faixa' : 'Duplicar faixa';
}

/** "de 10 FD de Arroz Tipo 1", para o título do diálogo ("Excluir a faixa de 10 FD de Arroz Tipo 1?"). */
export function nomeDaFaixa(f: Pick<FaixaCadastrada, 'quantidade_minima' | 'medida' | 'nome'>): string {
  return `de ${f.quantidade_minima} ${f.medida ?? 'UN'} de ${f.nome}`;
}
