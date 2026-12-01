'use client';

/** Liga a janela de cadastro à URL do navegador (T-0213): abrir empilha a entrada (o Voltar fecha), fechar a substitui. */
import { useCallback, useEffect, useState } from 'react';
import { buscaComJanela, JANELA_FECHADA, lerJanelaDaUrl, type JanelaUrl } from './janela-url';

export function useJanelaUrl(): [JanelaUrl, (janela: JanelaUrl) => void] {
  const [janela, setJanela] = useState<JanelaUrl>(() => (typeof window === 'undefined' ? JANELA_FECHADA : lerJanelaDaUrl(window.location.search)));
  useEffect(() => {
    const voltar = () => setJanela(lerJanelaDaUrl(window.location.search));
    window.addEventListener('popstate', voltar);
    return () => window.removeEventListener('popstate', voltar);
  }, []);
  const ir = useCallback((nova: JanelaUrl) => {
    const url = `${window.location.pathname}${buscaComJanela(window.location.search, nova)}`;
    if (nova.tipo === 'fechada') window.history.replaceState(window.history.state, '', url);
    else window.history.pushState(window.history.state, '', url);
    setJanela(nova);
  }, []);
  return [janela, ir];
}
