'use client';

import { useCallback, useEffect, useState } from 'react';
import { lerRotaDePara, ROTA_LISTA, urlComRotaDePara, type RotaDePara } from './de-para-rota';

/** A janela do De-para na URL (`?editar=`, `?novo=1`, `?novo=1&de=`): lê ao abrir, grava a cada mudança e acompanha o voltar do navegador. */
export function useRotaDePara(): { rota: RotaDePara; abrir: (r: RotaDePara) => void; fechar: () => void } {
  const [rota, setRota] = useState<RotaDePara>(() => lerRotaDePara(typeof window === 'undefined' ? '' : window.location.search));

  useEffect(() => {
    const aoNavegar = () => setRota(lerRotaDePara(window.location.search));
    window.addEventListener('popstate', aoNavegar);
    return () => window.removeEventListener('popstate', aoNavegar);
  }, []);

  // grava na URL depois da mudança (fora da função de atualização do estado, que deve ser pura)
  useEffect(() => {
    const url = urlComRotaDePara(rota, window.location);
    if (url !== null) window.history.replaceState(window.history.state, '', url);
  }, [rota]);

  const abrir = useCallback((r: RotaDePara) => setRota(r), []);
  const fechar = useCallback(() => setRota(ROTA_LISTA), []);
  return { rota, abrir, fechar };
}
