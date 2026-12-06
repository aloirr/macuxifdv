import { describe, expect, it } from 'vitest';
import {
  ClienteCategoriasRestricaoSchema,
  ConsultaFotosHashRespostaSchema,
  ElegibilidadePrazoValorMinimoSchema,
  EstornoFaturamentoNotaSchema,
  FotoProdutoComHashSchema,
  PrazoPagamentoValorMinimoSchema,
  STATUS_RETORNO_ESTORNO_FATURAMENTO,
  Sha256HexSchema,
  VALOR_MINIMO_PRAZO_PADRAO_CENTS,
} from './mercos-contratos';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const HASH_A = 'A'.repeat(64);
const HASH_A_LOWER = 'a'.repeat(64);

describe('mercos-contratos (@macuxi/platform-sdk)', () => {
  describe('Item 1 — valor_minimo_cents em prazo de pagamento', () => {
    it('assume 0 por padrão e aceita centavos inteiros não negativos', () => {
      expect(PrazoPagamentoValorMinimoSchema.parse({})).toEqual({
        valor_minimo_cents: VALOR_MINIMO_PRAZO_PADRAO_CENTS,
      });
      expect(PrazoPagamentoValorMinimoSchema.parse({ valor_minimo_cents: 150_000 })).toEqual({
        valor_minimo_cents: 150_000,
      });
    });

    it('recusa valor mínimo negativo ou fracionário', () => {
      expect(PrazoPagamentoValorMinimoSchema.safeParse({ valor_minimo_cents: -1 }).success).toBe(false);
      expect(PrazoPagamentoValorMinimoSchema.safeParse({ valor_minimo_cents: 10.5 }).success).toBe(false);
    });

    it('valida resultado de elegibilidade', () => {
      const r = ElegibilidadePrazoValorMinimoSchema.parse({
        prazo_id: UUID_1,
        elegivel: false,
        valor_base_pedido_cents: 80_000,
        valor_minimo_cents: 100_000,
        faltante_cents: 20_000,
      });
      expect(r.faltante_cents).toBe(20_000);
    });
  });

  describe('Item 2 — consulta de hashes SHA-256 de fotos', () => {
    it('normaliza SHA-256 hex para minúsculas e rejeita hashes inválidos', () => {
      expect(Sha256HexSchema.parse(`  ${HASH_A}  `)).toBe(HASH_A_LOWER);
      expect(Sha256HexSchema.safeParse('abc123').success).toBe(false);
      expect(Sha256HexSchema.safeParse('g'.repeat(64)).success).toBe(false);
    });

    it('valida resposta canônica de consulta de hashes das fotos do produto', () => {
      const resposta = ConsultaFotosHashRespostaSchema.parse({
        produto_id: UUID_1,
        produto_external_id: 'SKU-001',
        total_fotos: 1,
        hashes: [HASH_A],
        fotos: [
          {
            midia_id: UUID_2,
            arquivo_id: UUID_3,
            ordem: 1,
            principal: true,
            sha256: HASH_A,
            atualizado_em: '2026-12-06T09:00:00Z',
          },
        ],
      });
      expect(resposta.hashes).toEqual([HASH_A_LOWER]);
      expect(resposta.fotos[0]!.sha256).toBe(HASH_A_LOWER);
    });

    it('aceita payload de foto com sha256 opcional', () => {
      const foto = FotoProdutoComHashSchema.parse({ ordem: 1, principal: true, sha256: HASH_A });
      expect(foto.sha256).toBe(HASH_A_LOWER);
    });
  });

  describe('Item 3 — restrição e liberação de categorias por cliente', () => {
    it('assume restringir_categorias = false por padrão e valida lista de categorias liberadas', () => {
      expect(ClienteCategoriasRestricaoSchema.parse({})).toEqual({ restringir_categorias: false });
      const restrito = ClienteCategoriasRestricaoSchema.parse({
        restringir_categorias: true,
        categorias_liberadas_ids: ['CAT-FREIOS', 'CAT-FILTROS'],
      });
      expect(restrito.restringir_categorias).toBe(true);
      expect(restrito.categorias_liberadas_ids).toEqual(['CAT-FREIOS', 'CAT-FILTROS']);
    });

    it('recusa categoria vazia na lista', () => {
      expect(
        ClienteCategoriasRestricaoSchema.safeParse({
          restringir_categorias: true,
          categorias_liberadas_ids: ['   '],
        }).success,
      ).toBe(false);
    });
  });

  describe('Item 4 — estorno reversível de faturamento de NF', () => {
    it('valida payload de estorno por (numero_nf, serie_nf) com série padrão vazia', () => {
      expect(STATUS_RETORNO_ESTORNO_FATURAMENTO).toBe('faturamento_estornado');
      const estorno = EstornoFaturamentoNotaSchema.parse({
        numero_nf: ' 12345 ',
        motivo: 'Cancelamento SEFAZ',
      });
      expect(estorno).toEqual({
        numero_nf: '12345',
        serie_nf: '',
        motivo: 'Cancelamento SEFAZ',
      });
    });

    it('recusa estorno sem numero_nf ou com motivo acima de 300 chars', () => {
      expect(EstornoFaturamentoNotaSchema.safeParse({ numero_nf: '' }).success).toBe(false);
      expect(EstornoFaturamentoNotaSchema.safeParse({ numero_nf: '123', motivo: 'x'.repeat(301) }).success).toBe(false);
    });
  });
});
