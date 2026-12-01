/** Política de privacidade (T-0220): página pública e estática, sem login nem empresa; texto de `docs/legal/` lido no build. */
import type { Metadata } from 'next';

import { PaginaLegal } from '@/components/legal/pagina-legal';
import { PAGINAS_LEGAIS } from '@/lib/legal';
import { documentoLegal } from '@/lib/legal-fonte';

export const dynamic = 'force-static';

export const metadata: Metadata = { title: { absolute: PAGINAS_LEGAIS.privacidade.tituloDaAba } };

export default function Privacidade() {
  return <PaginaLegal pagina="privacidade" documento={documentoLegal('privacidade')} />;
}
