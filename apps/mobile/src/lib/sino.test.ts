import { describe, expect, it } from 'vitest';

import {
  alturaMaximaDoBalao,
  destinoDaTarefa,
  destinoVerTodos,
  FOLGA_INFERIOR_SINO,
  PISO_NAV_ANDROID_SINO,
  respiroInferiorDoSino,
} from './sino';

describe('T-0170 — sino do shell', () => {
  it('"Ver todos" abre Recados e tarefas; sem a página, a central de notificações', () => {
    expect(destinoVerTodos(() => true)).toBe('/m/recados-e-tarefas');
    expect(destinoVerTodos((c) => c === 'notificacoes')).toBe('/m/notificacoes');
    expect(destinoDaTarefa('a1')).toBe('/m/tarefa?id=a1');
  });

  it('no Android aplica piso mínimo de 48 dp + 16 dp no respiro inferior mesmo se o Modal reportar inset 0', () => {
    expect(respiroInferiorDoSino(0, true)).toBe(PISO_NAV_ANDROID_SINO + FOLGA_INFERIOR_SINO);
    expect(respiroInferiorDoSino(24, true)).toBe(64);
    expect(respiroInferiorDoSino(56, true)).toBe(72);
    expect(respiroInferiorDoSino(0, false)).toBe(16);
    expect(respiroInferiorDoSino(34, false)).toBe(50);
  });

  it('calcula altura máxima segura descontando topo seguro, deslocamento do cabeçalho e respiro inferior', () => {
    expect(alturaMaximaDoBalao(800, 24, 64)).toBe(640);
    expect(alturaMaximaDoBalao(300, 40, 64)).toBe(200);
    expect(alturaMaximaDoBalao(0, 24, 64)).toBeUndefined();
  });
});
