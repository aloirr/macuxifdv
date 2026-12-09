import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { emitirTokenBiblioteca, registrarRotasBibliotecaESuporte, verificarTokenBiblioteca } from './biblioteca';

const SEGREDO = 'segredo-teste-biblioteca-unitario-32-chars';

describe('API Biblioteca e Suporte (unitário)', () => {
  it('emite e valida token JWT dedicado da Biblioteca preservando pode_tecnico pela RN-BIB-02', () => {
    const tokenVendedor = emitirTokenBiblioteca(
      {
        id: 'u-1',
        nome: 'João Vendedor',
        email: 'joao@thathyany.macuxifdv.com.br',
        perfil: 'vendedor',
        empresa_nome: 'Thathyany',
        pode_tecnico: true, // mesmo se forjado true, verificação recalcula pelo perfil!
      },
      SEGREDO,
    );
    const verificado = verificarTokenBiblioteca(tokenVendedor, SEGREDO);
    expect(verificado).not.toBeNull();
    expect(verificado?.pode_tecnico).toBe(false);
    expect(verificarTokenBiblioteca(tokenVendedor, 'outro-segredo')).toBeNull();
  });

  it('retorna 403 ao tentar abrir manual técnico por URL direta com perfil vendedor (RN-BIB-02)', async () => {
    const app = Fastify();
    const bancoMock = {
      semTenant: async <T,>(fn: (c: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }) => Promise<T>) =>
        fn({
          query: async () => ({ rows: [{ d: { status: 'proibido' } }] }),
        }),
    };
    registrarRotasBibliotecaESuporte(app, {
      banco: bancoMock as never,
      validarSenha: () => true,
      segredoJwt: () => SEGREDO,
    });
    const token = emitirTokenBiblioteca(
      {
        id: 'u-1',
        nome: 'João Vendedor',
        email: 'joao@thathyany.macuxifdv.com.br',
        perfil: 'vendedor',
        empresa_nome: 'Thathyany',
        pode_tecnico: false,
      },
      SEGREDO,
    );
    const res = await app.inject({
      method: 'GET',
      url: '/v1/biblioteca/manuais/tecnico-troca-vm',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toContain('Troca de VM');
    await app.close();
  });

  it('falha fechado com 503 quando segredo JWT da Biblioteca está ausente ou curto (< 32 chars)', async () => {
    const app = Fastify();
    const bancoMock = { semTenant: async () => ({ encontrada: false }) };
    registrarRotasBibliotecaESuporte(app, {
      banco: bancoMock as never,
      validarSenha: () => true,
      segredoJwt: () => 'curto',
    });
    const res = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: 'ana@macuxifdv.com.br', senha: 'Macuxi@2026' },
    });
    expect(res.statusCode).toBe(503);
    expect(res.body).toContain('segredo JWT não configurado');
    await app.close();
  });

  it('consulta_equipe (Analista da Plataforma) recebe pode_tecnico = true no JWT da Biblioteca (RN-BIB-01/02)', () => {
    const tok = emitirTokenBiblioteca(
      {
        id: 'sa-analista',
        nome: 'Analista Plataforma',
        email: 'analista@macuxifdv.com.br',
        perfil: 'consulta_equipe',
        empresa_nome: 'Plataforma Macuxi',
        pode_tecnico: true,
      },
      SEGREDO,
    );
    const v = verificarTokenBiblioteca(tok, SEGREDO);
    expect(v).not.toBeNull();
    expect(v?.perfil).toBe('consulta_equipe');
    expect(v?.pode_tecnico).toBe(true);
  });

  it('POST /v1/suporte/chamados resolve identidade autoritativa no banco no Portal (sem email no corpo) e ignora spoofing no BKO', async () => {
    const app = Fastify();
    const chamadosGravados: Array<Record<string, unknown>> = [];
    const bancoMock = {
      semTenant: async <T,>(fn: (c: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }) => Promise<T>) =>
        fn({
          query: async (sql: string, params?: unknown[]) => {
            if (sql.includes('suporte_identidade_sessao')) {
              const [tipo] = params as [string, string];
              if (tipo === 'super_admin') {
                return {
                  rows: [
                    {
                      d: {
                        encontrada: true,
                        nome: 'Master Real',
                        email: 'master@macuxifdv.com.br',
                        empresa_nome: 'Plataforma Macuxi',
                        perfil: 'superadmin',
                      },
                    },
                  ],
                };
              }
              return {
                rows: [
                  {
                    d: {
                      encontrada: true,
                      nome: 'Maria BKO Real',
                      email: 'maria@thathyany.macuxifdv.com.br',
                      empresa_nome: 'Thathyany Distribuidora',
                      perfil: 'gerente',
                    },
                  },
                ],
              };
            }
            const payload = JSON.parse(String((params ?? [])[0])) as Record<string, unknown>;
            chamadosGravados.push(payload);
            return {
              rows: [
                {
                  d: {
                    id: 'c-1',
                    protocolo: 'SUP-20261209-AABBCC',
                    email_destino: 'suporte@macuxifdv.com.br',
                    status_envio: 'pendente_smtp',
                    created_at: new Date().toISOString(),
                  },
                },
              ],
            };
          },
        }),
    };

    registrarRotasBibliotecaESuporte(app, {
      banco: bancoMock as never,
      validarSenha: () => true,
      segredoJwt: () => SEGREDO,
      verificarTokenBko: async (tok) =>
        tok === 'tok-bko'
          ? { usuarioId: '00000000-0000-0000-0000-000000000001', tenantId: 't-1', perfil: 'gerente' }
          : null,
      autenticarPortal: async (req) =>
        req.headers.authorization === 'Bearer tok-portal'
          ? { tipo: 'super_admin', id: '00000000-0000-0000-0000-000000000002', sessao_id: 's-1' }
          : null,
    });

    // 1) Portal sem usuario_email no corpo -> 201 com e-mail real do banco
    const resPortal = await app.inject({
      method: 'POST',
      url: '/v1/suporte/chamados',
      headers: { authorization: 'Bearer tok-portal' },
      payload: {
        sistema: 'FDV',
        categoria: 'Dúvida operacional',
        urgencia: 'normal',
        assunto: 'Chamado do Portal sem email no corpo',
        descricao: 'O sessionStorage do portal não envia e-mail; a API deve resolver no banco.',
      },
    });
    expect(resPortal.statusCode).toBe(201);
    expect(chamadosGravados[0]?.usuario_email).toBe('master@macuxifdv.com.br');

    // 2) BKO tentando forjar outro usuario_email no corpo -> ignorado, grava o do banco!
    const resBko = await app.inject({
      method: 'POST',
      url: '/v1/suporte/chamados',
      headers: { authorization: 'Bearer tok-bko' },
      payload: {
        sistema: 'FDV',
        categoria: 'Erro ou lentidão',
        urgencia: 'alta',
        assunto: 'Tentativa de spoofing de email',
        descricao: 'A API deve gravar o e-mail autoritativo da sessão no banco de dados.',
        usuario_email: 'forjado@outro.com.br',
      },
    });
    expect(resBko.statusCode).toBe(201);
    expect(chamadosGravados[1]?.usuario_email).toBe('maria@thathyany.macuxifdv.com.br');
    await app.close();
  });
});
