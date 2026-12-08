import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { TelaEntrar } from '@/components/portal/tela-entrar';
import { ROTA_PRIMEIRA_CONFIGURACAO } from '@/lib/portal';
import { lerModoServidorNoServidor } from '@/lib/setup-servidor';

export const metadata: Metadata = { title: 'Entrar' };

/** Entrada do portal só com e-mail e senha (T-0093; ADR 0031); em servidor novo redireciona à Primeira configuração. */
export default async function EntrarPage() {
  await connection();
  if ((await lerModoServidorNoServidor()) === 'primeira_configuracao') {
    redirect(ROTA_PRIMEIRA_CONFIGURACAO);
  }
  return <TelaEntrar />;
}
