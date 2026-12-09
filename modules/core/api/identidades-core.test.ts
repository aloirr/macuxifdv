/**
 * T-0250 — Subdomínio da empresa, anti-duplicidade ERP ↔ FDV e liberação de acesso no módulo core FDV.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErroHttpModulo, type ClienteBanco, type ContextoBase } from '@macuxi/platform-sdk';
import { definirPortaIdentidadesRemotasParaTeste } from './identidades-remotas';
import { rotasDeUsuarios } from './usuarios';

const HASH_ERP = '$argon2id$v=19$m=65536,t=3,p=4$dGVzdGVzYWx0MTIzNA$dGVzdGVoYXNoMTIzNDU2Nzg5MA';

function acharRota(metodo: string, caminho: string) {
  const r = rotasDeUsuarios.find((x) => x.metodo === metodo && x.caminho === caminho);
  if (!r) throw new Error(`Rota não encontrada: ${metodo} ${caminho}`);
  return r;
}

function contextoMock(queryImpl: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>, corpo?: unknown): ContextoBase & { corpo: unknown; query: Record<string, never>; params: Record<string, never> } {
  const db: ClienteBanco = {
    query: (sql: string, params?: unknown[]) => queryImpl(sql, params) as never,
  };
  return {
    tenantId: '11111111-1111-4111-8111-111111111111',
    usuario: {
      id: '22222222-2222-4222-8222-222222222222',
      perfil: 'admin',
      perfis: ['admin'],
      nome: 'Admin',
      email: 'admin@thathyany.macuxifdv.com.br',
      tenantId: '11111111-1111-4111-8111-111111111111',
    } as never,
    requestId: 'req-t0250',
    agora: () => new Date('2026-12-09T12:00:00Z'),
    usuariosVisiveis: async () => 'tenant',
    comTenant: async (fn: (db: ClienteBanco, tx: unknown) => Promise<unknown>) => fn(db, { publicar: async () => {} }),
    corpo,
    query: {},
    params: {},
  } as never;
}

describe('T-0250: subdomínio e identidade única no módulo core FDV', () => {
  afterEach(() => {
    definirPortaIdentidadesRemotasParaTeste(null);
  });

  it('GET usuarios/contexto-subdominio devolve slug e domínio completo da empresa', async () => {
    const rota = acharRota('GET', 'usuarios/contexto-subdominio');
    const ctx = contextoMock(async () => ({ rows: [{ slug: 'thathyany' }] }));
    const res = await rota.executar(ctx as never);
    expect(res).toEqual({
      slug_subdominio: 'thathyany',
      dominio_completo: 'thathyany.macuxifdv.com.br',
    });
  });

  it('POST usuarios/verificar-identidade encontra conta no ERP sem vazar senha_hash_argon2id', async () => {
    definirPortaIdentidadesRemotasParaTeste({
      consultarPorEmail: vi.fn(async () => ({
        encontrada: true,
        sistema: 'erp' as const,
        nome: 'Alexandre Guerreiro',
        cargo: 'administrador',
        slug_subdominio: 'thathyany',
        senha_hash_argon2id: HASH_ERP,
        sistemas_ativos: ['erp' as const, 'email' as const],
      })),
      sincronizar: vi.fn(async () => ({ ok: true })),
    });
    const rota = acharRota('POST', 'usuarios/verificar-identidade');
    const ctx = contextoMock(async () => ({ rows: [] }), { email: 'alexandre.guerreiro@thathyany.macuxifdv.com.br' });
    const res = await rota.executar(ctx as never);
    expect(res).toMatchObject({
      encontrada: true,
      sistema: 'erp',
      nome: 'Alexandre Guerreiro',
      mensagem: 'Conta já cadastrada no Macuxi ERP (Alexandre Guerreiro). Selecione perfil e módulos para liberar o acesso.',
    });
    expect(JSON.stringify(res)).not.toContain('argon2id');
  });

  it('POST usuarios bloqueia com 409 CONTA_EXISTENTE_OUTRO_SISTEMA quando a conta já existe no Macuxi ERP', async () => {
    definirPortaIdentidadesRemotasParaTeste({
      consultarPorEmail: vi.fn(async () => ({
        encontrada: true,
        sistema: 'erp' as const,
        nome: 'Alexandre Guerreiro',
        slug_subdominio: 'thathyany',
        senha_hash_argon2id: HASH_ERP,
      })),
      sincronizar: vi.fn(async () => ({ ok: true })),
    });
    const rota = acharRota('POST', 'usuarios');
    const corpo = rota.corpo!.parse({
      nome: 'Alexandre Guerreiro',
      email: 'alexandre.guerreiro@thathyany.macuxifdv.com.br',
      perfis: ['vendedor'],
      senha: 'Senha@123',
    });
    const ctx = contextoMock(async () => ({ rows: [] }), corpo);
    await expect(rota.executar(ctx as never)).rejects.toSatisfy((e: unknown) => {
      return e instanceof ErroHttpModulo && e.status === 409 && e.codigo === 'CONTA_EXISTENTE_OUTRO_SISTEMA';
    });
  });
});
