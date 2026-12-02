'use client';

import Link from 'next/link';
import { useEffect, type ReactNode } from 'react';
import { Drawer } from '@macuxi/ui/web';
import { MarcaDoCabecalho } from './cabecalho-bko';
import { PROPORCAO_LOGO_HORIZONTAL, SRC_LOGO_NEGATIVO_HORIZONTAL } from '@/lib/logo-marca';

const FOCO = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

export function BotaoMenuMovel({
  aberto,
  idGaveta,
  aoAbrir,
}: {
  aberto: boolean;
  idGaveta: string;
  aoAbrir: () => void;
}) {
  return (
    <button
      type="button"
      aria-label="Abrir menu"
      aria-expanded={aberto}
      aria-controls={idGaveta}
      data-testid="cabecalho-bko.menu"
      onClick={aoAbrir}
      className={`flex size-11 shrink-0 items-center justify-center rounded-xl border border-white/20 text-white md:hidden ${FOCO}`}
    >
      <span aria-hidden="true" className="text-[22px] leading-none">
        ☰
      </span>
    </button>
  );
}

interface MarcaDoMenu {
  inicio: string;
  empresa: string;
  logoCliente?: string | null;
}

/** A casca fornece o destino de Início e o logo permitido pela empresa nas duas superfícies. */
export function MarcaMenuMovel({
  local,
  inicio,
  empresa,
  logoCliente,
}: MarcaDoMenu & { local: 'cabecalho' | 'gaveta' }) {
  const gaveta = local === 'gaveta';
  return (
    <Link
      href={inicio}
      aria-label="Ir para o Início"
      className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-sm ${gaveta ? '' : 'px-4'} ${FOCO}`}
    >
      {logoCliente ? (
        <MarcaDoCabecalho empresa={empresa} logoCliente={logoCliente} />
      ) : (
        <img
          alt="Macuxi Força de Vendas"
          src={gaveta ? SRC_LOGO_NEGATIVO_HORIZONTAL : '/marca/macuxi-simbolo-negativo.svg'}
          width={gaveta ? Math.round(24 * PROPORCAO_LOGO_HORIZONTAL) : 31}
          height={24}
          className="block h-6 w-auto"
        />
      )}
    </Link>
  );
}

/** A lista e as permissões vêm do mesmo MenuLateral da casca EQ1. */
export function GavetaMenuMovel({
  aberta,
  idGaveta,
  aoFechar,
  empresa,
  inicio,
  logoCliente,
  children,
}: MarcaDoMenu & {
  aberta: boolean;
  idGaveta: string;
  aoFechar: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!aberta) return;
    const desktop = window.matchMedia('(min-width: 48rem)');
    const conferirLargura = () => {
      if (desktop.matches) aoFechar();
    };
    conferirLargura();
    desktop.addEventListener('change', conferirLargura);
    return () => desktop.removeEventListener('change', conferirLargura);
  }, [aberta, aoFechar]);
  return (
    <div
      id={aberta ? undefined : idGaveta}
      onClick={(evento) => {
        if (
          evento.target instanceof Element &&
          evento.target.closest('a[href]') &&
          !evento.ctrlKey &&
          !evento.metaKey &&
          !evento.shiftKey &&
          !evento.altKey
        )
          aoFechar();
      }}
    >
      <Drawer
        open={aberta}
        title="Menu"
        onClose={aoFechar}
        navegacao={{
          id: idGaveta,
          marca: (
            <MarcaMenuMovel local="gaveta" empresa={empresa} inicio={inicio} logoCliente={logoCliente} />
          ),
        }}
      >
        {empresa && (
          <p className="border-b border-white/10 px-4 py-3 text-[15px] font-semibold text-nav-text">
            {empresa}
          </p>
        )}
        {children}
      </Drawer>
    </div>
  );
}
