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
});
