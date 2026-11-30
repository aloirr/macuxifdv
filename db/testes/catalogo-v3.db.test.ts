/**
 * 0121 — catálogo de permissões v3 (T-0221, ADR 0088, RN-CORE-97; SDK CATALOGO_PERMISSOES_VERSAO = 3) e os 3 modelos de e-mail
 * da exclusão da conta. Dicionário: docs/banco/plataforma.md ("Catálogo de permissões v3 (0121)"). O que o BANCO garante:
 * - modelo_permissao v3 = v2 + conta_exclusao.pedir (os 7 modelos) e conta_exclusao.decidir (admin), sem nível e sem alvos;
 * - aplicar_catalogo_v3 dá as 2 chaves pela base a todo perfil vivo do tenant derivado, em 'legado' e em 'concessao', sem mexer
 *   nas outras concessões nem na leitura, e marca catalogo_aplicado na v3 (o tenant em 'concessao' não volta ao motor 'base');
 * - tenant novo nasce na v3 em 'concessao'; idempotência (de novo não muda nenhuma linha, nem o updated_at);
 * - email_saida aceita os 3 modelos novos e só eles além dos 2 de antes;
 * - up/down/up num banco efêmero (down: versão 2, sem as 2 chaves, sem as linhas de e-mail dos 3 modelos; up de novo = mesmas linhas).
 * O número é provisório e o teste acha a migração pelo nome. Fixture dois-tenants (ROLLBACK) e banco efêmero.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as sdk from '@macuxi/platform-sdk';
import { emailSaida } from '../esquema/plataforma';
import { DOIS_TENANTS } from '../seeds/fixtures/dois-tenants';
import { comAdmin, criarBancoDeTeste, type BancoDeTeste } from '../src/banco-teste';
import { idCatalogoAplicado, idPerfilFabrica } from '../src/ids';
import { lerMigracoes, migrarDown, migrarUp } from '../src/migrador';
import { banco, semBanco } from './estado';
import { CHAVES_V3, chavesV3DaBase, concessoesDoPerfil, leitura, MANIFESTOS, retratoConcessoes, VERSAO_DO_SDK } from './perfis-sem-base-apoio';
import { emTransacao, erroNoSavepoint, HASH_TESTE } from './util';

const NOME = 'plataforma_catalogo_permissoes_v3';
const migracoes = lerMigracoes();
const m = migracoes.find((x) => x.nome === NOME)!;
const anterior = migracoes[migracoes.indexOf(m) - 1]!.versao;
const semComentarios = (sql: string) => sql.replace(/--.*$/gm, '');
const MODELOS_EMAIL = ['acesso_inicial', 'nova_senha', 'conta_exclusao_recebida', 'conta_exclusao_recusada', 'conta_exclusao_executada'];
const NOVAS = Object.keys(CHAVES_V3).sort();
const soNovas = (p: Record<string, unknown>) => Object.fromEntries(Object.entries(p).filter(([k]) => k in CHAVES_V3));
const carga = Buffer.from('texto-cifrado-de-mentira');

describe('0121 catálogo v3 (estático)', () => {
  it('nome; a v3 traz só as chaves de CHAVES_V3; aplicar_catalogo_v3 sem EXECUTE; ligar aplica a v3; o down volta à gêmea v2', () => {
    expect(m, 'migração plataforma_catalogo_permissoes_v3').toBeDefined();
    const up = semComentarios(m.up);
    const down = semComentarios(m.down);
    const novas = [...up.matchAll(/^ {2}\('([a-z]+)', '([a-z]+)', '([a-z_.]+)'\)/gm)].map((x) => `${x[1]}:${x[3]}`).sort();
    expect(novas).toEqual(Object.entries(CHAVES_V3).flatMap(([k, bases]) => bases.map((b) => `${b}:${k}`)).sort());
    expect(up).toContain('revoke all on function plataforma.aplicar_catalogo_v3(uuid) from public;');
    expect(up).not.toMatch(/grant execute on function plataforma\.aplicar_catalogo_v3\(/);
    expect(up).not.toMatch(/security definer/i);
    expect(up).toContain('m.versao = 3 and m.modelo = p.base');
    expect(up).toContain('perform plataforma.aplicar_catalogo_v3(p_tenant);');
    expect(down).toContain('m.versao = 2 and m.modelo = p.base');
    expect(down).toContain('perform plataforma.aplicar_catalogo_v2(p_tenant);');
    expect(down).toContain('drop function if exists plataforma.aplicar_catalogo_v3(uuid);');
  });

  it('email_saida: o check da migração e o enum do Drizzle têm os mesmos 5 modelos; o down volta aos 2', () => {
    const lista = (s: string) => [...s.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
    const upCheck = /check \(modelo in \(([^)]*)\)\)/.exec(semComentarios(m.up))![1]!;
    const downCheck = /check \(modelo in \(([^)]*)\)\)/.exec(semComentarios(m.down))![1]!;
    expect(lista(upCheck)).toEqual(MODELOS_EMAIL);
    expect(lista(downCheck)).toEqual(MODELOS_EMAIL.slice(0, 2));
    expect([...emailSaida.modelo.enumValues]).toEqual(MODELOS_EMAIL);
  });

  it.skipIf(VERSAO_DO_SDK < 3)('as 2 chaves estão no manifesto do Core e os modelos do SDK v3 as dão às bases de CHAVES_V3', () => {
    const core = MANIFESTOS.find((x) => x.id === 'core')!;
    expect(NOVAS.filter((k) => !(k in core.acoes))).toEqual([]);
    expect(sdk.CATALOGO_PERMISSOES_VERSAO).toBe(3);
    const linhas = sdk.linhasDosModelos(sdk.modelosDePerfil(MANIFESTOS), 3).filter((l) => NOVAS.includes(l.chave));
    expect(linhas.filter((l) => l.nivel !== null || l.alvos !== null)).toEqual([]);
    const doSdk = Object.fromEntries(NOVAS.map((k) => [k, linhas.filter((l) => l.chave === k).map((l) => l.modelo).sort()]));
    expect(doSdk).toEqual(Object.fromEntries(NOVAS.map((k) => [k, [...CHAVES_V3[k]!].sort()])));
  });
});

describe.skipIf(semBanco())('0121 na fixture dois-tenants (ROLLBACK)', () => {
  let admin: pg.Client;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();
  });
  afterAll(async () => {
    await admin?.end();
  });
  const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await admin.query<T>(sql, params)).rows;
  const NOVO = 'cccccccc-0121-4000-8000-0000000000a1';

  it('A e B na v3 em legado; cada perfil padrão com as chaves da v3 da base; conferir = zero linhas', async () => {
    await emTransacao(admin, null, async () => {
      for (const t of [DOIS_TENANTS.A.tenantId, DOIS_TENANTS.B.tenantId]) {
        expect(await q('select id, versao, leitura from plataforma.catalogo_aplicado where tenant_id = $1 and deleted_at is null', [t]))
          .toEqual([{ id: idCatalogoAplicado(t, 1), versao: 3, leitura: 'legado' }]);
        for (const base of sdk.PERFIS) {
          expect(soNovas(await concessoesDoPerfil(admin, idPerfilFabrica(t, base))), `${t} ${base}`).toEqual(chavesV3DaBase(base));
        }
        expect(await q('select * from plataforma.conferir_perfis_sem_base($1)', [t])).toEqual([]);
      }
    });
  });

  it('tenant em concessao na v2: aplicar_catalogo_v3 dá as 2 chaves pela base, fica em concessao na v3; idempotente', async () => {
    const anaX = 'cccccccc-0121-4000-8000-000000000002';
    await emTransacao(admin, null, async () => {
      await q("insert into plataforma.tenant (id, codigo, nome) values ($1, 't121-novo', 'Novo 121')", [NOVO]);
      expect(await q('select versao, leitura from plataforma.catalogo_aplicado where tenant_id = $1', [NOVO])).toEqual([{ versao: 3, leitura: 'concessao' }]);
      await q("insert into plataforma.perfil (id, tenant_id, codigo, nome, base, cargo) values ($1, $2, 'analista_x', 'Analista X', 'analista', 'administrativo')", [anaX, NOVO]);
      expect(soNovas(await concessoesDoPerfil(admin, anaX))).toEqual({ 'conta_exclusao.pedir': {} });
      // o estado de antes da 0121: sem as 2 chaves e o tenant na v2, já em 'concessao'
      await q('update plataforma.perfil_concessao set deleted_at = now() where tenant_id = $1 and chave = any($2::text[]) and deleted_at is null', [NOVO, NOVAS]);
      await q('update plataforma.catalogo_aplicado set versao = 2 where tenant_id = $1', [NOVO]);
      const outras = (await retratoConcessoes(admin, NOVO)).vivas;
      expect(await q('select plataforma.aplicar_catalogo_v3($1) as r', [NOVO])).toEqual([{ r: 'aplicado' }]);
      expect(await q('select versao, leitura from plataforma.catalogo_aplicado where tenant_id = $1', [NOVO])).toEqual([{ versao: 3, leitura: 'concessao' }]);
      expect(await leitura(admin, NOVO)).toBe('concessao');
      for (const base of sdk.PERFIS) {
        expect(soNovas(await concessoesDoPerfil(admin, idPerfilFabrica(NOVO, base))), base).toEqual(chavesV3DaBase(base));
      }
      expect(soNovas(await concessoesDoPerfil(admin, anaX))).toEqual({ 'conta_exclusao.pedir': {} });
      // 8 perfis vivos com pedir + o admin com decidir; nenhuma outra concessão mudou
      expect((await retratoConcessoes(admin, NOVO)).vivas).toBe(outras + 9);
      const antes = await retratoConcessoes(admin, NOVO);
      expect(await q('select plataforma.aplicar_catalogo_v3($1) as r', [NOVO])).toEqual([{ r: 'ja_aplicado' }]);
      await q('update plataforma.catalogo_aplicado set versao = 2 where tenant_id = $1', [NOVO]);
      expect(await q('select plataforma.aplicar_catalogo_v3($1) as r', [NOVO])).toEqual([{ r: 'aplicado' }]);
      expect(await retratoConcessoes(admin, NOVO)).toEqual(antes);
    });
  });

  it('tenant na v1 passa pela v2 e chega à v3; tenant sem catálogo = sem_catalogo; p_tenant nulo = 22004', async () => {
    await emTransacao(admin, null, async () => {
      await q("insert into plataforma.tenant (id, codigo, nome) values ($1, 't121-novo', 'Novo 121')", [NOVO]);
      await q('update plataforma.catalogo_aplicado set versao = 1 where tenant_id = $1', [NOVO]);
      expect(await q('select plataforma.aplicar_catalogo_v3($1) as r', [NOVO])).toEqual([{ r: 'aplicado' }]);
      expect(await q('select versao from plataforma.catalogo_aplicado where tenant_id = $1', [NOVO])).toEqual([{ versao: 3 }]);
      await q('update plataforma.catalogo_aplicado set deleted_at = now() where tenant_id = $1', [NOVO]);
      expect(await q('select plataforma.aplicar_catalogo_v3($1) as r', [NOVO])).toEqual([{ r: 'sem_catalogo' }]);
      expect((await erroNoSavepoint(admin, 'select plataforma.aplicar_catalogo_v3(null)'))?.code).toBe('22004');
    });
  });

  it('email_saida aceita os 3 modelos da exclusão da conta e recusa outro (23514)', async () => {
    const A = DOIS_TENANTS.A;
    await emTransacao(admin, null, async () => {
      const ins = (modelo: string, chave: string) =>
        erroNoSavepoint(admin, 'insert into plataforma.email_saida (tenant_id, usuario_id, modelo, chave_idempotencia, carga) values ($1, $2, $3, $4, $5)',
          [A.tenantId, A.usuarios.vendedor1, modelo, chave, carga]);
      for (const [i, modelo] of MODELOS_EMAIL.slice(2).entries()) expect(await ins(modelo, `t121-${i}`), modelo).toBeNull();
      expect((await ins('conta_exclusao_outro', 't121-x'))?.code).toBe('23514');
    });
  });
});

describe.skipIf(semBanco())('0121 up/down/up (banco efêmero)', () => {
  let b: BancoDeTeste;
  const T = 'cccccccc-0121-4000-8000-000000000100';
  const U = 'cccccccc-0121-4000-8000-000000000101';
  beforeAll(async () => {
    b = await criarBancoDeTeste({ migrar: false });
  });
  afterAll(async () => {
    await b?.apagar();
  });

  it('up: tenant em concessao vai da v2 à v3 com as 2 chaves; down: v2, sem as chaves e sem os e-mails novos; up de novo = mesmas linhas', async () => {
    await comAdmin(b.nome, async (c) => {
      const q = async <R extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await c.query<R>(sql, params)).rows;
      await migrarUp(c, { ate: anterior });
      await q("insert into plataforma.tenant (id, codigo, nome) values ($1, 't121', 'Antigo 121')", [T]);
      expect(await q('select versao, leitura from plataforma.catalogo_aplicado where tenant_id = $1', [T])).toEqual([{ versao: 2, leitura: 'concessao' }]);
      const vivas = async () => q<{ id: string; chave: string }>('select id, chave from plataforma.perfil_concessao where tenant_id = $1 and deleted_at is null order by id', [T]);
      const antes = await vivas();
      expect(antes.filter((x) => x.chave in CHAVES_V3)).toEqual([]);

      expect((await migrarUp(c, { ate: m.versao })).aplicadas).toEqual([`${m.versao}_${NOME}`]);
      expect(await q('select versao, leitura from plataforma.catalogo_aplicado where tenant_id = $1', [T])).toEqual([{ versao: 3, leitura: 'concessao' }]);
      expect(await q('select count(*)::int as n from plataforma.modelo_permissao where versao = 3')).toEqual([{ n: 446 }]);
      const depois = await vivas();
      expect(depois.length).toBe(antes.length + 8);
      expect(await q('select * from plataforma.conferir_perfis_sem_base($1)', [T])).toEqual([]);
      await q('insert into core.usuario (id, tenant_id, nome, email, perfil, senha_hash) values ($1, $2, $3, $4, $5, $6)', [U, T, 'Pessoa 121', 'p1-121@exemplo.com.br', 'vendedor', HASH_TESTE]);
      await q("insert into plataforma.email_saida (tenant_id, usuario_id, modelo, chave_idempotencia, carga) values ($1, $2, 'conta_exclusao_executada', 't121', $3)", [T, U, carga]);

      expect((await migrarDown(c, { passos: 1 })).aplicadas).toEqual([`${m.versao}_${NOME}`]);
      expect(await q('select versao, leitura from plataforma.catalogo_aplicado where tenant_id = $1', [T])).toEqual([{ versao: 2, leitura: 'concessao' }]);
      expect(await q('select count(*)::int as n from plataforma.modelo_permissao where versao = 3')).toEqual([{ n: 0 }]);
      expect(await vivas()).toEqual(antes);
      expect(await q("select count(*)::int as n from plataforma.email_saida where modelo like 'conta_exclusao%'")).toEqual([{ n: 0 }]);
      expect(await q("select to_regprocedure('plataforma.aplicar_catalogo_v3(uuid)') is null as fora")).toEqual([{ fora: true }]);

      expect((await migrarUp(c, { ate: m.versao })).aplicadas).toEqual([`${m.versao}_${NOME}`]);
      expect(await vivas()).toEqual(depois);
    });
  });
});
