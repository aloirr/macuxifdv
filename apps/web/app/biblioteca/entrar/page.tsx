import type { Metadata } from 'next';
import { TelaEntrarBiblioteca } from '@/components/biblioteca/tela-entrar-biblioteca';

export const metadata: Metadata = {
  title: 'Entrar · Biblioteca de Conhecimento · Macuxi',
};

export default function BibliotecaEntrarPage() {
  return <TelaEntrarBiblioteca />;
}
