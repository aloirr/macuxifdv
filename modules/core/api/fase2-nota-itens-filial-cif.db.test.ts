/**
 * Fase 2 Core (T-0244 + T-0247) × Postgres real (RLS):
 * - T-0244: ingestão de `nota_itens` em `core.nota_fiscal_item`, consulta online `listarNotas` (`periodo=90d|180d|todas`, `busca`, `incluir_itens`), `detalheDaNota`, bloqueio Promotor (403) e consolidação `prepararItensRepeticaoNf`.
 * - T-0247: persistência e leitura de `minimo_cif_cents`, `minimo_faturamento_cents` e `modalidade_frete_padrao` no consumidor de filial do ERP e em `filiaisDoTenant`.
 */
import { definirTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { ContextoConsulta, ContextoConsumo } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FiliaisEntradaSchema, FiliaisSaidaSchema, HistoricoNfQuerySchema } from '../contracts';
import { inicioDoPeriodoNf, prepararItensRepeticaoNf } from '../domain';
import { detalheDaNota, listarNotas, repositorioNotasSql } from './cliente360-v2';
import { completarCnpj } from '@macuxi/comum/documento';
import { consumidorFilialDoErp, ErroConflitoFilialErp } from './consumidores-erp-filial';
import { consumidorNotaDoErp } from './consumidores-erp-nota';
import { consultaFiliais, filiaisDoTenant } from './filiais';

const A = DOIS_TENANTS.A.tenantId;
const AGORA = new Date('2026-12-05T18:00:00Z');
let poolDoTeste: pg.Pool | undefined;

describe('T-0244: domínio de períodos (90d/180d/todas) e repetição de itens da NF', () => {
  it('RN-CORE-40: inicioDoPeriodoNf calcula 90d, 180d e todas corretamente', () => {
    expect(inicioDoPeriodoNf('90d', '2026-12-05')).toBe('2026-09-06');
    expect(inicioDoPeriodoNf('180d', '2026-12-05')).toBe('2026-06-08');
    expect(inicioDoPeriodoNf('todas', '2026-12-05')).toBe('2000-01-01');
  });

  it('RN-CORE-40: prepararItensRepeticaoNf consolida produto+unidade em centavos inteiros', () => {
    const out = prepararItensRepeticaoNf([
      { produto_id: '11111111-1111-4111-8111-111111111111', produto_codigo: 'PAST-4410', produto_nome: 'Pastilha Freio', unidade: 'jg', fator: 1, quantidade: 4, preco_unitario_cents: 11850, total_cents: 47400 },
      { produto_id: '11111111-1111-4111-8111-111111111111', produto_codigo: 'PAST-4410', produto_nome: 'Pastilha Freio', unidade: 'JG', fator: 1, quantidade: 6, preco_unitario_cents: 11900, total_cents: 71400 },
      { produto_id: null, produto_codigo: 'FIL-0192', produto_nome: 'Filtro Óleo', unidade: 'UN', fator: 1, quantidade: 10, total_cents: 24000 },
    ]);
    expect(out).toEqual([
      { produto_id: '11111111-1111-4111-8111-111111111111', produto_codigo: 'PAST-4410', produto_nome: 'Pastilha Freio', unidade: 'JG', fator: 1, quantidade: 10, preco_unitario_cents: 11900 },
      { produto_id: null, produto_codigo: 'FIL-0192', produto_nome: 'Filtro Óleo', unidade: 'UN', fator: 1, quantidade: 10, preco_unitario_cents: 2400 },
    ]);
  });
});

describe.skipIf(semBanco())('Core Fase 2 (T-0244 + T-0247) × Postgres real', () => {
  beforeAll(() => {
    poolDoTeste = new pg.Pool({ connectionString: banco().urlApp, max: 3 });
  });
  afterAll(async () => {
    await poolDoTeste?.end();
  });

  async function emTransacao(fn: (db: pg.PoolClient, ctx: ContextoConsumo) => Promise<void>) {
    const c = await poolDoTeste!.connect();
    try {
      await c.query('begin');
      await definirTenant(c, A);
      const ctx = {
        db: c,
        tenantId: A,
        fuso: () => 'America/Manaus',
        agora: () => AGORA,
        log: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
        consultar: vi.fn(),
        publicar: vi.fn(),
      } as unknown as ContextoConsumo;
      await fn(c, ctx);
    } finally {
      await c.query('rollback');
      c.release();
    }
  }

  it('T-0244: consumidor de nota grava core.nota_fiscal_item e cliente360-v2 filtra 90d/180d/todas e busca por produto', async () => {
    await emTransacao(async (db, ctx) => {
      const cli = (
        await db.query<{ id: string }>(
          `insert into core.cliente (tenant_id, external_id, razao_social, ativo) values (plataforma.tenant_atual(), 'CLI-F2-01', 'Auto Center Rio Negro', true) returning id`,
        )
      ).rows[0]!;
      const prod = (
        await db.query<{ id: string }>(
          `insert into core.produto (tenant_id, external_id, sku, nome, unidade, ativo) values (plataforma.tenant_atual(), 'PROD-F2-01', 'PAST-4410', 'Pastilha Freio Diant. Cerâmica', 'UN', true) returning id`,
        )
      ).rows[0]!;

      // Nota recente (3 dias atrás) com 2 itens
      await consumidorNotaDoErp.executar(
        {
          external_id: 'NF-F2-001',
          acao: 'criado',
          registro: {
            external_id: 'NF-F2-001',
            cliente_external_id: 'CLI-F2-01',
            tipo: 'faturamento',
            numero: '004812',
            serie: '1',
            emitida_em: '2026-12-02T14:00:00Z',
            total_cents: 190200,
            forma_pagamento: 'Boleto 28/56',
            itens: [
              { sequencia: 1, produto_external_id: 'PROD-F2-01', produto_codigo: 'PAST-4410', produto_nome: 'Pastilha Freio Diant. Cerâmica', unidade: 'JG', fator: 1, quantidade: 12, preco_unitario_cents: 11850, total_cents: 142200 },
              { sequencia: 2, produto_codigo: 'FIL-0192', produto_nome: 'Filtro Óleo Blindado', unidade: 'UN', fator: 1, quantidade: 20, preco_unitario_cents: 2400, total_cents: 48000 },
            ],
          },
        } as never,
        ctx,
      );

      // Nota antiga (400 dias atrás) para validar filtro "todas" vs "90d"/"180d"
      await consumidorNotaDoErp.executar(
        {
          external_id: 'NF-F2-OLD',
          acao: 'criado',
          registro: {
            external_id: 'NF-F2-OLD',
            cliente_external_id: 'CLI-F2-01',
            tipo: 'faturamento',
            numero: '003100',
            serie: '1',
            emitida_em: '2025-10-01T14:00:00Z',
            total_cents: 50000,
            itens: [
              { sequencia: 1, produto_codigo: 'CORR-2104', produto_nome: 'Correia Dentada 1.6', unidade: 'UN', fator: 1, quantidade: 5, preco_unitario_cents: 10000, total_cents: 50000 },
            ],
          },
        } as never,
        ctx,
      );

      const repo = repositorioNotasSql(db, 'America/Manaus');

      const r90 = await listarNotas(repo, {
        clienteId: cli.id,
        query: HistoricoNfQuerySchema.parse({ periodo: '90d', incluir_itens: true }),
        hoje: '2026-12-05',
        podeVerHistorico: true,
      });
      expect(r90.itens).toHaveLength(1);
      expect(r90.itens[0]!.numero_nf).toBe('004812');
      expect(r90.itens[0]!.itens).toHaveLength(2);
      expect(r90.itens[0]!.itens![0]!.produto_id).toBe(prod.id);
      expect(r90.itens[0]!.itens![0]!.preco_unitario_cents).toBe(11850);

      const rTodas = await listarNotas(repo, {
        clienteId: cli.id,
        query: HistoricoNfQuerySchema.parse({ periodo: 'todas', incluir_itens: true }),
        hoje: '2026-12-05',
        podeVerHistorico: true,
      });
      expect(rTodas.itens.map((n) => n.numero_nf)).toEqual(['004812', '003100']);

      const rBusca = await listarNotas(repo, {
        clienteId: cli.id,
        query: HistoricoNfQuerySchema.parse({ periodo: 'todas', busca: 'Correia', incluir_itens: true }),
        hoje: '2026-12-05',
        podeVerHistorico: true,
      });
      expect(rBusca.itens.map((n) => n.numero_nf)).toEqual(['003100']);

      const det = await detalheDaNota(repo, {
        clienteId: cli.id,
        notaId: r90.itens[0]!.id,
        hoje: '2026-12-05',
        podeVerHistorico: true,
      });
      expect(det.itens).toHaveLength(2);
      expect(det.itens[1]!.produto_codigo).toBe('FIL-0192');

      // Regra 7: Promotor sem acesso ao histórico recebe 403
      await expect(
        listarNotas(repo, { clienteId: cli.id, query: HistoricoNfQuerySchema.parse({}), hoje: '2026-12-05', podeVerHistorico: false }),
      ).rejects.toMatchObject({ status: 403 });

      // Inativação da nota faz soft-delete também dos itens
      await consumidorNotaDoErp.executar({ external_id: 'NF-F2-001', acao: 'inativado' } as never, ctx);
      const itensVivos = (await db.query<{ c: number }>('select count(*)::int as c from core.nota_fiscal_item where nota_id = $1 and deleted_at is null', [r90.itens[0]!.id])).rows[0]!.c;
      expect(itensVivos).toBe(0);
    });
  });

  it('T-0247: consumidor de filial persiste minimo_cif_cents, minimo_faturamento_cents e modalidade_frete_padrao e preserva quando ausentes', async () => {
    await emTransacao(async (db, ctx) => {
      await consumidorFilialDoErp.executar(
        {
          external_id: 'FIL-F2-01',
          acao: 'criado',
          registro: {
            external_id: 'FIL-F2-01',
            codigo: 'F201',
            nome: 'Filial Manaus CIF',
            cidade: 'Manaus',
            uf: 'AM',
            minimo_cif_cents: 250000,
            minimo_faturamento_cents: 50000,
            modalidade_frete_padrao: 'cif',
          },
        } as never,
        ctx,
      );

      let lista = await filiaisDoTenant(db);
      let f = lista.find((x) => x.external_id === 'FIL-F2-01');
      expect(f?.minimo_cif_cents).toBe(250000);
      expect(f?.minimo_faturamento_cents).toBe(50000);
      expect(f?.modalidade_frete_padrao).toBe('cif');

      // Atualização sem campos de frete preserva os valores gravados
      await consumidorFilialDoErp.executar(
        {
          external_id: 'FIL-F2-01',
          acao: 'atualizado',
          registro: {
            external_id: 'FIL-F2-01',
            codigo: 'F201',
            nome: 'Filial Manaus CIF Atualizada',
            cidade: 'Manaus',
            uf: 'AM',
          },
        } as never,
        ctx,
      );

      lista = await filiaisDoTenant(db);
      f = lista.find((x) => x.external_id === 'FIL-F2-01');
      expect(f?.nome).toBe('Filial Manaus CIF Atualizada');
      expect(f?.minimo_cif_cents).toBe(250000);
      expect(f?.minimo_faturamento_cents).toBe(50000);
      expect(f?.modalidade_frete_padrao).toBe('cif');
    });
  });

  it('CICLO-02/03 / RN-CORE-39: reconcilia filial sem external_id e recusa formalmente conflito de código ou CNPJ com ErroConflitoFilialErp', async () => {
    await emTransacao(async (db, ctx) => {
      const cnpjA = completarCnpj('123456780002');
      // 1. Filial F202 já existe com external_id FIL-ANTIGA
      await consumidorFilialDoErp.executar(
        {
          external_id: 'FIL-ANTIGA',
          acao: 'criado',
          registro: { external_id: 'FIL-ANTIGA', codigo: 'F202', nome: 'Filial 02 Original', cidade: 'Boa Vista', uf: 'RR', cnpj: cnpjA },
        } as never,
        ctx,
      );

      // 2. Chega outro external_id (FIL-NOVA) com o mesmo código F202 -> NUNCA descarta em silêncio: lança ErroConflitoFilialErp
      const errCodigo = await consumidorFilialDoErp
        .executar(
          {
            external_id: 'FIL-NOVA',
            acao: 'criado',
            registro: { external_id: 'FIL-NOVA', codigo: 'F202', nome: 'Filial 02 Conflito', cidade: 'Manaus', uf: 'AM' },
          } as never,
          ctx,
        )
        .catch((e: unknown) => e);
      expect(errCodigo).toBeInstanceOf(ErroConflitoFilialErp);
      expect(errCodigo).toMatchObject({
        name: 'ErroConflitoFilialErp',
        codigo: 'conflito_filial_erp',
        motivo: 'codigo_ja_em_uso',
        externalId: 'FIL-NOVA',
        codigoFilial: 'F202',
        conflitoExternalId: 'FIL-ANTIGA',
      });
      // Original preservada intacta
      let lista = await filiaisDoTenant(db);
      expect(lista.find((x) => x.codigo === 'F202')).toMatchObject({ external_id: 'FIL-ANTIGA', nome: 'Filial 02 Original' });

      // 3. Conflito de CNPJ sob código diferente também lança ErroConflitoFilialErp sem expor o CNPJ
      const errCnpj = await consumidorFilialDoErp
        .executar(
          {
            external_id: 'FIL-CNPJ-DUP',
            acao: 'criado',
            registro: { external_id: 'FIL-CNPJ-DUP', codigo: 'F299', nome: 'Filial CNPJ Duplicado', cnpj: cnpjA },
          } as never,
          ctx,
        )
        .catch((e: unknown) => e);
      expect(errCnpj).toBeInstanceOf(ErroConflitoFilialErp);
      expect(errCnpj).toMatchObject({ motivo: 'cnpj_ja_em_uso', conflitoExternalId: 'FIL-ANTIGA' });
      expect((errCnpj as Error).message).not.toContain(cnpjA);

      // 4. Filial manual/legada (external_id nulo) com código F203 é reconciliada deterministicamente preservando UUID
      const manual = (
        await db.query<{ id: string }>(
          `insert into core.filial (tenant_id, codigo, nome, cidade, uf, padrao, ativo, external_id)
           values (plataforma.tenant_atual(), 'F203', 'Filial Manual', 'Manaus', 'AM', false, true, null)
           returning id`,
        )
      ).rows[0]!;
      await consumidorFilialDoErp.executar(
        {
          external_id: 'FIL-F203',
          acao: 'atualizado',
          registro: { external_id: 'FIL-F203', codigo: 'F203', nome: 'Filial 03 ERP', cidade: 'Manaus', uf: 'AM' },
        } as never,
        ctx,
      );
      lista = await filiaisDoTenant(db);
      expect(lista.find((x) => x.codigo === 'F203')).toMatchObject({ id: manual.id, external_id: 'FIL-F203', nome: 'Filial 03 ERP' });
    });
  });

  it('CICLO-02/03 / RN-CORE-39: reconcilia FIL-BV (codigo 0002 + CNPJ 11222333000181) adotando ERP-FIL-0002 preservando UUID e recusa mesmo código com CNPJ distinto', async () => {
    await emTransacao(async (db, ctx) => {
      const cnpjBv = '11222333000181';
      const cnpjBvFormatado = '11.222.333/0001-81';
      const cnpjOutro = completarCnpj('998887770001');

      // 1. Prepara a filial legada FIL-BV (codigo '0002') da fixture com CNPJ válido 11222333000181
      const antes = (
        await db.query<{ id: string; external_id: string | null }>(
          "update core.filial set external_id = 'FIL-BV', cnpj = $1 where codigo = '0002' and deleted_at is null returning id, external_id",
          [cnpjBv],
        )
      ).rows[0]!;
      expect(antes.external_id).toBe('FIL-BV');

      // 2. CONSULTA_FILIAIS devolve cnpj: string | null para uso do modulo-integracao via contrato
      const consultaAntes = FiliaisSaidaSchema.parse(
        await consultaFiliais.executar(FiliaisEntradaSchema.parse({}), {
          db,
          usuario: { id: DOIS_TENANTS.A.usuarios.admin, tenant_id: A, perfil: 'admin' },
          agora: () => AGORA,
          fuso: () => 'America/Manaus',
        } as unknown as ContextoConsulta),
      );
      expect(consultaAntes.filiais.find((f) => f.id === antes.id)).toMatchObject({
        id: antes.id,
        codigo: '0002',
        external_id: 'FIL-BV',
        cnpj: cnpjBv,
      });
      expect(consultaAntes.filiais.every((f) => f.cnpj === null || typeof f.cnpj === 'string')).toBe(true);

      // 3. Evento do ERP com novo external_id 'ERP-FIL-0002', mesmo codigo '0002' e mesmo CNPJ formatado -> adota external_id mantendo o mesmo UUID
      await consumidorFilialDoErp.executar(
        {
          external_id: 'ERP-FIL-0002',
          acao: 'atualizado',
          registro: {
            external_id: 'ERP-FIL-0002',
            codigo: '0002',
            nome: 'Filial Boa Vista Reconciliada',
            cidade: 'Boa Vista',
            uf: 'RR',
            cnpj: cnpjBvFormatado,
          },
        } as never,
        ctx,
      );

      const aposReconciliar = (
        await db.query<{ id: string; codigo: string; external_id: string | null; nome: string; cnpj: string | null }>(
          "select id, codigo, external_id, nome, cnpj from core.filial where codigo = '0002' and deleted_at is null",
        )
      ).rows;
      expect(aposReconciliar).toEqual([
        {
          id: antes.id,
          codigo: '0002',
          external_id: 'ERP-FIL-0002',
          nome: 'Filial Boa Vista Reconciliada',
          cnpj: cnpjBv,
        },
      ]);

      // 4. Outra filial com mesmo codigo '0002', outro external_id e CNPJ diferente -> continua recusando formalmente por conflito
      const erroConflito = await consumidorFilialDoErp
        .executar(
          {
            external_id: 'ERP-FIL-CONFLITO',
            acao: 'criado',
            registro: {
              external_id: 'ERP-FIL-CONFLITO',
              codigo: '0002',
              nome: 'Filial Outro CNPJ',
              cidade: 'Manaus',
              uf: 'AM',
              cnpj: cnpjOutro,
            },
          } as never,
          ctx,
        )
        .catch((e: unknown) => e);
      expect(erroConflito).toBeInstanceOf(ErroConflitoFilialErp);
      expect(erroConflito).toMatchObject({
        name: 'ErroConflitoFilialErp',
        codigo: 'conflito_filial_erp',
        motivo: 'codigo_ja_em_uso',
        externalId: 'ERP-FIL-CONFLITO',
        codigoFilial: '0002',
        conflitoExternalId: 'ERP-FIL-0002',
      });
      // A filial reconciliada permanece intacta
      const depoisConflito = (
        await db.query<{ id: string; external_id: string | null; cnpj: string | null }>(
          "select id, external_id, cnpj from core.filial where codigo = '0002' and deleted_at is null",
        )
      ).rows;
      expect(depoisConflito).toEqual([{ id: antes.id, external_id: 'ERP-FIL-0002', cnpj: cnpjBv }]);
    });
  });
});

