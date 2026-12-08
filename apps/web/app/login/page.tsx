import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { LoginScreen } from '@/components/login-screen';
import { ROTA_PRIMEIRA_CONFIGURACAO } from '@/lib/portal';
import { lerModoServidorNoServidor } from '@/lib/setup-servidor';

export const metadata: Metadata = { title: 'Entrar' };

export default async function LoginPage() {
  await connection();
  if ((await lerModoServidorNoServidor()) === 'primeira_configuracao') {
    redirect(ROTA_PRIMEIRA_CONFIGURACAO);
  }
  return (
    <Suspense>
      <LoginScreen />
    </Suspense>
  );
}
