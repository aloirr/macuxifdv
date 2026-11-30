import type { Metadata } from 'next';
import { TelaComunicados } from '@/components/portal/tela-comunicados';

export const metadata: Metadata = { title: 'Comunicados' };

/** Portal › Comunicados (T-0217, RN-CORE-95): o sino do BKO, só o time da Macuxi publica. */
export default function ComunicadosPage() {
  return <TelaComunicados />;
}
