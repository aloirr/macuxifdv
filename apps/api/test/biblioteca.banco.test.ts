/**
 * Testes de regressão PG16 real para a autenticação da Biblioteca de Conhecimento (`/v1/biblioteca/auth/*`) — Achado 2A-05 (P0):
 * - Rate-limit / bloqueio progressivo (429 + Retry-After) após 5 falhas consecutivas (bloqueando inclusive a 6ª tentativa com senha certa);
 * - Tempo constante (Argon2id real executado também para e-mail inexistente) e resposta 401 genérica idêntica;
 * - Logout (`POST /v1/biblioteca/auth/logout`) revogando imediatamente o JWT da Biblioteca em `/eu`, `/manuais` e `/suporte/chamados`;
 * - Inativação de usuário no banco derrubando imediatamente o JWT da Biblioteca;
 * - `POST /v1/biblioteca/auth/esqueci-senha` acionando o fluxo real do Core (gravando senha temporária 72h e enfileirando e-mail em `plataforma.email_saida`), mantendo resposta 202 anti-enumeração.
 *
 * Pula sem Postgres; com `MACUXI_PG_EXIGIR=1` falha.
 */
import { randomUUID } from 'node:crypto';
import { hashSenha } from '@macuxi/db';
import { DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { criarBancoApp } from '../src/banco';
import { criarCifraEmail, criarServicoEmail } from '../src/email';

const A = DOIS_TENANTS.A;
const SEGREDO = 'segredo-teste-biblioteca-banco-2a05-minimo-32-chars';
const CHAVE_EMAIL = Buffer.alloc(32, 0x42);

describe.skipIf(semBanco())('2A-05 (P0) — Biblioteca auth blindada × Postgres 16 real', () => {
  let pool: pg.Pool;
  let admin: pg.Client;
  let app: ReturnType<typeof createApp>;
  let agoraMs = Date.parse('2026-12-13T12:00:00.000Z');
  const sufixo = randomUUID().slice(0, 8);

  const uBloqueio = { email: `bib.bloq.${sufixo}@empresa-a.macuxifdv.com.br`, nome: 'Vendedor Bloqueio', senha: 'Senha@2026!' };
  const uLogout = { email: `bib.out.${sufixo}@empresa-a.macuxifdv.com.br`, nome: 'Vendedor Logout', senha: 'Senha@2026!' };
  const uInativo = { email: `bib.inat.${sufixo}@empresa-a.macuxifdv.com.br`, nome: 'Vendedor Inativo', senha: 'Senha@2026!' };
  const uEsqueci = { email: `bib.esq.${sufixo}@empresa-a.macuxifdv.com.br`, nome: 'Vendedor Esqueci', senha: 'Senha@2026!' };
  const usuariosCriados: string[] = [];

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    admin = new pg.Client({ connectionString: banco().urlAdmin });
    await admin.connect();

    for (const u of [uBloqueio, uLogout, uInativo, uEsqueci]) {
      const r = await admin.query<{ id: string }>(
        `insert into core.usuario (tenant_id, nome, email, perfil, senha_hash, ativo, trocar_senha)
         values ($1::uuid, $2, $3, 'vendedor', $4, true, false)
         returning id`,
        [A.tenantId, u.nome, u.email, hashSenha(u.senha)],
      );
      usuariosCriados.push(r.rows[0]!.id);
    }

    app = createApp({
      banco: criarBancoApp(pool),
      relogio: () => new Date(agoraMs),
      segredoBiblioteca: () => SEGREDO,
      email: (log) => criarServicoEmail({ cifra: criarCifraEmail(CHAVE_EMAIL), log }),
    });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    if (admin && usuariosCriados.length > 0) {
      await admin.query('delete from plataforma.email_saida where usuario_id = any($1::uuid[])', [usuariosCriados]).catch(() => undefined);
      await admin.query('delete from core.usuario where id = any($1::uuid[])', [usuariosCriados]).catch(() => undefined);
    }
    await admin?.end();
    await pool?.end();
  });

  it('2A-05: 5 falhas consecutivas no login da Biblioteca bloqueiam com 429 + Retry-After (inclusive com senha correta na 6ª tentativa)', async () => {
    for (let i = 0; i < 5; i += 1) {
      const r = await app.inject({
        method: 'POST',
        url: '/v1/biblioteca/auth/login',
        payload: { email: uBloqueio.email, senha: `Errada@${i}!` },
      });
      expect(r.statusCode, r.body).toBe(401);
      expect(r.json()).toMatchObject({ codigo: 'CREDENCIAIS_INVALIDAS' });
    }

    const sexta = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: uBloqueio.email, senha: uBloqueio.senha },
    });
    expect(sexta.statusCode, sexta.body).toBe(429);
    expect(sexta.json()).toMatchObject({ codigo: 'MUITAS_TENTATIVAS' });
    expect(Number(sexta.headers['retry-after'])).toBeGreaterThan(0);

    // Após janela de bloqueio (15 min), login correto volta a funcionar
    agoraMs += 15 * 60_000 + 1_000;
    const liberado = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: uBloqueio.email, senha: uBloqueio.senha },
    });
    expect(liberado.statusCode, liberado.body).toBe(200);
  });

  it('2A-05: e-mail inexistente executa Argon2id real (mesma ordem de grandeza de tempo) e retorna 401 genérico idêntico', async () => {
    const t0 = performance.now();
    const rInexistente = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: `nao.existe.${sufixo}@empresa-a.macuxifdv.com.br`, senha: 'Qualquer@1!' },
    });
    const durInexistente = performance.now() - t0;

    const t1 = performance.now();
    const rExistente = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: uLogout.email, senha: 'Errada@1!' },
    });
    const durExistente = performance.now() - t1;

    expect(rInexistente.statusCode).toBe(401);
    expect(rExistente.statusCode).toBe(401);
    expect(rInexistente.json()).toEqual(rExistente.json());
    // Ambos rodaram Argon2id real: razão entre tempos longe do oráculo 16x da auditoria
    const razao = Math.max(durInexistente, durExistente) / Math.max(1, Math.min(durInexistente, durExistente));
    expect(razao).toBeLessThan(5);
  });

  it('2A-05: POST /v1/biblioteca/auth/logout invalida imediatamente o JWT da Biblioteca em /eu, /manuais e /suporte/chamados', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: uLogout.email, senha: uLogout.senha },
    });
    expect(login.statusCode, login.body).toBe(200);
    const { token } = login.json<{ token: string }>();

    const euAntes = await app.inject({
      method: 'GET',
      url: '/v1/biblioteca/eu',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(euAntes.statusCode).toBe(200);

    const logout = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/logout',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logout.statusCode, logout.body).toBe(200);

    for (const req of [
      { method: 'GET' as const, url: '/v1/biblioteca/eu' },
      { method: 'GET' as const, url: '/v1/biblioteca/manuais' },
      {
        method: 'POST' as const,
        url: '/v1/suporte/chamados',
        payload: {
          sistema: 'FDV',
          categoria: 'Dúvida operacional',
          urgencia: 'normal',
          assunto: 'Tentativa após logout',
          descricao: 'Não deve ser aceito após logout explícito na Biblioteca.',
        },
      },
    ]) {
      const r = await app.inject({
        ...req,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(r.statusCode, `${req.method} ${req.url}: ${r.body}`).toBe(401);
    }
  });

  it('2A-05: inativação de usuário no banco invalida imediatamente o JWT já emitido da Biblioteca', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: uInativo.email, senha: uInativo.senha },
    });
    expect(login.statusCode, login.body).toBe(200);
    const { token } = login.json<{ token: string }>();

    await admin.query('update core.usuario set ativo = false where lower(email) = lower($1)', [uInativo.email]);

    const eu = await app.inject({
      method: 'GET',
      url: '/v1/biblioteca/eu',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(eu.statusCode, eu.body).toBe(401);
  });

  it('2A-05: POST /v1/biblioteca/auth/esqueci-senha aciona o fluxo real (grava senha temporária e enfileira e-mail em plataforma.email_saida) mantendo 202 anti-enumeração', async () => {
    const rExistente = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/esqueci-senha',
      payload: { email: uEsqueci.email },
    });
    expect(rExistente.statusCode, rExistente.body).toBe(202);
    expect(rExistente.json()).toMatchObject({ ok: true, validade_horas: 72 });

    // Verifica que gravou senha temporária real no PG16 e enfileirou e-mail real em plataforma.email_saida
    const usr = await admin.query<{ id: string; senha_temporaria_hash: string | null; senha_temporaria_expira_em: Date | null }>(
      'select id, senha_temporaria_hash, senha_temporaria_expira_em from core.usuario where lower(email) = lower($1)',
      [uEsqueci.email],
    );
    expect(usr.rows[0]?.senha_temporaria_hash).toMatch(/^\$argon2id\$/);
    expect(usr.rows[0]?.senha_temporaria_expira_em).toBeInstanceOf(Date);

    const filaEmail = await admin.query<{ modelo: string }>(
      'select modelo from plataforma.email_saida where usuario_id = $1 and modelo = $2',
      [usr.rows[0]!.id, 'nova_senha'],
    );
    expect(filaEmail.rows).toHaveLength(1);

    // E-mail inexistente recebe exatamente a mesma resposta 202 (anti-enumeração)
    const rInexistente = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/esqueci-senha',
      payload: { email: `inexistente.${sufixo}@empresa-a.macuxifdv.com.br` },
    });
    expect(rInexistente.statusCode).toBe(202);
    expect(rInexistente.json()).toEqual(rExistente.json());
  });
});
