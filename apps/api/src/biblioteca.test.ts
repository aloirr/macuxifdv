import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { emitirTokenBiblioteca, HASH_DUMMY_BIBLIOTECA, registrarRotasBibliotecaESuporte, verificarTokenBiblioteca } from './biblioteca';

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

  it('2A-05: aplica bloqueio 429 após 5 falhas consecutivas no login da Biblioteca (mesmo acertando na 6ª tentativa)', async () => {
    const app = Fastify();
    const agora = { ms: Date.now() };
    const bancoMock = {
      semTenant: async <T,>(fn: (c: { query: () => Promise<{ rows: unknown[] }> }) => Promise<T>) =>
        fn({
          query: async () => ({
            rows: [
              {
                d: {
                  encontrada: true,
                  origem: 'usuario',
                  id: '00000000-0000-4000-8000-000000000010',
                  nome: 'Vendedor Teste',
                  email: 'vendedor@empresa.macuxifdv.com.br',
                  perfil: 'vendedor',
                  empresa_nome: 'Empresa Teste',
                  senha_hash: 'hash-certo',
                  pode_tecnico: false,
                },
              },
            ],
          }),
        }),
    };
    registrarRotasBibliotecaESuporte(app, {
      banco: bancoMock as never,
      validarSenha: (senha, hash) => senha === 'Senha@2026' && hash === 'hash-certo',
      segredoJwt: () => SEGREDO,
      relogio: () => new Date(agora.ms),
    });

    for (let i = 0; i < 5; i += 1) {
      const r = await app.inject({
        method: 'POST',
        url: '/v1/biblioteca/auth/login',
        payload: { email: 'vendedor@empresa.macuxifdv.com.br', senha: `Errada@${i}` },
      });
      expect(r.statusCode).toBe(401);
    }

    // 6ª tentativa — mesmo com a senha correta — deve ser bloqueada com 429 + Retry-After
    const bloqueada = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: 'vendedor@empresa.macuxifdv.com.br', senha: 'Senha@2026' },
    });
    expect(bloqueada.statusCode).toBe(429);
    expect(Number(bloqueada.headers['retry-after'])).toBeGreaterThan(0);

    // Após expirar a janela (15 min), senha correta volta a funcionar
    agora.ms += 15 * 60_000 + 1_000;
    const liberada = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: 'vendedor@empresa.macuxifdv.com.br', senha: 'Senha@2026' },
    });
    expect(liberada.statusCode).toBe(200);
    await app.close();
  });

  it('2A-05: elimina oráculo de timing (sempre executa validarSenha com hash dummy) e oráculo de perfil antes da senha', async () => {
    const app = Fastify();
    const chamadasValidar: Array<{ senha: string; hash: string }> = [];
    const bancoMock = {
      semTenant: async <T,>(fn: (c: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }) => Promise<T>) =>
        fn({
          query: async (_sql: string, params?: unknown[]) => {
            const email = String((params ?? [])[0] ?? '');
            if (email === 'sem-acesso@empresa.macuxifdv.com.br') {
              return {
                rows: [
                  {
                    d: {
                      encontrada: true,
                      origem: 'usuario',
                      id: '00000000-0000-4000-8000-000000000011',
                      nome: 'Perfil Restrito',
                      email,
                      perfil: 'externo_bloqueado',
                      empresa_nome: 'Empresa Teste',
                      senha_hash: 'hash-restrito',
                      pode_tecnico: false,
                    },
                  },
                ],
              };
            }
            return { rows: [{ d: { encontrada: false } }] };
          },
        }),
    };
    registrarRotasBibliotecaESuporte(app, {
      banco: bancoMock as never,
      validarSenha: (senha, hash) => {
        chamadasValidar.push({ senha, hash });
        return senha === 'Senha@2026' && hash === 'hash-restrito';
      },
      segredoJwt: () => SEGREDO,
    });

    // 1) E-mail inexistente: DEVE chamar validarSenha com hash dummy e retornar 401 genérico
    const rInexistente = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: 'naoexiste@empresa.macuxifdv.com.br', senha: 'Qualquer@1' },
    });
    expect(rInexistente.statusCode).toBe(401);
    expect(chamadasValidar).toHaveLength(1);
    expect(chamadasValidar[0]!.hash).toBe(HASH_DUMMY_BIBLIOTECA);

    // 2) Perfil sem acesso + senha ERRADA: DEVE checar senha primeiro e retornar 401 (nunca 403!)
    const rPerfilSenhaErrada = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: 'sem-acesso@empresa.macuxifdv.com.br', senha: 'Errada@1' },
    });
    expect(rPerfilSenhaErrada.statusCode).toBe(401);
    expect(rPerfilSenhaErrada.body).toContain('E-mail ou senha inválidos.');
    expect(chamadasValidar).toHaveLength(2);
    expect(chamadasValidar[1]!.hash).toBe('hash-restrito');

    // 3) Perfil sem acesso + senha CERTA: só então revela 403 PERFIL_SEM_ACESSO
    const rPerfilSenhaCerta = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: 'sem-acesso@empresa.macuxifdv.com.br', senha: 'Senha@2026' },
    });
    expect(rPerfilSenhaCerta.statusCode).toBe(403);
    expect(rPerfilSenhaCerta.body).toContain('Perfil sem acesso à Biblioteca de Conhecimento.');
    await app.close();
  });

  it('2A-05: POST /v1/biblioteca/auth/logout invalida imediatamente o JWT da Biblioteca e /esqueci-senha aciona fluxo real', async () => {
    const app = Fastify();
    const recuperacoes: string[] = [];
    const bancoMock = {
      semTenant: async <T,>(fn: (c: { query: (sql: string) => Promise<{ rows: unknown[] }> }) => Promise<T>) =>
        fn({
          query: async (sql: string) => {
            if (sql.includes('suporte_identidade_sessao')) {
              return { rows: [{ d: { encontrada: true, email: 'ana@empresa.macuxifdv.com.br' } }] };
            }
            return {
              rows: [
                {
                  d: {
                    encontrada: true,
                    origem: 'usuario',
                    id: '00000000-0000-4000-8000-000000000012',
                    nome: 'Ana',
                    email: 'ana@empresa.macuxifdv.com.br',
                    perfil: 'vendedor',
                    empresa_nome: 'Empresa Teste',
                    senha_hash: 'hash-ana',
                    pode_tecnico: false,
                  },
                },
              ],
            };
          },
        }),
    };
    registrarRotasBibliotecaESuporte(app, {
      banco: bancoMock as never,
      validarSenha: (senha, hash) => senha === 'Senha@2026' && hash === 'hash-ana',
      segredoJwt: () => SEGREDO,
      solicitarRecuperacaoSenha: async ({ email }) => {
        recuperacoes.push(email);
      },
    });

    const login = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: 'ana@empresa.macuxifdv.com.br', senha: 'Senha@2026' },
    });
    expect(login.statusCode).toBe(200);
    const { token } = login.json<{ token: string }>();

    // Antes do logout: /eu responde 200
    const euAntes = await app.inject({
      method: 'GET',
      url: '/v1/biblioteca/eu',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(euAntes.statusCode).toBe(200);

    // Logout: 200
    const logout = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/logout',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logout.statusCode).toBe(200);

    // Imediatamente após logout: /eu e novo logout devolvem 401
    const euDepois = await app.inject({
      method: 'GET',
      url: '/v1/biblioteca/eu',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(euDepois.statusCode).toBe(401);

    const logoutRepetido = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/logout',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logoutRepetido.statusCode).toBe(401);

    // /esqueci-senha delega ao fluxo real mantendo resposta 202 anti-enumeração
    const esqueci = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/esqueci-senha',
      payload: { email: 'ANA@empresa.macuxifdv.com.br' },
    });
    expect(esqueci.statusCode).toBe(202);
    expect(recuperacoes).toEqual(['ana@empresa.macuxifdv.com.br']);
    await app.close();
  });

  it('falha fechado (401) quando suporte_identidade_sessao lança erro de banco ou devolve resposta inválida', async () => {
    const app = Fastify();
    let modoSessao: 'ok' | 'erro_banco' | 'invalida' = 'ok';
    const bancoMock = {
      semTenant: async <T,>(fn: (c: { query: (sql: string) => Promise<{ rows: unknown[] }> }) => Promise<T>) =>
        fn({
          query: async (sql: string) => {
            if (sql.includes('suporte_identidade_sessao')) {
              if (modoSessao === 'erro_banco') throw new Error('falha de conexão com o banco');
              if (modoSessao === 'invalida') return { rows: [{ d: {} }] };
              return { rows: [{ d: { encontrada: true, email: 'ana@empresa.macuxifdv.com.br' } }] };
            }
            return {
              rows: [
                {
                  d: {
                    encontrada: true,
                    origem: 'usuario',
                    id: '00000000-0000-4000-8000-000000000013',
                    nome: 'Ana FailClosed',
                    email: 'ana@empresa.macuxifdv.com.br',
                    perfil: 'vendedor',
                    empresa_nome: 'Empresa Teste',
                    senha_hash: 'hash-ana',
                    pode_tecnico: false,
                  },
                },
              ],
            };
          },
        }),
    };
    registrarRotasBibliotecaESuporte(app, {
      banco: bancoMock as never,
      validarSenha: (senha, hash) => senha === 'Senha@2026' && hash === 'hash-ana',
      segredoJwt: () => SEGREDO,
    });

    const login = await app.inject({
      method: 'POST',
      url: '/v1/biblioteca/auth/login',
      payload: { email: 'ana@empresa.macuxifdv.com.br', senha: 'Senha@2026' },
    });
    expect(login.statusCode).toBe(200);
    const { token } = login.json<{ token: string }>();

    // Erro de banco em suporte_identidade_sessao deve bloquear com 401 (fail-closed)
    modoSessao = 'erro_banco';
    const resErro = await app.inject({
      method: 'GET',
      url: '/v1/biblioteca/eu',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(resErro.statusCode).toBe(401);

    // Resposta sem `encontrada: true` também deve bloquear com 401
    modoSessao = 'invalida';
    const resInvalida = await app.inject({
      method: 'GET',
      url: '/v1/biblioteca/eu',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(resInvalida.statusCode).toBe(401);

    await app.close();
  });
});
