import type { Metadata } from 'next';
import { TelaBiblioteca } from '@/components/biblioteca/tela-biblioteca';

export const metadata: Metadata = {
  title: 'Biblioteca de Conhecimento · Macuxi',
};

export default function BibliotecaPage() {
  return <TelaBiblioteca />;
}
