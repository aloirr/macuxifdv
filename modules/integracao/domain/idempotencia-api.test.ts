/**
 * Testes unitários da regra de `Idempotency-Key` com retenção de 24 h (ADR 0089 §2.2, RN-INT-25).
 */
import { sha256Hex } from '@macuxi/platform-sdk/sha256';
import { describe, expect, it } from 'vitest';
import {
  calcularExpiracaoIdempotenciaApi,
  conteudoCanonicoIdempotenciaApi,
  decidirIdempotenciaApi,
  RETENCAO_IDEMPOTENCIA_API_HORAS,
  validarChaveIdempotenciaApi,
} from './idempotencia-api';

const AGORA = '2026-12-04T12:00:00.000Z';
const EXPIRA_FUTURO = '2026-12-05T12:00:00.000Z';
const EXPIRA_PASSADO = '2026-12-04T11:59:59.000Z';
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

describe('RN-INT-25: Idempotency-Key 24 h para rotas REST unitárias', () => {
  it('RN-INT-25: valida formato 16..128 chars seguros e recusa chaves curtas, ausentes ou com espaços', () => {
    expect(validarChaveIdempotenciaApi('pedido:1234567890abcdef')).toEqual({ ok: true, chave: 'pedido:1234567890abcdef' });
    expect(validarChaveIdempotenciaApi('a'.repeat(16))).toEqual({ ok: true, chave: 'a'.repeat(16) });
    expect(validarChaveIdempotenciaApi('a'.repeat(128))).toEqual({ ok: true, chave: 'a'.repeat(128) });
    for (const ruim of [undefined, null, '', 'curta', 'a'.repeat(15), 'a'.repeat(129), 'chave com espaco 123456', 'chave/barra/12345678']) {
      expect(validarChaveIdempotenciaApi(ruim)).toMatchObject({ ok: false, status: 400, codigo: 'CHAVE_IDEMPOTENCIA_INVALIDA' });
    }
  });

  it('RN-INT-25: calcula expiração exata de 24 horas e serializa corpo de forma canônica preservando null para PATCH', () => {
    expect(RETENCAO_IDEMPOTENCIA_API_HORAS).toBe(24);
    expect(calcularExpiracaoIdempotenciaApi(AGORA)).toBe(EXPIRA_FUTURO);
    expect(conteudoCanonicoIdempotenciaApi({ b: 2, a: 1 })).toBe(conteudoCanonicoIdempotenciaApi({ a: 1, b: 2 }));
    // PATCH: `{ campo: null }` (limpar campo) deve produzir representação e hash distintos de `{}` (não tocar)
    const comNulo = conteudoCanonicoIdempotenciaApi({ campo: null });
    const vazio = conteudoCanonicoIdempotenciaApi({});
    expect(comNulo).toBe('{"campo":null}');
    expect(vazio).toBe('{}');
    expect(comNulo).not.toBe(vazio);
    expect(sha256Hex(comNulo)).not.toBe(sha256Hex(vazio));
    // Preserva null também em objetos aninhados e itens de arrays, ignorando apenas `undefined`
    expect(conteudoCanonicoIdempotenciaApi({ a: undefined, nested: { x: null }, lista: [{ y: null }] })).toBe(
      '{"lista":[{"y":null}],"nested":{"x":null}}',
    );
  });

  it('RN-INT-25: chave nova -> executar; repetição idêntica dentro de 24 h -> repetir; divergência -> 409 CONFLITO; expirada -> expirada', () => {
    expect(decidirIdempotenciaApi({ existente: null, metodo: 'POST', caminho: '/produtos', hashCorpo: HASH_A, agoraIso: AGORA })).toEqual({ acao: 'executar' });

    const existente = {
      metodo: 'POST' as const,
      caminho: '/produtos',
      hash_corpo: HASH_A,
      status_http: 201,
      resposta_json: { id: 'p1' },
      expira_em: EXPIRA_FUTURO,
    };
    expect(decidirIdempotenciaApi({ existente, metodo: 'POST', caminho: '/produtos', hashCorpo: HASH_A, agoraIso: AGORA })).toEqual({
      acao: 'repetir',
      status_http: 201,
      resposta_json: { id: 'p1' },
    });

    // Corpo diferente -> 409 CONFLITO
    expect(decidirIdempotenciaApi({ existente, metodo: 'POST', caminho: '/produtos', hashCorpo: HASH_B, agoraIso: AGORA })).toMatchObject({
      acao: 'conflito',
      status: 409,
      codigo: 'CONFLITO',
    });
    // Caminho ou método diferente -> 409 CONFLITO
    expect(decidirIdempotenciaApi({ existente, metodo: 'PUT', caminho: '/produtos', hashCorpo: HASH_A, agoraIso: AGORA })).toMatchObject({
      acao: 'conflito',
      status: 409,
      codigo: 'CONFLITO',
    });
    expect(decidirIdempotenciaApi({ existente, metodo: 'POST', caminho: '/clientes', hashCorpo: HASH_A, agoraIso: AGORA })).toMatchObject({
      acao: 'conflito',
      status: 409,
      codigo: 'CONFLITO',
    });

    // Expirada (> 24 h) -> expirada (permite nova gravação)
    expect(
      decidirIdempotenciaApi({ existente: { ...existente, expira_em: EXPIRA_PASSADO }, metodo: 'POST', caminho: '/produtos', hashCorpo: HASH_B, agoraIso: AGORA }),
    ).toEqual({ acao: 'expirada' });
  });
});
