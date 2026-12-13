/**
 * Testes unitários puros das regras de Webhook do Macuxi ERP (ADR 0089 §3.3, RN-INT-30).
 */
import { assinarWebhookErp } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { CAMINHO_BASE_WEBHOOK_ERP, CAMINHO_BASE_WEBHOOK_ERP_LEGADO, montarCaminhoWebhookErp } from '../contracts';
import {
  calcularExpiracaoRotacaoWebhook,
  extrairCabecalhosWebhookErp,
  normalizarNomeEventoWebhookErp,
  resolverAcaoWebhookErp,
  sanitizarErroWebhookErp,
  transicaoEstadoWebhookPermitida,
  validarRequisicaoWebhookErp,
} from './webhook-erp';

const AGORA_ISO = '2026-12-04T15:00:00.000Z';
const AGORA_S = Math.floor(Date.parse(AGORA_ISO) / 1000);
const SEGREDO_ATUAL = 'whsec_atual_0123456789abcdef0123456789';
const SEGREDO_ANTERIOR = 'whsec_anterior_fedcba9876543210fedcba';
const CORPO = JSON.stringify({
  id: 'wh-evt-001',
  evento: 'cadastros.cliente.alterado@v1',
  tenant_codigo: 'EXEMPLO-AP',
  ocorrido_em: AGORA_ISO,
  dados: { id: '11111111-1111-4111-8111-111111111111', external_id: 'CLI-100', ativo: true },
});

describe('RN-INT-30: URL canônica, rotação 24 h e extração de cabeçalhos de webhook', () => {
  it('RN-INT-30: monta caminho canônico agnóstico /integracao/v1/webhooks/erp/:tenant_codigo e preserva alias legado', () => {
    expect(CAMINHO_BASE_WEBHOOK_ERP).toBe('/integracao/v1/webhooks/erp');
    expect(CAMINHO_BASE_WEBHOOK_ERP_LEGADO).toBe('/integracao/v1/webhooks/macuxi-erp');
    expect(montarCaminhoWebhookErp('EXEMPLO-AP')).toBe('/integracao/v1/webhooks/erp/EXEMPLO-AP');
    expect(montarCaminhoWebhookErp('EMP 01')).toBe('/integracao/v1/webhooks/erp/EMP%2001');
    expect(() => montarCaminhoWebhookErp('   ')).toThrow();
  });

  it('RN-INT-30: calcula expiração da janela dupla de rotação em exatamente 24 horas', () => {
    expect(calcularExpiracaoRotacaoWebhook(AGORA_ISO)).toBe('2026-12-05T15:00:00.000Z');
  });

  it('RN-INT-30: exige os 4 cabeçalhos obrigatórios (case-insensitive) e recusa caracteres de controle', () => {
    const assinatura = assinarWebhookErp({ segredo: SEGREDO_ATUAL, timestampS: AGORA_S, corpoUtf8: CORPO });
    const ok = extrairCabecalhosWebhookErp({
      'X-Macuxi-Webhook-Id': 'wh-001',
      'X-Macuxi-Webhook-Event': 'cadastros.cliente.alterado@v1',
      'X-Macuxi-Webhook-Timestamp': String(AGORA_S),
      'X-Macuxi-Webhook-Signature': assinatura,
    });
    expect(ok.ok).toBe(true);

    expect(
      extrairCabecalhosWebhookErp({
        'x-macuxi-webhook-event': 'cadastros.cliente.alterado@v1',
        'x-macuxi-webhook-timestamp': String(AGORA_S),
        'x-macuxi-webhook-signature': assinatura,
      }).ok,
    ).toBe(false);

    expect(
      extrairCabecalhosWebhookErp({
        'x-macuxi-webhook-id': 'wh-001\nmalicioso',
        'x-macuxi-webhook-event': 'cadastros.cliente.alterado@v1',
        'x-macuxi-webhook-timestamp': String(AGORA_S),
        'x-macuxi-webhook-signature': assinatura,
      }).ok,
    ).toBe(false);
  });
});

describe('RN-INT-30: validação HMAC-SHA256, anti-replay ±5 min e janela dupla de rotação 24 h', () => {
  const montarCabecalhos = (assinatura: string, ts = AGORA_S) => ({
    'x-macuxi-webhook-id': 'wh-id-001',
    'x-macuxi-webhook-event': 'cadastros.cliente.alterado@v1',
    'x-macuxi-webhook-timestamp': String(ts),
    'x-macuxi-webhook-signature': assinatura,
  });

  it('RN-INT-30: aceita assinatura válida com segredo atual no limite de ±300 s', () => {
    const tsLimite = AGORA_S - 300;
    const assinatura = assinarWebhookErp({ segredo: SEGREDO_ATUAL, timestampS: tsLimite, corpoUtf8: CORPO });
    const res = validarRequisicaoWebhookErp({
      cabecalhos: montarCabecalhos(assinatura, tsLimite),
      corpoUtf8: CORPO,
      segredoAtual: SEGREDO_ATUAL,
      agoraS: AGORA_S,
    });
    expect(res).toEqual({
      ok: true,
      webhookId: 'wh-id-001',
      eventoNome: 'cadastros.cliente.alterado@v1',
      timestampS: tsLimite,
      usouSegredoAnterior: false,
    });
  });

  it('RN-INT-30: recusa com 401 ASSINATURA_EXPIRADA fora da janela anti-replay de ±5 min', () => {
    const tsExpirado = AGORA_S - 301;
    const assinatura = assinarWebhookErp({ segredo: SEGREDO_ATUAL, timestampS: tsExpirado, corpoUtf8: CORPO });
    const res = validarRequisicaoWebhookErp({
      cabecalhos: montarCabecalhos(assinatura, tsExpirado),
      corpoUtf8: CORPO,
      segredoAtual: SEGREDO_ATUAL,
      agoraS: AGORA_S,
    });
    expect(res).toMatchObject({ ok: false, status: 401, codigo: 'ASSINATURA_EXPIRADA' });
  });

  it('RN-INT-30: aceita segredo anterior durante janela de rotação de 24 h e recusa após expiração', () => {
    const assinaturaAntiga = assinarWebhookErp({ segredo: SEGREDO_ANTERIOR, timestampS: AGORA_S, corpoUtf8: CORPO });
    const dentro = validarRequisicaoWebhookErp({
      cabecalhos: montarCabecalhos(assinaturaAntiga),
      corpoUtf8: CORPO,
      segredoAtual: SEGREDO_ATUAL,
      segredoAnterior: SEGREDO_ANTERIOR,
      rotacaoAte: '2026-12-05T15:00:00.000Z',
      agoraS: AGORA_S,
    });
    expect(dentro).toMatchObject({ ok: true, usouSegredoAnterior: true });

    const expirada = validarRequisicaoWebhookErp({
      cabecalhos: montarCabecalhos(assinaturaAntiga),
      corpoUtf8: CORPO,
      segredoAtual: SEGREDO_ATUAL,
      segredoAnterior: SEGREDO_ANTERIOR,
      rotacaoAte: '2026-12-04T14:59:59.000Z',
      agoraS: AGORA_S,
    });
    expect(expirada).toMatchObject({ ok: false, status: 401, codigo: 'ASSINATURA_INVALIDA' });
  });

  it('RN-INT-30: recusa corpo adulterado e divergência entre X-Macuxi-Webhook-Timestamp e t=', () => {
    const assinatura = assinarWebhookErp({ segredo: SEGREDO_ATUAL, timestampS: AGORA_S, corpoUtf8: CORPO });
    const adulterado = validarRequisicaoWebhookErp({
      cabecalhos: montarCabecalhos(assinatura),
      corpoUtf8: `${CORPO} `,
      segredoAtual: SEGREDO_ATUAL,
      agoraS: AGORA_S,
    });
    expect(adulterado).toMatchObject({ ok: false, status: 401, codigo: 'ASSINATURA_INVALIDA' });

    const divergente = validarRequisicaoWebhookErp({
      cabecalhos: montarCabecalhos(assinatura, AGORA_S - 10),
      corpoUtf8: CORPO,
      segredoAtual: SEGREDO_ATUAL,
      agoraS: AGORA_S,
    });
    expect(divergente).toMatchObject({ ok: false, status: 401, codigo: 'CABECALHO_INVALIDO' });
  });
});

describe('RN-INT-30: mapeamento de eventos da ADR 0027 §7.1 e máquina de estados da fila', () => {
  it('RN-INT-30: resolve eventos thin, cadastros, condições, pedidos, pré-cadastros, notas, teste e desconhecidos', () => {
    expect(normalizarNomeEventoWebhookErp('cadastros.cliente.alterado@1')).toBe('cadastros.cliente.alterado@v1');

    expect(
      resolverAcaoWebhookErp('cadastros.cliente.alterado@v1', {
        dados: { id: 'uuid-cli', external_id: 'CLI-1' },
      }),
    ).toEqual({
      tipo: 'sincronizar_recurso',
      recurso: 'clientes',
      thin: true,
      registroId: 'uuid-cli',
      externalId: 'CLI-1',
    });

    expect(resolverAcaoWebhookErp('cadastros.condicao_pagamento.alterada@v1')).toEqual({
      tipo: 'sincronizar_condicoes',
      recursos: ['formas-pagamento', 'prazos-pagamento'],
    });

    expect(
      resolverAcaoWebhookErp('pedido.pedido.faturado@v1', {
        dados: { id: 'erp-ped-1', external_id: '22222222-2222-4222-8222-222222222222' },
      }),
    ).toEqual({
      tipo: 'sincronizar_pedido_retorno',
      pedidoId: 'erp-ped-1',
      pedidoUuid: '22222222-2222-4222-8222-222222222222',
    });

    expect(
      resolverAcaoWebhookErp('cadastros.pre_cadastro.decidido@v1', {
        dados: { id: 'erp-pre-1', external_id: '33333333-3333-4333-8333-333333333333' },
      }),
    ).toEqual({
      tipo: 'sincronizar_pre_cadastro_retorno',
      preCadastroId: 'erp-pre-1',
      clienteUuid: '33333333-3333-4333-8333-333333333333',
    });

    // Regressão 2B-04: revisão >= 2 chega com external_id "<uuid>:r2" e deve resolver para o UUID puro
    expect(
      resolverAcaoWebhookErp('cadastros.pre_cadastro.decidido@v1', {
        dados: { id: 'erp-pre-2', external_id: '33333333-3333-4333-8333-333333333333:r2' },
      }),
    ).toEqual({
      tipo: 'sincronizar_pre_cadastro_retorno',
      preCadastroId: 'erp-pre-2',
      clienteUuid: '33333333-3333-4333-8333-333333333333',
    });

    expect(resolverAcaoWebhookErp('faturamento.nota.autorizada@v1')).toEqual({
      tipo: 'sincronizar_recurso',
      recurso: 'notas-fiscais',
      thin: false,
      registroId: null,
      externalId: null,
    });

    expect(
      resolverAcaoWebhookErp('faturamento.nota.autorizada@v1', {
        dados: { id: 'nf-1', pedido_id: 'erp-ped-9', pedido_uuid: '44444444-4444-4444-8444-444444444444' },
      }),
    ).toEqual({
      tipo: 'sincronizar_recurso',
      recurso: 'notas-fiscais',
      thin: false,
      registroId: 'nf-1',
      externalId: null,
      pedidoRetorno: {
        pedidoId: 'erp-ped-9',
        pedidoUuid: '44444444-4444-4444-8444-444444444444',
      },
    });

    expect(resolverAcaoWebhookErp('plataforma.webhook.teste@v1')).toEqual({ tipo: 'teste' });
    expect(resolverAcaoWebhookErp('cadastros.catalogo_no.alterado@v1')).toEqual({
      tipo: 'ignorar_desconhecido',
      eventoNormalizado: 'cadastros.catalogo_no.alterado@v1',
    });
    expect(resolverAcaoWebhookErp('desconhecido.evento@v1')).toEqual({
      tipo: 'ignorar_desconhecido',
      eventoNormalizado: 'desconhecido.evento@v1',
    });
  });

  it('RN-INT-30: valida transições recebido -> processando -> concluido/falhou e sanitiza erros sem controle ASCII', () => {
    expect(transicaoEstadoWebhookPermitida('recebido', 'processando')).toBe(true);
    expect(transicaoEstadoWebhookPermitida('processando', 'concluido')).toBe(true);
    expect(transicaoEstadoWebhookPermitida('processando', 'falhou')).toBe(true);
    expect(transicaoEstadoWebhookPermitida('concluido', 'processando')).toBe(false);
    expect(transicaoEstadoWebhookPermitida('recebido', 'concluido')).toBe(false);

    expect(sanitizarErroWebhookErp('HTTP_503', 'linha1\nlinha2\x00fim')).toBe('HTTP_503: linha1 linha2fim');
    expect(sanitizarErroWebhookErp('A'.repeat(600)).length).toBe(500);
  });
});
