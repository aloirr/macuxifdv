/**
 * Seleção determinística da empresa inicial e validação explícita de autorização (Paridade ERP ↔ FDV).
 *
 * Regras compartilhadas entre SDK, API e Web:
 * - Ordem alfabética em pt-BR (`compararPtBr` de `@macuxi/comum/ordem`) sobre o nome/razão social (empate por código e id).
 * - Superadmin: usa `ultima_empresa_id` se existir e estiver ativa; senão, cai para a 1ª empresa ativa em ordem pt-BR.
 * - Usuário / admin do cliente: usa `empresa_padrao_id` SOMENTE se ela estiver explicitamente na lista de empresas ativas
 *   autorizadas ao usuário (falha fechada: nunca acessa empresa de outro tenant); senão, 1ª empresa ativa autorizada pt-BR.
 * - Gravação de `empresa_padrao_id`: valida explicitamente que o tenant pertence às empresas ativas autorizadas do usuário.
 */
import { compararPtBr } from '@macuxi/comum/ordem';
import { z } from 'zod';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const EmpresaPadraoIdSchema = z.string().uuid().nullable();
export const UltimaEmpresaIdSchema = z.string().uuid().nullable();

export interface EmpresaParaSelecao {
  id: string;
  codigo: string;
  nome?: string;
  razao_social?: string;
  status?: string | null;
}

export interface EmpresaInicialResolvida {
  id: string;
  codigo: string;
  nome: string;
}

function nomeDaEmpresa(e: EmpresaParaSelecao): string {
  const bruto = (e.nome ?? e.razao_social ?? '').trim();
  return bruto || e.codigo;
}

/** Empresa elegível para seleção automática: status `'ativo'` (ou ausente quando a fonte já pré-filtrou ativas). */
export function empresaAtivaParaSelecao(e: Pick<EmpresaParaSelecao, 'status'>): boolean {
  return e.status === undefined || e.status === null || e.status === 'ativo';
}

/** Ordena uma lista de empresas em ordem alfabética pt-BR pelo nome (com desempate determinístico por código e id). */
export function ordenarEmpresasPtBr<T extends EmpresaParaSelecao>(empresas: readonly T[]): T[] {
  return [...empresas].sort(
    (a, b) =>
      compararPtBr(nomeDaEmpresa(a), nomeDaEmpresa(b)) ||
      compararPtBr(a.codigo, b.codigo) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Validação explícita de autorização: confirma que `tenantId` é um UUID válido presente na lista de empresas autorizadas
 * e ativas do usuário (observação do revisor no PR #1024: nunca confiar cegamente em `empresa_padrao_id`).
 */
export function empresaAutorizadaNoAcesso(tenantId: string | null | undefined, empresasAutorizadas: readonly EmpresaParaSelecao[]): boolean {
  if (!tenantId || !UUID_RE.test(tenantId)) return false;
  const alvo = tenantId.toLowerCase();
  return empresasAutorizadas.some((e) => e.id.toLowerCase() === alvo && empresaAtivaParaSelecao(e));
}

export type ResultadoValidacaoEmpresaPadrao =
  | { ok: true; empresaPadraoId: string | null }
  | { ok: false; codigo: 'EMPRESA_NAO_PERMITIDA'; mensagem: string };

/**
 * Valida a gravação/alteração de `empresa_padrao_id` para um usuário: aceita `null` (limpar preferência) ou um `tenant_id`
 * que esteja explicitamente autorizado e ativo para o usuário; recusa empresa de outro tenant ou inativa.
 */
export function validarEmpresaPadraoParaUsuario(
  empresaPadraoId: string | null | undefined,
  empresasAutorizadas: readonly EmpresaParaSelecao[],
): ResultadoValidacaoEmpresaPadrao {
  if (empresaPadraoId === null || empresaPadraoId === undefined) return { ok: true, empresaPadraoId: null };
  if (!empresaAutorizadaNoAcesso(empresaPadraoId, empresasAutorizadas)) {
    return {
      ok: false,
      codigo: 'EMPRESA_NAO_PERMITIDA',
      mensagem: 'Você não tem acesso a esta empresa para defini-la como padrão.',
    };
  }
  const encontrada = empresasAutorizadas.find((e) => e.id.toLowerCase() === empresaPadraoId.toLowerCase())!;
  return { ok: true, empresaPadraoId: encontrada.id };
}

export interface EntradaEmpresaInicial<T extends EmpresaParaSelecao> {
  tipo: 'super_admin' | 'admin_cliente' | 'usuario';
  /** Para `super_admin`: catálogo de empresas. Para usuário/admin do cliente: SOMENTE empresas autorizadas do usuário. */
  empresas: readonly T[];
  empresaPadraoId?: string | null;
  ultimaEmpresaId?: string | null;
}

/**
 * Escolhe a empresa inicial ativa da sessão sem tela intermediária:
 * - `super_admin`: `ultimaEmpresaId` (se existir e ativa) → 1ª empresa ativa em ordem alfabética pt-BR → `null`;
 * - `admin_cliente` / `usuario`: `empresaPadraoId` (somente se autorizada e ativa) → 1ª empresa autorizada ativa em ordem
 *   alfabética pt-BR → `null`.
 */
export function escolherEmpresaInicial<T extends EmpresaParaSelecao>(entrada: EntradaEmpresaInicial<T>): EmpresaInicialResolvida | null {
  const ativasOrdenadas = ordenarEmpresasPtBr(entrada.empresas.filter(empresaAtivaParaSelecao));
  if (ativasOrdenadas.length === 0) return null;

  const preferida = entrada.tipo === 'super_admin' ? entrada.ultimaEmpresaId : entrada.empresaPadraoId;
  if (preferida && empresaAutorizadaNoAcesso(preferida, ativasOrdenadas)) {
    const alvo = preferida.toLowerCase();
    const achada = ativasOrdenadas.find((e) => e.id.toLowerCase() === alvo);
    if (achada) return { id: achada.id, codigo: achada.codigo, nome: nomeDaEmpresa(achada) };
  }

  const primeira = ativasOrdenadas[0]!;
  return { id: primeira.id, codigo: primeira.codigo, nome: nomeDaEmpresa(primeira) };
}
