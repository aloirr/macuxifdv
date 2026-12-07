/**
 * FDV-02 (RN-VEN-24 / RN-INT-04): valida unicidade de `codigo` normalizado (`trim().toUpperCase()`) em lotes de
 * `forma_pagamento` antes de gravar em `integracao.registro_atual`.
 * Impede que duas formas com `external_id`s distintos disputem o mesmo código (no mesmo lote ou contra outra forma
 * viva já registrada no Hub), recusando formalmente a linha conflitante em `integracao.lote_linha_erro`
 * (`codigo: 'regra_invalida'`, `campo: 'codigo'`, `reprocessavel: true`) visível no Monitor de Integração e evitando
 * efeito cascata nos prazos filhos.
 */
import type { Entidade, LinhaErro } from '../contracts';

export interface FormaPagamentoExistenteHub {
  external_id: string;
  codigo: string | null;
}

const normalizarCodigo = (v: string | null | undefined): string => (v ?? '').trim().toUpperCase();

export function recusarFormasPagamentoEmConflito<
  L extends { indice: number; external_id: string; registro: unknown },
>(
  entidade: Entidade,
  linhas: readonly L[],
  existentesHub: readonly FormaPagamentoExistenteHub[],
): { aceitas: L[]; erros: LinhaErro[] } {
  if (entidade !== 'forma_pagamento' || linhas.length === 0) return { aceitas: [...linhas], erros: [] };

  const porExt = new Map<string, string>();
  const porCodigo = new Map<string, string>();

  for (const f of existentesHub) {
    const ext = f.external_id.trim();
    const cod = normalizarCodigo(f.codigo);
    if (!ext || !cod) continue;
    porExt.set(ext, cod);
    if (!porCodigo.has(cod)) porCodigo.set(cod, ext);
  }

  const aceitas: L[] = [];
  const erros: LinhaErro[] = [];

  for (const l of linhas) {
    const reg = l.registro as { ativo?: boolean; codigo?: string };
    if (reg.ativo === false) {
      aceitas.push(l);
      continue;
    }
    const ext = l.external_id.trim();
    const codigo = normalizarCodigo(reg.codigo);
    if (!codigo) {
      aceitas.push(l);
      continue;
    }

    const dono = porCodigo.get(codigo);
    if (dono && dono !== ext) {
      erros.push({
        indice: l.indice,
        external_id: l.external_id,
        codigo: 'regra_invalida',
        campo: 'codigo',
        mensagem: `Forma de pagamento '${ext}' recusada: o código '${codigo}' já pertence a outra forma de pagamento (external_id '${dono}'). Reconcilie ou corrija o código duplicado e reprocesse.`,
        reprocessavel: true,
      });
      continue;
    }

    aceitas.push(l);
    const anterior = porExt.get(ext);
    if (anterior && anterior !== codigo && porCodigo.get(anterior) === ext) porCodigo.delete(anterior);
    porExt.set(ext, codigo);
    porCodigo.set(codigo, ext);
  }

  return { aceitas, erros };
}
