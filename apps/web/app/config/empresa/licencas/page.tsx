import type { Metadata } from 'next';
import { RedirecionarEmpresaLegado } from '@/components/portal/redirecionar-empresa-bko';

export const metadata: Metadata = { title: 'Licenças' };

/** Rota legada `/config/empresa/licencas` → aplica `?empresa=<id>` no seletor e redireciona para `/empresa/licencas`. */
export default function EmpresaLicencasLegadoPage() {
  return <RedirecionarEmpresaLegado destino="/empresa/licencas" />;
}
