import { describe, expect, it } from 'vitest';
import { FOTOS_PRODUTO_MAX } from '../contracts';
import { ordemDaNovaFoto, ordenarGaleria, renumerarAposRemocao, type FotoNaGaleria } from './galeria';

const f = (...ordens: number[]): FotoNaGaleria[] => ordens.map((o) => ({ midia_id: `m${o}`, ordem: o }));

describe('RN-CAT-23: foto nova entra no fim da fila', () => {
  it('RN-CAT-23: produto sem foto recebe a ordem 1 (a principal)', () => {
    expect(ordemDaNovaFoto([])).toBe(1);
  });
  it('RN-CAT-23: com fotos 1..3, a nova é a 4', () => {
    expect(ordemDaNovaFoto(f(1, 2, 3))).toBe(4);
  });
  it('RN-CAT-23: buraco vindo do lote (2 e 5): a nova vai depois da maior ordem', () => {
    expect(ordemDaNovaFoto(f(2, 5))).toBe(6);
  });
  it('RN-CAT-23: com o teto de 99 fotos devolve null', () => {
    const cheia = Array.from({ length: FOTOS_PRODUTO_MAX }, (_, i) => ({ midia_id: `m${i + 1}`, ordem: i + 1 }));
    expect(ordemDaNovaFoto(cheia)).toBeNull();
  });
  it('RN-CAT-23: com 98 fotos a nova é a 99', () => {
    const quase = Array.from({ length: FOTOS_PRODUTO_MAX - 1 }, (_, i) => ({ midia_id: `m${i + 1}`, ordem: i + 1 }));
    expect(ordemDaNovaFoto(quase)).toBe(FOTOS_PRODUTO_MAX);
  });
  it('RN-CAT-23: menos de 99 fotos mas a última na ordem 99 usa o primeiro buraco', () => {
    expect(ordemDaNovaFoto(f(1, 99))).toBe(2);
  });
  it('RN-CAT-23: o teto vale para o max informado', () => {
    expect(ordemDaNovaFoto(f(1, 2), 2)).toBeNull();
  });
});

describe('RN-CAT-23: reordenar e tornar principal', () => {
  it('RN-CAT-23: a lista exata na ordem nova vira 1..n e a 1ª é a principal', () => {
    const r = ordenarGaleria(f(1, 2, 3), ['m3', 'm1', 'm2'])!;
    expect(r.ordens).toEqual([
      { midia_id: 'm3', ordem: 1 },
      { midia_id: 'm1', ordem: 2 },
      { midia_id: 'm2', ordem: 3 },
    ]);
    expect(r.mudou).toBe(true);
  });
  it('RN-CAT-23: tornar principal = escolhida em 1º e as demais na ordem em que estavam', () => {
    const r = ordenarGaleria(f(1, 2, 3), ['m2', 'm1', 'm3'])!;
    expect(r.ordens.map((o) => o.midia_id)).toEqual(['m2', 'm1', 'm3']);
  });
  it('RN-CAT-23: lista igual à atual não muda nada', () => {
    expect(ordenarGaleria(f(1, 2, 3), ['m1', 'm2', 'm3'])!.mudou).toBe(false);
  });
  it('RN-CAT-23: lista faltando foto, sobrando foto ou com repetida é recusada (null)', () => {
    expect(ordenarGaleria(f(1, 2, 3), ['m1', 'm2'])).toBeNull();
    expect(ordenarGaleria(f(1, 2), ['m1', 'm2', 'm9'])).toBeNull();
    expect(ordenarGaleria(f(1, 2, 3), ['m1', 'm1', 'm2'])).toBeNull();
    expect(ordenarGaleria(f(1, 2), ['m1', 'mX'])).toBeNull();
  });
  it('RN-CAT-23: a ordem atual vem da ordem das fotos, não da posição no vetor', () => {
    expect(ordenarGaleria(f(3, 1, 2), ['m1', 'm2', 'm3'])!.mudou).toBe(false);
  });
  it('RN-CAT-23: gravação fecha o buraco do lote (2 e 5 viram 1 e 2) e conta como mudança', () => {
    const r = ordenarGaleria(f(2, 5), ['m2', 'm5'])!;
    expect(r.ordens).toEqual([
      { midia_id: 'm2', ordem: 1 },
      { midia_id: 'm5', ordem: 2 },
    ]);
    expect(r.mudou).toBe(true);
  });
});

describe('RN-CAT-23: remover sobe as seguintes', () => {
  it('RN-CAT-23: remover a principal faz a 2ª virar a 1ª', () => {
    const r = renumerarAposRemocao(f(1, 2, 3), 'm1');
    expect(r.removida).toBe(true);
    expect(r.ordens).toEqual([
      { midia_id: 'm2', ordem: 1 },
      { midia_id: 'm3', ordem: 2 },
    ]);
  });
  it('RN-CAT-23: remover a do meio sobe só as seguintes', () => {
    expect(renumerarAposRemocao(f(1, 2, 3, 4), 'm2').ordens).toEqual([
      { midia_id: 'm1', ordem: 1 },
      { midia_id: 'm3', ordem: 2 },
      { midia_id: 'm4', ordem: 3 },
    ]);
  });
  it('RN-CAT-23: remover a última não mexe nas outras', () => {
    expect(renumerarAposRemocao(f(1, 2, 3), 'm3').ordens).toEqual([
      { midia_id: 'm1', ordem: 1 },
      { midia_id: 'm2', ordem: 2 },
    ]);
  });
  it('RN-CAT-23: remover a única foto deixa o produto sem foto', () => {
    expect(renumerarAposRemocao(f(1), 'm1')).toEqual({ ordens: [], removida: true });
  });
  it('RN-CAT-23: remover a que não existe é sem mudança', () => {
    const r = renumerarAposRemocao(f(1, 2), 'mX');
    expect(r.removida).toBe(false);
    expect(r.ordens).toEqual([
      { midia_id: 'm1', ordem: 1 },
      { midia_id: 'm2', ordem: 2 },
    ]);
  });
  it('RN-CAT-23: remover fecha o buraco do lote (2, 5, 7 sem a 2 → 1, 2)', () => {
    expect(renumerarAposRemocao(f(2, 5, 7), 'm2').ordens).toEqual([
      { midia_id: 'm5', ordem: 1 },
      { midia_id: 'm7', ordem: 2 },
    ]);
  });
});
