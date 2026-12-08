import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';

import { TelaPrimeiraConfiguracao } from '@/components/portal/tela-primeira-configuracao';
import { ENTRADA_DO_PORTAL } from '@/lib/portal';
import { lerEstadoSetupNoServidor } from '@/lib/setup-servidor';

export const metadata: Metadata = {
  title: 'Primeira configuração',
  robots: { index: false, follow: false },
};

/**
 * Rota pública `/primeira-configuracao`:
 * - Só abre o assistente enquanto o servidor responder `modo === 'primeira_configuracao'`;
 * - Em `modo === 'operacao'`, redireciona automaticamente para `/login` antes de renderizar;
 * - Em `modo === 'manutencao_banco'`, mostra apenas aviso limpo de manutenção sem assistente.
 */
export default async function PaginaPrimeiraConfiguracao() {
  await connection();
  const resultado = await lerEstadoSetupNoServidor();
  if (resultado?.tipo === 'operacao') {
    redirect(ENTRADA_DO_PORTAL);
  }
  return <TelaPrimeiraConfiguracao resultadoInicial={resultado} />;
}
