'use client';

/** Rodapé das páginas legais (T-0220): o `RodapeLegal` do kit chama o `cx` (do cliente), então entra por aqui. */
import { RodapeLegal } from '@macuxi/ui/web';

import { ROTA_PRIVACIDADE, ROTA_TERMOS } from '@/lib/portal';

export function RodapeLegalDasPaginas() {
  return (
    <RodapeLegal variante="faixa" termosUrl={ROTA_TERMOS} privacidadeUrl={ROTA_PRIVACIDADE} baixarAppHref="/apps" />
  );
}
