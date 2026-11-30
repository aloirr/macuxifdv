/** ADR 0079 (T-0211, RN-CORE-82): constantes, cabeçalhos e funções puras da sessão web por inatividade. */
import { describe, expect, it } from 'vitest';
import {
  avisoDeExpiracao,
  CABECALHO_EXPIRA_INATIVIDADE,
  CABECALHO_EXPIRA_TETO,
  CABECALHO_USO,
  cabecalhosDeExpiracao,
  CODIGO_SESSAO_INATIVA,
  CODIGO_SESSAO_TETO,
  ehFimDeSessao,
  ExpiracoesSessaoSchema,
  expiracoesNoRelogioLocal,
  lerExpiracoesDaResposta,
  MENSAGEM_SESSAO_INATIVA,
  MENSAGEM_SESSAO_TETO,
  mensagemDoFimDeSessao,
  pediuUso,
  SESSAO_PLATAFORMA,
  SESSAO_WEB,
  SessaoPortalSchema,
} from './index';

describe('ADR 0079: contrato da sessão web (lista de compatibilidade da D9)', () => {
  it('limites, nomes dos cabeçalhos, códigos e textos sem prefixo', () => {
    expect(SESSAO_WEB).toEqual({ inatividadeMin: 60, tetoHorasBko: 12, tetoHorasPortal: 8, marcarUsoS: 60, avisoAntesS: 120 });
    expect(SESSAO_WEB.tetoHorasPortal).toBe(SESSAO_PLATAFORMA.maximaHoras);
    expect(Object.isFrozen(SESSAO_WEB)).toBe(true);
    expect([CABECALHO_USO, CABECALHO_EXPIRA_INATIVIDADE, CABECALHO_EXPIRA_TETO]).toEqual(['x-macuxi-uso', 'x-macuxi-expira-inatividade', 'x-macuxi-expira-teto']);
    expect([CODIGO_SESSAO_INATIVA, CODIGO_SESSAO_TETO]).toEqual(['SESSAO_INATIVA', 'SESSAO_TETO']);
    expect(MENSAGEM_SESSAO_INATIVA).toBe('Sua sessão expirou por inatividade.');
    expect(MENSAGEM_SESSAO_TETO).toBe('Sua sessão chegou ao limite de tempo. Entre novamente.');
    expect(mensagemDoFimDeSessao('SESSAO_TETO')).toBe(MENSAGEM_SESSAO_TETO);
    expect(mensagemDoFimDeSessao('SESSAO_INATIVA')).toBe(MENSAGEM_SESSAO_INATIVA);
  });

  it('só SESSAO_INATIVA e SESSAO_TETO são fim de sessão (o resto renova como antes)', () => {
    expect(ehFimDeSessao('SESSAO_INATIVA')).toBe(true);
    expect(ehFimDeSessao('SESSAO_TETO')).toBe(true);
    for (const c of ['SESSAO_INVALIDA', 'NAO_AUTENTICADO', 'SESSAO_PLATAFORMA_INVALIDA', undefined, null, 1]) expect(ehFimDeSessao(c)).toBe(false);
  });
});

describe('ADR 0079 D2: servidor lê o uso e escreve as expirações', () => {
  it('só x-macuxi-uso: 1 conta como uso', () => {
    expect(pediuUso({ 'x-macuxi-uso': '1' })).toBe(true);
    expect(pediuUso({ 'x-macuxi-uso': ' 1 ' })).toBe(true);
    for (const v of [undefined, '', '0', 'true', '2']) expect(pediuUso({ 'x-macuxi-uso': v })).toBe(false);
    expect(pediuUso({})).toBe(false);
  });

  it('os dois cabeçalhos da resposta saem das expirações', () => {
    const exp = { expira_inatividade_em: '2026-11-30T15:00:00.000Z', expira_teto_em: '2026-12-01T02:00:00.000Z' };
    expect(ExpiracoesSessaoSchema.parse(exp)).toEqual(exp);
    expect(cabecalhosDeExpiracao(exp)).toEqual({ 'x-macuxi-expira-inatividade': exp.expira_inatividade_em, 'x-macuxi-expira-teto': exp.expira_teto_em });
  });
});

describe('ADR 0079 D5: cliente acerta o relógio e decide o aviso', () => {
  const servidor = Date.parse('2026-11-30T14:00:00Z');

  it('desloca as expirações pelo desvio entre o Date da resposta e o relógio local', () => {
    const local = servidor + 30_000; // relógio local 30 s adiantado
    const h = new Headers({
      [CABECALHO_EXPIRA_INATIVIDADE]: '2026-11-30T15:00:00Z',
      [CABECALHO_EXPIRA_TETO]: '2026-11-30T22:00:00Z',
      date: new Date(servidor).toUTCString(),
    });
    expect(lerExpiracoesDaResposta(h, local)).toEqual({ inatividadeEm: Date.parse('2026-11-30T15:00:30Z'), tetoEm: Date.parse('2026-11-30T22:00:30Z') });
  });

  it('sem Date válido usa os instantes como vieram; sem as duas expirações, null', () => {
    expect(expiracoesNoRelogioLocal({ expira_inatividade_em: '2026-11-30T15:00:00Z', expira_teto_em: '2026-11-30T22:00:00Z' }, 'x', 5)).toEqual({
      inatividadeEm: Date.parse('2026-11-30T15:00:00Z'),
      tetoEm: Date.parse('2026-11-30T22:00:00Z'),
    });
    expect(lerExpiracoesDaResposta(new Headers({ [CABECALHO_EXPIRA_TETO]: '2026-11-30T22:00:00Z' }), 0)).toBeNull();
    expect(expiracoesNoRelogioLocal({ expira_inatividade_em: 'não é data', expira_teto_em: '2026-11-30T22:00:00Z' }, null, 0)).toBeNull();
  });

  it('aviso 2 min antes da menor; "Continuar" só quando a menor é a inatividade', () => {
    const exp = { inatividadeEm: servidor + 60 * 60_000, tetoEm: servidor + 10 * 3_600_000 };
    expect(avisoDeExpiracao(exp, servidor)).toMatchObject({ mostrar: false, motivo: 'inatividade', continuar: true });
    expect(avisoDeExpiracao(exp, exp.inatividadeEm - 120_001).mostrar).toBe(false);
    expect(avisoDeExpiracao(exp, exp.inatividadeEm - 120_000)).toMatchObject({ mostrar: true, restanteMs: 120_000, expiraEm: exp.inatividadeEm });
    const noTeto = { inatividadeEm: servidor + 60 * 60_000, tetoEm: servidor + 30 * 60_000 };
    expect(avisoDeExpiracao(noTeto, noTeto.tetoEm - 60_000)).toMatchObject({ mostrar: true, motivo: 'teto', continuar: false });
    expect(avisoDeExpiracao({ inatividadeEm: 10, tetoEm: 10 }, 20)).toMatchObject({ motivo: 'teto', continuar: false, restanteMs: 0 });
  });
});

describe('ADR 0079 D5: SessaoPortalSchema ganha expira_inatividade_em (aditivo)', () => {
  const base = {
    token: 'x'.repeat(30),
    expira_em: '2026-11-30T14:15:00Z',
    sessao_expira_em: '2026-11-30T22:00:00Z',
    tipo: 'super_admin' as const,
    empresa: null,
    empresas: [],
  };
  it('aceita sem o campo (API anterior) e com o campo', () => {
    expect(SessaoPortalSchema.safeParse(base).success).toBe(true);
    expect(SessaoPortalSchema.parse({ ...base, expira_inatividade_em: '2026-11-30T15:00:00Z' }).expira_inatividade_em).toBe('2026-11-30T15:00:00Z');
    expect(SessaoPortalSchema.safeParse({ ...base, expira_inatividade_em: 'ontem' }).success).toBe(false);
  });
});
