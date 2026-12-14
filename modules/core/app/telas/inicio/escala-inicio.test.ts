/** R-20261114-153500: o Início escala pela janela e pela fonte do sistema e sempre cabe sem rolar nos tamanhos de referência. */
import { ALVO_TOQUE, CABECALHO } from '@macuxi/ui/mobile/puro';
import { describe, expect, it } from 'vitest';

import { alturaDoPainel, escalaInicio, fonteDoSistemaValida, tamanhosParaFator, FATOR_MINIMO, linhasDeTexto, alturaDeLinha, PISO_LETRA_DP } from './escala-inicio';

const KIT = { h2: 17, label: 12, sub: 13, ultima: 12, saudacao: 22 };
const FRASE = 'Cada cliente atendido é uma relação que cresce.';
const TELAS: [number, number][] = [[360, 640], [360, 800], [393, 852], [412, 915]];

describe('R-20261114-153500: escala do Início', () => {
  for (const [largura, altura] of TELAS) {
    for (const fontScale of [1, 1.15]) {
      it(`${largura}x${altura} com fonte ${fontScale}: cabe sem rolar, com letra legível e alvos de toque de 48 dp`, () => {
        const e = escalaInicio({ kit: KIT, largura, altura, fontScale, topo: 24, base: 24, frase: FRASE });
        expect(e.cabe).toBe(true);
        expect(e.rolarTudo).toBe(false);
        expect(e.estimada).toBeLessThanOrEqual(e.disponivel);
        expect(e.fator).toBeGreaterThanOrEqual(FATOR_MINIMO);
        for (const corpo of Object.values(e.fonte)) expect(corpo * fontScale).toBeGreaterThanOrEqual(PISO_LETRA_DP - 0.5);
        expect(e.rodape.botao).toBeGreaterThanOrEqual(ALVO_TOQUE);
      });
    }
  }

  it('320 dp distribui os seis indicadores em três pares e prevê a segunda linha da saudação', () => {
    const base = { kit: KIT, largura: 320, altura: 640, fontScale: 1, topo: 24, base: 24 };
    expect(escalaInicio(base).colunasProdutividade).toBe(2);
    expect(escalaInicio({ ...base, largura: 390 }).colunasProdutividade).toBe(3);
    expect(escalaInicio({ ...base, largura: 390, fontScale: 1.6 }).colunasProdutividade).toBe(2);
    const t = tamanhosParaFator(1, 1, KIT);
    const curta = alturaDoPainel(t, { ...base, saudacao: 'Olá', frase: 'Bom trabalho' });
    const longa = alturaDoPainel(t, { ...base, saudacao: 'Boa tarde, Maria Alexandra Fernanda.', frase: 'Bom trabalho' });
    expect(longa).toBeGreaterThan(curta);
  });

  it('telas altas ficam na escala cheia (fator 1) e a baixa encolhe', () => {
    expect(escalaInicio({ kit: KIT, largura: 412, altura: 915, fontScale: 1, topo: 24, base: 24, frase: FRASE }).fator).toBe(1);
    expect(escalaInicio({ kit: KIT, largura: 360, altura: 640, fontScale: 1.15, topo: 24, base: 24, frase: FRASE }).fator).toBeLessThan(1);
  });

  it('a escala é monotônica: janela menor nunca dá fator maior; fonte maior nunca dá fator maior', () => {
    const f = (altura: number, fontScale: number) => escalaInicio({ kit: KIT, largura: 360, altura, fontScale, topo: 24, base: 24, frase: FRASE }).fator;
    expect(f(640, 1)).toBeLessThanOrEqual(f(700, 1));
    expect(f(700, 1)).toBeLessThanOrEqual(f(800, 1));
    expect(f(640, 1.15)).toBeLessThanOrEqual(f(640, 1));
  });

  it('janela minúscula ou fonte enorme: fator mínimo e cabe falso (o meio rola em vez de cortar)', () => {
    const e = escalaInicio({ kit: KIT, largura: 320, altura: 480, fontScale: 1.5, topo: 24, base: 24, frase: FRASE });
    expect(e.fator).toBe(FATOR_MINIMO);
    expect(e.cabe).toBe(false);
  });

  it.each([undefined, FRASE])('mantém as ações na tela longa e libera a rolagem conjunta se a janela encolher, com frase %s', (frase) => {
    const janela = { kit: KIT, largura: 390, altura: 844, fontScale: 1.3, topo: 24, base: 24, frase };
    expect(escalaInicio({ ...janela, alturaUtil: 520 })).toMatchObject({ cabe: false, rolarTudo: false });
    expect(escalaInicio({ ...janela, alturaUtil: 240 }).rolarTudo).toBe(true);
    expect(escalaInicio({ ...janela, alturaUtil: 480, fontScale: 3 }).rolarTudo).toBe(true);
    expect(escalaInicio({ ...janela, largura: 800, alturaUtil: 1100 }).rolarTudo).toBe(false);
  });

  it('variação C: a foto do painel é 72 na escala cheia e nunca menor que 56 (piso) no menor fator', () => {
    expect(escalaInicio({ kit: KIT, largura: 412, altura: 915, fontScale: 1, topo: 24, base: 24 }).painel.avatar).toBe(72);
    const apertada = escalaInicio({ kit: KIT, largura: 320, altura: 480, fontScale: 1.5, topo: 24, base: 24, frase: FRASE });
    expect(apertada.fator).toBe(FATOR_MINIMO);
    expect(apertada.painel.avatar).toBe(56);
    for (const [largura, altura] of TELAS) expect(escalaInicio({ kit: KIT, largura, altura, fontScale: 1, topo: 24, base: 24, frase: FRASE }).painel.avatar).toBeGreaterThanOrEqual(56);
  });

  it('variação C: saudação 22, data e frase 14 e iniciais 22 na escala cheia', () => {
    const e = escalaInicio({ kit: KIT, largura: 412, altura: 915, fontScale: 1, topo: 24, base: 24, frase: FRASE });
    expect([e.fonte.saudacao, e.fonte.data, e.fonte.frase, e.fonte.iniciais]).toEqual([22, 14, 14, 22]);
  });

  it('separa a altura do título da altura das ações e reserva uma coluna para o sino', () => {
    const t = tamanhosParaFator(1, 1, KIT);
    const comum = { fontScale: 1, frase: 'Planejar a rota é ganhar tempo na rua.' };
    const largo = alturaDoPainel(t, { ...comum, largura: 480 });
    const estreito = alturaDoPainel(t, { ...comum, largura: 390 });
    // A mesma faixa compacta do kit. No painel claro, foto de 72 e dois respiros de 8.
    expect(largo).toBeCloseTo(CABECALHO.respiroTopo + alturaDeLinha(t.fonte.saudacao, 1) + CABECALHO.respiroBaixoCompacto + 72 + 2 * 8);
    expect(estreito).toBeGreaterThan(largo);
    expect(estreito - largo).toBeLessThanOrEqual(alturaDeLinha(t.fonte.data, 1));
  });

  it('entradas inválidas não quebram (fontScale 0 vira 1)', () => {
    const e = escalaInicio({ kit: KIT, largura: 360, altura: 800, fontScale: 0, topo: Number.NaN, base: -3 });
    expect(Number.isFinite(e.estimada)).toBe(true);
  });

  it('fonteDoSistemaValida: inválida ou <= 0 vira 1 e o resto fica entre 0,5 e 3', () => {
    expect([Number.NaN, 0, -2, Number.POSITIVE_INFINITY].map(fonteDoSistemaValida)).toEqual([1, 1, 1, 1]);
    expect([0.1, 1.15, 9].map(fonteDoSistemaValida)).toEqual([0.5, 1.15, 3]);
  });

  it('data e frase podem ocupar mais de duas linhas sem novo encolhimento', () => {
    expect(linhasDeTexto(FRASE.length, 14, 1, 360)).toBe(1);
    expect(linhasDeTexto(`${FRASE} ${FRASE}`.length, 14, 1, 360)).toBe(2);
    expect(linhasDeTexto(36, 13, 1, 360)).toBe(1);
    expect(linhasDeTexto(36, 13, 1.5, 200)).toBe(3);
  });

  it('altura de linha: corpo x fonte do sistema x 1,3 x linhas', () => {
    expect(alturaDeLinha(10, 1)).toBeCloseTo(13);
    expect(alturaDeLinha(10, 1.5, 2)).toBeCloseTo(39);
  });
});

describe('Altura útil do Início com uma ou duas linhas de abas', () => {
  it.each([[320, 1], [390, 1.3], [390, 1]])('usa a cena medida em %i dp, fonte %s, sem descontar as abas duas vezes', (largura, fontScale) => {
    const entrada = { kit: KIT, largura, altura: 800, topo: 24, base: 24, fontScale, frase: FRASE };
    const medido = escalaInicio({ ...entrada, alturaUtil: 640 });
    const explicito = escalaInicio({ ...entrada, alturaAbas: 136 });
    expect(medido).toEqual(explicito);
    expect(medido.fraseAbaixo).toBe(largura === 320 || fontScale > 1);
    expect(medido.estimada <= medido.disponivel || !medido.cabe).toBe(true);
  });
});

describe('Leitura do painel nos dois aplicativos', () => {
  it.each([0.85, 1, 1.15, 1.5, 2, 3])('mantém ao menos 12 dp nos textos do painel com escala %s', (fontScale) => {
    const e = escalaInicio({ kit: KIT, largura: 320, altura: 500, fontScale, topo: 24, base: 24, saudacao: 'Bom dia, ' + 'M'.repeat(60), frase: FRASE });
    for (const corpo of Object.values(e.fonte)) expect(corpo * fontScale).toBeGreaterThanOrEqual(PISO_LETRA_DP);
  });

  it('reserva o espaço de uma frase longa e solta o topo sob ampliação', () => {
    const d = { kit: KIT, largura: 320, altura: 540, fontScale: 2, topo: 24, base: 24 };
    const curta = escalaInicio({ ...d, frase: 'Bom dia.' });
    const longa = escalaInicio({ ...d, frase: FRASE.repeat(3) });
    expect(longa.estimada).toBeGreaterThan(curta.estimada);
    expect(longa.rolarTudo).toBe(true);
  });
});
