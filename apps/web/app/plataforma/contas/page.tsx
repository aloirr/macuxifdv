import type { Metadata } from 'next';
import { TelaContasUnificadas } from '@/components/portal/tela-contas-unificadas';

export const metadata: Metadata = { title: 'Contas' };

/** Rota canônica `/plataforma/contas` em Paridade 1:1 com Macuxi ERP. */
export default function PaginaPlataformaContas() {
  return <TelaContasUnificadas />;
}
