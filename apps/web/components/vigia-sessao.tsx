'use client';

/**
 * Aviso "Sua sessão vai expirar" do BKO e do portal (T-0211; ADR 0079 D2 e D5; spec docs/design/v1044-sessao-inatividade.md §2).
 * Montado uma vez na área logada de cada shell, com a porta da sessão dele (`lib/vigia-sessao.ts`):
 * - liga os ouvintes de clique e tecla que alimentam o rastreador de uso (`instalarOuvintesDeUso`; o BKO usa o do SDK, o
 *   portal o seu);
 * - recalcula o aviso a cada segundo (sem rede) e mostra o `AvisoDeSessao` do kit enquanto o SDK diz `mostrar`.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { instalarOuvintesDeUso, type RastreadorDeUso } from '@macuxi/platform-sdk/web';
import { AvisoDeSessao } from '@macuxi/ui/web';

import { criarVigiaDeSessao, type PortaDaSessao } from '@/lib/vigia-sessao';

/** O relógio do aviso anda de segundo em segundo. */
export const PASSO_DO_RELOGIO_MS = 1000;

export function VigiaDeSessao({ porta, rastreador }: { porta: PortaDaSessao; rastreador?: RastreadorDeUso }) {
  const [vigia] = useState(() => criarVigiaDeSessao(porta));
  const estado = useSyncExternalStore(vigia.assinar, vigia.estado, vigia.estado);

  useEffect(() => {
    const desligarOuvintes = instalarOuvintesDeUso(rastreador);
    const desligar = vigia.ligar();
    // timer-permitido: relógio do aviso de sessão (ADR 0079 D5), sem rede; a rede só ao abrir o aviso e no fim do prazo
    const relogio = window.setInterval(vigia.avaliar, PASSO_DO_RELOGIO_MS);
    return () => {
      desligarOuvintes();
      desligar();
      window.clearInterval(relogio);
    };
  }, [vigia, rastreador]);

  if (!estado.aviso) return null;
  return (
    <AvisoDeSessao
      aviso={estado.aviso}
      aoContinuar={() => void vigia.continuar()}
      aoFechar={vigia.fechar}
      continuando={estado.continuando}
    />
  );
}
