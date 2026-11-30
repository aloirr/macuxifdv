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
import { ChaveCopiada, ORDEM_CARGA_ENTIDADES, type ConectorResumo } from '@macuxi/integracao/contracts';
import { Badge, BotaoCopiarSegredo, Button, Drawer, estadoDoSegredo, useCopiarSegredo, VistaCampoSegredo, type RecusaDaCopia, type ResultadoDaCopia } from '@macuxi/ui/web';
import type { ReactNode } from 'react';

import { chamarPortal, ErroPortal } from '@/lib/portal-api';
import { NOME_DA_BASE } from '@/lib/portal-bases';
import { SAUDE_DO_CONECTOR } from '@/lib/portal-monitor';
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

/** Nomes das bases na ordem de carga ("Estoque, Preços"). */
export const textoDasBases = (c: Pick<Conector, 'entidades'>): string => ORDEM_CARGA_ENTIDADES.filter((e) => c.entidades.includes(e)).map((e) => NOME_DA_BASE[e]).join(', ') || '—';

/**
 * testIDs do campo: `integracao.api-chave-copiavel` (credencial de API) e `integracao.chave-copiavel` (Conector). A sugestão da spec
 * (`integracao.api-chave`, `integracao.chave`) já é da chave em claro mostrada uma vez (`Credencial`).
 */
export const testIdDaChave = (c: Pick<Conector, 'tipo'>): string => (c.tipo === 'nuvem' ? 'integracao.api-chave-copiavel' : 'integracao.chave-copiavel');

function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[13px] font-semibold text-ink">{rotulo}</span>
      <span className="text-[15px] text-ink">{children}</span>
    </div>
  );
}

function Situacao({ c }: { c: Conector }) {
  if (c.tipo === 'nuvem') return <Badge tone={c.ativo ? 'success' : 'neutral'}>{c.ativo ? 'Ativo' : 'Desativado'}</Badge>;
  const s = SAUDE_DO_CONECTOR[c.ativo ? c.saude : 'desativado'];
  return <Badge tone={s.tom}>{s.rotulo}</Badge>;
}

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

export function PainelCredencial({ alvo, tenant, podeCopiar, agindo, aoAgir, aoFechar, chamar = chamarPortal, gravar }: PainelCredencialProps) {
  const testId = alvo ? testIdDaChave(alvo) : 'integracao.chave-copiavel';
  const copia = useCopiarSegredo({ aoCopiar: (senha) => (alvo ? copiarChave(tenant, alvo.id, senha, chamar) : Promise.resolve({ recusa: 'indisponivel' })), testId, gravar });
  if (!alvo) return null;
  const arquivo = alvo.tipo === 'arquivo';
  const estado = estadoDoSegredo({ prefixo: alvo.chave?.prefixo ?? null, copiavel: alvo.chave_copiavel, podeCopiar });
  const acoes = podeCopiar && alvo.ativo;
  return (
    <>
      <Drawer
        open
        title={alvo.conector_id}
        subtitle={alvo.tipo === 'nuvem' ? 'Credencial de API' : 'Conector'}
        onClose={aoFechar}
        rodapeInicio={!arquivo && podeCopiar ? BotaoCopiarSegredo({ estado, aoAbrir: copia.abrir, testId, variante: 'primary' }) : undefined}
        rodape={
          acoes ? (
            <>
              {!arquivo && (
                <Button data-testid={`integracao.nova-chave-${alvo.conector_id}`} className="h-11" disabled={agindo} onClick={() => aoAgir(alvo, 'chave')}>
                  Gerar nova chave
                </Button>
              )}
              <Button variant="danger" data-testid={`integracao.desativar-${alvo.conector_id}`} className="h-11" disabled={agindo} onClick={() => aoAgir(alvo, 'desativar')}>
                Desativar
              </Button>
            </>
          ) : undefined
        }
      >
        <div data-testid="integracao.painel" className="flex flex-col gap-4">
          <Linha rotulo="Situação">
            <Situacao c={alvo} />
          </Linha>
          <Linha rotulo="Bases">{textoDasBases(alvo)}</Linha>
          <Linha rotulo="Pedidos">{alvo.recebe_pedidos ? 'Sim' : 'Não'}</Linha>
          {!arquivo && <VistaCampoSegredo prefixo={alvo.chave?.prefixo ?? null} estado={estado} aoAbrir={copia.abrir} botaoNoCampo={false} testId={testId} />}
        </div>
      </Drawer>
      {copia.dialogo}
    </>
  );
}
