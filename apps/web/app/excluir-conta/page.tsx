import type { Metadata } from 'next';
import { ExcluirContaTela } from '@/components/excluir-conta';

/** Página pública da exclusão de conta (T-0221, RN-CORE-97): a URL vai no Play Console; sem login. */
export const metadata: Metadata = { title: 'Excluir minha conta', referrer: 'no-referrer' };

export default function ExcluirContaPage() {
  return <ExcluirContaTela />;
}
