'use client';

/** Rodapé legal azul padronizado (RODAPE aprovado, 03/12/2026): fonte única para o BKO, portal, login e páginas legais. */
import { useEffect, useState } from 'react';
import { RodapeLegal } from '@macuxi/ui/web';

import { ROTA_PRIVACIDADE, ROTA_TERMOS } from '@/lib/portal';
import { consultarVersaoViva, versaoInicialDoRodape } from '@/lib/versao-rodape';
import { ModalAppsAndroid } from './modal-apps-android';

export function RodapeLegalDasPaginas({
  comBaixarApp = true,
  className,
}: {
  /** Ativo por padrão em `/config`, `/login`, `/termos`, `/privacidade` e BKO (o modal usa rotas públicas, sem sessão). */
  comBaixarApp?: boolean;
  className?: string;
} = {}) {
  const [appsAberto, setAppsAberto] = useState(false);
  const [versao, setVersao] = useState(versaoInicialDoRodape);

  useEffect(() => {
    let ativo = true;
    void consultarVersaoViva().then((viva) => {
      if (ativo && viva) setVersao(viva);
    });
    return () => {
      ativo = false;
    };
  }, []);

  useEffect(() => {
    const el = document.querySelector<HTMLElement>('[data-testid="rodape-legal"][data-variante="faixa"]');
    if (!el) return;
    let ultimaAltura = 0;
    const atualizar = () => {
      const altura = Math.ceil(el.getBoundingClientRect().height);
      if (altura > 0 && altura !== ultimaAltura) {
        ultimaAltura = altura;
        const valor = `${altura}px`;
        document.documentElement.style.setProperty('--faixa-rodape-altura', valor);
        document.documentElement.style.setProperty('--mx-altura-rodape-legal', valor);
      }
    };
    atualizar();
    window.addEventListener('resize', atualizar);
    const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(atualizar) : null;
    obs?.observe(el);
    return () => {
      window.removeEventListener('resize', atualizar);
      obs?.disconnect();
      if (!document.querySelector('[data-testid="rodape-legal"][data-variante="faixa"]')) {
        document.documentElement.style.removeProperty('--faixa-rodape-altura');
        document.documentElement.style.removeProperty('--mx-altura-rodape-legal');
      }
    };
  }, [versao, comBaixarApp]);

  return (
    <>
      <RodapeLegal
        variante="faixa"
        produto="Macuxi FDV"
        {...(versao ? { versao } : {})}
        termosUrl={ROTA_TERMOS}
        privacidadeUrl={ROTA_PRIVACIDADE}
        onBaixarApp={comBaixarApp ? () => setAppsAberto(true) : undefined}
        className={className}
      />
      {comBaixarApp && <ModalAppsAndroid aberto={appsAberto} onFechar={() => setAppsAberto(false)} />}
    </>
  );
}
