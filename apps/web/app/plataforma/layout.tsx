import type { Metadata } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';

import { AppShell } from '@/components/app-shell';

export const metadata: Metadata = {
  title: { default: 'Plataforma — Macuxi FDV', template: '%s · Plataforma — Macuxi FDV' },
  robots: { index: false, follow: false },
};

export default async function PlataformaAliasLayout({ children }: { children: ReactNode }) {
  await connection();
  return <AppShell modoPlataforma>{children}</AppShell>;
}
