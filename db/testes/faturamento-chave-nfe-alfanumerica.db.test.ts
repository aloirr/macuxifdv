/** 0145 — Chave da NF-e no retorno do pedido (NT 2025.001). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { migrarDown, migrarUp } from '../src/migrador';
import { agoraDaFixture, semBanco } from './estado';
import { carregarFixtureDosTestes } from './fixture-treinamento';
import { comoPapel, emTransacao, erroNoSavepoint } from './util';

const TENANT = DOIS_TENANTS.A.tenantId;
const NUMERICA = '13241112345678000190550010000012341000012345';
const ALFANUMERICA = `${NUMERICA.slice(0, 6)}A123456789B0${NUMERICA.slice(18)}`;
const VERSAO = '0145';
const MIGRACAO = `${VERSAO}_vendedor_chave_nfe_alfanumerica`;
const ALTERAR_CHAVE = 'update vendedor.pedido_faturamento set nota_chave_acesso = $2 where id = $1';

describe.skipIf(semBanco())('Chave de acesso da NF-e com CNPJ alfanumérico (0145)', () => {
  let banco: BancoDeTeste;

  beforeAll(async () => {
    banco = await criarBancoDeTeste({
      migrar: false,
      preparar: async (c) => {
        await migrarUp(c, { ate: VERSAO });
        await carregarFixtureDosTestes(c, { agora: agoraDaFixture() });
      },
    });
  });

  afterAll(async () => banco?.apagar());

  it('aceita chaves numéricas, alfanuméricas e nulas e rejeita caracteres fora do CNPJ e tamanhos inválidos', async () => {
    await comAdmin(banco.nome, (c) => emTransacao(c, null, async () => {
      const { rows: [base] } = await c.query<{ id: string; pedido_id: string }>(
        'select id, pedido_id from vendedor.pedido_faturamento where tenant_id = $1 order by id limit 1', [TENANT],
      );
      const ins = await comoPapel<{ nota_chave_acesso: string }>(
        c, 'macuxi_app',
        `insert into vendedor.pedido_faturamento (tenant_id, pedido_id, evento_id, parcial, nota_chave_acesso, faturado_em)
         values ($1, $2, gen_random_uuid(), true, $3, $4) returning nota_chave_acesso`,
        [TENANT, base!.pedido_id, ALFANUMERICA, agoraDaFixture()], TENANT,
      );
      expect(ins.rows).toEqual([{ nota_chave_acesso: ALFANUMERICA }]);

      for (const chave of [NUMERICA, null]) {
        expect(await erroNoSavepoint(c, ALTERAR_CHAVE, [base!.id, chave])).toBeNull();
      }
      for (const chave of [
        NUMERICA.slice(1), `${NUMERICA}0`, '', ALFANUMERICA.toLowerCase(), `A${NUMERICA.slice(1)}`,
        `${NUMERICA.slice(0, 43)}A`, `${NUMERICA.slice(0, 6)}.${NUMERICA.slice(7)}`, `${NUMERICA.slice(0, 6)} ${NUMERICA.slice(7)}`,
      ]) {
        expect(await erroNoSavepoint(c, ALTERAR_CHAVE, [base!.id, chave]), chave).toMatchObject({ code: '23514' });
      }
    }));
  });

  it('no down, conserva chaves já gravadas e exige o formato numérico nas próximas gravações', async () => {
    await comAdmin(banco.nome, async (c) => {
      const { rows: [base] } = await c.query<{ id: string }>(
        'select id from vendedor.pedido_faturamento where tenant_id = $1 order by id limit 1', [TENANT],
      );
      const id = base!.id;
      const chaveDoFaturamento = async () => (await c.query<{ nota_chave_acesso: string }>(
        'select nota_chave_acesso from vendedor.pedido_faturamento where id = $1', [id],
      )).rows[0]!.nota_chave_acesso;
      const checkValidado = async () => (await c.query<{ convalidated: boolean }>(
        `select convalidated from pg_constraint where conrelid = 'vendedor.pedido_faturamento'::regclass
         and conname = 'pedido_faturamento_chave_acesso_formato'`,
      )).rows[0]!.convalidated;

      await c.query(ALTERAR_CHAVE, [id, ALFANUMERICA]);
      expect((await migrarDown(c)).aplicadas).toEqual([MIGRACAO]);
      expect(await chaveDoFaturamento()).toBe(ALFANUMERICA);
      expect(await checkValidado()).toBe(false);
      await emTransacao(c, null, async () => {
        expect(await erroNoSavepoint(c, ALTERAR_CHAVE, [id, ALFANUMERICA])).toMatchObject({ code: '23514' });
        expect(await erroNoSavepoint(
          c, 'update vendedor.pedido_faturamento set cancelada_em = $2 where id = $1', [id, agoraDaFixture()],
        )).toMatchObject({ code: '23514' });
        expect(await erroNoSavepoint(c, ALTERAR_CHAVE, [id, NUMERICA])).toBeNull();
      });

      expect((await migrarUp(c, { ate: VERSAO })).aplicadas).toEqual([MIGRACAO]);
      expect(await chaveDoFaturamento()).toBe(ALFANUMERICA);
      expect(await checkValidado()).toBe(true);

      await c.query(ALTERAR_CHAVE, [id, NUMERICA]);
      expect((await migrarDown(c)).aplicadas).toEqual([MIGRACAO]);
      expect(await chaveDoFaturamento()).toBe(NUMERICA);
      expect(await checkValidado()).toBe(true);
      expect((await migrarUp(c, { ate: VERSAO })).aplicadas).toEqual([MIGRACAO]);
    });
  });
});
