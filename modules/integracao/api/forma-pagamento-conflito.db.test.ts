/**
 * FDV-02 × Postgres real: valida em `aplicarLote` que lotes de `forma_pagamento` com `codigo` normalizado duplicado
 * (intra-lote ou contra outra forma viva já registrada em `integracao.registro_atual` sob outro `external_id`) têm
 * a linha conflitante recusada formalmente em `integracao.lote_linha_erro` (`codigo: 'regra_invalida'`,
 * `campo: 'codigo'`, `reprocessavel: true`), sem entrar em `registro_atual` e impedindo efeito cascata nos prazos
 * filhos, enquanto atualizações idempotentes do mesmo `external_id` e outros tenants seguem normalmente.
 * Pula sem Postgres; com MACUXI_PG_EXIGIR=1 falha.
 */
import { createHash, randomUUID } from 'node:crypto';
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { ContextoConsumo, DefinicaoEvento } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FormasPagamentoSaidaSchema, type FormaPagamentoConsulta } from '../../vendedor/contracts';
import { VERSAO_CONTRATO } from '../contracts';
import { aplicarLote } from './aplicar-lote';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const AGORA = new Date('2026-12-07T15:00:00.000Z');
const em = (ms: number) => new Date(AGORA.getTime() + ms).toISOString();
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const P = `FDV02-${randomUUID().slice(0, 6).toUpperCase()}`;

describe.skipIf(semBanco())(
  'Integração FDV-02: unicidade de código de forma_pagamento no Hub (Monitor de Integração)',
  () => {
    let pool: pg.Pool;
    let admin: pg.Client;
    let eventos: Array<{ nome: string; payload: Record<string, unknown> }> = [];
    const formasVendedor = new Map<string, FormaPagamentoConsulta[]>();

    const rodar = <T>(tenantId: string, fn: (ctx: ContextoConsumo) => Promise<T>): Promise<T> =>
      comTenant(pool, tenantId, (db) =>
        fn({
          envelope: { evento_id: randomUUID(), tenant_id: tenantId },
          db,
          agora: () => AGORA,
          publicar: (async (def: DefinicaoEvento, payload: unknown) => {
            eventos.push({
              nome: def.nome,
              payload: def.schema.parse(payload) as Record<string, unknown>,
            });
            return {} as never;
          }) as never,
          log: { info() {}, warn() {}, error() {} },
          consultar: (async (def: { nome: string }) => {
            if (def.nome === 'vendedor.formas_pagamento@1') {
              return FormasPagamentoSaidaSchema.parse({ formas: formasVendedor.get(tenantId) ?? [] });
            }
            return {
              resultados: [],
              filiais: [],
              por_external_id: [],
              medidas: [],
            };
          }) as unknown as ContextoConsumo['consultar'],
          parametros: () => ({}),
          fuso: () => 'America/Manaus',
        } as unknown as ContextoConsumo),
      );

    const nomes = (nome: string) => eventos.filter((e) => e.nome === nome);

    const novoLote = (
      tenantId: string,
      conectorId: string,
      entidade: 'forma_pagamento' | 'prazo_pagamento',
      registros: unknown[],
    ): Promise<string> =>
      comTenant(pool, tenantId, async (db) => {
        const chave = randomUUID().replace(/-/g, '');
        const { rows } = await db.query<{ id: string }>(
          `insert into integracao.lote (tenant_id, conector_id, entidade, modo, versao_contrato, chave_idempotencia, hash_conteudo, recebidas, invalidas_omitidas)
         values (plataforma.tenant_atual(), $1, $2, 'delta', $3, $4, $5, $6, 0) returning id`,
          [conectorId, entidade, VERSAO_CONTRATO, chave, sha(chave), registros.length],
        );
        const id = rows[0]!.id;
        await db.query(
          'insert into integracao.lote_staging (tenant_id, lote_id, corpo) values (plataforma.tenant_atual(), $1, $2::jsonb)',
          [id, JSON.stringify({ registros, linhas_invalidas: [], linhas_invalidas_omitidas: 0 })],
        );
        return id;
      });

    const aplicar = (
      t: typeof A | typeof B,
      loteId: string,
      entidade: 'forma_pagamento' | 'prazo_pagamento',
    ) =>
      rodar(t.tenantId, (ctx) =>
        aplicarLote(
          {
            lote_id: loteId,
            conector_id: t.integracao.identificador,
            entidade,
            modo: 'delta',
            recebidas: 1,
            recebido_em: AGORA.toISOString(),
          },
          ctx,
        ),
      );

    const errosDoLote = (tenantId: string, loteId: string) =>
      comTenant(pool, tenantId, async (db) => {
        const { rows } = await db.query<{
          codigo: string;
          campo: string | null;
          reprocessavel: boolean;
          external_id: string | null;
          mensagem: string;
        }>(
          'select codigo, campo, reprocessavel, external_id, mensagem from integracao.lote_linha_erro where lote_id = $1 order by indice',
          [loteId],
        );
        return rows;
      });

    const resumoLote = (tenantId: string, loteId: string) =>
      comTenant(pool, tenantId, async (db) => {
        const { rows } = await db.query<{
          status: string;
          novas: number;
          atualizadas: number;
          com_erro: number;
        }>('select status, novas, atualizadas, com_erro from integracao.lote where id = $1', [loteId]);
        return rows[0]!;
      });

    const formasNoHub = (tenantId: string) =>
      comTenant(pool, tenantId, async (db) => {
        const { rows } = await db.query<{ external_id: string }>(
          "select external_id from integracao.registro_atual where entidade = 'forma_pagamento' and external_id like $1 and deleted_at is null order by external_id",
          [`${P}-%`],
        );
        return rows.map((r) => r.external_id);
      });

    const limpar = async () => {
      const t = [A.tenantId, B.tenantId];
      await admin.query(
        'delete from integracao.lote where tenant_id = any($1) and id in (select lote_id from integracao.lote_staging where corpo::text like $2)',
        [t, `%${P}%`],
      );
      await admin.query(
        'delete from integracao.registro_atual where tenant_id = any($1) and external_id like $2',
        [t, `${P}-%`],
      );
      eventos = [];
      formasVendedor.clear();
    };

    beforeAll(async () => {
      const b = banco();
      pool = new pg.Pool({ connectionString: b.urlApp, max: 4 });
      admin = new pg.Client({ connectionString: b.urlAdmin });
      await admin.connect();
      await admin.query(
        "update integracao.lote set status = 'concluido' where tenant_id = any($1) and entidade in ('forma_pagamento', 'prazo_pagamento') and status in ('recebido', 'processando') and id not in (select lote_id from integracao.lote_staging where corpo::text like $2)",
        [[A.tenantId, B.tenantId], `%${P}%`],
      );
      await limpar();
    });

    afterAll(async () => {
      if (admin) await limpar();
      await admin?.end();
      await pool?.end();
    });

    it('FDV-02 / RN-VEN-24: colisão intra-lote recusa a 2ª forma no Monitor, não a grava em registro_atual e impede efeito cascata no prazo filho', async () => {
      await limpar();
      const cod = `PIX${P.slice(-6)}`;
      const loteForma = await novoLote(A.tenantId, A.integracao.conector, 'forma_pagamento', [
        {
          external_id: `${P}-FP-1`,
          codigo: cod.toLowerCase(),
          nome: 'Pix Principal',
          ordem: 1,
          alterado_em: em(-60_000),
        },
        {
          external_id: `${P}-FP-2`,
          codigo: ` ${cod} `,
          nome: 'Pix Duplicado',
          ordem: 2,
          alterado_em: em(-50_000),
        },
      ]);
      await aplicar(A, loteForma, 'forma_pagamento');

      expect(await resumoLote(A.tenantId, loteForma)).toEqual({
        status: 'concluido_com_erros',
        novas: 1,
        atualizadas: 0,
        com_erro: 1,
      });
      expect(await formasNoHub(A.tenantId)).toEqual([`${P}-FP-1`]);
      expect(nomes('integracao.forma_pagamento.atualizado@1').map((e) => e.payload.external_id)).toEqual([
        `${P}-FP-1`,
      ]);
      expect(await errosDoLote(A.tenantId, loteForma)).toEqual([
        {
          codigo: 'regra_invalida',
          campo: 'codigo',
          reprocessavel: true,
          external_id: `${P}-FP-2`,
          mensagem: expect.stringContaining(`${P}-FP-1`),
        },
      ]);

      // Prazo apontando para a forma recusada (FP-2) fica retido no Hub como referencia_ausente em vez de disparar cascata
      eventos = [];
      const lotePrazo = await novoLote(A.tenantId, A.integracao.conector, 'prazo_pagamento', [
        {
          external_id: `${P}-PZ-2`,
          forma_external_id: `${P}-FP-2`,
          codigo: `PZ${P.slice(-6)}`,
          parcelas_dias: [0],
          prazo_medio_dias: 0,
          alterado_em: em(-40_000),
        },
      ]);
      await aplicar(A, lotePrazo, 'prazo_pagamento');
      expect(await errosDoLote(A.tenantId, lotePrazo)).toEqual([
        expect.objectContaining({
          codigo: 'referencia_ausente',
          external_id: `${P}-PZ-2`,
          reprocessavel: true,
        }),
      ]);
      expect(nomes('integracao.prazo_pagamento.atualizado@1')).toEqual([]);
    });

    it('FDV-02 / RN-VEN-24: conflito contra forma já existente no Hub recusa novo external_id, preserva atualização idempotente do próprio e isola por tenant', async () => {
      await limpar();
      const cod = `BOL${P.slice(-6)}`;
      const lote1 = await novoLote(A.tenantId, A.integracao.conector, 'forma_pagamento', [
        {
          external_id: `${P}-FP-ORIG`,
          codigo: cod,
          nome: 'Boleto Original',
          ordem: 1,
          alterado_em: em(-60_000),
        },
      ]);
      await aplicar(A, lote1, 'forma_pagamento');
      expect(await resumoLote(A.tenantId, lote1)).toEqual({
        status: 'concluido',
        novas: 1,
        atualizadas: 0,
        com_erro: 0,
      });

      // Segundo lote: atualização idempotente do mesmo external_id passa; outro external_id com mesmo código normalizado é recusado
      eventos = [];
      const lote2 = await novoLote(A.tenantId, A.integracao.conector, 'forma_pagamento', [
        {
          external_id: `${P}-FP-ORIG`,
          codigo: ` ${cod.toLowerCase()} `,
          nome: 'Boleto Atualizado',
          ordem: 1,
          alterado_em: em(-30_000),
        },
        {
          external_id: `${P}-FP-CONF`,
          codigo: cod.toLowerCase(),
          nome: 'Boleto Conflito',
          ordem: 2,
          alterado_em: em(-20_000),
        },
      ]);
      await aplicar(A, lote2, 'forma_pagamento');
      expect(await resumoLote(A.tenantId, lote2)).toEqual({
        status: 'concluido_com_erros',
        novas: 0,
        atualizadas: 1,
        com_erro: 1,
      });
      expect(await formasNoHub(A.tenantId)).toEqual([`${P}-FP-ORIG`]);
      expect(nomes('integracao.forma_pagamento.atualizado@1').map((e) => e.payload.external_id)).toEqual([
        `${P}-FP-ORIG`,
      ]);
      expect(await errosDoLote(A.tenantId, lote2)).toEqual([
        {
          codigo: 'regra_invalida',
          campo: 'codigo',
          reprocessavel: true,
          external_id: `${P}-FP-CONF`,
          mensagem: expect.stringContaining(`${P}-FP-ORIG`),
        },
      ]);

      // Isolamento multi-tenant: tenant B pode usar o mesmo código sem colidir com tenant A
      eventos = [];
      const loteB = await novoLote(B.tenantId, B.integracao.conector, 'forma_pagamento', [
        {
          external_id: `${P}-FP-B`,
          codigo: cod,
          nome: 'Boleto Tenant B',
          ordem: 1,
          alterado_em: em(-10_000),
        },
      ]);
      await aplicar(B, loteB, 'forma_pagamento');
      expect(await resumoLote(B.tenantId, loteB)).toEqual({
        status: 'concluido',
        novas: 1,
        atualizadas: 0,
        com_erro: 0,
      });
      expect(await formasNoHub(B.tenantId)).toEqual([`${P}-FP-B`]);
    });

    it('RN-INT-04: forma inativa só permite baixar o prazo já vinculado no próprio tenant', async () => {
      await limpar();
      const forma = { external_id: P + '-FP', nome: 'Forma da baixa', codigo: P, ordem: 1 };
      const prazo = { external_id: P + '-PZ', forma_external_id: forma.external_id, codigo: 'PZ', parcelas_dias: [14], prazo_medio_dias: 14 };
      for (const [entidade, registro] of [
        ['forma_pagamento', { ...forma, ativo: true, alterado_em: em(-40_000) }],
        ['prazo_pagamento', { ...prazo, ativo: true, alterado_em: em(-30_000) }],
        ['forma_pagamento', { ...forma, ativo: false, alterado_em: em(-20_000) }],
      ] as const) {
        const id = await novoLote(A.tenantId, A.integracao.conector, entidade, [registro]);
        await aplicar(A, id, entidade);
        expect((await resumoLote(A.tenantId, id)).com_erro).toBe(0);
      }
      eventos = [];
      const baixa = { ...prazo, ativo: false, alterado_em: em(-10_000) };
      const lote = await novoLote(A.tenantId, A.integracao.conector, 'prazo_pagamento', [
        baixa, { ...baixa, codigo: 'NOVO', external_id: P + '-NOVO' },
      ]);
      await aplicar(A, lote, 'prazo_pagamento');
      expect(await resumoLote(A.tenantId, lote)).toMatchObject({ atualizadas: 1, com_erro: 1 });
      expect(nomes('integracao.prazo_pagamento.atualizado@1')).toHaveLength(1);
      expect((await errosDoLote(A.tenantId, lote))[0]).toMatchObject({ external_id: P + '-NOVO', codigo: 'referencia_ausente' });
      const reativar = await novoLote(A.tenantId, A.integracao.conector, 'prazo_pagamento', [
        { ...baixa, ativo: true, alterado_em: em(-5_000) },
      ]);
      await aplicar(A, reativar, 'prazo_pagamento');
      expect((await errosDoLote(A.tenantId, reativar))[0]).toMatchObject({ codigo: 'referencia_ausente' });
    });

    it('FDV-02 (Item 3): código já ocupado por outro external_id em CONSULTA_FORMAS_PAGAMENTO (mesmo ausente de registro_atual) recusa imediatamente com zero eventos na outbox para forma e prazo dependente, enquanto external_id IS NULL passa limpo para adoção', async () => {
      await limpar();
      const codBoleto = `BOLOP${P.slice(-5)}`;
      const codManual = `MANOP${P.slice(-5)}`;

      // Cadastro operacional (vendedor.formas_pagamento@1) já possui:
      // 1) codBoleto pertencendo a FP-BOL (NÃO presente em integracao.registro_atual!)
      // 2) codManual com external_id = null (cadastro manual/seed elegível à adoção idempotente)
      formasVendedor.set(A.tenantId, [
        {
          id: randomUUID(),
          external_id: 'FP-BOL',
          codigo: codBoleto,
          nome: 'Boleto Bancário',
          ativo: true,
        },
        {
          id: randomUUID(),
          external_id: null,
          codigo: codManual,
          nome: 'Carteira Manual',
          ativo: true,
        },
      ]);

      // 1) Forma conflitante com FP-BOL é recusada imediatamente sem entrar em registro_atual e SEM publicar na outbox
      const loteConflito = await novoLote(A.tenantId, A.integracao.conector, 'forma_pagamento', [
        {
          external_id: `${P}-FP-BOL-DUP`,
          codigo: ` ${codBoleto.toLowerCase()} `,
          nome: 'Boleto Duplicado ERP',
          ordem: 1,
          alterado_em: em(-60_000),
        },
      ]);
      await aplicar(A, loteConflito, 'forma_pagamento');
      expect(await resumoLote(A.tenantId, loteConflito)).toEqual({
        status: 'falhou',
        novas: 0,
        atualizadas: 0,
        com_erro: 1,
      });
      expect(await formasNoHub(A.tenantId)).toEqual([]);
      expect(nomes('integracao.forma_pagamento.atualizado@1')).toEqual([]);
      expect(await errosDoLote(A.tenantId, loteConflito)).toEqual([
        {
          codigo: 'regra_invalida',
          campo: 'codigo',
          reprocessavel: true,
          external_id: `${P}-FP-BOL-DUP`,
          mensagem: expect.stringContaining('FP-BOL'),
        },
      ]);

      // 2) Prazo dependente da forma recusada é barrado no Monitor (referencia_ausente) com ZERO eventos na outbox,
      //    enquanto prazo apontando para a forma ativa já existente em CONSULTA_FORMAS_PAGAMENTO (FP-BOL) é aceito!
      eventos = [];
      const lotePrazos = await novoLote(A.tenantId, A.integracao.conector, 'prazo_pagamento', [
        {
          external_id: `${P}-PZ-ORFAO`,
          forma_external_id: `${P}-FP-BOL-DUP`,
          codigo: `PZORF${P.slice(-4)}`,
          parcelas_dias: [30],
          prazo_medio_dias: 30,
          alterado_em: em(-50_000),
        },
        {
          external_id: `${P}-PZ-OK`,
          forma_external_id: 'FP-BOL',
          codigo: `PZOK${P.slice(-4)}`,
          parcelas_dias: [30, 60],
          prazo_medio_dias: 45,
          alterado_em: em(-49_000),
        },
      ]);
      await aplicar(A, lotePrazos, 'prazo_pagamento');
      expect(await resumoLote(A.tenantId, lotePrazos)).toEqual({
        status: 'concluido_com_erros',
        novas: 1,
        atualizadas: 0,
        com_erro: 1,
      });
      expect(await errosDoLote(A.tenantId, lotePrazos)).toEqual([
        expect.objectContaining({
          codigo: 'referencia_ausente',
          campo: 'forma_external_id',
          reprocessavel: true,
          external_id: `${P}-PZ-ORFAO`,
        }),
      ]);
      // Zero evento publicado na outbox para o prazo órfão; apenas o prazo válido de FP-BOL segue
      expect(nomes('integracao.prazo_pagamento.atualizado@1').map((e) => e.payload.external_id)).toEqual([
        `${P}-PZ-OK`,
      ]);

      // 3) Forma cujo código existe em CONSULTA_FORMAS_PAGAMENTO com external_id IS NULL passa limpo para adoção no modulo-vendedor
      eventos = [];
      const loteAdocao = await novoLote(A.tenantId, A.integracao.conector, 'forma_pagamento', [
        {
          external_id: `${P}-FP-MANUAL-ERP`,
          codigo: codManual.toLowerCase(),
          nome: 'Carteira Adotada',
          ordem: 2,
          alterado_em: em(-40_000),
        },
      ]);
      await aplicar(A, loteAdocao, 'forma_pagamento');
      expect(await resumoLote(A.tenantId, loteAdocao)).toEqual({
        status: 'concluido',
        novas: 1,
        atualizadas: 0,
        com_erro: 0,
      });
      expect(await errosDoLote(A.tenantId, loteAdocao)).toEqual([]);
      expect(await formasNoHub(A.tenantId)).toEqual([`${P}-FP-MANUAL-ERP`]);
      expect(nomes('integracao.forma_pagamento.atualizado@1').map((e) => e.payload.external_id)).toEqual([
        `${P}-FP-MANUAL-ERP`,
      ]);
    });

    it('Regressão 1D-03 (PG16 real): forma_pagamento inativa no Hub (ausente do Vendedor) não bloqueia nova forma ativa de external_id distinto, e conflito real não trava formas válidas nem o cursor do Hub', async () => {
      await limpar();
      const codReuso = `REU${P.slice(-6)}`;
      const codConf = `CNF${P.slice(-6)}`;
      const codValida = `VAL${P.slice(-6)}`;

      // 1) Forma antiga chega já inativa (ativo: false) no Hub e não existe em vendedor.forma_pagamento
      const loteInativa = await novoLote(A.tenantId, A.integracao.conector, 'forma_pagamento', [
        {
          external_id: `${P}-FP-INATIVA`,
          codigo: codReuso,
          nome: 'Forma Antiga Inativa',
          ordem: 1,
          ativo: false,
          alterado_em: em(-90_000),
        },
      ]);
      await aplicar(A, loteInativa, 'forma_pagamento');
      expect(await resumoLote(A.tenantId, loteInativa)).toMatchObject({ status: 'concluido', com_erro: 0 });

      // 2) Nova forma ativa com external_id distinto e MESMO código deve ser aceita sem falso conflito
      eventos = [];
      const loteNovaAtiva = await novoLote(A.tenantId, A.integracao.conector, 'forma_pagamento', [
        {
          external_id: `${P}-FP-NOVA-ATIVA`,
          codigo: codReuso,
          nome: 'Forma Nova Ativa',
          ordem: 1,
          ativo: true,
          alterado_em: em(-80_000),
        },
      ]);
      await aplicar(A, loteNovaAtiva, 'forma_pagamento');
      expect(await resumoLote(A.tenantId, loteNovaAtiva)).toEqual({
        status: 'concluido',
        novas: 1,
        atualizadas: 0,
        com_erro: 0,
      });
      expect(await errosDoLote(A.tenantId, loteNovaAtiva)).toEqual([]);
      expect(nomes('integracao.forma_pagamento.atualizado@1').map((e) => e.payload.external_id)).toEqual([
        `${P}-FP-NOVA-ATIVA`,
      ]);

      // 3) Em lote misto com conflito real de código + forma válida, a conflitante vai para lote_linha_erro
      //    enquanto as válidas entram normalmente e o cursor da entidade avança sem travar
      eventos = [];
      const tsValida = em(-10_000);
      const loteMisto = await novoLote(A.tenantId, A.integracao.conector, 'forma_pagamento', [
        {
          external_id: `${P}-FP-CONF-1`,
          codigo: codConf,
          nome: 'Forma 1',
          ordem: 2,
          ativo: true,
          alterado_em: em(-30_000),
        },
        {
          external_id: `${P}-FP-CONF-2`,
          codigo: codConf,
          nome: 'Forma 2 Duplicada',
          ordem: 3,
          ativo: true,
          alterado_em: em(-20_000),
        },
        {
          external_id: `${P}-FP-VALIDA`,
          codigo: codValida,
          nome: 'Forma Válida Posterior',
          ordem: 4,
          ativo: true,
          alterado_em: tsValida,
        },
      ]);
      await aplicar(A, loteMisto, 'forma_pagamento');
      expect(await resumoLote(A.tenantId, loteMisto)).toEqual({
        status: 'concluido_com_erros',
        novas: 2,
        atualizadas: 0,
        com_erro: 1,
      });
      expect(nomes('integracao.forma_pagamento.atualizado@1').map((e) => e.payload.external_id)).toEqual([
        `${P}-FP-CONF-1`,
        `${P}-FP-VALIDA`,
      ]);
      const { rows: curRows } = await admin.query<{ cursor_external_id: string }>(
        `select cursor_external_id from integracao.cursor_entidade
          where tenant_id = $1 and conector_id = $2 and entidade = 'forma_pagamento' and deleted_at is null`,
        [A.tenantId, A.integracao.conector],
      );
      expect(curRows[0]?.cursor_external_id).toBe(`${P}-FP-VALIDA`);
    });
  },
);
