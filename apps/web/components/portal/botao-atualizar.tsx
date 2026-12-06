'use client';

import { useRef, useState } from 'react';
import { Button, cx } from '@macuxi/ui/web';

export const ROTULO_ATUALIZAR = 'Atualizar';
export const ROTULO_ATUALIZANDO = 'Atualizando…';

export interface PropsBotaoAtualizar {
  /** Releitura real sem cache (`refetch()` / `refetchQueries()`). */
  aoAtualizar: () => Promise<unknown> | unknown;
  /** Estado externo de busca em andamento (ex.: `query.isFetching` ou `useIsFetching() > 0`). */
  atualizando?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary';
  testId?: string;
  className?: string;
}

export function estadoBotaoAtualizar(
  atualizando: boolean,
  executando: boolean,
  disabled = false,
): { emAndamento: boolean; disabled: boolean; rotulo: string } {
  const emAndamento = atualizando || executando;
  return {
    emAndamento,
    disabled: emAndamento || disabled,
    rotulo: emAndamento ? ROTULO_ATUALIZANDO : ROTULO_ATUALIZAR,
  };
}

/**
 * Executa a releitura uma única vez por clique (trava reentrância contra cliques duplos),
 * atualiza o estado visual `executando` enquanto a Promise estiver pendente e libera no `finally`.
 */
export async function dispararAtualizacaoUnica(
  trava: { current: boolean },
  setExecutando: (v: boolean) => void,
  aoAtualizar: () => Promise<unknown> | unknown,
): Promise<boolean> {
  if (trava.current) return false;
  trava.current = true;
  setExecutando(true);
  try {
    await aoAtualizar();
    return true;
  } catch {
    return false;
  } finally {
    trava.current = false;
    setExecutando(false);
  }
}

/**
 * Botão padrão `Atualizar` para o `<RodapeFixo>` do Portal da Plataforma (`/config`):
 * - Sempre dentro do `<RodapeFixo>` (MENOS É MAIS + Botões sempre embaixo e juntos);
 * - Dispara releitura real (`refetch()` / `refetchQueries()` com `cache: 'no-store'`);
 * - Enquanto busca (`atualizando` ou Promise em andamento), fica `disabled` com rótulo `Atualizando…`.
 */
export function BotaoAtualizar({
  aoAtualizar,
  atualizando = false,
  disabled = false,
  variant = 'secondary',
  testId = 'portal.atualizar',
  className,
}: PropsBotaoAtualizar) {
  const [executando, setExecutando] = useState(false);
  const travaRef = useRef(false);
  const estado = estadoBotaoAtualizar(atualizando, executando, disabled);

  return (
    <Button
      type="button"
      variant={variant}
      data-testid={testId}
      disabled={estado.disabled}
      onClick={() => void dispararAtualizacaoUnica(travaRef, setExecutando, aoAtualizar)}
      className={cx('max-sm:w-full', className)}
    >
      {estado.rotulo}
    </Button>
  );
}
