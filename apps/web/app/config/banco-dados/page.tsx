import type { Metadata } from 'next';
import { TelaBancoDados } from '@/components/portal/tela-banco-dados';

export const metadata: Metadata = { title: 'Banco de Dados' };

/** Alias /config/banco-dados (ADR 0091): mesma tela de Banco de Dados exclusiva do Master. */
export default function PaginaBancoDadosAliasPlataforma() {
  return <TelaBancoDados />;
}
