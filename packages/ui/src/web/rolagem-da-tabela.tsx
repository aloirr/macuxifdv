'use client';

/**
 * Quadro da tabela que rola de lado (T-0224, item 4; docs/design/componentes.md §5.7.1). Mede onde cada coluna presa à
 * esquerda fica (variáveis `--presa-<i>`, a soma das larguras das presas antes dela que estão presas nesta largura) e marca
 * o estado da rolagem para as classes do kit:
 * - `data-rola="sim"`: a tabela não cabe e rola de lado;
 * - `data-rolada="sim"`: já rolou (há coluna passando por baixo das presas);
 * - `data-mais-direita="sim"`: há coluna escondida à direita (sombra e esmaecido da coluna "Ações");
 * - sem coluna "Ações" presa, a sombra na borda direita do quadro (`sombraNaBorda`);
 * - `data-borda="sim"` nas células da presa que está na borda da área presa, só com a tabela rolada (a sombra dela).
 * As regras (quais colunas, classes) ficam puras em `tabela-dados.ts`; aqui só a medida.
 */
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { variavelDaPresa } from './tabela-dados';

/**
 * Sombra na borda direita do quadro enquanto há coluna escondida à direita, quando nenhuma coluna "Ações" presa faz esse
 * papel: `sempre` (tabela sem ação), `estreito` (Pedidos, a "Ações" só presa a partir de 768 px) ou `nunca`.
 */
export type SombraNaBorda = 'sempre' | 'estreito' | 'nunca';

const CLASSES_DA_SOMBRA_NA_BORDA: Record<SombraNaBorda, string> = {
  sempre: 'data-[mais-direita=sim]:after:block',
  estreito: 'max-md:data-[mais-direita=sim]:after:block',
  nunca: '',
};

export function RolagemDaTabela({ children, testId, sombraNaBorda = 'nunca' }: { children: ReactNode; testId?: string; sombraNaBorda?: SombraNaBorda }) {
  const quadro = useRef<HTMLDivElement>(null);

  // a cada desenho: as linhas e as larguras mudam com os dados
  useLayoutEffect(() => {
    if (quadro.current) medir(quadro.current);
  });

  useEffect(() => {
    const el = quadro.current;
    const rolagem = el?.querySelector<HTMLElement>('[data-rolagem]');
    if (!el || !rolagem) return;
    const aoRolar = () => marcar(el);
    const aoMudar = () => medir(el);
    rolagem.addEventListener('scroll', aoRolar, { passive: true });
    const observador = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(aoMudar);
    observador?.observe(rolagem);
    const tabela = el.querySelector('table');
    if (tabela) observador?.observe(tabela);
    return () => {
      rolagem.removeEventListener('scroll', aoRolar);
      observador?.disconnect();
    };
  }, []);

  return (
    <div
      ref={quadro}
      className={`group/rolagem relative w-full min-w-0 after:pointer-events-none after:absolute after:inset-y-0 after:right-0 after:z-[3] after:hidden after:w-3.5 after:bg-linear-to-l after:from-[var(--sombra-rolagem,rgb(22_32_42/0.25))] after:to-transparent after:content-[''] ${CLASSES_DA_SOMBRA_NA_BORDA[sombraNaBorda]}`}
      data-testid={testId}
    >
      <div data-rolagem="" className="w-full min-w-0 overflow-x-auto overscroll-x-contain">
        {children}
      </div>
    </div>
  );
}

function titulosPresos(el: HTMLElement): HTMLTableCellElement[] {
  return [...el.querySelectorAll<HTMLTableCellElement>('thead th[data-presa]')];
}

const presa = (c: Element) => getComputedStyle(c).position === 'sticky';

function medir(el: HTMLElement): void {
  let x = 0;
  for (const th of titulosPresos(el)) {
    el.style.setProperty(variavelDaPresa(Number(th.dataset.presa)), `${x}px`);
    if (presa(th)) x += th.getBoundingClientRect().width;
  }
  marcar(el);
}

function marcar(el: HTMLElement): void {
  const r = el.querySelector<HTMLElement>('[data-rolagem]') ?? el;
  const rola = r.scrollWidth > r.clientWidth + 1;
  el.dataset.rola = rola ? 'sim' : 'nao';
  el.dataset.rolada = rola && r.scrollLeft > 0 ? 'sim' : 'nao';
  el.dataset.maisDireita = rola && r.scrollLeft + r.clientWidth < r.scrollWidth - 1 ? 'sim' : 'nao';
  // a borda da área presa: a presa mais à direita que já encostou no lugar dela (só com a tabela rolada)
  let borda: string | undefined;
  if (el.dataset.rolada === 'sim') {
    const esquerda = el.getBoundingClientRect().left;
    for (const th of titulosPresos(el)) {
      if (!presa(th)) continue;
      const lugar = parseFloat(el.style.getPropertyValue(variavelDaPresa(Number(th.dataset.presa)))) || 0;
      if (Math.abs(th.getBoundingClientRect().left - esquerda - lugar) < 1) borda = th.dataset.presa;
    }
  }
  for (const c of el.querySelectorAll<HTMLElement>('[data-presa]')) {
    if (c.dataset.presa === borda) c.dataset.borda = 'sim';
    else delete c.dataset.borda;
  }
}
