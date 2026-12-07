import type { Metadata } from 'next';
import { TelaInicioPortal } from '@/components/portal/tela-inicio-portal';

export const metadata: Metadata = { title: 'Início' };

/** Tela de Início padrão do Portal Plataforma (Superadmin). */
export default function InicioPortalPage() {
  return <TelaInicioPortal />;
}
