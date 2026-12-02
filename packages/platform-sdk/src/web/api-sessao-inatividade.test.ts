/**
 * ADR 0079 (T-0211, RN-CORE-82): o cliente web do BKO manda `x-macuxi-uso: 1` só no que o usuário fez, guarda as expirações
 * das respostas e, no 401 `SESSAO_INATIVA`/`SESSAO_TETO`, não renova: limpa a sessão e guarda o motivo para o Entrar.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAMINHO_COOKIE_SESSAO } from '../cookie-sessao';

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

let local: StorageFalso;
let sessao: StorageFalso;
let chamadas: { url: string; init: RequestInit }[];
let respostas: Response[];

function json(status: number, corpo: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json', ...headers } });
}

async function carregar() {
  vi.resetModules();
  const s = await import('./session');
  const a = await import('./api');
  return { ...s, ...a };
}

const uso = (i: number) => (chamadas[i]!.init.headers as Record<string, string>)['x-macuxi-uso'];
const USUARIO = { id: 'u1', name: 'Ana', perfil: 'admin' };

beforeEach(() => {
  local = new StorageFalso();
  sessao = new StorageFalso();
  chamadas = [];
  respostas = [];
  vi.stubGlobal('window', { localStorage: local, sessionStorage: sessao, addEventListener: () => undefined, removeEventListener: () => undefined });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return respostas.shift() ?? json(200, {});
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ADR 0079 D2: x-macuxi-uso', () => {
  it('GET sem interação não conta; o 1º GET depois de clique ou tecla conta, o 2º não; POST/PUT/DELETE sempre', async () => {
    const s = await carregar();
    s.saveSession('acesso-1', USUARIO);
    await s.api('/clientes');
    s.rastreadorDeUso.marcarInteracao();
    await s.api('/clientes');
    await s.api('/clientes');
    await s.api('/pedidos', { method: 'POST', body: {} });
    await s.api('/pedidos/1', { method: 'PUT', body: {} });
    await s.api('/pedidos/1', { method: 'DELETE' });
    expect([0, 1, 2, 3, 4, 5].map(uso)).toEqual([undefined, '1', undefined, '1', '1', '1']);
  });

  it('encaminha PATCH com o corpo e o token da sessão do BKO pelo proxy da API', async () => {
    const s = await carregar();
    s.saveSession('acesso-1', USUARIO);
    const body = { ativo: false };
    await s.api('/integracao/bases/base-demo', { method: 'PATCH', body });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]).toMatchObject({
      url: `${s.PROXY_BASE}/integracao/bases/base-demo`,
      init: {
        method: 'PATCH',
        headers: { Authorization: 'Bearer acesso-1', 'Content-Type': 'application/json', 'x-macuxi-uso': '1' },
        body: JSON.stringify(body),
      },
    });
  });

  it('uso: false nunca manda (consulta automática), mesmo depois de clique; uso: true sempre (o "Continuar")', async () => {
    const s = await carregar();
    s.saveSession('acesso-1', USUARIO);
    s.rastreadorDeUso.marcarInteracao();
    await s.api('/painel', { uso: false });
    await s.api('/painel');
    await s.api('/auth/continuar', { method: 'POST', uso: true });
    await s.api('/pedidos', { method: 'POST', uso: false });
    expect([0, 1, 2, 3].map(uso)).toEqual([undefined, '1', '1', undefined]);
  });

  it('sem sessão (login) e na renovação pelo cookie não manda', async () => {
    const s = await carregar();
    await s.api('/auth/login', { method: 'POST', body: {}, sessaoWeb: true });
    s.saveSession('acesso-1', USUARIO);
    s.rastreadorDeUso.marcarInteracao();
    respostas.push(json(200, { access_token: 'acesso-2' }));
    await s.renovarAcesso();
    expect(chamadas[1]!.url).toBe(`${CAMINHO_COOKIE_SESSAO}/refresh`);
    expect([0, 1].map(uso)).toEqual([undefined, undefined]);
  });

  it('401 por token vencido: a repetição depois da renovação leva o mesmo uso', async () => {
    const s = await carregar();
    s.saveSession('acesso-1', USUARIO);
    s.rastreadorDeUso.marcarInteracao();
    respostas.push(json(401, { codigo: 'NAO_AUTENTICADO' }), json(200, { access_token: 'acesso-2' }), json(200, { ok: true }));
    expect(await s.api('/clientes')).toEqual({ ok: true });
    expect([0, 2].map(uso)).toEqual(['1', '1']);
  });

  it('os ouvintes de pointerdown e keydown (captura, passivos) alimentam o rastreador e saem no desligar', async () => {
    const s = await carregar();
    const ouvintes = new Map<string, () => void>();
    const alvo = {
      addEventListener: vi.fn((t: string, fn: () => void) => void ouvintes.set(t, fn)),
      removeEventListener: vi.fn((t: string) => void ouvintes.delete(t)),
    };
    const r = s.criarRastreadorDeUso();
    const desligar = s.instalarOuvintesDeUso(r, alvo);
    expect([...ouvintes.keys()]).toEqual(['pointerdown', 'keydown']);
    expect(alvo.addEventListener).toHaveBeenCalledWith('keydown', expect.any(Function), { capture: true, passive: true });
    expect(r.cabecalhos('GET')).toEqual({});
    ouvintes.get('keydown')!();
    expect(r.cabecalhos('GET')).toEqual({ 'x-macuxi-uso': '1' });
    expect(r.cabecalhos('GET')).toEqual({});
    desligar();
    expect(ouvintes.size).toBe(0);
  });
});

describe('ADR 0079 D5: expirações e fim da sessão', () => {
  const H = { 'x-macuxi-expira-inatividade': '2026-11-30T15:00:00.000Z', 'x-macuxi-expira-teto': '2026-11-30T22:00:00.000Z' };

  it('guarda as expirações dos cabeçalhos da resposta e avisa quem assina', async () => {
    const s = await carregar();
    s.saveSession('acesso-1', USUARIO);
    const aviso = vi.fn();
    s.assinarExpiracoesDaSessao(aviso);
    expect(s.expiracoesDaSessao()).toBeNull();
    respostas.push(json(200, {}, H), json(200, {}, H));
    await s.api('/clientes');
    await s.api('/clientes');
    expect(s.expiracoesDaSessao()).toEqual({ inatividadeEm: Date.parse(H['x-macuxi-expira-inatividade']), tetoEm: Date.parse(H['x-macuxi-expira-teto']) });
    expect(aviso).toHaveBeenCalledTimes(1);
  });

  it('as expirações só avançam: a resposta lenta, com inatividade menor, não traz o aviso de volta', async () => {
    const s = await carregar();
    s.saveSession('acesso-1', USUARIO);
    const aviso = vi.fn();
    s.assinarExpiracoesDaSessao(aviso);
    const depois = { ...H, 'x-macuxi-expira-inatividade': '2026-11-30T15:10:00.000Z' };
    respostas.push(json(200, {}, depois), json(200, {}, H));
    await s.api('/clientes');
    await s.api('/clientes');
    expect(s.expiracoesDaSessao()).toEqual({ inatividadeEm: Date.parse(depois['x-macuxi-expira-inatividade']), tetoEm: Date.parse(H['x-macuxi-expira-teto']) });
    expect(aviso).toHaveBeenCalledTimes(1);
    s.clearSession();
    respostas.push(json(200, {}, H));
    s.saveSession('acesso-2', USUARIO);
    await s.api('/clientes');
    expect(s.expiracoesDaSessao()?.inatividadeEm).toBe(Date.parse(H['x-macuxi-expira-inatividade']));
  });

  it('o refresh guarda as expirações do corpo', async () => {
    const s = await carregar();
    s.saveSession('acesso-1', USUARIO);
    respostas.push(json(200, { access_token: 'acesso-2', expira_inatividade_em: H['x-macuxi-expira-inatividade'], expira_teto_em: H['x-macuxi-expira-teto'] }));
    await s.renovarAcesso();
    expect(s.expiracoesDaSessao()?.tetoEm).toBe(Date.parse(H['x-macuxi-expira-teto']));
  });

  it.each(['SESSAO_INATIVA', 'SESSAO_TETO'])('401 %s não renova: limpa a sessão, apaga as expirações e guarda o motivo', async (codigo) => {
    const s = await carregar();
    s.saveSession('acesso-1', USUARIO);
    respostas.push(json(200, {}, H), json(401, { codigo, mensagem: 'Texto do servidor.' }));
    await s.api('/clientes');
    await expect(s.api('/clientes')).rejects.toMatchObject({ status: 401, code: codigo, message: 'Texto do servidor.' });
    expect(chamadas).toHaveLength(2);
    expect(local.getItem('macuxi.web.user')).toBeNull();
    expect(s.expiracoesDaSessao()).toBeNull();
    expect(s.fimDaSessao()).toEqual({ codigo, mensagem: 'Texto do servidor.' });
    s.descartarFimDaSessao();
    expect(s.fimDaSessao()).toBeNull();
  });

  it('token vencido e refresh recusado com SESSAO_TETO: o erro e o motivo são os do refresh', async () => {
    const s = await carregar();
    s.saveSession('acesso-1', USUARIO);
    respostas.push(
      json(401, { codigo: 'NAO_AUTENTICADO', mensagem: 'Faça login.' }),
      json(401, { codigo: 'SESSAO_TETO', mensagem: 'Sua sessão chegou ao limite de tempo. Entre novamente.' }),
    );
    await expect(s.api('/clientes')).rejects.toMatchObject({ code: 'SESSAO_TETO' });
    expect(s.fimDaSessao()?.codigo).toBe('SESSAO_TETO');
    expect(s.getToken()).toBeNull();
  });

  it('aba nova com cookie inativo: a restauração termina anônima com o motivo; o próximo login apaga o motivo', async () => {
    local.setItem('macuxi.web.user', JSON.stringify(USUARIO));
    const s = await carregar();
    respostas.push(json(401, { codigo: 'SESSAO_INATIVA', mensagem: 'Sua sessão expirou por inatividade.' }));
    await s.restaurarSessao();
    expect(s.instantaneoDaSessao()).toBe('');
    expect(s.fimDaSessao()?.codigo).toBe('SESSAO_INATIVA');
    s.saveSession('acesso-9', USUARIO);
    expect(s.fimDaSessao()).toBeNull();
  });

  it('401 comum continua sem motivo de fim (sessão inválida, recusa sem código)', async () => {
    const s = await carregar();
    s.saveSession('acesso-1', USUARIO);
    respostas.push(json(401, {}), json(401, { codigo: 'SESSAO_INVALIDA' }));
    await expect(s.api('/clientes')).rejects.toMatchObject({ status: 401 });
    expect(s.fimDaSessao()).toBeNull();
  });
});
