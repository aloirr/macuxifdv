import { describe, expect, it, vi } from 'vitest';
import {
  expurgarOutbox,
  expurgarRetencaoIntegracao,
  LOTE_EXPURGO_INTEGRACAO,
  LOTE_EXPURGO_OUTBOX,
  SQL_EXPURGO_INTEGRACAO,
  SQL_EXPURGO_OUTBOX,
} from './expurgo-retencao';

const AGORA = new Date('2026-12-13T03:00:00.000Z');

describe('expurgo de outbox e retenção de integração (1D-07)', () => {
  it('expurgarOutbox: soma múltiplos lotes enquanto vierem cheios e respeita maxLotes', async () => {
    const respostas = [
      [
        { item: 'evento', quantidade: LOTE_EXPURGO_OUTBOX },
        { item: 'evento_consumo', quantidade: 12_000 },
      ],
      [
        { item: 'evento', quantidade: 42 },
        { item: 'evento_consumo', quantidade: 84 },
      ],
    ];
    const query = vi.fn(async (sql: string, params: unknown[]) => {
      expect(sql).toBe(SQL_EXPURGO_OUTBOX);
      expect(params).toEqual([AGORA.toISOString(), LOTE_EXPURGO_OUTBOX]);
      return { rows: respostas.shift() ?? [] };
    });
    expect(await expurgarOutbox({ query }, AGORA)).toEqual({
      lotes: 2,
      evento: LOTE_EXPURGO_OUTBOX + 42,
      evento_consumo: 12_084,
    });

    const sempreCheio = vi.fn(async () => ({
      rows: [
        { item: 'evento', quantidade: LOTE_EXPURGO_OUTBOX },
        { item: 'evento_consumo', quantidade: LOTE_EXPURGO_OUTBOX },
      ],
    }));
    expect(await expurgarOutbox({ query: sempreCheio }, AGORA, 3)).toEqual({
      lotes: 3,
      evento: 3 * LOTE_EXPURGO_OUTBOX,
      evento_consumo: 3 * LOTE_EXPURGO_OUTBOX,
    });
  });

  it('expurgarRetencaoIntegracao: agrega contagens por item em lotes até esvaziar ou atingir maxLotes', async () => {
    const respostas = [
      [
        { item: 'idempotencia_api', quantidade: LOTE_EXPURGO_INTEGRACAO },
        { item: 'lote_staging.corpo', quantidade: 300 },
      ],
      [
        { item: 'idempotencia_api', quantidade: 15 },
        { item: 'webhook_recebido.payload', quantidade: 7 },
      ],
    ];
    const query = vi.fn(async (sql: string, params: unknown[]) => {
      expect(sql).toBe(SQL_EXPURGO_INTEGRACAO);
      expect(params).toEqual([AGORA.toISOString(), LOTE_EXPURGO_INTEGRACAO]);
      return { rows: respostas.shift() ?? [] };
    });
    expect(await expurgarRetencaoIntegracao({ query }, AGORA)).toEqual({
      lotes: 2,
      total: LOTE_EXPURGO_INTEGRACAO + 322,
      totais: {
        idempotencia_api: LOTE_EXPURGO_INTEGRACAO + 15,
        'lote_staging.corpo': 300,
        'webhook_recebido.payload': 7,
      },
    });
  });
});
