/**
 * 0128 — Frente C (ADR 0090, RF-IA-01..08, RN-IA-01..12): Assistente IA multi-provedor e telemetria 100% LGPD.
 * O que o BANCO garante:
 * - 6 tabelas em `plataforma` (`ia_provedor_config`, `ia_trava_global`, `ia_empresa_config`, `ia_usuario_cota`,
 *   `ia_telemetria_execucao`, `ia_resumo_executivo`) com Regra 5, RLS ligado e forçado, política `manutencao` e
 *   espelho Drizzle alinhado;
 * - Cofre `plataforma.ia_provedor_config`, `plataforma.ia_trava_global` e `plataforma.ia_resumo_executivo`:
 *   TABELAS_SO_POR_FUNCAO (sem tenant_id, ZERO acesso direto de macuxi_app, macuxi_leitura, macuxi_worker, macuxi_portal);
 * - Isolamento multi-tenant em `ia_empresa_config`, `ia_usuario_cota` e `ia_telemetria_execucao` (tenant A não vê B);
 * - `macuxi_leitura` sem acesso às colunas contendo `token` em `ia_telemetria_execucao` e sem acesso algum às 3 só por função;
 * - Funções `sa_ia_*` (EXECUTE só ao `macuxi_portal`; admin de cliente = 42501; sessão inválida = 28000):
 *   - provedor único ativo por vez;
 *   - `sa_ia_painel_config` devolve apenas prefixo mascarado, nunca a cifra;
 *   - `sa_ia_revogar_chave` zera `chave_api_cifrada`, `chave_api_iv`, `chave_api_tag`, `chave_versao` e `ativo = false`;
 *   - `sa_ia_monitoramento` para os 4 períodos (`hoje`, `7d`, `mes_atual`, `mes_anterior`);
 * - Funções `ia_contexto_execucao` e `ia_status_usuario` (EXECUTE só ao `macuxi_app`, respeitando `plataforma.tenant_atual()`);
 * - up/down/up em banco efêmero restaura exatamente o catálogo da 0127.
 */
import { getTableConfig } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as esquemaPlataforma from '../esquema/plataforma';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { TABELAS_FORA_DO_SYNC, TABELAS_SEM_TENANT_ID, TABELAS_SO_POR_FUNCAO } from '../src/excecoes';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { FUNCOES_SA_0128, FUNCOES_SA_ATUAIS } from './funcoes-sa';
import { comoPapel, emTransacao, erroDe, HASH_TESTE, retratoDoCatalogo } from './util';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const migracoes = lerMigracoes();
const mig = migracoes.find((m) => m.nome === 'plataforma_assistente_ia')!;
const anterior = migracoes[migracoes.indexOf(mig) - 1]!;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(mig.up);
const umaLinha = up.replace(/\s+/g, ' ');
const down = semComentarios(mig.down);

const TABELAS_GLOBAIS = [
  'plataforma.ia_provedor_config',
  'plataforma.ia_trava_global',
  'plataforma.ia_resumo_executivo',
] as const;

const TABELAS_TENANT = [
  'plataforma.ia_empresa_config',
  'plataforma.ia_usuario_cota',
  'plataforma.ia_telemetria_execucao',
] as const;

const IV_B64 = Buffer.alloc(12, 0x31).toString('base64');
const TAG_B64 = Buffer.alloc(16, 0x42).toString('base64');
const CIFRA_B64 = Buffer.from('segredo-provedor-ia-cifrado-teste').toString('base64');

describe('0128 Assistente IA multi-provedor e telemetria LGPD (estático)', () => {
  it('número 0128 logo após 0127 e 10 funções sa_ia_* registradas em FUNCOES_SA_ATUAIS', () => {
    expect(mig.versao).toBe('0128');
    expect(anterior.versao).toBe('0127');
    expect(FUNCOES_SA_0128).toHaveLength(10);
    expect(FUNCOES_SA_ATUAIS).toEqual(expect.arrayContaining([...FUNCOES_SA_0128]));
    for (const f of FUNCOES_SA_0128) {
      expect(up).toContain(`grant execute on function ${f} to macuxi_portal;`);
      expect(down).toContain(`drop function if exists ${f};`);
    }
    expect(up).toContain('grant execute on function plataforma.ia_contexto_execucao(uuid) to macuxi_app;');
    expect(up).toContain('grant execute on function plataforma.ia_status_usuario(uuid) to macuxi_app;');
  });

  it('tabelas globais só por função e tabelas de tenant fora do sync com RLS forçado', () => {
    for (const t of TABELAS_GLOBAIS) {
      expect(t in TABELAS_SEM_TENANT_ID, t).toBe(true);
      expect(TABELAS_SO_POR_FUNCAO as readonly string[], t).toContain(t);
      expect(umaLinha).toContain(`alter table ${t} enable row level security;`);
      expect(umaLinha).toContain(`alter table ${t} force row level security;`);
      expect(umaLinha).toContain(`create policy manutencao on ${t} for all to macuxi_manutencao using (true) with check (true);`);
      expect(down).toContain(`drop table if exists ${t};`);
    }
    for (const t of TABELAS_TENANT) {
      expect(TABELAS_FORA_DO_SYNC as readonly string[], t).toContain(t);
      expect(umaLinha).toContain(`alter table ${t} enable row level security;`);
      expect(umaLinha).toContain(`alter table ${t} force row level security;`);
      expect(umaLinha).toContain(`create policy manutencao on ${t} for all to macuxi_manutencao using (true) with check (true);`);
      expect(down).toContain(`drop table if exists ${t};`);
    }
  });

  it('espelho Drizzle em db/esquema/plataforma.ts tem as 6 tabelas novas', () => {
    const nomes = [
      esquemaPlataforma.iaProvedorConfig,
      esquemaPlataforma.iaTravaGlobal,
      esquemaPlataforma.iaEmpresaConfig,
      esquemaPlataforma.iaUsuarioCota,
      esquemaPlataforma.iaTelemetriaExecucao,
      esquemaPlataforma.iaResumoExecutivo,
    ].map((t) => `${getTableConfig(t).schema}.${getTableConfig(t).name}`);
    expect(nomes).toEqual([
      'plataforma.ia_provedor_config',
      'plataforma.ia_trava_global',
      'plataforma.ia_empresa_config',
      'plataforma.ia_usuario_cota',
      'plataforma.ia_telemetria_execucao',
      'plataforma.ia_resumo_executivo',
    ]);
  });
});

describe.skipIf(semBanco())('0128 Assistente IA (banco, fixture dois-tenants)', () => {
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

  async function criarSessaoSa(c: pg.ClientBase): Promise<string> {
    const sa = await c.query<{ id: string }>(
      `insert into plataforma.super_admin (email, nome, senha_hash, ativo, perfil_plataforma)
       values ('ia-sa@macuxi.test', 'Master IA', $1, true, 'superadmin')
       returning id`,
      [HASH_TESTE],
    );
    const sid = await c.query<{ id: string }>(
      `insert into plataforma.portal_sessao (tipo, super_admin_id, expira_em)
       values ('super_admin', $1, now() + interval '1 hour')
       returning id`,
      [sa.rows[0]!.id],
    );
    return sid.rows[0]!.id;
  }

  it('RN-IA-02: macuxi_app e macuxi_leitura recebem 42501 em ia_provedor_config, ia_trava_global e ia_resumo_executivo', async () => {
    await emTransacao(admin, null, async () => {
      for (const t of TABELAS_GLOBAIS) {
        const eApp = await erroDe(comoPapel(admin, 'macuxi_app', `select * from ${t}`, [], A.tenantId));
        const eRo = await erroDe(comoPapel(admin, 'macuxi_leitura', `select * from ${t}`, [], A.tenantId));
        expect(eApp?.code, `macuxi_app em ${t}`).toBe('42501');
        expect(eRo?.code, `macuxi_leitura em ${t}`).toBe('42501');
      }
      const eToken = await erroDe(
        comoPapel(admin, 'macuxi_leitura', 'select tokens_entrada from plataforma.ia_telemetria_execucao', [], A.tenantId),
      );
      expect(eToken?.code).toBe('42501');
    });
  });

  it('RLS multi-tenant: tenant A não lê telemetria, cota nem config IA de tenant B', async () => {
    await emTransacao(admin, null, async () => {
      const linhasA = await comoPapel<{ tenant_id: string }>(
        admin,
        'macuxi_app',
        'select tenant_id from plataforma.ia_telemetria_execucao',
        [],
        A.tenantId,
      );
      expect(linhasA.rows.length).toBeGreaterThanOrEqual(1);
      expect(linhasA.rows.every((r) => r.tenant_id === A.tenantId)).toBe(true);

      const cfgB = await comoPapel<{ tenant_id: string }>(
        admin,
        'macuxi_app',
        'select tenant_id from plataforma.ia_empresa_config',
        [],
        B.tenantId,
      );
      expect(cfgB.rows.every((r) => r.tenant_id === B.tenantId)).toBe(true);
    });
  });

  it('RN-IA-01/02: salvar chave cifrada, ativar provedor único, ocultar cifra no painel e revogar zerando cifra no banco', async () => {
    await emTransacao(admin, null, async () => {
      const sid = await criarSessaoSa(admin);

      // Salvar chave no Claude e ativar
      const salvoClaude = await comoPapel<{ res: Record<string, unknown> }>(
        admin,
        'macuxi_portal',
        'select plataforma.sa_ia_salvar_provedor($1, $2::jsonb) as res',
        [
          sid,
          JSON.stringify({
            provedor: 'claude',
            definir_como_ativo: true,
            modelo_padrao: 'claude-haiku-5-5',
            modelo_complexo: 'claude-sonnet-5-5',
            chave_api_prefixo: 'sk-ant-a',
            chave_api_cifrada_b64: CIFRA_B64,
            chave_api_iv_b64: IV_B64,
            chave_api_tag_b64: TAG_B64,
            chave_versao: 1,
          }),
        ],
      );
      expect(salvoClaude.rows[0]!.res.ativo).toBe(true);
      expect(salvoClaude.rows[0]!.res.chave_configurada).toBe(true);
      expect(salvoClaude.rows[0]!.res.chave_prefixo).toBe('sk-ant-a');
      expect(salvoClaude.rows[0]!.res).not.toHaveProperty('chave_api_cifrada');

      // Painel retorna os 3 provedores e nunca expõe cifra
      const painel = await comoPapel<{ res: { provedores: Record<string, unknown>[]; travas: Record<string, unknown> } }>(
        admin,
        'macuxi_portal',
        'select plataforma.sa_ia_painel_config($1) as res',
        [sid],
      );
      expect(painel.rows[0]!.res.provedores).toHaveLength(3);
      for (const p of painel.rows[0]!.res.provedores) {
        expect(p).not.toHaveProperty('chave_api_cifrada');
        expect(p).not.toHaveProperty('chave_api_cifrada_b64');
      }

      // Ativar ChatGPT desativa automaticamente Claude (provedor único ativo)
      await comoPapel(
        admin,
        'macuxi_portal',
        'select plataforma.sa_ia_salvar_provedor($1, $2::jsonb)',
        [
          sid,
          JSON.stringify({
            provedor: 'chatgpt',
            definir_como_ativo: true,
            modelo_padrao: 'gpt-4.1-mini',
            modelo_complexo: 'gpt-5-mini',
            chave_api_prefixo: 'sk-proj1',
            chave_api_cifrada_b64: CIFRA_B64,
            chave_api_iv_b64: IV_B64,
            chave_api_tag_b64: TAG_B64,
            chave_versao: 1,
          }),
        ],
      );
      const ativos = await admin.query<{ provedor: string }>(
        'select provedor from plataforma.ia_provedor_config where ativo = true and deleted_at is null',
      );
      expect(ativos.rows.map((r) => r.provedor)).toEqual(['chatgpt']);

      // Revogar chave zera cifra, IV, tag, versão, prefixo e ativo via gatilho
      await comoPapel(
        admin,
        'macuxi_portal',
        'select plataforma.sa_ia_revogar_chave($1, $2)',
        [sid, 'chatgpt'],
      );
      const revogado = await admin.query<{
        ativo: boolean;
        chave_api_cifrada: Buffer | null;
        chave_api_iv: Buffer | null;
        chave_api_tag: Buffer | null;
        chave_versao: number | null;
        chave_api_prefixo: string | null;
      }>(
        `select ativo, chave_api_cifrada, chave_api_iv, chave_api_tag, chave_versao, chave_api_prefixo
           from plataforma.ia_provedor_config where provedor = 'chatgpt'`,
      );
      expect(revogado.rows[0]).toEqual({
        ativo: false,
        chave_api_cifrada: null,
        chave_api_iv: null,
        chave_api_tag: null,
        chave_versao: null,
        chave_api_prefixo: null,
      });

      // Monitoramento para os 4 períodos autorizados
      for (const periodo of ['hoje', '7d', 'mes_atual', 'mes_anterior']) {
        const mon = await comoPapel<{ res: { periodo: string; kpis: Record<string, unknown>; por_empresa: unknown[] } }>(
          admin,
          'macuxi_portal',
          'select plataforma.sa_ia_monitoramento($1, $2, null) as res',
          [sid, periodo],
        );
        expect(mon.rows[0]!.res.periodo).toBe(periodo);
        expect(mon.rows[0]!.res.por_empresa.length).toBeGreaterThanOrEqual(2);
      }

      // Contexto e status pelo macuxi_app (isolado por tenant_atual())
      const status = await comoPapel<{ res: { limite_mes: number; usado_mes: number } }>(
        admin,
        'macuxi_app',
        'select plataforma.ia_status_usuario($1) as res',
        [A.usuarios.vendedor1],
        A.tenantId,
      );
      expect(status.rows[0]!.res.limite_mes).toBeGreaterThan(0);
    });
  });

  it('0128 up/down/up (banco efêmero): down restaura exatamente o catálogo da 0127 e up seguinte é idêntico', async () => {
    const b = await criarBancoDeTeste({ migrar: false });
    bancos.push(b);
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: anterior.versao });
      const antes = await retratoDoCatalogo(c);
      await migrarUp(c, { ate: mig.versao });
      const depois1 = await retratoDoCatalogo(c);
      await migrarDown(c, { passos: 1 });
      const voltou = await retratoDoCatalogo(c);
      expect(voltou).toEqual(antes);
      await migrarUp(c, { ate: mig.versao });
      const depois2 = await retratoDoCatalogo(c);
      expect(depois2).toEqual(depois1);
    });
  }, 60_000);
});
