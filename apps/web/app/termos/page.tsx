/** Termos de uso (T-0220): página pública e estática, sem login nem empresa; texto de `docs/legal/` lido no build. */
import type { Metadata } from 'next';

import { PaginaLegal } from '@/components/legal/pagina-legal';
import { PAGINAS_LEGAIS } from '@/lib/legal';
import { documentoLegal } from '@/lib/legal-fonte';

export const dynamic = 'force-static';

export const metadata: Metadata = { title: { absolute: PAGINAS_LEGAIS.termos.tituloDaAba } };

export default function Termos() {
  return <PaginaLegal pagina="termos" documento={documentoLegal('termos')} />;
}
