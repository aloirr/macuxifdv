'use client';

/**
 * Painel da credencial na aba "Integração" do portal (T-0212, RN-INT-23, ADR 0080 §9; spec docs/design/v1044-copiar-chave.md).
 * O identificador nas tabelas "Conectores" e "Credenciais" abre o `Drawer`: Situação · Bases · Pedidos · Chave (prefixo e máscara).
 * Barra fixa no pé (regra 12): "Copiar chave" (principal) à esquerda; "Gerar nova chave" e "Desativar" à direita. Uma ação, um
 * lugar: estas duas saíram do "⋯" da tabela, que fica com "Bases" e "Reativar".
 * - Só o administrador (admin do cliente ou time da Macuxi, `conector.gerenciar`) vê a barra; quem não é vê só o prefixo e a máscara.
 * - A cópia pede a senha (`useCopiarSegredo` do kit); a chave sai de `copiarChave` direto para a área de transferência e nunca vai
 *   para estado, cache, log, URL ou storage (a senha e a chave só trafegam no corpo do POST).
 * - Conector de arquivo: sem chave no portal, só "Desativar".
 */
import { ChaveCopiada, type ConectorResumo } from '@macuxi/integracao/contracts';
import { PainelCredencialEmpresa } from '@macuxi/integracao/web';
import type { RecusaDaCopia, ResultadoDaCopia } from '@macuxi/ui/web';

import { chamarPortal, ErroPortal } from '@/lib/portal-api';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import type { SessaoPortal } from '@/lib/portal-sessao';

import type { AcaoConector, Chamar } from './aba-integracao';

type Conector = ConectorResumo;

/** Quem copia a chave e age na credencial: o admin do cliente e o time da Macuxi (a API revalida `conector.gerenciar`). */
export function podeCopiarChave(s: SessaoPortal | null | undefined): boolean {
  return !!s && (s.tipo === 'admin_cliente' || s.tipo === 'super_admin');
}

/** Resposta de erro da cópia → recusa do kit: 422 senha, 429 bloqueio, 409 sem cifra; o resto (403, 404, 503, rede) é indisponível. */
export function recusaDaCopia(x: unknown): RecusaDaCopia {
  if (!(x instanceof ErroPortal)) return 'indisponivel';
  if (x.status === 422) return 'senha_incorreta';
  if (x.status === 429) return 'bloqueado';
  if (x.status === 409) return 'nao_copiavel';
  return 'indisponivel';
}

/** `POST ROTAS_PORTAL.copiaChaveConector` com a senha no corpo: a chave (para a área de transferência) ou a recusa. */
export async function copiarChave(tenant: string, id: string, senha: string, chamar: Chamar = chamarPortal): Promise<ResultadoDaCopia> {
  try {
    const r = await chamar(ROTAS_PORTAL.copiaChaveConector(id), { metodo: 'POST', tenant, corpo: { senha }, schema: ChaveCopiada });
    return { chave: r.chave };
  } catch (x) {
    return { recusa: recusaDaCopia(x) };
  }
}

export { testIdDaChave, textoDasBases } from '@macuxi/integracao/web';

export interface PainelCredencialProps {
  /** A linha aberta (`null` = fechado); vem da lista do servidor, que se atualiza depois de cada ação. */
  alvo: Conector | null;
  tenant: string;
  podeCopiar: boolean;
  agindo: boolean;
  aoAgir: (c: Conector, acao: AcaoConector) => void;
  aoFechar: () => void;
  /** Injetáveis nos testes. */
  chamar?: Chamar;
  gravar?: (texto: string) => Promise<void>;
}

export function PainelCredencial({ tenant, chamar = chamarPortal, ...painel }: PainelCredencialProps) {
  return <PainelCredencialEmpresa {...painel} aoCopiar={(id, senha) => copiarChave(tenant, id, senha, chamar)} />;
}
