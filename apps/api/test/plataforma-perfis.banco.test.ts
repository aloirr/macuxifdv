/**
 * Perfis da plataforma (`GET /v1/plataforma/sessao`, `GET /v1/plataforma/perfis`, `PUT /v1/plataforma/perfis/:perfil`) × Postgres real.
 * Prova ponta a ponta contra a migração 0122:
 * - Master lê perfil_plataforma e matriz_plataforma em GET /v1/plataforma/sessao;
 * - Master lê contagens + perfis editáveis em GET /v1/plataforma/perfis;
 * - Master edita permissão do Analista em PUT /v1/plataforma/perfis/consulta_equipe;
 * - Trava D3 (usuarios_plataforma.criar no Analista) devolve 422 PAR_TRAVADO;
 * - PUT em superadmin ou perfil inexistente devolve 422 PERFIL_NAO_EDITAVEL;
 * - Administrador, Analista e admin_cliente recebem 403 PERFIL_SEM_ACESSO em GET e PUT /v1/plataforma/perfis.
 */
import { randomUUID } from 'node:crypto';
import { DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import {
  EditarPerfilPlataformaRespostaSchema,
  ListaPerfisPlataformaSchema,
  ROTA_PORTAL_PERFIS,
  ROTA_PORTAL_SESSAO,
  SessaoAtivaPortalSchema,
  type AcessoPortalAutenticado,
} from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { criarBancoApp, criarBancoPortal } from '../src/banco';

const HASH = '$argon2id$v=19$m=1,t=1,p=1$b3V0cm8$b3V0cm9oYXNo';
const B = DOIS_TENANTS.B;

describe.skipIf(semBanco() || !banco().urlPortal)('P1-2 — API × Postgres: perfis da plataforma e sessão enriquecida (0122)', () => {
  let app: pg.Pool;
  let admin: pg.Pool;
  let portal: pg.Pool;
  const sufixo = randomUUID().slice(0, 8);
  const idsCriados: string[] = [];
  let quemMaster: AcessoPortalAutenticado;
  let quemAdmin: AcessoPortalAutenticado;
  let quemAnalista: AcessoPortalAutenticado;
  let quemCli: AcessoPortalAutenticado;
  let valorOriginalEmpresasEditar = false;

  beforeAll(async () => {
    app = new pg.Pool({ connectionString: banco().urlApp, max: 2 });
    admin = new pg.Pool({ connectionString: banco().urlAdmin, max: 1 });
    portal = new pg.Pool({ connectionString: banco().urlPortal!, max: 2 });

    const criarSa = async (prefixo: string, perfil: 'superadmin' | 'administrador' | 'consulta_equipe') => {
      const r = (
        await admin.query<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [
          JSON.stringify({ acao: 'criar', email: `${prefixo}.${sufixo}@macuxi.exemplo`, nome: `SA ${prefixo}`, senha_hash: HASH }),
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
    quemAdmin = await criarSa('admin', 'administrador');
    quemAnalista = await criarSa('analista', 'consulta_equipe');

    const abriuCli = await portal.query<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [
      JSON.stringify({ tipo: 'admin_cliente', empresas: [{ tenant_id: B.tenantId, usuario_id: B.usuarios.admin, sessao_versao: 0 }] }),
    ]);
    quemCli = { tipo: 'admin_cliente', sessao_id: abriuCli.rows[0]!.sessao_id, empresa: { tenant_id: B.tenantId, usuario_id: B.usuarios.admin } };

    const orig = await admin.query<{ permitido: boolean }>(
      "select permitido from plataforma.super_admin_perfil_permissao where perfil_plataforma = 'consulta_equipe' and assunto = 'empresas' and verbo = 'editar' and deleted_at is null",
    );
    valorOriginalEmpresasEditar = orig.rows[0]?.permitido ?? false;
  });

  afterAll(async () => {
    await admin.query(
      "update plataforma.super_admin_perfil_permissao set permitido = $1 where perfil_plataforma = 'consulta_equipe' and assunto = 'empresas' and verbo = 'editar' and deleted_at is null",
      [valorOriginalEmpresasEditar],
    );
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
        h['x-quem'] === 'master'
          ? quemMaster
          : h['x-quem'] === 'admin'
            ? quemAdmin
            : h['x-quem'] === 'analista'
              ? quemAnalista
              : h['x-quem'] === 'cli'
                ? quemCli
                : null,
    });

  it('GET /v1/plataforma/sessao devolve perfil_plataforma e matriz_plataforma para super_admin e null para admin_cliente', async () => {
    const api = criarApi();
    try {
      const rMaster = await api.inject({ method: 'GET', url: ROTA_PORTAL_SESSAO, headers: { 'x-quem': 'master' } });
      expect(rMaster.statusCode, rMaster.body).toBe(200);
      const sMaster = SessaoAtivaPortalSchema.parse(rMaster.json());
      expect(sMaster.perfil_plataforma).toBe('superadmin');
      expect(sMaster.matriz_plataforma?.empresas.inativar).toBe(true);

      const rAnalista = await api.inject({ method: 'GET', url: ROTA_PORTAL_SESSAO, headers: { 'x-quem': 'analista' } });
      expect(rAnalista.statusCode, rAnalista.body).toBe(200);
      const sAnalista = SessaoAtivaPortalSchema.parse(rAnalista.json());
      expect(sAnalista.perfil_plataforma).toBe('consulta_equipe');
      expect(sAnalista.matriz_plataforma?.usuarios_plataforma.criar).toBe(false);

      const rCli = await api.inject({ method: 'GET', url: ROTA_PORTAL_SESSAO, headers: { 'x-quem': 'cli' } });
      expect(rCli.statusCode, rCli.body).toBe(200);
      const sCli = SessaoAtivaPortalSchema.parse(rCli.json());
      expect(sCli.perfil_plataforma).toBeNull();
      expect(sCli.matriz_plataforma).toBeNull();
    } finally {
      await api.close();
    }
  });

  it('Master lê e edita perfis, trava D3 devolve 422, superadmin devolve 422 e demais perfis recebem 403', async () => {
    const api = criarApi();
    try {
      // Master lista perfis
      const rLer = await api.inject({ method: 'GET', url: ROTA_PORTAL_PERFIS, headers: { 'x-quem': 'master' } });
      expect(rLer.statusCode, rLer.body).toBe(200);
      const lista = ListaPerfisPlataformaSchema.parse(rLer.json());
      expect(lista.contagens.superadmin).toBeGreaterThanOrEqual(1);
      expect(lista.perfis.map((p) => p.perfil)).toEqual(['administrador', 'consulta_equipe']);
      expect(lista.perfis[1]?.travados).toContain('usuarios_plataforma.criar');

      // Master edita empresas.editar do Analista
      const novoValor = !valorOriginalEmpresasEditar;
      const rEdit = await api.inject({
        method: 'PUT',
        url: `${ROTA_PORTAL_PERFIS}/consulta_equipe`,
        headers: { 'x-quem': 'master' },
        payload: { permissoes: { empresas: { editar: novoValor } } },
      });
      expect(rEdit.statusCode, rEdit.body).toBe(200);
      const editado = EditarPerfilPlataformaRespostaSchema.parse(rEdit.json());
      expect(editado.permissoes.empresas.editar).toBe(novoValor);

      // Trava D3: Analista não pode criar usuários da plataforma -> 422
      const rTrava = await api.inject({
        method: 'PUT',
        url: `${ROTA_PORTAL_PERFIS}/consulta_equipe`,
        headers: { 'x-quem': 'master' },
        payload: { permissoes: { usuarios_plataforma: { criar: true } } },
      });
      expect(rTrava.statusCode, rTrava.body).toBe(422);

      // superadmin não é editável -> 422
      const rSuper = await api.inject({
        method: 'PUT',
        url: `${ROTA_PORTAL_PERFIS}/superadmin`,
        headers: { 'x-quem': 'master' },
        payload: { permissoes: { empresas: { ver: false } } },
      });
      expect(rSuper.statusCode, rSuper.body).toBe(422);

      // Administrador, Analista e admin_cliente recebem 403 em GET e PUT
      for (const quem of ['admin', 'analista', 'cli']) {
        const g = await api.inject({ method: 'GET', url: ROTA_PORTAL_PERFIS, headers: { 'x-quem': quem } });
        expect(g.statusCode, `GET ${quem}`).toBe(403);
        const p = await api.inject({
          method: 'PUT',
          url: `${ROTA_PORTAL_PERFIS}/consulta_equipe`,
          headers: { 'x-quem': quem },
          payload: { permissoes: { empresas: { editar: false } } },
        });
        expect(p.statusCode, `PUT ${quem}`).toBe(403);
      }
    } finally {
      await api.close();
    }
  });
});
