/**
 * FDV-02 × Postgres real: comprova no banco com RLS (`vendedor.forma_pagamento` e `vendedor.prazo_pagamento`) que:
 * - prazo cuja forma ainda não chegou lança `ReferenciaAusente` com `err.name === 'ReferenciaAusenteErp'`;
 * - conflito de `codigo` entre dois `external_id`s distintos lança `ErroConflitoFormaPagamentoErp` /
 *   `ErroConflitoPrazoPagamentoErp` (sem vazar SQLSTATE 23505 genérico), mantendo o registro original intacto;
 * - atualização do mesmo `external_id` continua idempotente.
 * Pula sem Postgres; com MACUXI_PG_EXIGIR=1 falha.
 */
import { randomUUID } from 'node:crypto';
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  aplicarFormaDoErp,
  aplicarPrazoDoErp,
  ErroConflitoFormaPagamentoErp,
  ErroConflitoPrazoPagamentoErp,
  ReferenciaAusente,
} from './formas-erp';

const A = DOIS_TENANTS.A;
const SUF = randomUUID().slice(0, 6).toUpperCase();
const COD_FORMA = `FDV02F${SUF}`;
const COD_PRAZO = `FDV02P${SUF}`;
const EXT_F1 = `EXT-F1-${SUF}`;
const EXT_F2 = `EXT-F2-${SUF}`;
const EXT_FAUSENTE = `EXT-FAUS-${SUF}`;
const EXT_P1 = `EXT-P1-${SUF}`;
const EXT_P2 = `EXT-P2-${SUF}`;

describe.skipIf(semBanco())(
  'Vendedor × Postgres (FDV-02): ReferenciaAusenteErp e ErroConflitoFormaPagamentoErp / Prazo',
  () => {
    let pool: pg.Pool;

    const limpar = async () => {
      await comTenant(pool, A.tenantId, async (db) => {
        await db.query(
          'delete from vendedor.prazo_pagamento where external_id = any($1::text[]) or upper(btrim(codigo)) = $2',
          [[EXT_P1, EXT_P2], COD_PRAZO],
        );
        await db.query(
          'delete from vendedor.forma_pagamento where external_id = any($1::text[]) or upper(btrim(codigo)) = $2',
          [[EXT_F1, EXT_F2], COD_FORMA],
        );
      });
    };

    beforeAll(async () => {
      const b = await banco();
      pool = new pg.Pool({ connectionString: b.urlApp, max: 2 });
      await limpar();
    });

    beforeEach(async () => {
      await limpar();
    });

    afterAll(async () => {
      if (pool) {
        await limpar();
        await pool.end();
      }
    });

    it('FDV-02 / RN-INT-04: prazo com forma ausente lança ReferenciaAusente com name ReferenciaAusenteErp', async () => {
      await comTenant(pool, A.tenantId, async (db) => {
        const err = await aplicarPrazoDoErp(db, {
          external_id: EXT_P1,
          forma_external_id: EXT_FAUSENTE,
          codigo: COD_PRAZO,
          parcelas_dias: [30],
          prazo_medio_dias: 30,
        }).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(ReferenciaAusente);
        expect((err as ReferenciaAusente).name).toBe('ReferenciaAusenteErp');
      });
    });

    it('FDV-02 / RN-VEN-24: dois external_ids disputando o mesmo código de forma lançam ErroConflitoFormaPagamentoErp e preservam a original', async () => {
      await comTenant(pool, A.tenantId, async (db) => {
        const criada = await aplicarFormaDoErp(db, {
          external_id: EXT_F1,
          codigo: COD_FORMA,
          nome: 'Forma Original',
        });
        expect(criada.acao).toBe('inserida');

        const atualizada = await aplicarFormaDoErp(db, {
          external_id: EXT_F1,
          codigo: COD_FORMA.toLowerCase(),
          nome: 'Forma Atualizada',
        });
        expect(atualizada).toEqual({ id: criada.id, acao: 'atualizada' });

        const err = await aplicarFormaDoErp(db, {
          external_id: EXT_F2,
          codigo: ` ${COD_FORMA.toLowerCase()} `,
          nome: 'Forma Conflitante',
        }).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(ErroConflitoFormaPagamentoErp);
        expect((err as ErroConflitoFormaPagamentoErp).name).toBe('ErroConflitoFormaPagamentoErp');
        expect((err as ErroConflitoFormaPagamentoErp).conflitoExternalId).toBe(EXT_F1);

        const { rows } = await db.query<{ external_id: string; nome: string }>(
          'select external_id, nome from vendedor.forma_pagamento where codigo = $1 and deleted_at is null',
          [COD_FORMA],
        );
        expect(rows).toEqual([{ external_id: EXT_F1, nome: 'Forma Atualizada' }]);
      });
    });

    it('FDV-02 / RN-VEN-24: adota idempotentemente forma viva com external_id IS NULL pelo código normalizado (BOLETO / boleto) e mantém recusa contra outro external_id vivo', async () => {
      await comTenant(pool, A.tenantId, async (db) => {
        const manualId = (
          await db.query<{ id: string }>(
            `insert into vendedor.forma_pagamento (tenant_id, external_id, codigo, nome, ativo, ordem)
             values (plataforma.tenant_atual(), null, $1, 'Boleto Manual', false, 5) returning id`,
            [COD_FORMA.toLowerCase()],
          )
        ).rows[0]!.id;

        // Primeira entrega do ERP com código em maiúsculas adota o registro existente (sem duplicar)
        const adotada = await aplicarFormaDoErp(db, {
          external_id: EXT_F1,
          codigo: ` ${COD_FORMA} `,
          nome: 'Boleto ERP',
          ativo: true,
          ordem: 2,
        });
        expect(adotada).toEqual({ id: manualId, acao: 'adotada' });

        // Reenvio com código em minúsculas e mesmo external_id é idempotente (atualiza o mesmo id)
        const repetida = await aplicarFormaDoErp(db, {
          external_id: EXT_F1,
          codigo: COD_FORMA.toLowerCase(),
          nome: 'Boleto ERP Atualizado',
          ativo: true,
          ordem: 3,
        });
        expect(repetida).toEqual({ id: manualId, acao: 'atualizada' });

        // Outro external_id tentando o mesmo código normalizado continua sendo recusado sem sobrescrever
        const err = await aplicarFormaDoErp(db, {
          external_id: EXT_F2,
          codigo: COD_FORMA,
          nome: 'Boleto Conflitante',
        }).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(ErroConflitoFormaPagamentoErp);
        expect((err as ErroConflitoFormaPagamentoErp).conflitoExternalId).toBe(EXT_F1);

        const { rows } = await db.query<{
          id: string;
          external_id: string | null;
          codigo: string;
          nome: string;
          ativo: boolean;
          ordem: number;
        }>(
          'select id, external_id, codigo, nome, ativo, ordem from vendedor.forma_pagamento where upper(btrim(codigo)) = $1 and deleted_at is null',
          [COD_FORMA],
        );
        expect(rows).toEqual([
          {
            id: manualId,
            external_id: EXT_F1,
            codigo: COD_FORMA,
            nome: 'Boleto ERP Atualizado',
            ativo: true,
            ordem: 3,
          },
        ]);
      });
    });

    it('FDV-02 / RN-VEN-24: dois external_ids disputando o mesmo código de prazo lançam ErroConflitoPrazoPagamentoErp e preservam o original', async () => {
      await comTenant(pool, A.tenantId, async (db) => {
        await aplicarFormaDoErp(db, { external_id: EXT_F1, codigo: COD_FORMA, nome: 'Forma Base' });
        const criado = await aplicarPrazoDoErp(db, {
          external_id: EXT_P1,
          forma_external_id: EXT_F1,
          codigo: COD_PRAZO,
          parcelas_dias: [30],
          prazo_medio_dias: 30,
        });
        expect(criado.acao).toBe('inserida');

        const err = await aplicarPrazoDoErp(db, {
          external_id: EXT_P2,
          forma_external_id: EXT_F1,
          codigo: ` ${COD_PRAZO.toLowerCase()} `,
          parcelas_dias: [60],
          prazo_medio_dias: 60,
        }).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(ErroConflitoPrazoPagamentoErp);
        expect((err as ErroConflitoPrazoPagamentoErp).name).toBe('ErroConflitoPrazoPagamentoErp');
        expect((err as ErroConflitoPrazoPagamentoErp).conflitoExternalId).toBe(EXT_P1);

        const { rows } = await db.query<{ external_id: string; prazo_medio_dias: number }>(
          'select external_id, prazo_medio_dias from vendedor.prazo_pagamento where codigo = $1 and deleted_at is null',
          [COD_PRAZO],
        );
        expect(rows).toEqual([{ external_id: EXT_P1, prazo_medio_dias: 30 }]);
      });
    });
  },
);
