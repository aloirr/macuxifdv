/**
 * 0130 — Frente F (ADR 0092, RN-INT-34 a RN-INT-41): Modo 3 — Compatibilidade Plug-and-Play maxPedido e Views WinThor.
 * O que o BANCO garante:
 * - integracao.empresa_modo aceita 'compatibilidade_maxpedido' no CHECK empresa_modo_valido;
 * - 6 tabelas novas em integracao (compat_credencial, compat_endpoint_metrica, compat_sequencia, compat_pedido_mapa,
 *   compat_cliente_mapa, compat_staging) com Regra 5, RLS ligado e forçado, isolamento_tenant, manutencao e fora do sync;
 * - compat_credencial e compat_staging em TABELAS_SEM_LEITURA (zero grant/policy para macuxi_leitura);
 * - gatilho compat_credencial_limpar_hash zera senha_hash ao revogar/desativar/apagar;
 * - integracao.autenticar_compat_login(p_login) SECURITY DEFINER (search_path fixo, só macuxi_app): exige tenant ativo,
 *   empresa_modo = 'compatibilidade_maxpedido' e credencial ativa/não revogada;
 * - isolamento RLS cross-tenant (tenant B não lê nem altera linhas do tenant A);
 * - up/down/up idempotente sobre 0129;
 * - db/conector/views-winthor.sql: as 12 views Oracle WinThor aderentes ao contrato SCHEMA_REGISTRO (sem CPF/CNPJ em external_id,
 *   sem FLOAT/BINARY_DOUBLE, todas as colunas obrigatórias presentes e nenhuma coluna fora do contrato).
 */
import { readFileSync } from 'node:fs';
import { getTableConfig } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCHEMA_REGISTRO, type Entidade } from '../../modules/integracao/contracts';
import * as nuvemIntegracao from '../../modules/integracao/db/nuvem';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { TABELAS_FORA_DO_SYNC, TABELAS_SEM_LEITURA } from '../src/excecoes';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, erroNoSavepoint, retratoDoCatalogo } from './util';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const migracoes = lerMigracoes();
const mig = migracoes.find((m) => m.nome === 'integracao_compat_maxpedido')!;
const anterior = migracoes[migracoes.indexOf(mig) - 1]!;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(mig.up);
const umaLinha = up.replace(/\s+/g, ' ');
const down = semComentarios(mig.down);

const TABELAS_NOVAS = [
  'integracao.compat_credencial',
  'integracao.compat_endpoint_metrica',
  'integracao.compat_sequencia',
  'integracao.compat_pedido_mapa',
  'integracao.compat_cliente_mapa',
  'integracao.compat_staging',
] as const;

const VIEWS_WINTHOR_ESPERADAS: readonly Entidade[] = [
  'filial',
  'vendedor',
  'catalogo_no',
  'forma_pagamento',
  'prazo_pagamento',
  'produto',
  'preco',
  'estoque',
  'cliente',
  'titulo',
  'nota',
  'transportadora',
];

const SQL_WINTHOR = readFileSync(new URL('../conector/views-winthor.sql', import.meta.url), 'utf8');

interface EsquemaZod {
  safeParse(v: unknown): { success: boolean };
  _def: { typeName?: string; innerType?: EsquemaZod; schema?: EsquemaZod };
  shape?: Record<string, EsquemaZod>;
}

function desembrulhar(s: EsquemaZod): EsquemaZod {
  let atual = s;
  for (let i = 0; i < 10; i++) {
    const d = atual._def;
    if (d.schema) atual = d.schema;
    else if (d.innerType) atual = d.innerType;
    else break;
  }
  return atual;
}

function colunasDoContrato(schema: unknown): { coluna: string; obrigatorio: boolean }[] {
  const raiz = desembrulhar(schema as EsquemaZod);
  if (raiz._def.typeName !== 'ZodObject' || !raiz.shape) throw new Error('schema não é objeto');
  const out: { coluna: string; obrigatorio: boolean }[] = [];
  for (const [campo, s] of Object.entries(raiz.shape)) {
    const obrigatorio = !s.safeParse(undefined).success;
    const base = desembrulhar(s);
    if (base._def.typeName === 'ZodObject' && base.shape) {
      for (const [sub, ss] of Object.entries(base.shape)) {
        out.push({ coluna: `${campo}_${sub}`, obrigatorio: obrigatorio && !ss.safeParse(undefined).success });
      }
    } else {
      out.push({ coluna: campo, obrigatorio });
    }
  }
  return out;
}

function colunasDoSelect(corpo: string, entidade: string): { alias: string; expressao: string }[] {
  const itens: string[] = [];
  const topos: string[] = [];
  let atual = '';
  let topo = '';
  let prof = 0;
  let i = 0;
  while (i < corpo.length) {
    const c = corpo[i]!;
    if (c === "'") {
      const fim = corpo.indexOf("'", i + 1);
      const j = fim < 0 ? corpo.length : fim + 1;
      atual += corpo.slice(i, j);
      topo += prof === 0 ? "''" : ' ';
      i = j;
      continue;
    }
    if (prof === 0 && /^from\b/i.test(corpo.slice(i)) && /\s/.test(corpo[i - 1] ?? ' ')) break;
    if (c === '(') prof++;
    if (c === ')') prof--;
    if (c === ',' && prof === 0) {
      itens.push(atual);
      topos.push(topo);
      atual = '';
      topo = '';
    } else {
      atual += c;
      topo += prof === 0 || (c === '(' && prof === 1) || c === ')' ? c : ' ';
    }
    i++;
  }
  itens.push(atual);
  topos.push(topo);
  return itens.map((expr, k) => {
    const m = /\bAS\s+([A-Za-z_][A-Za-z0-9_]*)\s*$/i.exec(topos[k]!.trim());
    if (!m) throw new Error(`vw_macuxi_${entidade}: coluna sem "AS <campo>": ${expr.trim().slice(0, 80)}`);
    return { alias: m[1]!.toLowerCase(), expressao: expr.trim() };
  });
}

function lerViewsWinthor(sql: string): Map<string, { alias: string; expressao: string }[]> {
  const limpo = semComentarios(sql);
  const re = /CREATE\s+OR\s+REPLACE\s+VIEW\s+vw_macuxi_([a-z_]+)\s+AS\s+SELECT\b/gi;
  const achados = [...limpo.matchAll(re)];
  const mapa = new Map<string, { alias: string; expressao: string }[]>();
  achados.forEach((m, k) => {
    const ini = m.index! + m[0].length;
    const fim = k + 1 < achados.length ? achados[k + 1]!.index! : limpo.length;
    mapa.set(m[1]!, colunasDoSelect(limpo.slice(ini, fim), m[1]!));
  });
  return mapa;
}

describe('0130 Modo 3 Compatibilidade maxPedido e views-winthor.sql (estático)', () => {
  it('número 0130 logo após 0129', () => {
    expect(mig.versao).toBe('0130');
    expect(anterior.versao).toBe('0129');
  });

  it('cria as 6 tabelas com RLS forçado, isolamento_tenant, manutencao, fora do sync e down completo', () => {
    expect([...umaLinha.matchAll(/create table ([a-z_.]+) /g)].map((m) => m[1])).toEqual([...TABELAS_NOVAS]);
    for (const t of TABELAS_NOVAS) {
      const curto = t.slice('integracao.'.length);
      expect(umaLinha).toContain(`create trigger ${curto}_updated_at before update on ${t} for each row execute function plataforma.definir_updated_at();`);
      expect(umaLinha).toContain(`alter table ${t} enable row level security;`);
      expect(umaLinha).toContain(`alter table ${t} force row level security;`);
      expect(umaLinha).toContain(`create policy isolamento_tenant on ${t} for all to macuxi_app using (tenant_id = plataforma.tenant_atual()) with check (tenant_id = plataforma.tenant_atual());`);
      expect(umaLinha).toContain(`create policy manutencao on ${t} for all to macuxi_manutencao using (true) with check (true);`);
      expect(TABELAS_FORA_DO_SYNC as readonly string[]).toContain(t);
      expect(down).toContain(`drop table if exists ${t};`);
    }
    expect(TABELAS_SEM_LEITURA as readonly string[]).toContain('integracao.compat_credencial');
    expect(TABELAS_SEM_LEITURA as readonly string[]).toContain('integracao.compat_staging');
    expect(up).not.toMatch(/on integracao\.compat_credencial (for select )?to [a-z_, ]*macuxi_leitura/);
    expect(up).not.toMatch(/on integracao\.compat_staging (for select )?to [a-z_, ]*macuxi_leitura/);
    expect(up).not.toMatch(/to [a-z_, ]*(macuxi_worker|macuxi_portal)/);
    expect(umaLinha).toContain("check (modo in ('hub_proprio', 'em_virada_validacao', 'consumidor_erp_rest', 'compatibilidade_maxpedido'))");
    expect(umaLinha).toContain('create function integracao.autenticar_compat_login(p_login text)');
    expect(umaLinha).toContain('set search_path = pg_catalog, pg_temp');
    expect(down).toContain('drop function if exists integracao.autenticar_compat_login(text);');
  });

  it('espelho Drizzle alinhado com a 0130', () => {
    expect(getTableConfig(nuvemIntegracao.compatCredencial).name).toBe('compat_credencial');
    expect(getTableConfig(nuvemIntegracao.compatEndpointMetrica).name).toBe('compat_endpoint_metrica');
    expect(getTableConfig(nuvemIntegracao.compatSequencia).name).toBe('compat_sequencia');
    expect(getTableConfig(nuvemIntegracao.compatPedidoMapa).name).toBe('compat_pedido_mapa');
    expect(getTableConfig(nuvemIntegracao.compatClienteMapa).name).toBe('compat_cliente_mapa');
    expect(getTableConfig(nuvemIntegracao.compatStaging).name).toBe('compat_staging');
  });

  it('RN-INT-41: db/conector/views-winthor.sql entrega as 12 views aderentes ao SCHEMA_REGISTRO sem FLOAT nem CPF em external_id', () => {
    const views = lerViewsWinthor(SQL_WINTHOR);
    expect([...views.keys()]).toEqual([...VIEWS_WINTHOR_ESPERADAS]);
    expect(semComentarios(SQL_WINTHOR)).not.toMatch(/\b(FLOAT|BINARY_DOUBLE|BINARY_FLOAT)\b/i);

    for (const entidade of VIEWS_WINTHOR_ESPERADAS) {
      const cols = views.get(entidade)!;
      const aliases = cols.map((c) => c.alias);
      expect(new Set(aliases).size, `vw_macuxi_${entidade} com coluna repetida`).toBe(aliases.length);

      const contrato = colunasDoContrato(SCHEMA_REGISTRO[entidade]);
      const esperadas = contrato.map((c) => c.coluna);
      expect(aliases.filter((a) => !esperadas.includes(a)), `vw_macuxi_${entidade} com coluna fora do contrato`).toEqual([]);

      const obrigatorias = contrato.filter((c) => c.obrigatorio).map((c) => c.coluna);
      for (const ob of obrigatorias) {
        expect(aliases, `vw_macuxi_${entidade} sem obrigatória ${ob}`).toContain(ob);
      }

      const ext = cols.find((c) => c.alias === 'external_id')!;
      expect(ext.expressao).not.toMatch(/cpf|cnpj|cgcent|\bcgc\b/i);
    }

    // Alinhamentos específicos 0127 / 0129
    expect(views.get('produto')!.map((c) => c.alias)).toEqual(
      expect.arrayContaining(['caixa_master_unidade', 'caixa_master_quantidade', 'caixa_master_ean']),
    );
    expect(views.get('preco')!.map((c) => c.alias)).toEqual(expect.arrayContaining(['preco_cents', 'unidade']));
    expect(views.get('cliente')!.map((c) => c.alias)).toEqual(
      expect.arrayContaining([
        'endereco_principal_codigo_uf',
        'endereco_principal_codigo_municipio',
        'endereco_cobranca_logradouro',
        'endereco_entrega_logradouro',
        'credito_devolucao_cents',
      ]),
    );
  });
});

describe.skipIf(semBanco())('0130 Modo 3 Compatibilidade maxPedido (banco real, fixture dois-tenants)', () => {
  let admin: pg.Client;
  const bancos: BancoDeTeste[] = [];

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });

  afterAll(async () => {
    await admin?.end();
    await Promise.all(bancos.map((b) => b.apagar()));
  });

  const app = <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, p: unknown[] = [], tenant: string = A.tenantId) =>
    comoPapel<T>(admin, 'macuxi_app', sql, p, tenant);
  const leitura = <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, p: unknown[] = [], tenant: string = A.tenantId) =>
    comoPapel<T>(admin, 'macuxi_leitura', sql, p, tenant);

  it('RN-INT-35/36: empresa_modo aceita compatibilidade_maxpedido, autenticar_compat_login exige modo ativo e gatilho limpa senha_hash', async () => {
    await emTransacao(admin, null, async () => {
      await admin.query('delete from integracao.compat_credencial where tenant_id = any($1::uuid[])', [[A.tenantId, B.tenantId]]);
      await app('update integracao.empresa_modo set modo = $2 where tenant_id = $1', [A.tenantId, 'compatibilidade_maxpedido']);

      const ins = await app<{ id: string }>(
        `insert into integracao.compat_credencial (tenant_id, login, senha_hash, versao_senha, versao_pepper)
         values ($1, $2, $3, 1, 1) returning id`,
        [A.tenantId, 'mx_compat_am2808', '$argon2id$v=19$m=65536,t=3,p=1$c2FsdA$aGFzaA'],
      );
      const credId = ins.rows[0]!.id;

      // autenticar_compat_login sem contexto de tenant (login case-insensitive com espaços)
      const authOk = await comoPapel<{ credencial_id: string; tenant_id: string; login: string; versao_senha: number }>(
        admin,
        'macuxi_app',
        'select credencial_id, tenant_id, login, versao_senha from integracao.autenticar_compat_login($1)',
        ['  MX_COMPAT_AM2808  '],
        undefined,
      );
      expect(authOk.rows).toHaveLength(1);
      expect(authOk.rows[0]).toMatchObject({ credencial_id: credId, tenant_id: A.tenantId, login: 'mx_compat_am2808', versao_senha: 1 });

      // macuxi_leitura NÃO pode ler compat_credencial nem executar autenticar_compat_login
      const errLeituraCred = await erroNoSavepoint(admin, 'select * from integracao.compat_credencial');
      expect(errLeituraCred).toBeNull(); // admin lê
      await expect(leitura('select * from integracao.compat_credencial')).rejects.toMatchObject({ code: '42501' });
      await expect(leitura('select * from integracao.compat_staging')).rejects.toMatchObject({ code: '42501' });

      // RLS cross-tenant: tenant B vê 0 linhas
      const crossB = await app('select id from integracao.compat_credencial', [], B.tenantId);
      expect(crossB.rows).toEqual([]);

      // Se modo voltar a hub_proprio, autenticar_compat_login devolve 0 linhas
      await app('update integracao.empresa_modo set modo = $2 where tenant_id = $1', [A.tenantId, 'hub_proprio']);
      const authInativo = await comoPapel(admin, 'macuxi_app', 'select * from integracao.autenticar_compat_login($1)', ['mx_compat_am2808'], undefined);
      expect(authInativo.rows).toEqual([]);

      // Ao revogar a credencial, gatilho limpa senha_hash automaticamente
      await app('update integracao.compat_credencial set ativo = false, revogada_em = now() where id = $1', [credId]);
      const rev = await app<{ senha_hash: string | null }>('select senha_hash from integracao.compat_credencial where id = $1', [credId]);
      expect(rev.rows[0]!.senha_hash).toBeNull();
    });
  });

  it('RN-INT-39/40: telemetria, sequência, mapas BIGINT <-> UUID e staging com isolamento RLS entre tenants', async () => {
    await emTransacao(admin, null, async () => {
      await admin.query('delete from integracao.compat_endpoint_metrica where tenant_id = any($1::uuid[])', [[A.tenantId, B.tenantId]]);
      await admin.query('delete from integracao.compat_sequencia where tenant_id = any($1::uuid[])', [[A.tenantId, B.tenantId]]);
      await admin.query('delete from integracao.compat_pedido_mapa where tenant_id = any($1::uuid[])', [[A.tenantId, B.tenantId]]);
      await admin.query('delete from integracao.compat_cliente_mapa where tenant_id = any($1::uuid[])', [[A.tenantId, B.tenantId]]);
      await admin.query('delete from integracao.compat_staging where tenant_id = any($1::uuid[])', [[A.tenantId, B.tenantId]]);
      await app(
        `insert into integracao.compat_endpoint_metrica (tenant_id, endpoint, modo_tratamento, direcao, total_chamadas, total_registros, ultimo_lote_registros)
         values ($1, 'Produtos', 'ativo', 'entrada', 3, 14280, 500)`,
        [A.tenantId],
      );
      await app(`insert into integracao.compat_sequencia (tenant_id, tipo, ultimo_numero) values ($1, 'pedido', 100001)`, [A.tenantId]);
      await app(
        `insert into integracao.compat_pedido_mapa (tenant_id, id_pedido, pedido_uuid) values ($1, 100001, $2)`,
        [A.tenantId, '11111111-1111-4111-8111-111111111111'],
      );
      await app(
        `insert into integracao.compat_cliente_mapa (tenant_id, id_cliente, pre_cadastro_uuid) values ($1, 5001, $2)`,
        [A.tenantId, '22222222-2222-4222-8222-222222222222'],
      );
      await app(
        `insert into integracao.compat_staging (tenant_id, tipo_origem, chave_origem, chave_pai, dados, hash_dados)
         values ($1, 'praca', '10', '2', '{"NUMREGIAO":2}'::jsonb, $2)`,
        [A.tenantId, 'a'.repeat(64)],
      );

      // macuxi_leitura enxerga telemetria/mapas/sequência apenas do tenant A
      expect((await leitura('select endpoint from integracao.compat_endpoint_metrica')).rows).toEqual([{ endpoint: 'Produtos' }]);
      expect((await leitura('select ultimo_numero from integracao.compat_sequencia')).rows).toHaveLength(1);
      expect((await leitura('select id_pedido from integracao.compat_pedido_mapa')).rows).toHaveLength(1);
      expect((await leitura('select id_cliente from integracao.compat_cliente_mapa')).rows).toHaveLength(1);
      expect((await leitura('select endpoint from integracao.compat_endpoint_metrica', [], B.tenantId)).rows).toEqual([]);

      // Tenant B pode usar o mesmo id_pedido = 100001 sem colisão
      await app(
        `insert into integracao.compat_pedido_mapa (tenant_id, id_pedido, pedido_uuid) values ($1, 100001, $2)`,
        [B.tenantId, '33333333-3333-4333-8333-333333333333'],
        B.tenantId,
      );
      expect((await app('select id_pedido from integracao.compat_pedido_mapa', [], A.tenantId)).rows).toHaveLength(1);
      expect((await app('select id_pedido from integracao.compat_pedido_mapa', [], B.tenantId)).rows).toHaveLength(1);
    });
  });

  it('up sobre 0129, down volta exatamente ao catálogo da 0129 e up de novo é idêntico', async () => {
    const efemero = await criarBancoDeTeste({ migrar: false });
    bancos.push(efemero);
    await comAdmin(efemero.nome, async (c) => {
      await migrarUp(c, { ate: anterior.versao });
      const antes = await retratoDoCatalogo(c);
      await migrarUp(c, { ate: mig.versao });
      const depois1 = await retratoDoCatalogo(c);
      await migrarDown(c, { passos: 1 });
      const voltou = await retratoDoCatalogo(c);
      expect(voltou).toEqual(antes);
      // idempotência do down
      await c.query(mig.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await migrarUp(c, { ate: mig.versao });
      const depois2 = await retratoDoCatalogo(c);
      expect(depois2).toEqual(depois1);
    });
  });
});
