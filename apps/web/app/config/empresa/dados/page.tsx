import type { Metadata } from 'next';
import { TelaEmpresaDados } from '@/components/portal/tela-empresa-plataforma';

export const metadata: Metadata = { title: 'Dados cadastrais' };

/** Portal Plataforma › Empresa › Dados cadastrais, da empresa do seletor (T-0214; spec docs/design/T-0214/README.md §1 e §4). */
export default function EmpresaDadosPage() {
  return <TelaEmpresaDados />;
}
