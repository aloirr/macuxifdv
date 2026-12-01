'use client';

/** Rodapé das páginas legais (T-0220): o `RodapeLegal` do kit chama o `cx` (do cliente), então entra por aqui. */
import { RodapeLegal } from '@macuxi/ui/web';

import { ROTA_PRIVACIDADE, ROTA_TERMOS } from '@/lib/portal';

export function RodapeLegalDasPaginas() {
  return (
    <div className="border-t border-line px-4">
      <RodapeLegal termosUrl={ROTA_TERMOS} privacidadeUrl={ROTA_PRIVACIDADE} />
    </div>
  );
}
