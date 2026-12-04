'use client';

/** Rodapé legal azul padronizado (RODAPE aprovado, 03/12/2026): fonte única para o BKO, portal, login e páginas legais. */
import { VERSAO_WEB } from '@macuxi/platform-sdk';
import { RodapeLegal } from '@macuxi/ui/web';

import { ROTA_PRIVACIDADE, ROTA_TERMOS } from '@/lib/portal';

const CAMINHO_APPS = '/apps';

export function RodapeLegalDasPaginas({
  comBaixarApp = false,
  className,
}: {
  /** Só ativo dentro do BKO autenticado (onde `/apps` abre sem desvio de login e não duplica o link do portal). */
  comBaixarApp?: boolean;
  className?: string;
} = {}) {
  return (
    <RodapeLegal
      variante="faixa"
      produto="Macuxi FDV"
      versao={VERSAO_WEB}
      termosUrl={ROTA_TERMOS}
      privacidadeUrl={ROTA_PRIVACIDADE}
      baixarAppHref={comBaixarApp ? CAMINHO_APPS : undefined}
      className={className}
    />
  );
}
