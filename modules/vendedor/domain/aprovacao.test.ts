import { describe, expect, it } from 'vitest';

import { PedidoAprovadoEvento } from '../contracts';
import {
  CARTEIRA_FORA,
  elevarAoNivelDoAutor,
  nivelMinimoDoAutor,
  dataDoPreco,
  emitidoEm,
  decidirAprovacao,
  niveisDosParametros,
  aprovacoesDeEstoque,
  MOTIVO_REJEICAO_MIN,
  montarPedidoAprovado,
  nivelComAprovacoes,
  situacaoDoEnvio,
  nivelDaAlcada,
  politicaDosParametros,
  quemDecide,
  resultadoDoRecebimento,
  revalidarPedido,
  separarObservacoesCombinadas,
  combinarObservacoesParaPersistencia,
  statusDoContrato,
  textoPendencia,
  type RevalidarEntrada,
} from './aprovacao';
import { canTransition, orderActions, validateOrder, type DiscountPolicy } from './order';

const policy: DiscountPolicy = { seller_pct: 5, supervisor_pct: 10, manager_pct: 15, above_manager: 'director', exceptions: {} };
const credit = { credit_limit_cents: 0, open_receivables_cents: 0, overdue_cents: 0, open_orders_cents: 0 };
const AGORA = new Date('2026-11-01T15:00:00.000Z');

function entrada(over: Partial<RevalidarEntrada> = {}): RevalidarEntrada {
  return {
    perfil: 'vendedor',
    vendedor_id: 'v1',
    cliente_id: 'c1',
    carteira: ['c1', 'c2'],
    desconto_pct: 3,
    itens: [
      { product_id: 'p1', sku: 'PST-1', quantity: 10 },
      { product_id: 'p2', sku: 'FLT-2', quantity: 2 },
    ],
    precos: { p1: 10_000, p2: 5_000 },
    policy,
    ...over,
  };
}

describe('statusDoContrato (ADR 0011 / RN-VEN-30)', () => {
  it('RN-VEN-30: mapeia ORDER_STATUSES para o vocabulário do doc 03', () => {
    expect(statusDoContrato('received')).toBe('recebido');
    expect(statusDoContrato('pending_approval')).toBe('em_aprovacao');
    expect(statusDoContrato('approved')).toBe('aprovado');
    expect(statusDoContrato('rejected')).toBe('rejeitado');
    expect(statusDoContrato('cancelled')).toBe('cancelado');
    expect(statusDoContrato('integrated')).toBe('integrado_erp');
    expect(statusDoContrato('invoiced_partial')).toBe('faturado_parcial');
    expect(statusDoContrato('invoiced')).toBe('faturado_total');
    expect(statusDoContrato('queued')).toBe('na_fila');
    expect(statusDoContrato('draft')).toBe('rascunho');
  });
});

describe('transição received → approved (ADR 0011)', () => {
  it('RN-VEN-30: recebido pode virar aprovado (dentro da alçada) e aprovado pode ser cancelado', () => {
    expect(canTransition('received', 'approved')).toBe(true);
    expect(orderActions('approved').can_cancel).toBe(true);
  });
});

describe('nivelDaAlcada e política dos parâmetros (RN-VEN-10)', () => {
  it('RN-VEN-10: supervisor→supervisor, manager→gerente, director→analista', () => {
    expect(nivelDaAlcada('supervisor')).toBe('supervisor');
    expect(nivelDaAlcada('manager')).toBe('gerente');
    expect(nivelDaAlcada('director')).toBe('analista');
  });
  it('RN-VEN-10: lê alcada.* do tenant; acima_gerente=bloquear bloqueia', () => {
    const p = politicaDosParametros({ 'alcada.vendedor_pct': 5, 'alcada.supervisor_pct': '10', 'alcada.gerente_pct': 15, 'alcada.acima_gerente': 'analista' });
    expect(p).toMatchObject({ seller_pct: 5, supervisor_pct: 10, manager_pct: 15, above_manager: 'director' });
    expect(politicaDosParametros({ 'alcada.acima_gerente': 'bloquear' }).above_manager).toBe('block');
  });
  it('RN-VEN-10: parâmetro ausente cai nos padrões do doc 03 (5/10/15, analista)', () => {
    expect(politicaDosParametros({})).toMatchObject({ seller_pct: 5, supervisor_pct: 10, manager_pct: 15, above_manager: 'director' });
  });
});

describe('dataDoPreco (RN-VEN-01, P-4)', () => {
  it('RN-VEN-01: usa a data do aparelho', () => {
    expect(dataDoPreco('2026-10-31T10:00:00.000Z', AGORA)).toBe('2026-10-31T10:00:00.000Z');
  });
  it('RN-VEN-01: no máximo 7 dias para trás', () => {
    expect(dataDoPreco('2026-09-01T10:00:00.000Z', AGORA)).toBe('2026-10-25T15:00:00.000Z');
  });
  it('RN-VEN-01: nunca no futuro; sem data ou data inválida usa agora', () => {
    expect(dataDoPreco('2027-01-01T00:00:00.000Z', AGORA)).toBe(AGORA.toISOString());
    expect(dataDoPreco(null, AGORA)).toBe(AGORA.toISOString());
    expect(dataDoPreco('lixo', AGORA)).toBe(AGORA.toISOString());
  });
});

describe('emitidoEm (T-0138, RN-CORE-21)', () => {
  const RECEBIDO = '2026-11-01T15:00:00.000Z';
  it('RN-CORE-21: usa a hora do aparelho; nunca no futuro; no máximo 7 dias antes do recebimento; sem hora usa o recebimento', () => {
    expect(emitidoEm('2026-10-31T23:59:00.000Z', RECEBIDO)).toBe('2026-10-31T23:59:00.000Z');
    expect(emitidoEm('2026-12-01T00:00:00.000Z', RECEBIDO)).toBe(RECEBIDO);
    expect(emitidoEm('2026-09-01T00:00:00.000Z', RECEBIDO)).toBe('2026-10-25T15:00:00.000Z');
    expect(emitidoEm(null, RECEBIDO)).toBe(RECEBIDO);
  });
});

describe('textoPendencia', () => {
  it('RN-VEN-10: texto do motivo com o nível', () => {
    expect(textoPendencia('supervisor', 8, 5)).toBe('Desconto de 8,0% acima da alçada de 5,0%: aguardando supervisor');
    expect(textoPendencia('analista', 20, 5)).toBe('Desconto de 20,0% acima da alçada de 5,0%: aguardando analista');
  });
});

describe('revalidarPedido (servidor)', () => {
  it('RN-PRO-01: promotor nunca cria pedido (403)', () => {
    const r = revalidarPedido(entrada({ perfil: 'promotor' }));
    expect(r).toMatchObject({ ok: false, codigo: 'RN-PRO-01', http: 403 });
  });
  it('RN-PRO-01: cargo promotor com perfil base vendedor também é 403', () => {
    expect(revalidarPedido(entrada({ perfil: 'vendedor', promotor: true }))).toMatchObject({ ok: false, codigo: 'RN-PRO-01', http: 403 });
  });
  it('RN-VEN-35: perfil sem pedido.criar é recusado', () => {
    expect(revalidarPedido(entrada({ perfil: 'analista' }))).toMatchObject({ ok: false, codigo: 'PERFIL_SEM_ACESSO' });
  });
  it('RN-CORE-04: cliente fora da carteira é recusado', () => {
    expect(revalidarPedido(entrada({ cliente_id: 'c9' }))).toMatchObject({ ok: false, codigo: CARTEIRA_FORA });
  });
  it('RN-CAT-06: item sem preço para o cliente bloqueia, com o SKU na mensagem; nunca cai na tabela padrão', () => {
    const r = revalidarPedido(entrada({ precos: { p1: 10_000, p2: null } }));
    expect(r).toMatchObject({ ok: false, codigo: 'RN-CAT-06' });
    expect(r.ok === false && r.mensagem).toContain('FLT-2');
    const r2 = revalidarPedido(entrada({ precos: { p1: 10_000 } }));
    expect(r2).toMatchObject({ ok: false, codigo: 'RN-CAT-06' });
  });
  it('RN-VEN-10: dentro da alçada = aprovado na hora, automático (P-1)', () => {
    const r = revalidarPedido(entrada({ desconto_pct: 3 }));
    expect(r).toMatchObject({ ok: true, status: 'approved', nivel: null, aprovacao_automatica: true, motivos: [] });
    if (r.ok) {
      expect(r.total_tabela_cents).toBe(110_000);
      expect(r.total_cents).toBe(110_000 - 3300);
      expect(r.historico.map((h) => [h.de, h.para])).toEqual([[null, 'received'], ['received', 'approved']]);
      expect(r.historico[1]?.motivo).toBe('Dentro da alçada (5,0%)');
    }
  });
  it('RN-VEN-10: 40 linhas de R$ 2,50 com 5,4% no pedido vão ao supervisor (sem folga de centavo)', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `q${i}`);
    const r = revalidarPedido(entrada({
      desconto_pct: 5.4,
      itens: ids.map((id) => ({ product_id: id, sku: id.toUpperCase(), quantity: 1 })),
      precos: Object.fromEntries(ids.map((id) => [id, 250])),
    }));
    expect(r).toMatchObject({ ok: true, status: 'pending_approval', nivel: 'supervisor', aprovacao_automatica: false });
  });
  it('RN-VEN-10: 8% vai para o supervisor; 12% para o gerente; 20% para o analista (P-1)', () => {
    expect(revalidarPedido(entrada({ desconto_pct: 8 }))).toMatchObject({ ok: true, status: 'pending_approval', nivel: 'supervisor', aprovacao_automatica: false, motivos: ['desconto'] });
    expect(revalidarPedido(entrada({ desconto_pct: 12 }))).toMatchObject({ status: 'pending_approval', nivel: 'gerente' });
    const r = revalidarPedido(entrada({ desconto_pct: 20 }));
    expect(r).toMatchObject({ status: 'pending_approval', nivel: 'analista' });
    if (r.ok) expect(r.historico[1]).toMatchObject({ de: 'received', para: 'pending_approval', motivo: 'Desconto de 20,0% acima da alçada de 5,0%: aguardando analista' });
  });
  it('RN-VEN-10: acima da alçada do gerente com bloquear = recusado', () => {
    const r = revalidarPedido(entrada({ desconto_pct: 20, policy: { ...policy, above_manager: 'block' } }));
    expect(r).toMatchObject({ ok: false, codigo: 'RN-VEN-10' });
  });
  it('RN-VEN-02: o total do servidor vale; o do aparelho é ignorado', () => {
    const r = revalidarPedido(entrada({ total_aparelho_cents: 1 }));
    expect(r.ok && r.total_cents).toBe(106_700);
  });
  it('RN-VEN-21: item repetido soma a quantidade', () => {
    const r = revalidarPedido(entrada({ itens: [{ product_id: 'p1', sku: 'A', quantity: 1 }, { product_id: 'p1', sku: 'A', quantity: 2 }], precos: { p1: 100 }, desconto_pct: 0 }));
    expect(r.ok && r.total_cents).toBe(300);
    expect(r.ok && r.itens).toHaveLength(1);
  });
  it('item vazio ou quantidade inválida = PAYLOAD_INVALIDO', () => {
    expect(revalidarPedido(entrada({ itens: [] }))).toMatchObject({ ok: false, codigo: 'PAYLOAD_INVALIDO' });
    expect(revalidarPedido(entrada({ itens: [{ product_id: 'p1', sku: 'A', quantity: 0 }] }))).toMatchObject({ ok: false, codigo: 'PAYLOAD_INVALIDO' });
  });
  it('RN-VEN-02 v3: fração fora de KG/M = quantidade_fracionaria_invalida; em KG passa e soma sem float', () => {
    expect(revalidarPedido(entrada({ itens: [{ product_id: 'p1', sku: 'A', quantity: 0.5 }] }))).toMatchObject({ ok: false, codigo: 'quantidade_fracionaria_invalida', http: 422 });
    const r = revalidarPedido(entrada({ itens: [{ product_id: 'p1', sku: 'A', quantity: 0.1, unidade: 'KG' }, { product_id: 'p1', sku: 'A', quantity: 0.2, unidade: 'KG' }] }));
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(r.itens[0]!.quantity).toBe(0.3);
  });
});

describe('resultadoDoRecebimento', () => {
  it('RN-VEN-30: ok vira approved com histórico null→received→approved', () => {
    const v = validateOrder({ seller_id: 'v1', discount_pct: 2, lines: [{ product_id: 'p', quantity: 1, unit_price_cents: 100 }], policy, credit });
    expect(resultadoDoRecebimento(v)).toMatchObject({ aceito: true, status: 'approved', nivel: null });
  });
  it('RN-VEN-10: rejeitado pela validação traz código do primeiro bloqueio', () => {
    const v = validateOrder({ seller_id: 'v1', discount_pct: 50, lines: [{ product_id: 'p', quantity: 1, unit_price_cents: 100 }], policy: { ...policy, above_manager: 'block' }, credit });
    expect(resultadoDoRecebimento(v)).toMatchObject({ aceito: false, codigo: 'RN-VEN-10' });
  });
});

describe('quemDecide (P-3, RN-GES-04)', () => {
  it('RN-GES-04: supervisor decide só supervisor; gerente decide gerente e supervisor (acima do nível)', () => {
    expect(quemDecide('supervisor', 'supervisor')).toEqual({ pode: true, acima_do_nivel: false });
    expect(quemDecide('supervisor', 'gerente')).toEqual({ pode: false, acima_do_nivel: false });
    expect(quemDecide('gerente', 'gerente')).toEqual({ pode: true, acima_do_nivel: false });
    expect(quemDecide('gerente', 'supervisor')).toEqual({ pode: true, acima_do_nivel: true });
    expect(quemDecide('gerente', 'analista')).toEqual({ pode: false, acima_do_nivel: false });
  });
  it('P-3: analista decide só o nível analista (acima do gerente)', () => {
    expect(quemDecide('analista', 'analista').pode).toBe(true);
    expect(quemDecide('analista', 'gerente').pode).toBe(false);
    expect(quemDecide('analista', 'supervisor').pode).toBe(false);
  });
  it('RN-PRO-01 e matriz: vendedor, assistente, promotor e admin não decidem', () => {
    for (const p of ['vendedor', 'assistente', 'promotor', 'admin']) expect(quemDecide(p, 'supervisor').pode).toBe(false);
  });
});

describe('decidirAprovacao (uma aprovação por motivo, T-0184)', () => {
  const pend = (motivo: 'desconto' | 'credito' | 'inadimplencia', nivel: 'supervisor' | 'gerente' | 'analista') => ({ motivo, nivel, estado: 'pendente' as const });
  const base = { status: 'pending_approval' as const, aprovacoes: [pend('desconto', 'supervisor')], perfil: 'supervisor', promotor: false };
  it('RN-VEN-10 e T-0187 P4 A: o autor não decide o próprio pedido (422 APROVACAO_DO_PROPRIO_PEDIDO), em qualquer decisão', () => {
    const proprio = { ...base, decisor_id: 'sup', pedido: { autor_id: 'sup', vendedor_id: 'v1' } };
    for (const decisao of ['aprovar', 'devolver', 'recusar'] as const) {
      expect(decidirAprovacao({ ...proprio, decisao, texto: 'motivo' })).toEqual({ tipo: 'recusa', codigo: 'APROVACAO_DO_PROPRIO_PEDIDO', http: 422, mensagem: 'Você fez este pedido e não pode aprová-lo. Peça a decisão ao nível acima.' });
    }
    expect(decidirAprovacao({ ...base, decisao: 'aprovar', decisor_id: 'sup', pedido: { autor_id: 'ger', vendedor_id: 'v1' } })).toMatchObject({ tipo: 'ok' });
  });
  it('RN-GES-08: aprovar não exige comentário', () => {
    expect(decidirAprovacao({ ...base, decisao: 'aprovar' })).toMatchObject({ tipo: 'ok', para: 'approved', acima_do_nivel: false });
  });
  it('RN-GES-08: devolver e recusar exigem motivo de 3+ caracteres depois do trim', () => {
    expect(MOTIVO_REJEICAO_MIN).toBe(3);
    for (const decisao of ['devolver', 'recusar'] as const) {
      for (const texto of [undefined, '', '  ', 'ab', ' a ']) expect(decidirAprovacao({ ...base, decisao, texto })).toMatchObject({ tipo: 'recusa', codigo: 'RN-GES-08', http: 422 });
    }
    expect(decidirAprovacao({ ...base, decisao: 'devolver', texto: ' sem verba ' })).toMatchObject({ tipo: 'ok', para: 'rejected', motivo: 'sem verba' });
  });
  it('RN-VEN-30 (P6 A): recusar leva o pedido a cancelled; devolver, a rejected', () => {
    expect(decidirAprovacao({ ...base, decisao: 'recusar', texto: 'cliente bloqueado' })).toMatchObject({ tipo: 'ok', para: 'cancelled' });
    expect(decidirAprovacao({ ...base, decisao: 'devolver', texto: 'ajuste o preço' })).toMatchObject({ tipo: 'ok', para: 'rejected' });
  });
  it('RN-VEN-30: fora de pending_approval recusa 422; repetição da mesma decisão é idempotente', () => {
    expect(decidirAprovacao({ ...base, status: 'cancelled', decisao: 'aprovar' })).toMatchObject({ tipo: 'recusa', codigo: 'RN-VEN-30', http: 422 });
    expect(decidirAprovacao({ ...base, status: 'approved', decisao: 'devolver', texto: 'xxx' })).toMatchObject({ tipo: 'recusa', codigo: 'RN-VEN-30' });
    expect(decidirAprovacao({ ...base, status: 'approved', decisao: 'aprovar' })).toEqual({ tipo: 'repetida' });
    expect(decidirAprovacao({ ...base, status: 'rejected', decisao: 'devolver', texto: 'xxx' })).toEqual({ tipo: 'repetida' });
    expect(decidirAprovacao({ ...base, status: 'cancelled', decisao: 'recusar', texto: 'xxx' })).toEqual({ tipo: 'repetida' });
  });
  it('RN-VEN-10: fora da alçada do perfil = 422 com o nível exigido', () => {
    const r = decidirAprovacao({ ...base, aprovacoes: [pend('desconto', 'gerente')], decisao: 'aprovar' });
    expect(r).toMatchObject({ tipo: 'recusa', codigo: 'RN-VEN-10', http: 422 });
    expect(r.tipo === 'recusa' && r.mensagem).toBe('Este pedido precisa de aprovação do nível gerente.');
  });
  it('RN-GES-04: gerente decidindo nível supervisor marca acima_do_nivel', () => {
    expect(decidirAprovacao({ ...base, perfil: 'gerente', decisao: 'aprovar' })).toMatchObject({ tipo: 'ok', acima_do_nivel: true });
  });
  it('RN-PRO-01 e matriz: promotor 403 RN-PRO-01; vendedor 403 PERFIL_SEM_ACESSO', () => {
    expect(decidirAprovacao({ ...base, perfil: 'promotor', promotor: true, decisao: 'aprovar' })).toMatchObject({ tipo: 'recusa', codigo: 'RN-PRO-01', http: 403 });
    expect(decidirAprovacao({ ...base, perfil: 'vendedor', promotor: true, decisao: 'aprovar' })).toMatchObject({ tipo: 'recusa', codigo: 'RN-PRO-01', http: 403 });
    expect(decidirAprovacao({ ...base, perfil: 'vendedor', decisao: 'aprovar' })).toMatchObject({ tipo: 'recusa', codigo: 'PERFIL_SEM_ACESSO', http: 403 });
  });
  const tres = [pend('desconto', 'supervisor'), pend('credito', 'gerente'), pend('inadimplencia', 'analista')];
  it('RN-VEN-30 (P7 A): o pedido só sai aprovado quando todas as aprovações estão aprovadas; aprovar um motivo deixa o pedido pendente', () => {
    const r = decidirAprovacao({ promotor: false, status: 'pending_approval', aprovacoes: tres, perfil: 'gerente', decisao: 'aprovar', motivo: 'credito' });
    expect(r).toMatchObject({ tipo: 'ok', para: 'pending_approval', mudancas: [{ motivo: 'credito', estado: 'aprovada' }] });
    const ultima = decidirAprovacao({ promotor: false, status: 'pending_approval', aprovacoes: [{ ...tres[0]!, estado: 'aprovada' }, { ...tres[1]!, estado: 'aprovada' }, tres[2]!], perfil: 'analista', decisao: 'aprovar', motivo: 'inadimplencia' });
    expect(ultima).toMatchObject({ tipo: 'ok', para: 'approved', mudancas: [{ motivo: 'inadimplencia', estado: 'aprovada' }] });
  });
  it('RN-VEN-30 (P3 B): sem motivo, aprova todas as pendentes que o perfil decide; o resto continua pendente', () => {
    const r = decidirAprovacao({ promotor: false, status: 'pending_approval', aprovacoes: tres, perfil: 'gerente', decisao: 'aprovar' });
    expect(r).toMatchObject({ tipo: 'ok', para: 'pending_approval', acima_do_nivel: true });
    expect(r.tipo === 'ok' && r.mudancas.map((m) => m.motivo)).toEqual(['desconto', 'credito']);
    expect(r.tipo === 'ok' && r.pendentes).toEqual(['inadimplencia']);
  });
  it('RN-VEN-30 (P8 A): uma rejeição encerra as aprovações que ainda estão pendentes', () => {
    const r = decidirAprovacao({ promotor: false, status: 'pending_approval', aprovacoes: tres, perfil: 'gerente', decisao: 'recusar', motivo: 'credito', texto: 'sem limite' });
    expect(r).toMatchObject({ tipo: 'ok', para: 'cancelled', pendentes: [] });
    expect(r.tipo === 'ok' && r.mudancas).toEqual([
      { motivo: 'desconto', estado: 'encerrada' },
      { motivo: 'credito', estado: 'rejeitada' },
      { motivo: 'inadimplencia', estado: 'encerrada' },
    ]);
  });
  it('RN-VEN-30 (P8 A): uma devolução encerra as pendentes e leva o pedido a rejected', () => {
    const r = decidirAprovacao({ promotor: false, status: 'pending_approval', aprovacoes: tres, perfil: 'supervisor', decisao: 'devolver', motivo: 'desconto', texto: 'baixe o desconto' });
    expect(r).toMatchObject({ tipo: 'ok', para: 'rejected' });
    expect(r.tipo === 'ok' && r.mudancas.map((m) => m.estado)).toEqual(['devolvida', 'encerrada', 'encerrada']);
  });
  it('RN-VEN-10: motivo acima do nível do perfil recusa; recusar sem motivo basta uma aprovação que o perfil decida', () => {
    expect(decidirAprovacao({ promotor: false, status: 'pending_approval', aprovacoes: tres, perfil: 'supervisor', decisao: 'aprovar', motivo: 'credito' })).toMatchObject({ tipo: 'recusa', codigo: 'RN-VEN-10' });
    const r = decidirAprovacao({ promotor: false, status: 'pending_approval', aprovacoes: tres, perfil: 'supervisor', decisao: 'recusar', texto: 'não pode' });
    expect(r).toMatchObject({ tipo: 'ok', para: 'cancelled' });
    expect(r.tipo === 'ok' && r.mudancas).toEqual([
      { motivo: 'desconto', estado: 'rejeitada' },
      { motivo: 'credito', estado: 'encerrada' },
      { motivo: 'inadimplencia', estado: 'encerrada' },
    ]);
  });
  it('RN-VEN-33: aprovar de novo o mesmo motivo já aprovado é idempotente', () => {
    const r = decidirAprovacao({ promotor: false, status: 'pending_approval', aprovacoes: [{ ...tres[0]!, estado: 'aprovada' }, tres[1]!], perfil: 'supervisor', decisao: 'aprovar', motivo: 'desconto' });
    expect(r).toEqual({ tipo: 'repetida' });
  });
  it('RN-VEN-10 e RN-VEN-33: repetir "aprovar tudo" depois de uma aprovação parcial é idempotente, não 422', () => {
    const parcial = [{ ...tres[0]!, estado: 'aprovada' as const }, tres[1]!];
    expect(decidirAprovacao({ promotor: false, status: 'pending_approval', aprovacoes: parcial, perfil: 'supervisor', decisao: 'aprovar' })).toEqual({ tipo: 'repetida' });
  });
  it('RN-VEN-10: aprovar tudo sem nada decidido pelo perfil e sem decisão dele antes segue 422 com o nível exigido', () => {
    const r = decidirAprovacao({ promotor: false, status: 'pending_approval', aprovacoes: [tres[1]!], perfil: 'supervisor', decisao: 'aprovar' });
    expect(r).toMatchObject({ tipo: 'recusa', codigo: 'RN-VEN-10', http: 422 });
  });
  it('RN-VEN-30: pedido pendente sem linhas de aprovação (API antiga) vale como desconto no nível do pedido', () => {
    const sem = { status: 'pending_approval' as const, aprovacoes: [], perfil: 'supervisor', nivel_do_pedido: 'supervisor' as const };
    expect(decidirAprovacao({ promotor: false, ...sem, decisao: 'aprovar' })).toMatchObject({ tipo: 'ok', para: 'approved', mudancas: [{ motivo: 'desconto', estado: 'aprovada' }], sintetizada: true, aprovacoes: [{ motivo: 'desconto', nivel: 'supervisor', estado: 'pendente' }] });
    expect(decidirAprovacao({ promotor: false, status: 'pending_approval', aprovacoes: tres, perfil: 'gerente', decisao: 'aprovar', nivel_do_pedido: 'gerente' })).toMatchObject({ sintetizada: false });
    expect(decidirAprovacao({ promotor: false, ...sem, nivel_do_pedido: 'gerente', decisao: 'aprovar' })).toMatchObject({ tipo: 'recusa', codigo: 'RN-VEN-10' });
    expect(decidirAprovacao({ promotor: false, ...sem, decisao: 'recusar', texto: 'não pode' })).toMatchObject({ tipo: 'ok', para: 'cancelled', mudancas: [{ motivo: 'desconto', estado: 'rejeitada' }] });
    expect(decidirAprovacao({ promotor: false, ...sem, nivel_do_pedido: undefined, decisao: 'aprovar' })).toMatchObject({ tipo: 'recusa', codigo: 'RN-VEN-30' });
  });
});

describe('niveisDosParametros (P2 B, P5 B)', () => {
  it('RN-VEN-12 e RN-VEN-13: o padrão dos dois parâmetros é gerente, também com valor ausente ou inválido', () => {
    expect(niveisDosParametros({})).toEqual({ credito: 'gerente', inadimplencia: 'gerente', estoque: 'gerente' });
    expect(niveisDosParametros({ 'aprovacao.credito_nivel': 'diretor', 'aprovacao.inadimplencia_nivel': 3 })).toEqual({ credito: 'gerente', inadimplencia: 'gerente', estoque: 'gerente' });
  });
  it('RN-VEN-12 e RN-VEN-13: lê supervisor, gerente e analista de cada parâmetro', () => {
    expect(niveisDosParametros({ 'aprovacao.credito_nivel': 'analista', 'aprovacao.inadimplencia_nivel': 'supervisor' })).toEqual({ credito: 'analista', inadimplencia: 'supervisor', estoque: 'gerente' });
  });
});

describe('nivelComAprovacoes (RN-VEN-10, RN-VEN-12, RN-VEN-13)', () => {
  it('RN-VEN-12 e RN-VEN-13: pedido sem desconto acima da alçada que vai por crédito herda o nível do parâmetro (padrão gerente, não supervisor)', () => {
    const { credito, inadimplencia } = niveisDosParametros({});
    expect(nivelComAprovacoes(null, [{ nivel: credito }, { nivel: inadimplencia }])).toBe('gerente');
  });
  it('RN-VEN-10: vale o maior entre o nível da alçada e o das aprovações financeiras; sem nenhum, nulo', () => {
    expect(nivelComAprovacoes('analista', [{ nivel: 'gerente' }])).toBe('analista');
    expect(nivelComAprovacoes('supervisor', [{ nivel: 'gerente' }])).toBe('gerente');
    expect(nivelComAprovacoes(null, [])).toBeNull();
    expect(nivelComAprovacoes('supervisor', [])).toBe('supervisor');
  });
});

describe('montarPedidoAprovado (aprovado@1, RN-INT-08)', () => {
  it('RN-INT-08: monta o payload da fila do ERP com chaves anuláveis e itens com sequência', () => {
    const e = montarPedidoAprovado({
      pedido_uuid: '11111111-1111-4111-8111-111111111111',
      cliente_external_id: null,
      vendedor_external_id: 'V01',
      condicao_pagamento_codigo: '28',
      criado_em: '2026-11-01T14:00:00.000Z',
      aprovado_em: '2026-11-01T14:00:01.000Z',
      observacao: null,
      itens: [
        { produto_external_id: 'P1', quantidade: 10, preco_tabela_cents: 10_000, total_cents: 97_000 },
        { produto_external_id: null, quantidade: 2, preco_tabela_cents: 5_000, total_cents: 9_700 },
      ],
    });
    expect(e.itens.map((i) => i.sequencia)).toEqual([1, 2]);
    expect(e.itens[0]).toMatchObject({ preco_unitario_cents: 10_000, desconto_cents: 3_000, total_cents: 97_000 });
    expect(e.desconto_total_cents).toBe(3_000 + 300);
    expect(e.total_cents).toBe(106_700);
    expect(e.cliente_external_id).toBeNull();
  });

  it('RN-VEN-02 / RN-INT-08 (2B-00): 2 itens + desconto 3% no item 1 + desconto 2% no cabeçalho fecha em 38317 sem embutir rateio nos itens', () => {
    const rev = revalidarPedido({
      perfil: 'vendedor',
      vendedor_id: 'v1',
      cliente_id: 'c1',
      carteira: ['c1'],
      desconto_pct: 2,
      precos: { p1: 15_000, p2: 3_333 },
      itens: [
        { product_id: 'p1', sku: 'P1', quantity: 2, desconto_pct: 3 },
        { product_id: 'p2', sku: 'P2', quantity: 3 },
      ],
      policy,
    });
    expect(rev.ok).toBe(true);
    if (!rev.ok) throw new Error('esperava ok');
    expect(rev.total_cents).toBe(38_317);

    const payload = montarPedidoAprovado({
      pedido_uuid: '11111111-1111-4111-8111-111111111111',
      cliente_external_id: 'C01',
      vendedor_external_id: 'V01',
      condicao_pagamento_codigo: '30',
      criado_em: '2026-12-12T18:00:00.000Z',
      aprovado_em: '2026-12-12T18:00:01.000Z',
      observacao: null,
      desconto_pct: rev.desconto_pct,
      acrescimo_pct: rev.acrescimo_pct,
      desconto_valor_cents: rev.desconto_valor_cents,
      acrescimo_valor_cents: rev.acrescimo_valor_cents,
      itens: rev.itens.map((it) => ({
        produto_external_id: it.sku,
        quantidade: it.quantidade_base,
        preco_tabela_cents: it.preco_tabela_cents,
        preco_unitario_item_cents: it.preco_unitario_cents,
        total_cents: it.total_cents,
        unidade: 'UN',
        fator: it.fator,
        quantidade_venda: it.quantity,
        desconto_pct: it.desconto_pct,
        acrescimo_pct: it.acrescimo_pct,
      })),
    });

    expect(payload.itens[0]).toMatchObject({ preco_unitario_cents: 15_000, desconto_cents: 900, acrescimo_cents: 0, total_cents: 28_518 });
    expect(payload.itens[1]).toMatchObject({ preco_unitario_cents: 3_333, desconto_cents: 0, acrescimo_cents: 0, total_cents: 9_799 });
    expect(payload).toMatchObject({
      desconto_pct: 2,
      acrescimo_pct: 0,
      desconto_cents: 782,
      acrescimo_cents: 0,
      desconto_total_cents: 1_682,
      acrescimo_total_cents: 0,
      total_cents: 38_317,
    });
    const subtotalLiquidoItens = payload.itens.reduce((s, i) => s + i.quantidade * i.preco_unitario_cents - i.desconto_cents + (i.acrescimo_cents ?? 0), 0);
    expect(subtotalLiquidoItens).toBe(39_099);
    expect(subtotalLiquidoItens - (payload.desconto_cents ?? 0) + (payload.acrescimo_cents ?? 0)).toBe(payload.total_cents);
    expect(PedidoAprovadoEvento.parse(payload).total_cents).toBe(38_317);

    // Mesmo cenário sem preco_unitario_item_cents (fallback por desconto_pct do item): resultado idêntico
    const semUnit = montarPedidoAprovado({
      pedido_uuid: '11111111-1111-4111-8111-111111111111',
      cliente_external_id: 'C01',
      vendedor_external_id: 'V01',
      condicao_pagamento_codigo: '30',
      criado_em: '2026-12-12T18:00:00.000Z',
      aprovado_em: '2026-12-12T18:00:01.000Z',
      observacao: null,
      desconto_pct: 2,
      acrescimo_pct: 0,
      itens: [
        { produto_external_id: 'P1', quantidade: 2, preco_tabela_cents: 15_000, desconto_pct: 3, total_cents: 28_518 },
        { produto_external_id: 'P2', quantidade: 3, preco_tabela_cents: 3_333, desconto_pct: 0, total_cents: 9_799 },
      ],
    });
    expect(semUnit.itens.map((i) => i.desconto_cents)).toEqual([900, 0]);
    expect(semUnit).toMatchObject({ desconto_cents: 782, desconto_total_cents: 1_682, total_cents: 38_317 });
  });

  it('RN-VEN-02 / RN-INT-08 (2B-00): 2 itens + desconto 3% no item 1 + acréscimo 2% no cabeçalho fecha em 39881 sem distorcer desconto do item', () => {
    const rev = revalidarPedido({
      perfil: 'vendedor',
      vendedor_id: 'v1',
      cliente_id: 'c1',
      carteira: ['c1'],
      desconto_pct: 0,
      acrescimo_pct: 2,
      precos: { p1: 15_000, p2: 3_333 },
      itens: [
        { product_id: 'p1', sku: 'P1', quantity: 2, desconto_pct: 3 },
        { product_id: 'p2', sku: 'P2', quantity: 3 },
      ],
      policy,
    });
    expect(rev.ok).toBe(true);
    if (!rev.ok) throw new Error('esperava ok');
    expect(rev.total_cents).toBe(39_881);

    const payload = montarPedidoAprovado({
      pedido_uuid: '22222222-2222-4222-8222-222222222222',
      cliente_external_id: 'C01',
      vendedor_external_id: 'V01',
      condicao_pagamento_codigo: '30',
      criado_em: '2026-12-12T18:00:00.000Z',
      aprovado_em: '2026-12-12T18:00:01.000Z',
      observacao: null,
      desconto_pct: rev.desconto_pct,
      acrescimo_pct: rev.acrescimo_pct,
      desconto_valor_cents: rev.desconto_valor_cents,
      acrescimo_valor_cents: rev.acrescimo_valor_cents,
      itens: rev.itens.map((it) => ({
        produto_external_id: it.sku,
        quantidade: it.quantidade_base,
        preco_tabela_cents: it.preco_tabela_cents,
        preco_unitario_item_cents: it.preco_unitario_cents,
        total_cents: it.total_cents,
        unidade: 'UN',
        fator: it.fator,
        quantidade_venda: it.quantity,
        desconto_pct: it.desconto_pct,
        acrescimo_pct: it.acrescimo_pct,
      })),
    });

    expect(payload.itens[0]).toMatchObject({ preco_unitario_cents: 15_000, desconto_cents: 900, acrescimo_cents: 0, total_cents: 29_682 });
    expect(payload.itens[1]).toMatchObject({ preco_unitario_cents: 3_333, desconto_cents: 0, acrescimo_cents: 0, total_cents: 10_199 });
    expect(payload).toMatchObject({
      desconto_pct: 0,
      acrescimo_pct: 2,
      desconto_cents: 0,
      acrescimo_cents: 782,
      desconto_total_cents: 900,
      acrescimo_total_cents: 782,
      total_cents: 39_881,
    });
    const subtotalLiquidoItens = payload.itens.reduce((s, i) => s + i.quantidade * i.preco_unitario_cents - i.desconto_cents + (i.acrescimo_cents ?? 0), 0);
    expect(subtotalLiquidoItens).toBe(39_099);
    expect(subtotalLiquidoItens - (payload.desconto_cents ?? 0) + (payload.acrescimo_cents ?? 0)).toBe(payload.total_cents);
    expect(PedidoAprovadoEvento.parse(payload).total_cents).toBe(39_881);
  });

  it('RN-VEN-02 / RN-VEN-15 (2B-00): embalagem CX com desconto no item e desconto em R$ no cabeçalho fecha ao centavo sem dupla contagem', () => {
    const payload = montarPedidoAprovado({
      pedido_uuid: '33333333-3333-4333-8333-333333333333',
      cliente_external_id: 'C01',
      vendedor_external_id: 'V01',
      condicao_pagamento_codigo: '30',
      criado_em: '2026-12-12T18:00:00.000Z',
      aprovado_em: '2026-12-12T18:00:01.000Z',
      observacao: null,
      desconto_pct: 5,
      acrescimo_pct: 0,
      desconto_valor_cents: 270,
      itens: [
        {
          produto_external_id: 'P-CX',
          quantidade: 24,
          fator: 12,
          unidade: 'CX',
          quantidade_venda: 2,
          preco_tabela_cents: 3_000,
          preco_unitario_item_cents: 2_700,
          desconto_pct: 10,
          acrescimo_pct: 0,
          total_cents: 5_130,
        },
      ],
    });
    expect(payload.itens[0]).toMatchObject({ preco_unitario_cents: 250, desconto_cents: 600, acrescimo_cents: 0, total_cents: 5_130 });
    expect(payload).toMatchObject({ desconto_pct: 5, desconto_cents: 270, acrescimo_cents: 0, desconto_total_cents: 870, total_cents: 5_130 });
    expect(24 * 250 - payload.itens[0]!.desconto_cents - (payload.desconto_cents ?? 0)).toBe(payload.total_cents);
  });
});

describe('T-0149 (RN-CORE-39): filial no aprovado@1', () => {
  it('RN-CORE-39: a filial do pedido segue até o payload da fila do ERP', () => {
    const e = montarPedidoAprovado({
      pedido_uuid: '11111111-1111-4111-8111-111111111111', cliente_external_id: null, vendedor_external_id: null, condicao_pagamento_codigo: null,
      criado_em: '2026-11-01T14:00:00.000Z', aprovado_em: '2026-11-01T14:00:01.000Z', observacao: null,
      filial: { codigo: '02', external_id: 'F02', nome: 'Filial 2', padrao: false },
      itens: [{ produto_external_id: 'P1', quantidade: 1, preco_tabela_cents: 100, total_cents: 100 }],
    });
    expect(e.filial).toEqual({ codigo: '02', external_id: 'F02', nome: 'Filial 2', padrao: false });
    expect(PedidoAprovadoEvento.parse(e).filial).toMatchObject({ codigo: '02' });
  });
});

describe('RN-VEN-33: conteúdo canônico do envio (hash_envio)', () => {
  it('RN-VEN-33: a ordem das chaves e o total informativo do aparelho não mudam o conteúdo', async () => {
    const { conteudoDoEnvio } = await import('./aprovacao');
    const a = conteudoDoEnvio({ id: 'x', customer_id: 'c', items: [{ product_id: 'p', quantity: 2 }], total_cents: 100, discount_pct: 4 });
    const b = conteudoDoEnvio({ discount_pct: 4, total_cents: 999, items: [{ quantity: 2, product_id: 'p' }], customer_id: 'c', id: 'x' });
    expect(a).toBe(b);
  });
  it('RN-VEN-33: quantidade diferente muda o conteúdo (reenvio com outro conteúdo = conflito)', async () => {
    const { conteudoDoEnvio } = await import('./aprovacao');
    expect(conteudoDoEnvio({ items: [{ product_id: 'p', quantity: 2 }] })).not.toBe(conteudoDoEnvio({ items: [{ product_id: 'p', quantity: 3 }] }));
  });
});

describe('RN-PRO-01 / matriz §2: perfil que cria pedido pelo aparelho', () => {
  it('RN-PRO-01: promotor recebe 403 RN-PRO-01', async () => {
    const { recusaDePerfil } = await import('./aprovacao');
    expect(recusaDePerfil('vendedor', false, true)).toMatchObject({ codigo: 'RN-PRO-01', http: 403 });
  });
  it('matriz §2: só o vendedor cria pelo aparelho nesta fatia; supervisor recebe PERFIL_SEM_ACESSO', async () => {
    const { recusaDePerfil } = await import('./aprovacao');
    expect(recusaDePerfil('vendedor', false, false)).toBeNull();
    expect(recusaDePerfil('supervisor', false, false)).toMatchObject({ codigo: 'PERFIL_SEM_ACESSO', http: 403 });
  });
});

describe('situacaoDoEnvio (RN-VEN-33, RN-VEN-30: reenvio do pedido devolvido abre o ciclo seguinte)', () => {
  const eu = 'u1';
  const existente = (status: string, hash: string | null = 'h1', dono = eu) => ({ dono_id: dono, status, hash_envio: hash });
  it('RN-VEN-33: pedido que o servidor nunca viu é novo', () => {
    expect(situacaoDoEnvio({ existente: undefined, eu, hash: 'h1' })).toBe('novo');
  });
  it('RN-VEN-33: o mesmo envio de novo (mesmo hash) é idempotente, também depois da devolução', () => {
    expect(situacaoDoEnvio({ existente: existente('pending_approval'), eu, hash: 'h1' })).toBe('idempotente');
    expect(situacaoDoEnvio({ existente: existente('rejected'), eu, hash: 'h1' })).toBe('idempotente');
    expect(situacaoDoEnvio({ existente: existente('approved', null), eu, hash: 'h2' })).toBe('idempotente');
  });
  it('RN-VEN-30: pedido devolvido (rejected) reenviado com conteúdo corrigido é reenvio (ciclo seguinte)', () => {
    expect(situacaoDoEnvio({ existente: existente('rejected'), eu, hash: 'h2' })).toBe('reenvio');
  });
  it('RN-VEN-33: outro conteúdo em pedido que não foi devolvido (pendente, aprovado, cancelado) é conflito', () => {
    for (const status of ['pending_approval', 'approved', 'cancelled', 'sent_to_erp', 'integrated']) expect(situacaoDoEnvio({ existente: existente(status), eu, hash: 'h2' }), status).toBe('conflito');
  });
  it('RN-VEN-33: o id é de quem criou; outro usuário recebe id em uso, mesmo no pedido devolvido', () => {
    expect(situacaoDoEnvio({ existente: existente('rejected', 'h1', 'outro'), eu, hash: 'h2' })).toBe('id_em_uso');
  });
});

describe('RN-VEN-10 e RN-GES-04: ninguém aprova o próprio pedido; o motivo sobe um nível', () => {
  it('o nível mínimo de quem decide o pedido do autor', () => {
    expect(nivelMinimoDoAutor('supervisor')).toBe('gerente');
    expect(nivelMinimoDoAutor('gerente')).toBe('analista');
    expect(nivelMinimoDoAutor('vendedor')).toBeNull();
  });
  it('supervisor autor: motivo no nível supervisor vai ao gerente; o que já era gerente fica', () => {
    const r = elevarAoNivelDoAutor([{ motivo: 'credito', nivel: 'supervisor', texto: 'a' }, { motivo: 'inadimplencia', nivel: 'gerente', texto: 'b' }], 'supervisor');
    expect(r.map((a) => a.nivel)).toEqual(['gerente', 'gerente']);
  });
  it('gerente autor: motivo no nível gerente vai ao analista', () => {
    expect(elevarAoNivelDoAutor([{ motivo: 'credito', nivel: 'gerente', texto: 'a' }], 'gerente')[0]?.nivel).toBe('analista');
  });
  it('vendedor autor: nada muda', () => {
    const a = [{ motivo: 'credito' as const, nivel: 'supervisor' as const, texto: 'a' }];
    expect(elevarAoNivelDoAutor(a, 'vendedor')).toEqual(a);
  });
});

describe('RN-VEN-20: estoque insuficiente com a ação aprovacao abre a aprovação do motivo estoque', () => {
  it('RN-VEN-20: niveisDosParametros lê aprovacao.estoque_nivel e o padrão é gerente, também com valor inválido', () => {
    expect(niveisDosParametros({}).estoque).toBe('gerente');
    expect(niveisDosParametros({ 'aprovacao.estoque_nivel': 'analista' }).estoque).toBe('analista');
    expect(niveisDosParametros({ 'aprovacao.estoque_nivel': 'diretor' }).estoque).toBe('gerente');
  });
  it('RN-VEN-20: só com falta de estoque e a ação aprovacao há aprovação por estoque', () => {
    expect(aprovacoesDeEstoque({ falta: true, acao: 'aprovacao', nivel: 'supervisor' })).toEqual([{ motivo: 'estoque', nivel: 'supervisor', texto: 'Item acima do estoque da filial: aguardando supervisor' }]);
    expect(aprovacoesDeEstoque({ falta: false, acao: 'aprovacao', nivel: 'gerente' })).toEqual([]);
    expect(aprovacoesDeEstoque({ falta: true, acao: 'avisar', nivel: 'gerente' })).toEqual([]);
    expect(aprovacoesDeEstoque({ falta: true, acao: 'orcamento', nivel: 'gerente' })).toEqual([]);
  });
  it('RN-VEN-20: o pedido dentro da alçada, com estoque por aprovação, vai para pending_approval com o motivo estoque', () => {
    const r = revalidarPedido(entrada({ parametros: { estoque_insuficiente_acao: 'aprovacao' }, falta_estoque: true }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.status).toBe('pending_approval');
      expect(r.motivos).toEqual(['estoque']);
      expect(r.nivel).toBe('gerente');
    }
  });
  it('RN-VEN-20: sem a entrada de estoque o pedido segue aprovado sozinho (avisar)', () => {
    const r = revalidarPedido(entrada());
    expect(r.ok && r.status).toBe('approved');
  });
});

describe('RN-VEN-12: ação do crédito dentro do revalidarPedido', () => {
  const financeiro = { limite_informado: true, disponivel_cents: 0, maior_atraso_dias: 0, limite_dias: 5 };
  it('RN-VEN-12: crédito excedido com credito_excedido_acao avisar não abre aprovação; com aprovacao (padrão) abre', () => {
    const base = { financeiro, prazo_medio_dias: 28 };
    const padrao = revalidarPedido(entrada(base));
    expect(padrao.ok && padrao.motivos).toEqual(['credito']);
    const avisar = revalidarPedido(entrada({ ...base, parametros: { credito_excedido_acao: 'avisar' } }));
    expect(avisar.ok && avisar.status).toBe('approved');
  });
});

describe('T-0165 (O1): combinarObservacoesParaPersistencia e separarObservacoesCombinadas (ida e volta)', () => {
  it('reconstitui observacao e observacao_entrega de 500+500 chars sem perda nem truncamento', () => {
    const p = 'A'.repeat(500);
    const e = 'B'.repeat(500);
    const combinada = combinarObservacoesParaPersistencia(p, e);
    expect(separarObservacoesCombinadas(combinada)).toEqual({ observacao: p, observacao_entrega: e });
  });
  it('trata somente entrega, somente pedido, multiline e vazios', () => {
    expect(separarObservacoesCombinadas(combinarObservacoesParaPersistencia(null, 'Portão lateral'))).toEqual({
      observacao: null,
      observacao_entrega: 'Portão lateral',
    });
    expect(separarObservacoesCombinadas('Linha 1\nLinha 2\nEntrega: Docas')).toEqual({
      observacao: 'Linha 1\nLinha 2',
      observacao_entrega: 'Docas',
    });
    expect(separarObservacoesCombinadas('Somente pedido')).toEqual({
      observacao: 'Somente pedido',
      observacao_entrega: null,
    });
    expect(separarObservacoesCombinadas('   ')).toEqual({ observacao: null, observacao_entrega: null });
  });
});
