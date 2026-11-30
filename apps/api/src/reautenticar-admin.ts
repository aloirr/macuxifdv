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
import { verificarSenha } from '@macuxi/db';
import type { ReautenticarAdmin } from '@macuxi/integracao/api';
import type { AcessoBanco } from '@macuxi/platform-sdk';
import { chaveDeTentativaDoPortal } from '@macuxi/platform-sdk/tentativas-portal';
import { fonteAcoesEmpresaNoBanco, type FonteReautenticar } from './empresa-acoes-portal';
import { verificarSenhaAutorizador } from './senha-autorizador';

export interface DepsReautenticarAdmin {
  /** Banco do portal (`macuxi_portal`); sem ele, o caminho do super-admin responde `indisponivel`. */
  portal: AcessoBanco | null;
  /** `MACUXI_JWT_SEGREDO_PLATAFORMA`: a mesma chave de tentativas do login do portal. */
  segredoPlataforma: () => string | undefined;
  /** Funções `sa_*` (padrão: as do banco). Testes injetam a sua. */
  fonte?: FonteReautenticar;
  /** Conferência argon2id (padrão: `verificarSenha` do `@macuxi/db`). */
  conferirSenha?: (senha: string, phc: string) => boolean | Promise<boolean>;
  relogio?: () => Date;
}

const bloqueada = (ate: Date | null, agora: Date) => ate !== null && ate.getTime() > agora.getTime();

export function criarReautenticarAdmin(dep: DepsReautenticarAdmin): ReautenticarAdmin {
  const fonte = dep.fonte ?? fonteAcoesEmpresaNoBanco;
  const conferirSenha = dep.conferirSenha ?? verificarSenha;
  const relogio = dep.relogio ?? (() => new Date());
  return async (e, tx) => {
    if (!e.super_admin) return verificarSenhaAutorizador({ tenant_id: e.tenant_id, usuario_id: e.usuario_id, senha: e.senha, acao: e.acao }, tx);
    const portal = dep.portal;
    const segredo = dep.segredoPlataforma();
    if (!portal || !segredo || segredo.length < 32) return 'indisponivel';
    try {
      const conta = await fonte.reautenticar(e.super_admin.sessao_id, portal);
      // sessão encerrada ou conta inativa (ou de outro super-admin): não confere, como na exclusão (403 lá)
      if (!conta || conta.super_admin_id !== e.super_admin.id) return 'incorreta';
      const chave = chaveDeTentativaDoPortal(segredo, conta.email);
      if (bloqueada((await fonte.tentativaEstado(chave, portal)).bloqueado_ate, relogio())) return 'bloqueado';
      if (!(await conferirSenha(e.senha, conta.senha_hash))) {
        return bloqueada((await fonte.tentativaFalha(chave, portal)).bloqueado_ate, relogio()) ? 'bloqueado' : 'incorreta';
      }
      await fonte.tentativaSucesso(chave, portal);
      return 'ok';
    } catch {
      return 'indisponivel';
    }
  };
}
