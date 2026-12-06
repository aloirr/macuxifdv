/**
 * 0133 — Licenças adicionais do pacote (+15% sem mudar o plano) e atualização de assinatura no BKO.
 * Valida:
 * - colunas licencas_adicionais / licencas_adicionais_anteriores com CHECK;
 * - contratadas_do_plano(plano, adicionais, licencas_adicionais) e licencas_do_tenant() somando extras de vendedor/gestor/bko;
 * - sa_trocar_plano aceitando licencas_adicionais mantendo o mesmo plano (e mantendo compatibilidade sem o campo);
 * - planos_ativos_bko() e atualizar_assinatura_bko() sob macuxi_app + tenant_atual() (RLS, idempotência, RN-PLA-05 e auditoria);
 * - up/down/up limpo da 0133.
 */
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ListaPlanosSchema, type UsoDeLicenca } from '@macuxi/platform-sdk';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { comandoSetRole } from '../src/papeis';
import { banco, semBanco } from './estado';
import { emTransacao, erroDe, HASH_TESTE, retratoDoCatalogo, travarCriarSuperAdmin } from './util';

const migracoes = lerMigracoes();
const mig = migracoes.find((m) => m.nome === 'plataforma_assinatura_licencas_adicionais')!;
const A = DOIS_TENANTS.A.tenantId;
const ADMIN_A = DOIS_TENANTS.A.usuarios.admin;

describe('0133 licenças adicionais e BKO (estático)', () => {
  it('privilégios e contratos das novas funções', () => {
    expect(mig).toBeDefined();
    expect(mig.versao).toBe('0133');
    expect(mig.up).toContain('grant execute on function plataforma.planos_ativos_bko() to macuxi_app;');
    expect(mig.up).toContain('grant execute on function plataforma.atualizar_assinatura_bko(uuid, jsonb, text) to macuxi_app;');
    expect(mig.up).toContain('revoke all on function plataforma.planos_ativos_bko() from public, macuxi_worker, macuxi_portal;');
    expect(mig.up).toContain('revoke all on function plataforma.atualizar_assinatura_bko(uuid, jsonb, text) from public, macuxi_worker, macuxi_portal;');
  });
});

describe.skipIf(semBanco())('0133 licenças adicionais e BKO × Postgres', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  const como = async <T extends pg.QueryResultRow = pg.QueryResultRow>(
    papel: 'macuxi_app' | 'macuxi_worker' | 'macuxi_portal',
    sql: string,
    args: unknown[] = [],
    tenant: string | null = null,
  ) =>
    emTransacao(admin, tenant, async () => {
      await admin.query(comandoSetRole(papel));
      return admin.query<T>(sql, args);
    });

  const abrirSessaoSa = async (): Promise<string> => {
    await travarCriarSuperAdmin(admin);
    const email = `sa-${randomBytes(4).toString('hex')}@t0133.exemplo`;
    const sa = (
      await admin.query<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [
        JSON.stringify({ acao: 'criar', email, nome: 'Operador 0133', senha_hash: HASH_TESTE }),
      ])
    ).rows[0]!.r;
    await admin.query(comandoSetRole('macuxi_portal'));
    const sid = (
      await admin.query<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [
        JSON.stringify({ tipo: 'super_admin', super_admin_id: sa.super_admin_id }),
      ])
    ).rows[0]!.sessao_id;
    await admin.query('reset role');
    return sid;
  };

  it('sa_trocar_plano grava licencas_adicionais sem mudar o plano e licencas_do_tenant reflete o novo teto (RN-PLA-01/04/05)', async () => {
    await emTransacao(admin, null, async () => {
      const sid = await abrirSessaoSa();
      const pedido1 = '13300000-0000-4000-8000-000000000001';
      await admin.query(comandoSetRole('macuxi_portal'));

      const antes = (
        await admin.query<{
          r: {
            plano: { codigo: string; licencas: { vendedor: number; gestor: number; bko: number }; modulos: string[]; adicionais: { adicional: string }[] };
            adicionais: { adicional: string; quantidade: number }[];
            licencas: UsoDeLicenca[];
          };
        }>('select plataforma.sa_assinatura_da_empresa($1, $2) as r', [sid, A])
      ).rows[0]!.r;
      const planoAtual = antes.plano.codigo;
      const baseVendedor = antes.plano.licencas.vendedor;
      const baseGestor = antes.plano.licencas.gestor;
      const adicionaisAtual = antes.adicionais;
      const modulosAtual = Array.from(new Set(['core', 'integracao', ...antes.plano.modulos, ...adicionaisAtual.map((a) => a.adicional)]));

      const resp = (
        await admin.query<{ r: { resultado: string } }>('select plataforma.sa_trocar_plano($1, $2, $3::jsonb) as r', [
          sid,
          A,
          JSON.stringify({
            plano: planoAtual,
            ciclo: 'mensal',
            adicionais: adicionaisAtual,
            licencas_adicionais: { vendedor: 3, gestor: 1, bko: 0 },
            pedido_id: pedido1,
            modulos: modulosAtual,
          }),
        ])
      ).rows[0]!.r;
      expect(resp.resultado).toBe('trocada');

      const depois = (
        await admin.query<{ r: { plano: { codigo: string }; licencas: UsoDeLicenca[] } }>(
          'select plataforma.sa_assinatura_da_empresa($1, $2) as r',
          [sid, A],
        )
      ).rows[0]!.r;
      expect(depois.plano.codigo).toBe(planoAtual);
      expect(depois.licencas.find((l) => l.item === 'vendedor')?.contratadas).toBe(baseVendedor + 3);
      expect(depois.licencas.find((l) => l.item === 'gestor')?.contratadas).toBe(baseGestor + 1);

      // Rejeita licencas_adicionais com chave fora do contrato (22023)
      await admin.query('savepoint sp_chave');
      const errChave = await erroDe(
        admin.query('select plataforma.sa_trocar_plano($1, $2, $3::jsonb)', [
          sid,
          A,
          JSON.stringify({
            plano: planoAtual,
            ciclo: 'mensal',
            adicionais: [],
            licencas_adicionais: { promotor: 1 },
            pedido_id: '13300000-0000-4000-8000-000000000002',
            modulos: ['core', 'catalogo', 'vendedor', 'gestor', 'integracao'],
          }),
        ]),
      );
      await admin.query('rollback to savepoint sp_chave');
      expect(errChave?.code).toBe('22023');

      await admin.query('reset role');
      await admin.query("select set_config('app.tenant_id', $1, true)", [A]);
      await admin.query(comandoSetRole('macuxi_app'));
      const trava = (await admin.query<UsoDeLicenca>('select item, contratadas, em_uso from plataforma.licencas_do_tenant()')).rows;
      expect(trava.find((l) => l.item === 'vendedor')?.contratadas).toBe(baseVendedor + 3);
      expect(trava.find((l) => l.item === 'gestor')?.contratadas).toBe(baseGestor + 1);
      await admin.query('reset role');

      const hist = (
        await admin.query<{ licencas_adicionais: Record<string, number> }>(
          'select licencas_adicionais from plataforma.assinatura_historico where tenant_id = $1 and pedido_id = $2',
          [A, pedido1],
        )
      ).rows[0]!;
      expect(hist.licencas_adicionais).toEqual({ vendedor: 3, gestor: 1 });
    });
  });

  it('planos_ativos_bko e atualizar_assinatura_bko: só macuxi_app com tenant_atual(), idempotente, audita e aplica RN-PLA-05', async () => {
    for (const papel of ['macuxi_worker', 'macuxi_portal'] as const) {
      expect((await erroDe(como(papel, 'select plataforma.planos_ativos_bko()')))?.code, papel).toBe('42501');
      expect((await erroDe(como(papel, 'select plataforma.atualizar_assinatura_bko($1, $2::jsonb)', [ADMIN_A, '{}'])))?.code, papel).toBe('42501');
    }
    expect((await erroDe(como('macuxi_app', 'select plataforma.planos_ativos_bko()')))?.code).toBe('42501');

    await emTransacao(admin, A, async () => {
      await admin.query(comandoSetRole('macuxi_app'));

      const planosRaw = (await admin.query<{ r: unknown }>('select plataforma.planos_ativos_bko() as r')).rows[0]!.r;
      const planos = ListaPlanosSchema.parse(planosRaw);
      expect(planos.itens.map((p) => p.codigo)).toEqual(expect.arrayContaining(['light', 'pme', 'enterprise', 'corporate']));

      await admin.query('savepoint sp_outro');
      const errOutro = await erroDe(
        admin.query('select plataforma.atualizar_assinatura_bko($1, $2::jsonb)', [DOIS_TENANTS.B.usuarios.admin, '{}']),
      );
      await admin.query('rollback to savepoint sp_outro');
      expect(errOutro?.code).toBe('42501');

      // RN-PLA-05: sem cobrir o promotor em uso, recusa com 22023 PLANO_ABAIXO_DO_USO
      await admin.query('savepoint sp_abaixo');
      let hintAbaixo: string | null = null;
      let codeAbaixo: string | null = null;
      try {
        await admin.query('select plataforma.atualizar_assinatura_bko($1, $2::jsonb, $3)', [
          ADMIN_A,
          JSON.stringify({
            plano: 'pme',
            ciclo: 'mensal',
            adicionais: [],
            licencas_adicionais: {},
            pedido_id: '13300000-0000-4000-8000-000000000009',
            modulos: ['core', 'catalogo', 'vendedor', 'gestor', 'integracao'],
          }),
          'req-abaixo',
        ]);
      } catch (e) {
        const x = e as { code?: string; hint?: string };
        codeAbaixo = x.code ?? null;
        hintAbaixo = x.hint ?? null;
      }
      await admin.query('rollback to savepoint sp_abaixo');
      expect(codeAbaixo).toBe('22023');
      expect(hintAbaixo).toBe('PLANO_ABAIXO_DO_USO');

      // Cobre o uso e acrescenta licenças adicionais (+2 Vendedor, +1 BKO) sem mudar o plano PME
      const pedidoBko = '13300000-0000-4000-8000-000000000010';
      const payload = {
        plano: 'pme',
        ciclo: 'mensal',
        adicionais: [
          { adicional: 'promotor', quantidade: 2 },
          { adicional: 'pesquisa', quantidade: 10 },
          { adicional: 'treinamento', quantidade: 10 },
        ],
        licencas_adicionais: { vendedor: 2, bko: 1 },
        pedido_id: pedidoBko,
        modulos: ['core', 'catalogo', 'vendedor', 'promotor', 'gestor', 'pesquisa', 'treinamento', 'integracao'],
      };
      const r1 = (
        await admin.query<{ r: { resultado: string; modulos_ligados: string[] } }>(
          'select plataforma.atualizar_assinatura_bko($1, $2::jsonb, $3) as r',
          [ADMIN_A, JSON.stringify(payload), 'req-0133'],
        )
      ).rows[0]!.r;
      expect(r1.resultado).toBe('trocada');

      const r2 = (
        await admin.query<{ r: { resultado: string } }>(
          'select plataforma.atualizar_assinatura_bko($1, $2::jsonb, $3) as r',
          [ADMIN_A, JSON.stringify(payload), 'req-0133'],
        )
      ).rows[0]!.r;
      expect(r2.resultado).toBe('existente');

      const lic = (await admin.query<UsoDeLicenca>('select item, contratadas, em_uso from plataforma.licencas_do_tenant()')).rows;
      expect(lic.find((l) => l.item === 'vendedor')?.contratadas).toBe(22);
      expect(lic.find((l) => l.item === 'bko')?.contratadas).toBe(4);
      expect(lic.find((l) => l.item === 'promotor')?.contratadas).toBe(2);
      expect(lic.find((l) => l.item === 'pesquisa')?.contratadas).toBe(10);

      await admin.query('reset role');
      const aud = (
        await admin.query<{ acao: string; request_id: string }>(
          "select acao, request_id from plataforma.auditoria where tenant_id = $1 and acao = 'assinatura.atualizar' and request_id = 'req-0133'",
          [A],
        )
      ).rows;
      expect(aud).toHaveLength(1);
    });
  });

  it('up/down/up: reverte exatamente ao catálogo da 0132 e reaplica limpo', async () => {
    const outro = await criarBancoDeTeste({ migrar: false });
    try {
      await comAdmin(outro.nome, async (c) => {
        const anterior = migracoes[migracoes.indexOf(mig) - 1]!.versao;
        await migrarUp(c, { ate: anterior });
        const catalogoAntes = await retratoDoCatalogo(c);
        expect((await migrarUp(c, { ate: mig.versao })).aplicadas).toEqual([`${mig.versao}_${mig.nome}`]);
        const catalogoDepois = await retratoDoCatalogo(c);
        expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual([`${mig.versao}_${mig.nome}`]);
        expect(await retratoDoCatalogo(c)).toEqual(catalogoAntes);
        await migrarUp(c, { ate: mig.versao });
        expect(await retratoDoCatalogo(c)).toEqual(catalogoDepois);
      });
    } finally {
      await outro.apagar();
    }
  });
});
