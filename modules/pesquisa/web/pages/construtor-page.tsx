'use client';

/**
 * Rota legada do construtor (`/pesquisa?id=<uuid>` e `/pesquisa?novo=1`; FDV-UI-03): abre o mesmo `ConstrutorJanela`
 * grande (960 px) sem quebrar favoritos antigos nem disparar consulta extra da lista. Ao fechar, volta para `/pesquisas`.
 */
import { Notice } from '@macuxi/ui/web';
import { useCallback, useState } from 'react';
import { ConstrutorJanela } from '../components/construtor-janela';
import { lerAlvoRotaAntiga, type AlvoDaUrlPesquisa } from '../lib/filtros-url';

function alvoInicial(): AlvoDaUrlPesquisa | null {
  if (typeof window === 'undefined') return null;
  return lerAlvoRotaAntiga(window.location.search);
}

export function ConstrutorPage() {
  const [alvo] = useState<AlvoDaUrlPesquisa | null>(alvoInicial);

  const voltarParaLista = useCallback(() => {
    if (typeof window !== 'undefined') window.location.assign('/pesquisas');
  }, []);

  const aoSalvarNovo = useCallback((idCriado: string) => {
    if (typeof window !== 'undefined') {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}?id=${encodeURIComponent(idCriado)}`);
    }
  }, []);

  if (!alvo) return <Notice tone="warning">Abra o questionário pela lista de pesquisas.</Notice>;

  return <ConstrutorJanela alvo={alvo} aoSalvarNovo={aoSalvarNovo} onClose={voltarParaLista} />;
}
