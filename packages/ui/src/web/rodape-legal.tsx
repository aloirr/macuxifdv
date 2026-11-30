/**
 * T-0204 (v1.0.44): `RodapeLegal`, a linha do pé da tela de Entrar do BKO e do portal. Spec:
 * docs/design/v1044-entrada-sem-empresa.md §2. "© <ano> Macuxi" em ink-2; os links em accent-ink, semibold, sublinhados,
 * com alvo de 44 px de altura, abrindo em outra aba; o separador "·" em ink-3. Link sem endereço não aparece.
 * Partes e textos em `../comum/rodape-legal` (pura).
 */
import { partesDoRodapeLegal } from '../comum/rodape-legal';
import { cx } from './ui';

export function RodapeLegal({
  ano,
  termosUrl,
  privacidadeUrl,
  className,
}: {
  /** Ano mostrado; sem ele, o ano corrente do relógio (a prop serve ao teste). */
  ano?: number;
  /** Endereço da página de Termos de uso; sem ele, o link não aparece. */
  termosUrl?: string;
  /** Endereço da página de Política de privacidade; sem ele, o link não aparece. */
  privacidadeUrl?: string;
  className?: string;
}) {
  const partes = partesDoRodapeLegal({ ano, termosUrl, privacidadeUrl });
  return (
    <footer data-testid="rodape-legal" className={cx('flex flex-wrap items-center justify-center gap-x-1.5 text-center text-[12px] leading-4', className)}>
      {partes.map((p, i) =>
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
          <span key={`${p.tipo}-${i}`} className={p.tipo === 'marca' ? 'text-ink-2' : 'text-ink-3'} aria-hidden={p.tipo === 'separador' ? true : undefined}>
            {p.texto}
          </span>
        ),
      )}
    </footer>
  );
}
