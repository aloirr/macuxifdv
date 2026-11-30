'use client';

import { cx } from '@macuxi/ui/web';

export interface OpcaoDeEscolha<T extends string> {
  id: T;
  rotulo: string;
}

/**
 * Controle de dois ou três botões ("Acessa o sistema": Sim | Não; "O que fazer": Transferir | Acrescentar | Retirar), T-0214.
 * Um grupo de rádio: setas movem a escolha, Tab entra e sai do grupo. 42 px no computador e 44 px abaixo de 640 px.
 * O `BotoesDeEscolha` do kit (designer-ux) substitui esta peça quando entrar no `packages/ui`.
 */
export function BotoesDeEscolha<T extends string>({ rotulo, opcoes, valor, onChange, testId, desligado = false }: { rotulo: string; opcoes: ReadonlyArray<OpcaoDeEscolha<T>>; valor: T; onChange: (id: T) => void; testId: string; desligado?: boolean }) {
  const mover = (de: number, passo: number) => {
    const proxima = opcoes[(de + passo + opcoes.length) % opcoes.length];
    if (proxima) onChange(proxima.id);
  };
  return (
    <div role="radiogroup" aria-label={rotulo} className="inline-flex w-full" data-testid={testId}>
      {opcoes.map((o, i) => {
        const marcado = o.id === valor;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={marcado}
            tabIndex={marcado ? 0 : -1}
            disabled={desligado}
            data-testid={`${testId}.${o.id}`}
            onClick={() => onChange(o.id)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                e.preventDefault();
                mover(i, 1);
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                e.preventDefault();
                mover(i, -1);
              }
            }}
            className={cx(
              'h-[42px] flex-1 border px-3 text-[15px] font-semibold transition-colors max-sm:h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
              i === 0 ? 'rounded-l-xl' : '-ml-px',
              i === opcoes.length - 1 ? 'rounded-r-xl' : '',
              marcado ? 'z-10 border-accent bg-accent text-white' : 'border-field bg-surface text-ink hover:bg-ground',
            )}
          >
            {o.rotulo}
          </button>
        );
      })}
    </div>
  );
}
