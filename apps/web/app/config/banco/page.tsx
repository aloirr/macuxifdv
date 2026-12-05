import type { Metadata } from 'next';
import { TelaBancoDados } from '@/components/portal/tela-banco-dados';

export const metadata: Metadata = { title: 'Banco de Dados' };

/** Portal Plataforma › Banco de Dados (ADR 0091): visível e operável apenas para o Master (`superadmin`). */
export default function PaginaBancoDadosPlataforma() {
  return <TelaBancoDados />;
}
