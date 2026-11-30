'use client';

/**
 * Índice "Nesta página" das páginas legais no desktop (T-0220): fixo ao lado do texto; o item da seção que está no topo da
 * leitura fica marcado (barra Sol claro). Abaixo de 900 px some (o `<details>` da página faz o papel).
 */
import { useEffect, useState } from 'react';
import { cx } from '@macuxi/ui/web';

type ItemIndice = { id: string; texto: string };

/**
 * A lista do índice, uma só para o desktop e o celular (RD-3833). Com `ativo`, é a lista lateral (barra à esquerda e o item da
 * seção em leitura marcado); sem ele, a do `<details>` do celular, com alvo de toque de 44 px.
 */
export function ListaIndice({ itens, ativo }: { itens: ReadonlyArray<ItemIndice>; ativo?: string }) {
  const lateral = ativo !== undefined;
  return (
    <ol className={cx('m-0 list-none', lateral ? 'border-l-2 border-line p-0' : 'px-4 pb-3')}>
      {itens.map((s) => (
        <li key={s.id} className={lateral ? 'mb-3' : undefined}>
          <a
            href={`#${s.id}`}
            aria-current={lateral && s.id === ativo ? 'location' : undefined}
            className={cx(
              'no-underline',
              lateral
                ? cx('-ml-[2px] block border-l-2 px-3 py-[7px]', s.id === ativo ? 'border-accent-light font-semibold text-accent-ink' : 'border-transparent text-ink-3')
                : 'flex min-h-[44px] items-center py-2 leading-[1.4] text-ink-3',
            )}
          >
            {s.texto}
          </a>
        </li>
      ))}
    </ol>
  );
}

export function IndiceLateral({ itens }: { itens: ReadonlyArray<ItemIndice> }) {
  const [ativo, setAtivo] = useState(itens[0]?.id ?? '');

  useEffect(() => {
    const titulos = itens.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => e !== null);
    if (titulos.length === 0) return;
    // a seção ativa é a última cujo título já passou da faixa de cima da tela
    const atualizar = () => {
      let atual = titulos[0]?.id ?? '';
      for (const t of titulos) if (t.getBoundingClientRect().top <= 120) atual = t.id;
      setAtivo(atual);
    };
    atualizar();
    window.addEventListener('scroll', atualizar, { passive: true });
    return () => window.removeEventListener('scroll', atualizar);
  }, [itens]);

  return (
    <aside data-testid="legal-indice" className="sticky top-6 max-h-[calc(100vh-48px)] self-start overflow-y-auto text-[14px] leading-[1.4] max-[900px]:hidden">
      <p className="mb-2.5 text-[12px] font-bold uppercase tracking-[.06em] text-ink-2">Nesta página</p>
      <ListaIndice itens={itens} ativo={ativo} />
    </aside>
  );
}
