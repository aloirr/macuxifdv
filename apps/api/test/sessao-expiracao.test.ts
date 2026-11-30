/**
 * ADR 0079 D5 (T-0211, RN-CORE-82): a API repassa as expirações da sessão web (`sessao_web` do `autenticar` e do
 * `autenticarPortal` do Core) nos cabeçalhos `x-macuxi-expira-*`, entrega o `x-macuxi-uso` ao Core e responde o 401
 * `SESSAO_INATIVA`/`SESSAO_TETO` do Core com `{ codigo, mensagem }`. A regra (conferir, marcar, revogar) é do Core e é
 * testada lá e nos `*.db.test.ts` da 0113; aqui o Core é um dublê.
 */
import {
  CODIGO_SESSAO_INATIVA,
  CODIGO_SESSAO_TETO,
  ErroHttpModulo,
  MENSAGEM_SESSAO_INATIVA,
  MENSAGEM_SESSAO_TETO,
  pediuUso,
  type AcessoPortalAutenticado,
  type ExpiracoesSessao,
  type UsuarioAutenticado,
} from '@macuxi/platform-sdk';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { FonteDiagnosticosPortal } from '../src/diagnosticos-portal';
import { fontePlataformaNoBanco } from '../src/plataforma';
import { bancoFalso, bancoPortalFalso, opcoesDeTeste, usuarios } from './apoio';

const EXP: ExpiracoesSessao = { expira_inatividade_em: '2026-11-30T15:00:00.000Z', expira_teto_em: '2026-12-01T02:00:00.000Z' };
const SA: AcessoPortalAutenticado = { tipo: 'super_admin', id: '5a000000-0000-4000-8000-000000000001', sessao_id: '5e000000-0000-4000-8000-000000000001' };

function montarBko(quem: (h: Readonly<Record<string, string | undefined>>) => UsuarioAutenticado | null) {
  const usos: boolean[] = [];
  const app = createApp(
    opcoesDeTeste(undefined, {
      autenticar: async (h) => {
        usos.push(pediuUso(h));
        return quem(h);
      },
    }),
  );
  return { app, usos };
}

function montarPortal(quem: (h: Readonly<Record<string, string | undefined>>) => AcessoPortalAutenticado | null) {
  const usos: boolean[] = [];
  const fonte: FonteDiagnosticosPortal = {
    listar: async () => ({ itens: [], cursor: null }),
    detalhe: async () => {
      throw Object.assign(new Error('não achou'), { code: 'P0002' });
    },
  };
  const app = createApp(
    opcoesDeTeste(undefined, {
      banco: bancoFalso().banco,
      bancoPortal: bancoPortalFalso().banco,
      autenticarPortal: async (h) => {
        usos.push(pediuUso(h));
        return quem(h);
      },
      plataforma: { ...fontePlataformaNoBanco, auditar: async () => undefined },
      fonteDiagnosticos: fonte,
      diagnosticosPortal: true,
    }),
  );
  return { app, usos };
}

describe('ADR 0079: BKO (sessão de canal web)', () => {
  it('com sessao_web, a resposta leva os dois cabeçalhos; o x-macuxi-uso chega ao Core', async () => {
    const { app, usos } = montarBko(() => ({ ...usuarios.vendedor!, sessao_web: EXP }));
    const r = await app.inject({ method: 'GET', url: '/v1/vendedor/pedidos', headers: { 'x-macuxi-uso': '1' } });
    expect(r.statusCode).toBe(200);
    expect(r.headers['x-macuxi-expira-inatividade']).toBe(EXP.expira_inatividade_em);
    expect(r.headers['x-macuxi-expira-teto']).toBe(EXP.expira_teto_em);
    const sem = await app.inject({ method: 'GET', url: '/v1/vendedor/pedidos' });
    expect(sem.statusCode).toBe(200);
    expect(usos).toEqual([true, false]);
  });

  it('erro da rota com a sessão viva (403) também leva os cabeçalhos', async () => {
    const { app } = montarBko(() => ({ ...usuarios.promotor!, sessao_web: EXP }));
    const r = await app.inject({ method: 'POST', url: '/v1/vendedor/pedidos', payload: {} });
    expect(r.statusCode).toBe(403);
    expect(r.headers['x-macuxi-expira-teto']).toBe(EXP.expira_teto_em);
  });

  it('ADR 0079 D6: app (sem sessao_web) não recebe os cabeçalhos', async () => {
    const { app } = montarBko(() => usuarios.vendedor!);
    const r = await app.inject({ method: 'GET', url: '/v1/vendedor/pedidos', headers: { 'x-macuxi-uso': '1' } });
    expect(r.statusCode).toBe(200);
    expect(r.headers['x-macuxi-expira-inatividade']).toBeUndefined();
    expect(r.headers['x-macuxi-expira-teto']).toBeUndefined();
  });

  it.each([
    [CODIGO_SESSAO_INATIVA, MENSAGEM_SESSAO_INATIVA],
    [CODIGO_SESSAO_TETO, MENSAGEM_SESSAO_TETO],
  ])('401 %s do Core sai com { codigo, mensagem } e sem os cabeçalhos', async (codigo, mensagem) => {
    const { app } = montarBko(() => {
      throw new ErroHttpModulo(401, codigo, mensagem);
    });
    const r = await app.inject({ method: 'GET', url: '/v1/vendedor/pedidos', headers: { 'x-macuxi-uso': '1' } });
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual({ codigo, mensagem });
    expect(r.headers['x-macuxi-expira-inatividade']).toBeUndefined();
  });
});

describe('ADR 0079: portal', () => {
  it('com sessao_web, a rota do portal leva os dois cabeçalhos; o x-macuxi-uso chega ao autenticarPortal', async () => {
    const { app, usos } = montarPortal(() => ({ ...SA, sessao_web: EXP }));
    const r = await app.inject({ method: 'GET', url: '/v1/plataforma/diagnosticos', headers: { 'x-macuxi-uso': '1' } });
    expect(r.statusCode).toBe(200);
    expect(r.headers['x-macuxi-expira-inatividade']).toBe(EXP.expira_inatividade_em);
    expect(r.headers['x-macuxi-expira-teto']).toBe(EXP.expira_teto_em);
    expect(usos).toEqual([true]);
  });

  it('sem sessao_web (Core anterior), sem cabeçalhos', async () => {
    const { app } = montarPortal(() => SA);
    const r = await app.inject({ method: 'GET', url: '/v1/plataforma/diagnosticos' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['x-macuxi-expira-teto']).toBeUndefined();
  });

  it('401 SESSAO_TETO do autenticarPortal sai com { codigo, mensagem }', async () => {
    const { app } = montarPortal(() => {
      throw new ErroHttpModulo(401, CODIGO_SESSAO_TETO, MENSAGEM_SESSAO_TETO);
    });
    const r = await app.inject({ method: 'GET', url: '/v1/plataforma/diagnosticos' });
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual({ codigo: CODIGO_SESSAO_TETO, mensagem: MENSAGEM_SESSAO_TETO });
  });
});
