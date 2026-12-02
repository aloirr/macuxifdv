/**
 * T-0211 (ADR 0079; RN-CORE-82): a sessão do portal `config.` por inatividade, com `fetch` falso e relógio falso.
 * - `x-macuxi-uso: 1` nos métodos diferentes de `GET` e no 1º `GET` depois de um clique ou tecla; nunca com `uso: false`
 *   (consultas automáticas) nem no `renovar`;
 * - as expirações vêm da sessão e dos cabeçalhos `x-macuxi-expira-*`;
 * - "Continuar" = `POST /plataforma/auth/continuar` com o uso; a sessão nova substitui a atual;
 * - 401 `SESSAO_INATIVA`/`SESSAO_TETO` limpa a sessão e deixa o motivo para o Entrar (uma vez), com o texto exato do SDK;
 * - o modo falso faz o mesmo que a API: 59 min passa, 61 min recusa, o teto de 8 h recusa mesmo com uso, o `renovar` não renova.
 */
import { CABECALHO_EXPIRA_INATIVIDADE, CABECALHO_EXPIRA_TETO, CABECALHO_USO, PROXY_BASE } from '@macuxi/platform-sdk';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
  return new Response(status === 204 ? null : JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json', date: new Date().toUTCString(), ...cabecalhos } });
}
const cab = (init: RequestInit | undefined) => Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));

const sessaoPortal = (token = 'token-do-portal-0001-abcdef', inatividadeMs = 60 * MIN) => ({
  token,
  expira_em: iso(15 * MIN),
  sessao_expira_em: iso(8 * HORA),
  expira_inatividade_em: iso(inatividadeMs),
  tipo: 'super_admin' as const,
  empresa: null,
  empresas: [],
});

async function carregar() {
  vi.resetModules();
  const api = await import('./portal-api');
  const sessao = await import('./portal-sessao');
  const rotas = await import('./portal-rotas');
  return { api, sessao, rotas };
}

beforeAll(async () => {
  await Promise.all([import('./portal-api'), import('./portal-falso')]);
}, 120_000);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(INICIO);
  chamadas = [];
  respostas = [];
  vi.stubGlobal('window', { sessionStorage: new StorageFalso(), localStorage: new StorageFalso(), addEventListener: () => undefined, removeEventListener: () => undefined });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return respostas.shift() ?? json(500, {});
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('T-0211: portal, uso e expirações (ADR 0079 D2 e D5)', () => {
  it('x-macuxi-uso só depois de clique ou tecla e nos não-GET; nunca com uso: false; expirações da sessão e dos cabeçalhos', async () => {
    const { api, sessao, rotas } = await carregar();
    sessao.salvarSessaoPortal(sessaoPortal());
    expect(sessao.expiracoesDoPortal()).toEqual({ inatividadeEm: INICIO + 60 * MIN, tetoEm: INICIO + 8 * HORA });

    respostas.push(
      json(200, { itens: [] }),
      json(200, { itens: [] }),
      json(200, { itens: [] }, { [CABECALHO_EXPIRA_INATIVIDADE]: iso(70 * MIN), [CABECALHO_EXPIRA_TETO]: iso(8 * HORA) }),
      json(204, null),
    );
    await api.chamarPortal(rotas.ROTAS_PORTAL.empresas);
    api.rastreadorDoPortal.marcarInteracao();
    await api.chamarPortal(rotas.ROTAS_PORTAL.empresas, { uso: false });
    await api.chamarPortal(rotas.ROTAS_PORTAL.empresas);
    await api.chamarPortal(rotas.ROTAS_PORTAL.sair, { metodo: 'POST' });
    expect(chamadas.map((c) => cab(c.init)[CABECALHO_USO] ?? null)).toEqual([null, null, '1', '1']);
    expect(sessao.expiracoesDoPortal()).toEqual({ inatividadeEm: INICIO + 70 * MIN, tetoEm: INICIO + 8 * HORA });
  });

  it('"Continuar": POST /plataforma/auth/continuar com o token e o uso; a sessão nova e as expirações novas ficam', async () => {
    const { api, sessao } = await carregar();
    sessao.salvarSessaoPortal(sessaoPortal());
    vi.setSystemTime(INICIO + 59 * MIN);
    respostas.push(json(200, sessaoPortal('token-do-portal-0002-abcdef', 119 * MIN)));
    expect(await api.continuarSessaoPortal()).toEqual({ tipo: 'viva' });
    const [c] = chamadas;
    expect(c?.url).toBe(`${PROXY_BASE}/plataforma/auth/continuar`);
    expect(c?.init.method).toBe('POST');
    expect(cab(c?.init)).toMatchObject({ authorization: 'Bearer token-do-portal-0001-abcdef', [CABECALHO_USO]: '1' });
    expect(sessao.lerSessaoPortal()?.token).toBe('token-do-portal-0002-abcdef');
    expect(sessao.expiracoesDoPortal()?.inatividadeEm).toBe(INICIO + 119 * MIN);
  });

  it('o renovar em segundo plano não conta como uso', async () => {
    const { api, sessao } = await carregar();
    sessao.salvarSessaoPortal(sessaoPortal());
    api.rastreadorDoPortal.marcarInteracao();
    respostas.push(json(200, sessaoPortal('token-do-portal-0003-abcdef')));
    expect(await api.renovarSessaoPortal()).not.toBeNull();
    expect(chamadas[0]?.url).toBe(`${PROXY_BASE}/plataforma/auth/renovar`);
    expect(cab(chamadas[0]?.init)[CABECALHO_USO]).toBeUndefined();
  });

  it('as expirações só avançam: o renovar lento e os cabeçalhos antigos não voltam o prazo; sessão nova zera (revisão 🟡4)', async () => {
    const { sessao } = await carregar();
    sessao.salvarSessaoPortal(sessaoPortal('token-do-portal-0001-abcdef', 119 * MIN));
    // resposta lenta de um renovar lido antes do "Continuar"
    sessao.salvarSessaoPortal(sessaoPortal('token-do-portal-0004-abcdef', 60 * MIN));
    expect(sessao.expiracoesDoPortal()).toEqual({ inatividadeEm: INICIO + 119 * MIN, tetoEm: INICIO + 8 * HORA });
    const ouvinte = vi.fn();
    sessao.assinarExpiracoesDoPortal(ouvinte);
    sessao.guardarExpiracoesDoPortal({ inatividadeEm: INICIO + 60 * MIN, tetoEm: INICIO + 8 * HORA });
    expect(sessao.expiracoesDoPortal()?.inatividadeEm).toBe(INICIO + 119 * MIN);
    expect(ouvinte).not.toHaveBeenCalled();
    sessao.guardarExpiracoesDoPortal({ inatividadeEm: INICIO + 130 * MIN, tetoEm: INICIO + 8 * HORA });
    expect(sessao.expiracoesDoPortal()?.inatividadeEm).toBe(INICIO + 130 * MIN);
    expect(ouvinte).toHaveBeenCalledTimes(1);

    sessao.limparSessaoPortal();
    sessao.salvarSessaoPortal(sessaoPortal('token-do-portal-0005-abcdef', 30 * MIN));
    expect(sessao.expiracoesDoPortal()?.inatividadeEm).toBe(INICIO + 30 * MIN);
  });
});

describe('T-0211: portal, fim da sessão', () => {
  it('401 SESSAO_INATIVA numa chamada: limpa a sessão; o Entrar recebe "Sua sessão expirou por inatividade." uma vez', async () => {
    const { api, sessao, rotas } = await carregar();
    sessao.salvarSessaoPortal(sessaoPortal());
    respostas.push(json(401, { codigo: 'SESSAO_INATIVA', mensagem: 'Sua sessão expirou por inatividade.' }));
    await expect(api.chamarPortal(rotas.ROTAS_PORTAL.empresas)).rejects.toMatchObject({ status: 401, codigo: 'SESSAO_INATIVA' });
    expect(sessao.lerSessaoPortal()).toBeNull();
    expect(sessao.expiracoesDoPortal()).toBeNull();
    expect(sessao.consumirFimDoPortal()).toEqual({ codigo: 'SESSAO_INATIVA', mensagem: 'Sua sessão expirou por inatividade.' });
    expect(sessao.consumirFimDoPortal()).toBeNull();
  });

  it('o renovar recusado no teto: "Sua sessão chegou ao limite de tempo. Entre novamente."', async () => {
    const { api, sessao } = await carregar();
    sessao.salvarSessaoPortal(sessaoPortal());
    respostas.push(json(401, { codigo: 'SESSAO_TETO', mensagem: 'Sua sessão chegou ao limite de tempo. Entre novamente.' }));
    expect(await api.PORTA_DA_SESSAO_PORTAL.conferir()).toEqual({ tipo: 'fim', fim: { codigo: 'SESSAO_TETO', mensagem: 'Sua sessão chegou ao limite de tempo. Entre novamente.' } });
    expect(sessao.lerSessaoPortal()).toBeNull();
    expect(sessao.consumirFimDoPortal()?.mensagem).toBe('Sua sessão chegou ao limite de tempo. Entre novamente.');
  });

  it('T-0226: a renovação antiga não restabelece o token após a saída', async () => {
    const { api, sessao } = await carregar();
    sessao.salvarSessaoPortal(sessaoPortal());
    let responder!: (res: Response) => void;
    vi.stubGlobal('fetch', () => new Promise<Response>(resolve => { responder = resolve; }));
    const renovacao = api.renovarSessaoPortal();
    sessao.limparSessaoPortal();
    responder(json(200, sessaoPortal('token-renovado-antigo-abcdef')));
    expect(await renovacao).toBeNull();
    expect(sessao.lerSessaoPortal()).toBeNull();
  });

  it('401 sem motivo (sessão inválida): limpa sem mensagem de inatividade', async () => {
    const { api, sessao, rotas } = await carregar();
    sessao.salvarSessaoPortal(sessaoPortal());
    respostas.push(json(401, { codigo: 'SESSAO_PLATAFORMA_INVALIDA', mensagem: 'Sua sessão do portal expirou. Entre de novo.' }));
    await expect(api.chamarPortal(rotas.ROTAS_PORTAL.empresas)).rejects.toMatchObject({ status: 401 });
    expect(sessao.lerSessaoPortal()).toBeNull();
    expect(sessao.consumirFimDoPortal()).toBeNull();
  });

  it('sessão vencida pelo relógio no teto: o motivo é o do teto', async () => {
    const { sessao } = await carregar();
    const s = sessaoPortal();
    expect(sessao.fimPeloRelogioDoPortal(s, INICIO + 8 * HORA - 1)).toBeNull();
    expect(sessao.fimPeloRelogioDoPortal(s, INICIO + 8 * HORA)).toBe('SESSAO_TETO');
  });
});

describe('T-0211: modo falso igual à API', () => {
  const login = async (falso: typeof import('./portal-falso'), rotas: typeof import('./portal-rotas')) => {
    const r = await falso.responderFalso('POST', rotas.ROTAS_PORTAL.login, { email: 'time@macuxi.com.br', senha: 'qualquer-1' }, {});
    const corpo = (await r.json()) as { token: string; expira_inatividade_em: string };
    expect(corpo.expira_inatividade_em).toBe(iso(60 * MIN));
    return { Authorization: `Bearer ${corpo.token}` };
  };

  it('59 min sem uso passa (com os cabeçalhos); 61 min recusa com SESSAO_INATIVA; o renovar não conta como uso', async () => {
    const { rotas } = await carregar();
    const falso = await import('./portal-falso');
    const auth = await login(falso, rotas);
    vi.setSystemTime(INICIO + 30 * MIN);
    const renovada = await falso.responderFalso('POST', rotas.ROTAS_PORTAL.renovar, undefined, auth);
    const nova = (await renovada.json()) as { token: string; expira_inatividade_em: string };
    expect(nova.expira_inatividade_em).toBe(iso(60 * MIN));
    const auth2 = { Authorization: `Bearer ${nova.token}` };

    vi.setSystemTime(INICIO + 59 * MIN);
    const ok = await falso.responderFalso('GET', rotas.ROTAS_PORTAL.empresas, undefined, auth2);
    expect(ok.status).toBe(200);
    expect(ok.headers.get(CABECALHO_EXPIRA_INATIVIDADE)).toBe(iso(60 * MIN));

    vi.setSystemTime(INICIO + 61 * MIN);
    const recusada = await falso.responderFalso('GET', rotas.ROTAS_PORTAL.empresas, undefined, auth2);
    expect(recusada.status).toBe(401);
    expect(await recusada.json()).toEqual({ codigo: 'SESSAO_INATIVA', mensagem: 'Sua sessão expirou por inatividade.' });
  });

  it('o uso e o "Continuar" renovam; o teto de 8 h recusa mesmo com uso', async () => {
    const { rotas } = await carregar();
    const falso = await import('./portal-falso');
    let auth = await login(falso, rotas);
    for (let h = 0.75; h < 8; h += 0.75) {
      vi.setSystemTime(INICIO + h * HORA);
      const r = await falso.responderFalso('GET', rotas.ROTAS_PORTAL.empresas, undefined, { ...auth, [CABECALHO_USO]: '1' });
      expect(r.status).toBe(200);
    }
    vi.setSystemTime(INICIO + 7 * HORA + 59 * MIN);
    const continuada = await falso.responderFalso('POST', rotas.ROTAS_PORTAL.continuar, undefined, auth);
    const corpo = (await continuada.json()) as { token: string; expira_inatividade_em: string };
    expect(corpo.expira_inatividade_em).toBe(iso(8 * HORA + 59 * MIN));
    auth = { Authorization: `Bearer ${corpo.token}` };
    vi.setSystemTime(INICIO + 8 * HORA);
    const teto = await falso.responderFalso('GET', rotas.ROTAS_PORTAL.empresas, undefined, { ...auth, [CABECALHO_USO]: '1' });
    expect(teto.status).toBe(401);
    expect(await teto.json()).toEqual({ codigo: 'SESSAO_TETO', mensagem: 'Sua sessão chegou ao limite de tempo. Entre novamente.' });
  });
});
