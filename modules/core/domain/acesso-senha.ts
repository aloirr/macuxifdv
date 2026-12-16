/**
 * Ciclo de senha dos usuários do tenant (T-0094; ADR 0032; RN-CORE-33/34). Regras puras: relógio e aleatoriedade entram por
 * parâmetro. A API revalida e orquestra; nada aqui lê banco nem registra senha.
 * - Senha temporária (inicial do BKO/CSV, redefinida, ou a do "Esqueci a senha") vale 72 h e, usada, obriga a criar a senha.
 * - A master do admin inicial (P5) não vence (`senhaExpiraEm = null`) mas também precisa ser trocada no 1º uso.
 * - O "Esqueci a senha" grava uma temporária PARALELA (P6): a senha atual continua valendo.
 */
import { pode, type Perfil, type PerfilDaRequisicao } from '@macuxi/platform-sdk';
import { TEXTOS_TROCAR_SENHA } from '../contracts/ciclo-senha';
import { SENHA_TEMPORARIA_HORAS } from '../contracts/senha';
import { faltasNaSenha, type FaltaNaSenha } from './senha';
import { validarSenhaInicial } from './usuarios';

/** RN-CORE-34: validade da senha temporária, em horas. */
export { SENHA_TEMPORARIA_HORAS };

/** Instante em que a senha temporária emitida em `agora` vence (a partir dele já não vale: 72 h exatas = vencida). */
export const validadeDaSenhaTemporaria = (agora: Date): Date => new Date(agora.getTime() + SENHA_TEMPORARIA_HORAS * 3_600_000);

export type MotivoDaTroca = 'primeiro_acesso' | 'senha_temporaria';

export interface EntradaSenhaDoLogin {
  /** A senha digitada confere com `senha_hash`. */
  certaAtual: boolean;
  /** A senha digitada confere com `senha_temporaria_hash` (sem temporária = `false`). */
  certaTemporaria: boolean;
  trocarSenha: boolean;
  senhaExpiraEm: Date | null;
  temporariaExpiraEm: Date | null;
  ultimoLoginEm: Date | null;
  agora: Date;
}

export type SenhaDoLogin =
  | { tipo: 'ok' }
  | { tipo: 'trocar'; motivo: MotivoDaTroca; expiraEm: Date | null; usada: 'atual' | 'temporaria' }
  | { tipo: 'vencida' }
  | { tipo: 'errada' };

const vigente = (expira: Date | null, agora: Date): boolean => expira !== null && expira.getTime() > agora.getTime();

/** RN-CORE-34 (desenho §3.3): decide o que a senha digitada significa. Só quem acertou uma das senhas recebe algo além de `errada`. */
export function avaliarSenhaDoLogin(e: EntradaSenhaDoLogin): SenhaDoLogin {
  if (e.certaAtual) {
    if (!e.trocarSenha) return { tipo: 'ok' };
    if (e.senhaExpiraEm !== null && !vigente(e.senhaExpiraEm, e.agora)) return { tipo: 'vencida' };
    return { tipo: 'trocar', motivo: e.ultimoLoginEm === null ? 'primeiro_acesso' : 'senha_temporaria', expiraEm: e.senhaExpiraEm, usada: 'atual' };
  }
  if (e.certaTemporaria) {
    // sem validade registrada na temporária (dado inconsistente): falha fechada
    if (!vigente(e.temporariaExpiraEm, e.agora)) return { tipo: 'vencida' };
    return { tipo: 'trocar', motivo: 'senha_temporaria', expiraEm: e.temporariaExpiraEm, usada: 'temporaria' };
  }
  return { tipo: 'errada' };
}

export type RecusaSenhaNova = { codigo: 'RN-CORE-32'; mensagem: string; faltas: FaltaNaSenha[] } | { codigo: 'RN-CORE-34'; mensagem: string };

/** RN-CORE-32 + "≠ e-mail" + RN-CORE-34 (não repetir a senha usada para entrar). `null` = serve. */
export function validarSenhaNova(nova: string, email: string, igualAUsada: boolean): RecusaSenhaNova | null {
  const fraca = validarSenhaInicial(nova, email);
  if (fraca) return { codigo: 'RN-CORE-32', mensagem: fraca, faltas: faltasNaSenha(nova) };
  if (igualAUsada) return { codigo: 'RN-CORE-34', mensagem: TEXTOS_TROCAR_SENHA.igualAAtual };
  return null;
}

export type CodigoRedefinicaoRecusada = 'USUARIO_SEM_PERMISSAO' | 'SENHA_PROPRIA' | 'SENHA_DE_ADMIN' | 'USUARIO_INATIVO';

const MENSAGENS_REDEFINICAO: Record<CodigoRedefinicaoRecusada, string> = {
  USUARIO_SEM_PERMISSAO: 'Seu perfil não redefine a senha deste usuário. Peça a quem administra a sua empresa.',
  SENHA_PROPRIA: 'Você não redefine a sua própria senha por aqui. Use "Esqueci a senha" no login ou peça a outro administrador.',
  SENHA_DE_ADMIN: 'A senha de um administrador não é redefinida por aqui. Peça para ele usar "Esqueci a senha" no login.',
  USUARIO_INATIVO: 'Este usuário está desativado. Ative o usuário antes de redefinir a senha.',
};

/**
 * P7 + ADR 0033: quem redefine a senha de quem é a chave `senha.redefinir` do motor (com os perfis-alvo); nunca a própria conta nem
 * um usuário de perfil de base admin (mesmo que o perfil-alvo esteja na lista); o alvo precisa estar ativo.
 */
export function podeRedefinirSenha(
  ator: { id: string; perfis: readonly PerfilDaRequisicao[] },
  alvo: { id: string; perfis: readonly { codigo: string; base: Perfil }[]; ativo: boolean },
): { ok: true } | { ok: false; codigo: CodigoRedefinicaoRecusada; mensagem: string } {
  const recusa = (codigo: CodigoRedefinicaoRecusada) => ({ ok: false as const, codigo, mensagem: MENSAGENS_REDEFINICAO[codigo] });
  if (!pode(ator.perfis, 'senha.redefinir')) return recusa('USUARIO_SEM_PERMISSAO');
  const proprio = ator.id === alvo.id;
  if (proprio) return recusa('SENHA_PROPRIA');
  if (alvo.perfis.some((p) => p.base === 'admin')) return recusa('SENHA_DE_ADMIN');
  if (!pode(ator.perfis, 'senha.redefinir', { proprio, perfis: alvo.perfis })) return recusa('USUARIO_SEM_PERMISSAO');
  if (!alvo.ativo) return recusa('USUARIO_INATIVO');
  return { ok: true };
}

const MAIUSCULAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MINUSCULAS = 'abcdefghijkmnopqrstuvwxyz';
const DIGITOS = '23456789';
const ESPECIAIS = '_';
const TODOS = MAIUSCULAS + MINUSCULAS + DIGITOS + ESPECIAIS;
export const TAMANHO_SENHA_TEMPORARIA = 12;

/**
 * Senha temporária de 12 caracteres sem ambíguos (sem 0/O, 1/l/I), sempre com letra, número e o especial `_`
 * (passa na RN-CORE-32; o `_` não corta a seleção de palavra no toque longo do e-mail, como `!@#$%&*?` cortam no Gmail/Outlook). A aleatoriedade entra por `aleatorio(n)` (bytes seguros: `crypto.randomBytes` na API,
 * `crypto.getRandomValues` no navegador). Sorteio sem viés (rejeição) e embaralhamento de Fisher-Yates.
 */
export function gerarSenhaTemporaria(aleatorio: (n: number) => Uint8Array): string {
  const sortear = (max: number): number => {
    const limite = 256 - (256 % max);
    for (;;) {
      for (const b of aleatorio(16)) if (b < limite) return b % max;
    }
  };
  const de = (alfabeto: string): string => alfabeto[sortear(alfabeto.length)]!;
  const c = [de(MAIUSCULAS), de(MINUSCULAS), de(DIGITOS), de(ESPECIAIS)];
  while (c.length < TAMANHO_SENHA_TEMPORARIA) c.push(de(TODOS));
  for (let i = c.length - 1; i > 0; i--) {
    const j = sortear(i + 1);
    [c[i], c[j]] = [c[j]!, c[i]!];
  }
  return c.join('');
}

// ---------- 0149: recuperação unificada (Cenário A confirmar e-mail, Cenário B data_nascimento + cadastrar e-mail, bloqueio 5/15min) ----------

export const MAX_FALHAS_RECUPERACAO = 5;
export const BLOQUEIO_RECUPERACAO_MIN = 15;
export const EMAIL_RECUPERACAO_MAX = 180;

const EMAIL_REC_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Mascara o e-mail de recuperação para confirmação (ex.: `mar***@gmail.com`). */
export function mascararEmailRecuperacao(email: string): string {
  const limpo = email.trim().toLowerCase();
  const idx = limpo.indexOf('@');
  if (idx <= 0) return '***';
  const local = limpo.slice(0, idx);
  const dominio = limpo.slice(idx + 1);
  const visiveis = local.length <= 2 ? 1 : Math.min(3, Math.max(2, local.length - 2));
  return `${local.slice(0, visiveis)}***@${dominio}`;
}

/** Valida e-mail de recuperação: formato válido, até 180 caracteres e diferente do e-mail de acesso. `null` = válido. */
export function validarEmailRecuperacao(emailRecuperacao: string | null | undefined, emailAcesso: string): string | null {
  if (emailRecuperacao === null || emailRecuperacao === undefined || emailRecuperacao.trim() === '') return null;
  const rec = emailRecuperacao.trim().toLowerCase();
  const acesso = emailAcesso.trim().toLowerCase();
  if (rec.length > EMAIL_RECUPERACAO_MAX || !EMAIL_REC_RE.test(rec)) {
    return 'Informe um e-mail pessoal de recuperação válido.';
  }
  if (rec === acesso) {
    return 'O e-mail de recuperação deve ser diferente do e-mail de acesso.';
  }
  return null;
}

/** Decide a resposta do passo 1 (`POST /v1/auth/senha/esqueci/consultar`), sem revelar se conta inexistente existe (anti-enumeração). */
export function decidirModoConsultaRecuperacao(
  conta: { ativo: boolean; emailRecuperacao: string | null; dataNascimento: string | null } | null,
): { modo: 'confirmar_email' | 'cadastrar_recuperacao'; email_mascarado: string | null; possui_data_nascimento?: boolean } {
  if (!conta || !conta.ativo) {
    return { modo: 'confirmar_email', email_mascarado: null };
  }
  if (conta.emailRecuperacao) {
    return { modo: 'confirmar_email', email_mascarado: mascararEmailRecuperacao(conta.emailRecuperacao) };
  }
  return {
    modo: 'cadastrar_recuperacao',
    email_mascarado: null,
    possui_data_nascimento: Boolean(conta.dataNascimento),
  };
}

/** Avalia se o bloqueio por tentativas de recuperação está ativo e quantos segundos faltam. */
export function avaliarBloqueioRecuperacao(bloqueadoAte: Date | null, agora: Date): { bloqueado: boolean; retryAfterS: number } {
  if (!bloqueadoAte) return { bloqueado: false, retryAfterS: 0 };
  const diffMs = bloqueadoAte.getTime() - agora.getTime();
  if (diffMs <= 0) return { bloqueado: false, retryAfterS: 0 };
  return { bloqueado: true, retryAfterS: Math.max(1, Math.ceil(diffMs / 1000)) };
}

/** Contabiliza uma falha de validação na recuperação (5 falhas seguidas = bloqueio 15 min). */
export function registrarFalhaRecuperacao(
  atual: { falhas: number; bloqueadoAte: Date | null },
  agora: Date,
): { falhas: number; bloqueadoAte: Date | null; bloqueouAgora: boolean } {
  const estado = avaliarBloqueioRecuperacao(atual.bloqueadoAte, agora);
  if (estado.bloqueado) return { falhas: atual.falhas, bloqueadoAte: atual.bloqueadoAte, bloqueouAgora: false };
  const base = atual.bloqueadoAte !== null ? 0 : atual.falhas;
  const falhas = base + 1;
  if (falhas >= MAX_FALHAS_RECUPERACAO) {
    return { falhas: 0, bloqueadoAte: new Date(agora.getTime() + BLOQUEIO_RECUPERACAO_MIN * 60_000), bloqueouAgora: true };
  }
  return { falhas, bloqueadoAte: null, bloqueouAgora: false };
}
