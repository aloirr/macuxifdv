/**
 * Testes unitários puros do Consumidor REST do Macuxi ERP
 * (ADR 0089 §§3.1–3.3; RN-INT-27, RN-INT-28, RN-INT-29, RN-INT-31, RN-INT-32).
 */
import { describe, expect, it } from 'vitest';
import { EVENTO_ERP_PRODUTO_ATUALIZADO, ProdutoPayload, ProdutoUnidadePayload, type ClienteParaErp, type PedidoParaErp } from '../contracts';
import {
  avaliarElegibilidadeDeltaErp,
  cadenciaEfetivaRecursoErp,
  calcularBackoffConsumidorErp,
  calcularProximoWatermarkErp,
  classificarErroHttpErp,
  extrairClienteUuidPreCadastro,
  montarIdempotencyKeyCancelarPedidoErp,
  montarIdempotencyKeyPedidoErp,
  montarIdempotencyKeyPreCadastroErp,
  montarRequisicaoEnvioPedidoErp,
  montarRequisicaoEnvioPreCadastroErp,
  normalizarUrlBaseErp,
  traduzirRegistroErpRestParaHub,
  traduzirRetornoPedidoRestParaHub,
  traduzirRetornoPreCadastroRestParaHub,
} from './consumidor-erp';

const AGORA_ISO = '2026-12-04T15:00:00.000Z';
const PEDIDO_UUID = '11111111-1111-4111-8111-111111111111';
const CLIENTE_UUID = '22222222-2222-4222-8222-222222222222';

describe('RN-INT-28: normalização de URL base da conexão ERP', () => {
  it('RN-INT-28: normaliza URL base HTTPS removendo barras finais redundantes', () => {
    expect(normalizarUrlBaseErp('https://erp.macuxifdv.com.br///')).toBe('https://erp.macuxifdv.com.br');
    expect(normalizarUrlBaseErp('  https://erp.macuxifdv.com.br/api/  ')).toBe('https://erp.macuxifdv.com.br/api');
  });
});

describe('RN-INT-29: tradutor canônico ERP REST (ADR 0027) -> pipeline único do Hub FDV', () => {
  it('RN-INT-29: traduz produto removendo custo_cents (RN-CORE-18) e desdobrando unidades[] em produto_unidade', () => {
    const traduzidos = traduzirRegistroErpRestParaHub(
      'produtos',
      {
        id: 'erp-prod-1',
        external_id: 'SKU-100',
        sku: 'SKU-100',
        nome: 'Filtro de Óleo',
        unidade: 'UN',
        custo_cents: 1500,
        preco_venda_cents: 3290,
        updated_at: '2026-12-04T14:55:00.000Z',
        ativo: true,
        unidades: [
          { external_id: 'SKU-100:CX', unidade: 'cx', fator: 12, padrao: false, updated_at: '2026-12-04T14:55:00.000Z' },
        ],
      },
      AGORA_ISO,
    );

    expect(traduzidos).toHaveLength(2);
    expect(traduzidos[0]).toMatchObject({
      entidade: 'produto',
      registro: {
        external_id: 'SKU-100',
        sku: 'SKU-100',
        nome: 'Filtro de Óleo',
        unidade: 'UN',
        preco_venda_cents: 3290,
        ativo: true,
      },
    });
    expect('custo_cents' in traduzidos[0]!.registro).toBe(false);
    expect(traduzidos[1]).toMatchObject({
      entidade: 'produto_unidade',
      registro: {
        external_id: 'SKU-100:CX',
        produto_external_id: 'SKU-100',
        unidade: 'CX',
        fator: 12,
      },
    });
  });

  it('Regressão 2B-01 / RN-INT-29: normaliza ean/caixa_master_ean/unidade.ean "SEM GTIN" (case-insensitive, espaços) ou vazio para null e valida em ProdutoPayload', () => {
    const casosSemGtin = ['SEM GTIN', '  sem gtin  ', 'Sem  Gtin', '', '   '];
    for (const [i, valor] of casosSemGtin.entries()) {
      const traduzidos = traduzirRegistroErpRestParaHub(
        'produtos',
        {
          id: `erp-prod-gtin-${i}`,
          external_id: `SKU-GTIN-${i}`,
          sku: `SKU-GTIN-${i}`,
          nome: `Produto Sem GTIN ${i}`,
          unidade: 'UN',
          ean: valor,
          caixa_master_ean: valor,
          updated_at: '2026-12-04T14:55:00.000Z',
          ativo: true,
          unidades: [
            { external_id: `SKU-GTIN-${i}:CX`, unidade: 'CX', fator: 6, ean: valor, updated_at: '2026-12-04T14:55:00.000Z' },
          ],
        },
        AGORA_ISO,
      );

      expect(traduzidos).toHaveLength(2);
      expect(traduzidos[0]!.registro.ean).toBeNull();
      expect(traduzidos[0]!.registro.caixa_master_ean).toBeNull();
      expect(traduzidos[1]!.registro.ean).toBeNull();

      const validadoProduto = ProdutoPayload.safeParse(traduzidos[0]!.registro);
      expect(validadoProduto.success).toBe(true);
      if (validadoProduto.success) {
        expect(validadoProduto.data.ean).toBeNull();
        expect(validadoProduto.data.caixa_master_ean).toBeNull();
      }
      const validadoUnidade = ProdutoUnidadePayload.safeParse(traduzidos[1]!.registro);
      expect(validadoUnidade.success).toBe(true);
      if (validadoUnidade.success) expect(validadoUnidade.data.ean).toBeNull();
    }

    // GTIN válido em fallback quando ean="SEM GTIN" é preservado; EAN numérico válido é preservado com trim
    const comFallbackGtin = traduzirRegistroErpRestParaHub(
      'produtos',
      {
        external_id: 'SKU-GTIN-OK',
        sku: 'SKU-GTIN-OK',
        nome: 'Produto Com GTIN',
        unidade: 'UN',
        ean: 'SEM GTIN',
        gtin: ' 7891234567890 ',
        updated_at: '2026-12-04T14:55:00.000Z',
      },
      AGORA_ISO,
    );
    expect(ProdutoPayload.parse(comFallbackGtin[0]!.registro).ean).toBe('7891234567890');

    // EAN inválido real (não é SEM GTIN nem vazio) continua sendo rejeitado pelo contrato
    const eanInvalido = traduzirRegistroErpRestParaHub(
      'produtos',
      {
        external_id: 'SKU-EAN-INV',
        sku: 'SKU-EAN-INV',
        nome: 'Produto EAN Inválido',
        unidade: 'UN',
        ean: '12345',
        updated_at: '2026-12-04T14:55:00.000Z',
      },
      AGORA_ISO,
    );
    expect(ProdutoPayload.safeParse(eanInvalido[0]!.registro).success).toBe(false);
  });

  it('RN-INT-29: preserva arvore_catalogo em produtos, aplica fallback em categoria, ignora recurso catalogo e preserva no evento de produto sem strip', () => {
    const arvore = ['Elétrica', 'Baterias', 'Linha Leve'];
    const comArvore = traduzirRegistroErpRestParaHub(
      'produtos',
      {
        id: 'erp-prod-arvore',
        external_id: 'SKU-BAT-1',
        sku: 'SKU-BAT-1',
        nome: 'Bateria 60Ah',
        unidade: 'UN',
        arvore_catalogo: arvore,
        updated_at: '2026-12-04T14:55:00.000Z',
        ativo: true,
      },
      AGORA_ISO,
    );
    expect(comArvore).toHaveLength(1);
    expect(comArvore[0]!.registro).toMatchObject({
      external_id: 'SKU-BAT-1',
      arvore_catalogo: arvore,
      categoria: 'Elétrica',
    });

    // Quando categoria vem explícita, mantém categoria e preserva arvore_catalogo
    const comCategoriaExplicita = traduzirRegistroErpRestParaHub(
      'produtos',
      {
        external_id: 'SKU-BAT-2',
        sku: 'SKU-BAT-2',
        nome: 'Bateria 70Ah',
        unidade: 'UN',
        categoria: 'Automotivo',
        arvore_catalogo: arvore,
        updated_at: '2026-12-04T14:55:00.000Z',
      },
      AGORA_ISO,
    );
    expect(comCategoriaExplicita[0]!.registro).toMatchObject({
      categoria: 'Automotivo',
      arvore_catalogo: arvore,
    });

    // arvore_catalogo: null limpa (preserva null); undefined não é emitido
    const limpando = traduzirRegistroErpRestParaHub(
      'produtos',
      {
        external_id: 'SKU-BAT-3',
        sku: 'SKU-BAT-3',
        nome: 'Bateria Sem Árvore',
        unidade: 'UN',
        arvore_catalogo: null,
        updated_at: '2026-12-04T14:55:00.000Z',
      },
      AGORA_ISO,
    );
    expect(limpando[0]!.registro.arvore_catalogo).toBeNull();

    // Recurso separado catalogo não gera mais catalogo_no no consumidor REST
    expect(
      traduzirRegistroErpRestParaHub(
        'catalogo' as Parameters<typeof traduzirRegistroErpRestParaHub>[0],
        { external_id: 'NO-1', codigo: 'ELE', nome: 'Elétrica', nivel: 1, updated_at: AGORA_ISO },
        AGORA_ISO,
      ),
    ).toEqual([]);

    // Contrato ProdutoPayload e EVENTO_ERP_PRODUTO_ATUALIZADO aceitam e preservam arvore_catalogo sem strip
    const produtoValidado = ProdutoPayload.parse(comArvore[0]!.registro);
    expect(produtoValidado.arvore_catalogo).toEqual(arvore);

    const eventoValidado = EVENTO_ERP_PRODUTO_ATUALIZADO.schema.parse({
      lote_id: PEDIDO_UUID,
      entidade: 'produto',
      external_id: 'SKU-BAT-1',
      acao: 'atualizado',
      hash: 'sha256-teste-arvore',
      registro: comArvore[0]!.registro,
      ocorrido_em: AGORA_ISO,
    });
    expect(eventoValidado.registro?.arvore_catalogo).toEqual(arvore);

    // Limite de 8 níveis em arvore_catalogo
    expect(
      ProdutoPayload.safeParse({
        ...comArvore[0]!.registro,
        arvore_catalogo: ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9'],
      }).success,
    ).toBe(false);
  });

  it('RN-INT-29: estoque agregado usa a filial como depósito e preserva o depósito explícito', () => {
    const estoque = (filial: string, saldo: number, deposito?: string) => traduzirRegistroErpRestParaHub('estoque', {
      id: filial + '-P1', filial_external_id: filial, produto_external_id: 'P1', saldo, deposito_external_id: deposito,
    }, AGORA_ISO)[0]!.registro;
    expect(estoque('F1', 10)).toMatchObject({ filial_external_id: 'F1', deposito_external_id: 'F1', saldo: 10 });
    expect(estoque('F2', 49)).toMatchObject({ filial_external_id: 'F2', deposito_external_id: 'F2', saldo: 49 });
    expect(estoque('F1', 0)).toMatchObject({ deposito_external_id: 'F1', saldo: 0 });
    expect(estoque('F1', 1, 'D1')).toMatchObject({ deposito_external_id: 'D1' });
  });

  it('RN-INF-19: usa valor, cliente e unidades da nota REST sem vincular pedido comercial local', () => {
    const [nota] = traduzirRegistroErpRestParaHub('notas-fiscais', {
      id: 'NF1', cliente_id: 'interno', cliente_external_id: 'CLI1', pedido_external_id: 'PV-1',
      valor_total_cents: 290, itens: [{ quantidade: 12500, quantidade_escala4: 12500, valor_total_cents: 290 }],
    }, AGORA_ISO);
    expect(nota!.registro).toMatchObject({ cliente_external_id: 'CLI1', total_cents: 290, itens: [{ quantidade: 1.25, total_cents: 290 }] });
    expect(nota!.registro.pedido_uuid).toBeUndefined();
  });

  it('RN-INT-29: propaga exclusão lógica (deleted_at !== null -> ativo: false)', () => {
    const traduzidos = traduzirRegistroErpRestParaHub(
      'clientes',
      {
        id: 'erp-cli-1',
        external_id: 'CLI-1',
        razao_social: 'Auto Peças Exemplo Ltda',
        ativo: true,
        updated_at: '2026-12-04T14:00:00.000Z',
        deleted_at: '2026-12-04T14:50:00.000Z',
      },
      AGORA_ISO,
    );
    expect(traduzidos).toHaveLength(1);
    expect(traduzidos[0]!.registro).toMatchObject({
      external_id: 'CLI-1',
      ativo: false,
      alterado_em: '2026-12-04T14:50:00.000Z',
    });
  });

  it('RN-INT-29: ignora notas fiscais de homologação sem conta_como_real=true e aceita produção/simuladas reais', () => {
    for (const status of ['rascunho', 'em_autorizacao', 'rejeitada', 'denegada']) {
      expect(traduzirRegistroErpRestParaHub('notas-fiscais', {
        id: 'nf-pendente', ambiente: 'producao', status, pedido_uuid: PEDIDO_UUID,
      }, AGORA_ISO)).toEqual([]);
    }
    const homolIgnorada = traduzirRegistroErpRestParaHub(
      'notas-fiscais',
      {
        id: 'nf-homol',
        cliente_external_id: 'CLI-1',
        numero: '100',
        serie: '1',
        ambiente: 'homologacao',
        conta_como_real: false,
        emitida_em: AGORA_ISO,
        total_cents: 5000,
      },
      AGORA_ISO,
    );
    expect(homolIgnorada).toEqual([]);

    const homolAcentuadaIgnorada = traduzirRegistroErpRestParaHub(
      'notas-fiscais',
      {
        id: 'nf-homol-acento',
        cliente_external_id: 'CLI-1',
        numero: '102',
        serie: '1',
        ambiente: 'Homologação',
        emitida_em: AGORA_ISO,
        total_cents: 5000,
      },
      AGORA_ISO,
    );
    expect(homolAcentuadaIgnorada).toEqual([]);

    const homolReal = traduzirRegistroErpRestParaHub(
      'notas-fiscais',
      {
        id: 'nf-sim-real',
        external_id: 'NF-101',
        cliente_external_id: 'CLI-1',
        numero: '101',
        serie: '1',
        ambiente: 'homologacao',
        conta_como_real: true,
        emitida_em: AGORA_ISO,
        total_cents: 9900,
      },
      AGORA_ISO,
    );
    expect(homolReal).toHaveLength(1);
    expect(homolReal[0]).toMatchObject({
      entidade: 'nota',
      registro: { external_id: 'NF-101', numero: '101', total_cents: 9900, cancelada: false },
    });
  });

  it('RN-INT-29: converte prazos-pagamento com parcelas_dias em texto ("28/56") e títulos pagos para situacao "baixado"', () => {
    const prazo = traduzirRegistroErpRestParaHub(
      'prazos-pagamento',
      {
        external_id: 'PRZ-28-56',
        forma_external_id: 'BOL',
        codigo: '28/56',
        descricao: '28/56 dias',
        parcelas_dias: '28/56',
        prazo_medio_dias: 42,
      },
      AGORA_ISO,
    );
    expect(prazo[0]!.registro).toMatchObject({
      external_id: 'PRZ-28-56',
      parcelas_dias: [28, 56],
      prazo_medio_dias: 42,
    });

    const titulo = traduzirRegistroErpRestParaHub(
      'titulos',
      {
        external_id: 'TIT-1',
        cliente_external_id: 'CLI-1',
        numero: '000123',
        vencimento: '2026-12-30',
        valor_cents: 10000,
        saldo_cents: 0,
        status: 'liquidado',
      },
      AGORA_ISO,
    );
    expect(titulo[0]!.registro).toMatchObject({ situacao: 'baixado' });
  });
});

describe('RN-INT-31: envio ativo FDV -> Macuxi ERP e tradução de retornos', () => {
  const pedidoExemplo: PedidoParaErp = {
    versao_contrato: 'v1',
    pedido_uuid: PEDIDO_UUID,
    cliente_external_id: 'CLI-1',
    vendedor_external_id: 'VEN-1',
    condicao_pagamento_erp: '30D',
    criado_em: '2026-12-04T14:00:00.000Z',
    aprovado_em: '2026-12-04T14:05:00.000Z',
    observacao: null,
    desconto_total_cents: 0,
    total_cents: 10000,
    tentativa: 1,
    itens: [
      {
        sequencia: 1,
        produto_external_id: 'SKU-100',
        quantidade: 2,
        preco_unitario_cents: 5000,
        desconto_cents: 0,
        total_cents: 10000,
      },
    ],
  };

  const clienteExemplo: ClienteParaErp = {
    cliente_uuid: CLIENTE_UUID,
    recebido_em: '2026-12-04T14:00:00.000Z',
    razao_social: 'Oficina Teste Ltda',
    nome_fantasia: 'Oficina Teste',
    documento: '11222333000181',
    inscricao_estadual: null,
    telefone: null,
    email: null,
    logradouro: 'Av Brasil',
    numero: '100',
    complemento: null,
    bairro: 'Centro',
    cidade: 'Manaus',
    uf: 'AM',
    cep: '69000000',
    latitude: null,
    longitude: null,
    filial_external_id: 'FIL-1',
  };

  it('RN-INT-31: gera Idempotency-Key determinística para pedido, cancelamento e pré-cadastro por revisão', () => {
    expect(montarIdempotencyKeyPedidoErp(PEDIDO_UUID)).toBe(`pedido:${PEDIDO_UUID}`);
    expect(montarIdempotencyKeyCancelarPedidoErp(PEDIDO_UUID)).toBe(`pedido-cancelar:${PEDIDO_UUID}`);
    expect(montarIdempotencyKeyPreCadastroErp(CLIENTE_UUID, 1)).toBe(`pre-cadastro:${CLIENTE_UUID}:r1`);
    expect(montarIdempotencyKeyPreCadastroErp(CLIENTE_UUID, 3)).toBe(`pre-cadastro:${CLIENTE_UUID}:r3`);
  });

  it('RN-INT-31: usa POST /v1/pedidos, POST /v1/pre-cadastros em todas as revisões', () => {
    const reqPed = montarRequisicaoEnvioPedidoErp(pedidoExemplo);
    expect(reqPed.metodo).toBe('POST');
    expect(reqPed.caminho).toBe('/v1/pedidos');
    expect(reqPed.idempotencyKey).toBe(`pedido:${PEDIDO_UUID}`);
    expect(reqPed.corpo.external_id).toBe(PEDIDO_UUID);

    const reqPre1 = montarRequisicaoEnvioPreCadastroErp(clienteExemplo, 1);
    expect(reqPre1.metodo).toBe('POST');
    expect(reqPre1.caminho).toBe('/v1/pre-cadastros');
    expect(reqPre1.idempotencyKey).toBe(`pre-cadastro:${CLIENTE_UUID}:r1`);

    const reqPre2 = montarRequisicaoEnvioPreCadastroErp(clienteExemplo, 2);
    expect(reqPre2.metodo).toBe('POST');
    expect(reqPre2.caminho).toBe('/v1/pre-cadastros');
    expect(reqPre2.corpo).toMatchObject({ cliente_uuid: CLIENTE_UUID, external_id: `${CLIENTE_UUID}:r2`, revisao: 2 });
    expect(reqPre2.idempotencyKey).toBe(`pre-cadastro:${CLIENTE_UUID}:r2`);
  });

  it('RN-INT-31: traduz retornos REST de pedidos e pré-cadastros para RetornoErp e RetornoCliente', () => {
    const retPedido = traduzirRetornoPedidoRestParaHub(
      PEDIDO_UUID,
      {
        status: 'faturado',
        numero_erp: 'PED-900',
        nota: { numero: '551', serie: '1', emitida_em: AGORA_ISO, total_cents: 10000 },
        itens_faturados: [{ sequencia: 1, produto_external_id: 'SKU-100', quantidade: 2, valor_cents: 10000 }],
        updated_at: AGORA_ISO,
      },
      AGORA_ISO,
    );
    expect(retPedido).toMatchObject({
      versao_contrato: 'v1',
      pedido_uuid: PEDIDO_UUID,
      status: 'faturado_total',
      numero_erp: 'PED-900',
      nota: { numero: '551', serie: '1', total_cents: 10000 },
    });

    const retPre = traduzirRetornoPreCadastroRestParaHub(
      CLIENTE_UUID,
      { status: 'aprovado', cliente_external_id: 'CLI-ERP-77', revisao: 2, updated_at: AGORA_ISO },
      AGORA_ISO,
    );
    expect(retPre).toEqual({
      versao_contrato: 'v1',
      cliente_uuid: CLIENTE_UUID,
      status: 'vinculado',
      external_id: 'CLI-ERP-77',
      revisao: 2,
      ocorrido_em: AGORA_ISO,
    });

    expect(traduzirRetornoPreCadastroRestParaHub(CLIENTE_UUID, { status: 'pendente' }, AGORA_ISO)).toBeNull();
  });

  it('Regressão 2B-04 / RN-INT-31: retorno de pré-cadastro prioriza cliente_external_id sobre cliente_id (UUID), faz fallback quando ausente/vazio e extrai clienteUuid de :rN', () => {
    const ERP_CLIENTE_UUID = '99999999-9999-4999-8999-999999999999';

    // Quando ERP devolve cliente_id (UUID) + cliente_external_id ('CLI-123'), grava 'CLI-123'
    const comExtId = traduzirRetornoPreCadastroRestParaHub(
      CLIENTE_UUID,
      {
        status: 'vinculado',
        cliente_id: ERP_CLIENTE_UUID,
        cliente_external_id: 'CLI-123',
        revisao: 1,
        updated_at: AGORA_ISO,
      },
      AGORA_ISO,
    );
    expect(comExtId).toEqual({
      versao_contrato: 'v1',
      cliente_uuid: CLIENTE_UUID,
      status: 'vinculado',
      external_id: 'CLI-123',
      revisao: 1,
      ocorrido_em: AGORA_ISO,
    });

    // Quando cliente_external_id é null ou string vazia/espaços, cai no fallback cliente_id (UUID)
    for (const vazio of [null, undefined, '', '   ']) {
      const fallback = traduzirRetornoPreCadastroRestParaHub(
        CLIENTE_UUID,
        {
          status: 'aprovado',
          cliente_id: ERP_CLIENTE_UUID,
          cliente_external_id: vazio,
          updated_at: AGORA_ISO,
        },
        AGORA_ISO,
      );
      expect(fallback?.status).toBe('vinculado');
      expect(fallback && 'external_id' in fallback ? fallback.external_id : null).toBe(ERP_CLIENTE_UUID);
    }

    // Extração de clienteUuid puro a partir de external_id com ou sem revisão :rN
    expect(extrairClienteUuidPreCadastro(CLIENTE_UUID)).toBe(CLIENTE_UUID);
    expect(extrairClienteUuidPreCadastro(`${CLIENTE_UUID}:r2`)).toBe(CLIENTE_UUID);
    expect(extrairClienteUuidPreCadastro('nao-eh-uuid')).toBeNull();
  });

  it('RN-INT-31: retorna null via safeParse quando retorno de pedido ou pré-cadastro viola contrato Zod', () => {
    // faturado_total sem nota viola superRefine de RetornoErp
    expect(
      traduzirRetornoPedidoRestParaHub(PEDIDO_UUID, { status: 'faturado', numero_erp: 'PED-901' }, AGORA_ISO),
    ).toBeNull();

    // itens_faturados malformado (sem produto_external_id / quantidade negativa) viola ItemFaturado
    expect(
      traduzirRetornoPedidoRestParaHub(
        PEDIDO_UUID,
        {
          status: 'faturado_parcial',
          numero_erp: 'PED-902',
          nota: { numero: '552', serie: '1', emitida_em: AGORA_ISO, total_cents: 5000 },
          itens_faturados: [{ sequencia: 1, quantidade: -2 }],
        },
        AGORA_ISO,
      ),
    ).toBeNull();

    // itens_faturados em status `integrado` viola superRefine de RetornoErp
    expect(
      traduzirRetornoPedidoRestParaHub(
        PEDIDO_UUID,
        {
          status: 'integrado',
          numero_erp: 'PED-903',
          itens_faturados: [{ sequencia: 1, produto_external_id: 'SKU-1', quantidade: 1, valor_cents: 1000 }],
        },
        AGORA_ISO,
      ),
    ).toBeNull();

    // pedido_uuid que não é UUID ou chave_acesso malformada -> null
    expect(
      traduzirRetornoPedidoRestParaHub('nao-eh-uuid', { status: 'integrado', numero_erp: 'PED-904' }, AGORA_ISO),
    ).toBeNull();
    expect(
      traduzirRetornoPedidoRestParaHub(
        PEDIDO_UUID,
        {
          status: 'faturado_total',
          numero_erp: 'PED-905',
          nota: { numero: '553', emitida_em: AGORA_ISO, total_cents: 1000, chave_acesso: '12345' },
        },
        AGORA_ISO,
      ),
    ).toBeNull();

    // RetornoCliente com cliente_uuid inválido ou erros[] malformados -> null
    expect(
      traduzirRetornoPreCadastroRestParaHub('nao-eh-uuid', { status: 'vinculado', cliente_external_id: 'CLI-1' }, AGORA_ISO),
    ).toBeNull();
    expect(
      traduzirRetornoPreCadastroRestParaHub(
        CLIENTE_UUID,
        { status: 'rejeitado', motivo: 'Dados inválidos', erros: [{ campo: '', mensagem: '' }] },
        AGORA_ISO,
      ),
    ).toBeNull();
  });
});

describe('RN-INT-32: cadência delta >= 15 min, elegibilidade, backoff com jitter, erros HTTP e watermark', () => {
  it('RN-INT-32: aplica piso de 15 min para preços/estoque/pedidos/notas e 60 min para demais recursos', () => {
    expect(cadenciaEfetivaRecursoErp('precos', 5)).toBe(15);
    expect(cadenciaEfetivaRecursoErp('estoque', 15)).toBe(15);
    expect(cadenciaEfetivaRecursoErp('notas-fiscais', 30)).toBe(30);
    expect(cadenciaEfetivaRecursoErp('clientes', 15)).toBe(60);
    expect(cadenciaEfetivaRecursoErp('produtos', 90)).toBe(90);
  });

  it('RN-INT-32: respeita janela de cadência e backoff, libera continuação de cursor_opaco pendente e libera com forcar=true', () => {
    const recente = avaliarElegibilidadeDeltaErp({
      recurso: 'precos',
      cadenciaConfigMin: 15,
      cursor: { ultimo_sucesso_em: '2026-12-04T14:50:00.000Z', proxima_tentativa_em: null },
      agoraIso: AGORA_ISO,
    });
    expect(recente).toEqual({
      executar: false,
      motivo: 'aguardando_cadencia',
      aguardarAte: '2026-12-04T15:05:00.000Z',
    });

    // Paginação parcial (`cursor_opaco` pendente) libera continuação imediata mesmo com `ultimo_sucesso_em` recente
    const continuacao = avaliarElegibilidadeDeltaErp({
      recurso: 'produtos',
      cadenciaConfigMin: 60,
      cursor: {
        cursor_opaco: 'eyJ1IjoiMjAyNi0xMi0wNFQxNDo1NTowMC4wMDBaIiwiaSI6IjExMTExMTExLTExMTEtNDExMS04MTExLTExMTExMTExMTExMSJ9',
        ultimo_sucesso_em: '2026-12-04T14:59:00.000Z',
        proxima_tentativa_em: null,
      },
      agoraIso: AGORA_ISO,
    });
    expect(continuacao).toEqual({ executar: true, motivo: 'continuacao_paginacao' });

    // Mesmo com `cursor_opaco` pendente, respeita backoff (`proxima_tentativa_em` no futuro)
    const continuacaoEmBackoff = avaliarElegibilidadeDeltaErp({
      recurso: 'produtos',
      cadenciaConfigMin: 60,
      cursor: {
        cursor_opaco: 'cursor-pendente',
        ultimo_sucesso_em: null,
        proxima_tentativa_em: '2026-12-04T15:03:00.000Z',
      },
      agoraIso: AGORA_ISO,
    });
    expect(continuacaoEmBackoff).toEqual({
      executar: false,
      motivo: 'em_backoff',
      aguardarAte: '2026-12-04T15:03:00.000Z',
    });

    const vencida = avaliarElegibilidadeDeltaErp({
      recurso: 'precos',
      cadenciaConfigMin: 15,
      cursor: { ultimo_sucesso_em: '2026-12-04T14:44:00.000Z', proxima_tentativa_em: null },
      agoraIso: AGORA_ISO,
    });
    expect(vencida).toEqual({ executar: true, motivo: 'cadencia_vencida' });

    const emBackoff = avaliarElegibilidadeDeltaErp({
      recurso: 'precos',
      cadenciaConfigMin: 15,
      cursor: { ultimo_sucesso_em: null, proxima_tentativa_em: '2026-12-04T15:04:00.000Z' },
      agoraIso: AGORA_ISO,
    });
    expect(emBackoff).toEqual({
      executar: false,
      motivo: 'em_backoff',
      aguardarAte: '2026-12-04T15:04:00.000Z',
    });

    expect(
      avaliarElegibilidadeDeltaErp({
        recurso: 'precos',
        cadenciaConfigMin: 15,
        cursor: { ultimo_sucesso_em: '2026-12-04T14:59:00.000Z', proxima_tentativa_em: '2026-12-04T15:10:00.000Z' },
        agoraIso: AGORA_ISO,
        forcar: true,
      }),
    ).toEqual({ executar: true, motivo: 'forcar' });
  });

  it('RN-INT-32: calcula backoff exponencial 1, 2, 4, 8, 16 min com jitter ±20% e respeita Retry-After', () => {
    expect(calcularBackoffConsumidorErp({ tentativaFalha: 1, agoraIso: AGORA_ISO, jitterUnitario: 0.5 }).esperaMs).toBe(60_000);
    expect(calcularBackoffConsumidorErp({ tentativaFalha: 2, agoraIso: AGORA_ISO, jitterUnitario: 0.5 }).esperaMs).toBe(120_000);
    expect(calcularBackoffConsumidorErp({ tentativaFalha: 5, agoraIso: AGORA_ISO, jitterUnitario: 0.5 }).esperaMs).toBe(960_000);
    expect(calcularBackoffConsumidorErp({ tentativaFalha: 10, agoraIso: AGORA_ISO, jitterUnitario: 0 }).esperaMs).toBe(768_000);
    expect(calcularBackoffConsumidorErp({ tentativaFalha: 1, agoraIso: AGORA_ISO, jitterUnitario: 1 }).esperaMs).toBe(72_000);
    expect(calcularBackoffConsumidorErp({ tentativaFalha: 1, agoraIso: AGORA_ISO, retryAfter: '180' }).esperaMs).toBe(180_000);
    expect(calcularBackoffConsumidorErp({ tentativaFalha: 1, agoraIso: AGORA_ISO, retryAfter: '99999' }).esperaMs).toBe(3_600_000);
  });

  it('RN-INT-32: classifica 401/403 como pausa (incluindo 403 ESCOPO_INSUFICIENTE), 409/422 sem retry e 429/5xx com backoff', () => {
    expect(classificarErroHttpErp({ status: 401 })).toMatchObject({ acao: 'pausar_conexao', escopoInsuficiente: false });
    expect(classificarErroHttpErp({ status: 403, codigoErp: 'ESCOPO_INSUFICIENTE' })).toMatchObject({
      acao: 'pausar_conexao',
      codigo: 'ESCOPO_INSUFICIENTE',
      escopoInsuficiente: true,
    });
    expect(classificarErroHttpErp({ status: 409, codigoErp: 'CONFLITO' })).toMatchObject({ acao: 'rejeitar_sem_retry' });
    expect(classificarErroHttpErp({ status: 422, codigoErp: 'RN-PED-06' })).toMatchObject({ acao: 'rejeitar_sem_retry' });
    expect(classificarErroHttpErp({ status: 429 })).toMatchObject({ acao: 'retentar_com_backoff' });
    expect(classificarErroHttpErp({ status: 503 })).toMatchObject({ acao: 'retentar_com_backoff' });
    expect(classificarErroHttpErp({ status: null, codigoRede: 'TEMPO_ESGOTADO' })).toMatchObject({
      acao: 'retentar_com_backoff',
      codigo: 'TEMPO_ESGOTADO',
    });
  });

  it('RN-INT-32: calcula watermark pelo servidor_em ou ultimoUpdatedAt - 2 s sem retroceder', () => {
    expect(
      calcularProximoWatermarkErp({
        servidorEmPrimeiraPagina: '2026-12-04T15:00:00.000Z',
        ultimoUpdatedAt: '2026-12-04T14:59:59.000Z',
      }),
    ).toBe('2026-12-04T15:00:00.000Z');

    expect(
      calcularProximoWatermarkErp({
        servidorEmPrimeiraPagina: null,
        ultimoUpdatedAt: '2026-12-04T15:00:10.000Z',
      }),
    ).toBe('2026-12-04T15:00:08.000Z');

    // Nunca retrocede diante de watermark atual mais novo
    expect(
      calcularProximoWatermarkErp({
        servidorEmPrimeiraPagina: '2026-12-04T14:00:00.000Z',
        watermarkAtual: '2026-12-04T15:00:00.000Z',
      }),
    ).toBe('2026-12-04T15:00:00.000Z');
  });
});
