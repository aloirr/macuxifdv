/**
 * Seleção determinística da empresa inicial do super-admin no portal (T-0226, paridade ERP ↔ FDV).
 *
 * Regras compartilhadas entre SDK, API e Web:
 * - Ordem alfabética em pt-BR (RN-CORE-98, `compararPtBr` de `@macuxi/comum/ordem`) sobre o nome/razão social (empate por código e id).
 * - Superadmin: usa `ultimaEmpresaId` se existir e estiver ativa; senão, cai para a 1ª empresa ativa em ordem pt-BR (ou `null` sem empresas ativas).
 */
import { compararPtBr } from '@macuxi/comum/ordem';
import { z } from 'zod';

const UuidSchema = z.string().uuid();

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

/** Ordena uma lista de empresas em ordem alfabética pt-BR pelo nome (RN-CORE-98; desempate determinístico por código e id). */
export function ordenarEmpresasPtBr<T extends EmpresaParaSelecao>(empresas: readonly T[]): T[] {
  return [...empresas].sort(
    (a, b) =>
      compararPtBr(nomeDaEmpresa(a), nomeDaEmpresa(b)) ||
      compararPtBr(a.codigo, b.codigo) ||
      a.id.localeCompare(b.id),
  );
}

export interface EntradaEmpresaInicial<T extends EmpresaParaSelecao> {
  /** Lista de empresas ativas (se `jaOrdenadas` for true, evita reordenar). */
  empresas: readonly T[];
  ultimaEmpresaId?: string | null;
  jaOrdenadas?: boolean;
}

/**
 * Escolhe a empresa inicial ativa da sessão do super-admin sem tela intermediária (T-0226, RN-CORE-98):
 * `ultimaEmpresaId` (se existir e estiver ativa) → 1ª empresa ativa em ordem alfabética pt-BR → `null`.
 */
export function escolherEmpresaInicial<T extends EmpresaParaSelecao>(entrada: EntradaEmpresaInicial<T>): EmpresaInicialResolvida | null {
  const lista = entrada.jaOrdenadas
    ? entrada.empresas
    : ordenarEmpresasPtBr(entrada.empresas.filter(empresaAtivaParaSelecao));
  if (lista.length === 0) return null;

  if (entrada.ultimaEmpresaId && UuidSchema.safeParse(entrada.ultimaEmpresaId).success) {
    const alvo = entrada.ultimaEmpresaId.toLowerCase();
    const achada = lista.find((e) => e.id.toLowerCase() === alvo && empresaAtivaParaSelecao(e));
    if (achada) return { id: achada.id, codigo: achada.codigo, nome: nomeDaEmpresa(achada) };
  }

  const primeira = lista[0]!;
  return { id: primeira.id, codigo: primeira.codigo, nome: nomeDaEmpresa(primeira) };
}
