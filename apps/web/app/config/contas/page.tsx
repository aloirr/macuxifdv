import type { Metadata } from 'next';
import { TelaContasUnificadas } from '@/components/portal/tela-contas-unificadas';

export const metadata: Metadata = { title: 'Contas' };

export default function PaginaContasPortal() {
  return <TelaContasUnificadas />;
}
