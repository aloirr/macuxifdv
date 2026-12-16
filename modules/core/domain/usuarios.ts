/**
 * Usuários no BKO (RF-CORE-02, RF-CORE-01): regras puras da gestão de usuários pelo admin. A API revalida tudo.
 * - quem cria, edita, desativa e redefine senha é decidido pelo motor de permissões (ADR 0033: `usuario.criar|editar|desativar`,
 *   `senha.redefinir`; fábrica = só o admin), nunca por nome de perfil; supervisor/gerente leem a lista recortada
 *   pelo escopo (RN-CORE-04), reutilizando o conjunto de `usuariosVisiveis`;
 * - usuário nunca é apagado: desativar (`ativo = false`) corta o acesso na próxima requisição;
 * - toda alteração é auditada (RN-AUD-01) sem dado pessoal em claro e sem senha/hash.
 */
import { ehEmail } from '@macuxi/comum/email';
import {
  PERFIS,
  perfilDeFabrica,
  pode,
  validarAcessoDoTenant,
  type DefinicaoChave,
  type EstadoAcessoTenant,
  type MatrizFabrica,
  type Perfil,
  type PerfilDaRequisicao,
  type ViolacaoLimite,
} from '@macuxi/platform-sdk';
import { SUFIXO_EMAIL_PROVISORIO } from '../contracts/usuarios';
import { podeVer } from './matriz';
import { faltasNaSenha, mensagemDaSenha } from './senha';

/** RD-0017: a frase ÚNICA de "usuário sem perfil" (RN-CORE-01); a API, o formulário do BKO e o seletor usam esta. */
export const ERRO_SEM_PERFIL = 'Escolha pelo menos um perfil.';
export const podeVerUsuarios = (perfil: Perfil): boolean => podeVer(perfil, 'usuario.ver');

/** E-mail comparado sem diferenciar maiúsculas nem espaços nas pontas (a mesma forma do índice único global). */
export const normalizarEmail = (email: string): string => email.trim().toLowerCase();

/** Mesmo formato da constraint `usuario_email_formato`. */
export const NOME_USUARIO_MAX = 200;
export const EXTERNAL_ID_MAX = 100;

export interface ErroDeCampo {
  campo: string;
  mensagem: string;
}

/**
 * RN-CORE-85: o e-mail do cadastro novo. Com acesso ao sistema o e-mail real é obrigatório; sem acesso ele é opcional e, se faltar,
 * o cadastro grava o e-mail técnico `fdv-<id>@sem-email.invalid` (o mesmo "provisório" do ERP, RN-CORE-58). Ligar o acesso depois
 * continua exigindo e-mail real (`podeLigarAcesso`).
 */
export function emailDoCadastro(d: { email: string | undefined; acessa_sistema: boolean | undefined; id: string }): { email: string; provisorio: boolean; erro: string | null } {
  const informado = normalizarEmail(d.email ?? '');
  const acessa = d.acessa_sistema ?? true;
  if (informado === '') {
    if (acessa) return { email: '', provisorio: false, erro: 'Informe o e-mail do usuário, como nome@empresa.com.br.' };
    return { email: `fdv-${d.id.replace(/-/g, '')}${SUFIXO_EMAIL_PROVISORIO}`, provisorio: true, erro: null };
  }
  if (!ehEmail(informado)) return { email: informado, provisorio: false, erro: 'Informe um e-mail válido, como nome@empresa.com.br.' };
  return { email: informado, provisorio: false, erro: null };
}

export interface DadosBasicosDeUsuario {
  nome: string;
  email: string;
  perfil: string;
  external_id: string | null;
}

export function validarDadosDeUsuario(d: DadosBasicosDeUsuario): ErroDeCampo[] {
  const erros: ErroDeCampo[] = [];
  const nome = d.nome.trim();
  if (nome.length === 0) erros.push({ campo: 'nome', mensagem: 'Informe o nome do usuário.' });
  else if (nome.length > NOME_USUARIO_MAX) erros.push({ campo: 'nome', mensagem: `O nome pode ter até ${NOME_USUARIO_MAX} caracteres.` });
  const email = normalizarEmail(d.email);
  if (!ehEmail(email)) erros.push({ campo: 'email', mensagem: 'Informe um e-mail válido, como nome@empresa.com.br.' });
  if (!(PERFIS as readonly string[]).includes(d.perfil)) erros.push({ campo: 'perfil', mensagem: 'Escolha um perfil da lista.' });
  if (d.external_id !== null && (d.external_id.trim().length === 0 || d.external_id.trim().length > EXTERNAL_ID_MAX)) {
    erros.push({ campo: 'external_id', mensagem: `O código do ERP deve ter de 1 a ${EXTERNAL_ID_MAX} caracteres; deixe vazio se não houver.` });
  }
  return erros;
}

/**
 * Política da senha definida pelo admin (RN-CORE-32 + não ser o e-mail). Devolve a mensagem de erro ou `null` se a senha serve.
 */
export function validarSenhaInicial(senha: string, email: string): string | null {
  const faltas = faltasNaSenha(senha);
  if (faltas.length > 0) return mensagemDaSenha(faltas, senha);
  if (senha.toLowerCase() === normalizarEmail(email)) return 'A senha não pode ser igual ao e-mail.';
  return null;
}

export type CodigoAlteracaoRecusada = 'USUARIO_SEM_PERMISSAO' | 'USUARIO_AUTODESATIVACAO' | 'USUARIO_AUTORREBAIXA' | 'ULTIMO_ADMIN' | ViolacaoLimite['codigo'];

export interface UsuarioDoEstado {
  id: string;
  perfil: Perfil;
  ativo: boolean;
}

export interface EntradaAlteracaoUsuario {
  /** Quem altera: o id e os perfis resolvidos da requisição (`ctx.usuario.perfis`). */
  ator: { id: string; perfis: readonly PerfilDaRequisicao[] };
  /** `perfis` = o perfil real do alvo; sem ele vale só o principal, no padrão de fábrica. */
  alvo: UsuarioDoEstado & { perfis?: readonly { codigo: string; base: Perfil }[] };
  /** `perfis` = códigos dos perfis depois da alteração (omitido = os de hoje; ou só o principal novo, se ele mudou). */
  depois: { perfil: Perfil; ativo: boolean; perfis?: readonly string[] };
  /**
   * Usuários do tenant ANTES da alteração (RN-CORE-35: o último admin e a autogestão olham o conjunto). Precisam incluir todos os
   * admins ativos, o ator e o alvo; os demais não mudam o resultado.
   */
  usuarios: readonly UsuarioDoEstado[];
  /**
   * Estado real do tenant ANTES da alteração (perfis personalizados, sobreposições e perfis de cada usuário; `carregar` da API).
   * Presente: os limites (último admin, autogestão) são avaliados nele; ausente: padrão de fábrica a partir de `usuarios`.
   */
  estado?: EstadoAcessoTenant;
  matriz: MatrizFabrica;
  catalogo?: readonly DefinicaoChave[];
}

const MENSAGENS: Record<'USUARIO_SEM_PERMISSAO' | 'USUARIO_AUTODESATIVACAO', string> = {
  USUARIO_SEM_PERMISSAO: 'Seu perfil não pode alterar usuários. Peça a quem administra a sua empresa.',
  USUARIO_AUTODESATIVACAO: 'Você não pode desativar o seu próprio usuário. Peça a outro administrador.',
};
const CODIGO_DA_VIOLACAO: Partial<Record<ViolacaoLimite['codigo'], CodigoAlteracaoRecusada>> = { AUTOGESTAO: 'USUARIO_AUTORREBAIXA' };
export const mensagemDaRecusa = (c: 'USUARIO_SEM_PERMISSAO' | 'USUARIO_AUTODESATIVACAO'): string => MENSAGENS[c];

const refDoUsuario = (perfil: Perfil) => ({ codigo: perfil, base: perfil });

/**
 * Guarda da alteração de um usuário: a chave do motor (`usuario.desativar` ao desativar, `usuario.editar` no resto; nunca o próprio
 * ao desativar), e os limites do tenant por `validarAcessoDoTenant` (RN-CORE-01/33/35: último admin com a gestão do acesso, autogestão,
 * usuário sem perfil). Recusa 422 com `codigo` estável para a tela e `regra` da RN que explica.
 */
export function avaliarAlteracaoDeUsuario(
  e: EntradaAlteracaoUsuario,
): { ok: true } | { ok: false; codigo: CodigoAlteracaoRecusada; regra: string; mensagem: string } {
  const sem = (codigo: 'USUARIO_SEM_PERMISSAO' | 'USUARIO_AUTODESATIVACAO') => ({ ok: false as const, codigo, regra: 'RN-CORE-35', mensagem: MENSAGENS[codigo] });
  const proprio = e.ator.id === e.alvo.id;
  const desativando = e.alvo.ativo && !e.depois.ativo;
  const chave = desativando ? 'usuario.desativar' : 'usuario.editar';
  if (!pode(e.ator.perfis, chave)) return sem('USUARIO_SEM_PERMISSAO');
  if (proprio && desativando) return sem('USUARIO_AUTODESATIVACAO');
  const refsDoAlvo = e.alvo.perfis && e.alvo.perfis.length > 0 ? e.alvo.perfis : [refDoUsuario(e.alvo.perfil)];
  if (!pode(e.ator.perfis, chave, { proprio, perfis: refsDoAlvo })) return sem('USUARIO_SEM_PERMISSAO');
  if (e.estado) {
    const atuais = e.estado.usuarios.find((u) => u.id === e.alvo.id)?.perfis ?? [];
    const codigosDepois = e.depois.perfis ?? (e.depois.perfil !== e.alvo.perfil || atuais.length === 0 ? [e.depois.perfil] : atuais);
    const depoisReal = { perfis: e.estado.perfis, usuarios: e.estado.usuarios.map((u) => (u.id === e.alvo.id ? { ...u, ativo: e.depois.ativo, perfis: codigosDepois } : u)) };
    const vr = validarAcessoDoTenant({ antes: e.estado, depois: depoisReal, atorId: e.ator.id, matriz: e.matriz, catalogo: e.catalogo })[0];
    if (vr) return { ok: false, codigo: CODIGO_DA_VIOLACAO[vr.codigo] ?? vr.codigo, regra: vr.regra, mensagem: vr.mensagem };
    return { ok: true };
  }
  const paraEstado = (us: readonly UsuarioDoEstado[]) => ({
    perfis: PERFIS.map(perfilDeFabrica),
    usuarios: us.map((u) => ({ id: u.id, ativo: u.ativo, perfis: [u.perfil] })),
  });
  const antes = paraEstado(e.usuarios);
  const depois = paraEstado(e.usuarios.map((u) => (u.id === e.alvo.id ? { ...u, perfil: e.depois.perfil, ativo: e.depois.ativo } : u)));
  const v = validarAcessoDoTenant({ antes, depois, atorId: e.ator.id, matriz: e.matriz, catalogo: e.catalogo })[0];
  if (v) return { ok: false, codigo: CODIGO_DA_VIOLACAO[v.codigo] ?? v.codigo, regra: v.regra, mensagem: v.mensagem };
  return { ok: true };
}

/** RN-CORE-04: recorta a lista pelo conjunto de usuários visíveis (`usuariosVisiveis`); `'tenant'` = sem recorte. */
export function recortarUsuarios<T extends { id: string }>(itens: readonly T[], visiveis: ReadonlySet<string> | 'tenant'): T[] {
  if (visiveis === 'tenant') return [...itens];
  return itens.filter((i) => visiveis.has(i.id));
}

export interface UsuarioAuditavel {
  nome: string;
  nome_curto: string | null;
  email: string;
  perfil: string;
  equipe_id: string | null;
  ativo: boolean;
  external_id: string | null;
  /** RN-VEN-11a (T-0168): opcionais; ausente nos dois lados = sem diferença. */
  desconto_limita_item?: boolean;
  desconto_limita_pedido?: boolean;
  desconto_maximo_pedido_permil?: number | null;
  /** T-0180 (D5): horário de almoço próprio; nulo = padrão da empresa. */
  almoco_inicio_min?: number | null;
  almoco_fim_min?: number | null;
  /** 0149 (LGPD): campos pessoais — entram apenas em `campos_alterados`, nunca o valor em claro. */
  data_nascimento?: string | null;
  email_recuperacao?: string | null;
}

/** Campos pessoais: a auditoria diz que mudaram, mas não guarda o valor (nome, nome curto, e-mail, data de nascimento, e-mail de recuperação). */
const PESSOAIS = ['nome', 'nome_curto', 'email', 'data_nascimento', 'email_recuperacao'] as const;
const NAO_PESSOAIS = ['perfil', 'equipe_id', 'ativo', 'external_id', 'desconto_limita_item', 'desconto_limita_pedido', 'desconto_maximo_pedido_permil', 'almoco_inicio_min', 'almoco_fim_min'] as const;

/** RN-AUD-01: antes/depois só do que mudou. Valores só dos campos não pessoais; senha e hash nunca entram. */
export function diffAuditavelDeUsuario(antes: UsuarioAuditavel, depois: UsuarioAuditavel): { campos_alterados: string[]; antes: Record<string, unknown>; depois: Record<string, unknown> } {
  const a: Record<string, unknown> = {};
  const d: Record<string, unknown> = {};
  const campos: string[] = [];
  for (const c of PESSOAIS) if ((antes[c] ?? null) !== (depois[c] ?? null)) campos.push(c);
  for (const c of NAO_PESSOAIS) {
    if (antes[c] === depois[c]) continue;
    campos.push(c);
    a[c] = antes[c];
    d[c] = depois[c];
  }
  return { campos_alterados: campos, antes: a, depois: d };
}
