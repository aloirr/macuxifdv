import type { Metadata } from 'next';
import { TelaNovaEmpresa } from '@/components/portal/tela-empresas';

export const metadata: Metadata = { title: 'Nova empresa' };

/**
 * Link direto / favorito `/config/empresas/nova` (FDV-UI-04): monta `ListaEmpresas` com o assistente
 * "Nova empresa" em popup amplo (960 px) aberto sobre a lista.
 */
export default function NovaEmpresaPage() {
  return <TelaNovaEmpresa />;
}
