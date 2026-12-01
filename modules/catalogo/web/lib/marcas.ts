/**
 * BKO Marcas concorrentes (T-0113, RN-CAT-13, ADR 0034): funções puras da tela — filtros na URL, CSV e texto da confirmação.
 * A regra do nome e da confirmação é do domain; a API revalida.
 */
import { BOM_CSV, celulaCsvCompacta } from '@macuxi/comum/csv';
import type { MarcaListaSaida } from '../../contracts';
import { LIMITE_NOME_MARCA } from '../../domain/marcas-cadastro';

export type SituacaoMarcas = 'ativas' | 'inativas' | 'todas';
export interface FiltrosMarcas {
  situacao: SituacaoMarcas;
  q: string;
}
const SITUACOES: readonly SituacaoMarcas[] = ['ativas', 'inativas', 'todas'];

/** Filtros sem nada ligado (revisão do BKO §P4): a lista abre só com as marcas ativas. */
export const FILTROS_MARCAS_PADRAO: FiltrosMarcas = { situacao: 'ativas', q: '' };

/** "Limpar filtros" só aparece com filtro ligado: situação diferente de ativas ou busca com texto. */
export function filtrosMarcasLigados(f: FiltrosMarcas): boolean {
  return f.situacao !== FILTROS_MARCAS_PADRAO.situacao || f.q.trim() !== '';
}

export function lerFiltrosMarcas(busca: string): FiltrosMarcas {
  const p = new URLSearchParams(busca);
  const s = p.get('situacao') as SituacaoMarcas | null;
  return { situacao: s && SITUACOES.includes(s) ? s : 'ativas', q: p.get('q') ?? '' };
}

export function buscaDosFiltrosMarcas(f: FiltrosMarcas): string {
  const p = new URLSearchParams();
  if (f.situacao !== 'ativas') p.set('situacao', f.situacao);
  if (f.q.trim()) p.set('q', f.q.trim());
  const t = p.toString();
  return t ? `?${t}` : '';
}

/** CSV da lista (padrão do Excel brasileiro: `;`, CRLF e BOM). */
export function marcasParaCsv(marcas: MarcaListaSaida['marcas']): string {
  const linhas: (string | number)[][] = [['Marca', 'Situação', 'Referências', 'Código no ERP'], ...marcas.map((m) => [m.nome, m.ativo ? 'Ativa' : 'Inativa', m.referencias, m.external_id ?? ''])];
  return BOM_CSV + linhas.map((r) => r.map(celulaCsvCompacta).join(';')).join('\r\n') + '\r\n';
}

/** Formulário da janela de Marcas. */
export interface FormMarca {
  id: string | null;
  nome: string;
  external_id: string;
}
export const FORM_MARCA_VAZIO: FormMarca = { id: null, nome: '', external_id: '' };

type MarcaDaLinha = MarcaListaSaida['marcas'][number];

export function formDaMarca(m: Pick<MarcaDaLinha, 'id' | 'nome' | 'external_id'>): FormMarca {
  return { id: m.id, nome: m.nome, external_id: m.external_id ?? '' };
}

/** Nome sugerido da cópia: "Anauá (cópia)"; o nome é abreviado para a cópia caber nos 120 caracteres (RN-CAT-13). */
export function nomeDaCopiaMarca(nome: string): string {
  const sufixo = ' (cópia)';
  return `${nome.trim().slice(0, LIMITE_NOME_MARCA - sufixo.length).trimEnd()}${sufixo}`;
}

/**
 * Duplicar (T-0213, F3): copia o nome (com "(cópia)", porque o nome é único no tenant, RN-CAT-13) e zera o código no ERP e o id
 * (a marca nova nasce no FDV, sem vínculo com o ERP). Salvar cria uma marca nova.
 */
export function rascunhoDeDuplicarMarca(origem: Pick<MarcaDaLinha, 'nome'>): FormMarca {
  return { id: null, nome: nomeDaCopiaMarca(origem.nome), external_id: '' };
}

/** Há alteração não salva: fechar a janela pede "Descartar as alterações?". */
export function formMarcaAlterado(inicial: FormMarca, atual: FormMarca): boolean {
  return inicial.nome !== atual.nome || inicial.external_id !== atual.external_id;
}

export type AcaoDaMarca = 'editar' | 'duplicar' | 'inativar' | 'reativar';

/**
 * Ações da linha de Marcas (T-0213, F4): Editar na coluna principal; as extras, nesta ordem, Duplicar e Inativar (ou Reativar na
 * inativa). Marca não se apaga (RN-CAT-13: só inativa e reativa), então não há Excluir. Sem `marca.gerenciar`, nenhuma ação.
 */
export function acoesDaMarca(m: { ativo: boolean }, podeGerenciar: boolean): { principal: AcaoDaMarca | null; extras: AcaoDaMarca[] } {
  if (!podeGerenciar) return { principal: null, extras: [] };
  return { principal: 'editar', extras: ['duplicar', m.ativo ? 'inativar' : 'reativar'] };
}
