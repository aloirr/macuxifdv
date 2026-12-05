/**
 * RODAPE aprovado (simulação v2.2; paridade ERP↔FDV):
 * - `variante="claro"` (padrão): linha discreta sobre fundo Pérola para telas fora do shell (login, páginas legais).
 * - `variante="faixa"`: rodapé Azul noite `#1E3350` igual ao cabeçalho, com texto `#C9CED5` (`text-faixa-texto`),
 *   links brancos sublinhados, safe-area inferior, layout mobile compacto (`gap-1.5 py-2`, botão `h-9`), `produto`/`versao`
 *   e botão opcional "Baixar app oficial" à direita.
 * Partes e textos em `../comum/rodape-legal` (pura).
 */
import type { ReactNode } from 'react';
import { partesDoRodapeLegal, TEXTOS_RODAPE_LEGAL } from '../comum/rodape-legal';
import { cx } from './ui';

export type VarianteRodapeLegal = 'faixa' | 'claro';

export interface RodapeLegalProps {
  /** Ano mostrado; sem ele, o ano corrente do relógio (a prop serve ao teste). */
  ano?: number;
  /** Endereço da página de Termos de uso; sem ele, o link não aparece. */
  termosUrl?: string;
  /** Endereço da página de Política de privacidade; sem ele, o link não aparece. */
  privacidadeUrl?: string;
  /** Nome do produto exibido ao final (ex.: "Macuxi FDV"). */
  produto?: string;
  /** Versão do build, sem o "v" (ex.: "1.0.49"). Sem versão, exibe só o produto. */
  versao?: string;
  /** Endereço do botão "Baixar app oficial" à direita (renderiza link `<a>`). */
  baixarAppHref?: string;
  /** Ação de clique para o botão "Baixar app oficial" (renderiza `<button>` quando não há `baixarAppHref`). */
  onBaixarApp?: () => void;
  /** Rótulo do botão de download oficial (padrão: "Baixar app oficial"). */
  rotuloBaixarApp?: string;
  /** Elemento opcional à direita do rodapé (sobrescreve o botão padrão quando informado). */
  acaoDireita?: ReactNode;
  /** `'claro'` (padrão, telas fora do shell sobre Pérola) ou `'faixa'` (Azul noite `#1E3350` igual ao cabeçalho). */
  variante?: VarianteRodapeLegal;
  className?: string;
}

/** Botão secundário sobre a faixa Azul noite: contorno `#C9CED5`, texto branco, `34 px` desktop e `36 px` (`h-9`) compacto no mobile. */
export const CLASSE_BOTAO_RODAPE_FAIXA =
  'inline-flex h-9 w-full shrink-0 items-center justify-center rounded-lg border border-faixa-texto bg-transparent px-3 text-[12px] font-semibold whitespace-nowrap text-white no-underline transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:h-[34px] sm:w-auto sm:px-3.5 sm:text-[13px]';

function ehUrlExterna(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}

export function RodapeLegal({
  ano,
  termosUrl,
  privacidadeUrl,
  produto,
  versao,
  baixarAppHref,
  onBaixarApp,
  rotuloBaixarApp = TEXTOS_RODAPE_LEGAL.baixarApp,
  acaoDireita,
  variante = 'claro',
  className,
}: RodapeLegalProps) {
  const partes = partesDoRodapeLegal({ ano, termosUrl, privacidadeUrl, produto, versao });
  const faixa = variante === 'faixa';
  const hrefDownload = baixarAppHref?.trim();

  const direita =
    acaoDireita ??
    (hrefDownload ? (
      <a
        href={hrefDownload}
        target={ehUrlExterna(hrefDownload) ? '_blank' : undefined}
        rel={ehUrlExterna(hrefDownload) ? 'noopener noreferrer' : undefined}
        onClick={onBaixarApp}
        data-testid="rodape-legal-baixar-app"
        className={CLASSE_BOTAO_RODAPE_FAIXA}
      >
        {rotuloBaixarApp}
      </a>
    ) : onBaixarApp ? (
      <button type="button" onClick={onBaixarApp} data-testid="rodape-legal-baixar-app" className={CLASSE_BOTAO_RODAPE_FAIXA}>
        {rotuloBaixarApp}
      </button>
    ) : null);

  const conteudoLegal = partes.map((p, i) =>
    p.tipo === 'link' ? (
      <a
        key={p.chave}
        href={p.url}
        target="_blank"
        rel="noopener noreferrer"
        data-testid={`rodape-legal-${p.chave}`}
        className={
          faixa
            ? 'inline-flex items-center rounded-sm py-0.5 font-semibold text-white underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:py-0'
            : 'inline-flex min-h-[44px] items-center font-semibold text-accent-ink underline underline-offset-2'
        }
      >
        {p.texto}
      </a>
    ) : (
      <span
        key={`${p.tipo}-${i}`}
        className={faixa ? 'text-faixa-texto' : p.tipo === 'separador' ? 'text-ink-3' : 'text-ink-2'}
        aria-hidden={p.tipo === 'separador' ? true : undefined}
      >
        {p.texto}
      </span>
    ),
  );

  if (!faixa) {
    return (
      <footer
        data-testid="rodape-legal"
        data-variante="claro"
        className={cx('flex flex-wrap items-center justify-center gap-x-1.5 text-center text-[12px] leading-4', className)}
      >
        {conteudoLegal}
      </footer>
    );
  }

  return (
    <footer
      data-testid="rodape-legal"
      data-variante="faixa"
      className={cx(
        'sticky bottom-0 z-30 flex w-full flex-col gap-1.5 border-t border-white/10 bg-accent px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-[12px] leading-4 text-faixa-texto shadow-[0_-4px_14px_rgba(22,32,42,0.14)] sm:flex-row sm:items-center sm:gap-3 sm:px-4 sm:py-3 sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-8',
        direita ? 'sm:justify-between' : 'sm:justify-center',
        className,
      )}
    >
      <div className={cx('flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-center', Boolean(direita) && 'sm:justify-start sm:text-left')}>
        {conteudoLegal}
      </div>
      {direita && <div className="shrink-0 max-sm:w-full">{direita}</div>}
    </footer>
  );
}
