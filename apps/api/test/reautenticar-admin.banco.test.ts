/**
 * Porta `ReautenticarAdmin`, caminho do super-admin × Postgres real (RN-INT-23, ADR 0080 passo 4): `sa_reautenticar(sessao)` e
 * `sa_tentativa_*` no banco do portal (`macuxi_portal`), com a chave de tentativas do login do portal (RN-CORE-31: a 5ª falha
 * seguida bloqueia 15 min). O argon2id é dublê (a senha certa é a constante). O caminho do admin do cliente
 * (`core.credencial_conferir@1`) é o do `senha-autorizador`. Pula sem Postgres; com MACUXI_PG_EXIGIR=1 falha.
 */
import { randomUUID } from 'node:crypto';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { TransacaoTenant } from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarBancoPortal } from '../src/banco';
import { criarReautenticarAdmin } from '../src/reautenticar-admin';

const HASH = '$argon2id$v=19$m=1,t=1,p=1$cmVhdXQ$cmVhdXRoYXNo';
const SENHA = 'Senha#Copia2026';
const SEGREDO = 's'.repeat(40);
const ACAO = { modulo: 'integracao', acao: 'conector.gerenciar' };
/** O caminho do super-admin nunca usa a transação do tenant. */
const TX = new Proxy({}, { get: () => () => Promise.reject(new Error('a transação do tenant não pode ser usada')) }) as TransacaoTenant;

describe.skipIf(semBanco() || !banco().urlPortal)('API × Postgres: reautenticação do super-admin na cópia da chave (RN-INT-23)', () => {
  let admin: pg.Pool;
  let portal: pg.Pool;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: banco().urlAdmin, max: 1 });
    portal = new pg.Pool({ connectionString: banco().urlPortal!, max: 2 });
  });

  afterAll(async () => {
    await Promise.all([admin?.end(), portal?.end()]);
  });

  /** Super-admin novo (e-mail único = chave de tentativas própria) com uma sessão aberta no portal. */
  async function superAdminComSessao() {
    const sufixo = randomUUID().slice(0, 8);
    const sa = (
      await admin.query<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [
        JSON.stringify({ acao: 'criar', email: `copia.${sufixo}@macuxi.exemplo`, nome: 'Operador cópia', senha_hash: HASH }),
      ])
    ).rows[0]!.r;
    const abriu = await portal.query<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [
      JSON.stringify({ tipo: 'super_admin', super_admin_id: sa.super_admin_id }),
    ]);
    return { id: sa.super_admin_id, sessao_id: abriu.rows[0]!.sessao_id };
  }

  const porta = () =>
    criarReautenticarAdmin({
      portal: criarBancoPortal(portal),
      segredoPlataforma: () => SEGREDO,
      conferirSenha: (senha, phc) => senha === SENHA && phc === HASH,
    });
  const entrada = (sa: { id: string; sessao_id: string }, senha: string) => ({ tenant_id: randomUUID(), usuario_id: sa.id, senha, super_admin: sa, acao: ACAO });

  it('senha certa = ok; depois de 4 falhas a certa ainda entra e zera a contagem', async () => {
    const sa = await superAdminComSessao();
    const p = porta();
    expect(await p(entrada(sa, SENHA), TX)).toBe('ok');
    for (let i = 0; i < 4; i++) expect(await p(entrada(sa, 'errada'), TX)).toBe('incorreta');
    expect(await p(entrada(sa, SENHA), TX)).toBe('ok');
    for (let i = 0; i < 4; i++) expect(await p(entrada(sa, 'errada'), TX)).toBe('incorreta');
  });

  it('a 5ª falha seguida bloqueia (bloqueado) e, no bloqueio, nem a senha certa entra', async () => {
    const sa = await superAdminComSessao();
    const p = porta();
    for (let i = 0; i < 4; i++) expect(await p(entrada(sa, 'errada'), TX)).toBe('incorreta');
    expect(await p(entrada(sa, 'errada'), TX)).toBe('bloqueado');
    expect(await p(entrada(sa, SENHA), TX)).toBe('bloqueado');
  });

  it('sessão inexistente = indisponivel (a sa_reautenticar recusa; falha fechada, sem contar tentativa); de outro super-admin = incorreta', async () => {
    const sa = await superAdminComSessao();
    const outro = await superAdminComSessao();
    const p = porta();
    expect(await p(entrada({ id: sa.id, sessao_id: randomUUID() }, SENHA), TX)).toBe('indisponivel');
    expect(await p(entrada({ id: sa.id, sessao_id: outro.sessao_id }, SENHA), TX)).toBe('incorreta');
  });
});
