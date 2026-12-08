import { redirect } from 'next/navigation';
import { connection } from 'next/server';

import { INICIO_DO_BKO, ROTA_PRIMEIRA_CONFIGURACAO } from '@/lib/portal';
import { lerModoServidorNoServidor } from '@/lib/setup-servidor';

/**
 * Raiz `/` (ADR 0071 §3): em servidor ainda sem configuração inicial (`modo === 'primeira_configuracao'`),
 * leva para `/primeira-configuracao`; nos demais casos, leva ao Início do BKO (`/bko`).
 */
export default async function Raiz(): Promise<never> {
  await connection();
  if ((await lerModoServidorNoServidor()) === 'primeira_configuracao') {
    redirect(ROTA_PRIMEIRA_CONFIGURACAO);
  }
  redirect(INICIO_DO_BKO);
}
