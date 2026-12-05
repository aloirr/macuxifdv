/**
 * 0127_ibge_enderecos_caixa_master_preco_unidade — testes reais em Postgres (papel macuxi_app + RLS + up/down efêmero):
 * - Tabelas oficiais IBGE: 27 UFs, 5.571 municípios e 17.473 bairros (Censo IBGE), RLS de leitura, bloqueio de escrita;
 * - 3 Endereços do Cliente (`principal`, `cobranca`, `entrega`) únicos por (tenant_id, cliente_id, tipo) WHERE deleted_at IS NULL,
 *   com `codigo_uf` (2 dígitos) e `codigo_municipio` (7 dígitos) e backfill;
 * - Caixa Master diretamente em `core.produto` (`caixa_master_unidade`, `caixa_master_quantidade`, `caixa_master_ean`) e migração
 *   de dados existentes de `core.produto_unidade`;
 * - `catalogo.tabela_preco_item.unidade` NOT NULL com backfill da unidade base e suporte a 2 registros distintos por produto (UN e CX).
 */
import { describe, expect, it } from 'vitest';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste } from '../src/banco-teste';
import { migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comCliente, emTransacao, erroDe } from './util';

const A = DOIS_TENANTS.A;

describe.skipIf(semBanco())('0127 IBGE, 3 endereços, Caixa Master e preço por unidade', () => {
  it('carrega as 27 UFs, 5.571 municípios e 17.473 bairros oficiais IBGE com RLS e somente leitura para macuxi_app', async () => {
    // Sem contexto de tenant = 0 linhas (falha fechado)
    await comCliente(banco().urlApp, async (app) => {
      const r = await app.query<{ n: string }>('select count(*) as n from core.uf_ibge');
      expect(Number(r.rows[0]!.n)).toBe(0);
    });

    // Com contexto de tenant = leitura liberada, escrita bloqueada (42501)
    await comCliente(banco().urlApp, (app) =>
      emTransacao(app, A.tenantId, async () => {
        const ufs = await app.query<{ n: string }>('select count(*) as n from core.uf_ibge');
        const muns = await app.query<{ n: string }>('select count(*) as n from core.municipio_ibge');
        const bairros = await app.query<{ n: string }>('select count(*) as n from core.bairro_ibge');
        expect(Number(ufs.rows[0]!.n)).toBe(27);
        expect(Number(muns.rows[0]!.n)).toBeGreaterThanOrEqual(5570);
        expect(Number(bairros.rows[0]!.n)).toBeGreaterThan(17000);

        // Manaus (1302603) tem malha oficial de bairros
        const manaus = await app.query<{ codigo: string; uf: string; codigo_uf: string; tem_malha_bairros: boolean }>(
          "select codigo, uf, codigo_uf, tem_malha_bairros from core.municipio_ibge where codigo = '1302603'",
        );
        expect(manaus.rows[0]).toEqual({ codigo: '1302603', uf: 'AM', codigo_uf: '13', tem_malha_bairros: true });

        const bairrosManaus = await app.query<{ nome: string }>(
          "select nome from core.bairro_ibge where codigo_municipio = '1302603' order by nome limit 5",
        );
        expect(bairrosManaus.rows.length).toBe(5);

        // Municípios sem malha de bairros ficam com tem_malha_bairros = false (permite digitação livre)
        const semMalha = await app.query<{ n: string }>(
          'select count(*) as n from core.municipio_ibge where not tem_malha_bairros',
        );
        expect(Number(semMalha.rows[0]!.n)).toBeGreaterThan(4000);

        // macuxi_app não pode inserir/alterar/apagar tabelas IBGE
        const err = await erroDe(
          app.query("insert into core.uf_ibge (id, codigo, sigla, nome) values (gen_random_uuid(), '99', 'XX', 'Teste')"),
        );
        expect(err?.code).toBe('42501');
      }),
    );
  });

  it('garante 3 endereços únicos (principal, cobranca, entrega) por cliente com codigo_uf e codigo_municipio IBGE', async () => {
    await comCliente(banco().urlApp, (app) =>
      emTransacao(app, A.tenantId, async () => {
        // Na fixture (carregada após as migrações), cliente c1 já tem principal e entrega
        const existentes = await app.query<{ tipo: string }>(
          'select tipo from core.cliente_endereco where cliente_id = $1 and deleted_at is null order by tipo',
          [A.clientes.c1],
        );
        expect(existentes.rows).toEqual([{ tipo: 'entrega' }, { tipo: 'principal' }]);

        // Inserir o 3º tipo (cobranca) funciona
        await app.query(
          `insert into core.cliente_endereco (tenant_id, cliente_id, tipo, logradouro, numero, bairro, cidade, uf, codigo_uf, codigo_municipio, cep, principal, ativo)
           values ($1, $2, 'cobranca', 'Av. Eduardo Ribeiro', '500', 'Centro', 'Manaus', 'AM', '13', '1302603', '69010001', false, true)`,
          [A.tenantId, A.clientes.c1],
        );

        // Tentar inserir um 2º endereço 'cobranca' vivo viola cliente_endereco_tipo_uk (23505)
        await app.query('savepoint sp_dup');
        const dup = await erroDe(
          app.query(
            `insert into core.cliente_endereco (tenant_id, cliente_id, tipo, logradouro, cidade, uf, codigo_uf, codigo_municipio, principal, ativo)
             values ($1, $2, 'cobranca', 'Rua Duplicada', 'Manaus', 'AM', '13', '1302603', false, true)`,
            [A.tenantId, A.clientes.c1],
          ),
        );
        expect(dup?.code).toBe('23505');
        await app.query('rollback to savepoint sp_dup');

        // codigo_uf incoerente com codigo_municipio viola CHECK (23514)
        await app.query('savepoint sp_inc');
        const incoerente = await erroDe(
          app.query(
            `update core.cliente_endereco set codigo_uf = '35', codigo_municipio = '1302603'
              where cliente_id = $1 and tipo = 'cobranca'`,
            [A.clientes.c1],
          ),
        );
        expect(incoerente?.code).toBe('23514');
        await app.query('rollback to savepoint sp_inc');
      }),
    );
  });

  it('grava Caixa Master diretamente em core.produto e permite 2 preços distintos (UN e CX) em catalogo.tabela_preco_item', async () => {
    await comCliente(banco().urlApp, (app) =>
      emTransacao(app, A.tenantId, async () => {
        // Produto da fixture p1 pode receber Caixa Master com unidade, quantidade e EAN
        await app.query(
          `update core.produto
              set caixa_master_unidade = 'CX',
                  caixa_master_quantidade = 12,
                  caixa_master_ean = '7891234567890'
            where id = $1`,
          [A.produtos.p1],
        );
        const p = await app.query<{ caixa_master_unidade: string; caixa_master_quantidade: string; caixa_master_ean: string }>(
          'select caixa_master_unidade, caixa_master_quantidade, caixa_master_ean from core.produto where id = $1',
          [A.produtos.p1],
        );
        expect(p.rows[0]).toEqual({ caixa_master_unidade: 'CX', caixa_master_quantidade: '12.0000', caixa_master_ean: '7891234567890' });

        // Quantidade <= 0 é recusada pelo CHECK
        await app.query('savepoint sp_q');
        const qInvalida = await erroDe(
          app.query('update core.produto set caixa_master_quantidade = 0 where id = $1', [A.produtos.p1]),
        );
        expect(qInvalida?.code).toBe('23514');
        await app.query('rollback to savepoint sp_q');

        // catalogo.tabela_preco_item tem unidade NOT NULL e aceita UN e CX para o mesmo produto/tabela/filial
        const itemBase = await app.query<{ tabela_preco_id: string; filial_id: string; unidade: string; vigencia_inicio: Date | null }>(
          'select tabela_preco_id, filial_id, unidade, vigencia_inicio from catalogo.tabela_preco_item where produto_id = $1 and deleted_at is null limit 1',
          [A.produtos.p1],
        );
        expect(itemBase.rows.length).toBe(1);
        expect(itemBase.rows[0]!.unidade).toBeTruthy();

        const { tabela_preco_id, filial_id, vigencia_inicio } = itemBase.rows[0]!;
        await app.query(
          `insert into catalogo.tabela_preco_item (tenant_id, tabela_preco_id, filial_id, produto_id, unidade, preco_cents, vigencia_inicio)
           values ($1, $2, $3, $4, 'CX', 11000, $5)`,
          [A.tenantId, tabela_preco_id, filial_id, A.produtos.p1, vigencia_inicio],
        );

        const dois = await app.query<{ unidade: string; preco_cents: string }>(
          'select unidade, preco_cents from catalogo.tabela_preco_item where tabela_preco_id = $1 and filial_id = $2 and produto_id = $3 and deleted_at is null order by unidade',
          [tabela_preco_id, filial_id, A.produtos.p1],
        );
        expect(dois.rows.map((r) => r.unidade)).toContain('CX');
        expect(dois.rows.length).toBeGreaterThanOrEqual(2);
      }),
    );
  });

  it('sobe até 0126, aplica 0127 e desfaz 0127 com down limpo e re-up idempotente', async () => {
    const tmp = await criarBancoDeTeste({ migrar: false });
    try {
      await comAdmin(tmp.nome, async (c) => {
        await migrarUp(c, { ate: '0126' });
        await migrarUp(c, { ate: '0127' });
        const cntUf = await c.query<{ n: string }>('select count(*) as n from core.uf_ibge');
        expect(Number(cntUf.rows[0]!.n)).toBe(27);
        await migrarDown(c, { passos: 1 });
        const existeUf = await c.query<{ oid: string | null }>("select to_regclass('core.uf_ibge') as oid");
        expect(existeUf.rows[0]!.oid).toBeNull();
        // Sobe de novo para garantir idempotência
        await migrarUp(c, { ate: '0127' });
        const cntBairro = await c.query<{ n: string }>('select count(*) as n from core.bairro_ibge');
        expect(Number(cntBairro.rows[0]!.n)).toBeGreaterThan(17000);
      });
    } finally {
      await tmp.apagar();
    }
  }, 60_000);
});
