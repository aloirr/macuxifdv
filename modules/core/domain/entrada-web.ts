import type { AcessoDecidido } from './super-admin';

/** RN-CORE-33, ADR 0031 (emenda 2): só a senha confirmada de super-admin tem precedência sobre o login do tenant. */
export function decidirEntrada(portal: AcessoDecidido): 'plataforma' | 'tenant' {
  return portal?.tipo === 'super_admin' ? 'plataforma' : 'tenant';
}
