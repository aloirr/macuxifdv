/**
 * Regra 12 (30/11/2026): `BarraDeAcoes` do web (BKO e portal). Os botões da página ficam juntos numa barra fixa no rodapé da
 * janela: principal à esquerda, secundárias depois, destrutivas na ponta direita. Spec: docs/design/v1044-entrada-sem-empresa.md
 * §6. Fundo branco com a linha de cima; o miolo segue a largura da coluna do conteúdo (`larguraConteudo`). Abaixo de 640 px os
 * botões dividem a largura; a partir de 640 px ficam com a largura do texto (mínimo 160 px), alinhados à esquerda da coluna.
 * A página reserva `BARRA_DE_ACOES.reservaNoWeb` no fim do conteúdo (classe `RESERVA_DA_BARRA_WEB`). Ordem e conferência em
 * `../comum/barra-de-acoes` (pura). Botão `type="submit"` dentro do `<form>` continua enviando o formulário.
 */
import { acusarBarraDeAcoes, ordenarAcoesDaBarra, type PapelNaBarra } from '../comum/barra-de-acoes';
import { Button, cx } from './ui';

export interface AcaoDaBarraWeb {
  id: string;
  rotulo: string;
  papel: PapelNaBarra;
  aoAcionar?: () => void;
  /** `submit` para o principal de um formulário (Enter envia). Padrão: `button`. */
  tipo?: 'button' | 'submit';
  desabilitada?: boolean;
  autoFocus?: boolean;
  /** `aria-describedby` (ex.: a confirmação que o botão acompanha). */
  descritaPor?: string;
  testId?: string;
}

const VARIANTE = { principal: 'primary', secundaria: 'secondary', perigo: 'danger' } as const;

/** Classe da reserva no fim do conteúdo da página com barra fixa (72 px), para a barra não cobrir o último campo. */
export const RESERVA_DA_BARRA_WEB = 'pb-[72px]';

export function BarraDeAcoes({
  acoes,
  fixa = true,
  larguraConteudo = 'max-w-[440px]',
  rotulo = 'Ações',
  testId = 'barra-de-acoes',
  className,
}: {
  acoes: ReadonlyArray<AcaoDaBarraWeb>;
  /** Presa ao pé da janela (padrão). `false` só para simulação e teste. */
  fixa?: boolean;
  /** Classe de largura máxima do miolo: a mesma da coluna do conteúdo, para os botões alinharem com os campos. */
  larguraConteudo?: string;
  /** Nome do grupo para o leitor de tela. */
  rotulo?: string;
  testId?: string;
  className?: string;
}) {
  acusarBarraDeAcoes(acoes);
  const ordenadas = ordenarAcoesDaBarra(acoes);
  return (
    <div
      role="group"
      aria-label={rotulo}
      data-testid={testId}
      data-barra-fixa={fixa ? '' : undefined}
      className={cx(
        fixa && 'sticky max-sm:static bottom-[var(--faixa-rodape-altura,0px)] z-20 mt-auto w-full',
        'border-t border-line bg-surface px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]',
        className,
      )}
    >
      <div className={cx('mx-auto flex w-full flex-wrap items-center gap-3', larguraConteudo)}>
        {ordenadas.map((a, i) => (
          <Button
            key={a.id}
            type={a.tipo ?? 'button'}
            variant={VARIANTE[a.papel]}
            disabled={a.desabilitada}
            autoFocus={a.autoFocus}
            aria-describedby={a.descritaPor}
            data-testid={a.testId}
            data-papel={a.papel}
            onClick={a.aoAcionar}
            className={cx(
              // MC-2100: abaixo de 640 px (celular) o botão tem 44 de altura, o alvo de toque do kit; a partir de 640 px, os 42 do
              // botão (max-sm: variante vence a classe base no Tailwind 4, sem disputar com o h-[42px])
              'min-w-0 flex-1 max-sm:h-11 sm:min-w-[160px] sm:flex-none',
              // a 1ª destrutiva vai para a ponta direita (a partir de 640 px)
              a.papel === 'perigo' && ordenadas[i - 1]?.papel !== 'perigo' && 'sm:ml-auto',
            )}
          >
            {a.rotulo}
          </Button>
        ))}
      </div>
    </div>
  );
}
