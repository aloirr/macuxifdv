import type { Metadata } from 'next';
import { TelaEmpresaIntegracao } from '@/components/portal/tela-empresa-plataforma';

export const metadata: Metadata = { title: 'Integração' };

/** Portal Plataforma › Empresa › Integração, da empresa do seletor (T-0214; spec docs/design/T-0214/README.md §1 e §4). */
export default function EmpresaIntegracaoPage() {
  return <TelaEmpresaIntegracao />;
}
