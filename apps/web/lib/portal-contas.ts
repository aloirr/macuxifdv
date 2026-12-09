/**
 * Regras puras e cliente HTTP do Painel Unificado `Plataforma › Contas` no Macuxi FDV
 * (T-0250 — Paridade 1:1 com Macuxi ERP).
 */
import {
  AtualizarContaUnificadaEntrada,
  ContaUnificadaItem,
  DefinirSubdominioEmpresaEntrada,
  PainelContasUnificadasResposta,
  type AtualizarContaUnificadaEntrada as AtualizarContaUnificadaPayload,
  type ContaUnificadaItem as ContaUnificada,
  type PainelContasUnificadasResposta as PainelContasUnificadas,
} from '@macuxi/platform-sdk';
import { z } from 'zod';

import { noPortal } from './portal';
import { chamarPortal } from './portal-api';
import { ROTAS_PORTAL } from './portal-rotas';

/** Caminhos oficiais no portal do FDV (`/config/contas` e alias `/plataforma/contas` em paridade com ERP). */
export const CAMINHO_CONTAS = noPortal('/contas');
export const CAMINHO_CONTAS_ALIAS = '/plataforma/contas';

export const MODULOS_ERP_CATALOGO = [
  { id: 'cadastros', rotulo: 'Cadastros' },
  { id: 'pedido', rotulo: 'Pedidos' },
  { id: 'faturamento', rotulo: 'Faturamento' },
  { id: 'fiscal', rotulo: 'Fiscal' },
  { id: 'integracao-fdv', rotulo: 'Integração FDV' },
] as const;

export const MODULOS_FDV_CATALOGO = [
  { id: 'catalogo', rotulo: 'Catálogo' },
  { id: 'vendedor', rotulo: 'Vendedor' },
  { id: 'promotor', rotulo: 'Promotor' },
  { id: 'gestor', rotulo: 'Gestor' },
  { id: 'pesquisa', rotulo: 'Pesquisa' },
  { id: 'treinamento', rotulo: 'Treinamento' },
  { id: 'integracao', rotulo: 'Integração' },
] as const;

export const PERFIS_FDV_OPCOES = [
  { valor: 'admin_cliente', rotulo: 'Admin da empresa' },
  { valor: 'gestor', rotulo: 'Gestor' },
  { valor: 'supervisor', rotulo: 'Supervisor' },
  { valor: 'vendedor', rotulo: 'Vendedor' },
  { valor: 'promotor', rotulo: 'Promotor' },
  { valor: 'consulta', rotulo: 'Consulta' },
] as const;

export const PERFIS_ERP_OPCOES = [
  { valor: 'admin', rotulo: 'Administrador' },
  { valor: 'operador', rotulo: 'Operador' },
  { valor: 'faturamento', rotulo: 'Faturamento' },
  { valor: 'leitura', rotulo: 'Somente leitura' },
] as const;

export const ROTULO_PERFIL_FDV: Readonly<Record<string, string>> = {
  admin_cliente: 'Admin',
  gestor: 'Gestor',
  supervisor: 'Supervisor',
  vendedor: 'Vendedor',
  promotor: 'Promotor',
  consulta: 'Consulta',
  integracao: 'Integração',
};

export const ROTULO_MODULO: Readonly<Record<string, string>> = {
  cadastros: 'Cadastros',
  pedido: 'Pedidos',
  faturamento: 'Faturamento',
  fiscal: 'Fiscal',
  'integracao-fdv': 'Integração FDV',
  catalogo: 'Catálogo',
  vendedor: 'Vendedor',
  promotor: 'Promotor',
  gestor: 'Gestor',
  pesquisa: 'Pesquisa',
  treinamento: 'Treinamento',
  integracao: 'Integração',
};

/** Formata a célula FDV evitando palavra duplicada entre perfil e módulo (ex.: "Vendedor · Catálogo", nunca "Vendedor · Vendedor"). */
export function resumoFdvSemDuplicacao(conta: Pick<ContaUnificada, 'fdv_ativo' | 'fdv_perfil' | 'fdv_modulos'>): string | null {
  if (!conta.fdv_ativo) return null;
  const perfilRotulo = conta.fdv_perfil ? (ROTULO_PERFIL_FDV[conta.fdv_perfil] ?? conta.fdv_perfil) : 'Acesso ativo';
  const partes = [perfilRotulo];
  const vistos = new Set<string>([perfilRotulo.toLowerCase()]);
  for (const mod of conta.fdv_modulos) {
    const rotulo = ROTULO_MODULO[mod] ?? mod;
    const chave = rotulo.toLowerCase();
    if (!vistos.has(chave)) {
      vistos.add(chave);
      partes.push(rotulo);
    }
  }
  return partes.join(' · ');
}

/** Formata a célula ERP (módulos ativos ou perfil). */
export function resumoErpConta(conta: Pick<ContaUnificada, 'erp_ativo' | 'erp_perfil' | 'erp_modulos'>): string | null {
  if (!conta.erp_ativo) return null;
  if (conta.erp_modulos.length > 0) {
    return conta.erp_modulos.map((m) => ROTULO_MODULO[m] ?? m).join(' · ');
  }
  return conta.erp_perfil ?? 'Ativo';
}

/** Aplica restrição RN-PRO-01 nos módulos FDV selecionáveis quando perfil === 'promotor'. */
export function ajustarModulosFdvPorPerfil(perfil: string, modulos: readonly string[]): string[] {
  if (perfil === 'promotor') {
    return modulos.filter((m) => m !== 'vendedor');
  }
  return [...modulos];
}

export async function lerPainelContasUnificadas(): Promise<PainelContasUnificadas> {
  return chamarPortal(ROTAS_PORTAL.contas, { schema: PainelContasUnificadasResposta });
}

export async function atualizarContaUnificadaPortal(
  email: string,
  payload: AtualizarContaUnificadaPayload,
): Promise<ContaUnificada> {
  const validado = AtualizarContaUnificadaEntrada.parse(payload);
  return chamarPortal(ROTAS_PORTAL.conta(email), {
    metodo: 'PATCH',
    corpo: validado,
    schema: ContaUnificadaItem,
  });
}

export async function inativarContaUnificadaPortal(email: string): Promise<{ ok: boolean; email: string }> {
  return chamarPortal(ROTAS_PORTAL.contaInativar(email), {
    metodo: 'POST',
    schema: z.object({ ok: z.boolean(), email: z.string() }),
  });
}

export async function definirSubdominioEmpresaPortal(
  tenantId: string,
  slugSubdominio: string,
): Promise<{ tenant_id: string; slug_subdominio: string }> {
  const validado = DefinirSubdominioEmpresaEntrada.parse({ slug_subdominio: slugSubdominio });
  return chamarPortal(ROTAS_PORTAL.empresaSubdominio(tenantId), {
    metodo: 'PATCH',
    corpo: validado,
    schema: z.object({ tenant_id: z.string(), slug_subdominio: z.string() }),
  });
}
