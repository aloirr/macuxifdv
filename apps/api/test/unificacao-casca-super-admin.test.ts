/**
 * Fase FDV-2A — Unificação de Casca e Menu Modular entre Superadmin e BKO:
 * - `GET /v1/me/modulos` com `super_admin` + `x-macuxi-tenant` retorna módulos licenciados da empresa ativa;
 * - isolamento estrito entre 2 tenants sob RLS `acesso.comTenant(tenantId, ...)`;
 * - recusa de `super_admin` sem `x-macuxi-tenant` (400) ou com empresa inexistente/inativa (404);
 * - `admin_cliente` NÃO é alargado para rotas sem `superAdmin: 'aceita'` explícito;
 * - `GET /v1/auditoria`, `GET /v1/me/empresa/logo/:sha256`, `GET /v1/arquivos/:id` (e `/miniatura`) aceitam `super_admin`,
 *   enquanto upload (`PUT /v1/arquivos/:id`) e rotas pessoais/mobile (`/eu/*`, `/visitas/push`, `/trajeto/push`, `/foto-pdv/push`,
 *   `/notificacoes/bko`, `/notificacoes-bko`) permanecem bloqueados.
 */
import { createHash } from 'node:crypto';
import { ROTA_ME_MODULOS } from '@macuxi/core/contracts';
import {
  CABECALHO_TENANT_PLATAFORMA,
  definirModuloApi,
  ROTA_ARQUIVOS,
  ROTA_AUDITORIA,
  ROTA_ME_EMPRESA_LOGO,
  type AcessoPortalAutenticado,
  type ClienteBanco,
  type RotaModulo,
} from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { aceitarSuperAdminPorPadrao, createApp } from '../src/app';
import { criarArmazenamentoEmMemoria } from '../src/arquivos';
import type { BancoApp } from '../src/banco';
import type { FonteMarcaEmpresa } from '../src/empresa-logo';
import type { LicencasTenant } from '../src/licencas';
import type { FontePlataforma } from '../src/plataforma';
import { bancoPortalFalso, LICENCAS_PADRAO, modulosDeTeste, opcoesDeTeste, TENANT, vendedorApi } from './apoio';
import { IMAGENS_TESTE } from './imagens-teste';

const TENANT_A = TENANT;
const TENANT_B = '0a000000-0000-4000-8000-0000000000b2';
const TENANT_INATIVO = '0a000000-0000-4000-8000-0000000000ff';

const SA: AcessoPortalAutenticado = {
  tipo: 'super_admin',
  id: '5a000000-0000-4000-8000-000000000001',
  sessao_id: '5b000000-0000-4000-8000-000000000001',
};
const ADMIN_CLI: AcessoPortalAutenticado = {
  tipo: 'admin_cliente',
  sessao_id: '5b000000-0000-4000-8000-0000000000c1',
  empresa: { tenant_id: TENANT_A, usuario_id: '0b000000-0000-4000-8000-0000000000a1' },
};

const comSA = (tenant?: string) => ({ 'x-quem': 'sa', ...(tenant ? { [CABECALHO_TENANT_PLATAFORMA]: tenant } : {}) });
const comCli = (tenant?: string) => ({ 'x-quem': 'cli', ...(tenant ? { [CABECALHO_TENANT_PLATAFORMA]: tenant } : {}) });

const ARQUIVO_A = '11111111-1111-4111-8111-111111111111';
const PNG_LOGO = Buffer.from(IMAGENS_TESTE.png);
const SHA_LOGO_A = createHash('sha256').update(PNG_LOGO).digest('hex');

function montarAmbiente() {
  const tenantsAtivos = new Set([TENANT_A, TENANT_B]);
  const licencasPorTenant: Record<string, LicencasTenant> = {
    [TENANT_A]: { ativosNoTenant: ['core', 'catalogo', 'vendedor'], parametros: { vendedor: { 'alcada.vendedor_pct': 7 } }, fuso: 'America/Manaus' },
    [TENANT_B]: { ativosNoTenant: ['core', 'catalogo', 'promotor'], parametros: {}, fuso: 'America/Sao_Paulo' },
  };
  const imagem = IMAGENS_TESTE.png;
  const shaImagem = createHash('sha256').update(imagem).digest('hex');
  const chaveArquivoA = `${TENANT_A}/catalogo/2026-12/${ARQUIVO_A}.png`;
  const chaveLogoA = `${TENANT_A}/plataforma/2026-12/${ARQUIVO_A}.png`;
  const armazenamento = criarArmazenamentoEmMemoria();
  void armazenamento.gravar(chaveArquivoA, imagem);
  void armazenamento.gravar(chaveLogoA, PNG_LOGO);

  const AGORA = new Date('2026-12-07T05:00:00.000Z');
  const tenantsChamados: string[] = [];
  const cliente: ClienteBanco = {
    query: async <R>(sql: string, params?: readonly unknown[]) => {
      if (sql.includes('from plataforma.auditoria')) {
        return {
          rows: [
            {
              id: '22222222-2222-4222-8222-222222222222',
              modulo: 'core',
              acao: 'usuario.criado',
              entidade: 'usuario',
              entidade_id: '33333333-3333-4333-8333-333333333333',
              usuario_id: null,
              antes: null,
              depois: { ok: true },
              ocorrido_em: AGORA.toISOString(),
            },
          ] as R[],
          rowCount: 1,
        };
      }
      if (sql.includes('from plataforma.arquivo') && params?.[0] === ARQUIVO_A) {
        return {
          rows: [
            {
              modulo: 'catalogo',
              finalidade: 'foto_produto',
              enviado_por: '0b000000-0000-4000-8000-0000000000a1',
              situacao: 'recebido',
              tipo: 'image/png',
              sha256: shaImagem,
              tamanho_bytes: imagem.length,
              cliente_id: null,
              chave_armazenamento: chaveArquivoA,
              perfis_leitura: null,
            },
          ] as R[],
          rowCount: 1,
        };
      }
      return { rows: [] as R[], rowCount: 0 };
    },
  };
  const bancoApp: { banco: BancoApp; tenants: string[] } = {
    tenants: tenantsChamados,
    banco: {
      verificar: async () => undefined,
      comTenant: async (t, fn) => {
        tenantsChamados.push(t);
        return fn(cliente);
      },
      semTenant: async (fn) => fn(cliente),
      horizonteSync: async () => AGORA,
      instanteSync: async () => AGORA,
    },
  };

  const rotaTenantRls: RotaModulo = {
    metodo: 'GET',
    caminho: 'bko/resumo-tenant',
    carteira: 'nao_se_aplica',
    executar: async (ctx) => ctx.comTenant(async () => ({ tenant_id: ctx.usuario.tenant_id, modulos: ctx.usuario.modulos })),
  };
  const rotaPessoal: RotaModulo = {
    metodo: 'GET',
    caminho: 'eu/perfil',
    carteira: 'nao_se_aplica',
    executar: async () => ({ ok: true }),
  };
  const rotaPushMobile: RotaModulo = {
    metodo: 'POST',
    caminho: 'visitas/push',
    acao: 'pedido.criar',
    carteira: 'nao_se_aplica',
    executar: async () => ({ ok: true }),
  };
  const rotaNega: RotaModulo = {
    metodo: 'GET',
    caminho: 'bko/privada',
    superAdmin: 'nega',
    carteira: 'nao_se_aplica',
    executar: async () => ({ ok: true }),
  };

  const vendedor = definirModuloApi({
    ...vendedorApi,
    rotas: [...(vendedorApi.rotas ?? []), rotaTenantRls, rotaPessoal, rotaPushMobile, rotaNega],
  });

  const fontePlataforma: FontePlataforma = {
    tenantAtivo: async (_sa, tenantId) => tenantsAtivos.has(tenantId),
    listarEmpresas: async () => ({ itens: [] }),
    adminsDaEmpresa: async () => [],
    redefinirSenhaAdmin: async () => ({}),
    provisionar: async () => ({}),
    auditar: async () => undefined,
  };

  const fonteMarca: FonteMarcaEmpresa = {
    marca: async () => ({ tenant_id: TENANT_A, razao_social: 'A', nome_fantasia: 'A', logo: null }),
    gravarNome: async () => ({ tenant_id: TENANT_A, razao_social: 'A', nome_fantasia: 'A', logo: null }),
    gravarLogo: async () => ({ tenant_id: TENANT_A, razao_social: 'A', nome_fantasia: 'A', logo: null, chave_anterior: null }),
    removerLogo: async () => ({ tenant_id: TENANT_A, razao_social: 'A', nome_fantasia: 'A', logo: null, chave_anterior: null }),
    gravarOcultarMarca: async () => ({ tenant_id: TENANT_A, razao_social: 'A', nome_fantasia: 'A', logo: null }),
    logoDoTenant: async () => ({ tipo: 'image/png', sha256: SHA_LOGO_A, chave: chaveLogoA }),
  };

  const app = createApp(
    opcoesDeTeste(
      { ...LICENCAS_PADRAO, perfil: { ...LICENCAS_PADRAO.perfil, admin: ['core', 'catalogo', 'vendedor'] } },
      {
        modulos: modulosDeTeste({ vendedor }),
        banco: bancoApp.banco,
        bancoPortal: bancoPortalFalso().banco,
        arquivos: armazenamento,
        fonteMarca,
        plataforma: fontePlataforma,
        autenticarPortal: async (h) => (h['x-quem'] === 'sa' ? SA : h['x-quem'] === 'cli' ? ADMIN_CLI : null),
        licencasTenant: async (t) => licencasPorTenant[t] ?? { ativosNoTenant: ['core'], parametros: {}, fuso: 'America/Manaus' },
      },
    ),
  );

  return { app, bancoApp, imagem };
}

describe('Fase FDV-2A — Unificação de Casca (super_admin + RLS + isolamento)', () => {
  it('GET /v1/me/modulos com super_admin + x-macuxi-tenant retorna módulos licenciados da empresa ativa e isola 2 tenants', async () => {
    const { app } = montarAmbiente();

    const rA = await app.inject({ method: 'GET', url: ROTA_ME_MODULOS, headers: comSA(TENANT_A) });
    expect(rA.statusCode, rA.body).toBe(200);
    const modulosA = (rA.json().modulos as Array<{ id: string; parametros: Record<string, unknown> }>).map((m) => m.id);
    expect(modulosA).toEqual(expect.arrayContaining(['core', 'catalogo', 'vendedor']));
    expect(modulosA).not.toContain('promotor');
    expect((rA.json().modulos as Array<{ id: string; parametros: Record<string, unknown> }>).find((m) => m.id === 'vendedor')?.parametros).toMatchObject({
      'alcada.vendedor_pct': 7,
    });

    const rB = await app.inject({ method: 'GET', url: ROTA_ME_MODULOS, headers: comSA(TENANT_B) });
    expect(rB.statusCode, rB.body).toBe(200);
    const modulosB = (rB.json().modulos as Array<{ id: string }>).map((m) => m.id);
    expect(modulosB).toEqual(expect.arrayContaining(['core', 'catalogo', 'promotor']));
    expect(modulosB).not.toContain('vendedor');
  });

  it('GET /v1/me/modulos recusa super_admin sem x-macuxi-tenant (400) e com empresa inexistente/inativa (404)', async () => {
    const { app } = montarAmbiente();
    const sem = await app.inject({ method: 'GET', url: ROTA_ME_MODULOS, headers: comSA() });
    expect([sem.statusCode, sem.json().codigo]).toEqual([400, 'TENANT_OBRIGATORIO']);

    const inativo = await app.inject({ method: 'GET', url: ROTA_ME_MODULOS, headers: comSA(TENANT_INATIVO) });
    expect([inativo.statusCode, inativo.json().codigo]).toEqual([404, 'TENANT_NAO_ENCONTRADO']);
  });

  it('isolamento entre 2 tenants sob RLS comTenant e licença de módulo no tenant', async () => {
    const { app, bancoApp } = montarAmbiente();

    const rA = await app.inject({ method: 'GET', url: '/v1/vendedor/bko/resumo-tenant', headers: comSA(TENANT_A) });
    expect(rA.statusCode, rA.body).toBe(200);
    expect(rA.json().tenant_id).toBe(TENANT_A);
    expect(bancoApp.tenants).toEqual([TENANT_A]);

    // TENANT_B não tem licença do módulo 'vendedor' -> 403 MODULO_INATIVO sem abrir comTenant do módulo
    const rB = await app.inject({ method: 'GET', url: '/v1/vendedor/bko/resumo-tenant', headers: comSA(TENANT_B) });
    expect([rB.statusCode, rB.json().codigo]).toEqual([403, 'MODULO_INATIVO']);
    expect(bancoApp.tenants).toEqual([TENANT_A]);
  });

  it('REGRA CRÍTICA: admin_cliente NÃO ganha acesso a rotas extras sem superAdmin: "aceita" explícito', async () => {
    const { app } = montarAmbiente();

    // GET /v1/me/modulos declarou superAdmin: 'aceita' -> admin_cliente entra na sua empresa e é barrado em outra
    expect((await app.inject({ method: 'GET', url: ROTA_ME_MODULOS, headers: comCli(TENANT_A) })).statusCode).toBe(200);
    const outra = await app.inject({ method: 'GET', url: ROTA_ME_MODULOS, headers: comCli(TENANT_B) });
    expect([outra.statusCode, outra.json().codigo]).toEqual([403, 'EMPRESA_NAO_PERMITIDA']);

    // Rota de módulo sem superAdmin explícito: super_admin entra (200), admin_cliente segue recusado (401)
    expect((await app.inject({ method: 'GET', url: '/v1/vendedor/bko/resumo-tenant', headers: comSA(TENANT_A) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/v1/vendedor/bko/resumo-tenant', headers: comCli(TENANT_A) })).statusCode).toBe(401);
  });

  it('auditoria, logo do tenant e leitura/miniatura de arquivos aceitam super_admin sob RLS; upload segue bloqueado (401)', async () => {
    const { app, bancoApp, imagem } = montarAmbiente();

    const aud = await app.inject({ method: 'GET', url: ROTA_AUDITORIA, headers: comSA(TENANT_A) });
    expect(aud.statusCode, aud.body).toBe(200);
    expect(aud.json().itens).toHaveLength(1);

    const logo = await app.inject({ method: 'GET', url: `${ROTA_ME_EMPRESA_LOGO}/${SHA_LOGO_A}`, headers: comSA(TENANT_A) });
    expect(logo.statusCode).toBe(200);
    expect(logo.rawPayload.equals(PNG_LOGO)).toBe(true);

    const arq = await app.inject({ method: 'GET', url: `${ROTA_ARQUIVOS}/${ARQUIVO_A}`, headers: comSA(TENANT_A) });
    expect(arq.statusCode).toBe(200);
    expect(arq.rawPayload.equals(Buffer.from(imagem))).toBe(true);

    const mini = await app.inject({ method: 'GET', url: `${ROTA_ARQUIVOS}/${ARQUIVO_A}/miniatura`, headers: comSA(TENANT_A) });
    expect(mini.statusCode).toBe(200);

    // Upload NÃO é aberto ao super_admin (enviado_por tem FK para core.usuario NOT NULL)
    const upload = await app.inject({
      method: 'PUT',
      url: `${ROTA_ARQUIVOS}/${ARQUIVO_A}`,
      headers: { ...comSA(TENANT_A), 'content-type': 'image/jpeg' },
      payload: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    });
    expect(upload.statusCode).toBe(401);

    expect(bancoApp.tenants.every((t) => t === TENANT_A)).toBe(true);
    expect(bancoApp.tenants.length).toBeGreaterThanOrEqual(4);
  });

  it('aceitarSuperAdminPorPadrao bloqueia rotas pessoais/mobile e superAdmin: "nega", liberando rotas BKO comuns', () => {
    expect(aceitarSuperAdminPorPadrao({ caminho: 'clientes' })).toBe(true);
    expect(aceitarSuperAdminPorPadrao({ caminho: 'pedidos/:id' })).toBe(true);
    expect(aceitarSuperAdminPorPadrao({ caminho: 'bko/resumo', superAdmin: 'nega' })).toBe(false);
    expect(aceitarSuperAdminPorPadrao({ caminho: 'bko/resumo', superAdmin: 'aceita' })).toBe(false);
    expect(aceitarSuperAdminPorPadrao({ caminho: 'eu/perfil' })).toBe(false);
    expect(aceitarSuperAdminPorPadrao({ caminho: 'eu/avatar' })).toBe(false);
    expect(aceitarSuperAdminPorPadrao({ caminho: 'visitas/push' })).toBe(false);
    expect(aceitarSuperAdminPorPadrao({ caminho: 'trajeto/push' })).toBe(false);
    expect(aceitarSuperAdminPorPadrao({ caminho: 'foto-pdv/push' })).toBe(false);
    expect(aceitarSuperAdminPorPadrao({ caminho: 'dispositivos/atual/push' })).toBe(false);
    expect(aceitarSuperAdminPorPadrao({ caminho: 'notificacoes/bko' })).toBe(false);
    expect(aceitarSuperAdminPorPadrao({ caminho: 'notificacoes/bko/:id/lida' })).toBe(false);
    expect(aceitarSuperAdminPorPadrao({ caminho: 'notificacoes-bko' })).toBe(false);
  });

  it('rotas pessoais/mobile e superAdmin "nega" recusam super_admin com 401', async () => {
    const { app } = montarAmbiente();
    expect((await app.inject({ method: 'GET', url: '/v1/vendedor/eu/perfil', headers: comSA(TENANT_A) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/v1/vendedor/visitas/push', headers: comSA(TENANT_A), payload: {} })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/v1/vendedor/bko/privada', headers: comSA(TENANT_A) })).statusCode).toBe(401);
  });
});
