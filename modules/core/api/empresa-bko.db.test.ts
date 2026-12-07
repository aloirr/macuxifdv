import { semBanco } from '@macuxi/db/teste/estado';
import { criarPermissoes, verificarAcao, type RotaModulo } from '@macuxi/platform-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EmpresaCadastroGravarSchema,
  EmpresaDadosSchema,
  LicencasDaEmpresaSchema,
  LicencasEstadoSchema,
} from '../contracts';
import { manifest } from '../manifest';
import { A, AmbienteBanco, B } from './apoio-teste-t0170';
import { rotasDeInicioBko } from './inicio-bko';
import { rotasDeLicencas } from './licencas';
import { rotasDeNotificacoesBko } from './notificacoes-bko';
import { rotasDeUsuarioAcesso } from './usuario-acesso';

const SUPER_ADMIN_FASE_2B = '0f2b0000-0000-4000-8000-000000000099';
const SESSAO_SUPER_ADMIN_2B = '0f2b0000-0000-4000-8000-000000000098';

describe.skipIf(semBanco())('T-0226: Empresa no BKO, acesso.portal e tenant da sessão', () => {
  const amb = new AmbienteBanco();
  const rotas = [...rotasDeUsuarioAcesso, ...rotasDeLicencas, ...rotasDeNotificacoesBko, ...rotasDeInicioBko];
  const permissoes = criarPermissoes([manifest]);
  const ler = (empresa: typeof A | typeof B, caminho: string) => {
    const r = amb.rota(rotas, 'GET', caminho);
    return r.executar({
      ...amb.ctx(amb.usuario(empresa.usuarios.admin, 'admin', empresa.tenantId)),
      params: {},
      query: {},
      corpo: {},
    } as never);
  };
  beforeAll(() => amb.abrir());
  afterAll(() => amb.fechar());

  it('o servidor protege as leituras, a escrita e recusa escolher empresa na requisição', () => {
    for (const r of rotas.filter((r: RotaModulo) => r.caminho.startsWith('empresa/'))) {
      expect(r.superficie).toBe('bko');
      const conta = { id: A.usuarios.admin, tenant_id: A.tenantId, modulos: ['core' as const] };
      expect(verificarAcao({ ...conta, perfil: 'admin' }, permissoes, r.acao!).ok).toBe(true);
      expect(verificarAcao({ ...conta, perfil: 'analista' }, permissoes, r.acao!).ok).toBe(false);
      if (r.query) expect(r.query.safeParse({ tenant_id: B.tenantId }).success).toBe(false);
    }
  });

  it('lê e altera apenas a empresa autenticada, preservando dados de B', async () => {
    const a = EmpresaDadosSchema.parse(await ler(A, 'empresa/dados'));
    const b = EmpresaDadosSchema.parse(await ler(B, 'empresa/dados'));
    expect(a.tenant_id).toBe(A.tenantId);
    expect(b.tenant_id).toBe(B.tenantId);
    expect([a.codigo, a.fuso]).not.toEqual([b.codigo, b.fuso]);
    const corpo = EmpresaCadastroGravarSchema.parse(
      Object.fromEntries(EmpresaCadastroGravarSchema.keyof().options.map((c) => [c, a[c]])),
    );
    expect(EmpresaCadastroGravarSchema.safeParse({ ...corpo, tenant_id: B.tenantId }).success).toBe(false);
    const r = amb.rota(rotas, 'PUT', 'empresa/cadastro');
    const escrever = (dados: typeof corpo) =>
      r.executar({
        ...amb.ctx(amb.usuario(A.usuarios.admin, 'admin')),
        corpo: dados,
        params: {},
        query: {},
      } as never);
    try {
      await escrever({ ...corpo, complemento: 'Teste sintético' });
      expect(await ler(A, 'empresa/dados')).toMatchObject({ complemento: 'Teste sintético', cnpj: a.cnpj });
      expect(await ler(B, 'empresa/dados')).toEqual(b);
    } finally {
      await escrever(corpo);
    }
  });

  it('módulos e usuários ficam no tenant e a listagem da empresa exclui quem não acessa o sistema', async () => {
    const alvo = A.usuarios.vendedor1;
    const usuarios = async (empresa: typeof A | typeof B) =>
      LicencasEstadoSchema.parse(await ler(empresa, 'empresa/licencas/usuarios')).usuarios.map((u) => u.id);
    expect(await usuarios(A)).toContain(alvo);
    expect(await usuarios(B)).not.toContain(alvo);
    const antes = LicencasDaEmpresaSchema.parse(await ler(A, 'empresa/licencas'));
    expect(antes.plano).toBe('PME (fixture)');
    expect(antes.contratadas).toBeNull();
    expect(antes.em_uso).toBeGreaterThan(0);
    try {
      await amb.limpar('update core.usuario set acessa_sistema = false where id = $1', [alvo]);
      expect(await usuarios(A)).not.toContain(alvo);
      expect(await ler(A, 'empresa/licencas')).toMatchObject({ em_uso: antes.em_uso! - 1 });
      expect(LicencasEstadoSchema.parse(await ler(A, 'licencas')).usuarios.map((u) => u.id)).toContain(alvo);
    } finally {
      await amb.limpar('update core.usuario set acessa_sistema = true where id = $1', [alvo]);
    }
    const a = LicencasDaEmpresaSchema.parse(await ler(A, 'empresa/licencas'));
    const b = LicencasDaEmpresaSchema.parse(await ler(B, 'empresa/licencas'));
    expect(a.modulos).toContain('promotor');
    expect(b.modulos).not.toContain('promotor');
  });

  it('Fase FDV-2B × Postgres: super_admin (id fora de core.usuario) opera empresa/dados, empresa/cadastro, empresa/licencas, inicio-bko e notificacoes/bko com auditoria usuario_id null', async () => {
    const reqId = `req-sa-db-2b-${Date.now()}`;
    const baseCtx = amb.ctx(amb.usuario(SUPER_ADMIN_FASE_2B, 'admin', A.tenantId));
    const ctxSa = {
      ...baseCtx,
      requestId: reqId,
      usuario: { ...baseCtx.usuario, modulos: ['core' as const] },
      superAdmin: { id: SUPER_ADMIN_FASE_2B, sessao_id: SESSAO_SUPER_ADMIN_2B },
      carteira: async () => 'tenant' as const,
      usuariosVisiveis: async () => 'tenant' as const,
    };

    const dados = EmpresaDadosSchema.parse(
      await amb.rota(rotas, 'GET', 'empresa/dados').executar({ ...ctxSa, params: {}, query: {}, corpo: {} } as never),
    );
    expect(dados.tenant_id).toBe(A.tenantId);

    const licencas = LicencasDaEmpresaSchema.parse(
      await amb.rota(rotas, 'GET', 'empresa/licencas').executar({ ...ctxSa, params: {}, query: {}, corpo: {} } as never),
    );
    expect(licencas.modulos).toContain('core');

    const sino = await amb
      .rota(rotas, 'GET', 'notificacoes/bko')
      .executar({ ...ctxSa, params: {}, query: { limite: 20 }, corpo: {} } as never);
    expect(sino).toEqual({ itens: [], nao_lidas: 0, proximo_cursor: null });

    const inicio = (await amb
      .rota(rotas, 'GET', 'inicio-bko')
      .executar({ ...ctxSa, params: {}, query: {}, corpo: {} } as never)) as { saudacao: string };
    expect(inicio.saudacao).toMatch(/^Bom dia\.|Boa tarde\.|Boa noite\.$/);

    const corpoOriginal = EmpresaCadastroGravarSchema.parse(
      Object.fromEntries(EmpresaCadastroGravarSchema.keyof().options.map((c) => [c, dados[c]])),
    );
    const rotaCadastro = amb.rota(rotas, 'PUT', 'empresa/cadastro');
    try {
      await rotaCadastro.executar({
        ...ctxSa,
        params: {},
        query: {},
        corpo: { ...corpoOriginal, complemento: 'SuperAdmin DB Test' },
      } as never);
      const aud = await ctxSa.comTenant((db) =>
        db.query<{ usuario_id: string | null; acao: string }>(
          "select usuario_id, acao from plataforma.auditoria where request_id = $1 and acao = 'empresa.cadastro_editar'",
          [reqId],
        ),
      );
      expect(aud.rows).toHaveLength(1);
      expect(aud.rows[0]!.usuario_id).toBeNull();
    } finally {
      await rotaCadastro.executar({ ...ctxSa, params: {}, query: {}, corpo: corpoOriginal } as never);
    }
  });
});
