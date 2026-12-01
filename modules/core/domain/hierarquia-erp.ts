/**
 * Hierarquia que chega do ERP no vendedor (T-0214, ADR 0081 §5.5; RN-CORE-83, RN-CORE-84, RN-CORE-85). Função pura: recebe o que o
 * Hub mandou (`supervisor_external_id`, `gerente_external_id`, ambos opcionais e aditivos no v1) e o estado do tenant, e devolve o
 * que o consumidor grava e os avisos por linha. Ausente = não altera; código desconhecido, de outro cargo ou que fecharia um ciclo =
 * não altera e avisa (`referencia_fraca_ausente`); nunca recusa o vendedor. O vendedor novo da carga nasce sem acesso.
 */
import { errosDoSuperior, type PessoaHierarquia } from './hierarquia-superior';

/** Único aviso de linha que o Core emite (está em `CODIGOS_AVISO_LINHA` do Hub). */
export type AvisoHierarquiaErp = 'referencia_fraca_ausente';
/** O que o Core não grava e só vai para o log do FDV (nunca aviso de linha). */
export type DivergenciaHierarquiaErp = 'hierarquia_incompleta' | 'gerente_divergente';

export interface PedidoHierarquiaErp {
  supervisor_external_id?: string | null;
  gerente_external_id?: string | null;
}

export interface DecisaoHierarquiaErp {
  /** `undefined` = não altera o superior do vendedor; `null` = tira o superior. */
  superior_do_vendedor?: string | null;
  /** O supervisor sem superior recebe o gerente do ERP. */
  superior_do_supervisor?: { id: string; superior_id: string };
  avisos: AvisoHierarquiaErp[];
  /** Só log do FDV, sem código de aviso de linha. */
  log: DivergenciaHierarquiaErp[];
}

const codigo = (v: string | null | undefined): string | null | undefined => (v === undefined ? undefined : (v ?? '').trim() || null);

/**
 * RN-CORE-83/84: `porExternalId` = código do ERP -> id do usuário (vivo). O vendedor aqui é sempre cargo vendedor.
 * Gerente sozinho vira o superior imediato do vendedor, sem aviso (premissa Q1). Supervisor `null` = sem supervisor; gerente ausente ou
 * `null` não altera. Divergência que o Core não grava vai para `log`.
 */
export function decidirHierarquiaDoErp(
  pedido: PedidoHierarquiaErp,
  vendedor: { id: string; acessa_sistema: boolean; superior_id: string | null },
  pessoas: readonly PessoaHierarquia[],
  porExternalId: ReadonlyMap<string, string>,
): DecisaoHierarquiaErp {
  const decisao: DecisaoHierarquiaErp = { avisos: [], log: [] };
  const pessoa = (id: string | null | undefined) => (id ? pessoas.find((p) => p.id === id) : undefined);
  const sup = codigo(pedido.supervisor_external_id);
  if (sup === null) {
    // sem acesso pode ficar sem superior; com acesso o vendedor continua como está
    if (!vendedor.acessa_sistema) decisao.superior_do_vendedor = null;
    else decisao.log.push('hierarquia_incompleta');
  } else if (sup !== undefined) {
    const s = pessoa(porExternalId.get(sup));
    const erros = s ? errosDoSuperior({ id: vendedor.id, cargo: 'vendedor', acessa_sistema: vendedor.acessa_sistema }, s.id, pessoas, []) : ['SUPERIOR_INVALIDO'];
    if (s && s.cargo === 'supervisor' && erros.length === 0) decisao.superior_do_vendedor = s.id;
    else decisao.avisos.push('referencia_fraca_ausente');
  }
  const ger = codigo(pedido.gerente_external_id);
  if (ger) {
    const g = pessoa(porExternalId.get(ger));
    const supervisor = pessoa(decisao.superior_do_vendedor !== undefined ? decisao.superior_do_vendedor : vendedor.superior_id);
    if (!g || g.cargo !== 'gerente') decisao.avisos.push('referencia_fraca_ausente');
    else if (sup === undefined || sup === null) {
      // só o gerente: ele é o superior imediato do vendedor (Q1)
      const erros = errosDoSuperior({ id: vendedor.id, cargo: 'vendedor', acessa_sistema: vendedor.acessa_sistema }, g.id, pessoas, []);
      if (erros.length === 0) decisao.superior_do_vendedor = g.id;
      else decisao.avisos.push('referencia_fraca_ausente');
    } else if (!supervisor || supervisor.cargo !== 'supervisor') decisao.log.push('hierarquia_incompleta');
    else if (supervisor.superior_id === null) {
      if (errosDoSuperior({ id: supervisor.id, cargo: 'supervisor', acessa_sistema: supervisor.acessa_sistema }, g.id, pessoas, []).length === 0) decisao.superior_do_supervisor = { id: supervisor.id, superior_id: g.id };
      else decisao.avisos.push('referencia_fraca_ausente');
    } else if (supervisor.superior_id !== g.id) decisao.log.push('gerente_divergente');
  }
  return decisao;
}
