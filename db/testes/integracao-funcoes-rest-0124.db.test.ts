/**
 * 0124 — T-0227 Fase 2A (ADR 0089 §3.3.2, §4.2, RN-INT-25, RN-INT-26, RN-INT-30):
 * O que o BANCO garante:
 * - `integracao.autenticar_chave(p_hash text)`: preserva a assinatura de entrada e as 18 colunas legadas, devolve
 *   `escopos text[]` e `nome text`, nunca expõe `hash_chave` nem `chave_cifrada`/`chave_nonce`/`versao_cifra`,
 *   `search_path = pg_catalog, integracao, pg_temp`, EXECUTE apenas para `macuxi_app` (nunca PUBLIC/worker/leitura/portal);
 * - `integracao.autenticar_webhook_erp(p_tenant_codigo text)`: SECURITY DEFINER com `search_path = pg_catalog, pg_temp`,
 *   EXECUTE apenas para `macuxi_app`, resolve `tenant_codigo` (case-insensitive, btrim) sem RLS prévio, exige tenant ativo,
 *   modo em `('em_virada_validacao', 'consumidor_erp_rest')`, conexão ativa com `webhook_ativo = true` e segredo cifrado;
 *   devolve segredos cifrados atual e anterior (rotação 24 h), versão e `pausado_em`, nunca expondo `chave_api_*`;
 * - `integracao.expurgar_retencao(p_agora, p_limite)`: preserva assinatura, `search_path` e EXECUTE só para `macuxi_worker`;
 *   apaga `integracao.idempotencia_api` vencidas (`expira_em < p_agora`) e anula `integracao.webhook_recebido.payload` de
 *   webhooks finalizados (`concluido`/`falhou`) há > 30 dias mantendo a linha para deduplicação e preservando pendentes;
 * - Fonte única em `modules/integracao/db/nuvem.ts`: `MODOS_INTEGRACAO_EMPRESA` e `RECURSOS_ERP_REST` vêm direto de
 *   `@macuxi/platform-sdk` (sem duplicação);
 * - `down.sql` 100% reversível e idempotente, devolvendo exatamente o catálogo da `0123`.
 */
import { ESCOPO_LEGADO_CONECTOR, MODOS_INTEGRACAO_EMPRESA, RECURSOS_ALINHADOS_ADR_0027 } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as nuvemIntegracao from '../../modules/integracao/db/nuvem';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { comoPapel, emTransacao, erroDe, retratoDoCatalogo } from './util';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const IA = A.integracao;
const migracoes = lerMigracoes();
const mig = migracoes.find((m) => m.nome === 'integracao_funcoes_rest_e_webhook')!;
const anterior = migracoes[migracoes.indexOf(mig) - 1]!;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(mig.up);
const down = semComentarios(mig.down);

const IV_ANT = Buffer.alloc(12, 0xe1);
const TAG_ANT = Buffer.alloc(16, 0xe2);
const CIFRA_ANT = Buffer.from('segredo-webhook-anterior-0124');

describe('0124 funções REST, receptor webhook ERP e expurgo (estático)', () => {
  it('número 0124 logo após 0123, SECURITY DEFINER com pg_temp por último e grants estritos', () => {
    expect(mig.versao).toBe('0124');
    expect(anterior.versao).toBe('0123');

    expect(up).toContain('create function integracao.autenticar_chave(p_hash text)');
    expect(up).toContain('escopos text[], nome text');
    expect(up).toContain('revoke all on function integracao.autenticar_chave(text) from public;');
    expect(up).toContain('grant execute on function integracao.autenticar_chave(text) to macuxi_app;');

    expect(up).toContain('create function integracao.autenticar_webhook_erp(p_tenant_codigo text)');
    expect(up).toMatch(/create function integracao\.autenticar_webhook_erp\(p_tenant_codigo text\)[\s\S]*?language sql stable security definer\s+set search_path = pg_catalog, pg_temp/);
    expect(up).toContain('revoke all on function integracao.autenticar_webhook_erp(text) from public;');
    expect(up).toContain('grant execute on function integracao.autenticar_webhook_erp(text) to macuxi_app;');

    expect(up).toContain('create or replace function integracao.expurgar_retencao(p_agora timestamptz default now(), p_limite integer default 5000)');
    expect(up).not.toMatch(/grant [^;]+ to macuxi_(worker|leitura|portal);/i);

    expect(down).toContain('drop function if exists integracao.autenticar_webhook_erp(text);');
    expect(down).toContain('drop function if exists integracao.autenticar_chave(text);');
    expect(down).toContain('create or replace function integracao.expurgar_retencao(p_agora timestamptz default now(), p_limite integer default 5000)');
  });

  it('fonte única em modules/integracao/db/nuvem.ts (importado de @macuxi/platform-sdk sem lista espelhada)', () => {
    expect(nuvemIntegracao.MODOS_INTEGRACAO_EMPRESA).toBe(MODOS_INTEGRACAO_EMPRESA);
    expect(nuvemIntegracao.RECURSOS_ERP_REST).toBe(RECURSOS_ALINHADOS_ADR_0027);
    expect(nuvemIntegracao.ESCOPO_CHAVE_PADRAO).toBe(ESCOPO_LEGADO_CONECTOR);
  });
});

describe.skipIf(semBanco())('0124 funções REST, receptor webhook ERP e expurgo (banco, fixture dois-tenants)', () => {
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

  const como = <T extends pg.QueryResultRow = Record<string, unknown>>(
    papel: 'macuxi_app' | 'macuxi_worker' | 'macuxi_leitura' | 'macuxi_portal',
    sql: string,
    p: unknown[] = [],
    tenant?: string,
  ) => comoPapel<T>(admin, papel, sql, p, tenant);

  const contagens = (rows: { item: string; quantidade: string }[]) =>
    Object.fromEntries(rows.map((r) => [r.item, Number(r.quantidade)]));

  describe('1. integracao.autenticar_chave(p_hash text)', () => {
    it('devolve escopos (default legado e granulares) e nome opcional, preservando colunas legadas e sem expor hash/cifra', async () => {
      await emTransacao(admin, null, async () => {
        const antes = await como('macuxi_app', 'select * from integracao.autenticar_chave($1)', [IA.chave.hash], '');
        expect(antes.rowCount).toBe(1);
        const linhaAntes = antes.rows[0]!;
        expect(linhaAntes).toMatchObject({
          credencial_id: IA.credencial,
          tenant_id: A.tenantId,
          conector_id: IA.conector,
          prefixo: IA.chave.prefixo,
          escopo: 'integracao.v1',
          papel: 'atual',
          conector_identificador: IA.identificador,
          conector_ativo: true,
          recebe_pedidos: true,
          escopos: ['integracao.v1'],
          nome: null,
        });
        for (const proibido of ['hash_chave', 'chave_cifrada', 'chave_nonce', 'versao_cifra']) {
          expect(Object.keys(linhaAntes)).not.toContain(proibido);
        }

        // atualiza escopos granulares e nome -> autenticar_chave devolve na hora
        await como(
          'macuxi_app',
          'update integracao.credencial set escopos = $2, nome = $3 where id = $1',
          [IA.credencial, ['produtos:ler', 'produtos:escrever', 'pedidos:ler'], 'ERP REST Principal'],
          A.tenantId,
        );
        const depois = await como<{ escopos: string[]; nome: string | null }>(
          'macuxi_app',
          'select escopos, nome from integracao.autenticar_chave($1)',
          [IA.chave.hash],
          '',
        );
        expect(depois.rows).toEqual([{ escopos: ['produtos:ler', 'produtos:escrever', 'pedidos:ler'], nome: 'ERP REST Principal' }]);

        // apenas macuxi_app executa (worker, leitura e portal -> 42501)
        for (const papel of ['macuxi_worker', 'macuxi_leitura', 'macuxi_portal'] as const) {
          const e = await erroDe(como(papel, 'select * from integracao.autenticar_chave($1)', [IA.chave.hash]));
          expect(e?.code, papel).toBe('42501');
        }
      });
    });
  });

  describe('2. integracao.autenticar_webhook_erp(p_tenant_codigo text)', () => {
    it('bloqueia em hub_proprio (0 linhas) e libera em em_virada_validacao e consumidor_erp_rest com segredos atual e anterior, sem chave_api_*', async () => {
      await emTransacao(admin, null, async () => {
        // tenant A na fixture começa em hub_proprio -> 0 linhas (sem RLS prévio)
        expect((await como('macuxi_app', 'select * from integracao.autenticar_webhook_erp($1)', [A.codigo], '')).rowCount).toBe(0);

        // em_virada_validacao -> libera com resolução case-insensitive e btrim
        await admin.query("update integracao.empresa_modo set modo = 'em_virada_validacao' where tenant_id = $1", [A.tenantId]);
        const emVirada = await como('macuxi_app', 'select * from integracao.autenticar_webhook_erp($1)', [`  ${A.codigo.toUpperCase()}  `], '');
        expect(emVirada.rowCount).toBe(1);
        const row = emVirada.rows[0]!;
        expect(row).toMatchObject({
          tenant_id: A.tenantId,
          modo: 'em_virada_validacao',
          pausado_em: null,
          webhook_chave_versao: 1,
          webhook_segredo_anterior_cifrado: null,
          webhook_segredo_anterior_iv: null,
          webhook_segredo_anterior_tag: null,
          webhook_segredo_anterior_expira_em: null,
        });
        expect(Buffer.isBuffer(row.webhook_segredo_cifrado)).toBe(true);
        expect((row.webhook_segredo_iv as Buffer).length).toBe(12);
        expect((row.webhook_segredo_tag as Buffer).length).toBe(16);

        // nunca expõe segredo da chave de API de saída nem URL/conector_id
        for (const proibido of ['chave_api_cifrada', 'chave_api_iv', 'chave_api_tag', 'chave_versao', 'chave_api_prefixo', 'url_base', 'conector_id']) {
          expect(Object.keys(row)).not.toContain(proibido);
        }

        // consumidor_erp_rest + rotação dupla (segredo anterior dentro de 24 h)
        await admin.query("update integracao.empresa_modo set modo = 'consumidor_erp_rest' where tenant_id = $1", [A.tenantId]);
        await admin.query(
          `update integracao.conexao_erp_rest
              set webhook_segredo_anterior_cifrado = $2,
                  webhook_segredo_anterior_iv = $3,
                  webhook_segredo_anterior_tag = $4,
                  webhook_segredo_anterior_expira_em = now() + interval '24 hours'
            where tenant_id = $1 and ativo and deleted_at is null`,
          [A.tenantId, CIFRA_ANT, IV_ANT, TAG_ANT],
        );
        const emProd = await como('macuxi_app', 'select * from integracao.autenticar_webhook_erp($1)', [A.codigo], '');
        expect(emProd.rowCount).toBe(1);
        expect(emProd.rows[0]!.modo).toBe('consumidor_erp_rest');
        expect(emProd.rows[0]!.webhook_segredo_anterior_cifrado).toEqual(CIFRA_ANT);
        expect(emProd.rows[0]!.webhook_segredo_anterior_iv).toEqual(IV_ANT);
        expect(emProd.rows[0]!.webhook_segredo_anterior_tag).toEqual(TAG_ANT);
        expect(emProd.rows[0]!.webhook_segredo_anterior_expira_em).toBeInstanceOf(Date);

        // rollback imediato para hub_proprio (RN-INT-33) -> para de retornar na hora
        await admin.query("update integracao.empresa_modo set modo = 'hub_proprio' where tenant_id = $1", [A.tenantId]);
        expect((await como('macuxi_app', 'select * from integracao.autenticar_webhook_erp($1)', [A.codigo], '')).rowCount).toBe(0);
      });
    });

    it('recusa (0 linhas) empresa inativa, sem empresa_modo, webhook_ativo=false, conexao inativa, sem segredo ou código inválido', async () => {
      await emTransacao(admin, null, async () => {
        // código desconhecido, vazio ou nulo -> 0 linhas
        for (const cod of ['inexistente-xyz', '', '   ', null]) {
          const r = await como('macuxi_app', 'select * from integracao.autenticar_webhook_erp($1)', [cod], '');
          expect(r.rowCount, String(cod)).toBe(0);
        }

        // tenant B tem webhook_ativo = false na fixture -> mesmo em consumidor_erp_rest retorna 0 linhas
        await admin.query("update integracao.empresa_modo set modo = 'consumidor_erp_rest' where tenant_id = $1", [B.tenantId]);
        expect((await como('macuxi_app', 'select * from integracao.autenticar_webhook_erp($1)', [B.codigo], '')).rowCount).toBe(0);

        // liga webhook_ativo em B -> passa a retornar
        await admin.query('update integracao.conexao_erp_rest set webhook_ativo = true where tenant_id = $1', [B.tenantId]);
        expect((await como('macuxi_app', 'select * from integracao.autenticar_webhook_erp($1)', [B.codigo], '')).rowCount).toBe(1);

        // tenant suspenso -> 0 linhas
        await admin.query("update plataforma.tenant set status = 'suspenso' where id = $1", [B.tenantId]);
        expect((await como('macuxi_app', 'select * from integracao.autenticar_webhook_erp($1)', [B.codigo], '')).rowCount).toBe(0);
        await admin.query("update plataforma.tenant set status = 'ativo' where id = $1", [B.tenantId]);

        // empresa_modo apagado (soft delete = equivale a hub_proprio) -> 0 linhas
        await admin.query('update integracao.empresa_modo set deleted_at = now() where tenant_id = $1', [B.tenantId]);
        expect((await como('macuxi_app', 'select * from integracao.autenticar_webhook_erp($1)', [B.codigo], '')).rowCount).toBe(0);
        await admin.query('update integracao.empresa_modo set deleted_at = null where tenant_id = $1', [B.tenantId]);

        // conexao desativada (gatilho zera cifras) -> 0 linhas
        await admin.query('update integracao.conexao_erp_rest set ativo = false where tenant_id = $1', [B.tenantId]);
        expect((await como('macuxi_app', 'select * from integracao.autenticar_webhook_erp($1)', [B.codigo], '')).rowCount).toBe(0);
      });
    });

    it('EXECUTE estrito: só macuxi_app executa; PUBLIC, worker, leitura e portal sem EXECUTE (42501)', async () => {
      await emTransacao(admin, null, async () => {
        for (const papel of ['macuxi_worker', 'macuxi_leitura', 'macuxi_portal'] as const) {
          const e = await erroDe(como(papel, 'select * from integracao.autenticar_webhook_erp($1)', [A.codigo]));
          expect(e?.code, papel).toBe('42501');
        }
      });

      const cat = await admin.query<{ prosecdef: boolean; proconfig: string[] | null; publico: boolean; app: boolean }>(
        `select p.prosecdef,
                p.proconfig,
                has_function_privilege('public', p.oid, 'EXECUTE') as publico,
                has_function_privilege('macuxi_app', p.oid, 'EXECUTE') as app
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'integracao' and p.proname = 'autenticar_webhook_erp'`,
      );
      expect(cat.rows).toEqual([
        { prosecdef: true, proconfig: ['search_path=pg_catalog, pg_temp'], publico: false, app: true },
      ]);
    });
  });

  describe('3. integracao.expurgar_retencao — idempotencia_api e webhook_recebido.payload', () => {
    it('apaga idempotencia_api vencidas (mantém vigentes) e anula webhook_recebido.payload finalizado > 30d (mantém linha, recentes e pendentes)', async () => {
      await emTransacao(admin, null, async () => {
        // traz dados legados da fixture para agora para isolar o teste
        await admin.query('update integracao.lote set recebido_em = now(), concluido_em = case when concluido_em is null then null else now() end');
        await admin.query("update integracao.sessao_carga set fechada_em = now() where situacao <> 'aberta'");

        // 1. idempotencia_api: 2 vencidas e 1 vigente (além das 2 vigentes da fixture)
        await admin.query(
          `insert into integracao.idempotencia_api (tenant_id, conector_id, chave, metodo, caminho, hash_corpo, status_http, resposta_json, expira_em)
           values
             ($1, $2, 'idem-0124-vencida-0001', 'POST', '/v1/produtos', $3, 201, '{"ok":true}'::jsonb, now() - interval '25 hours'),
             ($1, $2, 'idem-0124-vencida-0002', 'PUT',  '/v1/produtos/ext:1', $3, 200, '{"ok":true}'::jsonb, now() - interval '1 minute'),
             ($1, $2, 'idem-0124-vigente-0003', 'POST', '/v1/produtos', $3, 201, '{"ok":true}'::jsonb, now() + interval '12 hours')`,
          [A.tenantId, IA.conector, 'c'.repeat(64)],
        );

        // 2. webhook_recebido:
        //    - concluido > 30d com payload -> payload anulado, linha mantida
        //    - falhou > 30d com payload -> payload anulado, linha mantida
        //    - concluido < 30d com payload -> payload mantido
        //    - recebido > 30d com payload -> payload mantido (ainda na fila!)
        //    - processando > 30d com payload -> payload mantido (ainda em andamento!)
        await admin.query(
          `insert into integracao.webhook_recebido (tenant_id, webhook_id, evento_nome, status, payload, recebido_em, processado_em)
           values
             ($1, 'wh-0124-concluido-velho', 'cadastros.produto.alterado@v1', 'concluido',   '{"id":"1"}'::jsonb, now() - interval '40 days', now() - interval '35 days'),
             ($1, 'wh-0124-falhou-velho',    'cadastros.produto.alterado@v1', 'falhou',      '{"id":"2"}'::jsonb, now() - interval '40 days', null),
             ($1, 'wh-0124-concluido-novo',  'cadastros.produto.alterado@v1', 'concluido',   '{"id":"3"}'::jsonb, now() - interval '5 days',  now() - interval '5 days'),
             ($1, 'wh-0124-recebido-velho',  'cadastros.produto.alterado@v1', 'recebido',    '{"id":"4"}'::jsonb, now() - interval '45 days', null),
             ($1, 'wh-0124-proc-velho',      'cadastros.produto.alterado@v1', 'processando', '{"id":"5"}'::jsonb, now() - interval '45 days', null)`,
          [A.tenantId],
        );

        const res = await como<{ item: string; quantidade: string }>('macuxi_worker', 'select * from integracao.expurgar_retencao(now(), 1000)');
        const c = contagens(res.rows);
        expect(c['idempotencia_api']).toBe(2);
        expect(c['webhook_recebido.payload']).toBe(2);

        // confere idempotencia_api: vencidas apagadas, vigente (e fixture) preservadas
        const idems = await admin.query<{ chave: string }>(
          "select chave from integracao.idempotencia_api where chave like 'idem-0124-%' order by chave",
        );
        expect(idems.rows.map((x) => x.chave)).toEqual(['idem-0124-vigente-0003']);

        // confere webhook_recebido: todas as 5 linhas continuam existindo (deduplicação preservada)
        const whs = await admin.query<{ webhook_id: string; payload_nulo: boolean }>(
          "select webhook_id, payload is null as payload_nulo from integracao.webhook_recebido where webhook_id like 'wh-0124-%' order by webhook_id",
        );
        expect(whs.rows).toEqual([
          { webhook_id: 'wh-0124-concluido-novo', payload_nulo: false },
          { webhook_id: 'wh-0124-concluido-velho', payload_nulo: true },
          { webhook_id: 'wh-0124-falhou-velho', payload_nulo: true },
          { webhook_id: 'wh-0124-proc-velho', payload_nulo: false },
          { webhook_id: 'wh-0124-recebido-velho', payload_nulo: false },
        ]);

        // apenas macuxi_worker executa expurgar_retencao
        for (const papel of ['macuxi_app', 'macuxi_leitura', 'macuxi_portal'] as const) {
          const e = await erroDe(como(papel, 'select * from integracao.expurgar_retencao(now(), 10)'));
          expect(e?.code, papel).toBe('42501');
        }
      });
    });
  });

  describe('4. up/down/up (banco efêmero)', () => {
    it('up sobre 0123 -> down da 0124 volta exatamente ao catálogo da 0123 (idempotente) -> up de novo idêntico', async () => {
      const b = await criarBancoDeTeste({ migrar: false });
      bancos.push(b);
      await comAdmin(b.nome, async (c) => {
        await migrarUp(c, { ate: anterior.versao });
        const antes = await retratoDoCatalogo(c);
        const retornoAntes = await c.query<{ ret: string }>(
          "select pg_get_function_result('integracao.autenticar_chave(text)'::regprocedure) as ret",
        );
        expect(retornoAntes.rows[0]!.ret).not.toContain('escopos');

        const subiu = await migrarUp(c, { ate: mig.versao });
        expect(subiu.aplicadas).toEqual([`${mig.versao}_${mig.nome}`]);
        const com0124 = await retratoDoCatalogo(c);
        expect(com0124).toContain('fn integracao.autenticar_webhook_erp(p_tenant_codigo text)');
        const retornoCom0124 = await c.query<{ ret: string }>(
          "select pg_get_function_result('integracao.autenticar_chave(text)'::regprocedure) as ret",
        );
        expect(retornoCom0124.rows[0]!.ret).toContain('escopos text[], nome text');

        const desceu = await migrarDown(c, { passos: 1 });
        expect(desceu.aplicadas).toEqual([`${mig.versao}_${mig.nome}`]);
        expect(await retratoDoCatalogo(c)).toEqual(antes);
        const retornoDepoisDown = await c.query<{ ret: string }>(
          "select pg_get_function_result('integracao.autenticar_chave(text)'::regprocedure) as ret",
        );
        expect(retornoDepoisDown.rows[0]!.ret).toEqual(retornoAntes.rows[0]!.ret);

        // idempotência do down
        await c.query(mig.down);
        expect(await retratoDoCatalogo(c)).toEqual(antes);

        // sobe novamente -> catálogo idêntico ao primeiro up
        const subiuDeNovo = await migrarUp(c, { ate: mig.versao });
        expect(subiuDeNovo.aplicadas).toEqual([`${mig.versao}_${mig.nome}`]);
        expect(await retratoDoCatalogo(c)).toEqual(com0124);
      });
    });
  });
});
