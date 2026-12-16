import type { AcessoDecidido } from './super-admin';

/** RN-CORE-33, ADR 0031 (emenda 2): só a senha confirmada de super-admin (definitiva ou temporária) tem precedência sobre o login do tenant. */
export function decidirEntrada(portal: AcessoDecidido): 'plataforma' | 'tenant' {
  if (portal?.tipo === 'super_admin') return 'plataforma';
  if ((portal?.tipo === 'senha_a_trocar' || portal?.tipo === 'senha_vencida') && portal.destino === 'plataforma') return 'plataforma';
  return 'tenant';
}
