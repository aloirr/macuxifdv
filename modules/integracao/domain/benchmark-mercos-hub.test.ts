import { describe, expect, it, vi } from 'vitest';
import {
  ClientePayload,
  PrazoPagamentoPayload,
  PrazoPagamentoPayloadV2,
  ProdutoPayload,
  RetornoErp,
  STATUS_RETORNO_ESTORNO_FATURAMENTO,
} from '../contracts';
import { aplicarEstornoFaturamentoHub, type NotaRegistradaHub, type PedidoNaFila } from './index';
import { consultarFotosHashHub } from '../api/rotas-fotos-hash';

const UUID_PEDIDO = '11111111-1111-4111-8111-111111111111';
const UUID_PRODUTO = '22222222-2222-4222-8222-222222222222';
const BASE = { external_id: 'EXT-1', alterado_em: '2026-12-06T09:00:00Z' };
const HASH_A = 'a'.repeat(64);

function pedidoNaFilaBase(): PedidoNaFila {
  return {
    pedido_uuid: UUID_PEDIDO,
    estado: 'faturado_total',
    payload: {
      versao_contrato: 'v1',
      pedido_uuid: UUID_PEDIDO,
      cliente_external_id: 'CLI-1',
      vendedor_external_id: 'VEND-1',
      condicao_pagamento_erp: '30',
      criado_em: '2026-12-06T08:00:00Z',
      aprovado_em: '2026-12-06T08:05:00Z',
      itens: [
        { sequencia: 1, produto_external_id: 'SKU-1', quantidade: 10, preco_unitario_cents: 10_000, desconto_pct: 0, desconto_cents: 0, total_cents: 100_000 },
        { sequencia: 2, produto_external_id: 'SKU-2', quantidade: 5, preco_unitario_cents: 10_000, desconto_pct: 0, desconto_cents: 0, total_cents: 50_000 },
      ],
      desconto_total_cents: 0,
      total_cents: 150_000,
      tentativa: 1,
    },
    retencao_codigo: null,
    enviado_em: '2026-12-06T08:10:00Z',
    tentativas: 1,
    numero_erp: 'PV-900',
    motivo: null,
    notas_aplicadas: [
      { numero: '1001', serie: '1' },
      { numero: '1002', serie: '1' },
    ],
    itens_faturados_acumulados: {
      1: { quantidade: 10, valor_cents: 100_000 },
      2: { quantidade: 5, valor_cents: 50_000 },
    },
    removido_em: null,
  };
}

const NOTAS_REGISTRADAS: NotaRegistradaHub[] = [
  {
    id: 'nota-1',
    numero_nf: '1001',
    serie_nf: '1',
    itens_json: [{ sequencia: 1, produto_external_id: 'SKU-1', quantidade: 6, valor_cents: 60_000 }],
    cancelada_em: null,
  },
  {
    id: 'nota-2',
    numero_nf: '1002',
    serie_nf: '1',
    itens_json: [
      { sequencia: 1, produto_external_id: 'SKU-1', quantidade: 4, valor_cents: 40_000 },
      { sequencia: 2, produto_external_id: 'SKU-2', quantidade: 5, valor_cents: 50_000 },
    ],
    cancelada_em: null,
  },
];

describe('Benchmark Mercos no Hub de Integração (4 recursos aditivos)', () => {
  it('Item 1: PrazoPagamentoPayload (v1 e v2) aceita valor_minimo_cents aditivo >= 0 e recusa negativo', () => {
    const v1 = PrazoPagamentoPayload.parse({
      ...BASE,
      forma_external_id: 'BOL',
      codigo: '30-60',
      parcelas_dias: [30, 60],
      valor_minimo_cents: 150_000,
    });
    expect(v1.valor_minimo_cents).toBe(150_000);

    const v2 = PrazoPagamentoPayloadV2.parse({
      ...BASE,
      forma_external_id: 'BOL',
      codigo: '30-60',
      descricao: '30/60 dias',
      parcelas_dias: [30, 60],
      prazo_medio_dias: 45,
      valor_minimo_cents: 250_000,
    });
    expect(v2.valor_minimo_cents).toBe(250_000);

    expect(
      PrazoPagamentoPayload.safeParse({
        ...BASE,
        forma_external_id: 'BOL',
        codigo: '30',
        parcelas_dias: [30],
        valor_minimo_cents: -10,
      }).success,
    ).toBe(false);
  });

  it('Item 2: ProdutoPayload aceita fotos com sha256 e consultarFotosHashHub retorna hashes via consulta opcional', async () => {
    const prod = ProdutoPayload.parse({
      ...BASE,
      sku: 'SKU-1',
      nome: 'Pastilha Freio',
      unidade: 'UN',
      fotos: [{ ordem: 1, principal: true, sha256: HASH_A.toUpperCase() }],
    });
    expect(prod.fotos?.[0]?.sha256).toBe(HASH_A);

    const resposta = await consultarFotosHashHub({
      params: { produto_id: UUID_PRODUTO },
      conector: { escopos: ['integracao.v1'] },
      comTenant: async (fn: (db: unknown, tx: unknown) => unknown) =>
        fn(
          {},
          {
            consultar: vi.fn(async () => ({
              produto_id: UUID_PRODUTO,
              total_fotos: 1,
              hashes: [HASH_A],
              fotos: [
                {
                  midia_id: '33333333-3333-4333-8333-333333333333',
                  arquivo_id: '44444444-4444-4444-8444-444444444444',
                  ordem: 1,
                  principal: true,
                  sha256: HASH_A,
                },
              ],
            })),
          },
        ),
    } as never);
    expect(resposta.hashes).toEqual([HASH_A]);
    expect(resposta.total_fotos).toBe(1);
  });

  it('Item 3: ClientePayload aceita restringir_categorias e categorias_liberadas aditivos', () => {
    const cli = ClientePayload.parse({
      ...BASE,
      razao_social: 'Auto Peças Manaus Ltda',
      restringir_categorias: true,
      categorias_liberadas: ['CAT-FREIOS', 'CAT-FILTROS'],
    });
    expect(cli.restringir_categorias).toBe(true);
    expect(cli.categorias_liberadas).toEqual(['CAT-FREIOS', 'CAT-FILTROS']);
  });

  it('Item 4 (RN-INT-38): estorno reversível de NF recalcula acumulado, notas_aplicadas e status automaticamente', () => {
    const retornoParseado = RetornoErp.parse({
      versao_contrato: 'v1',
      pedido_uuid: UUID_PEDIDO,
      status: STATUS_RETORNO_ESTORNO_FATURAMENTO,
      estorno_nota: { numero_nf: '1002', serie_nf: '1', motivo: 'Cancelamento SEFAZ' },
      ocorrido_em: '2026-12-06T09:10:00Z',
    });
    expect(retornoParseado.status).toBe('faturamento_estornado');

    // Estorna NF 1002 -> mantém NF 1001 ativa e status volta de faturado_total para faturado_parcial
    const r1 = aplicarEstornoFaturamentoHub(pedidoNaFilaBase(), NOTAS_REGISTRADAS, retornoParseado as never);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.repetido).toBe(false);
    expect(r1.publicar).toBe(true);
    expect(r1.atualizacao.estado).toBe('faturado_parcial');
    expect(r1.atualizacao.posicao_operacional).toBe('faturado_parcial');
    expect(r1.atualizacao.notas_aplicadas).toEqual([{ numero: '1001', serie: '1' }]);
    expect(r1.atualizacao.itens_faturados_acumulados).toEqual({ 1: { quantidade: 6, valor_cents: 60_000 } });

    // Reenvio da mesma NF já cancelada = idempotente (repetido: true, publicar: false)
    const notasPos1: NotaRegistradaHub[] = [
      NOTAS_REGISTRADAS[0]!,
      { ...NOTAS_REGISTRADAS[1]!, cancelada_em: '2026-12-06T09:10:00Z' },
    ];
    const rRep = aplicarEstornoFaturamentoHub(
      { ...pedidoNaFilaBase(), ...r1.atualizacao },
      notasPos1,
      retornoParseado as never,
    );
    expect(rRep.ok).toBe(true);
    if (rRep.ok) {
      expect(rRep.repetido).toBe(true);
      expect(rRep.publicar).toBe(false);
    }

    // Estorna NF 1001 (última ativa) -> zera acumulado e volta para estado 'integrado' / 'liberado'
    const retorno2 = RetornoErp.parse({
      versao_contrato: 'v1',
      pedido_uuid: UUID_PEDIDO,
      status: STATUS_RETORNO_ESTORNO_FATURAMENTO,
      estorno_nota: { numero_nf: '1001', serie_nf: '1', motivo: 'Cancelamento total' },
      ocorrido_em: '2026-12-06T09:20:00Z',
    });
    const r2 = aplicarEstornoFaturamentoHub(
      { ...pedidoNaFilaBase(), ...r1.atualizacao },
      notasPos1,
      retorno2 as never,
    );
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.atualizacao.estado).toBe('integrado');
    expect(r2.atualizacao.posicao_operacional).toBe('liberado');
    expect(r2.atualizacao.notas_aplicadas).toEqual([]);
    expect(r2.atualizacao.itens_faturados_acumulados).toEqual({});
  });
});
