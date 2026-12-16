/**
 * Acesso ao portal de implantação como regras puras (T-0093; ADR 0031; RN-CORE-31/33 e desenho docs/desenho/T-0093.md §2 a §4).
 * Entrada só com e-mail e senha (sem TOTP nem convite):
 * - 5 falhas seguidas na chave do e-mail = 15 min de bloqueio, também para e-mail que não existe (sem oráculo);
 * - precedência: senha certa de super-admin vale sobre qualquer empresa; senão, só as empresas em que a senha conferiu;
 * - token de 15 min limitado ao teto de 8 h da sessão.
 * O relógio entra por parâmetro; nada aqui lê banco, ambiente nem grava log.
 */
export const MAX_FALHAS_SUPER_ADMIN = 5;
export const BLOQUEIO_SUPER_ADMIN_MIN = 15;
export const TOKEN_PLATAFORMA_MIN = 15;
export const MAX_EMPRESAS_LOGIN = 20;

/** Conta que o banco achou para o e-mail (`sa_contas_para_login`), já com o resultado da conferência da senha. */
export interface ContaConferida {
  tipo: 'super_admin' | 'admin_cliente';
  conta_id: string;
  tenant_id: string | null;
  tenant_codigo: string | null;
  tenant_nome: string | null;
  conferiu: boolean;
  /** T-0094 (RN-CORE-34, §8.1): conta com senha temporária a trocar. */
  trocar_senha?: boolean;
  senha_expira_em?: Date | null;
  /** 0149: senha temporária do "Esqueci a senha" conferiu no super_admin (paralela à atual). */
  temporaria_conferiu?: boolean;
  temporaria_expira_em?: Date | null;
  /** `core.usuario.sessao_versao` na conferência; vai à abertura da sessão (fecha a corrida com uma troca de senha). */
  sessao_versao?: number;
}

export type AcessoDecidido =
  | { tipo: 'super_admin'; conta_id: string }
  | { tipo: 'admin_cliente'; empresas: { tenant_id: string; usuario_id: string; codigo: string; nome: string; sessao_versao: number }[] }
  /** A senha conferiu só em contas com `trocar_senha` (ou senha temporária do super_admin): 403 `SENHA_A_TROCAR`. */
  | { tipo: 'senha_a_trocar'; destino?: 'plataforma' | 'bko'; expira_em?: Date | null }
  /** Senha temporária do super_admin venceu (72 h): 410 `SENHA_TEMPORARIA_VENCIDA`. */
  | { tipo: 'senha_vencida'; destino: 'plataforma' }
  | null;

/**
 * Quem entra, dado o que a senha conferiu. Super-admin com a senha certa tem precedência (já vê todas as empresas); senão, o
 * admin do cliente só recebe as empresas em que a senha conferiu (até 20). Nada conferiu = `null` (credenciais inválidas).
 */
export function decidirAcessoDoLogin(contas: readonly ContaConferida[], agora: Date = new Date()): AcessoDecidido {
  const sa = contas.find((c) => c.tipo === 'super_admin' && c.conferiu);
  if (sa) {
    if (sa.trocar_senha) {
      if (sa.senha_expira_em && sa.senha_expira_em.getTime() <= agora.getTime()) {
        return { tipo: 'senha_vencida', destino: 'plataforma' };
      }
      return { tipo: 'senha_a_trocar', destino: 'plataforma', expira_em: sa.senha_expira_em ?? null };
    }
    return { tipo: 'super_admin', conta_id: sa.conta_id };
  }
  const saTemp = contas.find((c) => c.tipo === 'super_admin' && c.temporaria_conferiu);
  if (saTemp) {
    if (!saTemp.temporaria_expira_em || saTemp.temporaria_expira_em.getTime() <= agora.getTime()) {
      return { tipo: 'senha_vencida', destino: 'plataforma' };
    }
    return { tipo: 'senha_a_trocar', destino: 'plataforma', expira_em: saTemp.temporaria_expira_em };
  }
  const certas = contas.filter((c) => c.tipo === 'admin_cliente' && c.conferiu && c.tenant_id !== null);
  // T-0094: conta com senha temporária (trocar_senha) não abre o portal; a lista só leva as definitivas
  const empresas = certas
    .filter((c) => !c.trocar_senha)
    .slice(0, MAX_EMPRESAS_LOGIN)
    .map((c) => ({ tenant_id: c.tenant_id as string, usuario_id: c.conta_id, codigo: c.tenant_codigo ?? '', nome: c.tenant_nome ?? '', sessao_versao: c.sessao_versao ?? 0 }));
  if (empresas.length > 0) return { tipo: 'admin_cliente', empresas };
  return certas.length > 0 ? { tipo: 'senha_a_trocar' } : null;
}

/** A chave do e-mail está bloqueada enquanto `bloqueadoAte` for futuro. */
export function chaveBloqueada(bloqueadoAte: Date | null, agora: Date): bloqueadoAte is Date {
  return bloqueadoAte !== null && bloqueadoAte.getTime() > agora.getTime();
}

/**
 * Falha de senha (espelha `sa_tentativa_falha`): com bloqueio vivo nada muda (não conta nem estende); passado o bloqueio a
 * contagem recomeça; a 5ª falha seguida bloqueia por 15 min e zera o contador.
 */
export function decidirFalhaSuperAdmin(atual: { falhas: number; bloqueadoAte: Date | null }, agora: Date): { falhas: number; bloqueadoAte: Date | null } {
  if (chaveBloqueada(atual.bloqueadoAte, agora)) return atual;
  const expirou = atual.bloqueadoAte !== null;
  const falhas = (expirou ? 0 : atual.falhas) + 1;
  if (falhas >= MAX_FALHAS_SUPER_ADMIN) return { falhas: 0, bloqueadoAte: new Date(agora.getTime() + BLOQUEIO_SUPER_ADMIN_MIN * 60_000) };
  return { falhas, bloqueadoAte: null };
}

/** Fim do token: 15 min, nunca depois do teto absoluto da sessão (8 h). */
export function expiracaoDoTokenPlataforma(agora: Date, tetoDaSessao: Date): Date {
  return new Date(Math.min(agora.getTime() + TOKEN_PLATAFORMA_MIN * 60_000, tetoDaSessao.getTime()));
}
