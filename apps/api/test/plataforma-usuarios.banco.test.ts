/**
 * T-0161 — Gestão de operadores da plataforma (`/v1/plataforma/usuarios*`) × Postgres real (migração 0137):
 * - GET /v1/plataforma/usuarios lista operadores sem expor senha_hash;
 * - POST /v1/plataforma/usuarios cria Administrador/Analista com hash argon2id (409 para e-mail duplicado);
 * - PATCH /v1/plataforma/usuarios/:id edita nome/e-mail/perfil;
 * - POST /v1/plataforma/usuarios/:id/situacao inativa e reativa;
 * - POST /v1/plataforma/usuarios/:id/redefinir-senha troca a senha;
 * - Hierarquia e D3: Analista e admin_cliente não escrevem (403); Master nunca é editado/inativado (403).
 */
import { randomUUID } from 'node:crypto';
import { DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import {
  ListaUsuariosPlataformaSchema,
  RedefinirSenhaUsuarioPlataformaRespostaSchema,
  ROTA_PORTAL_USUARIOS,
  UsuarioPlataformaSchema,
  type AcessoPortalAutenticado,
} from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { criarBancoApp, criarBancoPortal } from '../src/banco';

const HASH = '$argon2id$v=19$m=1,t=1,p=1$b3V0cm8$b3V0cm9oYXNo';
const B = DOIS_TENANTS.B;

describe.skipIf(semBanco() || !banco().urlPortal)('T-0161 — API × Postgres: usuários da plataforma (/v1/plataforma/usuarios, 0137)', () => {
  let app: pg.Pool;
  let admin: pg.Pool;
  let portal: pg.Pool;
  const sufixo = randomUUID().slice(0, 8);
  const idsCriados: string[] = [];
  let quemMaster: Extract<AcessoPortalAutenticado, { tipo: 'super_admin' }>;
  let quemAnalista: Extract<AcessoPortalAutenticado, { tipo: 'super_admin' }>;
  let quemCli: AcessoPortalAutenticado;

  beforeAll(async () => {
    app = new pg.Pool({ connectionString: banco().urlApp, max: 2 });
    admin = new pg.Pool({ connectionString: banco().urlAdmin, max: 1 });
    portal = new pg.Pool({ connectionString: banco().urlPortal!, max: 2 });

    const criarSa = async (prefixo: string, perfil: 'superadmin' | 'consulta_equipe') => {
      const r = (
        await admin.query<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [
          JSON.stringify({ acao: 'criar', email: `${prefixo}.u161.${sufixo}@macuxi.exemplo`, nome: `SA ${prefixo}`, senha_hash: HASH }),
        ])
      ).rows[0]!.r;
      idsCriados.push(r.super_admin_id);
      await admin.query('update plataforma.super_admin set perfil_plataforma = $1 where id = $2', [perfil, r.super_admin_id]);
      const abriu = await portal.query<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [
        JSON.stringify({ tipo: 'super_admin', super_admin_id: r.super_admin_id }),
      ]);
      return { tipo: 'super_admin' as const, id: r.super_admin_id, sessao_id: abriu.rows[0]!.sessao_id };
    };

    quemMaster = await criarSa('master', 'superadmin');
    quemAnalista = await criarSa('analista', 'consulta_equipe');

    const abriuCli = await portal.query<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [
      JSON.stringify({ tipo: 'admin_cliente', empresas: [{ tenant_id: B.tenantId, usuario_id: B.usuarios.admin, sessao_versao: 0 }] }),
    ]);
    quemCli = { tipo: 'admin_cliente', sessao_id: abriuCli.rows[0]!.sessao_id, empresa: { tenant_id: B.tenantId, usuario_id: B.usuarios.admin } };
  });

  afterAll(async () => {
    if (idsCriados.length > 0) {
      await admin.query('update plataforma.portal_sessao set revogada_em = now() where super_admin_id = any($1::uuid[])', [idsCriados]);
      await admin.query('update plataforma.super_admin set ativo = false, deleted_at = now() where id = any($1::uuid[])', [idsCriados]);
    }
    await Promise.all([app?.end(), admin?.end(), portal?.end()]);
  });

  const criarApi = () =>
    createApp({
      banco: criarBancoApp(app),
      bancoPortal: criarBancoPortal(portal),
      autenticarPortal: async (h) =>
        h['x-quem'] === 'master' ? quemMaster : h['x-quem'] === 'analista' ? quemAnalista : h['x-quem'] === 'cli' ? quemCli : null,
      modulos: [],
    });

  it('Master cria, lista, edita, altera situação e redefine senha; e-mail duplicado = 409; Analista e cliente bloqueados na escrita', async () => {
    const api = criarApi();
    try {
      // admin_cliente nunca acessa
      const cliGet = await api.inject({ method: 'GET', url: ROTA_PORTAL_USUARIOS, headers: { 'x-quem': 'cli' } });
      expect(cliGet.statusCode).toBe(403);

      // Master cria operador
      const emailNovo = `operador.${sufixo}@macuxi.exemplo`;
      const semEspecial = await api.inject({
        method: 'POST',
        url: ROTA_PORTAL_USUARIOS,
        headers: { 'x-quem': 'master' },
        payload: { nome: 'Duda Operadora', email: emailNovo, perfil: 'administrador', senha: 'Exemplo123' },
      });
      expect(semEspecial.statusCode).toBe(400);
      expect(semEspecial.body).not.toContain('Exemplo123');
      const post = await api.inject({
        method: 'POST',
        url: ROTA_PORTAL_USUARIOS,
        headers: { 'x-quem': 'master' },
        payload: { nome: 'Duda Operadora', email: emailNovo, perfil: 'administrador', senha: 'SenhaInicial123!' },
      });
      expect(post.statusCode, post.body).toBe(201);
      const criado = UsuarioPlataformaSchema.parse(post.json());
      idsCriados.push(criado.id);
      expect(criado).toMatchObject({ nome: 'Duda Operadora', email: emailNovo, perfil: 'administrador', ativo: true });
      expect(post.body).not.toContain('SenhaInicial123!');
      expect(post.body).not.toContain('argon2id');

      // E-mail duplicado -> 409
      const dup = await api.inject({
        method: 'POST',
        url: ROTA_PORTAL_USUARIOS,
        headers: { 'x-quem': 'master' },
        payload: { nome: 'Outra', email: emailNovo, perfil: 'consulta_equipe', senha: 'SenhaInicial123!' },
      });
      expect(dup.statusCode).toBe(409);

      // Analista pode listar (ver = true), mas não criar (403)
      const listAna = await api.inject({ method: 'GET', url: ROTA_PORTAL_USUARIOS, headers: { 'x-quem': 'analista' } });
      expect(listAna.statusCode).toBe(200);
      const lista = ListaUsuariosPlataformaSchema.parse(listAna.json());
      expect(lista.usuarios.some((u) => u.id === criado.id)).toBe(true);

      const postAna = await api.inject({
        method: 'POST',
        url: ROTA_PORTAL_USUARIOS,
        headers: { 'x-quem': 'analista' },
        payload: { nome: 'Proibido', email: `proibido.${sufixo}@macuxi.exemplo`, perfil: 'consulta_equipe', senha: 'SenhaInicial123!' },
      });
      expect(postAna.statusCode).toBe(403);

      // Master edita
      const patch = await api.inject({
        method: 'PATCH',
        url: `${ROTA_PORTAL_USUARIOS}/${criado.id}`,
        headers: { 'x-quem': 'master' },
        payload: { nome: 'Duda Analista', perfil: 'consulta_equipe' },
      });
      expect(patch.statusCode, patch.body).toBe(200);
      expect(UsuarioPlataformaSchema.parse(patch.json())).toMatchObject({ nome: 'Duda Analista', perfil: 'consulta_equipe' });

      // Master inativa e reativa
      const inat = await api.inject({
        method: 'POST',
        url: `${ROTA_PORTAL_USUARIOS}/${criado.id}/situacao`,
        headers: { 'x-quem': 'master' },
        payload: { ativo: false },
      });
      expect(inat.statusCode).toBe(200);
      expect(UsuarioPlataformaSchema.parse(inat.json()).ativo).toBe(false);

      const reat = await api.inject({
        method: 'POST',
        url: `${ROTA_PORTAL_USUARIOS}/${criado.id}/situacao`,
        headers: { 'x-quem': 'master' },
        payload: { ativo: true },
      });
      expect(reat.statusCode).toBe(200);
      expect(UsuarioPlataformaSchema.parse(reat.json()).ativo).toBe(true);

      // Master redefine senha
      const semLetra = await api.inject({
        method: 'POST',
        url: `${ROTA_PORTAL_USUARIOS}/${criado.id}/redefinir-senha`,
        headers: { 'x-quem': 'master' },
        payload: { senha: '12345678!' },
      });
      expect(semLetra.statusCode).toBe(400);
      expect(semLetra.body).not.toContain('12345678!');
      const red = await api.inject({
        method: 'POST',
        url: `${ROTA_PORTAL_USUARIOS}/${criado.id}/redefinir-senha`,
        headers: { 'x-quem': 'master' },
        payload: { senha: 'NovaSenhaForte456!' },
      });
      expect(red.statusCode, red.body).toBe(200);
      expect(RedefinirSenhaUsuarioPlataformaRespostaSchema.parse(red.json())).toEqual({ ok: true, id: criado.id });

      // Nunca edita o próprio Master (403)
      const self = await api.inject({
        method: 'PATCH',
        url: `${ROTA_PORTAL_USUARIOS}/${quemMaster.id}`,
        headers: { 'x-quem': 'master' },
        payload: { nome: 'AutoEdicao' },
      });
      expect(self.statusCode).toBe(403);
    } finally {
      await api.close();
    }
  });
});
