/**
 * FDV-02 × Postgres real (`vendedor.formas_pagamento@1`, dois tenants + RLS):
 * comprova que `CONSULTA_FORMAS_PAGAMENTO` retorna as formas vivas (`deleted_at IS NULL`) do tenant
 * com `id`, `external_id` (`string | null`), `codigo`, `nome` e `ativo`, exclui deletadas e respeita
 * o isolamento entre tenants.
 * Pula sem Postgres; com MACUXI_PG_EXIGIR=1 falha.
 */
import { randomUUID } from 'node:crypto';
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { ClienteBanco, ContextoConsulta } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FormasPagamentoEntradaSchema, FormasPagamentoSaidaSchema } from '../contracts';
import { consultaFormasPagamento } from './formas-pagamento';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const SUF = randomUUID().slice(0, 6).toUpperCase();
const COD_MANUAL = `F02M${SUF}`;
const COD_ERP = `F02E${SUF}`;
const COD_APAGADA = `F02D${SUF}`;
const COD_TENANT_B = `F02B${SUF}`;
const EXT_ERP = `EXT-BOL-${SUF}`;
const EXT_B = `EXT-B-${SUF}`;

describe.skipIf(semBanco())(
  'Vendedor × Postgres (FDV-02): CONSULTA_FORMAS_PAGAMENTO (isolamento por tenant e deleted_at IS NULL)',
  () => {
    let pool: pg.Pool;
    let idManual: string;
    let idErp: string;
    let idApagada: string;
    let idTenantB: string;

    const consultar = async (tenantId: string) =>
      FormasPagamentoSaidaSchema.parse(
        await comTenant(pool, tenantId, (db) =>
          consultaFormasPagamento.executar(FormasPagamentoEntradaSchema.parse({}), {
            db: db as unknown as ClienteBanco,
            usuario: {
              id: tenantId === A.tenantId ? A.usuarios.admin : B.usuarios.admin,
              perfil: 'admin',
              tenant_id: tenantId,
            },
          } as unknown as ContextoConsulta),
        ),
      );

    const limpar = async () => {
      await comTenant(pool, A.tenantId, async (db) => {
        await db.query(
          'delete from vendedor.forma_pagamento where codigo = any($1::text[])',
          [[COD_MANUAL, COD_ERP, COD_APAGADA]],
        );
      });
      await comTenant(pool, B.tenantId, async (db) => {
        await db.query('delete from vendedor.forma_pagamento where codigo = $1', [COD_TENANT_B]);
      });
    };

    beforeAll(async () => {
      const b = await banco();
      pool = new pg.Pool({ connectionString: b.urlApp, max: 2 });
      await limpar();

      await comTenant(pool, A.tenantId, async (db) => {
        idManual = (
          await db.query<{ id: string }>(
            `insert into vendedor.forma_pagamento (tenant_id, external_id, codigo, nome, ativo, ordem)
             values (plataforma.tenant_atual(), null, $1, 'Manual sem external_id', false, 10) returning id`,
            [COD_MANUAL],
          )
        ).rows[0]!.id;
        idErp = (
          await db.query<{ id: string }>(
            `insert into vendedor.forma_pagamento (tenant_id, external_id, codigo, nome, ativo, ordem)
             values (plataforma.tenant_atual(), $1, $2, 'Boleto ERP', true, 20) returning id`,
            [EXT_ERP, COD_ERP],
          )
        ).rows[0]!.id;
        idApagada = (
          await db.query<{ id: string }>(
            `insert into vendedor.forma_pagamento (tenant_id, external_id, codigo, nome, ativo, ordem, deleted_at)
             values (plataforma.tenant_atual(), $1, $2, 'Forma removida', true, 30, now()) returning id`,
            [`EXT-DEL-${SUF}`, COD_APAGADA],
          )
        ).rows[0]!.id;
      });

      await comTenant(pool, B.tenantId, async (db) => {
        idTenantB = (
          await db.query<{ id: string }>(
            `insert into vendedor.forma_pagamento (tenant_id, external_id, codigo, nome, ativo, ordem)
             values (plataforma.tenant_atual(), $1, $2, 'Forma exclusiva B', true, 10) returning id`,
            [EXT_B, COD_TENANT_B],
          )
        ).rows[0]!.id;
      });
    });

    afterAll(async () => {
      if (pool) {
        await limpar();
        await pool.end();
      }
    });

    it('FDV-02 / RN-VEN-24: devolve formas vivas do Tenant A (com external_id nulo ou preenchido, ativas e inativas), exclui apagadas e não vaza formas do Tenant B', async () => {
      const rA = await consultar(A.tenantId);
      const codigosA = rA.formas.map((f) => f.codigo);

      expect(codigosA).toContain(COD_MANUAL);
      expect(codigosA).toContain(COD_ERP);
      expect(codigosA).not.toContain(COD_APAGADA);
      expect(codigosA).not.toContain(COD_TENANT_B);
      expect(rA.formas.map((f) => f.id)).not.toContain(idApagada);
      expect(rA.formas.map((f) => f.id)).not.toContain(idTenantB);

      expect(rA.formas.find((f) => f.codigo === COD_MANUAL)).toEqual({
        id: idManual,
        external_id: null,
        codigo: COD_MANUAL,
        nome: 'Manual sem external_id',
        ativo: false,
      });
      expect(rA.formas.find((f) => f.codigo === COD_ERP)).toEqual({
        id: idErp,
        external_id: EXT_ERP,
        codigo: COD_ERP,
        nome: 'Boleto ERP',
        ativo: true,
      });
    });

    it('FDV-02 / RN-VEN-24: Tenant B enxerga apenas as próprias formas vivas', async () => {
      const rB = await consultar(B.tenantId);
      const codigosB = rB.formas.map((f) => f.codigo);

      expect(codigosB).toContain(COD_TENANT_B);
      expect(codigosB).not.toContain(COD_MANUAL);
      expect(codigosB).not.toContain(COD_ERP);
      expect(codigosB).not.toContain(COD_APAGADA);
      expect(rB.formas.find((f) => f.codigo === COD_TENANT_B)).toEqual({
        id: idTenantB,
        external_id: EXT_B,
        codigo: COD_TENANT_B,
        nome: 'Forma exclusiva B',
        ativo: true,
      });
    });
  },
);
