'use client';

import { useState } from 'react';
import type { Perfil } from '@macuxi/platform-sdk';
import type { Entidade } from '../../contracts';
import { ClienteIntegracaoProvider, type ClienteIntegracao } from '../lib/cliente';
import { agruparPorEntidade } from '../lib/entidades';
import { useMonitor } from '../lib/queries';
import { AutorizarReprocessamento } from './autorizar-reprocessamento';
import { HistoricoDialog } from './historico-dialog';
import { LoteDrawer } from './lote-drawer';
import { useReprocessoDeLotes } from './use-reprocesso';

export interface LogDaEntidadeProps {
  /** Cliente HTTP das rotas `/v1/integracao/*` (o portal passa o do super-admin com o tenant). */
  cliente: ClienteIntegracao;
  /** Cadastro cujo log abre. */
  entidade: Entidade;
  /** Fuso de exibição (o do tenant). */
  tz: string;
  /** Perfil de quem age: decide se "Reprocessar" vai direto ou pede a senha de quem autoriza (RN-INT-16). O super-admin age como `admin`. */
  perfil: Perfil | null;
  /** Fechou o log (e, se reprocessou, terminou o reprocesso ou a autorização); quem monta tira o componente da tela. */
  aoFechar: () => void;
}

/**
 * "Visualizar log" de um cadastro (T-0215; RF-INT-04): o histórico de lotes da entidade e "Ver erros" por lote, as mesmas peças do monitor
 * do BKO (`HistoricoDialog` e `LoteDrawer`), com o estado do diálogo e da gaveta em estado local: o portal usa o `#` e a busca do
 * endereço para a aba, então aqui nada vai para a URL. Monte-o só quando a pessoa escolher "Visualizar log"; ele abre na hora.
 * Reprocessar tem as regras do monitor (RN-INT-15, RN-INT-16); a API revalida licença, perfil e tenant.
 */
export function LogDaEntidade({ cliente, ...resto }: LogDaEntidadeProps) {
  return (
    <ClienteIntegracaoProvider cliente={cliente}>
      <ConteudoDoLog {...resto} />
    </ClienteIntegracaoProvider>
  );
}

function ConteudoDoLog({ entidade, tz, perfil, aoFechar }: Omit<LogDaEntidadeProps, 'cliente'>) {
  const monitor = useMonitor();
  const lotes = monitor.data?.lotes_recentes ?? [];
  const [loteId, setLoteId] = useState('');
  const [aberto, setAberto] = useState(true);
  const reprocesso = useReprocessoDeLotes(lotes, tz, perfil, aoFechar);
  const linha = agruparPorEntidade(lotes).find((l) => l.entidade === entidade) ?? null;
  const loteAberto = lotes.find((l) => l.lote_id === loteId) ?? null;

  return (
    <>
      <HistoricoDialog
        linha={aberto ? linha : null}
        oculto={loteId !== ''}
        tz={tz}
        reprocessando={reprocesso.reprocessando}
        onReprocessar={(ids) => {
          setAberto(false);
          reprocesso.iniciar(ids);
        }}
        onVerErros={setLoteId}
        onClose={aoFechar}
      />
      <LoteDrawer lote={loteAberto} tz={tz} onClose={() => setLoteId('')} />
      <AutorizarReprocessamento {...reprocesso.autorizacao} />
    </>
  );
}
