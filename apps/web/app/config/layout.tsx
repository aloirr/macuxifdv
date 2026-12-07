import type { Metadata } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';

import { AppShell } from '@/components/app-shell';

export const metadata: Metadata = {
  title: { default: 'Plataforma — Macuxi FDV', template: '%s · Plataforma — Macuxi FDV' },
  robots: { index: false, follow: false },
};

/**
 * Rotas exclusivas de administração da plataforma (`/config/*`, ADR 0071):
 * - Envolvidas na casca única `<AppShell modoPlataforma>` (mesmo `CascaBko`, menu modular da empresa ativa + grupo `Plataforma` para `super_admin`).
 * - Usuário comum do BKO recebe tela 403 limpa (`Acesso restrito`) dentro da própria `CascaBko`, sem derrubar a sessão.
 * - Renderização sempre na requisição (`connection`) para preservar o nonce da CSP do portal.
 */
export default async function PortalLayout({ children }: { children: ReactNode }) {
  await connection();
  return <AppShell modoPlataforma>{children}</AppShell>;
}
