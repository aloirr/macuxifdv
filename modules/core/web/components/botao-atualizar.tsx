'use client';

import { Button } from '@macuxi/ui/web';

export interface PropsBotaoAtualizar {
  atualizando: boolean;
  aoAtualizar: () => void | Promise<unknown>;
  ariaLabel?: string;
  testId: string;
}

/**
 * Botão padrão "Atualizar" do RodapeFixo nas telas operacionais, de indicadores e monitoramento do Core:
 * secundário/neutro, dispara releitura real na API (`refetch`), fica desabilitado com rótulo "Atualizando…"
 * enquanto busca e preserva todos os filtros selecionados na tela.
 */
export function BotaoAtualizar({ atualizando, aoAtualizar, ariaLabel, testId }: PropsBotaoAtualizar) {
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={() => void aoAtualizar()}
      disabled={atualizando}
      aria-label={ariaLabel}
      data-testid={testId}
    >
      {atualizando ? 'Atualizando…' : 'Atualizar'}
    </Button>
  );
}
