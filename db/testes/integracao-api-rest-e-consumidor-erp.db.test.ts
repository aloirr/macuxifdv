/**
 * 0123 — T-0227 Fase 1C (ADR 0089, RN-INT-24 a RN-INT-33): API REST própria do FDV e consumidor nativo do Macuxi ERP.
 * O que o BANCO garante:
 * - 5 tabelas novas no schema integracao (empresa_modo, idempotencia_api, conexao_erp_rest, erp_cursor, webhook_recebido)
 *   com Regra 5, RLS ligado e forçado, isolamento_tenant, manutencao e fora do sync;
 * - integracao.credencial ganha escopos text[] NOT NULL DEFAULT ARRAY['integracao.v1']::text[] (RN-INT-26) e nome text,
 *   preservando 100% as chaves existentes e sem alterar autenticacao legada;
 * - integracao.empresa_modo: CHECK modo IN ('hub_proprio', 'em_virada_validacao', 'consumidor_erp_rest') e único vivo por tenant;
 * - integracao.idempotencia_api: formato de Idempotency-Key (RN-INT-25), único vivo por (tenant, conector, chave), FK composta
 *   e macuxi_leitura sem SELECT em chave/hash_corpo/resposta_json;
 * - integracao.conexao_erp_rest: URL https, cadencia_delta_min >= 15 (RN-INT-32), único ativo por tenant, gatilho zerando todas
 *   as cifras ao marcar ativo = false ou deleted_at (RN-INT-28), e SEM acesso do macuxi_leitura (TABELAS_SEM_LEITURA);
 * - integracao.erp_cursor: 14 recursos ADR 0027, único vivo por (tenant, recurso) e FK composta opcional para conexao_erp_rest;
 * - integracao.webhook_recebido: idempotência UNIQUE (tenant_id, webhook_id), status fechado e macuxi_leitura sem payload;
 * - integracao.registro_atual: índice delta registro_atual_delta_ix (tenant_id, entidade, updated_at, id);
 * - up sobre 0122, down volta exatamente ao catálogo da 0122 (idempotente) e up de novo gera catálogo idêntico.
 */
import { getTableConfig } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as nuvemIntegracao from '../../modules/integracao/db/nuvem';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { TABELAS_FORA_DO_SYNC, TABELAS_SEM_LEITURA } from '../src/excecoes';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, erroDe, erroNoSavepoint, retratoDoCatalogo } from './util';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const migracoes = lerMigracoes();
const mig = migracoes.find((m) => m.nome === 'integracao_api_rest_e_consumidor_erp')!;
const anterior = migracoes[migracoes.indexOf(mig) - 1]!;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(mig.up);
const umaLinha = up.replace(/\s+/g, ' ');
const down = semComentarios(mig.down);

const TABELAS_NOVAS = [
  'integracao.empresa_modo',
  'integracao.idempotencia_api',
  'integracao.conexao_erp_rest',
  'integracao.erp_cursor',
  'integracao.webhook_recebido',
] as const;

const lista = (trecho: string) => [...trecho.matchAll(/'([A-Za-z0-9_-]+)'/g)].map((x) => x[1]!);
const valoresDoCheck = (nome: string, coluna: string) =>
  lista(new RegExp(`constraint ${nome} check \\((?:${coluna} is null or )?${coluna} in \\(([^)]*)\\)\\)`).exec(umaLinha)?.[1] ?? '');

const IV = Buffer.alloc(12, 0x11);
const TAG = Buffer.alloc(16, 0x22);
const CIFRA = Buffer.from('segredo-cifrado-teste-0123');

describe('0123 API REST do FDV e consumidor Macuxi ERP (estático)', () => {
  it('número 0123 logo após 0122', () => {
    expect(mig.versao).toBe('0123');
    expect(anterior.versao).toBe('0122');
  });

  it('cria as 5 tabelas com campos comuns, RLS forçado, isolamento_tenant, manutencao, fora do sync e down completo', () => {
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
    expect(TABELAS_SEM_LEITURA as readonly string[]).toContain('integracao.conexao_erp_rest');
    expect(up).not.toMatch(/on integracao\.conexao_erp_rest (for select )?to [a-z_, ]*macuxi_leitura/);
    expect(up).not.toMatch(/to [a-z_, ]*(macuxi_worker|macuxi_portal)/);
    expect(umaLinha).toContain('create index if not exists registro_atual_delta_ix on integracao.registro_atual (tenant_id, entidade, updated_at, id);');
    expect(down).toContain('drop index if exists integracao.registro_atual_delta_ix;');
  });

  it('espelho Drizzle alinhado com a 0123 (credencial.escopos/nome + CHECKs literais x constantes Drizzle)', () => {
    const colsCred = getTableConfig(nuvemIntegracao.credencial).columns;
    expect(colsCred.find((c) => c.name === 'escopos')?.notNull).toBe(true);
    expect(colsCred.find((c) => c.name === 'nome')?.notNull).toBe(false);
    expect(valoresDoCheck('empresa_modo_valido', 'modo')).toEqual(['hub_proprio', 'em_virada_validacao', 'consumidor_erp_rest']);
    expect(valoresDoCheck('idempotencia_api_metodo_valido', 'metodo')).toEqual([...nuvemIntegracao.METODOS_IDEMPOTENCIA_API]);
    expect(valoresDoCheck('erp_cursor_recurso_valido', 'recurso')).toEqual([...nuvemIntegracao.RECURSOS_ERP_REST]);
    expect(valoresDoCheck('webhook_recebido_status_valido', 'status')).toEqual([...nuvemIntegracao.ESTADOS_WEBHOOK_RECEBIDO]);
    expect(nuvemIntegracao.empresaModo.modo.enumValues).toEqual([...nuvemIntegracao.MODOS_INTEGRACAO_EMPRESA]);
    expect(nuvemIntegracao.idempotenciaApi.metodo.enumValues).toEqual([...nuvemIntegracao.METODOS_IDEMPOTENCIA_API]);
    expect(nuvemIntegracao.erpCursor.recurso.enumValues).toEqual([...nuvemIntegracao.RECURSOS_ERP_REST]);
    expect(nuvemIntegracao.webhookRecebido.status.enumValues).toEqual([...nuvemIntegracao.ESTADOS_WEBHOOK_RECEBIDO]);
  });
});

describe.skipIf(semBanco())('0123 API REST do FDV e consumidor Macuxi ERP (banco, fixture dois-tenants)', () => {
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

  it('credencial existente recebe escopos = ["integracao.v1"] por default e aceita nome opcional (RN-INT-26)', async () => {
    const r = await admin.query<{ escopos: string[]; nome: string | null }>(
      'select escopos, nome from integracao.credencial where id = $1',
      [A.integracao.credencial],
    );
    expect(r.rows[0]).toEqual({ escopos: ['integracao.v1'], nome: null });

    await emTransacao(admin, null, async () => {
      await app('update integracao.credencial set escopos = $2, nome = $3 where id = $1', [
        A.integracao.credencial,
        ['produtos:ler', 'produtos:escrever', 'pedidos:ler'],
        'WinThor Principal',
      ]);
      const atualizado = await app<{ escopos: string[]; nome: string | null }>(
        'select escopos, nome from integracao.credencial where id = $1',
        [A.integracao.credencial],
      );
      expect(atualizado.rows[0]).toEqual({ escopos: ['produtos:ler', 'produtos:escrever', 'pedidos:ler'], nome: 'WinThor Principal' });

      // escopos vazio ou repetido -> 23514
      const eVazio = await erroNoSavepoint(admin, 'update integracao.credencial set escopos = $2 where id = $1', [A.integracao.credencial, []]);
      expect(eVazio?.code).toBe('23514');
      const eRep = await erroNoSavepoint(admin, 'update integracao.credencial set escopos = $2 where id = $1', [
        A.integracao.credencial,
        ['produtos:ler', 'produtos:ler'],
      ]);
      expect(eRep?.code).toBe('23514');
    });
  });

  it('empresa_modo: CHECK de modo e único vivo por tenant (RN-INT-24)', async () => {
    await emTransacao(admin, null, async () => {
      // tenant A já tem linha viva na fixture -> segunda linha viva falha com 23505
      const dup = await erroNoSavepoint(admin, 'insert into integracao.empresa_modo (tenant_id, modo) values ($1, $2)', [
        A.tenantId,
        'consumidor_erp_rest',
      ]);
      expect(dup?.code).toBe('23505');

      // modo fora da lista -> 23514
      const invalido = await erroNoSavepoint(admin, 'update integracao.empresa_modo set modo = $2 where tenant_id = $1', [
        A.tenantId,
        'modo_inexistente',
      ]);
      expect(invalido?.code).toBe('23514');

      // transição válida para em_virada_validacao e consumidor_erp_rest
      await app('update integracao.empresa_modo set modo = $2, motivo = $3 where tenant_id = $1', [
        A.tenantId,
        'em_virada_validacao',
        'Início da validação piloto',
      ]);
      const lido = await app<{ modo: string }>('select modo from integracao.empresa_modo where tenant_id = $1', [A.tenantId]);
      expect(lido.rows[0]?.modo).toBe('em_virada_validacao');
    });
  });

  it('conexao_erp_rest: cadencia_delta_min >= 15 (RN-INT-32), cifra tudo-ou-nada, gatilho ao desativar/deletar (RN-INT-28), sem DELETE app e sem macuxi_leitura', async () => {
    const CIFRAS_ZERADAS = {
      chave_api_cifrada: null,
      chave_api_iv: null,
      chave_api_tag: null,
      chave_versao: null,
      webhook_segredo_cifrado: null,
      webhook_segredo_iv: null,
      webhook_segredo_tag: null,
      webhook_segredo_anterior_cifrado: null,
      webhook_segredo_anterior_iv: null,
      webhook_segredo_anterior_tag: null,
      webhook_segredo_anterior_expira_em: null,
      webhook_chave_versao: null,
    };

    await emTransacao(admin, null, async () => {
      const idA = (await app<{ id: string }>('select id from integracao.conexao_erp_rest limit 1')).rows[0]!.id;

      // cadência < 15 -> 23514
      const eCad = await erroNoSavepoint(admin, 'update integracao.conexao_erp_rest set cadencia_delta_min = 10 where id = $1', [idA]);
      expect(eCad?.code).toBe('23514');

      // url http (não https) -> 23514
      const eHttp = await erroNoSavepoint(admin, "update integracao.conexao_erp_rest set url_base = 'http://erp.exemplo.com' where id = $1", [idA]);
      expect(eHttp?.code).toBe('23514');

      // cifra parcial (tudo-ou-nada AES-GCM) -> 23514
      const eChaveSemIvTag = await erroNoSavepoint(
        admin,
        'update integracao.conexao_erp_rest set chave_api_iv = null, chave_api_tag = null where id = $1',
        [idA],
      );
      expect(eChaveSemIvTag?.code).toBe('23514');
      const eChaveSemVersao = await erroNoSavepoint(
        admin,
        'update integracao.conexao_erp_rest set chave_versao = null where id = $1',
        [idA],
      );
      expect(eChaveSemVersao?.code).toBe('23514');
      const eWhSemIvTag = await erroNoSavepoint(
        admin,
        'update integracao.conexao_erp_rest set webhook_segredo_iv = null, webhook_segredo_tag = null where id = $1',
        [idA],
      );
      expect(eWhSemIvTag?.code).toBe('23514');
      const eWhSemVersao = await erroNoSavepoint(
        admin,
        'update integracao.conexao_erp_rest set webhook_chave_versao = null where id = $1',
        [idA],
      );
      expect(eWhSemVersao?.code).toBe('23514');
      const eWhAntSemExpira = await erroNoSavepoint(
        admin,
        `update integracao.conexao_erp_rest
            set webhook_segredo_anterior_cifrado = $2,
                webhook_segredo_anterior_iv = $3,
                webhook_segredo_anterior_tag = $4,
                webhook_segredo_anterior_expira_em = null
          where id = $1`,
        [idA, CIFRA, IV, TAG],
      );
      expect(eWhAntSemExpira?.code).toBe('23514');

      // grava segredo anterior de rotação, depois desativa (ativo = false) -> gatilho zera TODAS as cifras na mesma transação
      await app(
        `update integracao.conexao_erp_rest
            set webhook_segredo_anterior_cifrado = $2,
                webhook_segredo_anterior_iv = $3,
                webhook_segredo_anterior_tag = $4,
                webhook_segredo_anterior_expira_em = now() + interval '24 hours'
          where id = $1`,
        [idA, CIFRA, IV, TAG],
      );
      await app('update integracao.conexao_erp_rest set ativo = false where id = $1', [idA]);
      const zerada = await app<Record<string, unknown>>(
        `select ativo, chave_api_cifrada, chave_api_iv, chave_api_tag, chave_versao,
                webhook_segredo_cifrado, webhook_segredo_iv, webhook_segredo_tag,
                webhook_segredo_anterior_cifrado, webhook_segredo_anterior_iv, webhook_segredo_anterior_tag,
                webhook_segredo_anterior_expira_em, webhook_chave_versao
           from integracao.conexao_erp_rest where id = $1`,
        [idA],
      );
      expect(zerada.rows[0]).toEqual({ ativo: false, ...CIFRAS_ZERADAS });

      // macuxi_app não tem DELETE em conexao_erp_rest (42501)
      const eDel = await erroDe(app('delete from integracao.conexao_erp_rest where id = $1', [idA]));
      expect(eDel?.code).toBe('42501');

      // macuxi_leitura não tem acesso à conexao_erp_rest (42501)
      const eLeit = await erroDe(leitura('select id from integracao.conexao_erp_rest'));
      expect(eLeit?.code).toBe('42501');
    });

    // caminho deleted_at = now() mantendo ativo = true -> gatilho zera TODAS as cifras na mesma transação
    await emTransacao(admin, null, async () => {
      const idA = (await app<{ id: string }>('select id from integracao.conexao_erp_rest limit 1')).rows[0]!.id;
      await app(
        `update integracao.conexao_erp_rest
            set webhook_segredo_anterior_cifrado = $2,
                webhook_segredo_anterior_iv = $3,
                webhook_segredo_anterior_tag = $4,
                webhook_segredo_anterior_expira_em = now() + interval '24 hours'
          where id = $1`,
        [idA, CIFRA, IV, TAG],
      );
      await app('update integracao.conexao_erp_rest set deleted_at = now() where id = $1', [idA]);
      const apagada = await app<Record<string, unknown>>(
        `select ativo, deleted_at is not null as deletada,
                chave_api_cifrada, chave_api_iv, chave_api_tag, chave_versao,
                webhook_segredo_cifrado, webhook_segredo_iv, webhook_segredo_tag,
                webhook_segredo_anterior_cifrado, webhook_segredo_anterior_iv, webhook_segredo_anterior_tag,
                webhook_segredo_anterior_expira_em, webhook_chave_versao
           from integracao.conexao_erp_rest where id = $1`,
        [idA],
      );
      expect(apagada.rows[0]).toEqual({ ativo: true, deletada: true, ...CIFRAS_ZERADAS });
    });
  });

  it('idempotencia_api e webhook_recebido: unicidade, RLS e macuxi_leitura sem colunas sensíveis/payload', async () => {
    await emTransacao(admin, null, async () => {
      // chave fora do padrão (curta) -> 23514
      const eCurta = await erroNoSavepoint(
        admin,
        `insert into integracao.idempotencia_api (tenant_id, conector_id, chave, metodo, caminho, hash_corpo, status_http)
         values ($1, $2, 'curta', 'POST', '/v1/produtos', $3, 201)`,
        [A.tenantId, A.integracao.conector, 'f'.repeat(64)],
      );
      expect(eCurta?.code).toBe('23514');

      // webhook_id repetido no mesmo tenant -> 23505
      const eWhDup = await erroNoSavepoint(
        admin,
        `insert into integracao.webhook_recebido (tenant_id, webhook_id, evento_nome, status)
         values ($1, 'wh_alfa_0001', 'cadastros.produto.alterado@v1', 'recebido')`,
        [A.tenantId],
      );
      expect(eWhDup?.code).toBe('23505');

      // macuxi_leitura lê metadados mas não lê chave/hash_corpo nem payload (42501)
      const lIdem = await leitura<{ metodo: string }>('select metodo from integracao.idempotencia_api');
      expect(lIdem.rows.length).toBeGreaterThan(0);
      expect((await erroDe(leitura('select chave from integracao.idempotencia_api')))?.code).toBe('42501');
      expect((await erroDe(leitura('select hash_corpo from integracao.idempotencia_api')))?.code).toBe('42501');
      expect((await erroDe(leitura('select payload from integracao.webhook_recebido')))?.code).toBe('42501');

      // RLS: tenant A não vê linhas do tenant B
      expect((await app('select id from integracao.empresa_modo where tenant_id = $1', [B.tenantId])).rowCount).toBe(0);
      expect((await app('select id from integracao.erp_cursor where tenant_id = $1', [B.tenantId])).rowCount).toBe(0);
      expect((await app('select id from integracao.webhook_recebido where tenant_id = $1', [B.tenantId])).rowCount).toBe(0);
    });
  });

  it('registro_atual_delta_ix existe em integracao.registro_atual (tenant_id, entidade, updated_at, id)', async () => {
    const r = await admin.query<{ indexdef: string }>(
      `select indexdef from pg_indexes
        where schemaname = 'integracao' and tablename = 'registro_atual' and indexname = 'registro_atual_delta_ix'`,
    );
    expect(r.rowCount).toBe(1);
    expect(r.rows[0]!.indexdef).toContain('(tenant_id, entidade, updated_at, id)');
  });

  it('up sobre 0122 -> down da 0123 volta exatamente ao catálogo da 0122 -> up de novo idêntico', async () => {
    const b = await criarBancoDeTeste({ migrar: false });
    bancos.push(b);
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: anterior.versao });
      const antes = await retratoDoCatalogo(c);

      const subiu = await migrarUp(c, { ate: mig.versao });
      expect(subiu.aplicadas).toEqual([`${mig.versao}_${mig.nome}`]);
      const com0123 = await retratoDoCatalogo(c);
      expect(com0123).not.toEqual(antes);

      const desceu = await migrarDown(c, { passos: 1 });
      expect(desceu.aplicadas).toEqual([`${mig.versao}_${mig.nome}`]);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      // idempotência do down
      await c.query(mig.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);

      const subiuDeNovo = await migrarUp(c, { ate: mig.versao });
      expect(subiuDeNovo.aplicadas).toEqual([`${mig.versao}_${mig.nome}`]);
      expect(await retratoDoCatalogo(c)).toEqual(com0123);
    });
  });
});
