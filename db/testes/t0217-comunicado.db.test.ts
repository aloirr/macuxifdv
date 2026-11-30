/**
 * 0115 — comunicados do sino do BKO (T-0217; desenho docs/desenho/T-0217.md §5, ADR 0084). Dicionário: docs/banco/core.md
 * ("Comunicados do BKO (0115)") e docs/banco/plataforma.md (as 4 sa_*). O que o BANCO garante:
 * - RN-CORE-93: uma linha por empresa ativa (ou só na escolhida) com o mesmo publicacao_id; a empresa criada depois não recebe
 *   (nem por reenvio); cada empresa vê só as suas (RLS isolamento_tenant); retirado sai de todas;
 * - RN-CORE-94: lido por usuário em core.comunicado_leitura, único (tenant, usuário, comunicado); ler de novo mantém a 1ª hora;
 * - RN-CORE-95: só o super-admin publica, corrige ou retira (28000 sem sessão, 42501 admin do cliente); depois de publicado só
 *   título, texto e link mudam; título 1..80, texto 0..280 e link na forma, decididos pela tabela (23514);
 * - RN-CORE-96: o macuxi_app só LÊ core.comunicado (nenhum processo do tenant grava comunicado).
 * Estático na sessão; banco (fixture, ROLLBACK) e up/down num banco efêmero.
 */
import pg from 'pg';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as nuvemCore from '../../modules/core/db/nuvem';
import { COMUNICADOS_FIXTURE, DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { TABELAS_FORA_DO_SYNC, TABELAS_SEM_LEITURA, TABELAS_SO_POR_FUNCAO } from '../src/excecoes';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { FUNCOES_SA_ATUAIS, FUNCOES_SA_COMUNICADO, INTERNA_COMUNICADO } from './funcoes-sa';
import { emTransacao, erroDe, HASH_TESTE, retratoDoCatalogo } from './util';

const migracoes = lerMigracoes();
const m115 = migracoes.find((m) => m.versao === '0115')!;
const anterior = migracoes[migracoes.indexOf(m115) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const up = semComentarios(m115.up);
const down = semComentarios(m115.down);
const umaLinha = up.replace(/\s+/g, ' ');
const nome = (f: string) => f.slice(0, f.indexOf('('));
/** Bloco de uma função até o "$$;" que fecha o corpo. */
const bloco = (inicio: string) => {
  const i = up.indexOf(inicio);
  if (i < 0) return '';
  const fim = /^\s*\$\$;$/m.exec(up.slice(i));
  return fim ? up.slice(i, i + fim.index + fim[0].length) : '';
};
const corpo = (t: string) => new RegExp(`create table ${t.replace('.', '\\.')} \\(([\\s\\S]*?)\\n\\);`).exec(up)?.[1] ?? '';
const colunasDoSql = (t: string) => [...corpo(t).matchAll(/^\s+([a-z_]+)\s+(?:uuid|text|timestamptz|boolean)\b/gm)].map((m) => m[1]!);
const PADRAO = ['id', 'tenant_id', 'created_at', 'updated_at', 'deleted_at', 'external_id'];
const TABELAS = ['core.comunicado', 'core.comunicado_leitura'] as const;

describe('0115 comunicados do BKO (estático)', () => {
  it('nome: 0115_core_comunicado, com up e down', () => {
    expect(`${m115.versao}_${m115.nome}`).toBe('0115_core_comunicado');
    expect(m115.down.length).toBeGreaterThan(0);
  });

  it('regra 5: colunas padrão nas 2 tabelas; espelho Drizzle igual; CHECKs e únicos do desenho §5', () => {
    expect(colunasDoSql('core.comunicado')).toEqual([
      'id', 'tenant_id', 'publicacao_id', 'para_todas', 'tipo', 'titulo', 'texto', 'link', 'publicado_em', 'publicado_por', ...PADRAO.slice(2),
    ]);
    expect(colunasDoSql('core.comunicado_leitura')).toEqual(['id', 'tenant_id', 'usuario_id', 'comunicado_id', 'lida_em', ...PADRAO.slice(2)]);
    expect(getTableConfig(nuvemCore.comunicado).columns.map((c) => c.name).sort()).toEqual(colunasDoSql('core.comunicado').sort());
    expect(getTableConfig(nuvemCore.comunicadoLeitura).columns.map((c) => c.name).sort()).toEqual(colunasDoSql('core.comunicado_leitura').sort());
    for (const trecho of [
      'constraint comunicado_tenant_id_uk unique (tenant_id, id)',
      'constraint comunicado_publicacao_uk unique (tenant_id, publicacao_id)',
      "constraint comunicado_tipo_valido check (tipo in ('lancamento', 'versao', 'aviso'))",
      'constraint comunicado_titulo_tamanho check (char_length(btrim(titulo)) between 1 and 80)',
      'constraint comunicado_texto_tamanho check (char_length(texto) <= 280)',
      "texto text not null default ''",
      'constraint comunicado_leitura_uk unique (tenant_id, usuario_id, comunicado_id)',
      'constraint comunicado_leitura_usuario_fk foreign key (tenant_id, usuario_id) references core.usuario (tenant_id, id)',
      'constraint comunicado_leitura_comunicado_fk foreign key (tenant_id, comunicado_id) references core.comunicado (tenant_id, id) on delete cascade',
      'create index comunicado_pagina_ix on core.comunicado (tenant_id, publicado_em desc, id desc) where deleted_at is null;',
      'create index comunicado_publicacao_ix on core.comunicado (publicacao_id);',
    ]) expect(umaLinha, trecho).toContain(trecho);
    // publicado_por SEM FK (plataforma.super_admin fica fora dos tenants; o backup da empresa é restaurado sem ela)
    expect(corpo('core.comunicado')).toMatch(/^\s+publicado_por\s+uuid not null,$/m);
  });

  it('RLS enable + force, isolamento_tenant, manutencao e leitura; app só SELECT no comunicado e SELECT + INSERT na leitura (RN-CORE-96)', () => {
    for (const t of TABELAS) {
      expect(up).toContain(`alter table ${t} enable row level security;`);
      expect(up).toContain(`alter table ${t} force row level security;`);
      expect(umaLinha).toContain(`create policy isolamento_tenant on ${t} for all to macuxi_app using (tenant_id = plataforma.tenant_atual()) with check (tenant_id = plataforma.tenant_atual());`);
      expect(up).toContain(`create policy manutencao on ${t} for all to macuxi_manutencao using (true) with check (true);`);
      expect(up).toContain(`create policy leitura on ${t} for select to macuxi_leitura using (tenant_id = plataforma.tenant_atual());`);
      expect(TABELAS_FORA_DO_SYNC as readonly string[]).toContain(t);
      expect(TABELAS_SO_POR_FUNCAO as readonly string[]).not.toContain(t);
      expect(TABELAS_SEM_LEITURA as readonly string[]).not.toContain(t);
      expect(up).not.toMatch(new RegExp(`grant [^;]* on ${t.replace('.', '\\.')} to (macuxi_worker|macuxi_portal)`));
    }
    expect([...up.matchAll(/grant ([a-z, ]+) on core\.comunicado to macuxi_app;/g)].map((m) => m[1])).toEqual(['select']);
    expect([...up.matchAll(/grant ([a-z, ]+) on core\.comunicado_leitura to macuxi_app;/g)].map((m) => m[1])).toEqual(['select, insert']);
  });

  it('as 4 sa_*: SECURITY DEFINER, pg_temp por último, EXECUTE só ao portal, 28000/42501; auditoria sem os textos', () => {
    expect(FUNCOES_SA_COMUNICADO.map(nome)).toEqual([
      'plataforma.sa_listar_comunicados', 'plataforma.sa_publicar_comunicado', 'plataforma.sa_editar_comunicado', 'plataforma.sa_remover_comunicado',
    ]);
    expect(FUNCOES_SA_ATUAIS).toEqual(expect.arrayContaining([...FUNCOES_SA_COMUNICADO]));
    for (const f of FUNCOES_SA_COMUNICADO) {
      const b = bloco(`create function ${nome(f)}(`);
      expect(b, f).toMatch(/returns jsonb\s+language plpgsql volatile security definer\s+set search_path = pg_catalog, plataforma, core, pg_temp/);
      expect(b, f).toMatch(/if v_tipo is null then\s+raise exception '[^']+' using errcode = '28000';/);
      expect(b, f).toMatch(/if v_tipo is distinct from 'super_admin' or v_sa is null then\s+raise exception '[^']+' using errcode = '42501';/);
      expect(up).toContain(`revoke all on function ${f} from public, macuxi_app, macuxi_worker;`);
      expect(up).toContain(`grant execute on function ${f} to macuxi_portal;`);
      const auditoria = b.slice(b.indexOf('sa_registrar_auditoria'), b.indexOf('sa_registrar_auditoria') + 300).split(';')[0]!;
      expect(auditoria, f).toContain("'sa.comunicado.");
      expect(auditoria, f).not.toMatch(/'(titulo|texto|link)', /);
    }
    // RD-0523: título, texto, tipo e link ficam com os CHECKs da tabela
    for (const f of FUNCOES_SA_COMUNICADO) expect(bloco(`create function ${nome(f)}(`)).not.toMatch(/char_length|errcode = '23514'/);
    const interna = bloco(`create function ${nome(INTERNA_COMUNICADO)}(`);
    expect(interna).toMatch(/language sql stable security invoker/);
    expect(up).toContain(`revoke all on function ${INTERNA_COMUNICADO} from public;`);
    expect(up).not.toMatch(/grant execute on function plataforma\.comunicado_portal_json/);
  });

  it('down idempotente desfaz tudo (5 funções e as 2 tabelas, a leitura antes), sem criar nada', () => {
    for (const f of [...FUNCOES_SA_COMUNICADO, INTERNA_COMUNICADO]) expect(down).toContain(`drop function if exists ${f};`);
    expect(down.indexOf('drop table if exists core.comunicado_leitura;')).toBeGreaterThan(-1);
    expect(down.indexOf('drop table if exists core.comunicado_leitura;')).toBeLessThan(down.indexOf('drop table if exists core.comunicado;'));
    expect(down).not.toMatch(/\b(create|grant|insert)\b/i);
  });
});

describe.skipIf(semBanco())('0115 comunicados do BKO (banco, fixture dois-tenants)', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });

  const A = DOIS_TENANTS.A;
  const B = DOIS_TENANTS.B;
  /** Roda como o papel dado (contexto de tenant opcional) dentro da transação aberta; um erro não aborta o caso. */
  async function como<T extends pg.QueryResultRow = Record<string, unknown>>(papel: string, sql: string, params: unknown[] = [], tenant = '') {
    await admin.query('savepoint como');
    try {
      await admin.query(`set local role ${papel}`);
      await admin.query("select set_config('app.tenant_id', $1, true)", [tenant]);
      const r = await admin.query<T>(sql, params);
      await admin.query('reset role');
      await admin.query('release savepoint como');
      return r;
    } catch (e) {
      await admin.query('rollback to savepoint como');
      throw e;
    }
  }
  const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await admin.query<T>(sql, params)).rows;
  const portal = <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) => como<T>('macuxi_portal', sql, params).then((r) => r.rows);
  const abrir = async (p: unknown) => (await portal<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [JSON.stringify(p)]))[0]!.sessao_id;
  async function sessaoSuperAdmin() {
    const sa = (await q<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [JSON.stringify({ acao: 'criar', email: 'operador.t217@macuxi.exemplo', nome: 'Operador 0115', senha_hash: HASH_TESTE })]))[0]!.r;
    return { sid: await abrir({ tipo: 'super_admin', super_admin_id: sa.super_admin_id }), sa: sa.super_admin_id };
  }
  type Portal = { id: string; tipo: string; titulo: string; texto: string; link: string | null; tenant_alvo_id: string | null; empresas: number; publicado_em: string };
  const publicar = async (sid: string, pub: string, o: { tipo?: string; titulo?: string; texto?: string | null; link?: string | null; alvo?: string | null } = {}) =>
    (await portal<{ r: Portal }>('select plataforma.sa_publicar_comunicado($1, $2, $3, $4, $5, $6, $7) as r', [
      sid, pub, o.tipo ?? 'versao', o.titulo ?? 'FDV 1.0.45 no ar', o.texto === undefined ? 'O que mudou nesta versão.' : o.texto, o.link ?? null, o.alvo ?? null,
    ]))[0]!.r;
  const editar = async (sid: string, pub: string, m: unknown) => (await portal<{ r: Portal }>('select plataforma.sa_editar_comunicado($1, $2, $3::jsonb) as r', [sid, pub, JSON.stringify(m)]))[0]!.r;
  const remover = async (sid: string, pub: string) => (await portal<{ r: { id: string; removido: boolean } }>('select plataforma.sa_remover_comunicado($1, $2) as r', [sid, pub]))[0]!.r;
  const listar = async (sid: string) => (await portal<{ r: { itens: Portal[] } }>('select plataforma.sa_listar_comunicados($1) as r', [sid]))[0]!.r.itens;
  /** O que o macuxi_app vê de core.comunicado no tenant (pela RLS). */
  const doTenant = async (tenant: string, pub: string) =>
    (await como<{ id: string; titulo: string; texto: string; link: string | null; deleted_at: Date | null }>('macuxi_app',
      'select id, titulo, texto, link, deleted_at from core.comunicado where publicacao_id = $1', [pub], tenant)).rows;
  const ativos = async () => (await q<{ n: number }>("select count(*)::int as n from plataforma.tenant where status = 'ativo' and deleted_at is null"))[0]!.n;
  const PUB1 = 'cccccccc-0217-4000-8000-000000000001';
  const PUB2 = 'cccccccc-0217-4000-8000-000000000002';
  const C = 'cccccccc-0217-4000-8000-0000000000c0';
  const D = 'cccccccc-0217-4000-8000-0000000000d0';

  it('fixture: uma linha de cada tabela em A e em B (teste de vazamento)', async () => {
    await emTransacao(admin, null, async () => {
      expect(await q('select id, tenant_id from core.comunicado where id = any($1) order by tenant_id', [[COMUNICADOS_FIXTURE.A.comunicado, COMUNICADOS_FIXTURE.B.comunicado]]))
        .toEqual([{ id: COMUNICADOS_FIXTURE.A.comunicado, tenant_id: A.tenantId }, { id: COMUNICADOS_FIXTURE.B.comunicado, tenant_id: B.tenantId }]);
      expect(await q<{ n: number }>('select count(*)::int as n from core.comunicado_leitura where id = any($1)', [[COMUNICADOS_FIXTURE.A.leitura, COMUNICADOS_FIXTURE.B.leitura]])).toEqual([{ n: 2 }]);
    });
  });

  it('RN-CORE-93: "todas" grava uma linha em A e uma em B (mesmo publicacao_id), nenhuma na suspensa; reenvio não duplica nem alcança a criada depois', async () => {
    await emTransacao(admin, null, async () => {
      await q("insert into plataforma.tenant (id, codigo, nome) values ($1, 't217-susp', 'Suspensa 0115')", [C]);
      await q("update plataforma.tenant set status = 'suspenso' where id = $1", [C]);
      const { sid, sa } = await sessaoSuperAdmin();
      const p = await publicar(sid, PUB1, { link: '/bko/notificacoes' });
      expect(p).toMatchObject({ id: PUB1, tipo: 'versao', titulo: 'FDV 1.0.45 no ar', texto: 'O que mudou nesta versão.', link: '/bko/notificacoes', tenant_alvo_id: null, empresas: await ativos() });
      expect(p.publicado_em).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      const linhas = await q<{ tenant_id: string; para_todas: boolean; publicado_por: string }>('select tenant_id, para_todas, publicado_por from core.comunicado where publicacao_id = $1', [PUB1]);
      expect(linhas.map((l) => l.tenant_id)).toEqual(expect.arrayContaining([A.tenantId, B.tenantId]));
      expect(linhas.map((l) => l.tenant_id)).not.toContain(C);
      expect(linhas.every((l) => l.para_todas && l.publicado_por === sa)).toBe(true);
      expect(await q<{ n: number }>('select count(distinct publicado_em)::int as n from core.comunicado where publicacao_id = $1', [PUB1])).toEqual([{ n: 1 }]);
      // a empresa criada depois não recebe, nem pelo reenvio do mesmo publicacao_id
      await q("insert into plataforma.tenant (id, codigo, nome) values ($1, 't217-nova', 'Nova 0115')", [D]);
      expect(await publicar(sid, PUB1, { link: '/bko/notificacoes' })).toEqual(p);
      expect(await q('select 1 from core.comunicado where publicacao_id = $1 and tenant_id = $2', [PUB1, D])).toEqual([]);
      expect((await q('select 1 from core.comunicado where publicacao_id = $1', [PUB1])).length).toBe(linhas.length);
      // o mesmo publicacao_id com outro conteúdo ou destino = 23505
      expect((await erroDe(publicar(sid, PUB1, { titulo: 'Outro título', link: '/bko/notificacoes' })))?.code).toBe('23505');
      expect((await erroDe(publicar(sid, PUB1, { link: '/bko/notificacoes', alvo: A.tenantId })))?.code).toBe('23505');
      const auditoria = await q<{ detalhes: Record<string, unknown> }>("select detalhes from plataforma.auditoria_plataforma where acao = 'sa.comunicado.publicar'");
      expect(auditoria).toHaveLength(1); // o reenvio idempotente não audita de novo
      expect(auditoria[0]!.detalhes).toMatchObject({ publicacao_id: PUB1, tipo: 'versao', tenant_alvo_id: null, empresas: linhas.length });
    });
  });

  it('RN-CORE-93: publicar só para B não aparece para A (RLS); empresa inexistente ou não ativa = 23503', async () => {
    await emTransacao(admin, null, async () => {
      await q("insert into plataforma.tenant (id, codigo, nome) values ($1, 't217-susp', 'Suspensa 0115')", [C]);
      await q("update plataforma.tenant set status = 'suspenso' where id = $1", [C]);
      const { sid } = await sessaoSuperAdmin();
      const p = await publicar(sid, PUB2, { tipo: 'aviso', titulo: 'Manutenção no domingo', texto: null, alvo: B.tenantId });
      expect(p).toMatchObject({ id: PUB2, tipo: 'aviso', texto: '', tenant_alvo_id: B.tenantId, empresas: 1 });
      expect(await doTenant(A.tenantId, PUB2)).toEqual([]);
      expect(await doTenant(B.tenantId, PUB2)).toHaveLength(1);
      expect(await doTenant('', PUB2)).toEqual([]);
      expect(await q('select tenant_id, para_todas from core.comunicado where publicacao_id = $1', [PUB2])).toEqual([{ tenant_id: B.tenantId, para_todas: false }]);
      expect((await erroDe(publicar(sid, 'cccccccc-0217-4000-8000-000000000003', { alvo: C })))?.code).toBe('23503');
      expect((await erroDe(publicar(sid, 'cccccccc-0217-4000-8000-000000000004', { alvo: '00000000-0000-4000-8000-000000000000' })))?.code).toBe('23503');
    });
  });

  it('RN-CORE-95: a tabela decide tipo, título 1..80, texto 0..280 e a forma do link (23514)', async () => {
    await emTransacao(admin, null, async () => {
      const { sid } = await sessaoSuperAdmin();
      let n = 10;
      const pub = () => `cccccccc-0217-4000-8000-0000000000${n++}`;
      for (const o of [{ tipo: 'alerta' }, { titulo: '   ' }, { titulo: 'x'.repeat(81) }, { texto: 'y'.repeat(281) }, { link: 'bko' }, { link: '//evil.com' },
        { link: 'http://macuxi.com.br' }, { link: 'https://user@macuxi.com.br' }, { link: '/a b' }, { link: `/${'z'.repeat(300)}` }]) {
        expect((await erroDe(publicar(sid, pub(), o)))?.code, JSON.stringify(o).slice(0, 60)).toBe('23514');
      }
      for (const o of [{ tipo: 'lancamento', titulo: 'x'.repeat(80), texto: 'y'.repeat(280), link: '/' }, { link: 'https://macuxi.com.br/novidades?v=1' }, { link: '/bko/pedidos' }]) {
        expect((await publicar(sid, pub(), { ...o, alvo: A.tenantId })).empresas).toBe(1);
      }
    });
  });

  it('RN-CORE-95: editar muda título, texto e link em A e em B; remover tira de todas (idempotente); P0002 e 22023', async () => {
    await emTransacao(admin, null, async () => {
      const { sid } = await sessaoSuperAdmin();
      const p = await publicar(sid, PUB1, { link: 'https://macuxi.com.br/v1045' });
      const e = await editar(sid, PUB1, { titulo: '  FDV 1.0.45 disponível ', texto: '', link: null });
      expect(e).toEqual({ ...p, titulo: 'FDV 1.0.45 disponível', texto: '', link: null });
      for (const t of [A.tenantId, B.tenantId]) expect(await doTenant(t, PUB1)).toEqual([expect.objectContaining({ titulo: 'FDV 1.0.45 disponível', texto: '', link: null, deleted_at: null })]);
      expect(await editar(sid, PUB1, { texto: 'Novidades.' })).toMatchObject({ titulo: 'FDV 1.0.45 disponível', texto: 'Novidades.' });
      for (const m of [{}, { tipo: 'aviso' }, { titulo: 'ok', publicado_em: 'x' }, { texto: null }, { titulo: null }, { titulo: 3 }, { link: 5 }]) {
        expect((await erroDe(editar(sid, PUB1, m)))?.code, JSON.stringify(m)).toBe('22023');
      }
      expect((await erroDe(portal('select plataforma.sa_editar_comunicado($1, $2, null)', [sid, PUB1])))?.code).toBe('22023');
      expect((await erroDe(editar(sid, PUB1, { titulo: 'x'.repeat(81) })))?.code).toBe('23514');
      expect((await erroDe(editar(sid, PUB2, { titulo: 'Nada' })))?.code).toBe('P0002');
      expect((await listar(sid)).map((i) => i.id)).toContain(PUB1);

      expect(await remover(sid, PUB1)).toEqual({ id: PUB1, removido: true });
      expect(await remover(sid, PUB1)).toEqual({ id: PUB1, removido: true });
      for (const t of [A.tenantId, B.tenantId]) expect((await doTenant(t, PUB1)).every((l) => l.deleted_at !== null)).toBe(true);
      expect((await listar(sid)).map((i) => i.id)).not.toContain(PUB1);
      expect((await erroDe(editar(sid, PUB1, { titulo: 'Volta' })))?.code).toBe('P0002');
      expect((await erroDe(remover(sid, PUB2)))?.code).toBe('P0002');
      const acoes = await q<{ acao: string; detalhes: Record<string, unknown> }>("select acao, detalhes from plataforma.auditoria_plataforma where acao like 'sa.comunicado.%'");
      expect(acoes.map((x) => x.acao).sort()).toEqual(['sa.comunicado.editar', 'sa.comunicado.editar', 'sa.comunicado.listar', 'sa.comunicado.listar', 'sa.comunicado.publicar', 'sa.comunicado.remover', 'sa.comunicado.remover']);
      expect(acoes.find((x) => x.acao === 'sa.comunicado.editar')!.detalhes).toMatchObject({ publicacao_id: PUB1, campos: ['link', 'texto', 'titulo'] });
      expect(JSON.stringify(acoes)).not.toMatch(/FDV 1\.0\.45|Novidades|macuxi\.com\.br/);
    });
  });

  it('RN-CORE-95: lista do portal: mais nova primeiro, destino e quantas empresas', async () => {
    await emTransacao(admin, null, async () => {
      const { sid } = await sessaoSuperAdmin();
      await publicar(sid, PUB1);
      await q("update core.comunicado set publicado_em = publicado_em - interval '1 day' where publicacao_id = $1", [PUB1]);
      await publicar(sid, PUB2, { alvo: A.tenantId });
      const itens = (await listar(sid)).filter((i) => i.id === PUB1 || i.id === PUB2);
      expect(itens.map((i) => [i.id, i.tenant_alvo_id, i.empresas])).toEqual([[PUB2, A.tenantId, 1], [PUB1, null, await ativos()]]);
    });
  });

  it('RN-CORE-95: admin do cliente 42501 e sem sessão 28000 nas 4 sa_*; app e worker não executam', async () => {
    await emTransacao(admin, null, async () => {
      const cli = await abrir({ tipo: 'admin_cliente', empresas: [{ tenant_id: A.tenantId, usuario_id: A.usuarios.admin }] });
      for (const sid of [cli, null]) {
        const codigo = sid ? '42501' : '28000';
        expect((await erroDe(listar(sid as string)))?.code).toBe(codigo);
        expect((await erroDe(publicar(sid as string, PUB1)))?.code).toBe(codigo);
        expect((await erroDe(editar(sid as string, PUB1, { titulo: 'x' })))?.code).toBe(codigo);
        expect((await erroDe(remover(sid as string, PUB1)))?.code).toBe(codigo);
      }
      for (const papel of ['macuxi_app', 'macuxi_worker']) {
        expect((await erroDe(como(papel, 'select plataforma.sa_listar_comunicados(null)', [], A.tenantId)))?.code, papel).toBe('42501');
        expect((await erroDe(como(papel, `select plataforma.comunicado_portal_json($1)`, [PUB1], A.tenantId)))?.code, papel).toBe('42501');
      }
      expect((await erroDe(como('macuxi_portal', `select plataforma.comunicado_portal_json($1)`, [PUB1])))?.code).toBe('42501');
    });
  });

  it('RN-CORE-96: o macuxi_app não insere, altera nem apaga em core.comunicado; worker e portal sem acesso às tabelas', async () => {
    await emTransacao(admin, null, async () => {
      const F = COMUNICADOS_FIXTURE.A;
      for (const sql of [
        `insert into core.comunicado (tenant_id, publicacao_id, para_todas, tipo, titulo, publicado_por) values ('${A.tenantId}', gen_random_uuid(), false, 'aviso', 'x', gen_random_uuid())`,
        `update core.comunicado set titulo = 'x' where id = '${F.comunicado}'`,
        `delete from core.comunicado where id = '${F.comunicado}'`,
        `update core.comunicado_leitura set lida_em = now() where id = '${F.leitura}'`,
        `delete from core.comunicado_leitura where id = '${F.leitura}'`,
      ]) expect((await erroDe(como('macuxi_app', sql, [], A.tenantId)))?.code, sql).toBe('42501');
      for (const papel of ['macuxi_worker', 'macuxi_portal']) {
        for (const t of TABELAS) expect((await erroDe(como(papel, `select 1 from ${t}`)))?.code, `${papel} ${t}`).toBe('42501');
      }
      // a leitura só-leitura (0078) vê as do próprio tenant
      expect((await como<{ n: number }>('macuxi_leitura', 'select count(*)::int as n from core.comunicado where tenant_id <> $1', [A.tenantId], A.tenantId)).rows).toEqual([{ n: 0 }]);
    });
  });

  it('RN-CORE-94: lido por usuário (o do usuário 1 não muda o do 2), reler mantém a 1ª hora; FK impede ler comunicado de outra empresa', async () => {
    await emTransacao(admin, null, async () => {
      const { sid } = await sessaoSuperAdmin();
      await publicar(sid, PUB1);
      const idA = (await doTenant(A.tenantId, PUB1))[0]!.id;
      const idB = (await doTenant(B.tenantId, PUB1))[0]!.id;
      const ler = (usuario: string, comunicado: string, tenant = A.tenantId) =>
        como('macuxi_app', 'insert into core.comunicado_leitura (tenant_id, usuario_id, comunicado_id) values ($1, $2, $3) on conflict do nothing', [tenant, usuario, comunicado], tenant);
      const lidos = async (usuario: string) =>
        (await como<{ comunicado_id: string; lida_em: Date }>('macuxi_app', 'select comunicado_id, lida_em from core.comunicado_leitura where usuario_id = $1', [usuario], A.tenantId)).rows;
      expect((await ler(A.usuarios.analista, idA)).rowCount).toBe(1);
      const primeira = (await lidos(A.usuarios.analista)).find((l) => l.comunicado_id === idA)!.lida_em;
      expect((await ler(A.usuarios.analista, idA)).rowCount).toBe(0);
      expect((await lidos(A.usuarios.analista)).find((l) => l.comunicado_id === idA)!.lida_em).toEqual(primeira);
      expect((await lidos(A.usuarios.gerente)).map((l) => l.comunicado_id)).not.toContain(idA);
      expect((await erroDe(ler(A.usuarios.analista, idB)))?.code).toBe('23503'); // comunicado de B no contexto de A
      expect((await erroDe(ler(A.usuarios.analista, idA, B.tenantId)))?.code).toBe('23503'); // linha de A com tenant B
      expect((await erroDe(como('macuxi_app', 'insert into core.comunicado_leitura (tenant_id, usuario_id, comunicado_id) values ($1, $2, $3)', [B.tenantId, B.usuarios.admin, idB], A.tenantId)))?.code).toBe('42501');
    });
  });
});

describe.skipIf(semBanco())('0115 up/down (banco efêmero)', () => {
  let b: BancoDeTeste;
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('up cria as 2 tabelas e as 5 funções; down volta ao catálogo anterior; up de novo igual', async () => {
    await comAdmin(b.nome, async (c) => {
      await migrarUp(c, { ate: anterior });
      const antes = await retratoDoCatalogo(c);
      expect((await migrarUp(c, { ate: '0115' })).aplicadas).toEqual(['0115_core_comunicado']);
      const depois = await retratoDoCatalogo(c);
      for (const t of TABELAS) expect(depois).toContain(`rel ${t} r rls=true force=true`);
      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual(['0115_core_comunicado']);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await c.query(m115.down);
      expect(await retratoDoCatalogo(c)).toEqual(antes);
      await migrarUp(c, { ate: '0115' });
      expect(await retratoDoCatalogo(c)).toEqual(depois);
    });
  });
});
