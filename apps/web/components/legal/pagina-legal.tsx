/**
 * Página legal (T-0220): Termos de uso e Política de privacidade, públicas, sem login nem empresa. Layout da simulação aprovada
 * pelo dono do produto em 30/11/2026 ("T1 aprovado"; docs/legal/simulacao/): topo branco com o logo positivo e os links das duas
 * páginas (a atual sublinhada em Sol claro); no desktop, grade de até 1120 px com o índice "Nesta página" fixo ao lado e o texto
 * em até 72ch, 16/1,65; abaixo de 900 px, o índice vira um `<details>` recolhido acima do texto. Rodapé legal do kit.
 * Texto e blocos: `lib/legal.ts` (de `docs/legal/`); este componente (do servidor) só desenha.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';

import { IndiceLateral } from '@/components/legal/indice-lateral';
import { RodapeLegalDasPaginas } from '@/components/legal/rodape-legal-paginas';
import { PAGINAS_LEGAIS, type Bloco, type DocumentoLegal, type PaginaLegal as Pagina, type Trecho } from '@/lib/legal';
import { PROPORCAO_LOGO_HORIZONTAL, SRC_LOGO_POSITIVO_HORIZONTAL } from '@/lib/logo-marca';

function Trechos({ itens }: { itens: readonly Trecho[] }): ReactNode {
  return itens.map((t, i) => {
    if (t.tipo === 'texto') return t.texto;
    if (t.tipo === 'negrito')
      return (
        <strong key={i} className="font-semibold">
          <Trechos itens={t.filhos} />
        </strong>
      );
    if (t.tipo === 'preencher')
      return (
        <mark key={i} data-testid="legal-preencher" className="rounded-[3px] bg-warning-soft px-[3px] font-semibold text-warning">
          {t.texto}
        </mark>
      );
    return (
      <a key={i} href={t.url} className="font-semibold text-accent-ink underline">
        {t.texto}
      </a>
    );
  });
}

function BlocoLegal({ bloco }: { bloco: Bloco }) {
  switch (bloco.tipo) {
    case 'h2':
      return (
        <h2 id={bloco.id} className="mb-3 mt-10 scroll-mt-6 text-[20px] font-bold leading-[1.3] text-accent-ink">
          <Trechos itens={bloco.trechos} />
        </h2>
      );
    case 'h3':
      return (
        <h3 className="mb-2 mt-7 text-[17px] font-bold leading-[1.4] text-ink">
          <Trechos itens={bloco.trechos} />
        </h3>
      );
    case 'p':
      return (
        <p className="mb-3">
          <Trechos itens={bloco.trechos} />
        </p>
      );
    case 'lista':
      return (
        <ul className="mb-3 list-disc pl-[22px]">
          {bloco.itens.map((item, i) => (
            <li key={i} className="mb-3">
              <Trechos itens={item.trechos} />
              {item.sub.length > 0 && (
                <ul className="mt-3 list-[circle] pl-[22px]">
                  {item.sub.map((s, j) => (
                    <li key={j} className="mb-3">
                      <Trechos itens={s} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      );
    case 'tabela':
      return (
        <div className="mb-4 overflow-x-auto">
          <table className="w-full border-collapse bg-surface text-[14px] leading-[1.45]">
            <thead>
              <tr>
                {bloco.cabecalho.map((c, i) => (
                  <th key={i} className="border-b border-line bg-line-2 px-3 py-2.5 text-left align-top font-semibold">
                    <Trechos itens={c} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bloco.linhas.map((linha, i) => (
                <tr key={i}>
                  {linha.map((c, j) => (
                    <td key={j} className="border-b border-line px-3 py-2.5 text-left align-top">
                      <Trechos itens={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

export function PaginaLegal({ pagina, documento }: { pagina: Pagina; documento: DocumentoLegal }) {
  return (
    <div data-testid={`legal-${pagina}`} className="flex min-h-screen flex-col bg-ground text-[16px] leading-[1.65] text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[1120px] items-center justify-between px-6 py-3.5 max-[900px]:px-4 max-[900px]:py-2.5">
          <img
            src={SRC_LOGO_POSITIVO_HORIZONTAL}
            alt="Macuxi Força de Vendas"
            className="h-8 w-auto max-[900px]:h-[26px]"
            style={{ aspectRatio: PROPORCAO_LOGO_HORIZONTAL }}
          />
          <nav aria-label="Páginas legais" className="flex">
            {(Object.keys(PAGINAS_LEGAIS) as Pagina[]).map((p) => (
              <Link
                key={p}
                href={PAGINAS_LEGAIS[p].rota}
                aria-current={p === pagina ? 'page' : undefined}
                className={`ml-5 inline-block py-3 text-[14px] font-semibold leading-[1.4] text-accent-ink max-[900px]:ml-3.5 max-[900px]:text-[13px] ${
                  p === pagina ? 'underline decoration-accent-light decoration-2 underline-offset-[6px]' : 'no-underline'
                }`}
              >
                {PAGINAS_LEGAIS[p].rotulo}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <div className="mx-auto grid w-full max-w-[1120px] flex-1 grid-cols-[260px_minmax(0,72ch)] justify-center gap-14 px-6 pb-16 pt-10 max-[900px]:grid-cols-[minmax(0,1fr)] max-[900px]:gap-0 max-[900px]:px-4 max-[900px]:pb-12 max-[900px]:pt-6">
        <IndiceLateral itens={documento.indice} />
        <main className="min-w-0">
          <h1 className="mb-2 text-[32px] font-bold leading-[1.2] text-accent-ink max-[900px]:text-[26px]">{documento.titulo}</h1>
          {documento.vigencia && (
            <p data-testid="legal-vigencia" className="mb-8 text-[14px] text-ink-2">
              <Trechos itens={documento.vigencia} />
            </p>
          )}
          <details data-testid="legal-indice-recolhido" className="mb-6 hidden rounded-lg border border-line bg-surface text-[15px] max-[900px]:block">
            <summary className="min-h-[44px] cursor-pointer px-4 py-3 font-semibold text-accent-ink">Nesta página</summary>
            <ol className="m-0 list-none px-4 pb-3">
              {documento.indice.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="block py-2 leading-[1.4] text-ink-3 no-underline">
                    {s.texto}
                  </a>
                </li>
              ))}
            </ol>
          </details>
          {documento.blocos.map((b, i) => (
            <BlocoLegal key={i} bloco={b} />
          ))}
        </main>
      </div>
      <RodapeLegalDasPaginas />
    </div>
  );
}
