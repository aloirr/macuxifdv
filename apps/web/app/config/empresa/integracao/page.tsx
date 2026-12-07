import type { Metadata } from 'next';
import { RedirecionarEmpresaLegado } from '@/components/portal/redirecionar-empresa-bko';

export const metadata: Metadata = { title: 'Integração' };

/** Rota legada `/config/empresa/integracao` → aplica `?empresa=<id>` no seletor e redireciona para `/empresa/integracao`. */
export default function EmpresaIntegracaoLegadoPage() {
  return <RedirecionarEmpresaLegado destino="/empresa/integracao" />;
}
