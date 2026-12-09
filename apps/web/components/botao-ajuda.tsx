'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { URL_BIBLIOTECA_OFICIAL } from '@macuxi/platform-sdk';
import { cx, indiceNoMenu, posicaoDoMenu } from '@macuxi/ui/web';

export const ROTULOS_AJUDA = {
  gatilho: 'Ajuda e suporte',
  biblioteca: 'Biblioteca de Conhecimento',
  suporte: 'Acionar suporte técnico',
} as const;

const ALTURA_MENU_AJUDA = 2 * 44 + 16;

/**
 * Botão `(?)` ao lado do perfil do usuário no cabeçalho (T-0251 — Paridade 1:1 com T-0239 no ERP).
 * Abre menu suspenso com exatamente 2 opções:
 * 1. Biblioteca de Conhecimento (`https://biblioteca.macuxifdv.com.br`)
 * 2. Acionar suporte técnico (`/suporte`)
 */
export function BotaoAjuda({
  hrefBiblioteca = URL_BIBLIOTECA_OFICIAL,
  hrefSuporte = '/suporte',
}: {
  hrefBiblioteca?: string;
  hrefSuporte?: string;
} = {}) {
  const [aberto, setAberto] = useState(false);
  const [estilo, setEstilo] = useState<CSSProperties>({});
  const botao = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const id = useId();
  const caminho = usePathname();

  const fechar = useCallback((voltarFoco: boolean) => {
    setAberto(false);
    if (voltarFoco) botao.current?.focus();
  }, []);

  useEffect(() => {
    setAberto(false);
  }, [caminho]);

  useLayoutEffect(() => {
    if (!aberto || !botao.current) return;
    const r = botao.current.getBoundingClientRect();
    setEstilo(posicaoDoMenu(r, { largura: window.innerWidth, altura: window.innerHeight }, ALTURA_MENU_AJUDA));
    lista.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      const alvo = e.target as Node;
      if (!lista.current?.contains(alvo) && !botao.current?.contains(alvo)) fechar(false);
    };
    const sair = () => fechar(false);
    document.addEventListener('mousedown', fora);
    window.addEventListener('scroll', sair, true);
    window.addEventListener('resize', sair);
    return () => {
      document.removeEventListener('mousedown', fora);
      window.removeEventListener('scroll', sair, true);
      window.removeEventListener('resize', sair);
    };
  }, [aberto, fechar]);

  const itens = () => [...(lista.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  const teclasLista = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault();
      fechar(true);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const todos = itens();
    const atual = todos.findIndex((x) => x === document.activeElement);
    const proximo = indiceNoMenu(e.key, atual, todos.map(() => false));
    if (proximo !== null) todos[proximo]?.focus();
  };

  return (
    <div className="relative shrink-0" data-testid="botao-ajuda">
      <button
        ref={botao}
        type="button"
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={id}
        aria-label={ROTULOS_AJUDA.gatilho}
        title={ROTULOS_AJUDA.gatilho}
        onClick={() => setAberto((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !aberto) {
            e.preventDefault();
            setAberto(true);
          }
        }}
        className={cx(
          'inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-faixa-texto/60 text-white transition-colors',
          'hover:bg-nav-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-light',
          aberto && 'bg-nav-active',
        )}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      </button>
      <div
        id={id}
        ref={lista}
        role="menu"
        aria-label={ROTULOS_AJUDA.gatilho}
        hidden={!aberto}
        style={estilo}
        onKeyDown={teclasLista}
        className="fixed z-50 min-w-[240px] rounded-lg border border-line bg-surface p-1.5 shadow-lg"
      >
        <a
          role="menuitem"
          href={hrefBiblioteca}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => fechar(false)}
          className="flex min-h-11 w-full items-center rounded-md px-3 py-2 text-[14px] font-medium text-ink no-underline transition-colors hover:bg-neutral-soft focus-visible:outline-2 focus-visible:outline-accent"
        >
          {ROTULOS_AJUDA.biblioteca}
        </a>
        <Link
          role="menuitem"
          href={hrefSuporte}
          onClick={() => fechar(false)}
          className="flex min-h-11 w-full items-center rounded-md px-3 py-2 text-[14px] font-medium text-ink no-underline transition-colors hover:bg-neutral-soft focus-visible:outline-2 focus-visible:outline-accent"
        >
          {ROTULOS_AJUDA.suporte}
        </Link>
      </div>
    </div>
  );
}
