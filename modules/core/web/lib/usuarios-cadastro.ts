/**
 * Padrão de cadastro do BKO na tela "Usuários" (T-0213; docs/design/componentes.md §5.7; RF-CORE-02): regras puras da lista e da janela.
 * Sem React e sem rede. Quais ações a linha mostra, qual janela a URL pede, quais abas existem, em que aba cai um erro e quando há
 * alteração a descartar. A API revalida tudo; a permissão aqui só esconde o botão.
 */
import type { ItemAba } from '@macuxi/ui/web';
import type { UsuarioItem } from '../../contracts';
import { acaoDeSenha, type FormularioUsuario, type SeloDoUsuario } from './usuarios';

// ---------- ações da linha ----------

export interface PermissoesDaLinha {
  /** `usuario.editar` */
  editar: boolean;
  /** `usuario.desbloquear` */
  desbloquear: boolean;
  /** `senha.redefinir` */
  senha: boolean;
  /** `usuario.desativar` (a chave do motor não mudou; a ação se chama Inativar) */
  desativar: boolean;
  /** `carteira.editar`: abre o "Transferir carteira" (RN-CORE-86; quem pode mover cada carteira é da API, RN-CORE-90). */
  carteira?: boolean;
}

export type AcaoExtraDaLinha = 'transferir' | 'desbloquear' | 'senha' | 'inativar' | 'reativar';

/**
 * O que a linha oferece (F4, F10): "Editar" sempre à parte; as outras, em ordem, no "Ações ▾" (ou escrita, se for uma só):
 * Transferir carteira (T-0214), Redefinir senha ou Enviar acesso (RN-CORE-34: nunca para admin nem provisório do ERP, nem para inativo, nem sem acesso), Desbloquear (só com bloqueio),
 * e por último Inativar (perigo) ou Reativar. Cada ação some sem a permissão.
 */
export function acoesDaLinha(u: Pick<UsuarioItem, 'perfil' | 'ativo' | 'sem_senha' | 'perfis' | 'email'> & { cargo?: UsuarioItem['cargo']; acessa_sistema?: boolean }, selo: Pick<SeloDoUsuario, 'bloqueado'> | null, pode: PermissoesDaLinha): { editar: boolean; extras: AcaoExtraDaLinha[] } {
  const extras: AcaoExtraDaLinha[] = [];
  // spec T-0214 §5: Transferir carteira primeiro (só Vendedor e Promotor); Redefinir senha só com acesso
  if (pode.carteira && u.ativo && (u.cargo === 'vendedor' || u.cargo === 'promotor')) extras.push('transferir');
  if (pode.senha && u.acessa_sistema !== false && acaoDeSenha(u)) extras.push('senha');
  if (pode.desbloquear && selo?.bloqueado) extras.push('desbloquear');
  if (pode.desativar) extras.push(u.ativo ? 'inativar' : 'reativar');
  return { editar: pode.editar, extras };
}

// ---------- rotas da janela ----------

export type AlvoDaJanela = { tipo: 'nenhum' } | { tipo: 'novo' } | { tipo: 'editar'; id: string } | { tipo: 'sem_permissao' };

export const TEXTO_USUARIO_NAO_ENCONTRADO = 'Usuário não encontrado. Confira a lista.';
export const TEXTO_SEM_PERMISSAO_NA_JANELA = 'Você não tem permissão para esta ação.';

/** `?editar=<id>` abre a edição e `?novo=1` o cadastro (sem Duplicar: o usuário é único). Sem a permissão da chave, nenhuma janela. */
export function alvoDaJanela(params: { editar: string | null; novo: string | null }, pode: { criar: boolean; editar: boolean }): AlvoDaJanela {
  if (params.editar) return pode.editar ? { tipo: 'editar', id: params.editar } : { tipo: 'sem_permissao' };
  if (params.novo === '1') return pode.criar ? { tipo: 'novo' } : { tipo: 'sem_permissao' };
  return { tipo: 'nenhum' };
}

/** Troca só `editar` e `novo` na query atual (os filtros ficam); `null` remove. */
export function queryDaJanela(atual: string, patch: { editar?: string | null; novo?: string | null }): string {
  const q = new URLSearchParams(atual);
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined || v === '') q.delete(k);
    else q.set(k, v);
  }
  return q.toString();
}

// ---------- abas ----------

export type AbaDoUsuario = 'dados' | 'equipe' | 'endereco' | 'modulos' | 'carteira';

/**
 * Dados · Equipe e expediente · Endereço (só para perfil com casa, RN-CORE-75) · Módulos (só com "Acessa o sistema: Sim" e para quem lê
 * as licenças, RN-CORE-85) · Carteira (só Vendedor e Promotor já salvos, T-0214).
 */
export function abasDoUsuario(tem: { endereco: boolean; modulos: boolean; carteira?: boolean }): ItemAba<AbaDoUsuario>[] {
  return [
    { id: 'dados', rotulo: 'Dados', testid: 'usuarios.aba-dados' },
    { id: 'equipe', rotulo: 'Equipe e expediente', testid: 'usuarios.aba-equipe' },
    ...(tem.endereco ? [{ id: 'endereco' as const, rotulo: 'Endereço', testid: 'usuarios.aba-endereco' }] : []),
    ...(tem.modulos ? [{ id: 'modulos' as const, rotulo: 'Módulos', testid: 'usuarios.aba-modulos' }] : []),
    ...(tem.carteira ? [{ id: 'carteira' as const, rotulo: 'Carteira', testid: 'usuarios.aba-carteira' }] : []),
  ];
}

/** A aba ativa só vale se ainda existe (trocar o perfil pode tirar o Endereço); senão, Dados. */
export const abaValida = (aba: AbaDoUsuario, abas: ReadonlyArray<ItemAba<AbaDoUsuario>>): AbaDoUsuario => (abas.some((a) => a.id === aba) ? aba : 'dados');

const CAMPOS_DA_EQUIPE = new Set(['superior_id', 'equipe_nome', 'almoco_inicio', 'almoco_fim', 'filiais_venda']);

/** Em que aba está o campo do erro (para a janela abrir nela quando o Salvar falha). */
export const abaDoCampo = (campo: string): AbaDoUsuario => (CAMPOS_DA_EQUIPE.has(campo) ? 'equipe' : 'dados');

// ---------- alteração a descartar ----------

export interface EstadoDoFormulario {
  form: FormularioUsuario;
  /** Módulos desmarcados (exceções do usuário, RN-CORE-01). */
  desmarcados: ReadonlySet<string>;
  /** A pessoa mexeu no endereço (a seção cuida dos próprios campos). */
  enderecoMexeu?: boolean;
}

const mesmoValor = (a: unknown, b: unknown): boolean => (Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, i) => x === b[i]) : a === b);

/** O formulário aberto difere do que foi carregado? Só então X, Esc e Cancelar pedem "Descartar as alterações?". */
export function formularioAlterado(inicial: EstadoDoFormulario, atual: EstadoDoFormulario): boolean {
  if (atual.enderecoMexeu) return true;
  const campos = new Set([...Object.keys(inicial.form), ...Object.keys(atual.form)]) as Set<keyof FormularioUsuario>;
  for (const c of campos) if (!mesmoValor(inicial.form[c], atual.form[c])) return true;
  if (inicial.desmarcados.size !== atual.desmarcados.size) return true;
  for (const m of atual.desmarcados) if (!inicial.desmarcados.has(m)) return true;
  return false;
}

/** Aba que a janela mostra quando o Salvar falha: a atual, se já tem erro; senão a primeira aba (na ordem) com erro. */
export function abaDoPrimeiroErro(abas: ReadonlyArray<ItemAba<AbaDoUsuario>>, comErro: ReadonlySet<AbaDoUsuario>, atual: AbaDoUsuario): AbaDoUsuario {
  if (comErro.has(atual)) return atual;
  return abas.find((a) => comErro.has(a.id))?.id ?? atual;
}
