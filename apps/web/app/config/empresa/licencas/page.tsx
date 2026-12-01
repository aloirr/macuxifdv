import type { Metadata } from 'next';
import { TelaEmpresaLicencas } from '@/components/portal/tela-empresa-plataforma';

export const metadata: Metadata = { title: 'Licenças' };

/** Portal Plataforma › Empresa › Licenças, da empresa do seletor (T-0214; spec docs/design/T-0214/README.md §1 e §4). */
export default function EmpresaLicencasPage() {
  return <TelaEmpresaLicencas />;
}
