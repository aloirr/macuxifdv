/**
 * T-0211 (ADR 0079 D5; RN-CORE-82; spec docs/design/v1044-sessao-inatividade.md §2): o vigia do aviso "Sua sessão vai
 * expirar", com relógio falso e uma porta falsa (o servidor).
 * - o aviso abre 2 min antes da menor expiração (aos 58 min sem uso), com "Continuar" só na inatividade;
 * - "Continuar" renova (expirações novas: o aviso some); sem rede, o aviso fica;
 * - no zero (60 min), confere no servidor e volta ao Entrar com o texto exato do SDK;
 * - no teto, sem "Continuar"; "Entendi" fecha até o fim; no fim, o texto do teto;
 * - uso em outra aba (o servidor devolve prazo novo ao conferir) não encerra nem mostra aviso;
 * - consultas automáticas (`usoDaConsulta`) não contam como uso.
 */
import { MENSAGEM_SESSAO_INATIVA, MENSAGEM_SESSAO_TETO, type ExpiracoesLocais } from '@macuxi/platform-sdk';
import type { FimDaSessao } from '@macuxi/platform-sdk/web';
import { describe, expect, it, vi } from 'vitest';

import { criarVigiaDeSessao, usoDaConsulta, type PortaDaSessao, type ResultadoDaSessao } from './vigia-sessao';

const MIN = 60_000;
const HORA = 60 * MIN;
const INICIO = Date.UTC(2026, 10, 30, 13, 0, 0);

/** Porta falsa: o "servidor" guarda as expirações; `conferir` e `continuar` respondem o que o teste mandar. */
function portaFalsa(exp: ExpiracoesLocais | null) {
  let atual = exp;
  const ouvintes = new Set<() => void>();
  const fins: (FimDaSessao | null)[] = [];
  const respostaConferir: { r: ResultadoDaSessao; novas?: ExpiracoesLocais } = { r: { tipo: 'viva' } };
  const respostaContinuar: { r: ResultadoDaSessao; novas?: ExpiracoesLocais } = { r: { tipo: 'viva' } };
  const mudar = (e: ExpiracoesLocais | null) => {
    atual = e;
    for (const o of ouvintes) o();
  };
  const porta: PortaDaSessao = {
    expiracoes: () => atual,
    assinar: (o) => {
      ouvintes.add(o);
      return () => ouvintes.delete(o);
    },
    conferir: vi.fn(async () => {
      if (respostaConferir.novas) mudar(respostaConferir.novas);
      return respostaConferir.r;
    }),
    continuar: vi.fn(async () => {
      if (respostaContinuar.novas) mudar(respostaContinuar.novas);
      return respostaContinuar.r;
    }),
    encerrar: (fim) => {
      fins.push(fim);
      mudar(null);
    },
  };
  return { porta, fins, respostaConferir, respostaContinuar, mudar };
}

/** Deixa as promessas do vigia (conferir, continuar) terminarem. */
const esperar = () => new Promise((r) => setTimeout(r, 0));

function relogio() {
  let agora = INICIO;
  return { agora: () => agora, ir: (ms: number) => (agora = INICIO + ms) };
}

const exp = (inatividadeMs: number, tetoMs = 12 * HORA): ExpiracoesLocais => ({ inatividadeEm: INICIO + inatividadeMs, tetoEm: INICIO + tetoMs });

describe('T-0211: aviso de inatividade (RN-CORE-82)', () => {
  it('não aparece aos 57:59; aparece aos 58 min com "Continuar" e confere uma vez no servidor, sem contar como uso', async () => {
    const r = relogio();
    const f = portaFalsa(exp(60 * MIN));
    const v = criarVigiaDeSessao(f.porta, r.agora);
    v.ligar();
    r.ir(57 * MIN + 59_000);
    v.avaliar();
    expect(v.estado().aviso).toBeNull();
    expect(f.porta.conferir).not.toHaveBeenCalled();

    r.ir(58 * MIN);
    v.avaliar();
    expect(v.estado().aviso).toMatchObject({ mostrar: true, motivo: 'inatividade', continuar: true, restanteMs: 2 * MIN });
    await esperar();
    expect(f.porta.conferir).toHaveBeenCalledTimes(1);
    expect(f.porta.continuar).not.toHaveBeenCalled();

    // o relógio anda e o aviso conta; a conferência não se repete para o mesmo prazo
    r.ir(59 * MIN);
    v.avaliar();
    expect(v.estado().aviso?.restanteMs).toBe(MIN);
    await esperar();
    expect(f.porta.conferir).toHaveBeenCalledTimes(1);
  });

  it('"Continuar" renova: expirações novas, o aviso some e a sessão segue', async () => {
    const r = relogio();
    const f = portaFalsa(exp(60 * MIN));
    const v = criarVigiaDeSessao(f.porta, r.agora);
    v.ligar();
    r.ir(58 * MIN + 30_000);
    v.avaliar();
    f.respostaContinuar.novas = exp(58 * MIN + 30_000 + 60 * MIN);
    const p = v.continuar();
    expect(v.estado().continuando).toBe(true);
    await p;
    expect(f.porta.continuar).toHaveBeenCalledTimes(1);
    expect(v.estado()).toEqual({ aviso: null, continuando: false });
    r.ir(61 * MIN);
    v.avaliar();
    expect(v.estado().aviso).toBeNull();
    expect(f.fins).toEqual([]);
  });

  it('"Continuar" sem rede: o aviso fica aberto e a contagem segue', async () => {
    const r = relogio();
    const f = portaFalsa(exp(60 * MIN));
    const v = criarVigiaDeSessao(f.porta, r.agora);
    v.ligar();
    r.ir(59 * MIN);
    v.avaliar();
    f.respostaContinuar.r = { tipo: 'sem_conexao' };
    await v.continuar();
    expect(v.estado()).toMatchObject({ continuando: false, aviso: { motivo: 'inatividade', restanteMs: MIN } });
    expect(f.fins).toEqual([]);
  });

  it('aos 60 min sem uso: confere no servidor e volta ao Entrar com "Sua sessão expirou por inatividade."', async () => {
    const r = relogio();
    const f = portaFalsa(exp(60 * MIN));
    const v = criarVigiaDeSessao(f.porta, r.agora);
    v.ligar();
    r.ir(58 * MIN);
    v.avaliar();
    await esperar();
    r.ir(60 * MIN);
    v.avaliar();
    await esperar();
    expect(f.porta.conferir).toHaveBeenCalledTimes(2);
    expect(f.fins).toEqual([{ codigo: 'SESSAO_INATIVA', mensagem: MENSAGEM_SESSAO_INATIVA }]);
    expect(f.fins[0]?.mensagem).toBe('Sua sessão expirou por inatividade.');
    expect(v.estado().aviso).toBeNull();
    // não encerra duas vezes
    v.avaliar();
    await esperar();
    expect(f.fins).toHaveLength(1);
  });

  it('o servidor recusa ao conferir: vale o motivo dele', async () => {
    const r = relogio();
    const f = portaFalsa(exp(60 * MIN));
    f.respostaConferir.r = { tipo: 'fim', fim: { codigo: 'SESSAO_TETO', mensagem: MENSAGEM_SESSAO_TETO } };
    const v = criarVigiaDeSessao(f.porta, r.agora);
    v.ligar();
    r.ir(60 * MIN);
    v.avaliar();
    await esperar();
    expect(f.fins).toEqual([{ codigo: 'SESSAO_TETO', mensagem: MENSAGEM_SESSAO_TETO }]);
  });

  it('sem rede no fim do prazo: vale o relógio (volta ao Entrar com o texto da inatividade)', async () => {
    const r = relogio();
    const f = portaFalsa(exp(60 * MIN));
    f.respostaConferir.r = { tipo: 'sem_conexao' };
    const v = criarVigiaDeSessao(f.porta, r.agora);
    v.ligar();
    r.ir(60 * MIN + 1_000);
    v.avaliar();
    await esperar();
    expect(f.fins).toEqual([{ codigo: 'SESSAO_INATIVA', mensagem: MENSAGEM_SESSAO_INATIVA }]);
  });

  it('uso em outra aba: ao abrir o aviso, a conferência traz prazo novo e o aviso some, sem encerrar', async () => {
    const r = relogio();
    const f = portaFalsa(exp(60 * MIN));
    f.respostaConferir.novas = exp(90 * MIN);
    const v = criarVigiaDeSessao(f.porta, r.agora);
    v.ligar();
    r.ir(58 * MIN);
    v.avaliar();
    await esperar();
    expect(v.estado().aviso).toBeNull();
    r.ir(60 * MIN);
    v.avaliar();
    await esperar();
    expect(f.fins).toEqual([]);
  });

  it('sem expirações (API anterior, demonstração): nunca avisa nem confere', async () => {
    const r = relogio();
    const f = portaFalsa(null);
    const v = criarVigiaDeSessao(f.porta, r.agora);
    v.ligar();
    r.ir(13 * HORA);
    v.avaliar();
    await esperar();
    expect(v.estado().aviso).toBeNull();
    expect(f.porta.conferir).not.toHaveBeenCalled();
  });
});

describe('T-0211: aviso do teto (12 h no BKO, 8 h no portal)', () => {
  it('teto antes da inatividade: aviso sem "Continuar"; "Entendi" fecha até o fim; no fim, o texto do teto', async () => {
    const r = relogio();
    // perto das 8 h de sessão (portal), com uso recente: a menor é o teto
    const f = portaFalsa({ inatividadeEm: INICIO + 8 * HORA + 30 * MIN, tetoEm: INICIO + 8 * HORA });
    const v = criarVigiaDeSessao(f.porta, r.agora);
    v.ligar();
    r.ir(8 * HORA - 2 * MIN);
    v.avaliar();
    expect(v.estado().aviso).toMatchObject({ motivo: 'teto', continuar: false });
    await esperar();

    v.fechar();
    expect(v.estado().aviso).toBeNull();
    r.ir(8 * HORA - MIN);
    v.avaliar();
    expect(v.estado().aviso).toBeNull();

    r.ir(8 * HORA);
    v.avaliar();
    await esperar();
    expect(f.fins).toEqual([{ codigo: 'SESSAO_TETO', mensagem: MENSAGEM_SESSAO_TETO }]);
    expect(f.fins[0]?.mensagem).toBe('Sua sessão chegou ao limite de tempo. Entre novamente.');
    expect(f.porta.continuar).not.toHaveBeenCalled();
  });
});

describe('T-0211: consultas automáticas não contam como uso (ADR 0079 D2)', () => {
  const ctx = (dataUpdatedAt: number | null) => ({
    queryKey: ['x'] as const,
    client: { getQueryState: () => (dataUpdatedAt === null ? undefined : { dataUpdatedAt }) },
  });
  it('a repetição (com dados no cache) vai com uso: false; a primeira carga segue a regra do rastreador', () => {
    expect(usoDaConsulta(ctx(INICIO))).toBe(false);
    expect(usoDaConsulta(ctx(0))).toBeUndefined();
    expect(usoDaConsulta(ctx(null))).toBeUndefined();
  });
});

/** Promessa que o teste resolve na hora que quiser (resposta lenta do servidor). */
function adiada<T>() {
  let resolver!: (v: T) => void;
  const promessa = new Promise<T>((r) => (resolver = r));
  return { promessa, resolver };
}

describe('T-0211: "Continuar" no fim do prazo, com o refresh respondendo por último (revisão 🟡2)', () => {
  it('"Continuar" a 1 s do fim: o vigia não confere enquanto ele está em curso e não encerra a aba', async () => {
    const r = relogio();
    const f = portaFalsa(exp(60 * MIN));
    const v = criarVigiaDeSessao(f.porta, r.agora);
    v.ligar();
    r.ir(58 * MIN);
    v.avaliar();
    await esperar();
    expect(f.porta.conferir).toHaveBeenCalledTimes(1);

    const cont = adiada<ResultadoDaSessao>();
    vi.mocked(f.porta.continuar).mockImplementationOnce(() => cont.promessa);
    r.ir(60 * MIN - 1000);
    const clique = v.continuar();
    await esperar();
    expect(f.porta.continuar).toHaveBeenCalledTimes(1);

    r.ir(60 * MIN + 1000);
    v.avaliar();
    await esperar();
    expect(f.porta.conferir).toHaveBeenCalledTimes(1);
    expect(f.fins).toEqual([]);

    f.mudar(exp(121 * MIN));
    cont.resolver({ tipo: 'viva' });
    await clique;
    await esperar();
    expect(f.fins).toEqual([]);
    expect(v.estado()).toEqual({ aviso: null, continuando: false });
  });

  it('com a conferência em curso, o "Continuar" espera a resposta dela e só depois vai ao servidor', async () => {
    const r = relogio();
    const f = portaFalsa(exp(60 * MIN));
    const conf = adiada<ResultadoDaSessao>();
    vi.mocked(f.porta.conferir).mockImplementationOnce(() => conf.promessa);
    const v = criarVigiaDeSessao(f.porta, r.agora);
    v.ligar();
    r.ir(58 * MIN);
    v.avaliar();
    expect(f.porta.conferir).toHaveBeenCalledTimes(1);

    r.ir(60 * MIN - 1000);
    f.respostaContinuar.novas = exp(121 * MIN);
    const clique = v.continuar();
    await esperar();
    expect(f.porta.continuar).not.toHaveBeenCalled();
    expect(v.estado().continuando).toBe(true);

    // a conferência responde por último, com o prazo antigo e o fim já passado
    r.ir(60 * MIN + 1000);
    conf.resolver({ tipo: 'viva' });
    await clique;
    await esperar();
    expect(f.porta.continuar).toHaveBeenCalledTimes(1);
    expect(f.porta.conferir).toHaveBeenCalledTimes(1);
    expect(f.fins).toEqual([]);
    expect(v.estado()).toEqual({ aviso: null, continuando: false });
  });
});
