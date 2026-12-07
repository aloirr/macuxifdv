/**
 * Fase FDV-2A (Unificação de Casca): `registrarContextoPlataforma` em `@macuxi/platform-sdk/web`.
 * - sem token BKO comum: injeta `Authorization: Bearer <token>` e `x-macuxi-tenant: <tenantId>`;
 * - no 401: tenta `renovar()` uma vez e repete a requisição sem disparar o refresh do BKO comum; em falha, chama `aoExpirar()`;
 * - com token BKO comum: mantém 100% do comportamento e prioridade do BKO comum (sem `x-macuxi-tenant`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAMINHO_COOKIE_SESSAO } from '../cookie-sessao';
import { CABECALHO_TENANT_PLATAFORMA } from '../plataforma';

class StorageFalso {
  readonly dados = new Map<string, string>();
  getItem(k: string) {
    return this.dados.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.dados.set(k, v);
  }
  removeItem(k: string) {
    this.dados.delete(k);
  }
}

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const USUARIO_BKO = { id: 'u1', name: 'Ana', perfil: 'admin' };

let local: StorageFalso;
let sessao: StorageFalso;
let chamadas: { url: string; init: RequestInit }[];
let respostas: Response[];

function json(status: number, corpo: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json', ...headers } });
}

async function carregar() {
  vi.resetModules();
  return await import('./index');
}

function cabecalhosDa(i: number): Record<string, string> {
  return (chamadas[i]!.init.headers ?? {}) as Record<string, string>;
}

beforeEach(() => {
  local = new StorageFalso();
  sessao = new StorageFalso();
  chamadas = [];
  respostas = [];
  vi.stubGlobal('window', { localStorage: local, sessionStorage: sessao, addEventListener: () => undefined, removeEventListener: () => undefined });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return respostas.shift() ?? json(200, { ok: true });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('registrarContextoPlataforma em @macuxi/platform-sdk/web', () => {
  it('sem token BKO comum, injeta Authorization do portal e x-macuxi-tenant', async () => {
    const web = await carregar();
    const renovar = vi.fn(async () => 'token-novo');
    web.registrarContextoPlataforma(() => ({ token: 'token-portal-1', tenantId: TENANT_A, renovar }));

    const r = await web.api<{ ok: boolean }>('/me/modulos');
    expect(r).toEqual({ ok: true });
    expect(chamadas).toHaveLength(1);
    expect(cabecalhosDa(0)).toMatchObject({
      Authorization: 'Bearer token-portal-1',
      [CABECALHO_TENANT_PLATAFORMA]: TENANT_A,
    });
    expect(renovar).not.toHaveBeenCalled();
  });

  it('401 no contexto do portal renova via provedor uma vez e repete sem disparar refresh do BKO comum', async () => {
    const web = await carregar();
    let tokenAtual = 'token-portal-vencido';
    const aoExpirar = vi.fn();
    const renovar = vi.fn(async () => {
      tokenAtual = 'token-portal-renovado';
      return tokenAtual;
    });
    web.registrarContextoPlataforma(() => ({ token: tokenAtual, tenantId: TENANT_A, renovar, aoExpirar }));

    respostas.push(json(401, { codigo: 'NAO_AUTENTICADO', mensagem: 'Expirado.' }), json(200, { modulos: ['core'] }));

    const r = await web.api<{ modulos: string[] }>('/me/modulos');
    expect(r).toEqual({ modulos: ['core'] });
    expect(renovar).toHaveBeenCalledTimes(1);
    expect(aoExpirar).not.toHaveBeenCalled();
    expect(chamadas).toHaveLength(2);
    expect(chamadas.some((c) => c.url.startsWith(CAMINHO_COOKIE_SESSAO))).toBe(false);
    expect(cabecalhosDa(0)).toMatchObject({ Authorization: 'Bearer token-portal-vencido', [CABECALHO_TENANT_PLATAFORMA]: TENANT_A });
    expect(cabecalhosDa(1)).toMatchObject({ Authorization: 'Bearer token-portal-renovado', [CABECALHO_TENANT_PLATAFORMA]: TENANT_A });
  });

  it('401 quando renovar() falha (retorna null) ou repete 401 chama aoExpirar() e nunca chama refresh do BKO', async () => {
    const web = await carregar();
    const aoExpirar = vi.fn();
    const renovar = vi.fn(async () => null);
    web.registrarContextoPlataforma(() => ({ token: 'token-portal-1', tenantId: TENANT_A, renovar, aoExpirar }));

    respostas.push(json(401, { codigo: 'NAO_AUTENTICADO', mensagem: 'Sessão encerrada.' }));
    await expect(web.api('/core/clientes')).rejects.toMatchObject({ status: 401, code: 'NAO_AUTENTICADO' });
    expect(renovar).toHaveBeenCalledTimes(1);
    expect(aoExpirar).toHaveBeenCalledTimes(1);
    expect(chamadas.some((c) => c.url.startsWith(CAMINHO_COOKIE_SESSAO))).toBe(false);

    // quando renovar() devolve token mas a 2ª chamada ainda devolve 401, não entra em loop e chama aoExpirar()
    const aoExpirar2 = vi.fn();
    const renovar2 = vi.fn(async () => 'token-portal-2');
    web.registrarContextoPlataforma(() => ({ token: 'token-portal-1', tenantId: TENANT_A, renovar: renovar2, aoExpirar: aoExpirar2 }));
    respostas.push(json(401, { codigo: 'NAO_AUTENTICADO', mensagem: 'Inválido.' }), json(401, { codigo: 'NAO_AUTENTICADO', mensagem: 'Ainda inválido.' }));

    await expect(web.api('/core/clientes')).rejects.toMatchObject({ status: 401, code: 'NAO_AUTENTICADO' });
    expect(renovar2).toHaveBeenCalledTimes(1);
    expect(aoExpirar2).toHaveBeenCalledTimes(1);
  });

  it('401 com fim de sessão (SESSAO_INATIVA / SESSAO_TETO) chama aoExpirar() sem tentar renovar', async () => {
    const web = await carregar();
    const renovar = vi.fn(async () => 'token-novo');
    const aoExpirar = vi.fn();
    web.registrarContextoPlataforma(() => ({ token: 'token-portal-1', tenantId: TENANT_A, renovar, aoExpirar }));

    respostas.push(json(401, { codigo: 'SESSAO_INATIVA', mensagem: 'Sessão encerrada por inatividade.' }));
    await expect(web.api('/me/modulos')).rejects.toMatchObject({ status: 401, code: 'SESSAO_INATIVA' });
    expect(renovar).not.toHaveBeenCalled();
    expect(aoExpirar).toHaveBeenCalledTimes(1);
  });

  it('prioridade do BKO comum: com token BKO ativo, ignora provedor do portal e não envia x-macuxi-tenant', async () => {
    const web = await carregar();
    const renovarPortal = vi.fn(async () => 'token-portal-novo');
    const aoExpirarPortal = vi.fn();
    web.registrarContextoPlataforma(() => ({ token: 'token-portal-1', tenantId: TENANT_A, renovar: renovarPortal, aoExpirar: aoExpirarPortal }));
    web.saveSession('token-bko-1', USUARIO_BKO);

    respostas.push(json(401, { codigo: 'NAO_AUTENTICADO', mensagem: 'Expirado.' }), json(200, { access_token: 'token-bko-2' }), json(200, { ok: true }));

    const r = await web.api<{ ok: boolean }>('/me/modulos');
    expect(r).toEqual({ ok: true });
    expect(cabecalhosDa(0)).toMatchObject({ Authorization: 'Bearer token-bko-1' });
    expect(cabecalhosDa(0)[CABECALHO_TENANT_PLATAFORMA]).toBeUndefined();
    expect(chamadas[1]!.url).toBe(`${CAMINHO_COOKIE_SESSAO}/refresh`);
    expect(cabecalhosDa(2)).toMatchObject({ Authorization: 'Bearer token-bko-2' });
    expect(cabecalhosDa(2)[CABECALHO_TENANT_PLATAFORMA]).toBeUndefined();
    expect(renovarPortal).not.toHaveBeenCalled();
    expect(aoExpirarPortal).not.toHaveBeenCalled();
  });

  it('semToken: true e limpar provedor (null) não injetam cabeçalhos de plataforma', async () => {
    const web = await carregar();
    web.registrarContextoPlataforma(() => ({ token: 'token-portal-1', tenantId: TENANT_A, renovar: async () => null }));

    await web.api('/auth/login', { method: 'POST', body: {}, semToken: true });
    expect(cabecalhosDa(0).Authorization).toBeUndefined();
    expect(cabecalhosDa(0)[CABECALHO_TENANT_PLATAFORMA]).toBeUndefined();

    web.registrarContextoPlataforma(null);
    await web.api('/saude');
    expect(cabecalhosDa(1).Authorization).toBeUndefined();
    expect(cabecalhosDa(1)[CABECALHO_TENANT_PLATAFORMA]).toBeUndefined();
  });
});
