import type { Metadata } from 'next';
import { TelaAssistenteIa } from '@/components/portal/tela-assistente-ia';

export const metadata: Metadata = { title: 'Assistente IA' };

/** Portal Plataforma › Assistente IA (ADR 0090): exclusivo do time Macuxi. */
export default function PaginaAssistenteIaPlataforma() {
  return <TelaAssistenteIa />;
}
