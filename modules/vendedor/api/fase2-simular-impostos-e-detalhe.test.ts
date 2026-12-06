import { describe, expect, it } from 'vitest';
import { ErroHttpModulo, type ContextoRota } from '@macuxi/platform-sdk';
import { paraItem, paraOrder, type LinhaItem, type LinhaPedido } from './mapeamento';
import { rotaSimularImpostosPedido } from './pedidos';

function ctxSimulacao(perfil: string, corpo: unknown): ContextoRota {
  return {
    usuario: {
      id: '00000000-0000-4000-8000-000000000001',
      tenant_id: '00000000-0000-4000-8000-000000000002',
      perfil,
      permissoes: ['pedido.criar'],
      filial_ids: [],
    },
    corpo,
    params: {},
    query: {},
    cabecalhos: {},
    ip: '127.0.0.1',
    fuso: () => 'America/Manaus',
    parametros: () => ({}),
    transacao: async () => {
      throw new Error('não deveria abrir transação');
    },
  } as unknown as ContextoRota;
}

describe('T-0246 + Regra 7: POST /v1/vendedor/pedidos/simular-impostos', () => {
  it('calcula ICMS-ST, IPI e SUFRAMA em centavos inteiros para vendedor (200)', async () => {
    const res = (await rotaSimularImpostosPedido.executar(
      ctxSimulacao('vendedor', {
        itens: [
          {
            sequencia: 1,
            produto_codigo: 'BAP-100',
            quantidade: 2,
            subtotal_cents: 50_000,
            aliquota_st_bps: 1000,
            aliquota_ipi_bps: 500,
            desconto_suframa_bps: 700,
          },
        ],
      }),
    )) as {
      origem: string;
      subtotal_mercadorias_cents: number;
      v_icms_st_cents: number;
      v_ipi_cents: number;
      v_desconto_suframa_cents: number;
      total_com_impostos_cents: number;
    };

    expect(res.origem).toBe('local');
    expect(res.subtotal_mercadorias_cents).toBe(50_000);
    expect(res.v_icms_st_cents).toBe(5_000);
    expect(res.v_ipi_cents).toBe(2_500);
    expect(res.v_desconto_suframa_cents).toBe(3_500);
    expect(res.total_com_impostos_cents).toBe(54_000);
  });

  it('bloqueia Promotor com HTTP 403 (Regra 7)', async () => {
    await expect(
      rotaSimularImpostosPedido.executar(
        ctxSimulacao('promotor', {
          itens: [{ subtotal_cents: 10_000 }],
        }),
      ),
    ).rejects.toSatisfy((err: unknown) => err instanceof ErroHttpModulo && err.status === 403);
  });
});

describe('T-0242 + T-0246: mapeamento paraOrder e paraItem preserva campos da Fase 1/2 sem quebrar legado', () => {
  const basePedido: LinhaPedido = {
    id: '00000000-0000-4000-8000-000000000010',
    numero: 'PED-2026-0001',
    cliente_id: '00000000-0000-4000-8000-000000000020',
    cliente_nome: 'Auto Peças Manaus',
    cliente_resumo: null,
    tabela_preco_id: null,
    vendedor_id: '00000000-0000-4000-8000-000000000030',
    vendedor_nome: 'João Vendedor',
    status: 'integrated',
    condicao_pagamento: '30/60',
    condicao_pagamento_descricao: '30/60',
    desconto_pct: 0,
    total_tabela_cents: 100_000,
    total_cents: 100_000,
    nivel_aprovacao: null,
    motivos_aprovacao: null,
    motivo_rejeicao: null,
    numero_erp: 'ERP-77',
    criado_no_aparelho_em: null,
    recebido_em: '2026-12-06T00:00:00.000Z',
    created_at: '2026-12-06T00:00:00.000Z',
    updated_at: '2026-12-06T00:05:00.000Z',
    itens: 1,
    unidades: 10,
  };

  it('inclui posicao_operacional, criticas_erp, itens_cortados_erp e impostos por fora quando preenchidos', () => {
    const order = paraOrder(
      {
        ...basePedido,
        posicao_operacional: 'em_separacao',
        criticas_erp: [{ codigo: 'EST-01', severidade: 'aviso', mensagem: 'Corte parcial no item 1', registrado_em: '2026-12-06T00:05:00.000Z' }],
        itens_cortados_erp: [
          { sequencia: 1, produto_external_id: 'BAP-10', quantidade_pedida: 10, quantidade_atendida: 8, quantidade_cortada: 2, motivo: 'Falta parcial' },
        ],
        v_icms_st_cents: 8_030,
        v_ipi_cents: 3_000,
        v_desconto_suframa_cents: 7_000,
        impostos_origem: 'erp_retorno',
      },
      {},
    );

    expect(order.posicao_operacional).toBe('em_separacao');
    expect(order.criticas_erp).toHaveLength(1);
    expect(order.itens_cortados_erp).toHaveLength(1);
    expect(order.v_icms_st_cents).toBe(8_030);
    expect(order.v_ipi_cents).toBe(3_000);
    expect(order.v_desconto_suframa_cents).toBe(7_000);
    expect(order.impostos_origem).toBe('erp_retorno');
  });

  it('omite chaves opcionais de imposto quando nulas para retrocompatibilidade', () => {
    const order = paraOrder(
      {
        ...basePedido,
        v_icms_st_cents: null,
        v_ipi_cents: null,
        v_desconto_suframa_cents: null,
        impostos_origem: null,
      },
      {},
    );
    expect('v_icms_st_cents' in order).toBe(false);
    expect('v_ipi_cents' in order).toBe(false);
    expect('v_desconto_suframa_cents' in order).toBe(false);
    expect('impostos_origem' in order).toBe(false);

    const itemBase: LinhaItem = {
      id: '00000000-0000-4000-8000-000000000099',
      produto_id: '00000000-0000-4000-8000-000000000098',
      produto_sku: 'BAP-10',
      produto_nome: 'Filtro',
      quantidade: 2,
      preco_tabela_cents: 5_000,
      desconto_pct: 0,
      total_cents: 10_000,
      v_icms_st_cents: 800,
      v_ipi_cents: 300,
      v_desconto_suframa_cents: 700,
    };
    const mapped = paraItem(itemBase);
    expect(mapped.v_icms_st_cents).toBe(800);
    expect(mapped.v_ipi_cents).toBe(300);
    expect(mapped.v_desconto_suframa_cents).toBe(700);
  });
});
