'use client';

/**
 * Sessão do BKO: a sessão genérica do platform-sdk tipada com o usuário do shell.
 * - API real (padrão): usuário do login do Core (`SessaoWebResposta`): perfil do doc 03, empresa e fuso do tenant.
 * - Demonstração (mock-api): o papel em inglês da Fase M (`role`) é convertido para o `perfil` do doc 03.
 * Daí em diante o shell só olha `perfil` (menus, permissões por ação, acesso ao BKO — Q6).
 *
 * T-0117 (ADR 0038): o token de renovação mora no cookie httpOnly que a API grava em `/api-proxy/auth` (o rewrite do Next
 * repassa `Cookie` e `Set-Cookie`); o JavaScript do BKO nunca o vê. Login e troca de senha vão no modo cookie
 * (`sessaoWeb: true` → `X-Macuxi-CSRF: 1`) e a resposta vem sem o token de renovação; o acesso fica no `sessionStorage` da aba e só
 * o usuário vai ao `localStorage` (SDK). Sair = `encerrarSessaoWeb()` (revoga a família e apaga o cookie).
 */
import {
  EntrarRequestSchema,
  EntrarRespostaSchema,
  type EntrarResposta,
  ROTA_CONTINUAR_SESSAO,
  SessaoAtividadeSchema,
  SessaoWebRespostaSchema,
  TrocarSenhaWebRespostaSchema,
  type FakeUser,
  type LoginSenhaRequest,
  type SessaoWebResposta,
  type TrocarSenhaRequest,
  type TrocarSenhaWebResposta,
} from '@macuxi/core/contracts';
import { ehFimDeSessao, expiracoesNoRelogioLocal, perfilDaFaseM, type Perfil } from '@macuxi/platform-sdk';
import {
  api,
  apiFetch,
  ApiRequestError,
  assinarExpiracoesDaSessao,
  clearSession,
  encerrarSessaoWeb,
  expiracoesDaSessao,
  guardarExpiracoesDaSessao,
  renovarSessaoWeb,
  saveSession,
  useSession,
} from '@macuxi/platform-sdk/web';

import { CAMINHO_TROCAR_SENHA } from './ciclo-senha';
import { sairDoPortal } from './portal-api';
import { lerSessaoPortal, salvarSessaoPortal } from './portal-sessao';
import { semV1 } from './portal-rotas';
import type { PortaDaSessao, ResultadoDaSessao } from './vigia-sessao';

export interface UsuarioSessao extends Partial<Omit<FakeUser, 'id' | 'name' | 'email'>> {
  id: string;
  name: string;
  email: string;
  perfil: Perfil | null;
  /** Nome e fuso do tenant (login real; na demo vêm de `GET /me`). */
  empresa?: string;
  /** Identidade da empresa devolvida pela API no login real. Opcional nas sessões legadas e na demonstração. */
  tenant_id?: string;
  fuso?: string;
}

export function usuarioDaFaseM(u: FakeUser): UsuarioSessao & FakeUser {
  return { ...u, perfil: perfilDaFaseM(u.role) };
}

export function useSessao() {
  return useSession<UsuarioSessao>();
}

/** Demonstração (mock-api). */
export function salvarSessao(token: string, usuario: FakeUser) {
  saveSession(token, usuarioDaFaseM(usuario));
}

/** Login público único: o token anterior da aba não autentica esta requisição. */
export async function pedirEntrada(corpo: LoginSenhaRequest): Promise<EntrarResposta> {
  return EntrarRespostaSchema.parse(await api<unknown>('/auth/entrar', {
    method: 'POST', body: EntrarRequestSchema.parse(corpo), sessaoWeb: true, semToken: true,
  }));
}

/** Troca o contexto da aba apenas após uma resposta válida; o host já atualizou o cookie HttpOnly. */
export function abrirSessaoDaEntrada(entrada: EntrarResposta) {
  const portal = entrada.destino === 'plataforma' ? entrada.sessao : entrada.portal;
  if (entrada.destino === 'plataforma' && entrada.sessao.tipo !== 'super_admin') throw new Error('Sessão inválida.');
  if (entrada.destino === 'bko' && portal && (entrada.sessao.usuario.perfil !== 'admin' ||
    portal.tipo !== 'admin_cliente' || portal.empresa?.id !== entrada.sessao.tenant.id || portal.empresas.length !== 1)) {
    throw new Error('Sessão inválida.');
  }
  if (lerSessaoPortal()) void sairDoPortal();
  clearSession();
  if (entrada.destino === 'bko') salvarSessaoReal(entrada.sessao);
  if (portal) salvarSessaoPortal(portal);
}

export function encerrarPortalAuxiliar(): Promise<void> {
  return lerSessaoPortal()?.tipo === 'admin_cliente' ? sairDoPortal() : Promise.resolve();
}

/**
 * `POST /auth/senha/trocar` no modo cookie (fluxo BKO): a troca revoga as sessões antigas e a API grava o cookie da sessão nova.
 * `semToken` (troca voluntária do menu do usuário): sem o token de acesso, para o 401 da senha atual errada não encerrar a sessão.
 */
export async function pedirTrocaDeSenha(corpo: TrocarSenhaRequest, opcoes: { semToken?: boolean } = {}): Promise<SessaoWebResposta> {
  return SessaoWebRespostaSchema.parse(await api<unknown>(CAMINHO_TROCAR_SENHA, { method: 'POST', body: corpo, sessaoWeb: true, ...(opcoes.semToken ? { semToken: true } : {}) }));
}

/**
 * `POST /auth/senha/trocar` unificado (tenant BKO ou `super_admin` da plataforma, 0149): usado em "Crie sua senha" no login.
 */
export async function pedirTrocaDeSenhaUnificada(corpo: TrocarSenhaRequest, opcoes: { semToken?: boolean } = {}): Promise<TrocarSenhaWebResposta> {
  return TrocarSenhaWebRespostaSchema.parse(await api<unknown>(CAMINHO_TROCAR_SENHA, { method: 'POST', body: corpo, sessaoWeb: true, ...(opcoes.semToken ? { semToken: true } : {}) }));
}

/** O caminho legado da troca abre só o BKO. O admin precisa também do portal transitório da mesma conta; super_admin já chega pronto. */
export async function entradaAposTroca(resposta: TrocarSenhaWebResposta, senhaNova: string): Promise<EntrarResposta> {
  if ('destino' in resposta) {
    return resposta;
  }
  const sessao = resposta;
  if (sessao.usuario.perfil !== 'admin') return { destino: 'bko', sessao };
  // Uma falha ao revogar não pode disparar a emissão de outra família. A senha já mudou.
  await apiFetch('/auth/logout', { method: 'POST', body: {}, sessaoWeb: true, semToken: true });
  return pedirEntrada({ email: sessao.usuario.email, senha: senhaNova, app: 'web' });
}

/** Login real do Core: o acesso (na aba) e o usuário com a empresa. O token de renovação já está no cookie httpOnly. */
export function salvarSessaoReal(s: SessaoWebResposta) {
  const usuario: UsuarioSessao = { id: s.usuario.id, name: s.usuario.nome, email: s.usuario.email, perfil: s.usuario.perfil, tenant_id: s.tenant.id, empresa: s.tenant.nome, fuso: s.tenant.fuso };
  saveSession(s.access_token, usuario);
}

/** Sai: limpa o navegador (todas as abas) e, na API real, revoga a família do refresh e apaga o cookie (melhor esforço). */
export function encerrarSessao(): Promise<void> {
  return Promise.all([encerrarPortalAuxiliar(), encerrarSessaoWeb()]).then(() => undefined);
}

// ---------------------------------------------------------------------------------------------------------------- inatividade

/**
 * T-0211 (ADR 0079 D5): confere a sessão no servidor sem contar como uso (o refresh do cookie, que no canal web recusa com
 * `SESSAO_INATIVA`/`SESSAO_TETO` e devolve as expirações).
 */
export async function conferirSessaoBko(): Promise<ResultadoDaSessao> {
  const r = await renovarSessaoWeb();
  if (r.tipo === 'renovada') return { tipo: 'viva' };
  if (r.tipo === 'sem_conexao') return { tipo: 'sem_conexao' };
  return { tipo: 'fim', fim: r.fim ?? null };
}

/**
 * "Continuar" do aviso (ADR 0079 D5): `POST /v1/auth/continuar` com o acesso no `Authorization`; conta como uso e devolve as
 * duas expirações. O acesso de 15 min pode ter vencido sem uso: antes, a renovação pelo cookie (que não conta como uso).
 */
export async function continuarSessaoBko(): Promise<ResultadoDaSessao> {
  const conferida = await conferirSessaoBko();
  if (conferida.tipo !== 'viva') return conferida;
  try {
    const res = await apiFetch(semV1(ROTA_CONTINUAR_SESSAO), { method: 'POST', uso: true });
    const corpo = SessaoAtividadeSchema.parse(await res.json());
    guardarExpiracoesDaSessao(expiracoesNoRelogioLocal(corpo, res.headers.get('date'), Date.now()));
    return { tipo: 'viva' };
  } catch (e) {
    // o 401 já limpou a sessão no SDK; aqui só o motivo para o Entrar
    if (e instanceof ApiRequestError && e.status === 401) return { tipo: 'fim', fim: ehFimDeSessao(e.code) ? { codigo: e.code, mensagem: e.message } : null };
    return { tipo: 'sem_conexao' };
  }
}

/** Porta do vigia no BKO: as expirações do SDK; o fim limpa a sessão com o motivo e o shell leva ao Entrar. */
export const PORTA_DA_SESSAO_BKO: PortaDaSessao = {
  expiracoes: expiracoesDaSessao,
  assinar: assinarExpiracoesDaSessao,
  conferir: conferirSessaoBko,
  continuar: continuarSessaoBko,
  encerrar: (fim) => {
    void encerrarPortalAuxiliar();
    clearSession(fim ?? undefined);
  },
};

/**
 * E-mail de quem estava na sessão, só na memória da aba (nunca em storage nem em log): o Entrar o deixa preenchido quando a
 * sessão acaba por inatividade ou no teto (spec v1044-sessao-inatividade §3). Some ao recarregar a página.
 */
let emailDaSessao: string | null = null;

/** Lembra o e-mail de quem está na sessão; sem e-mail (a sessão acabou), o último lembrado fica para o Entrar. */
export function lembrarEmailDaSessao(email: string | null | undefined) {
  const e = email?.trim();
  if (e) emailDaSessao = e;
}

/** O e-mail lembrado (vale uma vez). */
export function retirarEmailDaSessao(): string | null {
  const e = emailDaSessao;
  emailDaSessao = null;
  return e;
}
