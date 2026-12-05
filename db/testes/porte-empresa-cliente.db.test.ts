/**
 * 0125 — tipo de empresa (porte: MEI, ME, EPP, DEMAIS) em plataforma.tenant e core.cliente (T-0237).
 * Cobre:
 * - colunas `porte` em `plataforma.tenant` e `core.cliente` (espelho Drizzle + CHECKs + GRANT SELECT ao `macuxi_leitura`);
 * - `sa_dados_da_empresa`, `sa_gravar_dados_da_empresa`, `dados_da_empresa_atual` e `gravar_dados_da_empresa_atual`
 *   retornando `porte` e aceitando 11 chaves (legado, mantendo `porte` atual) ou 12 chaves (gravando e auditando `porte`);
 * - up/down em banco efêmero volta exatamente ao catálogo anterior e é idempotente.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cliente } from '../../modules/core/db/nuvem';
import { tenant } from '../esquema/plataforma';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, erroDe, HASH_TESTE, retratoDoCatalogo } from './util';

const migracoes = lerMigracoes();
const m125 = migracoes.find((m) => m.versao === '0125')!;
const ANTERIOR = migracoes[migracoes.indexOf(m125) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m125.up);
const down = semComentarios(m125.down);
const A = DOIS_TENANTS.A.tenantId;

describe('0125 porte da empresa e do cliente (estático)', () => {
  it('colunas idempotentes, CHECKs, grants ao macuxi_leitura e espelhos Drizzle', () => {
    expect(m125.nome).toBe('porte_empresa_e_cliente');
    expect(up).toContain('alter table plataforma.tenant add column if not exists porte text;');
    expect(up).toContain('add constraint tenant_porte_formato check (');
    expect(up).toContain('grant select (porte) on plataforma.tenant to macuxi_leitura;');
    expect(up).toContain('alter table core.cliente add column if not exists porte text;');
    expect(up).toContain('add constraint cliente_porte_formato check (');
    expect(up).toContain('grant select (porte) on core.cliente to macuxi_leitura;');
    expect(Object.keys(tenant)).toContain('porte');
    expect(Object.keys(cliente)).toContain('porte');
    expect(down).toContain('alter table core.cliente drop column if exists porte;');
    expect(down).toContain('alter table plataforma.tenant drop column if exists porte;');
  });
});

describe.skipIf(semBanco())('0125 porte da empresa e do cliente (banco, fixture dois-tenants)', () => {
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

  it('portal e BKO gravam e leem porte (MEI/ME/EPP/DEMAIS), mantêm retrocompatibilidade com 11 chaves e rejeitam porte fora do CHECK', async () => {
    await emTransacao(admin, null, async () => {
      const sa = (await q<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [JSON.stringify({ acao: 'criar', email: 'operador.0125@macuxi.exemplo', nome: 'Operador 0125', senha_hash: HASH_TESTE })]))[0]!.r;
      const sid = (await portal<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [JSON.stringify({ tipo: 'super_admin', super_admin_id: sa.super_admin_id })]))[0]!.sessao_id;

      // portal: grava porte = 'MEI'
      const r1 = (await portal<{ r: Record<string, unknown> }>('select plataforma.sa_gravar_dados_da_empresa($1, $2, $3::jsonb) as r', [sid, A, JSON.stringify(base11({ porte: 'MEI' }))]))[0]!.r;
      expect(r1.porte).toBe('MEI');

      // portal: chamada legada (11 chaves) preserva porte atual
      const r2 = (await portal<{ r: Record<string, unknown> }>('select plataforma.sa_gravar_dados_da_empresa($1, $2, $3::jsonb) as r', [sid, A, JSON.stringify(base11({ numero: '1201' }))]))[0]!.r;
      expect(r2.porte).toBe('MEI');
      expect(r2.numero).toBe('1201');

      // portal: porte inválido falha com 23514
      expect((await erroDe(portal('select plataforma.sa_gravar_dados_da_empresa($1, $2, $3::jsonb)', [sid, A, JSON.stringify(base11({ porte: 'INVALIDO' }))])))?.code).toBe('23514');

      // BKO: lê e altera porte para 'EPP', registra em campos_alterados
      const b1 = (await app<{ d: Record<string, unknown> }>(A, 'select plataforma.dados_da_empresa_atual() as d'))[0]!.d;
      expect(b1.porte).toBe('MEI');
      const b2 = (await app<{ d: Record<string, unknown> }>(A, 'select plataforma.gravar_dados_da_empresa_atual($1::jsonb) as d', [JSON.stringify(base11({ numero: '1201', porte: 'EPP' }))]))[0]!.d;
      expect(b2.porte).toBe('EPP');
      expect(b2.campos_alterados).toEqual(['porte']);

      // BKO: vazio limpa porte para null
      const b3 = (await app<{ d: Record<string, unknown> }>(A, 'select plataforma.gravar_dados_da_empresa_atual($1::jsonb) as d', [JSON.stringify(base11({ numero: '1201', porte: '  ' }))]))[0]!.d;
      expect(b3.porte).toBeNull();
      expect(b3.campos_alterados).toEqual(['porte']);

      // macuxi_leitura consegue ler porte em plataforma.tenant e core.cliente
      const lTenant = await comoPapel<{ porte: string | null }>(admin, 'macuxi_leitura', 'select porte from plataforma.tenant where id = $1', [A]);
      expect(lTenant.rows[0]!.porte).toBeNull();
      const cliId = DOIS_TENANTS.A.clientes.c1;
      await app(A, "update core.cliente set porte = 'ME' where id = $1", [cliId]);
      const lCli = await comoPapel<{ porte: string | null }>(admin, 'macuxi_leitura', 'select porte from core.cliente where id = $1', [cliId]);
      expect(lCli.rows[0]!.porte).toBe('ME');

      // core.cliente rejeita porte inválido
      expect((await erroDe(app(A, "update core.cliente set porte = 'LTDA' where id = $1", [cliId])))?.code).toBe('23514');
    });
  });
});

describe.skipIf(semBanco())('0125 up/down (banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('up/down volta exatamente ao catálogo da 0124 e sobe de novo sem erro', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: ANTERIOR });
      const antes = await retratoDoCatalogo(c);
      await migrarUp(c, { ate: '0125' });
      const com125 = await retratoDoCatalogo(c);
      await migrarDown(c, { passos: 1 });
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await migrarUp(c, { ate: '0125' });
      expect(await retratoDoCatalogo(c)).toEqual(com125);
    });
  });
});
