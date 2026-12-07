/**
 * CICLO-02/03 (RN-CORE-39 / RN-INT-04): impede descarte silencioso de filial com código ou CNPJ já ocupado por outra
 * filial viva em `core.filial` / `integracao.registro_atual` (sob outro `external_id`) ou duplicado entre `external_id`s
 * distintos no mesmo lote.
 * - Filiais existentes sem `external_id` (ex.: padrão `0001`, cadastro manual no BKO ou pós-limpeza) são aceitas para
 *   reconciliação determinística no Core;
 * - Filiais existentes com outro `external_id` (ex.: `FIL-BV`) que coincidam pelo MESMO `codigo` E pelo MESMO `cnpj`
 *   normalizado válido (14 dígitos) — sem colisão de CNPJ com outra filial viva — são aceitas para reconciliação
 *   determinística (adotando o novo `external_id` no Core e substituindo a referência antiga no Hub);
 * - Conflitos reais (CNPJs distintos, ausente/inválido em qualquer lado com `external_id` distinto, ou duplicidade
 *   intra-lote) viram erro formal de linha (`regra_invalida`, reprocessável) visível no Monitor de Integração,
 *   nunca expondo o valor do CNPJ na mensagem.
 */
import { cnpjValido, somenteDigitos } from '@macuxi/comum/documento';
import type { Entidade, LinhaErro } from '../contracts';

export interface FilialExistenteMonitor {
  id: string;
  codigo: string;
  external_id: string | null;
  cnpj?: string | null;
}

export interface FilialReconciliadaMonitor {
  indice: number;
  external_id_anterior: string;
  external_id_novo: string;
  codigo: string;
}

const extAusente = (v: string | null | undefined): boolean => v === null || v === undefined || v.trim() === '';

const cnpjNormalizadoValido = (v: string | null | undefined): string | null => {
  const limpo = somenteDigitos(v);
  return limpo.length === 14 && cnpjValido(limpo) ? limpo : null;
};

export function recusarFiliaisEmConflito<L extends { indice: number; external_id: string; registro: unknown }>(
  entidade: Entidade,
  linhas: readonly L[],
  existentesCore: readonly FilialExistenteMonitor[],
): { aceitas: L[]; erros: LinhaErro[]; reconciliadas: FilialReconciliadaMonitor[] } {
  if (entidade !== 'filial' || linhas.length === 0) return { aceitas: [...linhas], erros: [], reconciliadas: [] };

  const porExt = new Map<string, { id: string; codigo: string; cnpj: string | null }>();
  const porCodigo = new Map<
    string,
    { id: string; codigo: string; external_id: string | null; cnpj: string | null; origem: 'existente' | 'lote' }
  >();
  const porCnpj = new Map<string, { id: string; codigo: string; external_id: string | null }>();

  for (const f of existentesCore) {
    const cod = f.codigo.trim();
    const ext = extAusente(f.external_id) ? null : f.external_id!.trim();
    const cnpj = cnpjNormalizadoValido(f.cnpj);
    if (ext !== null) porExt.set(ext, { id: f.id, codigo: cod, cnpj });
    porCodigo.set(cod, { id: f.id, codigo: cod, external_id: ext, cnpj, origem: 'existente' });
    if (cnpj !== null) porCnpj.set(cnpj, { id: f.id, codigo: cod, external_id: ext });
  }

  const aceitas: L[] = [];
  const erros: LinhaErro[] = [];
  const reconciliadas: FilialReconciliadaMonitor[] = [];

  for (const l of linhas) {
    const reg = l.registro as { ativo?: boolean; codigo?: string; cnpj?: string | null };
    if (reg.ativo === false) {
      aceitas.push(l);
      continue;
    }
    const ext = l.external_id.trim();
    const codigo = (reg.codigo ?? '').trim();
    const cnpj = cnpjNormalizadoValido(reg.cnpj);

    const propria = porExt.get(ext);
    const doCodigo = porCodigo.get(codigo);
    const doCnpj = cnpj ? porCnpj.get(cnpj) : undefined;

    let motivo: { campo: 'codigo' | 'cnpj'; mensagem: string } | null = null;
    let externalIdReconciliado: string | null = null;

    if (propria) {
      if (doCodigo && doCodigo.id !== propria.id) {
        const alvo = doCodigo.external_id ? `external_id '${doCodigo.external_id}'` : `código '${doCodigo.codigo}' sem external_id`;
        motivo = {
          campo: 'codigo',
          mensagem: `Filial '${ext}' recusada: o código '${codigo}' já pertence a outra filial (${alvo}). Reconcilie ou inative a filial conflitante e reprocesse.`,
        };
      } else if (doCnpj && doCnpj.id !== propria.id) {
        const alvo = doCnpj.external_id ? `external_id '${doCnpj.external_id}'` : `código '${doCnpj.codigo}' sem external_id`;
        motivo = {
          campo: 'cnpj',
          mensagem: `Filial '${ext}' (código '${codigo}') recusada: o CNPJ informado já pertence a outra filial (${alvo}). Reconcilie ou inative a filial conflitante e reprocesse.`,
        };
      }
    } else if (doCodigo) {
      if (doCodigo.external_id !== null) {
        const mesmoCnpjExistente =
          doCodigo.origem === 'existente' && cnpj !== null && doCodigo.cnpj !== null && cnpj === doCodigo.cnpj;
        if (mesmoCnpjExistente) {
          if (doCnpj && doCnpj.id !== doCodigo.id) {
            const alvo = doCnpj.external_id ? `external_id '${doCnpj.external_id}'` : `código '${doCnpj.codigo}' sem external_id`;
            motivo = {
              campo: 'cnpj',
              mensagem: `Filial '${ext}' (código '${codigo}') recusada: o CNPJ informado já pertence a outra filial (${alvo}). Reconcilie ou inative a filial conflitante e reprocesse.`,
            };
          } else {
            externalIdReconciliado = doCodigo.external_id;
          }
        } else {
          motivo = {
            campo: 'codigo',
            mensagem: `Filial '${ext}' recusada: o código '${codigo}' já pertence a outra filial (external_id '${doCodigo.external_id}'). Reconcilie ou inative a filial conflitante e reprocesse.`,
          };
        }
      } else if (doCnpj && doCnpj.id !== doCodigo.id) {
        const alvo = doCnpj.external_id ? `external_id '${doCnpj.external_id}'` : `código '${doCnpj.codigo}' sem external_id`;
        motivo = {
          campo: 'cnpj',
          mensagem: `Filial '${ext}' (código '${codigo}') recusada: o CNPJ informado já pertence a outra filial (${alvo}). Reconcilie ou inative a filial conflitante e reprocesse.`,
        };
      }
    } else if (doCnpj && doCnpj.external_id !== null) {
      motivo = {
        campo: 'cnpj',
        mensagem: `Filial '${ext}' (código '${codigo}') recusada: o CNPJ informado já pertence a outra filial (external_id '${doCnpj.external_id}'). Reconcilie ou inative a filial conflitante e reprocesse.`,
      };
    }

    if (motivo) {
      erros.push({
        indice: l.indice,
        external_id: l.external_id,
        codigo: 'regra_invalida',
        campo: motivo.campo,
        mensagem: motivo.mensagem,
        reprocessavel: true,
      });
      continue;
    }

    aceitas.push(l);
    if (externalIdReconciliado && externalIdReconciliado !== ext) {
      reconciliadas.push({
        indice: l.indice,
        external_id_anterior: externalIdReconciliado,
        external_id_novo: ext,
        codigo,
      });
      porExt.delete(externalIdReconciliado);
    }
    const alvoId = propria?.id ?? doCodigo?.id ?? doCnpj?.id ?? `lote:${ext}`;
    if (propria && propria.codigo !== codigo) porCodigo.delete(propria.codigo);
    if (propria && propria.cnpj && cnpj && propria.cnpj !== cnpj) porCnpj.delete(propria.cnpj);
    const cnpjFinal = cnpj ?? propria?.cnpj ?? doCodigo?.cnpj ?? null;
    porExt.set(ext, { id: alvoId, codigo, cnpj: cnpjFinal });
    porCodigo.set(codigo, { id: alvoId, codigo, external_id: ext, cnpj: cnpjFinal, origem: 'lote' });
    if (cnpjFinal) porCnpj.set(cnpjFinal, { id: alvoId, codigo, external_id: ext });
  }

  return { aceitas, erros, reconciliadas };
}
