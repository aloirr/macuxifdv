'use client';

/**
 * Ficha legada `/config/empresas/<id>`: guarda a empresa no seletor (`guardarEmpresaAtual`)
 * e redireciona para a tela canônica no BKO (`/empresa/integracao` para `#integracao`/`#dados`, `/empresa/dados` nos demais casos).
 */
import { RedirecionarEmpresaLegado } from './redirecionar-empresa-bko';

export function TelaEmpresa({ id }: { id: string }) {
  return <RedirecionarEmpresaLegado destino="ficha" empresaId={id} />;
}
