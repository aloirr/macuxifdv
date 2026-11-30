/**
 * T-0217 × Postgres real (fixture dois-tenants, RLS, migração 0119): sino do BKO (RN-CORE-93 a RN-CORE-96). Lido por usuário, ordem e
 * cursor, comunicado anterior à conta conta como lido, outra empresa e retirado respondem 404 igual, e a recusa do ERP em
 * `core.notificacao` NÃO aparece no sino (critério 5). Os comunicados entram pelo papel administrativo (a aplicação só lê a tabela;
 * quem escreve em produção são as `sa_*` do portal). Pula sem Postgres.
 */
import { semBanco } from '@macuxi/db/teste/estado';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { A, AmbienteBanco, B, U } from './apoio-teste-t0170';
import { rotasDeNotificacoesBko } from './notificacoes-bko';

const TITULO = 'Teste T0217:';
const EMAIL = 't0217-sino@teste.macuxi.invalid';
const id = (n: number) => `0e217000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe.skipIf(semBanco())('Core T-0217 × Postgres: sino do BKO', () => {
  const amb = new AmbienteBanco();
  const analista = amb.usuario(U.analista, 'analista');
  const vendedor1 = amb.usuario(U.vendedor1, 'vendedor');
  const adminB = amb.usuario(B.usuarios.admin, 'admin', B.tenantId);
  const chamar = (metodo: string, caminho: string, u = analista, extra = {}) => amb.chamar(rotasDeNotificacoesBko, metodo, caminho, u, extra);
  let superId = '';

  const publicar = async (n: number, tenant: string, publicado_em: string, extra: { removido?: boolean; publicacao?: number } = {}) => {
    await amb.admin.query(
      `insert into core.comunicado (id, tenant_id, publicacao_id, para_todas, tipo, titulo, texto, publicado_em, publicado_por, deleted_at)
       values ($1, $2, $3, false, 'aviso', $4, '', $5, $6, $7)`,
      [id(n), tenant, id(extra.publicacao ?? n), `${TITULO} ${n}`, publicado_em, superId, extra.removido ? '2999-02-01T00:00:00.000Z' : null],
    );
  };
  const limpar = async () => {
    await amb.limpar(`delete from core.comunicado where titulo like '${TITULO}%'`);
    await amb.limpar(`delete from core.notificacao where titulo like '${TITULO}%'`);
  };

  beforeAll(async () => {
    await amb.abrir();
    await limpar();
    const r = await amb.admin.query<{ id: string }>(
      `insert into plataforma.super_admin (email, nome, senha_hash) values ($1, 'Teste T0217', '$argon2id$v=19$m=1,t=1,p=1$c2FsdW0$aGFzaHVt') on conflict (lower(email)) where deleted_at is null do update set nome = excluded.nome returning id`,
      [EMAIL],
    );
    superId = r.rows[0]!.id;
    // futuro próximo: depois da criação dos usuários da fixture, para valerem como não lidos
    await publicar(1, A.tenantId, '2999-01-01T10:00:00.000Z');
    await publicar(2, A.tenantId, '2999-01-02T10:00:00.000Z');
    await publicar(3, A.tenantId, '2999-01-03T10:00:00.000Z');
    await publicar(4, A.tenantId, '2999-01-04T10:00:00.000Z', { removido: true });
    await publicar(5, B.tenantId, '2999-01-05T10:00:00.000Z');
    await publicar(6, A.tenantId, '2000-01-01T10:00:00.000Z'); // anterior à criação dos usuários
  });
  afterAll(async () => {
    await limpar();
    await amb.admin.query('delete from plataforma.super_admin where email = $1', [EMAIL]).catch(() => undefined);
    await amb.fechar();
  });

  const meus = (itens: Array<{ id: string; titulo: string; lida: boolean }>) => itens.filter((i) => i.titulo.startsWith(TITULO));

  it('RN-CORE-93: lista só os da empresa e vivos, do mais novo para o mais antigo; o de outra empresa e o retirado não aparecem', async () => {
    const p = await chamar('GET', 'notificacoes/bko', analista, { query: { limite: 50 } });
    expect(meus(p.itens).map((i) => i.id)).toEqual([id(3), id(2), id(1), id(6)]);
  });

  it('RN-CORE-94: o publicado antes da criação do usuário já vem lido; os novos vêm não lidos', async () => {
    const p = await chamar('GET', 'notificacoes/bko', analista, { query: { limite: 50 } });
    expect(Object.fromEntries(meus(p.itens).map((i: { id: string; lida: boolean }) => [i.id, i.lida]))).toEqual({ [id(3)]: false, [id(2)]: false, [id(1)]: false, [id(6)]: true });
  });

  it('RN-CORE-93: a paginação por cursor entrega página por página sem repetir nem pular, e nao_lidas conta todas', async () => {
    const p1 = await chamar('GET', 'notificacoes/bko', analista, { query: { limite: 1 } });
    expect(p1.itens).toHaveLength(1);
    expect(p1.proximo_cursor).toMatch(/~/);
    expect(p1.nao_lidas).toBeGreaterThanOrEqual(3);
    const p2 = await chamar('GET', 'notificacoes/bko', analista, { query: { limite: 1, cursor: p1.proximo_cursor } });
    expect(p2.itens[0].id).not.toBe(p1.itens[0].id);
    expect(p2.itens[0].publicado_em <= p1.itens[0].publicado_em).toBe(true);
  });

  it('RN-CORE-94: marcar um lê só para o usuário da sessão, é idempotente e mantém a primeira hora', async () => {
    expect(await chamar('POST', 'notificacoes/bko/:id/lida', analista, { params: { id: id(1) } })).toEqual({ id: id(1), lida: true });
    await chamar('POST', 'notificacoes/bko/:id/lida', analista, { params: { id: id(1) } });
    const linhas = await amb.admin.query('select lida_em from core.comunicado_leitura where comunicado_id = $1 and usuario_id = $2', [id(1), U.analista]);
    expect(linhas.rowCount).toBe(1);
    const dele = await chamar('GET', 'notificacoes/bko', analista, { query: { limite: 50 } });
    expect(meus(dele.itens).find((i: { id: string }) => i.id === id(1))!.lida).toBe(true);
    const doOutro = await chamar('GET', 'notificacoes/bko', vendedor1, { query: { limite: 50 } });
    expect(meus(doOutro.itens).find((i: { id: string }) => i.id === id(1))!.lida).toBe(false);
  });

  it('RN-CORE-93: comunicado de outra empresa, retirado ou inexistente responde 404 igual', async () => {
    for (const n of [5, 4, 99]) {
      await expect(chamar('POST', 'notificacoes/bko/:id/lida', analista, { params: { id: id(n) } })).rejects.toMatchObject({ status: 404, codigo: 'NOTIFICACAO_NAO_ENCONTRADA' });
    }
  });

  it('RN-CORE-93: a outra empresa vê só os dela', async () => {
    const p = await chamar('GET', 'notificacoes/bko', adminB, { query: { limite: 50 } });
    expect(meus(p.itens).map((i: { id: string }) => i.id)).toEqual([id(5)]);
  });

  it('RN-CORE-94: marcar todas grava as visíveis ainda não lidas, zera nao_lidas e repetir não marca de novo', async () => {
    const r = await chamar('POST', 'notificacoes/bko/lidas', analista, { corpo: {} });
    expect(r.nao_lidas).toBe(0);
    expect(r.marcadas).toBeGreaterThanOrEqual(2);
    const p = await chamar('GET', 'notificacoes/bko', analista, { query: { limite: 50 } });
    expect(p.nao_lidas).toBe(0);
    expect(await chamar('POST', 'notificacoes/bko/lidas', analista, { corpo: {} })).toEqual({ marcadas: 0, nao_lidas: 0 });
  });

  it('RN-CORE-96: a recusa do ERP em core.notificacao não aparece no sino nem conta como não lida', async () => {
    await amb.limpar(
      `insert into core.notificacao (id, tenant_id, usuario_id, tipo, titulo, corpo, origem_modulo, prioridade)
       values ($1, $2, $3, 'pedido', $4, 'Pedido recusado pelo ERP', 'integracao', 'alta')`,
      [id(80), A.tenantId, U.analista, `${TITULO} recusa do ERP`],
    );
    const p = await chamar('GET', 'notificacoes/bko', analista, { query: { limite: 50 } });
    expect(p.itens.some((i: { titulo: string }) => i.titulo.includes('recusa do ERP'))).toBe(false);
    expect(p.nao_lidas).toBe(0);
  });
});
