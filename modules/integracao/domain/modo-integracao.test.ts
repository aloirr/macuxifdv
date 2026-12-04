/**
 * Testes unitários puros do modo de integração, trava anti-duplicidade 409 e escopos granulares
 * (ADR 0089, T-0227 Fase 2B; RN-INT-24, RN-INT-26, RN-INT-33).
 */
import { describe, expect, it } from 'vitest';
import {
  ENTIDADES_LEGADAS_HUB_FDV,
  ESCOPO_LEGADO_CONECTOR,
  RECURSOS_ALINHADOS_ADR_0027,
  RECURSOS_EXCLUSIVOS_FDV,
} from '@macuxi/platform-sdk';
import {
  avaliarBloqueioEscritaHub,
  avaliarChaveConector,
  avaliarEscopoCredencial,
  avaliarMudancaModoIntegracao,
  resolverModoIntegracao,
} from './index';

const AGORA = '2026-12-04T12:00:00.000Z';

describe('RN-INT-24: resolução do modo e trava anti-duplicidade 409 do Hub externo', () => {
  it('RN-INT-24: ausência de linha (null/undefined) equivale a hub_proprio (retrocompatível)', () => {
    expect(resolverModoIntegracao(null)).toBe('hub_proprio');
    expect(resolverModoIntegracao(undefined)).toBe('hub_proprio');
    expect(resolverModoIntegracao('')).toBe('hub_proprio');
    expect(resolverModoIntegracao('em_virada_validacao')).toBe('em_virada_validacao');
    expect(resolverModoIntegracao('consumidor_erp_rest')).toBe('consumidor_erp_rest');
  });

  it('RN-INT-24: em hub_proprio todas as escritas do Hub são permitidas', () => {
    for (const entidade of ENTIDADES_LEGADAS_HUB_FDV) {
      expect(avaliarBloqueioEscritaHub({ modo: 'hub_proprio', recursoOuEntidade: entidade })).toEqual({ permitido: true });
    }
    expect(avaliarBloqueioEscritaHub({ modo: 'hub_proprio', recursoOuEntidade: 'pedidos' })).toEqual({ permitido: true });
    expect(avaliarBloqueioEscritaHub({ modo: 'hub_proprio', recursoOuEntidade: 'pre-cadastros' })).toEqual({ permitido: true });
  });

  it('RN-INT-24: em em_virada_validacao bloqueia escrita nos 14 recursos alinhados ao ERP com 409 EM_VIRADA_VALIDACAO', () => {
    for (const recurso of RECURSOS_ALINHADOS_ADR_0027) {
      const r = avaliarBloqueioEscritaHub({ modo: 'em_virada_validacao', recursoOuEntidade: recurso });
      expect(r.permitido).toBe(false);
      if (!r.permitido) {
        expect(r.status).toBe(409);
        expect(r.codigo).toBe('EM_VIRADA_VALIDACAO');
        expect(r.detalhes).toEqual({ modo_atual: 'em_virada_validacao', entidade: recurso });
        expect(r.erros[0].codigo).toBe('EM_VIRADA_VALIDACAO');
      }
    }
  });

  it('RN-INT-24: em consumidor_erp_rest bloqueia escrita nos 14 recursos alinhados ao ERP com 409 MODO_CONSUMIDOR_ERP_ATIVO', () => {
    for (const entidade of ['filial', 'vendedor', 'catalogo_no', 'produto', 'produto_unidade', 'preco', 'estoque', 'cliente', 'cliente_endereco', 'titulo', 'nota', 'pedidos', 'pre-cadastros']) {
      const r = avaliarBloqueioEscritaHub({ modo: 'consumidor_erp_rest', recursoOuEntidade: entidade });
      expect(r.permitido).toBe(false);
      if (!r.permitido) {
        expect(r.status).toBe(409);
        expect(r.codigo).toBe('MODO_CONSUMIDOR_ERP_ATIVO');
        expect(r.detalhes).toEqual({ modo_atual: 'consumidor_erp_rest', entidade });
      }
    }
  });

  it('RN-INT-24: leituras e os 3 recursos exclusivos do FDV permanecem liberados em qualquer modo', () => {
    for (const modo of ['em_virada_validacao', 'consumidor_erp_rest'] as const) {
      expect(avaliarBloqueioEscritaHub({ modo, recursoOuEntidade: 'cliente', operacao: 'leitura' })).toEqual({ permitido: true });
      for (const exclusivo of [...RECURSOS_EXCLUSIVOS_FDV, 'transportadora', 'tabela_escalonada', 'rota']) {
        expect(avaliarBloqueioEscritaHub({ modo, recursoOuEntidade: exclusivo, operacao: 'escrita' })).toEqual({ permitido: true });
      }
    }
  });
});

describe('RN-INT-33: máquina de estados da virada controlada (integracao.empresa_modo)', () => {
  it('RN-INT-33: bloqueia salto direto hub_proprio -> consumidor_erp_rest e transição para o mesmo modo', () => {
    const salto = avaliarMudancaModoIntegracao({ de: 'hub_proprio', para: 'consumidor_erp_rest', agoraIso: AGORA });
    expect(salto).toMatchObject({ ok: false, status: 409, motivo: 'transicao_nao_permitida' });
    const mesmo = avaliarMudancaModoIntegracao({ de: 'hub_proprio', para: 'hub_proprio', agoraIso: AGORA });
    expect(mesmo).toMatchObject({ ok: false, status: 409, motivo: 'mesmo_modo' });
  });

  it('RN-INT-33: inicia virada (hub_proprio -> em_virada_validacao) gravando virada_iniciada_em', () => {
    const r = avaliarMudancaModoIntegracao({ de: 'hub_proprio', para: 'em_virada_validacao', agoraIso: AGORA, motivo: 'Início do piloto' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.estado).toMatchObject({
        modo: 'em_virada_validacao',
        motivo: 'Início do piloto',
        virada_iniciada_em: AGORA,
        virada_concluida_em: null,
        reconciliacao_ok: false,
        pausarWorkerErp: false,
      });
      expect(r.transicoes_permitidas).toEqual(['consumidor_erp_rest', 'hub_proprio']);
    }
  });

  it('RN-INT-33: promoção em_virada_validacao -> consumidor_erp_rest exige reconciliacaoOk e pedidoTesteValidado', () => {
    expect(
      avaliarMudancaModoIntegracao({ de: 'em_virada_validacao', para: 'consumidor_erp_rest', agoraIso: AGORA, reconciliacaoOk: false, pedidoTesteValidado: true }),
    ).toMatchObject({ ok: false, status: 409, motivo: 'reconciliacao_pendente' });

    expect(
      avaliarMudancaModoIntegracao({ de: 'em_virada_validacao', para: 'consumidor_erp_rest', agoraIso: AGORA, reconciliacaoOk: true, pedidoTesteValidado: false }),
    ).toMatchObject({ ok: false, status: 409, motivo: 'pedido_teste_pendente' });

    const ok = avaliarMudancaModoIntegracao({
      de: 'em_virada_validacao',
      para: 'consumidor_erp_rest',
      agoraIso: AGORA,
      reconciliacaoOk: true,
      pedidoTesteValidado: true,
      viradaIniciadaEmAtual: '2026-12-04T10:00:00.000Z',
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.estado.virada_iniciada_em).toBe('2026-12-04T10:00:00.000Z');
      expect(ok.estado.virada_concluida_em).toBe(AGORA);
      expect(ok.estado.reconciliacao_ok).toBe(true);
      expect(ok.transicoes_permitidas).toEqual(['hub_proprio']);
    }
  });

  it('RN-INT-33: rollback consumidor_erp_rest -> hub_proprio exige workerErpPausado e sinaliza pausa do worker', () => {
    expect(
      avaliarMudancaModoIntegracao({ de: 'consumidor_erp_rest', para: 'hub_proprio', agoraIso: AGORA, workerErpPausado: false }),
    ).toMatchObject({ ok: false, status: 409, motivo: 'worker_erp_ativo' });

    const rollback = avaliarMudancaModoIntegracao({
      de: 'consumidor_erp_rest',
      para: 'hub_proprio',
      agoraIso: AGORA,
      workerErpPausado: true,
      motivo: 'Rollback preventivo',
    });
    expect(rollback.ok).toBe(true);
    if (rollback.ok) {
      expect(rollback.estado.pausarWorkerErp).toBe(true);
      expect(rollback.estado.virada_concluida_em).toBeNull();
      expect(rollback.estado.reconciliacao_ok).toBe(false);
    }
  });
});

describe('RN-INT-26: avaliação de escopos granulares e compatibilidade legada integracao.v1', () => {
  it('RN-INT-26: chave legada integracao.v1 (ou escopos ausentes) expande para entidades e pedidos do Conector', () => {
    expect(
      avaliarEscopoCredencial({
        escopos: [ESCOPO_LEGADO_CONECTOR],
        recurso: 'produtos',
        acao: 'lote',
        contextoLegado: { entidades: ['produto'], recebePedidos: true },
      }),
    ).toEqual({ permitido: true });
    expect(
      avaliarEscopoCredencial({
        escopos: undefined,
        recurso: 'pedidos',
        acao: 'escrever',
        contextoLegado: { entidades: ['produto'], recebePedidos: true },
      }),
    ).toEqual({ permitido: true });
    expect(
      avaliarEscopoCredencial({
        escopos: [ESCOPO_LEGADO_CONECTOR],
        recurso: 'clientes',
        acao: 'lote',
        contextoLegado: { entidades: ['produto'], recebePedidos: false },
      }),
    ).toMatchObject({ permitido: false, status: 403, codigo: 'ESCOPO_INSUFICIENTE' });
  });

  it('RN-INT-26: chave granular autoriza apenas os escopos concedidos e não vaza escopos na recusa 403', () => {
    expect(avaliarEscopoCredencial({ escopos: ['produtos:ler', 'produtos:lote'], recurso: 'produtos', acao: 'lote' })).toEqual({ permitido: true });
    const negado = avaliarEscopoCredencial({ escopos: ['produtos:ler'], recurso: 'produtos', acao: 'lote' });
    expect(negado).toMatchObject({ permitido: false, status: 403, codigo: 'ESCOPO_INSUFICIENTE' });
    if (!negado.permitido) {
      expect(negado.mensagem).not.toContain('produtos:ler');
    }
    // Combinação fora da matriz (`pedidos:lote`) é sempre negada
    expect(avaliarEscopoCredencial({ escopos: [ESCOPO_LEGADO_CONECTOR], recurso: 'pedidos', acao: 'lote' })).toMatchObject({
      permitido: false,
      status: 403,
      codigo: 'ESCOPO_INSUFICIENTE',
    });
  });

  it('RN-INT-26: avaliarChaveConector aceita chaves com escopos granulares válidos e rejeita escopos inválidos', () => {
    const base = {
      conector_id: 'erp-rest',
      conector_ativo: true,
      escopo: ESCOPO_LEGADO_CONECTOR,
      papel: 'atual' as const,
      criada_em: '2026-12-01T00:00:00.000Z',
      expira_em: null,
      anterior_valida_ate: null,
      revogada_em: null,
    };
    expect(avaliarChaveConector({ chave: { ...base, escopos: ['produtos:ler', 'pedidos:escrever'] }, conector_id_cabecalho: 'erp-rest', agora: AGORA })).toMatchObject({ ok: true });
    expect(avaliarChaveConector({ chave: { ...base, escopos: ['pedidos:lote'] }, conector_id_cabecalho: 'erp-rest', agora: AGORA })).toMatchObject({ ok: false, status: 403, motivo: 'escopo_invalido' });
  });
});
