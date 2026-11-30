/**
 * T-0211 (v1.0.44, ADR 0079, RN-CORE-82): `AvisoDeSessao`, o diálogo "Sua sessão vai expirar" do BKO e do portal. Spec:
 * docs/design/v1044-sessao-inatividade.md.
 * - Diálogo de alerta (`role="alertdialog"`, `aria-modal`), sobre véu; a partir de 640 px é um cartão de 400 px centrado,
 *   abaixo disso uma folha que sobe de baixo. Não fecha clicando fora.
 * - Relógio "m:ss" com algarismos de largura fixa, atualizado pelo app a cada segundo (`restanteMs`); o leitor de tela ouve a
 *   frase uma vez, ao abrir (o relógio na tela fica fora da leitura).
 * - Um botão só, na barra de baixo, à esquerda (regra 12): "Continuar" (inatividade) ou "Entendi" (teto). O foco vai para
 *   ele; Tab não sai do diálogo; Esc faz o mesmo que o botão.
 * Sem hooks: o app decide quando montar (`mostrar` do `avisoDeExpiracao` do SDK) e o que fazer no clique.
 */
import type { KeyboardEvent } from 'react';

import { conteudoDoAvisoDeSessao, TEXTOS_AVISO_DE_SESSAO, type EntradaDoAvisoDeSessao } from '../comum/aviso-de-sessao';
import { IconClock } from './icons';
import { Button } from './ui';

export const IDS_AVISO_DE_SESSAO = { titulo: 'aviso-sessao-titulo', leitura: 'aviso-sessao-leitura' } as const;

export function AvisoDeSessao({
  aviso,
  aoContinuar,
  aoFechar,
  continuando = false,
  testId = 'aviso-sessao',
}: {
  aviso: EntradaDoAvisoDeSessao;
  /** "Continuar": o app chama a rota de continuar (conta como uso) e fecha o aviso com as expirações novas. */
  aoContinuar: () => void;
  /** "Entendi" (teto): fecha o aviso; a sessão acaba no fim do relógio e o app volta ao Entrar com a mensagem. */
  aoFechar: () => void;
  /** Enquanto o "Continuar" espera a resposta. */
  continuando?: boolean;
  testId?: string;
}) {
  const c = conteudoDoAvisoDeSessao(aviso);
  const agir = c.botao.acao === 'continuar' ? aoContinuar : aoFechar;
  const teclas = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') e.preventDefault();
    if (e.key === 'Escape' && !continuando) {
      e.preventDefault();
      agir();
    }
  };
  // split com grupo de captura: [antes, relógio, depois]
  const [antes = '', relogio, depois = ''] = c.texto.split(/(\d+:\d{2})/);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/45 pt-8 sm:items-center sm:p-4">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={IDS_AVISO_DE_SESSAO.titulo}
        aria-describedby={IDS_AVISO_DE_SESSAO.leitura}
        data-testid={testId}
        data-motivo={aviso.motivo}
        onKeyDown={teclas}
        className="flex w-full flex-col rounded-t-2xl bg-surface shadow-xl sm:max-w-[400px] sm:rounded-2xl"
      >
        <div className="flex items-start gap-3 px-5 pt-5 pb-1">
          <IconClock size={22} className="mt-[3px] shrink-0 text-warning" aria-hidden="true" />
          <div className="flex min-w-0 flex-col gap-1.5">
            <h2 id={IDS_AVISO_DE_SESSAO.titulo} className="m-0 text-[20px] leading-7 font-bold text-ink">
              {c.titulo}
            </h2>
            <p aria-hidden="true" data-testid={`${testId}.texto`} className="m-0 text-[15px] leading-[22px] text-ink">
              {antes}
              <strong data-testid={`${testId}.relogio`} className="font-semibold tabular-nums">
                {relogio}
              </strong>
              {depois}
            </p>
            <span id={IDS_AVISO_DE_SESSAO.leitura} className="sr-only">
              {c.leitura}
            </span>
          </div>
        </div>
        <div className="flex px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5">
          <Button
            autoFocus
            variant="primary"
            data-testid={`${testId}.${c.botao.acao}`}
            disabled={continuando}
            onClick={agir}
            className="w-full max-sm:h-11 sm:w-auto sm:min-w-[160px]"
          >
            {continuando ? TEXTOS_AVISO_DE_SESSAO.continuando : c.botao.rotulo}
          </Button>
        </div>
      </div>
    </div>
  );
}
