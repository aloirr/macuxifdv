/**
 * T-0067 × Postgres real (fixture dois-tenants, papel macuxi_app, RLS): usuários no BKO. Prova com os índices únicos reais
 * (`usuario_email_uk`, `usuario_external_uk`), o RLS, o escopo de leitura do supervisor, a auditoria gravada, a revogação
 * de sessões e que o usuário desativado perde o acesso na PRÓXIMA requisição do mesmo token. Pula sem Docker/Postgres.
 */
import { comTenant, DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import type { AcessoBanco, ClienteBanco, ContextoBase, RotaModulo, UsuarioAutenticado } from '@macuxi/platform-sdk';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CriarUsuarioRespostaSchema } from '../contracts';
import { perfisDeFabrica } from '../domain';
import { criarAutenticacao } from './autenticacao';
import { carteiraDoUsuario } from './carteira';
import { assinarAcesso } from './seguranca';
import { usuariosVisiveisDoUsuario } from './usuarios-visiveis';
import { filialPadraoDoTenant } from './apoio-teste-banco';
import { rotasDeUsuarios } from './usuarios';
import { rotasDeUsuarioAcesso } from './usuario-acesso';

const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;
const U = A.usuarios;
const SENHA = 'Senha@Forte123';
// sessao_token_hash_sha256 exige sha256 hex (64 caracteres minúsculos).
const TOKEN_HASH_SESSAO = createHash('sha256').update('t0067-sessao').digest('hex');

describe.skipIf(semBanco())('Core T-0067 × Postgres: usuários no BKO', () => {
  let pool: pg.Pool;
  let acesso: AcessoBanco;
  const usuario = (id: string, perfil: UsuarioAutenticado['perfil'], tenant = A.tenantId): UsuarioAutenticado => ({ id, tenant_id: tenant, perfil });
  const admin = usuario(U.admin, 'admin');
  const supervisor = usuario(U.supervisor, 'supervisor');
  const adminB = usuario(B.usuarios.admin, 'admin', B.tenantId);

  function ctx(u: UsuarioAutenticado): ContextoBase {
    return {
      usuario: { ...u, perfis: perfisDeFabrica(u.perfil) },
      requestId: 'req-teste-usuarios',
      agora: () => new Date(),
      fuso: () => 'America/Manaus',
      comTenant: (fn: (db: pg.ClientBase, tx: unknown) => Promise<unknown>) => comTenant(pool, u.tenant_id, (c) => fn(c, { publicar: async () => ({}) })),
      carteira: () => carteiraDoUsuario(u, acesso),
      usuariosVisiveis: () => usuariosVisiveisDoUsuario(u, acesso),
    } as unknown as ContextoBase;
  }
  const rota = (metodo: string, caminho: string): RotaModulo => rotasDeUsuarios.concat(rotasDeUsuarioAcesso).find((r) => r.metodo === metodo && r.caminho === caminho)!;
  const chamar = (metodo: string, caminho: string, u: UsuarioAutenticado, extra: { corpo?: unknown; query?: unknown; params?: unknown } = {}) => {
    const r = rota(metodo, caminho);
    return r.executar({ ...ctx(u), corpo: r.corpo ? r.corpo.parse(extra.corpo ?? {}) : {}, query: r.query ? r.query.parse(extra.query ?? {}) : {}, params: r.params ? r.params.parse(extra.params ?? {}) : {} } as never) as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  /** Filial padrão de cada tenant (lida no beforeAll; ver `filialPadraoDoTenant`). */
  const filialPadrao = new Map<string, string>();
  const novo = (sufixo: string, extra: Record<string, unknown> = {}, tenant = A.tenantId) => ({
    nome: `Teste ${sufixo}`,
    email: `teste.${sufixo}@exemplo.com.br`,
    perfil: 'vendedor',
    external_id: `T0067-${sufixo}`,
    senha: SENHA,
    filial_cadastro_id: filialPadrao.get(tenant),
    ...extra,
  });
  const auditorias = (acao: string, id: string) =>
    comTenant(pool, A.tenantId, async (c) => (await c.query<{ antes: unknown; depois: unknown }>("select antes, depois from plataforma.auditoria where acao = $1 and entidade_id = $2 and modulo = 'core'", [acao, id])).rows);

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: banco().urlApp, max: 4 });
    for (const t of [A.tenantId, B.tenantId]) {
      filialPadrao.set(t, (await filialPadraoDoTenant(pool, t)).id);
    }
    acesso = {
      comTenant: (tenantId, fn) => comTenant(pool, tenantId, (c) => fn(c as unknown as ClienteBanco)),
      semTenant: (fn) => fn({ query: async () => ({ rows: [], rowCount: 0 }) } as unknown as ClienteBanco),
    };
  });
  afterAll(async () => {
    await pool?.end();
  });

  it('RN-CORE-85: criar com "Acessa o sistema" = Não aceita sem e-mail e sem senha (e-mail técnico); com acesso, os dois continuam obrigatórios; ligar o acesso depois exige e-mail real', async () => {
    const base = { nome: 'Sem Acesso T0214', perfil: 'vendedor', filial_cadastro_id: filialPadrao.get(A.tenantId), acessa_sistema: false };
    const criado = (await chamar('POST', 'usuarios', admin, { corpo: base })) as { id: string; email: string; provisorio: boolean; acessa_sistema: boolean; email_acesso: string };
    try {
      expect(criado.acessa_sistema).toBe(false);
      expect(criado.provisorio).toBe(true);
      expect(criado.email).toMatch(/^fdv-[0-9a-f]{32}@sem-email\.invalid$/);
      expect(criado.email_acesso).toBe('indisponivel');
      // com acesso: e-mail e senha obrigatórios (422 em português)
      await expect(chamar('POST', 'usuarios', admin, { corpo: { ...base, acessa_sistema: true, senha: SENHA } })).rejects.toMatchObject({ status: 422 });
      await expect(chamar('POST', 'usuarios', admin, { corpo: { ...base, acessa_sistema: true, email: 'sem.senha.t0214@exemplo.com.br' } })).rejects.toMatchObject({ status: 422 });
      // ligar o acesso depois: sem e-mail real é recusado
      await expect(chamar('PUT', 'usuarios/:id/acesso', admin, { params: { id: criado.id }, corpo: { acessa_sistema: true } })).rejects.toMatchObject({ detalhes: expect.objectContaining({ erro: 'ACESSO_SEM_EMAIL' }) });
      // dois sem e-mail no mesmo tenant não colidem
      const outro = (await chamar('POST', 'usuarios', admin, { corpo: { ...base, nome: 'Sem Acesso 2 T0214' } })) as { id: string; email: string };
      expect(outro.email).not.toBe(criado.email);
      await comTenant(pool, A.tenantId, (c) => c.query('update core.usuario set deleted_at = now(), ativo = false where id = $1', [outro.id]));
      // sem acesso e com e-mail real: grava o e-mail informado
      const comEmail = (await chamar('POST', 'usuarios', admin, { corpo: { ...base, nome: 'Sem Acesso 3 T0214', email: 'Sem.Acesso3.T0214@Exemplo.com.br' } })) as { id: string; email: string; provisorio: boolean };
      expect(comEmail.email).toBe('sem.acesso3.t0214@exemplo.com.br');
      expect(comEmail.provisorio).toBe(false);
      await comTenant(pool, A.tenantId, (c) => c.query('update core.usuario set deleted_at = now(), ativo = false where id = $1', [comEmail.id]));
    } finally {
      await comTenant(pool, A.tenantId, (c) => c.query('update core.usuario set deleted_at = now(), ativo = false where id = $1', [criado.id]));
    }
  });

  it('RN-CORE-05: o admin de cada tenant lista só os usuários do seu tenant', async () => {
    const a = (await chamar('GET', 'usuarios', admin)).itens.map((i: { id: string }) => i.id);
    const b = (await chamar('GET', 'usuarios', adminB)).itens.map((i: { id: string }) => i.id);
    expect(a).toContain(U.vendedor1);
    expect(a).not.toContain(B.usuarios.vendedor);
    expect(b.sort()).toEqual([B.usuarios.admin, B.usuarios.vendedor].sort());
  });

  it('RN-CORE-04: o supervisor lista só a própria equipe e não vê o superior (gerente) que está fora do escopo', async () => {
    const r = (await chamar('GET', 'usuarios', supervisor)).itens as Array<{ id: string; superior_id: string | null }>;
    expect(r.map((i) => i.id).sort()).toEqual([U.supervisor, U.vendedor1, U.promotor].sort());
    expect(r.find((i) => i.id === U.supervisor)?.superior_id).toBeNull();
    expect(r.find((i) => i.id === U.vendedor1)?.superior_id).toBe(U.supervisor);
  });

  it('RF-CORE-02: o admin vê o superior derivado da equipe e filtra por perfil e busca', async () => {
    const r = (await chamar('GET', 'usuarios', admin, { query: { perfil: 'supervisor' } })).itens as Array<{ id: string; superior_id: string | null }>;
    expect(r.map((i) => i.id)).toContain(U.supervisor);
    expect(r.find((i) => i.id === U.supervisor)?.superior_id).toBe(U.gerente);
    const busca = (await chamar('GET', 'usuarios', admin, { query: { q: '%%%nao-existe' } })).itens;
    expect(busca).toEqual([]);
  });

  it('RF-CORE-02: criar, 409 em e-mail e external_id duplicados (índices reais) e auditoria sem dado sensível', async () => {
    // T-0094: a resposta do POST leva `email_acesso` (CriarUsuarioRespostaSchema)
    const criado = CriarUsuarioRespostaSchema.parse(await chamar('POST', 'usuarios', admin, { corpo: novo('a1') }));
    expect(criado).toMatchObject({ email: 'teste.a1@exemplo.com.br', ativo: true, external_id: 'T0067-a1' });
    await expect(chamar('POST', 'usuarios', admin, { corpo: novo('a1', { external_id: 'T0067-outro' }) })).rejects.toMatchObject({ status: 409, codigo: 'USUARIO_EMAIL_DUPLICADO' });
    await expect(chamar('POST', 'usuarios', admin, { corpo: novo('a2', { external_id: 'T0067-a1' }) })).rejects.toMatchObject({ status: 409, codigo: 'USUARIO_EXTERNAL_ID_DUPLICADO' });
    const [a] = await auditorias('usuario.criar', criado.id);
    expect(a).toBeDefined();
    expect(JSON.stringify(a)).not.toContain(SENHA);
    expect(JSON.stringify(a)).not.toContain('argon2');
    const h = await comTenant(pool, A.tenantId, async (c) => (await c.query<{ senha_hash: string }>('select senha_hash from core.usuario where id = $1', [criado.id])).rows[0]!.senha_hash);
    expect(h).toMatch(/^\$argon2id\$/);
  });

  it('RN-CORE-32: o tenant B não cadastra e-mail vivo de outra empresa (409 USUARIO_EMAIL_EM_OUTRA_EMPRESA) e nada é gravado', async () => {
    await chamar('POST', 'usuarios', admin, { corpo: novo('ee1') });
    await expect(chamar('POST', 'usuarios', adminB, { corpo: novo('ee1', {}, B.tenantId) })).rejects.toMatchObject({
      status: 409,
      codigo: 'USUARIO_EMAIL_EM_OUTRA_EMPRESA',
      message: 'Este e-mail já está em uso em outra empresa. Use outro e-mail.',
    });
    const n = await comTenant(pool, B.tenantId, async (c) => (await c.query<{ n: string }>("select count(*)::text as n from core.usuario where email = 'teste.ee1@exemplo.com.br'")).rows[0]!.n);
    expect(n).toBe('0');
  });

  it('RF-CORE-01: desativar corta a PRÓXIMA requisição do mesmo token, revoga a sessão e audita; reativar devolve o acesso', async () => {
    const criado = await chamar('POST', 'usuarios', admin, { corpo: novo('b1') });
    const segredo = 'segredo-de-teste-com-mais-de-32-caracteres!!';
    const auth = criarAutenticacao({ segredo: () => segredo });
    const agora = new Date();
    const token = assinarAcesso({ sub: criado.id, tid: A.tenantId, perfil: 'vendedor' }, agora, new Date(agora.getTime() + 15 * 60_000), segredo);
    const entrar = () => auth.autenticar({ authorization: `Bearer ${token}` }, acesso, agora);
    await comTenant(pool, A.tenantId, (c) =>
      c.query("insert into core.sessao (tenant_id, usuario_id, familia_id, token_hash, expira_em) values ($1, $2, gen_random_uuid(), $3, now() + interval '1 day')", [A.tenantId, criado.id, TOKEN_HASH_SESSAO]),
    );
    expect((await entrar())?.id).toBe(criado.id);

    await chamar('PUT', 'usuarios/:id/ativo', admin, { params: { id: criado.id }, corpo: { ativo: false } });
    expect(await entrar()).toBeNull();
    const revogada = await comTenant(pool, A.tenantId, async (c) => (await c.query<{ revogado_em: Date | null }>("select revogado_em from core.sessao where token_hash = $1", [TOKEN_HASH_SESSAO])).rows[0]!.revogado_em);
    expect(revogada).not.toBeNull();
    expect(await auditorias('usuario.desativar', criado.id)).toHaveLength(1);
    const apagado = await comTenant(pool, A.tenantId, async (c) => (await c.query<{ deleted_at: Date | null }>('select deleted_at from core.usuario where id = $1', [criado.id])).rows[0]!.deleted_at);
    expect(apagado).toBeNull(); // nunca apaga

    await chamar('PUT', 'usuarios/:id/ativo', admin, { params: { id: criado.id }, corpo: { ativo: true } });
    // ADR 0032 §4 / T-0094: a desativação sobe a sessao_versao; o MESMO token não volta, um token novo (sv atual) entra
    expect(await entrar()).toBeNull();
    const sv = await comTenant(pool, A.tenantId, async (c) => (await c.query<{ sessao_versao: number }>('select sessao_versao from core.usuario where id = $1', [criado.id])).rows[0]!.sessao_versao);
    const novoToken = assinarAcesso({ sub: criado.id, tid: A.tenantId, perfil: 'vendedor', sv }, agora, new Date(agora.getTime() + 15 * 60_000), segredo);
    expect((await auth.autenticar({ authorization: `Bearer ${novoToken}` }, acesso, agora))?.id).toBe(criado.id);
  });

  it('RF-CORE-01: redefinir senha troca o hash, marca trocar_senha e audita sem senha', async () => {
    const criado = await chamar('POST', 'usuarios', admin, { corpo: novo('c1') });
    const hash = (id: string) => comTenant(pool, A.tenantId, async (c) => (await c.query<{ senha_hash: string }>('select senha_hash from core.usuario where id = $1', [id])).rows[0]!.senha_hash);
    const antes = await hash(criado.id);
    await chamar('PUT', 'usuarios/:id/senha', admin, { params: { id: criado.id }, corpo: { senha: 'Outra@Senha456' } });
    expect(await hash(criado.id)).not.toBe(antes);
    const [a] = await auditorias('usuario.senha_redefinir', criado.id);
    expect(JSON.stringify(a)).toContain('trocar_senha');
    expect(JSON.stringify(a)).not.toContain('argon2');
  });

  it('RN-CORE-58: redefinir senha / enviar acesso recusa o usuário provisório (sem e-mail) com 422 USUARIO_SEM_EMAIL; o usuário real segue', async () => {
    const prov = await chamar('POST', 'usuarios', admin, { corpo: novo('prov1') });
    await comTenant(pool, A.tenantId, (c) => c.query('update core.usuario set email = $2 where id = $1', [prov.id, 'erp-70726f7631@sem-email.invalid']));
    const hash = (id: string) => comTenant(pool, A.tenantId, async (c) => (await c.query<{ senha_hash: string }>('select senha_hash from core.usuario where id = $1', [id])).rows[0]!.senha_hash);
    const antes = await hash(prov.id);
    await expect(chamar('PUT', 'usuarios/:id/senha', admin, { params: { id: prov.id }, corpo: { senha: 'Outra@Senha456' } })).rejects.toMatchObject({ status: 422, codigo: 'USUARIO_SEM_EMAIL', message: 'Informe o e-mail do usuário antes de enviar o acesso.' });
    expect(await hash(prov.id)).toBe(antes);
    const real = await chamar('POST', 'usuarios', admin, { corpo: novo('real1') });
    await expect(chamar('PUT', 'usuarios/:id/senha', admin, { params: { id: real.id }, corpo: { senha: 'Outra@Senha456' } })).resolves.toMatchObject({ ok: true });
  });

  it('RF-CORE-02: o admin não desativa a si mesmo (nos dois tenants)', async () => {
    await expect(chamar('PUT', 'usuarios/:id/ativo', admin, { params: { id: U.admin }, corpo: { ativo: false } })).rejects.toMatchObject({ codigo: 'USUARIO_AUTODESATIVACAO' });
    await expect(chamar('PUT', 'usuarios/:id/ativo', adminB, { params: { id: B.usuarios.admin }, corpo: { ativo: false } })).rejects.toMatchObject({ codigo: 'USUARIO_AUTODESATIVACAO' });
  });

  it('RN-CORE-05: o admin do tenant A não enxerga nem altera usuário do tenant B (404 pelo RLS)', async () => {
    await expect(chamar('PUT', 'usuarios/:id', admin, { params: { id: B.usuarios.vendedor }, corpo: { nome: 'Invasor' } })).rejects.toMatchObject({ status: 404 });
  });
});
