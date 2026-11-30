/**
 * T-0217 (desenho docs/desenho/T-0217.md §6.2): comunicados do portal sem banco real. Só super-admin (RN-CORE-95), contrato
 * do SDK na entrada e na saída, idempotência pelo `publicacao_id`, tradução dos SQLSTATE e auditoria da requisição. As
 * funções de verdade da 0115 são testadas pelo banco-dados. Textos fictícios.
 */
import { ROTA_PORTAL_COMUNICADOS as URL, type AcessoPortalAutenticado, type ComunicadoPortal } from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { FonteComunicados, PublicacaoComunicado } from '../src/comunicados';
import { fontePlataformaNoBanco, type LinhaAuditoriaPlataforma } from '../src/plataforma';
import { bancoFalso, bancoPortalFalso, opcoesDeTeste } from './apoio';

const SA: AcessoPortalAutenticado = { tipo: 'super_admin', id: '5a000000-0000-4000-8000-000000000001', sessao_id: '5e000000-0000-4000-8000-000000000001' };
const CLI: AcessoPortalAutenticado = {
  tipo: 'admin_cliente',
  sessao_id: '5e000000-0000-4000-8000-000000000002',
  empresa: { tenant_id: '0a000000-0000-4000-8000-000000000001', usuario_id: '0b000000-0000-4000-8000-000000000001' },
};
const sa = { 'x-quem': 'sa' };
const PUB = 'c0000000-0000-4000-8000-000000000001';
const EMPRESA = '0a000000-0000-4000-8000-000000000002';
const ATIVAS = 3;

/** Imita as funções da 0115 sobre uma lista em memória (mesmo id com conteúdo diferente = 23505; sem achar = P0002). */
function montar(op: { erro?: string } = {}) {
  const pubs: ComunicadoPortal[] = [];
  const chamadas = { publicar: [] as PublicacaoComunicado[], editar: [] as unknown[][], remover: [] as string[] };
  const auditoria: LinhaAuditoriaPlataforma[] = [];
  const pg = (code: string) => Object.assign(new Error('pg'), { code });
  const falhar = () => {
    if (op.erro) throw pg(op.erro);
  };
  const fonte: FonteComunicados = {
    listar: async (sid) => {
      expect(sid).toBe(SA.sessao_id);
      falhar();
      return { itens: pubs.map((p) => ({ ...p, publicado_em: '2026-11-30T19:00:00.123456+00:00' })) };
    },
    publicar: async (sid, p) => {
      expect(sid).toBe(SA.sessao_id);
      chamadas.publicar.push(p);
      falhar();
      const ja = pubs.find((x) => x.id === p.publicacao_id);
      if (ja) {
        if (ja.titulo !== p.titulo || ja.texto !== p.texto || ja.link !== p.link) throw pg('23505');
        return ja;
      }
      if (p.tenant_alvo_id && p.tenant_alvo_id !== EMPRESA) throw pg('23503');
      const novo: ComunicadoPortal = {
        id: p.publicacao_id,
        tipo: p.tipo,
        titulo: p.titulo,
        texto: p.texto,
        link: p.link,
        tenant_alvo_id: p.tenant_alvo_id,
        empresas: p.tenant_alvo_id ? 1 : ATIVAS,
        publicado_em: '2026-11-30T19:00:00.000Z',
      };
      pubs.push(novo);
      return novo;
    },
    editar: async (_sid, id, mudancas) => {
      chamadas.editar.push([id, mudancas]);
      falhar();
      const p = pubs.find((x) => x.id === id);
      if (!p) throw pg('P0002');
      Object.assign(p, mudancas);
      return p;
    },
    remover: async (_sid, id) => {
      chamadas.remover.push(id);
      falhar();
      const i = pubs.findIndex((x) => x.id === id);
      if (i >= 0) pubs.splice(i, 1);
      return { id, removido: true };
    },
  };
  const app = createApp(
    opcoesDeTeste(undefined, {
      banco: bancoFalso().banco,
      bancoPortal: bancoPortalFalso().banco,
      autenticarPortal: async (h) => (h['x-quem'] === 'sa' ? SA : h['x-quem'] === 'cli' ? CLI : null),
      plataforma: { ...fontePlataformaNoBanco, auditar: async (l) => void auditoria.push(l) },
      fonteComunicados: fonte,
    }),
  );
  return { app, pubs, chamadas, auditoria };
}

const novo = { id: PUB, tipo: 'versao', titulo: '  Versão 1.2 do FDV  ', texto: 'Novidades no relatório de visitas.', link: '/bko/novidades' };

describe('Portal › Comunicados (só super-admin, RN-CORE-95)', () => {
  it('sem login = 401; admin do cliente = 403 nas quatro rotas (auditado); nada chega ao banco', async () => {
    const { app, chamadas, auditoria } = montar();
    expect((await app.inject({ method: 'GET', url: URL })).statusCode).toBe(401);
    const cli = { 'x-quem': 'cli' };
    const respostas = [
      await app.inject({ method: 'GET', url: URL, headers: cli }),
      await app.inject({ method: 'POST', url: URL, headers: cli, payload: novo }),
      await app.inject({ method: 'PATCH', url: `${URL}/${PUB}`, headers: cli, payload: { titulo: 'x' } }),
      await app.inject({ method: 'DELETE', url: `${URL}/${PUB}`, headers: cli }),
    ];
    for (const r of respostas) {
      expect(r.statusCode).toBe(403);
      expect(r.json()).toMatchObject({ codigo: 'PERFIL_SEM_ACESSO', mensagem: 'Só o time da Macuxi publica comunicados.' });
    }
    expect(chamadas).toEqual({ publicar: [], editar: [], remover: [] });
    expect(auditoria.filter((l) => l.ator_tipo === 'admin_cliente' && l.status === 403)).toHaveLength(4);
  });

  it('publica para todas as ativas: 201, trim, no-store, sem id na entrada a API gera; auditoria', async () => {
    const { app, chamadas, auditoria } = montar();
    const r = await app.inject({ method: 'POST', url: URL, headers: sa, payload: { tipo: 'aviso', titulo: 'Manutenção às 22h' } });
    expect(r.statusCode).toBe(201);
    expect(r.headers['cache-control']).toBe('private, no-store');
    expect(r.json()).toMatchObject({ tipo: 'aviso', titulo: 'Manutenção às 22h', texto: '', link: null, tenant_alvo_id: null, empresas: ATIVAS });
    expect(chamadas.publicar[0]!.publicacao_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(auditoria).toMatchObject([{ ator_tipo: 'super_admin', acao: 'sa.requisicao', rota: URL, status: 201 }]);
  });

  it('publica para uma empresa; o mesmo id de novo é idempotente; conteúdo diferente = 409; empresa inativa = 422', async () => {
    const { app, chamadas, pubs } = montar();
    const r = await app.inject({ method: 'POST', url: URL, headers: sa, payload: { ...novo, tenant_alvo_id: EMPRESA } });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ id: PUB, titulo: 'Versão 1.2 do FDV', tenant_alvo_id: EMPRESA, empresas: 1 });
    const deNovo = await app.inject({ method: 'POST', url: URL, headers: sa, payload: { ...novo, tenant_alvo_id: EMPRESA } });
    expect(deNovo.statusCode).toBe(201);
    expect(deNovo.json()).toEqual(r.json());
    expect(pubs).toHaveLength(1);
    expect(chamadas.publicar.map((p) => p.publicacao_id)).toEqual([PUB, PUB]);
    const outro = await app.inject({ method: 'POST', url: URL, headers: sa, payload: { ...novo, titulo: 'Outro título' } });
    expect(outro.statusCode).toBe(409);
    expect(outro.json()).toMatchObject({ codigo: 'COMUNICADO_ID_REPETIDO' });
    const inativa = await app.inject({
      method: 'POST',
      url: URL,
      headers: sa,
      payload: { ...novo, id: undefined, tenant_alvo_id: '0a000000-0000-4000-8000-000000000009' },
    });
    expect(inativa.statusCode).toBe(422);
    expect(inativa.json()).toMatchObject({ codigo: 'EMPRESA_NAO_ENCONTRADA' });
  });

  it('corpo fora do contrato = 400 (tipo, campo a mais, título vazio, link inválido) sem chegar ao banco', async () => {
    const { app, chamadas } = montar();
    const post = (payload: object) => app.inject({ method: 'POST', url: URL, headers: sa, payload });
    for (const payload of [
      { ...novo, tipo: 'pendencia' },
      { ...novo, extra: 1 },
      { ...novo, titulo: '   ' },
      { ...novo, titulo: 'x'.repeat(81) },
      { ...novo, link: 'http://inseguro.exemplo' },
      { ...novo, link: '//outro.exemplo' },
    ]) {
      expect((await post(payload)).statusCode).toBe(400);
    }
    expect(chamadas.publicar).toEqual([]);
  });

  it('lista com no-store e publicado_em em ISO UTC com Z', async () => {
    const { app } = montar();
    await app.inject({ method: 'POST', url: URL, headers: sa, payload: novo });
    const r = await app.inject({ method: 'GET', url: URL, headers: sa });
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('private, no-store');
    expect(r.json().itens).toMatchObject([{ id: PUB, publicado_em: '2026-11-30T19:00:00.123Z' }]);
  });

  it('PATCH manda só as chaves presentes (texto vazio esvazia, link null apaga); vazio = 400; inexistente = 404', async () => {
    const { app, chamadas } = montar();
    await app.inject({ method: 'POST', url: URL, headers: sa, payload: novo });
    const r = await app.inject({ method: 'PATCH', url: `${URL}/${PUB}`, headers: sa, payload: { texto: '', link: null } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ id: PUB, titulo: 'Versão 1.2 do FDV', texto: '', link: null });
    expect(chamadas.editar).toEqual([[PUB, { texto: '', link: null }]]);
    expect((await app.inject({ method: 'PATCH', url: `${URL}/${PUB}`, headers: sa, payload: {} })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PATCH', url: `${URL}/${PUB}`, headers: sa, payload: { tipo: 'aviso' } })).statusCode).toBe(400);
    const nao = await app.inject({ method: 'PATCH', url: `${URL}/${EMPRESA}`, headers: sa, payload: { titulo: 'x' } });
    expect(nao.statusCode).toBe(404);
    expect(nao.json()).toMatchObject({ codigo: 'COMUNICADO_NAO_ENCONTRADO' });
    expect((await app.inject({ method: 'PATCH', url: `${URL}/nao-e-uuid`, headers: sa, payload: { titulo: 'x' } })).statusCode).toBe(400);
  });

  it('DELETE retira (204) e é idempotente', async () => {
    const { app, pubs, chamadas } = montar();
    await app.inject({ method: 'POST', url: URL, headers: sa, payload: novo });
    const r = await app.inject({ method: 'DELETE', url: `${URL}/${PUB}`, headers: sa });
    expect(r.statusCode).toBe(204);
    expect(r.headers['cache-control']).toBe('private, no-store');
    expect(pubs).toEqual([]);
    expect((await app.inject({ method: 'DELETE', url: `${URL}/${PUB}`, headers: sa })).statusCode).toBe(204);
    expect(chamadas.remover).toEqual([PUB, PUB]);
  });

  it('SQLSTATE: 28000 = 401; 42501 = 403; 22023 e 23514 = 400; antes da 0115 (42883, 42P01) = 503', async () => {
    const status = async (erro: string) => (await montar({ erro }).app.inject({ method: 'GET', url: URL, headers: sa })).statusCode;
    expect(await status('28000')).toBe(401);
    expect(await status('42501')).toBe(403);
    expect(await status('22023')).toBe(400);
    expect(await status('23514')).toBe(400);
    expect(await status('42P01')).toBe(503);
    const r = await montar({ erro: '42883' }).app.inject({ method: 'GET', url: URL, headers: sa });
    expect(r.statusCode).toBe(503);
    expect(r.json()).toMatchObject({ codigo: 'COMUNICADOS_INDISPONIVEIS' });
  });
});
