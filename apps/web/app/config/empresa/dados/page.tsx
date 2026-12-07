import type { Metadata } from 'next';
import { RedirecionarEmpresaLegado } from '@/components/portal/redirecionar-empresa-bko';

export const metadata: Metadata = { title: 'Dados cadastrais' };

/** Rota legada `/config/empresa/dados` → aplica `?empresa=<id>` no seletor e redireciona para `/empresa/dados`. */
export default function EmpresaDadosLegadoPage() {
  return <RedirecionarEmpresaLegado destino="/empresa/dados" />;
}
