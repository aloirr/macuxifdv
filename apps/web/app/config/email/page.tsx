import type { Metadata } from 'next';
import { TelaEmailPlataforma } from '@/components/portal/tela-email-plataforma';
import { resolverAbaEmail } from '@/lib/portal-email-aba';

export const metadata: Metadata = { title: 'E-mail' };

/**
 * Portal `Plataforma › E-mail` unificado (T-0254, Paridade 1:1 com Macuxi ERP).
 * Aceita `?aba=contas|dominio|smtp|entregas` (destino do redirect da rota legada `/config/smtp`).
 */
export default async function PaginaEmailPlataforma({
  searchParams,
}: {
  searchParams?: Promise<{ aba?: string | string[] }>;
}) {
  const params = searchParams ? await searchParams : undefined;
  return <TelaEmailPlataforma abaInicial={resolverAbaEmail(params?.aba)} />;
}
