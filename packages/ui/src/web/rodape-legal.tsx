/**
 * Rodapé legal (paridade absoluta FDV = Macuxi ERP):
 * - `variante="claro"` (padrão): linha discreta sobre fundo Pérola para telas fora do shell (login, páginas legais).
 * - `variante="faixa"`: rodapé Azul noite `#1E3350` idêntico ao do Macuxi ERP (`RodapeLegal.tsx` + `botoes.css`):
 *   - desktop (`> 640 px`): 1 linha limpa alinhada à esquerda (`min-h-[44px]`, `px-4 py-3`, `text-[13px]`):
 *     `Termos de uso · Política de privacidade · © 2026 · Macuxi FDV vX.Y.Z`
 *   - mobile (`≤ 640 px`): 2 linhas compactas alinhadas à esquerda (`~68 px`), sem botão `Baixar app oficial`:
 *     Linha 1: `Termos de uso   Política de privacidade` (branco sublinhado)
 *     Linha 2: `© 2026 · Macuxi FDV vX.Y.Z` (`#C9CED5`)
 * Partes e textos em `../comum/rodape-legal` (pura).
 */
import type { ReactNode } from 'react';
import { anoDoRodapeLegal, partesDoRodapeLegal, TEXTOS_RODAPE_LEGAL } from '../comum/rodape-legal';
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
  /** Versão do build, sem o "v" (ex.: "1.0.55"). Sem versão, exibe só o produto. */
  versao?: string;
  /** @deprecated Removido do rodapé institucional na paridade absoluta FDV = Macuxi ERP. */
  baixarAppHref?: string;
  /** @deprecated Removido do rodapé institucional na paridade absoluta FDV = Macuxi ERP. */
  onBaixarApp?: () => void;
  /** @deprecated Removido do rodapé institucional na paridade absoluta FDV = Macuxi ERP. */
  rotuloBaixarApp?: string;
  /** Elemento opcional à direita do rodapé. */
  acaoDireita?: ReactNode;
  /** `'claro'` (padrão, telas fora do shell sobre Pérola) ou `'faixa'` (Azul noite `#1E3350` igual ao ERP). */
  variante?: VarianteRodapeLegal;
  className?: string;
}

/** @deprecated Mantido por compatibilidade de importação; não renderizado no rodapé institucional. */
export const CLASSE_BOTAO_RODAPE_FAIXA =
  'inline-flex h-9 w-full shrink-0 items-center justify-center rounded-md border border-faixa-texto bg-transparent px-3 text-[13px] font-semibold whitespace-nowrap text-white no-underline transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:h-[34px] sm:w-auto sm:px-3.5';

function ehUrlExterna(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}

export function RodapeLegal({
  ano = anoDoRodapeLegal(),
  termosUrl,
  privacidadeUrl,
  produto,
  versao,
  acaoDireita,
  variante = 'claro',
  className,
}: RodapeLegalProps) {
  const faixa = variante === 'faixa';

  if (!faixa) {
    const partes = partesDoRodapeLegal({ ano, termosUrl, privacidadeUrl, produto, versao });
    const conteudoLegal = partes.map((p, i) =>
      p.tipo === 'link' ? (
        <a
          key={p.chave}
          href={p.url}
          target="_blank"
          rel="noopener noreferrer"
          data-testid={`rodape-legal-${p.chave}`}
          className="inline-flex min-h-[44px] items-center font-semibold text-accent-ink underline underline-offset-2"
        >
          {p.texto}
        </a>
      ) : (
        <span
          key={`${p.tipo}-${i}`}
          className={p.tipo === 'separador' ? 'text-ink-3' : 'text-ink-2'}
          aria-hidden={p.tipo === 'separador' ? true : undefined}
        >
          {p.texto}
        </span>
      ),
    );
    return (
      <footer
        role="contentinfo"
        data-testid="rodape-legal"
        data-variante="claro"
        className={cx('flex flex-wrap items-center justify-center gap-x-1.5 text-center text-[12px] leading-4', className)}
      >
        {conteudoLegal}
      </footer>
    );
  }

  const termos = termosUrl?.trim();
  const privacidade = privacidadeUrl?.trim();
  const prod = produto?.trim() ?? '';
  const versaoLimpa = versao?.trim().replace(/^v/i, '') ?? '';
  const textoProduto = prod && versaoLimpa ? `${prod} v${versaoLimpa}` : prod || (versaoLimpa ? `v${versaoLimpa}` : '');
  const contemMacuxi = prod.toLocaleLowerCase('pt-BR').includes(TEXTOS_RODAPE_LEGAL.marca.toLocaleLowerCase('pt-BR'));
  const marcaAno = contemMacuxi ? `© ${ano}` : `© ${ano} ${TEXTOS_RODAPE_LEGAL.marca}`;
  const temLinks = Boolean(termos || privacidade);

  const classeLinkFaixa =
    'text-white underline underline-offset-[3px] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white max-sm:inline-flex max-sm:min-h-[32px] max-sm:items-center';

  return (
    <footer
      role="contentinfo"
      data-testid="rodape-legal"
      data-variante="faixa"
      className={cx(
        'sticky bottom-0 z-30 flex min-h-[44px] w-full flex-col items-start gap-1 border-t border-white/10 bg-accent px-4 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-[13px] leading-[1.35] text-faixa-texto shadow-[0_-4px_14px_rgba(22,32,42,0.14)] sm:flex-row sm:flex-wrap sm:items-center sm:justify-start sm:gap-x-1 sm:gap-y-0 sm:py-3',
        Boolean(acaoDireita) && 'sm:justify-between',
        className,
      )}
    >
      <div className="flex flex-col items-start gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-1 sm:gap-y-0">
        {temLinks && (
          <>
            <span className="flex flex-wrap items-center gap-x-4 sm:gap-x-1">
              {termos && (
                <a
                  href={termos}
                  target={ehUrlExterna(termos) ? '_blank' : undefined}
                  rel={ehUrlExterna(termos) ? 'noopener noreferrer' : undefined}
                  data-testid="rodape-legal-termos"
                  className={classeLinkFaixa}
                >
                  {TEXTOS_RODAPE_LEGAL.termos}
                </a>
              )}
              {termos && privacidade && (
                <span className="max-sm:hidden" aria-hidden="true">
                  {' · '}
                </span>
              )}
              {privacidade && (
                <a
                  href={privacidade}
                  target={ehUrlExterna(privacidade) ? '_blank' : undefined}
                  rel={ehUrlExterna(privacidade) ? 'noopener noreferrer' : undefined}
                  data-testid="rodape-legal-privacidade"
                  className={classeLinkFaixa}
                >
                  {TEXTOS_RODAPE_LEGAL.privacidade}
                </a>
              )}
            </span>
            <span className="max-sm:hidden" aria-hidden="true">
              {' · '}
            </span>
          </>
        )}
        <span className="inline-flex flex-wrap items-center gap-x-1 text-faixa-texto">
          <span>{marcaAno}</span>
          {textoProduto && (
            <>
              <span aria-hidden="true">·</span>
              <span>{textoProduto}</span>
            </>
          )}
        </span>
      </div>
      {acaoDireita && <div className="shrink-0">{acaoDireita}</div>}
    </footer>
  );
}
