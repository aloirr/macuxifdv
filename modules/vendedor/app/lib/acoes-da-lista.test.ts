import { describe, expect, it } from 'vitest';
import { acoesDaLinha, apresentacaoDaIa, opcoesDaFolhaDeAcoes, rotuloAcessivelDoBotaoAcoes, tituloDaFolhaDeAcoes } from './acoes-da-lista';
import type { PedidoDaLista } from './pedidos';
import { textoCancelarDocumento } from './textos-pedido';

const agora = new Date('2026-11-24T15:00:00Z');
const pode = { criar: true, editar: true, cancelar: true };
const linha = (x: Partial<PedidoDaLista>): PedidoDaLista => ({ status: 'received', items_count: 3, local: false, local_error: '', ...x }) as PedidoDaLista;

describe('Ação de IA na lista de pedidos dos dois apps', () => {
  it.each([[320, 1], [360, 1], [390, 1.3], [430, 1.5]])('em %i dp com escala %f, usa a linha inteira', (largura, escala) => {
    expect(apresentacaoDaIa(largura, escala)).toEqual({ naLinha: false, rotulo: 'Gerar orçamento com IA' });
  });
  it('aproveita a linha de filtros quando cabe e abrevia o texto só se necessário', () => {
    expect(apresentacaoDaIa(390, 1)).toEqual({ naLinha: true, rotulo: 'Orçamento com IA' });
    expect(apresentacaoDaIa(430, 1)).toEqual({ naLinha: true, rotulo: 'Gerar orçamento com IA' });
  });
});

describe('RN-VEN-48: ações da linha da aba Pedidos', () => {
  const menu = (pedido: PedidoDaLista) => opcoesDaFolhaDeAcoes(acoesDaLinha(pedido, { agora, pode, comAcoes: true }), pedido);
  it.each(['received', 'pending_approval', 'approved', 'rejected'] as const)('RN-VEN-31: em %s, menu e confirmação dizem Cancelar pedido', (status) => {
    const pedido = linha({ status, tipo: 'pedido', number: '000003' });
    const opcoes = menu(pedido);
    expect(opcoes.map((x) => x.rotulo)).toEqual(['Duplicar', 'Cancelar pedido']);
    expect(opcoes[1]).toEqual({ id: 'excluir', perigo: true, rotulo: textoCancelarDocumento({ ehOrcamento: false, naFila: false, titulo: tituloDaFolhaDeAcoes(pedido) }).confirmar });
  });
  it('RN-VEN-48: pedido enviado ao ERP: só Duplicar', () => {
    expect(menu(linha({ status: 'sent_to_erp' })).map((o) => o.rotulo)).toEqual(['Duplicar']);
  });
  it('RN-VEN-48: pedido salvo (rascunho) oferece Enviar pedido, Editar, Duplicar e Excluir (perigo)', () => {
    const o = menu(linha({ status: 'draft' }));
    expect(o.map((x) => x.rotulo)).toEqual(['Enviar pedido', 'Editar', 'Duplicar', 'Excluir']);
    expect(o[3]).toMatchObject({ perigo: true });
  });
  it('RN-VEN-48: orçamento em aberto converte e nunca envia', () => {
    const orcamento = linha({ tipo: 'orcamento', status: 'received', validade_ate: '2026-12-31T00:00:00Z', situacao_orcamento: 'aberto' });
    const a = acoesDaLinha(orcamento, { agora, pode, comAcoes: true });
    expect(a.converter).toBe(true);
    expect(a.enviar).toBe(false);
    expect(menu(orcamento).at(-1)).toEqual({ id: 'excluir', perigo: true, rotulo: 'Cancelar orçamento' });
  });
  it('RN-VEN-48: trocar o rótulo não oferece cancelamento sem permissão ou enquanto a fila aguarda', () => {
    const pedido = linha({ status: 'received' });
    const semCancelar = acoesDaLinha(pedido, { agora, pode: { ...pode, cancelar: false }, comAcoes: true });
    expect(opcoesDaFolhaDeAcoes(semCancelar, pedido).map((o) => o.id)).toEqual(['duplicar']);
    expect(menu(linha({ status: 'queued', local: true })).map((o) => o.id)).not.toContain('excluir');
    expect(menu(linha({ status: 'queued', local: true, local_failed: true })).at(-1)).toEqual({ id: 'excluir', perigo: true, rotulo: 'Cancelar pedido' });
  });
  it('regra 7: promotor e Gestão (outro vendedor) não têm ação', () => {
    expect(acoesDaLinha(linha({ status: 'draft' }), { agora, pode: { criar: false, editar: false, cancelar: false }, comAcoes: true }).lista).toEqual([]);
    expect(acoesDaLinha(linha({ status: 'draft' }), { agora, pode, comAcoes: false }).lista).toEqual([]);
  });
  it('RN-VEN-48: o título da folha é o item (número) ou a razão do cliente', () => {
    expect(tituloDaFolhaDeAcoes(linha({ number: '000123', tipo: 'pedido' }))).toBe('Pedido 000123');
    expect(tituloDaFolhaDeAcoes(linha({ number: '000045', tipo: 'orcamento' }))).toBe('Orçamento 000045');
    expect(tituloDaFolhaDeAcoes(linha({ number: '', customer_name: 'Mercado Boa Vista' }))).toBe('Mercado Boa Vista');
    expect(rotuloAcessivelDoBotaoAcoes(linha({ number: '000123', tipo: 'pedido' }))).toBe('Ações do pedido 000123');
    expect(rotuloAcessivelDoBotaoAcoes(linha({ number: '', customer_name: 'Mercado Boa Vista' }))).toBe('Ações de Mercado Boa Vista');
  });
});
