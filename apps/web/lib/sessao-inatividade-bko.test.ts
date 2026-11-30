/**
 * T-0211 (ADR 0079; RN-CORE-82): a sessão do BKO por inatividade, com o SDK de verdade, `fetch` falso e relógio falso.
 * - as expirações chegam pelos cabeçalhos `x-macuxi-expira-*` e o aviso abre aos 58 min;
 * - "Continuar" renova o acesso pelo cookie (sem uso) e chama `POST /auth/continuar` com `x-macuxi-uso: 1`;
 * - aos 60 min, o refresh recusa com `SESSAO_INATIVA`: a sessão sai da aba e o Entrar tem o texto exato do SDK;
 * - no teto (12 h) não há "Continuar" e o texto é o do teto;
 * - consulta automática (`uso: false`) não leva `x-macuxi-uso`.
 */
import { CABECALHO_EXPIRA_INATIVIDADE, CABECALHO_EXPIRA_TETO, CABECALHO_USO, PROXY_BASE } from '@macuxi/platform-sdk';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { criarVigiaDeSessao } from './vigia-sessao';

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

const MIN = 60_000;
const HORA = 60 * MIN;
const INICIO = Date.UTC(2026, 10, 30, 13, 0, 0);
const iso = (ms: number) => new Date(INICIO + ms).toISOString();

let chamadas: { url: string; init: RequestInit }[];
let respostas: Response[];

function json(status: number, corpo: unknown, cabecalhos: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json', date: new Date().toUTCString(), ...cabecalhos } });
}
const comExpiracoes = (inatividadeMs: number, tetoMs = 12 * HORA) => ({ [CABECALHO_EXPIRA_INATIVIDADE]: iso(inatividadeMs), [CABECALHO_EXPIRA_TETO]: iso(tetoMs) });
const cab = (init: RequestInit | undefined) => Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
const esperar = () => new Promise((r) => setTimeout(r, 0));

const SESSAO_WEB = {
  access_token: 'acesso-1',
  token_type: 'Bearer',
  expires_in: 900,
  usuario: { id: '0b8f3c1e-6a1d-4f3a-9a52-1f0f3d6b2c11', nome: 'Ana Souza', nome_curto: 'Ana', email: 'ana@empresa.com.br', perfil: 'gerente' },
  tenant: { id: '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f', codigo: 'AM4821', nome: 'Distribuidora Teste', fuso: 'America/Manaus' },
} as const;

async function carregar() {
  vi.resetModules();
  const s = await import('./session');
  const sdk = await import('@macuxi/platform-sdk/web');
  s.salvarSessaoReal(SESSAO_WEB);
  return { s, sdk };
}

/** Primeira consulta da área logada: traz as expirações nos cabeçalhos. */
async function primeiraConsulta(sdk: typeof import('@macuxi/platform-sdk/web'), inatividadeMs = 60 * MIN, tetoMs = 12 * HORA) {
  respostas.push(json(200, { ok: true }, comExpiracoes(inatividadeMs, tetoMs)));
  await sdk.api('/me/modulos');
}

beforeAll(async () => {
  await import('./session');
}, 120_000);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(INICIO);
  chamadas = [];
  respostas = [];
  vi.stubGlobal('window', { localStorage: new StorageFalso(), sessionStorage: new StorageFalso(), addEventListener: () => undefined, removeEventListener: () => undefined });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return respostas.shift() ?? json(500, {});
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('T-0211: BKO, inatividade', () => {
  it('aviso aos 58 min; "Continuar" renova pelo cookie e chama /auth/continuar com x-macuxi-uso: 1; a sessão segue', async () => {
    const { s, sdk } = await carregar();
    await primeiraConsulta(sdk);
    expect(sdk.expiracoesDaSessao()).toEqual({ inatividadeEm: INICIO + 60 * MIN, tetoEm: INICIO + 12 * HORA });

    const v = criarVigiaDeSessao(s.PORTA_DA_SESSAO_BKO);
    v.ligar();
    vi.setSystemTime(INICIO + 58 * MIN - 1_000);
    v.avaliar();
    expect(v.estado().aviso).toBeNull();

    // ao abrir, confere pelo refresh (sem uso): mesmas expirações, o aviso fica
    vi.setSystemTime(INICIO + 58 * MIN);
    respostas.push(json(200, { access_token: 'acesso-2', token_type: 'Bearer', expires_in: 900, expira_inatividade_em: iso(60 * MIN), expira_teto_em: iso(12 * HORA) }));
    v.avaliar();
    expect(v.estado().aviso).toMatchObject({ motivo: 'inatividade', continuar: true });
    await esperar();
    expect(chamadas.at(-1)?.url).toBe(`${PROXY_BASE}/auth/refresh`);
    expect(cab(chamadas.at(-1)?.init)[CABECALHO_USO]).toBeUndefined();
    expect(v.estado().aviso).not.toBeNull();

    // "Continuar": refresh (sem uso) + POST /auth/continuar (uso)
    vi.setSystemTime(INICIO + 59 * MIN);
    respostas.push(json(200, { access_token: 'acesso-3', token_type: 'Bearer', expires_in: 900, expira_inatividade_em: iso(60 * MIN), expira_teto_em: iso(12 * HORA) }));
    respostas.push(json(200, { expira_inatividade_em: iso(119 * MIN), expira_teto_em: iso(12 * HORA) }));
    const antes = chamadas.length;
    await v.continuar();
    const [refresh, continuar] = chamadas.slice(antes);
    expect(refresh?.url).toBe(`${PROXY_BASE}/auth/refresh`);
    expect(cab(refresh?.init)[CABECALHO_USO]).toBeUndefined();
    expect(continuar?.url).toBe(`${PROXY_BASE}/auth/continuar`);
    expect(continuar?.init.method).toBe('POST');
    expect(cab(continuar?.init)).toMatchObject({ authorization: 'Bearer acesso-3', [CABECALHO_USO]: '1' });
    expect(v.estado()).toEqual({ aviso: null, continuando: false });
    expect(sdk.getToken()).toBe('acesso-3');
    expect(sdk.fimDaSessao()).toBeNull();
  });

  it('aos 60 min sem uso: o refresh recusa com SESSAO_INATIVA; a sessão sai e o Entrar tem "Sua sessão expirou por inatividade."', async () => {
    const { s, sdk } = await carregar();
    await primeiraConsulta(sdk);
    s.lembrarEmailDaSessao('ana@empresa.com.br');
    const v = criarVigiaDeSessao(s.PORTA_DA_SESSAO_BKO);
    v.ligar();
    vi.setSystemTime(INICIO + 60 * MIN);
    respostas.push(json(401, { codigo: 'SESSAO_INATIVA', mensagem: 'Sua sessão expirou por inatividade.' }));
    v.avaliar();
    await esperar();
    await esperar();
    expect(sdk.getToken()).toBeNull();
    expect(sdk.fimDaSessao()).toEqual({ codigo: 'SESSAO_INATIVA', mensagem: 'Sua sessão expirou por inatividade.' });
    // o Entrar deixa o e-mail preenchido (só na memória, uma vez)
    expect(s.retirarEmailDaSessao()).toBe('ana@empresa.com.br');
    expect(s.retirarEmailDaSessao()).toBeNull();
  });

  it('401 SESSAO_INATIVA numa chamada da tela: não tenta renovar e guarda o motivo para o Entrar', async () => {
    const { sdk } = await carregar();
    respostas.push(json(401, { codigo: 'SESSAO_INATIVA', mensagem: 'Sua sessão expirou por inatividade.' }));
    await expect(sdk.api('/pedidos')).rejects.toMatchObject({ status: 401, code: 'SESSAO_INATIVA' });
    expect(chamadas).toHaveLength(1);
    expect(sdk.getToken()).toBeNull();
    expect(sdk.fimDaSessao()?.mensagem).toBe('Sua sessão expirou por inatividade.');
  });
});

describe('T-0211: BKO, teto de 12 h', () => {
  it('aviso sem "Continuar"; no fim, o refresh recusa com SESSAO_TETO e o Entrar tem o texto do teto', async () => {
    const { s, sdk } = await carregar();
    // 11 h 50 de sessão com uso recente: o teto vem antes da inatividade
    vi.setSystemTime(INICIO + 11 * HORA + 50 * MIN);
    await primeiraConsulta(sdk, 12 * HORA + 50 * MIN, 12 * HORA);
    const v = criarVigiaDeSessao(s.PORTA_DA_SESSAO_BKO);
    v.ligar();
    vi.setSystemTime(INICIO + 12 * HORA - 2 * MIN);
    respostas.push(json(200, { access_token: 'acesso-2', token_type: 'Bearer', expires_in: 900, expira_inatividade_em: iso(12 * HORA + 50 * MIN), expira_teto_em: iso(12 * HORA) }));
    v.avaliar();
    expect(v.estado().aviso).toMatchObject({ motivo: 'teto', continuar: false });
    await esperar();
    v.fechar();
    expect(v.estado().aviso).toBeNull();

    vi.setSystemTime(INICIO + 12 * HORA);
    respostas.push(json(401, { codigo: 'SESSAO_TETO', mensagem: 'Sua sessão chegou ao limite de tempo. Entre novamente.' }));
    v.avaliar();
    await esperar();
    await esperar();
    expect(sdk.getToken()).toBeNull();
    expect(sdk.fimDaSessao()).toEqual({ codigo: 'SESSAO_TETO', mensagem: 'Sua sessão chegou ao limite de tempo. Entre novamente.' });
    expect(chamadas.some((c) => c.url.endsWith('/auth/continuar'))).toBe(false);
  });
});

describe('T-0211: consultas automáticas não renovam (ADR 0079 D2)', () => {
  it('uso: false não leva x-macuxi-uso, mesmo depois de um clique; a próxima consulta do usuário leva', async () => {
    const { sdk } = await carregar();
    sdk.rastreadorDeUso.marcarInteracao();
    respostas.push(json(200, {}), json(200, {}), json(200, {}));
    await sdk.api('/auditoria', { uso: false });
    await sdk.api('/auditoria');
    await sdk.api('/auditoria');
    expect(chamadas.map((c) => cab(c.init)[CABECALHO_USO] ?? null)).toEqual([null, '1', null]);
  });
});
