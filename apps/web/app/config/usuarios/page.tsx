import type { Metadata } from 'next';
import { TelaUsuarios } from '@/components/portal/tela-usuarios';

export const metadata: Metadata = { title: 'Usuários da plataforma' };

/** Portal Plataforma › Usuários (T-0161): gestão dos operadores da plataforma (Master, Administrador e Analista). */
export default function PaginaUsuariosPlataforma() {
  return <TelaUsuarios />;
}
