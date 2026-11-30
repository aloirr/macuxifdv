/**
 * Cadastro de filiais no BKO (RN-CORE-39; T-0159; padrão de cadastro T-0213): funções puras da lista (ações da linha), da janela
 * (rascunho, erros, corpo da API) e da URL (`?editar=<id>`, `?novo=1`). Sem React e sem rede; a API revalida e audita.
 */
import { cepValido } from '@macuxi/comum/endereco';
import { cnpjValido } from '@macuxi/comum/documento';
import { textoDeSalvo } from '@macuxi/ui/web';
import { CAMPOS_FISCAIS_FILIAL, type FilialListaItem } from '../../contracts';

/** F7: o aviso depois de salvar. */
export const TEXTO_FILIAL_SALVA = textoDeSalvo('Filial', 'f');

export interface FilialRascunho {
  id: string;
  existente: boolean;
  codigo: string;
  nome: string;
  cidade: string;
  uf: string;
  cnpj: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cep: string;
  telefone: string;
  ativo: boolean;
  /** Filial com chave do ERP: código e nome só leitura (o ERP manda). */
  doErp: boolean;
}

export type CampoDaFilial = 'codigo' | 'nome' | 'cidade' | 'uf' | 'cnpj' | 'logradouro' | 'numero' | 'complemento' | 'bairro' | 'cep' | 'telefone';

export const rascunhoVazio = (id: string): FilialRascunho => ({
  id,
  existente: false,
  codigo: '',
  nome: '',
  cidade: '',
  uf: '',
  cnpj: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  cep: '',
  telefone: '',
  ativo: true,
  doErp: false,
});

export const rascunhoDaFilial = (f: FilialListaItem): FilialRascunho => ({
  id: f.id,
  existente: true,
  codigo: f.codigo,
  nome: f.nome,
  cidade: f.cidade ?? '',
  uf: f.uf ?? '',
  cnpj: f.cnpj ?? '',
  logradouro: f.logradouro ?? '',
  numero: f.numero ?? '',
  complemento: f.complemento ?? '',
  bairro: f.bairro ?? '',
  cep: f.cep ?? '',
  telefone: f.telefone ?? '',
  ativo: f.ativo,
  doErp: Boolean(f.external_id),
});

/** Corpo do `POST /core/filiais` (com o `id` do aparelho) ou do `PUT /core/filiais/:id` (com a situação atual, sem `padrao`). */
export function corpoDaFilial(r: FilialRascunho) {
  const fiscais = Object.fromEntries(CAMPOS_FISCAIS_FILIAL.map((k) => [k, r[k]]));
  const base = { codigo: r.codigo, nome: r.nome, cidade: r.cidade, uf: r.uf, ...fiscais };
  return r.existente ? { ...base, ativo: r.ativo } : { id: r.id, ...base };
}

/** O que falta para salvar (RN-CORE-39, T-0159: CNPJ válido e endereço completo; complemento e telefone são opcionais). */
export function errosDaFilial(r: FilialRascunho): Partial<Record<CampoDaFilial, string>> {
  const e: Partial<Record<CampoDaFilial, string>> = {};
  if (!r.codigo.trim()) e.codigo = 'Informe o código.';
  if (!r.nome.trim()) e.nome = 'Informe o nome.';
  if (!r.cidade.trim()) e.cidade = 'Informe a cidade.';
  if (r.uf.length !== 2) e.uf = 'Escolha a UF.';
  if (!r.cnpj.trim()) e.cnpj = 'Informe o CNPJ.';
  else if (!cnpjValido(r.cnpj)) e.cnpj = 'CNPJ inválido. Confira os 14 dígitos.';
  if (!r.logradouro.trim()) e.logradouro = 'Informe o logradouro.';
  if (!r.numero.trim()) e.numero = 'Informe o número.';
  if (!r.bairro.trim()) e.bairro = 'Informe o bairro.';
  if (!r.cep.trim()) e.cep = 'Informe o CEP.';
  else if (!cepValido(r.cep)) e.cep = 'CEP inválido. Informe os 8 dígitos.';
  return e;
}

/** Depois de tentar salvar, todos os erros; antes, só o CNPJ e o CEP já digitados e errados. */
export function errosVisiveisDaFilial(r: FilialRascunho, tentou: boolean): Partial<Record<CampoDaFilial, string>> {
  const todos = errosDaFilial(r);
  if (tentou) return todos;
  const digitado: Partial<Record<CampoDaFilial, string>> = {};
  if (r.cnpj.trim() && todos.cnpj) digitado.cnpj = todos.cnpj;
  if (r.cep.trim() && todos.cep) digitado.cep = todos.cep;
  return digitado;
}

/** Há alteração não salva: o X, o Esc e o Cancelar pedem "Descartar as alterações?" (F7). */
export const filialAlterada = (atual: FilialRascunho, original: FilialRascunho): boolean => JSON.stringify(atual) !== JSON.stringify(original);

export type AcaoExtraDaFilial = 'tornar_padrao' | 'inativar' | 'excluir' | 'reativar';

/**
 * Ações da linha (F4, F10; RN-CORE-39). Sem `filial.editar`, nenhuma (o botão some). A padrão só edita; a inativa edita e reativa;
 * a ativa pode virar padrão e, sem cliente ativo (movimento), se exclui, com cliente ativo se inativa (a API recusa os dois
 * enquanto houver cliente ativo e diz para mudar os clientes de filial).
 */
export function acoesDaFilial(f: Pick<FilialListaItem, 'padrao' | 'ativo' | 'clientes_ativos'>, pode: boolean): { editar: boolean; extras: AcaoExtraDaFilial[] } {
  if (!pode) return { editar: false, extras: [] };
  if (f.padrao) return { editar: true, extras: [] };
  if (!f.ativo) return { editar: true, extras: ['reativar'] };
  return { editar: true, extras: ['tornar_padrao', f.clientes_ativos > 0 ? 'inativar' : 'excluir'] };
}

export type JanelaDaUrlDeFilial = { tipo: 'nenhuma' } | { tipo: 'editar'; id: string } | { tipo: 'novo' } | { tipo: 'aviso'; texto: string };

/** F11: `?editar=<id>` abre a edição e `?novo=1` a nova filial; id inexistente ou sem permissão: sem janela e um aviso curto. */
export function janelaDaFilialNaUrl(q: { editar: string | null; novo: string | null }, filiais: readonly Pick<FilialListaItem, 'id'>[], pode: boolean): JanelaDaUrlDeFilial {
  if (!q.editar && q.novo !== '1') return { tipo: 'nenhuma' };
  if (!pode) return { tipo: 'aviso', texto: 'Você não tem permissão para editar filiais.' };
  if (q.editar) return filiais.some((f) => f.id === q.editar) ? { tipo: 'editar', id: q.editar } : { tipo: 'aviso', texto: 'Filial não encontrada.' };
  return { tipo: 'novo' };
}

const semAcento = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Busca da lista (F2): código, nome, cidade ou CNPJ (com ou sem máscara), sem distinguir caixa nem acento. */
export function filtrarFiliais<T extends Pick<FilialListaItem, 'codigo' | 'nome' | 'cidade' | 'cnpj'>>(itens: readonly T[], busca: string): T[] {
  const q = semAcento(busca.trim());
  if (!q) return [...itens];
  // Só busca no CNPJ quando o termo é número (com ou sem máscara): "bv01" não pode casar com o 01 do CNPJ.
  const digitos = /^[\d./\-\s]+$/.test(q) ? q.replace(/\D/g, '') : '';
  return itens.filter((f) => semAcento(`${f.codigo} ${f.nome} ${f.cidade ?? ''}`).includes(q) || (digitos !== '' && (f.cnpj ?? '').includes(digitos)));
}
