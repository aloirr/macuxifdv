/**
 * Normalização pura da aba da página unificada `Plataforma › E-mail` (T-0254).
 * Sem dependências de cliente para uso direto em Server Components e Client Components.
 */
export type AbaEmailPlataforma = 'contas' | 'dominio' | 'smtp' | 'entregas';

export function resolverAbaEmail(valor?: string | string[] | null): AbaEmailPlataforma {
  const bruto = Array.isArray(valor) ? valor[0] : valor;
  if (bruto === 'contas' || bruto === 'dominio' || bruto === 'smtp' || bruto === 'entregas') {
    return bruto;
  }
  return 'smtp';
}
