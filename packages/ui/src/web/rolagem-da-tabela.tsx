'use client';

/**
 * Quadro da tabela que rola de lado. Regra: `docs/design/componentes.md` §5.7.1 (T-0224). Mede onde cada coluna presa à
 * esquerda fica (`--presa-<i>`) e marca, para as classes do kit, `data-mais-direita` no quadro e `data-borda` nas células
 * da presa na borda da área presa. As contas ficam puras em `tabela-dados.ts`.
 * A medida roda ao montar, quando a quantidade de linhas ou colunas muda e quando o tamanho muda (`ResizeObserver`); a
 * rolagem só compara números, uma vez por quadro de animação, e só escreve no DOM o que mudou.
 */
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { bordaDaAreaPresa, estadoDaRolagem, variavelDaPresa, type PresaMedida } from './tabela-dados';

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

interface Medida {
  presas: PresaMedida[];
  borda?: number;
}

export function RolagemDaTabela({
  children,
  testId,
  sombraNaBorda = 'nunca',
  medida,
}: {
  children: ReactNode;
  testId?: string;
  sombraNaBorda?: SombraNaBorda;
  /** Muda quando a quantidade de linhas ou de colunas muda (a `TabelaDados` passa "linhas×colunas"): mede de novo. */
  medida?: string;
}) {
  const quadro = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = quadro.current;
    const rolagem = el?.querySelector<HTMLElement>('[data-rolagem]');
    if (!el || !rolagem) return;
    const m: Medida = { presas: [] };
    let pedido = 0;
    const aoMudar = () => medir(el, rolagem, m);
    const aoRolar = () => {
      if (pedido) return;
      pedido = requestAnimationFrame(() => {
        pedido = 0;
        marcar(el, rolagem, m, false);
      });
    };
    aoMudar();
    rolagem.addEventListener('scroll', aoRolar, { passive: true });
    const observador = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(aoMudar);
    if (observador) for (const alvo of [rolagem, ...el.querySelectorAll('table, thead th[data-presa]')]) observador.observe(alvo);
    return () => {
      rolagem.removeEventListener('scroll', aoRolar);
      observador?.disconnect();
      if (pedido) cancelAnimationFrame(pedido);
    };
  }, [medida]);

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

/** Onde cada presa começa (soma das larguras das células antes dela) e onde fica presa (soma das presas antes dela). */
function medir(el: HTMLElement, rolagem: HTMLElement, m: Medida): void {
  const titulos = el.querySelector('thead tr')?.children ?? [];
  const presas: PresaMedida[] = [];
  let inicio = 0;
  let lugar = 0;
  for (const th of titulos) {
    const largura = th.getBoundingClientRect().width;
    const indice = th instanceof HTMLElement && th.dataset.presa !== undefined ? Number(th.dataset.presa) : null;
    if (indice !== null) {
      el.style.setProperty(variavelDaPresa(indice), `${lugar}px`);
      if (getComputedStyle(th).position === 'sticky') {
        presas.push({ indice, inicio, lugar });
        lugar += largura;
      }
    }
    inicio += largura;
  }
  m.presas = presas;
  marcar(el, rolagem, m, true);
}

/** `todas`: depois de medir (linhas novas); na rolagem, só as células da borda antiga e da nova, e só quando ela muda. */
function marcar(el: HTMLElement, rolagem: HTMLElement, m: Medida, todas: boolean): void {
  const { rolada, maisDireita } = estadoDaRolagem(rolagem);
  const mais = maisDireita ? 'sim' : 'nao';
  if (el.dataset.maisDireita !== mais) el.dataset.maisDireita = mais;
  const borda = rolada ? bordaDaAreaPresa(m.presas, rolagem.scrollLeft) : undefined;
  if (!todas && borda === m.borda) return;
  const celulas = todas ? el.querySelectorAll<HTMLElement>('[data-presa]') : el.querySelectorAll<HTMLElement>(seletorDasBordas(m.borda, borda));
  for (const c of celulas) {
    if (borda !== undefined && c.dataset.presa === String(borda)) c.dataset.borda = 'sim';
    else delete c.dataset.borda;
  }
  m.borda = borda;
}

function seletorDasBordas(antes: number | undefined, depois: number | undefined): string {
  const partes = [antes, depois].filter((i): i is number => i !== undefined).map((i) => `[data-presa="${i}"]`);
  return partes.length ? partes.join(',') : ':not(*)';
}
