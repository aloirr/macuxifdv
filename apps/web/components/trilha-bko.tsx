'use client';

/**
 * T-0230: trilha da tela ("Empresa › Licenças", "Empresa › Dados cadastrais", "Início › Meu perfil"…) no topo interno
 * da área de conteúdo (`<main>`, sobre o fundo Pérola `bg-ground`), igual ao Macuxi ERP (`TrilhaTela`).
 * Níveis ancestrais são links clicáveis sublinhados em Texto de apoio (`text-texto-apoio`, contraste >= 5,4:1 no Pérola);
 * o nível atual fica sem link, em negrito e Azul noite (`text-accent-ink`), com `aria-current="page"`.
 */
import Link from 'next/link';
import type { NivelDaTrilha } from '@/lib/cabecalho-bko';

export function TrilhaBko({ niveis }: { niveis: readonly NivelDaTrilha[] }) {
  if (niveis.length === 0) return null;
  return (
    <nav aria-label="Trilha da tela" data-testid="trilha-bko" className="-mb-2 min-w-0">
      <ol className="m-0 flex min-w-0 flex-wrap items-baseline gap-1.5 list-none p-0 text-[13px] leading-5 text-texto-apoio">
        {niveis.map((n, i) => {
          const ultimo = i === niveis.length - 1;
          return (
            <li key={`${i}-${n.rotulo}`} className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap">
              {i > 0 && (
                <span aria-hidden="true" className="text-texto-apoio">
                  ›
                </span>
              )}
              {ultimo ? (
                <span aria-current="page" className="truncate font-semibold text-accent-ink">
                  {n.rotulo}
                </span>
              ) : n.href ? (
                <Link
                  href={n.href}
                  className="rounded-sm text-texto-apoio underline hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {n.rotulo}
                </Link>
              ) : (
                <span>{n.rotulo}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
