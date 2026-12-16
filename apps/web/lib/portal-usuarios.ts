/**
 * Regras puras e textos da tela Plataforma › Usuários (`/config/usuarios`, T-0161):
 * gestão dos operadores do time Macuxi (Master, Administrador e Analista), em paridade
 * com `/plataforma/acesso` do Macuxi ERP e respaldado pela migração 0137 e `/v1/plataforma/usuarios`.
 */
import {
  PERFIS_PLATAFORMA,
  PERFIS_PLATAFORMA_EDITAVEIS,
  ROTULO_PERFIL_PLATAFORMA,
  type PerfilPlataforma,
  type PerfilPlataformaEditavel,
  type SessaoAtivaPortal,
  type UsuarioPlataforma,
} from '@macuxi/platform-sdk';

import { noPortal } from './portal';

export const CAMINHO_USUARIOS = noPortal('/usuarios');

export type FiltroPerfilUsuarioPlataforma = 'todos' | PerfilPlataforma;
export type FiltroSituacaoUsuarioPlataforma = 'todas' | 'ativo' | 'inativo';

export interface PermissoesUsuariosPlataforma {
  ver: boolean;
  criar: boolean;
  editar: boolean;
  inativar: boolean;
}

export const TEXTOS_PORTAL_USUARIOS = {
  trilhaGrupo: 'Plataforma',
  trilhaPagina: 'Usuários',
  titulo: 'Usuários da plataforma',
  carregando: 'Carregando usuários da plataforma…',
  semAcesso: 'Você não tem permissão para acessar os usuários da plataforma.',
  somenteLeitura: 'Somente leitura',
  novoUsuario: 'Novo usuário',
  buscarPlaceholder: 'Buscar por nome ou e-mail',
  todosPerfis: 'Todos os perfis',
  todasSituacoes: 'Todas as situações',
  situacaoAtivo: 'Ativo',
  situacaoInativo: 'Inativo',
  permanente: 'Permanente',
  nuncaAcessou: 'Nunca acessou',
  vazio: 'Nenhum operador encontrado para os filtros informados.',
  criado: 'Operador cadastrado.',
  atualizado: 'Operador atualizado.',
  inativado: 'Operador inativado e sessões encerradas.',
  reativado: 'Operador reativado.',
  senhaRedefinida: 'Senha redefinida e sessões anteriores encerradas.',
  nadaAlterado: 'Nenhuma alteração para salvar.',
  salvar: 'Salvar',
  salvando: 'Salvando…',
  cancelar: 'Cancelar',
  confirmar: 'Confirmar',
} as const;

export const OPCOES_PERFIL_FILTRO: readonly { valor: FiltroPerfilUsuarioPlataforma; rotulo: string }[] = [
  { valor: 'todos', rotulo: TEXTOS_PORTAL_USUARIOS.todosPerfis },
  ...PERFIS_PLATAFORMA.map((p) => ({ valor: p, rotulo: ROTULO_PERFIL_PLATAFORMA[p] })),
];

/** Permissões efetivas do operador logado para o assunto `usuarios_plataforma`. */
export function permissoesUsuariosPlataforma(
  sessaoAtiva: SessaoAtivaPortal | null | undefined,
): PermissoesUsuariosPlataforma {
  if (sessaoAtiva?.tipo !== 'super_admin') {
    return { ver: false, criar: false, editar: false, inativar: false };
  }
  if (sessaoAtiva.perfil_plataforma === 'superadmin') {
    return { ver: true, criar: true, editar: true, inativar: true };
  }
  const linha = sessaoAtiva.matriz_plataforma?.usuarios_plataforma;
  if (!linha) {
    return { ver: false, criar: false, editar: false, inativar: false };
  }
  return {
    ver: Boolean(linha.ver),
    criar: Boolean(linha.criar),
    editar: Boolean(linha.editar),
    inativar: Boolean(linha.inativar),
  };
}

export function podeVerUsuariosPlataforma(sessaoAtiva: SessaoAtivaPortal | null | undefined): boolean {
  return permissoesUsuariosPlataforma(sessaoAtiva).ver;
}

/**
 * Hierarquia estrita da plataforma (paridade ERP + migração 0137/0149):
 * - nunca gere Master (`superadmin`), conta `permanente` nem a própria conta;
 * - Master gere Administrador e Analista;
 * - Administrador gere apenas Analista;
 * - Analista não gere ninguém.
 */
export function podeGerirAlvoPlataforma(
  atorId: string,
  atorPerfil: PerfilPlataforma,
  alvo: Pick<UsuarioPlataforma, 'id' | 'perfil' | 'permanente'> & { email?: string },
): boolean {
  if (alvo.id === atorId) return false;
  if (
    alvo.perfil === 'superadmin' ||
    alvo.permanente === true ||
    alvo.email?.trim().toLowerCase() === 'superadmin@macuxifdv.com.br'
  ) {
    return false;
  }
  if (atorPerfil === 'superadmin') return true;
  if (atorPerfil === 'administrador') return alvo.perfil === 'consulta_equipe';
  return false;
}

/** Perfis que o ator pode atribuir ao criar ou editar um operador. */
export function perfisDisponiveisParaAtor(atorPerfil: PerfilPlataforma): readonly PerfilPlataformaEditavel[] {
  if (atorPerfil === 'superadmin') return PERFIS_PLATAFORMA_EDITAVEIS;
  if (atorPerfil === 'administrador') return ['consulta_equipe'];
  return [];
}

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

export function filtrarUsuariosPlataforma(
  usuarios: readonly UsuarioPlataforma[],
  busca: string,
  perfil: FiltroPerfilUsuarioPlataforma,
  situacao: FiltroSituacaoUsuarioPlataforma,
): UsuarioPlataforma[] {
  const termo = normalizar(busca.trim());
  return usuarios.filter((u) => {
    if (perfil !== 'todos' && u.perfil !== perfil) return false;
    if (situacao === 'ativo' && !u.ativo) return false;
    if (situacao === 'inativo' && u.ativo) return false;
    if (!termo) return true;
    return normalizar(u.nome).includes(termo) || normalizar(u.email).includes(termo);
  });
}

export function formatarUltimoAcesso(iso: string | null): string {
  if (!iso) return TEXTOS_PORTAL_USUARIOS.nuncaAcessou;
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return TEXTOS_PORTAL_USUARIOS.nuncaAcessou;
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Manaus',
  }).format(data);
}
