/**
 * Etapas do login real (T-0094; spec docs/design/ciclo-de-senha.md §1 a §3). A "Crie sua senha" e a "Esqueci a senha" moram
 * na mesma rota `/login`: nenhuma rota do app abre antes da troca. A senha usada no login fica só no estado da tela
 * (`senha_atual` da etapa `trocar`), nunca em SecureStore, AsyncStorage, URL ou log, e some ao voltar ou entrar.
 *
 * Ao voltar da troca, do pedido ou pelo voltar do Android, o login reabre com o e-mail preenchido (§2 item 8 e §3
 * Confirmação item 4). A senha nunca volta.
 * T-0209 (ADR 0078, RN-CORE-32): a entrada é só e-mail e senha; a empresa vem do usuário e nenhuma etapa leva o código dela.
 */
import type { DetalhesSenhaATrocar } from '@macuxi/core/contracts';

import type { Variante } from './variante-tipo';

export type EtapaLogin =
  | { tipo: 'entrar'; aviso: string | null; email: string | null }
  | { tipo: 'trocar'; email: string; senha_atual: string; motivo: DetalhesSenhaATrocar['motivo'] }
  | { tipo: 'esqueci'; email: string };

/** A etapa do formulário de login (e-mail e senha). */
export type EtapaEntrar = Extract<EtapaLogin, { tipo: 'entrar' }>;

export const ETAPA_INICIAL: EtapaEntrar = { tipo: 'entrar', aviso: null, email: null };

/** Volta ao login com o aviso (se houver) e o e-mail; vazio (ou só espaços) vira "sem valor". */
export function etapaDeVolta(aviso: string | null | undefined, email: string | null | undefined): EtapaEntrar {
  const limpo = email && email.trim() ? email.trim() : null;
  return { tipo: 'entrar', aviso: aviso ?? null, email: limpo };
}

/**
 * Props da `TelaLogin` do Core na etapa `entrar`:
 * - `key` muda com o e-mail, para a tela renascer preenchida ao voltar;
 * - `emailInicial`: o e-mail que veio da troca ou do pedido.
 */
export function propsDoLogin(etapa: EtapaEntrar): { key: string; aviso: string | null; emailInicial?: string } {
  const base = { key: `entrar|${etapa.email ?? ''}`, aviso: etapa.aviso };
  return etapa.email ? { ...base, emailInicial: etapa.email } : base;
}

/** Nome da área na faixa do login (docs/design/v1044-entrada-sem-empresa.md §1): sem ele, as entradas do Campo e do Gestão ficam iguais. */
export function areaDaFaixa(variante: Variante): string {
  return variante === 'gestao' ? 'Gestão' : 'Campo';
}
