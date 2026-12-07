/**
 * Testes dos contratos unificados da API REST do FDV (ADR 0089, T-0227 Fase 2B;
 * RN-INT-24, RN-INT-25, RN-INT-26, RN-INT-27, RN-INT-28, RN-INT-32, RN-INT-33).
 */
import { describe, expect, it } from 'vitest';
import {
  CADENCIA_DELTA_MIN_MINUTOS,
  ENTIDADES_LEGADAS_HUB_FDV,
  ESCOPO_LEGADO_CONECTOR,
  EXTERNAL_ID_REST_MAX,
  MODOS_INTEGRACAO_EMPRESA,
  PREFIXO_API_REST_CANONICO,
} from '@macuxi/platform-sdk';
import {
  API_PREFIX_INTEGRACAO,
  ChaveConectorCriada,
  ChaveResumo,
  ConectorAtualizar,
  ConectorCriar,
  ConexaoErpRestEntrada,
  ConexaoErpRestResumo,
  EmpresaModoAlterarEntrada,
  EmpresaModoResumo,
  ENTIDADES,
  ESCOPO_CHAVE_CONECTOR,
  EXTERNAL_ID_MAX,
  METODOS_IDEMPOTENCIA_API,
  montarResumoConexaoErpRest,
  RecusaBloqueioHubModo,
  REGEX_CHAVE_IDEMPOTENCIA,
  RotacionarChaveEntrada,
} from './index';

const UUID = '11111111-1111-4111-8111-111111111111';
const AGORA = '2026-12-04T12:00:00.000Z';

describe('T-0227 Fase 2B: unificação de contratos com @macuxi/platform-sdk (zero duplicidade)', () => {
  it('RN-INT-25/RN-INT-26: constantes base reutilizam diretamente a fonte única do SDK e contratos', () => {
    expect(ESCOPO_CHAVE_CONECTOR).toBe(ESCOPO_LEGADO_CONECTOR);
    expect(ENTIDADES).toBe(ENTIDADES_LEGADAS_HUB_FDV);
    expect(API_PREFIX_INTEGRACAO).toBe(PREFIXO_API_REST_CANONICO);
    expect(EXTERNAL_ID_MAX).toBe(EXTERNAL_ID_REST_MAX);
    expect(MODOS_INTEGRACAO_EMPRESA).toEqual(['hub_proprio', 'em_virada_validacao', 'consumidor_erp_rest', 'compatibilidade_maxpedido']);
    expect(METODOS_IDEMPOTENCIA_API).toEqual(['POST', 'PUT', 'PATCH', 'DELETE']);
    expect(REGEX_CHAVE_IDEMPOTENCIA.source).toBe('^[A-Za-z0-9._:-]{16,128}$');
  });
});

describe('RN-INT-24 / RN-INT-33 / RN-INT-35: schemas do modo de integração e trava 409', () => {
  it('RN-INT-24/35: RecusaBloqueioHubModo aceita EM_VIRADA_VALIDACAO, MODO_CONSUMIDOR_ERP_ATIVO e MODO_COMPAT_MAXPEDIDO_ATIVO', () => {
    expect(
      RecusaBloqueioHubModo.safeParse({
        codigo: 'MODO_CONSUMIDOR_ERP_ATIVO',
        mensagem: 'Bloqueado para evitar duplicidade.',
        detalhes: { modo_atual: 'consumidor_erp_rest', entidade: 'cliente' },
        erros: [{ codigo: 'MODO_CONSUMIDOR_ERP_ATIVO', campo: null, mensagem: 'Bloqueado' }],
      }).success,
    ).toBe(true);
    expect(
      RecusaBloqueioHubModo.safeParse({
        codigo: 'EM_VIRADA_VALIDACAO',
        mensagem: 'Em virada.',
        detalhes: { modo_atual: 'em_virada_validacao', entidade: 'produto' },
      }).success,
    ).toBe(true);
    expect(
      RecusaBloqueioHubModo.safeParse({
        codigo: 'MODO_COMPAT_MAXPEDIDO_ATIVO',
        mensagem: 'Modo compatibilidade ativo.',
        detalhes: { modo_atual: 'compatibilidade_maxpedido', entidade: 'rota' },
      }).success,
    ).toBe(true);
    expect(
      RecusaBloqueioHubModo.safeParse({
        codigo: 'OUTRO_ERRO',
        mensagem: 'x',
        detalhes: { modo_atual: 'hub_proprio', entidade: 'produto' },
      }).success,
    ).toBe(false);
  });

  it('RN-INT-33: EmpresaModoResumo e EmpresaModoAlterarEntrada validam estados e pré-condições', () => {
    expect(
      EmpresaModoResumo.safeParse({
        modo: 'hub_proprio',
        origem: 'padrao',
        alterado_em: null,
        alterado_por_usuario_id: null,
        motivo: null,
        virada_iniciada_em: null,
        virada_concluida_em: null,
        ultima_reconciliacao_em: null,
        reconciliacao_ok: false,
        transicoes_permitidas: ['em_virada_validacao'],
      }).success,
    ).toBe(true);
    expect(
      EmpresaModoAlterarEntrada.safeParse({
        modo: 'consumidor_erp_rest',
        motivo: 'Virada validada sem divergências',
        reconciliacao_ok: true,
        pedido_teste_validado: true,
      }).success,
    ).toBe(true);
    expect(EmpresaModoAlterarEntrada.safeParse({ modo: 'desconhecido' }).success).toBe(false);
  });
});

describe('RN-INT-26 / RN-INT-27: credenciais com nome e escopos[] mantendo compatibilidade legada', () => {
  it('RN-INT-26: ConectorCriar, ConectorAtualizar, ChaveConectorCriada e RotacionarChaveEntrada aceitam escopos granulares, legado e omissão', () => {
    // Legado sem escopos/nome_credencial segue 100% válido
    expect(ConectorCriar.safeParse({ conector_id: 'erp-matriz', nome: 'ERP Matriz' }).success).toBe(true);
    // Novo com escopos granulares + nome_credencial
    expect(
      ConectorCriar.safeParse({
        conector_id: 'erp-rest',
        nome: 'ERP Nuvem',
        tipo: 'nuvem',
        escopos: ['produtos:ler', 'produtos:escrever', 'pedidos:ler'],
        nome_credencial: 'Chave Principal ERP',
      }).success,
    ).toBe(true);
    // Escopo inválido ou duplicado é recusado
    expect(ConectorCriar.safeParse({ conector_id: 'erp-x', nome: 'X', escopos: ['pedidos:lote'] }).success).toBe(false);
    expect(ConectorCriar.safeParse({ conector_id: 'erp-x', nome: 'X', escopos: ['produtos:ler', 'produtos:ler'] }).success).toBe(false);
    expect(ConectorAtualizar.safeParse({ escopos: ['integracao.v1'], nome_credencial: null }).success).toBe(true);
    expect(RotacionarChaveEntrada.safeParse({ convivencia_min: 60, escopos: ['clientes:ler'], nome: 'Rotação Q4' }).success).toBe(true);
    expect(
      ChaveConectorCriada.safeParse({
        conector_id: 'erp-rest',
        tenant_id: UUID,
        escopo: ESCOPO_CHAVE_CONECTOR,
        escopos: ['produtos:ler', 'produtos:ler'],
        nome: 'Chave Principal',
        chave: 'mxc_12345678901234567890123456789012',
        prefixo: 'mxc_1234',
        criada_em: AGORA,
      }).success,
    ).toBe(false);
    expect(
      ChaveResumo.safeParse({
        prefixo: 'mxc_1234',
        nome: 'BI Leitura',
        escopos: ['produtos:ler'],
        criada_em: AGORA,
        anterior_prefixo: null,
        anterior_valida_ate: null,
        expira_em: null,
      }).success,
    ).toBe(true);
  });
});

describe('RN-INT-28 / RN-INT-32: conexão com o Macuxi ERP e mascaramento de segredos na saída', () => {
  it('RN-INT-28/RN-INT-32: entrada exige HTTPS e cadência mínima de 15 min', () => {
    expect(
      ConexaoErpRestEntrada.parse({
        url_base: 'https://erp.macuxifdv.com.br',
        conector_id: 'macuxi-erp-prod',
        chave_api: 'mxe_chave_teste_1234567890',
        webhook_segredo: 'whsec_segredo_teste_123456',
      }).cadencia_delta_min,
    ).toBe(CADENCIA_DELTA_MIN_MINUTOS);
    expect(ConexaoErpRestEntrada.safeParse({ url_base: 'http://erp.macuxifdv.com.br', conector_id: 'erp' }).success).toBe(false);
    expect(ConexaoErpRestEntrada.safeParse({ url_base: 'https://erp.macuxifdv.com.br?a=1', conector_id: 'erp' }).success).toBe(false);
    expect(ConexaoErpRestEntrada.safeParse({ url_base: 'https://erp.macuxifdv.com.br', conector_id: 'erp', cadencia_delta_min: 14 }).success).toBe(false);
  });

  it('RN-INT-28: saída mascara segredos (8 primeiros chars) e rejeita estritamente qualquer campo de segredo/cifra', () => {
    const resumo = montarResumoConexaoErpRest({
      id: UUID,
      url_base: 'https://erp.macuxifdv.com.br',
      conector_id: 'macuxi-erp-01',
      chave_api_prefixo: 'mxe_abcd1234',
      tem_chave_api: true,
      webhook_segredo_prefixo: 'whsec_9988',
      tem_webhook_segredo: true,
      webhook_rotacao_expira_em: '2026-12-05T12:00:00.000Z',
      cadencia_delta_min: 15,
      webhook_ativo: true,
      ultimo_sincronismo_em: AGORA,
      ultimo_status: 'ok',
      ultimo_teste_em: AGORA,
      ultimo_teste_ok: true,
      pausado_em: null,
      motivo_pausa: null,
      ativo: true,
      atualizado_em: AGORA,
      agora: AGORA,
    });
    expect(resumo.chave_api_prefixo).toBe('mxe_abcd');
    expect(resumo.chave_api_mascarada).toBe('mxe_abcd••••••••');
    expect(resumo.webhook_segredo_prefixo).toBe('whsec_99');
    expect(resumo.webhook_segredo_mascarado).toBe('whsec_99••••••••');
    expect(resumo.webhook_rotacao_ativa).toBe(true);
    // `.strict()` impede vazamento acidental de chave/segredo/cifra
    expect(ConexaoErpRestResumo.safeParse({ ...resumo, chave_api: 'segredo-em-claro' }).success).toBe(false);
    expect(ConexaoErpRestResumo.safeParse({ ...resumo, chave_api_cifrada: Buffer.from('x') }).success).toBe(false);
    expect(ConexaoErpRestResumo.safeParse({ ...resumo, webhook_segredo: 'segredo-hmac' }).success).toBe(false);
    expect(resumo.transporte_http).toBeUndefined();
    expect(resumo.aplicacao_dados).toBeUndefined();

    // CICLO-02/03: campos aditivos opcionais de transporte HTTP e aplicação dos dados
    const resumoComTelemetria = montarResumoConexaoErpRest({
      id: UUID,
      url_base: 'https://erp.macuxifdv.com.br',
      conector_id: 'macuxi-erp-01',
      chave_api_prefixo: 'mxe_abcd1234',
      tem_chave_api: true,
      webhook_segredo_prefixo: null,
      tem_webhook_segredo: false,
      webhook_rotacao_expira_em: null,
      cadencia_delta_min: 15,
      webhook_ativo: false,
      ultimo_sincronismo_em: AGORA,
      ultimo_status: 'transporte_ok_com_rejeicoes',
      ultimo_teste_em: AGORA,
      ultimo_teste_ok: true,
      pausado_em: null,
      motivo_pausa: null,
      ativo: true,
      atualizado_em: AGORA,
      transporte_http: {
        status: 'ok',
        recursos_com_falha: 0,
        tentativas_falha_total: 0,
        ultimo_erro_codigo: null,
      },
      aplicacao_dados: {
        status: 'com_rejeicoes',
        lotes_com_erro: 3,
        linhas_rejeitadas: 3,
        registros_afetados: [
          {
            entidade: 'filial',
            external_id: 'FIL-02',
            campo: 'codigo',
            codigo: 'regra_invalida',
            mensagem: 'Conflito de código 0002',
            ocorrido_em: AGORA,
          },
        ],
      },
      agora: AGORA,
    });
    expect(resumoComTelemetria.transporte_http).toEqual({
      status: 'ok',
      recursos_com_falha: 0,
      tentativas_falha_total: 0,
      ultimo_erro_codigo: null,
    });
    expect(resumoComTelemetria.aplicacao_dados).toMatchObject({
      status: 'com_rejeicoes',
      lotes_com_erro: 3,
      linhas_rejeitadas: 3,
    });
    expect(resumoComTelemetria.aplicacao_dados?.registros_afetados).toHaveLength(1);
  });
});
