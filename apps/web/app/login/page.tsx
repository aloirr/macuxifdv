import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { LoginScreen } from '@/components/login-screen';

export const metadata: Metadata = { title: 'Entrar' };

export default async function LoginPage() {
  await connection();
  return (
    <Suspense>
      <LoginScreen />
    </Suspense>
  );
}
