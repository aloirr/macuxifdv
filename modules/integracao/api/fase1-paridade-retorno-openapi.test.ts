/**
 * Testes unitários da Fase 1 no módulo Integração (T-0240, T-0241, T-0242, T-0243).
 */
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { chamarApiErp } from './cliente-http-erp';
import { gerarOpenApiHub } from './openapi/gerar';
import { gerarOpenApiRestFdv } from './openapi/rest-v1';
import {
  ClientePayload,
  POSICOES_OPERACIONAIS_PEDIDO,
  ProdutoPayload,
  RetornoErp,
  VERSAO_CONTRATO,
} from '../contracts';
import { traduzirRegistroErpRestParaHub, traduzirRetornoPedidoRestParaHub } from '../domain/consumidor-erp';
import { aplicarRetornoPedido, type PedidoNaFila } from '../domain/pedido-fila';

const PEDIDO_UUID = '0a000000-0000-4000-8000-000000000242';
const AGORA = '2026-12-06T01:00:00.000Z';

describe('T-0240: paridade clientes/produtos + credito_disponivel_cents e credito_devolucao_cents (NCC)', () => {
  it('ClientePayload aceita credito_disponivel_cents (inclusive negativo) e credito_devolucao_cents (NCC >= 0) e todos os campos de paridade', () => {
    const cli = ClientePayload.parse({
      external_id: 'CLI-240',
      alterado_em: AGORA,
      razao_social: 'R'.repeat(160),
      telefone: '92999990000',
      email: 'financeiro@cliente.exemplo',
      contatos: [{ nome: 'Contato 1', cargo: 'Compras', telefone: '92988887777', email: 'c1@cliente.exemplo' }],
      latitude: -3.119,
      longitude: -60.0217,
      observacao: 'Entrega somente pela manhã',
      tabela_preco_external_id: 'TAB-ATACADO',
      limite_credito_cents: 500_000,
      credito_disponivel_cents: -25_000,
      credito_devolucao_cents: 45_000,
    });
    expect(cli.credito_disponivel_cents).toBe(-25_000);
    expect(cli.credito_devolucao_cents).toBe(45_000);
    expect(cli.razao_social).toHaveLength(160);
    expect(cli.tabela_preco_external_id).toBe('TAB-ATACADO');

    // NCC não pode ser negativo
    expect(
      ClientePayload.safeParse({
        external_id: 'CLI-NEG',
        alterado_em: AGORA,
        razao_social: 'Cliente Negativo',
        credito_devolucao_cents: -1,
      }).success,
    ).toBe(false);
  });

  it('ProdutoPayload garante paridade de nome (200), marca (80), desconto_maximo_pct e etiquetas', () => {
    const prod = ProdutoPayload.parse({
      external_id: 'PRD-240',
      alterado_em: AGORA,
      sku: 'SKU-240',
      nome: 'P'.repeat(200),
      marca: 'M'.repeat(80),
      unidade: 'UN',
      desconto_maximo_pct: 12.5,
      etiquetas: ['novo', 'promocao'],
    });
    expect(prod.nome).toHaveLength(200);
    expect(prod.marca).toHaveLength(80);
    expect(prod.desconto_maximo_pct).toBe(12.5);
    expect(prod.etiquetas).toEqual(['novo', 'promocao']);
  });

  it('traduzirRegistroErpRestParaHub propaga credito_disponivel_cents e credito_devolucao_cents em clientes', () => {
    const traduzidos = traduzirRegistroErpRestParaHub(
      'clientes',
      {
        external_id: 'CLI-ERP-1',
        updated_at: AGORA,
        razao_social: 'Autopecas Norte Ltda',
        limite_credito_cents: 1_000_000,
        credito_disponivel_cents: 650_000,
        credito_devolucao_cents: 80_000,
        tabela_preco_external_id: 'TAB-01',
      },
      AGORA,
    );
    expect(traduzidos).toHaveLength(1);
    expect(traduzidos[0]!.registro).toMatchObject({
      limite_credito_cents: 1_000_000,
      credito_disponivel_cents: 650_000,
      credito_devolucao_cents: 80_000,
      tabela_preco_external_id: 'TAB-01',
    });
  });
});

describe('T-0241: cliente-http-erp (Modo 2) negocia gzip/br e compacta lotes com Content-Encoding: gzip', () => {
  it('envia Accept-Encoding: gzip, br e comprime POST em /lotes com Content-Encoding: gzip', async () => {
    const capturadas: Array<{ cabecalhos: Readonly<Record<string, string>>; corpo?: string | Uint8Array }> = [];
    const res = await chamarApiErp(
      async (req) => {
        capturadas.push({ cabecalhos: req.cabecalhos, corpo: req.corpo });
        return { status: 202, cabecalhos: { 'content-type': 'application/json' }, corpoTexto: '{"lote_id":"L1"}' };
      },
      {
        urlBase: 'https://erp.macuxifdv.com.br',
        caminho: '/v1/clientes/lotes',
        metodo: 'POST',
        chaveApi: 'chave-teste-1234567890',
        conectorId: 'conector-1',
        corpo: { registros: [{ external_id: 'C-1' }] },
      },
    );
    expect(res.ok).toBe(true);
    expect(capturadas).toHaveLength(1);
    expect(capturadas[0]!.cabecalhos['accept-encoding']).toBe('gzip, br');
    expect(capturadas[0]!.cabecalhos['content-encoding']).toBe('gzip');
    expect(capturadas[0]!.corpo).toBeInstanceOf(Uint8Array);
    const jsonDescomprimido = JSON.parse(gunzipSync(Buffer.from(capturadas[0]!.corpo as Uint8Array)).toString('utf8'));
    expect(jsonDescomprimido).toEqual({ registros: [{ external_id: 'C-1' }] });
  });
});

describe('T-0242: retorno de pedido com estágios operacionais, críticas estruturadas e cortes (100% retrocompatível)', () => {
  const filaBase: PedidoNaFila = {
    pedido_uuid: PEDIDO_UUID,
    estado: 'enviado',
    payload: {
      versao_contrato: VERSAO_CONTRATO,
      pedido_uuid: PEDIDO_UUID,
      cliente_external_id: 'C-1',
      vendedor_external_id: 'V-1',
      condicao_pagamento_erp: '30D',
      criado_em: AGORA,
      aprovado_em: AGORA,
      itens: [
        { sequencia: 1, produto_external_id: 'P-1', quantidade: 10, preco_unitario_cents: 1000, desconto_cents: 0, total_cents: 10_000 },
      ],
      desconto_total_cents: 0,
      total_cents: 10_000,
      tentativa: 1,
    },
    enviado_em: AGORA,
    tentativas: 1,
    numero_erp: null,
    motivo: null,
    notas_aplicadas: [],
    itens_faturados_acumulados: {},
    removido_em: null,
  };

  it('payload legado (somente status + numero_erp) continua 100% compatível', () => {
    const legado = RetornoErp.parse({
      versao_contrato: VERSAO_CONTRATO,
      pedido_uuid: PEDIDO_UUID,
      status: 'integrado',
      numero_erp: 'PV-100',
      ocorrido_em: AGORA,
    });
    const r = aplicarRetornoPedido(filaBase, legado);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.repetido).toBe(false);
    expect(r.evento.posicao_operacional).toBeUndefined();
    expect(r.evento.criticas).toBeUndefined();
    expect(r.evento.itens_cortados).toBeUndefined();
  });

  it('aceita todos os 8 estágios operacionais, críticas e cortes (inclusive quantidade_atendida = 0) e evolui dentro do status integrado', () => {
    for (const pos of POSICOES_OPERACIONAIS_PEDIDO) {
      expect(
        RetornoErp.safeParse({
          versao_contrato: VERSAO_CONTRATO,
          pedido_uuid: PEDIDO_UUID,
          status: 'integrado',
          numero_erp: 'PV-242',
          posicao_operacional: pos,
          ocorrido_em: AGORA,
        }).success,
      ).toBe(true);
    }

    const r1 = aplicarRetornoPedido(
      filaBase,
      RetornoErp.parse({
        versao_contrato: VERSAO_CONTRATO,
        pedido_uuid: PEDIDO_UUID,
        status: 'integrado',
        numero_erp: 'PV-242',
        posicao_operacional: 'bloqueado_credito',
        criticas: [
          { codigo: 'LIM_EXCEDIDO', severidade: 'aviso', mensagem: 'Pedido retido no crédito', registrado_em: AGORA },
        ],
        ocorrido_em: AGORA,
      }),
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.repetido).toBe(false);
    expect(r1.atualizacao.posicao_operacional).toBe('bloqueado_credito');
    expect(r1.evento.criticas).toHaveLength(1);

    // Mesmo retorno idêntico -> idempotente (repetido: true)
    const filaApos1: PedidoNaFila = {
      ...filaBase,
      estado: 'integrado',
      numero_erp: 'PV-242',
      posicao_operacional: r1.atualizacao.posicao_operacional,
      criticas: r1.atualizacao.criticas,
      itens_cortados: r1.atualizacao.itens_cortados,
    };
    const rRep = aplicarRetornoPedido(
      filaApos1,
      RetornoErp.parse({
        versao_contrato: VERSAO_CONTRATO,
        pedido_uuid: PEDIDO_UUID,
        status: 'integrado',
        numero_erp: 'PV-242',
        posicao_operacional: 'bloqueado_credito',
        criticas: [
          { codigo: 'LIM_EXCEDIDO', severidade: 'aviso', mensagem: 'Pedido retido no crédito', registrado_em: AGORA },
        ],
        ocorrido_em: AGORA,
      }),
    );
    expect(rRep.ok && rRep.repetido).toBe(true);

    // Evolução operacional dentro do mesmo status integrado (em_separacao + corte) -> fato novo!
    const r2 = aplicarRetornoPedido(
      filaApos1,
      RetornoErp.parse({
        versao_contrato: VERSAO_CONTRATO,
        pedido_uuid: PEDIDO_UUID,
        status: 'integrado',
        numero_erp: 'PV-242',
        posicao_operacional: 'em_separacao',
        criticas: [],
        itens_cortados: [
          { sequencia: 1, produto_external_id: 'P-1', quantidade_pedida: 10, quantidade_atendida: 0, quantidade_cortada: 10, motivo: 'Sem saldo em estoque' },
        ],
        ocorrido_em: '2026-12-06T01:10:00.000Z',
      }),
    );
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.repetido).toBe(false);
    expect(r2.publicar).toBe(true);
    expect(r2.atualizacao.posicao_operacional).toBe('em_separacao');
    expect(r2.evento.itens_cortados).toHaveLength(1);

    // Tradutor REST (Modo 2) também propaga os 3 campos
    const trad = traduzirRetornoPedidoRestParaHub(
      PEDIDO_UUID,
      {
        status: 'em_separacao',
        numero_erp: 'PV-242',
        posicao_operacional: 'em_separacao',
        criticas: [{ codigo: 'SEP_01', severidade: 'info', mensagem: 'Separando no depósito', registrado_em: AGORA }],
        itens_cortados: [{ sequencia: 1, produto_external_id: 'P-1', quantidade_pedida: 10, quantidade_atendida: 6, quantidade_cortada: 4, motivo: 'Estoque parcial' }],
        ocorrido_em: AGORA,
      },
      AGORA,
    );
    expect(trad).not.toBeNull();
    expect(trad?.posicao_operacional).toBe('em_separacao');
    expect(trad?.criticas).toHaveLength(1);
    expect(trad?.itens_cortados).toHaveLength(1);
  });
});

describe('T-0243: Guia Integração Mínima (Dia 1) e x-macuxi-obrigatorio-mvp no OpenAPI 3.1', () => {
  it('demarca x-macuxi-obrigatorio-mvp em todas as rotas do Hub e nos schemas de entidade', () => {
    const hub = gerarOpenApiHub();
    expect(hub['x-macuxi-integracao-minima-dia-1']).toBeDefined();
    for (const [, ops] of Object.entries(hub.paths)) {
      for (const [, op] of Object.entries(ops)) {
        expect(typeof (op as Record<string, unknown>)['x-macuxi-obrigatorio-mvp']).toBe('boolean');
      }
    }
    expect((hub.paths['/lotes']?.post as Record<string, unknown>)['x-macuxi-obrigatorio-mvp']).toBe(true);
    expect((hub.paths['/reconciliacoes']?.post as Record<string, unknown>)['x-macuxi-obrigatorio-mvp']).toBe(false);
    expect((hub.components.schemas.ClientePayload as Record<string, unknown>)['x-macuxi-obrigatorio-mvp']).toBe(true);
    expect((hub.components.schemas.RotaPayload as Record<string, unknown>)['x-macuxi-obrigatorio-mvp']).toBe(false);
  });

  it('demarca x-macuxi-obrigatorio-mvp em todas as rotas REST e no resumo x-macuxi-api-rest-v1', () => {
    const rest = gerarOpenApiRestFdv();
    expect(rest['x-macuxi-integracao-minima-dia-1']).toBeDefined();
    for (const [, ops] of Object.entries(rest.paths)) {
      for (const [, op] of Object.entries(ops)) {
        expect(typeof (op as Record<string, unknown>)['x-macuxi-obrigatorio-mvp']).toBe('boolean');
      }
    }
    expect((rest.paths['/clientes']?.get as Record<string, unknown>)['x-macuxi-obrigatorio-mvp']).toBe(true);
    expect((rest.paths['/rotas']?.get as Record<string, unknown>)['x-macuxi-obrigatorio-mvp']).toBe(false);
  });
});
