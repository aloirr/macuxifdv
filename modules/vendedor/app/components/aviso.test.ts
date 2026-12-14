import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAviso } from './aviso';

const mostrarRodape = vi.fn();
vi.mock('@macuxi/ui/mobile', () => ({
  useAvisoRodape: () => ({ mostrar: mostrarRodape, props: {} }),
}));

describe('Avisos de pedidos compartilhados pelo Campo e pelo Gestão', () => {
  let mostrar: ReturnType<typeof useAviso>['mostrar'];

  beforeEach(() => {
    mostrarRodape.mockClear();
    function Tela() {
      mostrar = useAviso().mostrar;
      return null;
    }
    renderToStaticMarkup(createElement(Tela));
  });

  it('o erro de uma ação recebe alerta e a confirmação seguinte volta a usar sucesso', () => {
    mostrar(' Não foi possível concluir. ', 'erro');
    mostrar('Pedido aprovado.');
    expect(mostrarRodape.mock.calls).toEqual([
      [{ texto: 'Não foi possível concluir', tom: 'erro' }],
      [{ texto: 'Pedido aprovado', tom: 'sucesso' }],
    ]);
  });

  it('lista, detalhe e cópia da chave comunicam a falha ao kit', () => {
    const tela = (nome: string) => readFileSync(join(__dirname, '../screens', nome), 'utf8');
    expect(tela('orders-screen.tsx')).toContain("avisos.mostrar(errorMessage(e), 'erro')");
    const detalhe = tela('order-detail-screen.tsx');
    expect(detalhe).toContain("if (m) sheets.mostrar(m, 'erro')");
    expect(detalhe).toContain("onCopiada(r.aviso, r.ok ? 'sucesso' : 'erro')");
  });
});
