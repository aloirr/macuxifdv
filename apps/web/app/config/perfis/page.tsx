import type { Metadata } from 'next';
import { TelaPerfis } from '@/components/portal/tela-perfis';

export const metadata: Metadata = { title: 'Perfis da plataforma' };

/** Portal Plataforma › Perfis (P1-3): visível e editável apenas para o Master (`superadmin`). */
export default function PaginaPerfisPlataforma() {
  return <TelaPerfis />;
}
