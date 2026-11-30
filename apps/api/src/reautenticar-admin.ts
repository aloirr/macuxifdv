/**
 * Porta `ReautenticarAdmin` do módulo de integração (RN-INT-23, ADR 0080 passo 4): confere de novo a senha de quem pede a cópia
 * da chave de API no portal. Dois caminhos, escolhidos por `super_admin`:
 *  - admin do cliente: `core.credencial_conferir@1` pela `tx.consultar` (mesma transação e tenant), com a ação
 *    `integracao.conector.gerenciar` (o Core confere a permissão efetiva). É a mesma conferência do autorizador (T-0173):
 *    `bloqueado` e `sem_permissao` do Core respondem `incorreta`, e o limite de tentativas fica no módulo (RN-INT-16);
 *  - super-admin: `sa_reautenticar(sessao)` no banco do portal (`macuxi_portal`, o único papel com EXECUTE nas `sa_*`), argon2id
 *    e `sa_tentativa_*` com a chave de tentativas do login do portal (RN-CORE-31: a 5ª falha seguida bloqueia 15 min), como na
 *    exclusão de empresa (ADR 0052 §3.2). Chave já bloqueada ou bloqueada nesta falha = `bloqueado`.
 * Falha fechada: sem o segredo do portal (`MACUXI_JWT_SEGREDO_PLATAFORMA` ≥ 32), sem o banco do portal ou com qualquer erro =
 * `indisponivel` (503 na rota). O erro não é registrado aqui: a senha nunca chega a log.
 */
import type { ReautenticarAdmin } from '@macuxi/integracao/api';
import type { AcessoBanco } from '@macuxi/platform-sdk';
import { conferirSenhaDoSuperAdmin, fonteAcoesEmpresaNoBanco, type FonteReautenticar } from './empresa-acoes-portal';
import { verificarSenhaAutorizador } from './senha-autorizador';

export interface DepsReautenticarAdmin {
  /** Banco do portal (`macuxi_portal`); sem ele, o caminho do super-admin responde `indisponivel`. */
  portal: AcessoBanco | null;
  /** `MACUXI_JWT_SEGREDO_PLATAFORMA`: a mesma chave de tentativas do login do portal. */
  segredoPlataforma: () => string | undefined;
  /** Funções `sa_*` (padrão: as do banco). Testes injetam a sua. */
  fonte?: FonteReautenticar;
  /** Conferência argon2id (padrão: `verificarSenha` do `@macuxi/db`, em `conferirSenhaDoSuperAdmin`). */
  conferirSenha?: (senha: string, phc: string) => boolean | Promise<boolean>;
  relogio?: () => Date;
}

export function criarReautenticarAdmin(dep: DepsReautenticarAdmin): ReautenticarAdmin {
  const fonte = dep.fonte ?? fonteAcoesEmpresaNoBanco;
  return async (e, tx) => {
    if (!e.super_admin) return verificarSenhaAutorizador({ tenant_id: e.tenant_id, usuario_id: e.usuario_id, senha: e.senha, acao: e.acao }, tx);
    const portal = dep.portal;
    const segredo = dep.segredoPlataforma();
    if (!portal || !segredo || segredo.length < 32) return 'indisponivel';
    try {
      // sessão encerrada ou conta inativa (ou de outro super-admin) = `sem_conta`: não confere, como na exclusão (403 lá)
      const r = await conferirSenhaDoSuperAdmin(
        { sessao_id: e.super_admin.sessao_id, senha: e.senha, super_admin_id: e.super_admin.id },
        { acesso: portal, segredo, fonte, conferirSenha: dep.conferirSenha, relogio: dep.relogio },
      );
      return r.resultado === 'sem_conta' ? 'incorreta' : r.resultado;
    } catch {
      return 'indisponivel';
    }
  };
}
