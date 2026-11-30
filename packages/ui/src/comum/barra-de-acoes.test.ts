/** Regra 12 (30/11/2026): ordem e conferência da barra de ações (docs/design/v1044-entrada-sem-empresa.md §6). */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { acusarBarraDeAcoes, BARRA_DE_ACOES, conferirBarraDeAcoes, ordenarAcoesDaBarra, type PapelNaBarra } from './barra-de-acoes';

const a = (id: string, papel: PapelNaBarra) => ({ id, rotulo: id, papel });

describe('ordenarAcoesDaBarra', () => {
  it('principal à esquerda, destrutiva por último, qualquer que seja a ordem de quem chama', () => {
    const r = ordenarAcoesDaBarra([a('Excluir', 'perigo'), a('Voltar ao login', 'secundaria'), a('Salvar', 'principal')]);
    expect(r.map((x) => x.id)).toEqual(['Salvar', 'Voltar ao login', 'Excluir']);
  });
  it('mesmo papel: mantém a ordem de quem chama', () => {
    const r = ordenarAcoesDaBarra([a('B', 'secundaria'), a('A', 'secundaria'), a('P', 'principal')]);
    expect(r.map((x) => x.id)).toEqual(['P', 'B', 'A']);
  });
  it('não altera a lista recebida', () => {
    const lista = [a('X', 'perigo'), a('P', 'principal')];
    ordenarAcoesDaBarra(lista);
    expect(lista.map((x) => x.id)).toEqual(['X', 'P']);
  });
});

describe('conferirBarraDeAcoes', () => {
  it('Esqueci a senha (principal + voltar) está ok', () => {
    expect(conferirBarraDeAcoes([a('Enviar instruções', 'principal'), a('Voltar ao login', 'secundaria')])).toEqual([]);
  });
  it('acusa duas principais, barra vazia, ação a mais e rótulo vazio', () => {
    expect(conferirBarraDeAcoes([a('A', 'principal'), a('B', 'principal')])).toContain('mais de uma ação principal');
    expect(conferirBarraDeAcoes([])).toContain('barra sem ação');
    expect(conferirBarraDeAcoes([a('A', 'principal'), a('B', 'secundaria'), a('C', 'secundaria'), a('D', 'perigo')])).toContain(
      `mais de ${BARRA_DE_ACOES.maxAcoes} ações na barra`,
    );
    expect(conferirBarraDeAcoes([{ papel: 'principal', rotulo: ' ' }])).toContain('ação sem rótulo');
  });
});

describe('acusarBarraDeAcoes', () => {
  afterEach(() => vi.restoreAllMocks());
  it('acusa em desenvolvimento e cala em produção', () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {});
    acusarBarraDeAcoes([a('A', 'principal'), a('B', 'principal')], false);
    expect(erro).not.toHaveBeenCalled();
    acusarBarraDeAcoes([a('A', 'principal'), a('B', 'principal')], true);
    expect(erro).toHaveBeenCalledTimes(1);
  });
});

describe('medidas', () => {
  it('celular: botões de 52 (alvo ≥ 44), até 2 por linha; web reserva a altura da barra', () => {
    expect(BARRA_DE_ACOES.alturaNoCelular).toBeGreaterThanOrEqual(44);
    expect(BARRA_DE_ACOES.porLinhaNoCelular).toBe(2);
    expect(BARRA_DE_ACOES.reservaNoWeb).toBeGreaterThanOrEqual(42 + 2 * BARRA_DE_ACOES.respiro.topo);
  });
});
