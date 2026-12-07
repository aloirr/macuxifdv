'use client';

import Link from 'next/link';
import { useEffect, type ReactNode } from 'react';
import { Drawer } from '@macuxi/ui/web';
import { FOCO, MarcaDoCabecalho } from './cabecalho-bko';
import { SeletorEmpresaLateral } from './seletor-empresa-lateral';
import {
  ALTURA_SIMBOLO_NEGATIVO,
  LARGURA_SIMBOLO_NEGATIVO,
  PROPORCAO_LOGO_HORIZONTAL,
  SRC_LOGO_NEGATIVO_GRAFITE,
  SRC_SIMBOLO_NEGATIVO,
} from '@/lib/logo-marca';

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
      className={`flex size-11 shrink-0 items-center justify-center rounded-md border border-faixa-texto text-white md:hidden ${FOCO}`}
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
      className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-sm ${gaveta ? '' : 'px-1.5'} ${FOCO}`}
    >
      {logoCliente ? (
        <MarcaDoCabecalho
          empresa={empresa}
          logoCliente={logoCliente}
          testIdLogo={gaveta ? 'menu-bko.gaveta-logo-cliente' : 'menu-bko.logo-cliente'}
        />
      ) : (
        <img
          alt="Macuxi Força de Vendas"
          src={gaveta ? SRC_LOGO_NEGATIVO_GRAFITE : SRC_SIMBOLO_NEGATIVO}
          width={gaveta ? Math.round(ALTURA_SIMBOLO_NEGATIVO * PROPORCAO_LOGO_HORIZONTAL) : LARGURA_SIMBOLO_NEGATIVO}
          height={ALTURA_SIMBOLO_NEGATIVO}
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
  codigoEmpresa,
  seletorEmpresa,
  inicio,
  logoCliente,
  children,
}: MarcaDoMenu & {
  aberta: boolean;
  idGaveta: string;
  aoFechar: () => void;
  codigoEmpresa?: string | null;
  seletorEmpresa?: ReactNode;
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
        {seletorEmpresa ? (
          <div className="px-3 pt-3">{seletorEmpresa}</div>
        ) : empresa ? (
          <div className="px-3 pt-3">
            <SeletorEmpresaLateral empresa={empresa} codigo={codigoEmpresa} />
          </div>
        ) : null}
        {children}
      </Drawer>
    </div>
  );
}
