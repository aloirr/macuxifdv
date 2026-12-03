'use client';

/**
 * Cabeçalho do BKO (T-0216, CAB-F1; simulação aprovada `docs/design/simulacoes/sino-rodape-download-cabecalho`, `?v=fdv-cab`): o
 * mesmo do ERP (T-0149). Faixa Azul noite de 64 px na largura toda, fixa no topo: o logo encostado na borda (28 px de altura; 24 px
 * abaixo de 768 px), a data por extenso com a hora de 24 h no fuso do tenant (curta abaixo de 640 px) e, embaixo, a trilha da tela
 * (o grupo leva à 1ª tela dele); à direita, o sino (T-0217) e o menu do usuário (nome, empresa e perfil; abaixo de 640 px só o
 * avatar). O logo e o nome da empresa saíram do menu lateral. Item 15 (v1.0.17): com a logomarca do Macuxi oculta pela empresa e a
 * logo dela, só a logo do cliente, numa placa branca, no lugar do logo.
 * T-0224 (item 3, nada passa da borda no celular): data e trilha numa linha cada, com reticências no que não couber (a data curta
 * quebrava em 2 linhas a 390 px; sem o ano, ela cabe inteira, MC-2410); a hora nunca é cortada; abaixo de 640 px a trilha mostra só a tela atual (os
 * níveis anteriores somem); o sino e o menu do usuário nunca encolhem.
 */
import Link from 'next/link';
import { useSyncExternalStore, type ReactNode } from 'react';
import { rotuloDaLogo } from '@macuxi/platform-sdk';
import { cx } from '@macuxi/ui/web';
import { dataHoraDoCabecalho, msAteOProximoMinuto, type NivelDaTrilha } from '@/lib/cabecalho-bko';
import { PROPORCAO_LOGO_HORIZONTAL, SRC_LOGO_NEGATIVO_GRAFITE } from '@/lib/logo-marca';

/** Logo A a 28 px de altura (viewBox 514,41 × 110,85 → ≈ 130 px); 24 px abaixo de 768 px. */
const ALTURA_LOGO = 28;
const LARGURA_LOGO = Math.round(ALTURA_LOGO * PROPORCAO_LOGO_HORIZONTAL);

export const FOCO = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

/** Minuto atual (ms ÷ 60 000), trocado na virada de cada minuto; `null` no servidor e na hidratação (sem divergência). */
function assinarMinuto(ouvinte: () => void): () => void {
  let intervalo: ReturnType<typeof setInterval> | undefined;
  const espera = setTimeout(() => {
    ouvinte();
    intervalo = setInterval(ouvinte, 60_000); // timer-permitido: relógio do cabeçalho (T-0216), só troca a hora na tela, sem rede nem sync
  }, msAteOProximoMinuto(new Date()));
  return () => {
    clearTimeout(espera);
    if (intervalo) clearInterval(intervalo);
  };
}
const minutoAgora = () => Math.floor(Date.now() / 60_000);
const semMinuto = () => null;

export function MarcaDoCabecalho({
  empresa,
  logoCliente = null,
  testIdLogo = 'menu-bko.logo-cliente',
}: {
  empresa: string;
  logoCliente?: string | null;
  testIdLogo?: string | null;
}) {
  return logoCliente ? (
    <span data-testid={testIdLogo ?? undefined} className="box-border flex h-10 max-w-[112px] shrink-0 items-center rounded-xl bg-surface px-2 py-1.5 sm:max-w-[200px]">
      <img src={logoCliente} alt={rotuloDaLogo(empresa)} className="block h-7 w-auto max-w-full object-contain" />
    </span>
  ) : (
    <img src={SRC_LOGO_NEGATIVO_GRAFITE} alt="Macuxi Força de Vendas" width={LARGURA_LOGO} height={ALTURA_LOGO} className="block h-6 w-auto shrink-0 md:h-7" />
  );
}

/** Trilha da tela: níveis anteriores com link (alvo de 44 px de altura), o último em branco e negrito, sem link. */
function Trilha({ niveis }: { niveis: readonly NivelDaTrilha[] }) {
  return (
    <nav aria-label="Trilha da tela" data-testid="cabecalho-bko.trilha" className="min-w-0">
      <ol className="flex min-w-0 items-center text-[13px] leading-5 whitespace-nowrap text-faixa-texto">
        {niveis.map((n, i) => {
          const ultimo = i === niveis.length - 1;
          return (
            <li key={`${i}-${n.rotulo}`} className={cx('items-center', ultimo ? 'flex min-w-0' : 'hidden shrink-0 sm:flex')}>
              {i > 0 && (
                <span aria-hidden className="hidden px-1 sm:inline">
                  ›
                </span>
              )}
              {ultimo ? (
                <span aria-current="page" className="truncate font-semibold text-white">
                  {n.rotulo}
                </span>
              ) : n.href ? (
                <Link
                  href={n.href}
                  className={cx("relative rounded-sm text-faixa-texto no-underline before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[''] hover:text-white hover:underline", FOCO)}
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

export function CabecalhoBko({
  empresa,
  logoCliente = null,
  inicio,
  acaoMenu,
  marcaEstreita,
  fuso,
  trilha,
  menuUsuario,
  sino,
}: {
  empresa: string;
  inicio?: string;
  acaoMenu?: ReactNode;
  marcaEstreita?: ReactNode;
  logoCliente?: string | null;
  /** Fuso do tenant (IANA); vazio ou inválido = America/Manaus. */
  fuso?: string | null;
  trilha: readonly NivelDaTrilha[];
  menuUsuario: ReactNode;
  sino?: ReactNode;
}) {
  const minuto = useSyncExternalStore(assinarMinuto, minutoAgora, semMinuto);
  const data = minuto === null ? null : dataHoraDoCabecalho(new Date(minuto * 60_000), fuso);
  return (
    <header data-testid="cabecalho-bko" className="fixed inset-x-0 top-0 z-40 flex h-16 items-center gap-2 bg-faixa pr-2.5 pl-2 text-white sm:gap-3.5 sm:pr-4">
      {acaoMenu}
      {marcaEstreita && !logoCliente && <div className="-mx-2 flex shrink-0 sm:hidden">{marcaEstreita}</div>}
      {inicio ? (
        <Link href={inicio} aria-label="Ir para o Início" className={cx('min-h-11 shrink-0 items-center rounded-sm', marcaEstreita && !logoCliente ? 'hidden sm:inline-flex' : 'inline-flex', FOCO)}>
          <MarcaDoCabecalho empresa={empresa} logoCliente={logoCliente} />
        </Link>
      ) : <MarcaDoCabecalho empresa={empresa} logoCliente={logoCliente} />}
      <div className="ml-1 flex min-w-0 flex-1 flex-col sm:ml-3.5">
        <p data-testid="cabecalho-bko.data" className="flex min-h-4 min-w-0 text-[13px] leading-4 font-semibold whitespace-pre sm:min-h-5 sm:text-[15px] sm:leading-5">
          {data && (
            <>
              <span className="hidden min-w-0 truncate sm:block">{data.longa}</span>
              <span className="min-w-0 truncate sm:hidden">{data.diaCurto}</span>
              <span className="shrink-0 sm:hidden">{` - ${data.hora}`}</span>
            </>
          )}
        </p>
        {trilha.length > 0 && <Trilha niveis={trilha} />}
      </div>
      {/* sino (T-0217): sem sessão fica vazio e não ocupa largura */}
      <div data-testid="cabecalho-bko.sino" className="shrink-0 empty:hidden">
        {sino}
      </div>
      {menuUsuario}
    </header>
  );
}
