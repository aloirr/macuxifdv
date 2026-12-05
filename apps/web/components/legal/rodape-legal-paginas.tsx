'use client';

/** Rodapé legal azul padronizado (RODAPE aprovado, 03/12/2026): fonte única para o BKO, portal, login e páginas legais. */
import { useEffect, useState } from 'react';
import { RodapeLegal } from '@macuxi/ui/web';

import { ROTA_PRIVACIDADE, ROTA_TERMOS } from '@/lib/portal';
import { consultarVersaoViva, versaoInicialDoRodape } from '@/lib/versao-rodape';
import { ModalAppsAndroid } from './modal-apps-android';

export function RodapeLegalDasPaginas({
  comBaixarApp = false,
  className,
}: {
  /** Só ativo dentro do BKO autenticado (abre o modal "Apps Macuxi (Android)" sem desvio de login). */
  comBaixarApp?: boolean;
  className?: string;
} = {}) {
  const [appsAberto, setAppsAberto] = useState(false);
  const [versao, setVersao] = useState<string>(versaoInicialDoRodape);

  useEffect(() => {
    let ativo = true;
    void consultarVersaoViva().then((viva) => {
      if (ativo && viva) setVersao(viva);
    });
    return () => {
      ativo = false;
    };
  }, []);

  return (
    <>
      <RodapeLegal
        variante="faixa"
        produto="Macuxi FDV"
        versao={versao}
        termosUrl={ROTA_TERMOS}
        privacidadeUrl={ROTA_PRIVACIDADE}
        onBaixarApp={comBaixarApp ? () => setAppsAberto(true) : undefined}
        className={className}
      />
      {comBaixarApp && <ModalAppsAndroid aberto={appsAberto} onFechar={() => setAppsAberto(false)} />}
    </>
  );
}
