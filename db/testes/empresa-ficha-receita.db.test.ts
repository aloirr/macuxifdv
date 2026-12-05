/**
 * 0126 — ficha completa da Receita em plataforma.tenant (paridade absoluta FDV = Macuxi ERP).
 * Cobre:
 * - 10 colunas novas em plataforma.tenant (espelho Drizzle + CHECKs + GRANT SELECT ao macuxi_leitura);
 * - sa_dados_da_empresa, sa_gravar_dados_da_empresa, dados_da_empresa_atual e gravar_dados_da_empresa_atual
 *   lendo/gravando/auditando todos os novos campos e preservando 100% de retrocompatibilidade (11 ou 12 chaves);
 * - rejeição de valores fora do CHECK (23514) e timestamp inválido (22023);
 * - up/down em banco efêmero volta exatamente ao catálogo da 0125 e sobe de novo sem erro.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tenant } from '../esquema/plataforma';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, erroDe, HASH_TESTE, retratoDoCatalogo } from './util';

const migracoes = lerMigracoes();
const m126 = migracoes.find((m) => m.versao === '0126')!;
const ANTERIOR = migracoes[migracoes.indexOf(m126) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m126.up);
const down = semComentarios(m126.down);
const A = DOIS_TENANTS.A.tenantId;

const COLUNAS_126 = [
  'regime_tributario',
  'municipio_ibge',
  'cnae_principal',
  'cnae_principal_descricao',
  'cnae_secundarios',
  'situacao_cadastral',
  'situacao_cadastral_data',
  'data_abertura',
  'natureza_juridica',
  'receita_consultada_em',
] as const;

describe('0126 ficha da Receita da empresa (estático)', () => {
  it('colunas idempotentes, CHECKs, grant ao macuxi_leitura e espelho Drizzle', () => {
    expect(m126.nome).toBe('empresa_ficha_receita');
    for (const c of COLUNAS_126) {
      expect(up).toContain(`alter table plataforma.tenant add column if not exists ${c} `);
      expect(Object.keys(tenant)).toContain(c);
      expect(down).toContain(`alter table plataforma.tenant drop column if exists ${c};`);
    }
    expect(up).toContain('on plataforma.tenant to macuxi_leitura;');
  });
});

describe.skipIf(semBanco())('0126 ficha da Receita da empresa (banco, fixture dois-tenants)', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await admin.query<T>(sql, params)).rows;
  const portal = <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) => comoPapel<T>(admin, 'macuxi_portal', sql, params).then((r) => r.rows);
  const app = <T extends pg.QueryResultRow = Record<string, unknown>>(tenantId: string, sql: string, params: unknown[] = []) => comoPapel<T>(admin, 'macuxi_app', sql, params, tenantId).then((r) => r.rows);
  const base11 = (extra: Record<string, unknown> = {}) => ({
    razao_social: 'Distribuidora A Ltda',
    logradouro: 'Av. Djalma Batista',
    numero: '1200',
    complemento: null,
    bairro: 'Chapada',
    municipio: 'Manaus',
    uf: 'AM',
    cep: '69050010',
    telefone: '92988887777',
    email: 'contato@empresa-a.exemplo',
    inscricao_estadual: 'ISENTO',
    ...extra,
  });

  it('portal e BKO gravam, leem e auditam ficha completa; preservam retrocompatibilidade e validam CHECKs', async () => {
    await emTransacao(admin, null, async () => {
      const sa = (await q<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [JSON.stringify({ acao: 'criar', email: 'operador.0126@macuxi.exemplo', nome: 'Operador 0126', senha_hash: HASH_TESTE })]))[0]!.r;
      const sid = (await portal<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [JSON.stringify({ tipo: 'super_admin', super_admin_id: sa.super_admin_id })]))[0]!.sessao_id;

      const completo = base11({
        porte: 'MEI',
        regime_tributario: 'mei',
        municipio_ibge: '1302603',
        cnae_principal: '4711302',
        cnae_principal_descricao: 'Comércio varejista de mercadorias em geral',
        cnae_secundarios: '4721102, 4729699',
        situacao_cadastral: 'ATIVA',
        situacao_cadastral_data: '2025-11-02',
        data_abertura: '2025-11-02',
        natureza_juridica: 'Empresário (Individual)',
        receita_consultada_em: '2026-11-27T14:10:00.000Z',
      });

      const r1 = (await portal<{ r: Record<string, unknown> }>('select plataforma.sa_gravar_dados_da_empresa($1, $2, $3::jsonb) as r', [sid, A, JSON.stringify(completo)]))[0]!.r;
      expect(r1).toMatchObject({
        porte: 'MEI',
        regime_tributario: 'mei',
        municipio_ibge: '1302603',
        cnae_principal: '4711302',
        cnae_principal_descricao: 'Comércio varejista de mercadorias em geral',
        cnae_secundarios: '4721102, 4729699',
        situacao_cadastral: 'ATIVA',
        situacao_cadastral_data: '2025-11-02',
        data_abertura: '2025-11-02',
        natureza_juridica: 'Empresário (Individual)',
        receita_consultada_em: '2026-11-27T14:10:00.000Z',
      });

      // Retrocompatibilidade: payload com 11 chaves preserva os novos campos
      const r2 = (await portal<{ r: Record<string, unknown> }>('select plataforma.sa_gravar_dados_da_empresa($1, $2, $3::jsonb) as r', [sid, A, JSON.stringify(base11({ numero: '1205' }))]))[0]!.r;
      expect(r2.numero).toBe('1205');
      expect(r2.regime_tributario).toBe('mei');
      expect(r2.municipio_ibge).toBe('1302603');
      expect(r2.receita_consultada_em).toBe('2026-11-27T14:10:00.000Z');

      // Validações de CHECK e timestamp
      expect((await erroDe(portal('select plataforma.sa_gravar_dados_da_empresa($1, $2, $3::jsonb)', [sid, A, JSON.stringify(base11({ regime_tributario: 'lucro_presumido' }))])))?.code).toBe('23514');
      expect((await erroDe(portal('select plataforma.sa_gravar_dados_da_empresa($1, $2, $3::jsonb)', [sid, A, JSON.stringify(base11({ municipio_ibge: '123' }))])))?.code).toBe('23514');
      expect((await erroDe(portal('select plataforma.sa_gravar_dados_da_empresa($1, $2, $3::jsonb)', [sid, A, JSON.stringify(base11({ receita_consultada_em: 'nao-e-data' }))])))?.code).toBe('22023');

      // BKO: lê e altera regime_tributario e cnae_principal
      const b1 = (await app<{ d: Record<string, unknown> }>(A, 'select plataforma.dados_da_empresa_atual() as d'))[0]!.d;
      expect(b1.regime_tributario).toBe('mei');
      const b2 = (await app<{ d: Record<string, unknown> }>(A, 'select plataforma.gravar_dados_da_empresa_atual($1::jsonb) as d', [JSON.stringify(base11({ numero: '1205', regime_tributario: 'simples', cnae_principal: '4789099' }))]))[0]!.d;
      expect(b2.regime_tributario).toBe('simples');
      expect(b2.cnae_principal).toBe('4789099');
      expect(b2.campos_alterados).toEqual(['cnae_principal', 'regime_tributario']);

      // macuxi_leitura tem SELECT em todas as novas colunas
      const lTenant = await comoPapel<Record<string, unknown>>(
        admin,
        'macuxi_leitura',
        `select ${COLUNAS_126.join(', ')} from plataforma.tenant where id = $1`,
        [A],
      );
      expect(lTenant.rows[0]!.regime_tributario).toBe('simples');
      expect(lTenant.rows[0]!.municipio_ibge).toBe('1302603');
    });
  });
});

describe.skipIf(semBanco())('0126 up/down (banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('up/down volta exatamente ao catálogo da 0125 e sobe de novo sem erro', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: ANTERIOR });
      const antes = await retratoDoCatalogo(c);
      await migrarUp(c, { ate: '0126' });
      const com126 = await retratoDoCatalogo(c);
      await migrarDown(c, { passos: 1 });
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await migrarUp(c, { ate: '0126' });
      expect(await retratoDoCatalogo(c)).toEqual(com126);
    });
  });
});
