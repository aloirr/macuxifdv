/**
 * T-0217 — comunicados do sino do BKO no portal `config.` (desenho docs/desenho/T-0217.md §5.3 e §6.2; ADR 0084; RN-CORE-95).
 * Integração de ponta a ponta: API real (`createApp`, 2º pool do `macuxi_portal`) sobre o banco efêmero do arquivo com a 0115; as
 * `sa_*_comunicado` de verdade. O teste sem banco do engenheiro-software (`apps/api/test/comunicados.test.ts`) imita as funções;
 * aqui o que vale é o banco.
 *
 * CP-01 (crit. 4, RN-CORE-95) só o super-admin: o admin do cliente recebe 403 `PERFIL_SEM_ACESSO` em listar, publicar, corrigir e
 *       retirar, e nada muda; sem token e com o token do BKO, 401; o `macuxi_app` não executa as `sa_*` (42501);
 * CP-02 (RN-CORE-95) idempotência por `publicacao_id`: o reenvio com o mesmo conteúdo devolve o já gravado (mesma hora, sem linha
 *       nova); o mesmo id com outro conteúdo ou outro destino = 409 `COMUNICADO_ID_REPETIDO`; sem id a API gera;
 * CP-03 (RN-CORE-95) limites: título 1..80, texto 0..280 (com acento, contado em caracteres), link `/...` ou `https://`; tipo fora
 *       dos três; empresa inexistente ou suspensa 422 `EMPRESA_NAO_ENCONTRADA`;
 * CP-04 (RN-CORE-95) corrigir muda só título, texto e link em todas as empresas da publicação; tipo, destino e hora ficam; chave
 *       fora dessas 400; publicação inexistente 404;
 * CP-05 (RN-CORE-93) retirar: 204, repetir 204, sai da lista do portal; corrigir o retirado 404; inexistente 404;
 * CP-06 lista do portal: mais novas primeiro, destino ("todas" = `tenant_alvo_id` nulo) e `empresas` = linhas vivas; `no-store`;
 *       a auditoria do portal tem as ações e nunca o título, o texto nem o link.
 * Roda só com banco e o papel do portal; sem eles, pula. Textos fictícios.
 */
import crypto from 'node:crypto';
import { estadoBanco, semBanco } from '@macuxi/db/teste/estado';
import {
  COMUNICADO_TEXTO_MAX,
  COMUNICADO_TITULO_MAX,
  ComunicadoPortalSchema,
  ComunicadosPortalListaSchema,
  ROTA_PORTAL_COMUNICADOS,
  type ComunicadoPortal,
} from '@macuxi/platform-sdk';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A, B, comToken, erroDe, SENHA, subirApi, type ApiDeTeste } from '../apoio/api';
import { auditoriaDoPortal, criarSuperAdmin, sessaoDoPortal } from '../apoio/portal';

const SEGREDO_PLATAFORMA = 'segredo-de-plataforma-do-agente-testes-t0217-portal-com-folga';
const ESTADO = estadoBanco();
const SEM_PORTAL = ESTADO.disponivel && !ESTADO.urlPortal ? 'sem MACUXI_PG_PORTAL_SENHA neste ambiente' : null;
const SUPER = { email: 'comunicados.t0217@exemplo.com.br', nome: 'Operador Comunicados Fictício', senha: 'Comunica#Macuxi-2026' };
const C_SUSPENSA = '0e217c00-0000-4000-8000-0000000000c2';

const TITULO = 'Macuxi ERP novo no ar T0217';
const TEXTO = 'Texto de teste do comunicado, sobre o lavrado.';
const LINK = 'https://exemplo.com.br/novidades';

describe.skipIf(semBanco() || !!SEM_PORTAL)('T-0217 portal › Comunicados: só o super-admin publica, corrige e retira (RN-CORE-95)', () => {
  let api: ApiDeTeste;
  let tokenSA = '';
  let tokenCli = '';
  let tokenBko = '';
  const pub = { principal: crypto.randomUUID(), soB: crypto.randomUUID(), retirar: crypto.randomUUID() };
  /** Todo título, texto e link que passou pelas rotas: nunca pode aparecer na auditoria. */
  const textosDeTeste = [TITULO, TEXTO, LINK, 'Título corrigido T0217', 'Texto corrigido de teste', 'https://exemplo.com.br/corrigido'];

  const portal = (token: string | null, op: { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; url?: string; payload?: object }): Promise<LightMyRequestResponse> =>
    api.app.inject({ method: op.method, url: op.url ?? ROTA_PORTAL_COMUNICADOS, headers: comToken(token), ...(op.payload !== undefined ? { payload: op.payload } : {}) });
  const publicar = (payload: object, token = tokenSA) => portal(token, { method: 'POST', payload });
  const corrigir = (id: string, payload: object, token = tokenSA) => portal(token, { method: 'PATCH', url: `${ROTA_PORTAL_COMUNICADOS}/${id}`, payload });
  const retirar = (id: string, token = tokenSA) => portal(token, { method: 'DELETE', url: `${ROTA_PORTAL_COMUNICADOS}/${id}` });
  const lista = async (): Promise<ComunicadoPortal[]> => {
    const r = await portal(tokenSA, { method: 'GET' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers['cache-control']).toBe('private, no-store');
    return ComunicadosPortalListaSchema.parse(r.json()).itens;
  };
  const linhas = async (publicacaoId: string) =>
    (
      await api.admin.query<{ tenant_id: string; tipo: string; titulo: string; texto: string; link: string | null; para_todas: boolean; publicado_em: Date; viva: boolean }>(
        `select tenant_id::text, tipo, titulo, texto, link, para_todas, publicado_em, deleted_at is null as viva
           from core.comunicado where publicacao_id = $1 order by tenant_id`,
        [publicacaoId],
      )
    ).rows;
  const ativas = async () => (await api.admin.query<{ n: number }>("select count(*)::int as n from plataforma.tenant where status = 'ativo' and deleted_at is null")).rows[0]!.n;

  beforeAll(async () => {
    api = await subirApi({ plataforma: { segredo: () => SEGREDO_PLATAFORMA } });
    await criarSuperAdmin(api.admin, SUPER);
    tokenSA = (await sessaoDoPortal(api, SUPER.email, SUPER.senha)).token;
    // admin do cliente da fixture (A) pelo portal
    tokenCli = (await sessaoDoPortal(api, 'admin@exemplo.com.br', SENHA)).token;
    tokenBko = (await api.sessao('admin@exemplo.com.br', A)).access_token;
    await api.admin.query("insert into plataforma.tenant (id, codigo, nome) values ($1, 't217-susp2', 'Suspensa Portal T0217')", [C_SUSPENSA]);
    await api.admin.query("update plataforma.tenant set status = 'suspenso' where id = $1", [C_SUSPENSA]);
    const r = await publicar({ id: pub.principal, tipo: 'versao', titulo: TITULO, texto: TEXTO, link: LINK });
    expect(r.statusCode, r.body).toBe(201);
  }, 180_000);
  afterAll(async () => {
    await api?.fechar();
  });

  describe('CP-01 só o super-admin (crit. 4, RN-CORE-95)', () => {
    it('RN-CORE-95: o admin do cliente recebe 403 PERFIL_SEM_ACESSO em listar, publicar, corrigir e retirar; nada muda', async () => {
      const antes = await linhas(pub.principal);
      const total = (await api.admin.query<{ n: number }>('select count(*)::int as n from core.comunicado')).rows[0]!.n;
      const novo = crypto.randomUUID();
      for (const r of [
        await portal(tokenCli, { method: 'GET' }),
        await publicar({ id: novo, tipo: 'aviso', titulo: 'Tentativa do cliente T0217' }, tokenCli),
        await publicar({ id: novo, tipo: 'aviso', titulo: 'Tentativa do cliente T0217', tenant_alvo_id: A.tenantId }, tokenCli),
        await corrigir(pub.principal, { titulo: 'Mudado pelo cliente T0217' }, tokenCli),
        await retirar(pub.principal, tokenCli),
      ]) {
        expect(r.statusCode, r.body).toBe(403);
        expect(erroDe(r).codigo).toBe('PERFIL_SEM_ACESSO');
      }
      expect(await linhas(pub.principal)).toEqual(antes);
      expect((await api.admin.query<{ n: number }>('select count(*)::int as n from core.comunicado')).rows[0]!.n).toBe(total);
    });

    it('RN-CORE-95: sem token e com o token do BKO (admin da empresa), 401 em todas as rotas; nada muda', async () => {
      const antes = await linhas(pub.principal);
      for (const token of [null, tokenBko]) {
        for (const r of [
          await portal(token, { method: 'GET' }),
          await publicar({ tipo: 'aviso', titulo: 'Tentativa sem portal T0217' }, token as string),
          await corrigir(pub.principal, { titulo: 'Mudado sem portal T0217' }, token as string),
          await retirar(pub.principal, token as string),
        ]) {
          expect(r.statusCode, r.body).toBe(401);
        }
      }
      expect(await linhas(pub.principal)).toEqual(antes);
    });

    it('RN-CORE-95: o macuxi_app (rotas do BKO) não executa as sa_* dos comunicados (42501)', async () => {
      for (const sql of [
        'select plataforma.sa_listar_comunicados(gen_random_uuid())',
        "select plataforma.sa_publicar_comunicado(gen_random_uuid(), gen_random_uuid(), 'aviso', 'x', '', null, null)",
        "select plataforma.sa_editar_comunicado(gen_random_uuid(), gen_random_uuid(), '{\"titulo\":\"x\"}'::jsonb)",
        'select plataforma.sa_remover_comunicado(gen_random_uuid(), gen_random_uuid())',
      ]) {
        const e = await api.pool.query(sql).then(
          () => null,
          (x: { code?: string }) => x,
        );
        expect(e?.code, sql).toBe('42501');
      }
    });
  });

  describe('CP-02 idempotência por publicacao_id (RN-CORE-95)', () => {
    it('RN-CORE-95: o reenvio com o mesmo conteúdo devolve o já gravado (mesma hora), sem linha nova', async () => {
      const antes = await linhas(pub.principal);
      expect(antes).toHaveLength(await ativas());
      const r = await publicar({ id: pub.principal, tipo: 'versao', titulo: TITULO, texto: TEXTO, link: LINK });
      expect(r.statusCode, r.body).toBe(201);
      const c = ComunicadoPortalSchema.parse(r.json());
      expect(c).toMatchObject({ id: pub.principal, tipo: 'versao', titulo: TITULO, texto: TEXTO, link: LINK, tenant_alvo_id: null, empresas: antes.length });
      expect(new Date(c.publicado_em).toISOString()).toBe(antes[0]!.publicado_em.toISOString());
      expect(await linhas(pub.principal)).toEqual(antes);
      // em maiúsculas o mesmo id
      const maiusculo = await publicar({ id: pub.principal.toUpperCase(), tipo: 'versao', titulo: TITULO, texto: TEXTO, link: LINK });
      expect(maiusculo.statusCode, maiusculo.body).toBe(201);
      expect(await linhas(pub.principal)).toEqual(antes);
    });

    it('RN-CORE-95: o mesmo id com outro conteúdo ou outro destino = 409 COMUNICADO_ID_REPETIDO, nada muda', async () => {
      const antes = await linhas(pub.principal);
      for (const corpo of [
        { id: pub.principal, tipo: 'versao', titulo: `${TITULO} outro`, texto: TEXTO, link: LINK },
        { id: pub.principal, tipo: 'aviso', titulo: TITULO, texto: TEXTO, link: LINK },
        { id: pub.principal, tipo: 'versao', titulo: TITULO, texto: TEXTO, link: null },
        { id: pub.principal, tipo: 'versao', titulo: TITULO, texto: TEXTO, link: LINK, tenant_alvo_id: A.tenantId },
      ]) {
        const r = await publicar(corpo);
        expect(r.statusCode, `${JSON.stringify(corpo)}: ${r.body}`).toBe(409);
        expect(erroDe(r).codigo).toBe('COMUNICADO_ID_REPETIDO');
      }
      expect(await linhas(pub.principal)).toEqual(antes);
    });

    it('RN-CORE-95: sem id, a API gera o publicacao_id; para uma empresa, só ela recebe (empresas = 1)', async () => {
      const r = await publicar({ tipo: 'aviso', titulo: 'Sem id do portal T0217' });
      expect(r.statusCode, r.body).toBe(201);
      const c = ComunicadoPortalSchema.parse(r.json());
      expect((await linhas(c.id)).length).toBe(await ativas());
      const soB = await publicar({ id: pub.soB, tipo: 'lancamento', titulo: 'Só da Beta pelo portal T0217', tenant_alvo_id: B.tenantId });
      expect(soB.statusCode, soB.body).toBe(201);
      expect(ComunicadoPortalSchema.parse(soB.json())).toMatchObject({ tenant_alvo_id: B.tenantId, empresas: 1 });
      expect((await linhas(pub.soB)).map((l) => [l.tenant_id, l.para_todas])).toEqual([[B.tenantId, false]]);
    });
  });

  describe('CP-03 limites (RN-CORE-95)', () => {
    it('RN-CORE-95: título com 80 caracteres (acentuados) e texto com 280 passam; 81 e 281 = 400; título vazio = 400', async () => {
      const t80 = `Ação ${'ã'.repeat(COMUNICADO_TITULO_MAX - 5)}`;
      const x280 = 'é'.repeat(COMUNICADO_TEXTO_MAX);
      const ok = await publicar({ tipo: 'aviso', titulo: t80, texto: x280, tenant_alvo_id: A.tenantId });
      expect(ok.statusCode, ok.body).toBe(201);
      expect(ComunicadoPortalSchema.parse(ok.json())).toMatchObject({ titulo: t80, texto: x280 });
      for (const corpo of [
        { tipo: 'aviso', titulo: `${t80}x` },
        { tipo: 'aviso', titulo: 'Texto longo T0217', texto: `${x280}é` },
        { tipo: 'aviso', titulo: '   ' },
        { tipo: 'aviso', titulo: '' },
      ]) {
        const r = await publicar(corpo);
        expect(r.statusCode, `${JSON.stringify(corpo).slice(0, 60)}: ${r.body}`).toBe(400);
      }
    });

    it('RN-CORE-95: link só rota interna (/...) ou https://; tipo só lancamento, versao ou aviso; campo a mais recusado', async () => {
      for (const link of ['/bko/notificacoes', 'https://exemplo.com.br/a?b=1']) {
        const r = await publicar({ tipo: 'aviso', titulo: 'Link bom T0217', link, tenant_alvo_id: A.tenantId });
        expect(r.statusCode, `${link}: ${r.body}`).toBe(201);
      }
      for (const link of ['http://exemplo.com.br', '//exemplo.com.br', 'javascript:alert(1)', 'https://usuario:senha@exemplo.com.br', '/com espaço', 'exemplo.com.br']) {
        const r = await publicar({ tipo: 'aviso', titulo: 'Link ruim T0217', link, tenant_alvo_id: A.tenantId });
        expect(r.statusCode, `${link}: ${r.body}`).toBe(400);
      }
      for (const corpo of [{ tipo: 'recado', titulo: 'Tipo ruim T0217' }, { tipo: 'aviso', titulo: 'Campo a mais T0217', para_todas: true }]) {
        expect((await publicar(corpo)).statusCode, JSON.stringify(corpo)).toBe(400);
      }
    });

    it('RN-CORE-93: empresa inexistente ou suspensa = 422 EMPRESA_NAO_ENCONTRADA, nenhuma linha', async () => {
      for (const alvo of [crypto.randomUUID(), C_SUSPENSA]) {
        const id = crypto.randomUUID();
        const r = await publicar({ id, tipo: 'aviso', titulo: 'Empresa ruim T0217', tenant_alvo_id: alvo });
        expect(r.statusCode, r.body).toBe(422);
        expect(erroDe(r).codigo).toBe('EMPRESA_NAO_ENCONTRADA');
        expect(await linhas(id)).toEqual([]);
      }
    });
  });

  describe('CP-04 corrigir (RN-CORE-95)', () => {
    it('RN-CORE-95: corrigir título, texto e link muda em todas as empresas da publicação; tipo, destino e hora ficam', async () => {
      const antes = await linhas(pub.principal);
      const r = await corrigir(pub.principal, { titulo: 'Título corrigido T0217', texto: 'Texto corrigido de teste', link: 'https://exemplo.com.br/corrigido' });
      expect(r.statusCode, r.body).toBe(200);
      expect(r.headers['cache-control']).toBe('private, no-store');
      expect(ComunicadoPortalSchema.parse(r.json())).toMatchObject({ id: pub.principal, tipo: 'versao', titulo: 'Título corrigido T0217', tenant_alvo_id: null, empresas: antes.length });
      const depois = await linhas(pub.principal);
      expect(depois.map((l) => [l.tenant_id, l.tipo, l.para_todas, l.publicado_em.toISOString()])).toEqual(antes.map((l) => [l.tenant_id, l.tipo, l.para_todas, l.publicado_em.toISOString()]));
      expect(new Set(depois.map((l) => `${l.titulo}|${l.texto}|${l.link}`))).toEqual(new Set(['Título corrigido T0217|Texto corrigido de teste|https://exemplo.com.br/corrigido']));
    });

    it("RN-CORE-95: texto '' esvazia e link null apaga; tipo, destino ou corpo vazio = 400; publicação inexistente = 404", async () => {
      const r = await corrigir(pub.principal, { texto: '', link: null });
      expect(r.statusCode, r.body).toBe(200);
      expect((await linhas(pub.principal)).every((l) => l.texto === '' && l.link === null)).toBe(true);
      for (const corpo of [{ tipo: 'aviso' }, { tenant_alvo_id: A.tenantId }, {}, { titulo: '' }, { texto: null }]) {
        const x = await corrigir(pub.principal, corpo);
        expect(x.statusCode, `${JSON.stringify(corpo)}: ${x.body}`).toBe(400);
      }
      const nada = await corrigir(crypto.randomUUID(), { titulo: 'Inexistente T0217' });
      expect(nada.statusCode, nada.body).toBe(404);
      expect(erroDe(nada).codigo).toBe('COMUNICADO_NAO_ENCONTRADO');
      expect((await corrigir('nao-e-uuid', { titulo: 'x' })).statusCode).toBe(400);
    });
  });

  describe('CP-05 retirar (RN-CORE-93 e RN-CORE-95)', () => {
    it('RN-CORE-93: retirar = 204 e apaga (deleted_at) em todas as empresas; repetir 204; corrigir o retirado 404; inexistente 404', async () => {
      expect((await publicar({ id: pub.retirar, tipo: 'aviso', titulo: 'Para retirar T0217' })).statusCode).toBe(201);
      const r = await retirar(pub.retirar);
      expect(r.statusCode, r.body).toBe(204);
      expect(r.body).toBe('');
      const l = await linhas(pub.retirar);
      expect(l.length).toBe(await ativas());
      expect(l.every((x) => !x.viva)).toBe(true);
      expect((await retirar(pub.retirar)).statusCode).toBe(204);
      expect((await lista()).some((c) => c.id === pub.retirar)).toBe(false);
      const corr = await corrigir(pub.retirar, { titulo: 'Volta T0217' });
      expect(corr.statusCode, corr.body).toBe(404);
      const nada = await retirar(crypto.randomUUID());
      expect(nada.statusCode, nada.body).toBe(404);
      expect(erroDe(nada).codigo).toBe('COMUNICADO_NAO_ENCONTRADO');
    });
  });

  describe('CP-06 lista do portal e auditoria', () => {
    it('RN-CORE-93: mais novas primeiro; destino e empresas = linhas vivas, conferidos contra o banco', async () => {
      const itens = await lista();
      for (let k = 1; k < itens.length; k++) expect(itens[k]!.publicado_em <= itens[k - 1]!.publicado_em, `${k}`).toBe(true);
      for (const c of itens) {
        const l = (await linhas(c.id)).filter((x) => x.viva);
        expect(c.empresas, c.titulo).toBe(l.length);
        expect(c.tenant_alvo_id, c.titulo).toBe(l[0]!.para_todas ? null : l[0]!.tenant_id);
        expect(new Date(c.publicado_em).toISOString()).toBe(l[0]!.publicado_em.toISOString());
      }
      const principal = itens.find((c) => c.id === pub.principal)!;
      expect(principal).toMatchObject({ tenant_alvo_id: null, empresas: await ativas() });
      expect(itens.find((c) => c.id === pub.soB)).toMatchObject({ tenant_alvo_id: B.tenantId, empresas: 1 });
    });

    it('a auditoria do portal registra publicar, editar e remover sem título, texto nem link', async () => {
      const linhasAud = await auditoriaDoPortal(api.admin);
      const acoes = new Set(linhasAud.map((l) => l.acao));
      for (const a of ['sa.comunicado.publicar', 'sa.comunicado.editar', 'sa.comunicado.remover']) expect(acoes.has(a), a).toBe(true);
      const vazou = linhasAud.filter((l) => textosDeTeste.some((t) => l.bruto.includes(t)));
      expect(vazou.map((l) => l.acao)).toEqual([]);
    });
  });
});
