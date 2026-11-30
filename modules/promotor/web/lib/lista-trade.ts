/**
 * Regras puras da lista dos cadastros de trade (T-0213, padrão de cadastro do BKO): ações da linha (F4, F10), selo só na
 * exceção, nome e resumo de cada linha, busca e Duplicar novo (F5). Sem React: roda em Node nos testes. A proteção real é a
 * API; aqui só se decide o que mostrar. RN-PRO-01: nada de pedido aqui.
 */
import type { CadastroGravavel } from '../../contracts';
import { contagemDasEtapas, etapasDoChecklist, formDaLinha, pctBr, rotuloAlvo, rotuloVigencia, textosDoCadastro, type FormCadastro } from './cadastros';

type Linha = Record<string, unknown>;

/** Nomes de apoio (categoria e concorrente por id), para a linha mostrar o nome e não o identificador. */
export interface ApoioDaLista {
  categorias: ReadonlyMap<string, string>;
  concorrentes: ReadonlyMap<string, string>;
}

const nomeDe = (mapa: ReadonlyMap<string, string>, id: unknown) => (typeof id === 'string' ? (mapa.get(id) ?? '—') : '—');

/** Inativo = desativado (lógico, `deleted_at`) ou com `ativo: false`: um conceito só para quem usa a tela. */
export const estaInativa = (l: Linha): boolean => !!l.deleted_at || l.ativo === false;

/** Selo só na exceção (manual da marca §4.1): "Inativo" ou "Inativa"; o registro ativo fica sem selo. */
export function seloDeInativo(c: CadastroGravavel, l: Linha): string | null {
  return estaInativa(l) ? textosDoCadastro(c).selo : null;
}

/** O nome do registro na linha, no diálogo e no leitor de tela. */
export function nomeDaLinha(c: CadastroGravavel, l: Linha, apoio: ApoioDaLista): string {
  switch (c) {
    case 'meta_share':
      return nomeDe(apoio.categorias, l.categoria_gondola_id);
    case 'mix_obrigatorio':
      return String(l.produto_id ?? '—');
    default:
      return String(l.nome ?? '—');
  }
}

/** Quantas etapas e obrigatórias de um checklist: a MESMA conta da janela (`etapasDoChecklist`), uma fonte só. */
export const etapasDaLinha = (l: Linha): { total: number; obrigatorias: number } => contagemDasEtapas(etapasDoChecklist(l));

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Linha de resumo embaixo do nome (quadro estreito): o que a coluna de prioridade 1 mostraria. */
export function resumoDaLinha(c: CadastroGravavel, l: Linha, apoio: ApoioDaLista): string {
  switch (c) {
    case 'checklist_loja': {
      const { total, obrigatorias } = etapasDaLinha(l);
      return [rotuloAlvo(l), plural(total, 'etapa', 'etapas'), plural(obrigatorias, 'obrigatória', 'obrigatórias')].join(' · ');
    }
    case 'categoria_gondola':
      return `Ordem ${String(l.ordem ?? 0)}`;
    case 'meta_share':
      return [`Meta ${pctBr(l.meta_pct)}`, rotuloAlvo(l), rotuloVigencia(l)].join(' · ');
    case 'mix_obrigatorio':
      return [nomeDe(apoio.categorias, l.categoria_gondola_id), rotuloAlvo(l), rotuloVigencia(l)].filter((p) => p !== '—').join(' · ');
    case 'produto_concorrente':
      return nomeDe(apoio.concorrentes, l.concorrente_id);
  }
}

/** Texto em que a busca procura: nome, vale para, categoria e concorrente da linha. */
function textoDaBusca(c: CadastroGravavel, l: Linha, apoio: ApoioDaLista): string {
  return [nomeDaLinha(c, l, apoio), rotuloAlvo(l), nomeDe(apoio.categorias, l.categoria_gondola_id), nomeDe(apoio.concorrentes, l.concorrente_id), String(l.produto_id ?? '')].join(' ');
}
const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');

/** Busca por trecho do nome (sem acento nem caixa); vazio devolve tudo. */
export function filtrarLinhas<T extends Linha>(c: CadastroGravavel, linhas: readonly T[], termo: string, apoio: ApoioDaLista): T[] {
  const t = semAcento(termo.trim());
  if (!t) return [...linhas];
  return linhas.filter((l) => semAcento(textoDaBusca(c, l, apoio)).includes(t));
}

/* ---------- ações da linha (F4, F10) ---------- */

export type AcaoExtraDaLinha = 'duplicar' | 'inativar' | 'reativar';
export interface AcoesDaLinha {
  principal: 'editar' | null;
  /** Na ordem da tela; "Inativar" (perigo) por último. Uma só aparece escrita, duas ou mais no "Ações ▾" (F10). */
  extras: AcaoExtraDaLinha[];
}

/** F5: só Checklists e Metas de share duplicam; nos demais cadastros o registro é único. */
export const CADASTROS_QUE_DUPLICAM: readonly CadastroGravavel[] = ['checklist_loja', 'meta_share'];
export const duplica = (c: CadastroGravavel): boolean => CADASTROS_QUE_DUPLICAM.includes(c);

/**
 * Ações da linha. Sem permissão de escrita, nenhuma. Desativado (lógico) não se edita (a API recusa): só Duplicar, onde
 * existe. Com `ativo: false` (categoria e produto do concorrente): Editar · Reativar. Ativo: Editar · [Duplicar ·] Inativar.
 */
export function acoesDaLinha(c: CadastroGravavel, l: Linha, podeEscrever: boolean): AcoesDaLinha {
  if (!podeEscrever) return { principal: null, extras: [] };
  const copia: AcaoExtraDaLinha[] = duplica(c) ? ['duplicar'] : [];
  if (l.deleted_at) return { principal: null, extras: copia };
  if (l.ativo === false) return { principal: 'editar', extras: ['reativar'] };
  return { principal: 'editar', extras: [...copia, 'inativar'] };
}

/* ---------- Duplicar novo (F5) ---------- */

/** "Cópia de <nome>", dentro do limite do campo (120). */
export function nomeDaCopia(nome: string, limite = 120): string {
  return `Cópia de ${nome.trim()}`.slice(0, limite).trimEnd();
}

/**
 * F5: o formulário de um registro NOVO com os campos copiados e o que identifica ou dá vigência em branco, para a pessoa
 * preencher: Checklist = nome "Cópia de <nome>", vigência em branco, etapas copiadas com identificadores novos; Meta de
 * share = categoria e vigência em branco, meta e "Vale para" copiados. Outros cadastros não duplicam (`null`).
 */
export function formDuplicado(c: CadastroGravavel, linha: Linha, novoId: () => string): FormCadastro | null {
  if (!duplica(c)) return null;
  const base = formDaLinha(linha);
  const semVigencia = { vigencia_inicio: '', vigencia_fim: '' };
  if (c === 'checklist_loja') return { ...base, ...semVigencia, nome: nomeDaCopia(base.nome), etapas: base.etapas.map((e) => ({ ...e, id: novoId() })) };
  return { ...base, ...semVigencia, categoria_gondola_id: '' };
}
