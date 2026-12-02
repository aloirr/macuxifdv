'use client';

import { ORDEM_CARGA_ENTIDADES, type ConectorResumo } from '../../contracts';
import { Badge, BotaoCopiarSegredo, Button, Drawer, estadoDoSegredo, useCopiarSegredo, VistaCampoSegredo, type ResultadoDaCopia } from '@macuxi/ui/web';
import type { ReactNode } from 'react';

import { NOME_DA_BASE, SAUDE_DO_CONECTOR } from '../lib/apresentacao-conectores';

type Conector = ConectorResumo;
type AcaoConector = 'chave' | 'desativar';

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

export interface PainelCredencialEmpresaProps {
  /** A linha aberta (`null` = fechado); vem da lista do servidor, que se atualiza depois de cada ação. */
  alvo: Conector | null;
  aoCopiar: (id: string, senha: string) => Promise<ResultadoDaCopia>;
  podeCopiar: boolean;
  agindo: boolean;
  aoAgir: (c: Conector, acao: AcaoConector) => void;
  aoFechar: () => void;
  /** Injetáveis nos testes. */
  gravar?: (texto: string) => Promise<void>;
}

export function PainelCredencialEmpresa({ alvo, aoCopiar, podeCopiar, agindo, aoAgir, aoFechar, gravar }: PainelCredencialEmpresaProps) {
  const testId = alvo ? testIdDaChave(alvo) : 'integracao.chave-copiavel';
  const copia = useCopiarSegredo({ aoCopiar: (senha) => (alvo ? aoCopiar(alvo.id, senha) : Promise.resolve({ recusa: 'indisponivel' })), testId, gravar });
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
