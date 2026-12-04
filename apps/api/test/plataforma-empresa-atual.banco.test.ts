/**
 * Sessão ativa e troca de empresa do portal (`GET /v1/plataforma/sessao` e `PATCH /v1/plataforma/empresa-atual`) × Postgres real.
 * Prova que:
 * - `super_admin` lê empresas via `macuxi_portal` (`sa_listar_tenants` + `sa_quem_sou`) e aplica fallback em ordem alfabética pt-BR;
 * - `admin_cliente` fica estritamente limitado às empresas autorizadas na sessão e recebe 403 `PERFIL_SEM_ACESSO` no PATCH;
 * - `super_admin` persiste `ultima_empresa_id` via `sa_definir_ultima_empresa` (0121) e relê em `GET /v1/plataforma/sessao`.
 */
import { randomUUID } from 'node:crypto';
import { DOIS_TENANTS } from '@macuxi/db/teste';
import { banco, semBanco } from '@macuxi/db/teste/estado';
import {
  ROTA_PORTAL_EMPRESA_ATUAL,
  ROTA_PORTAL_SESSAO,
  SessaoAtivaPortalSchema,
  type AcessoPortalAutenticado,
} from '@macuxi/platform-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { criarBancoApp, criarBancoPortal } from '../src/banco';

const HASH = '$argon2id$v=19$m=1,t=1,p=1$b3V0cm8$b3V0cm9oYXNo';
const A = DOIS_TENANTS.A;
const B = DOIS_TENANTS.B;

describe.skipIf(semBanco() || !banco().urlPortal)('T-0226 / RN-CORE-98 — API × Postgres: sessão ativa e empresa atual do portal', () => {
  let app: pg.Pool;
  let admin: pg.Pool;
  let portal: pg.Pool;
  const sufixo = randomUUID().slice(0, 8);
  const codA = `00a-${sufixo}`;
  let tenantA = '';
  let quemSa: AcessoPortalAutenticado;
  let quemCli: AcessoPortalAutenticado;
  let quemCliSemEmpresa: AcessoPortalAutenticado;

  beforeAll(async () => {
    app = new pg.Pool({ connectionString: banco().urlApp, max: 2 });
    admin = new pg.Pool({ connectionString: banco().urlAdmin, max: 1 });
    portal = new pg.Pool({ connectionString: banco().urlPortal!, max: 2 });

    tenantA = (
      await admin.query<{ id: string }>(
        'insert into plataforma.tenant (codigo, nome, status) values ($1, $2, $3) returning id',
        [codA, '000 Águia Paridade Ltda', 'ativo'],
      )
    ).rows[0]!.id;

    const sa = (
      await admin.query<{ r: { super_admin_id: string } }>('select plataforma.criar_super_admin($1::jsonb) as r', [
        JSON.stringify({ acao: 'criar', email: `sa.${sufixo}@macuxi.exemplo`, nome: 'Super Admin Paridade', senha_hash: HASH }),
      ])
    ).rows[0]!.r;
    const abriuSa = await portal.query<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [
      JSON.stringify({ tipo: 'super_admin', super_admin_id: sa.super_admin_id }),
    ]);
    quemSa = { tipo: 'super_admin', id: sa.super_admin_id, sessao_id: abriuSa.rows[0]!.sessao_id };

    const abriuCli = await portal.query<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [
      JSON.stringify({ tipo: 'admin_cliente', empresas: [{ tenant_id: B.tenantId, usuario_id: B.usuarios.admin, sessao_versao: 0 }] }),
    ]);
    quemCli = { tipo: 'admin_cliente', sessao_id: abriuCli.rows[0]!.sessao_id, empresa: { tenant_id: B.tenantId, usuario_id: B.usuarios.admin } };

    const abriuCliSem = await portal.query<{ sessao_id: string }>('select * from plataforma.sa_abrir_sessao_portal($1::jsonb)', [
      JSON.stringify({
        tipo: 'admin_cliente',
        empresas: [
          { tenant_id: A.tenantId, usuario_id: A.usuarios.admin, sessao_versao: 0 },
          { tenant_id: B.tenantId, usuario_id: B.usuarios.admin, sessao_versao: 0 },
        ],
      }),
    ]);
    quemCliSemEmpresa = { tipo: 'admin_cliente', sessao_id: abriuCliSem.rows[0]!.sessao_id, empresa: null };
  });

  afterAll(async () => {
    if (tenantA) {
      await admin.query("update plataforma.tenant set status = 'encerrado' where id = $1", [tenantA]);
      await admin.query('select * from plataforma.excluir_tenant($1, $2)', [tenantA, codA]);
    }
    await Promise.all([app?.end(), admin?.end(), portal?.end()]);
  });

  it('super_admin resolve 1ª empresa ativa pt-BR e admin_cliente reflete sessão viva e é recusado no PATCH empresa-atual', async () => {
    const api = createApp({
      banco: criarBancoApp(app),
      bancoPortal: criarBancoPortal(portal),
      autenticarPortal: async (h) =>
        h['x-quem'] === 'sa' ? quemSa : h['x-quem'] === 'cli' ? quemCli : h['x-quem'] === 'cli-sem' ? quemCliSemEmpresa : null,
    });
    try {
      const rSa = await api.inject({ method: 'GET', url: ROTA_PORTAL_SESSAO, headers: { 'x-quem': 'sa' } });
      expect(rSa.statusCode, rSa.body).toBe(200);
      const sessaoSa = SessaoAtivaPortalSchema.parse(rSa.json());
      expect(sessaoSa.tipo).toBe('super_admin');
      expect(sessaoSa.empresa?.id).toBe(tenantA);
      expect(sessaoSa.usuario?.nome).toBe('Super Admin Paridade');

      // admin_cliente com empresa selecionada na sessão
      const rCli = await api.inject({ method: 'GET', url: ROTA_PORTAL_SESSAO, headers: { 'x-quem': 'cli' } });
      expect(rCli.statusCode, rCli.body).toBe(200);
      const sessaoCli = SessaoAtivaPortalSchema.parse(rCli.json());
      expect(sessaoCli.empresa?.id).toBe(B.tenantId);
      expect(sessaoCli.empresas.map((e) => e.id)).toEqual([B.tenantId]);

      // admin_cliente com empresa === null na sessão nunca inventa empresa em memória
      const rCliSem = await api.inject({ method: 'GET', url: ROTA_PORTAL_SESSAO, headers: { 'x-quem': 'cli-sem' } });
      expect(rCliSem.statusCode, rCliSem.body).toBe(200);
      const sessaoCliSem = SessaoAtivaPortalSchema.parse(rCliSem.json());
      expect(sessaoCliSem.empresa).toBeNull();
      expect(sessaoCliSem.empresas.map((e) => e.id).sort()).toEqual([A.tenantId, B.tenantId].sort());

      // PATCH /v1/plataforma/empresa-atual recusa admin_cliente (usa POST /v1/plataforma/auth/empresa que reemite JWT)
      for (const tenantId of [tenantA, B.tenantId]) {
        const negado = await api.inject({
          method: 'PATCH',
          url: ROTA_PORTAL_EMPRESA_ATUAL,
          headers: { 'x-quem': 'cli' },
          payload: { tenant_id: tenantId },
        });
        expect([negado.statusCode, negado.json().codigo, negado.json().mensagem]).toEqual([
          403,
          'PERFIL_SEM_ACESSO',
          'Use a troca de empresa da sessão para alternar de empresa.',
        ]);
      }

      // super_admin persiste ultima_empresa_id via sa_definir_ultima_empresa (0121) e relê no GET /sessao
      const saPatch = await api.inject({
        method: 'PATCH',
        url: ROTA_PORTAL_EMPRESA_ATUAL,
        headers: { 'x-quem': 'sa' },
        payload: { tenant_id: B.tenantId },
      });
      expect(saPatch.statusCode, saPatch.body).toBe(200);
      expect(saPatch.json().empresa.id).toBe(B.tenantId);

      const rSaDepois = await api.inject({ method: 'GET', url: ROTA_PORTAL_SESSAO, headers: { 'x-quem': 'sa' } });
      expect(rSaDepois.statusCode, rSaDepois.body).toBe(200);
      expect(SessaoAtivaPortalSchema.parse(rSaDepois.json()).empresa?.id).toBe(B.tenantId);
    } finally {
      await api.close();
    }
  });
});
