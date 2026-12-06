'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { cx, IconChevronRight, IconLock } from '@macuxi/ui/web';
import { ALTURA_ITEM, cabeTudoAberto, densidadeDoMenu, grupoDaTela, GRUPO_QUE_ROLA, TEXTO_SEM_LICENCA,
  type DensidadeMenu, type GrupoMenuBko, type ItemMenuBko } from '@/lib/menu-bko';

// foco branco no grafite (o Azul noite do outline-accent some no grafite, 1,29:1; T-0172); por dentro, para a lista
// com rolagem (abaixo de 640 px de altura) não cortar o contorno
const FOCO = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white';

/**
 * Item do menu lateral (`gaveta = false`, padrão): 32 px no mínimo, uma linha por padrão, com recuo sob o título do grupo
 * (`recuo = false` no painel ao lado); tela atual com a barra de 3 px em Sol claro à esquerda (§M3 item 4). Rótulo mais largo
 * que o menu (ex.: "Formas de pagamento e prazos" com a fonte do sistema) quebra a linha, como na simulação (spec
 * menu-parametros §5: altura mínima 32 px, linha de 20 px), em vez de vazar para o lado e abrir a barra de rolagem da lista.
 * `densidade="compacta"` (sanfona em tela baixa, v1.0.18, só fora da gaveta): 28 px (`h-7 py-1`, 15 px, linha de 20 px), uma
 * linha só com reticências e o nome completo no `title`; a barrinha da tela atual fica em top/bottom 6 px.
 * `gaveta?: boolean`: no menu móvel usa alvo de toque de 44 px (`min-h-11 py-2`) e ignora a densidade compacta.
 */
export function NavLink({
  item,
  active,
  gaveta = false,
  recuo = true,
  densidade = 'normal',
  onNavegar,
}: {
  item: ItemMenuBko;
  active: boolean;
  gaveta?: boolean;
  recuo?: boolean;
  densidade?: DensidadeMenu;
  onNavegar?: () => void;
}) {
  const compacta = !gaveta && densidade === 'compacta';
  return (
    <Link
      href={item.href}
      data-testid={item.testId}
      aria-current={active ? 'page' : undefined}
      title={compacta ? item.label : undefined}
      onClick={onNavegar}
      className={cx(
        'flex shrink-0 items-center gap-1.5 rounded-lg no-underline transition-colors',
        FOCO,
        'relative pr-2.5 leading-5',
        gaveta ? 'min-h-11 py-2 text-[15px]' : compacta ? 'h-7 py-1 text-[15px] whitespace-nowrap' : 'min-h-8 py-1.5 text-[15px]',
        recuo ? 'pl-5' : 'pl-2.5',
        active ? 'bg-nav-active font-semibold text-white' : 'text-nav-text hover:bg-nav-active hover:text-white',
        active &&
          cx("before:absolute before:left-2 before:w-[3px] before:rounded-sm before:bg-nav-grupo before:content-['']", compacta ? 'before:top-1.5 before:bottom-1.5' : 'before:top-2 before:bottom-2'),
      )}
    >
      {compacta ? <span className="min-w-0 truncate">{item.label}</span> : item.label}
      {item.cadeado && (
        <>
          <IconLock size={14} strokeWidth={2.2} className="ml-auto shrink-0" aria-hidden />
          <span className="sr-only">, sem licença</span>
        </>
      )}
    </Link>
  );
}

/** Altura do título de 1º nível: 30 px (normal) ou 24 px (compacta, linha de 16 px). */
const alturaTitulo = (densidade: DensidadeMenu) => (densidade === 'compacta' ? 'h-6 leading-4' : 'h-[30px]');

const TITULO_TEXTO = 'text-[12px] font-semibold tracking-[0.07em] uppercase';
const TITULO_GRUPO = cx(TITULO_TEXTO, 'text-nav-grupo');

/**
 * Entrada de módulo de vitrine que a empresa não contratou (ADR 0060, spec §3): cinza no grafite com cadeado no lugar da
 * seta; não abre nem navega; `aria-disabled`, foco de teclado e o balão "Contrate o módulo para usar" no passar do
 * ponteiro, no foco, no clique e no Enter/Espaço (some ao sair, no Esc ou ao perder o foco). O balão é portado em
 * `document.body` (`fixed z-50`) à direita do menu, na altura da entrada: nunca fica atrás de elementos do `<main>`.
 */
export function EntradaBloqueada({ grupo, densidade = 'normal', gaveta = false }: { grupo: GrupoMenuBko; densidade?: DensidadeMenu; gaveta?: boolean }) {
  const [dica, setDica] = useState<{ top: number; left: number } | null>(null);
  const idDica = `menu-dica-${grupo.id}`;
  const mostrar = (entrada: HTMLElement) => {
    const r = entrada.getBoundingClientRect();
    const menu = entrada.closest('nav')?.getBoundingClientRect();
    setDica({ top: r.top, left: menu?.right ?? r.right });
  };
  useEffect(() => {
    if (!dica) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDica(null);
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [dica]);

  const balaoDica = (
    <div
      id={idDica}
      role="tooltip"
      hidden={!dica}
      data-testid={`${grupo.testId}-dica`}
      style={dica ? { top: dica.top, left: dica.left } : undefined}
      className="pointer-events-none fixed z-50 ml-2 rounded-lg bg-surface px-3 py-[7px] text-[13px] leading-[18px] font-semibold whitespace-nowrap text-ink shadow-[0_6px_16px_rgba(22,32,42,0.22)] before:absolute before:top-[11px] before:-left-[5px] before:size-2.5 before:rotate-45 before:bg-surface before:content-['']"
    >
      {TEXTO_SEM_LICENCA}
    </div>
  );

  return (
    <>
      <div
        role="link"
        tabIndex={0}
        aria-disabled="true"
        aria-describedby={idDica}
        data-testid={grupo.testId}
        data-bloqueado=""
        onMouseEnter={(e) => mostrar(e.currentTarget)}
        onMouseLeave={() => setDica(null)}
        onFocus={(e) => mostrar(e.currentTarget)}
        onBlur={() => setDica(null)}
        onClick={(e) => mostrar(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          mostrar(e.currentTarget);
        }}
        className={cx('flex shrink-0 cursor-not-allowed items-center justify-between rounded-lg px-2.5 text-disabled', gaveta ? 'min-h-11' : alturaTitulo(densidade), TITULO_TEXTO, FOCO)}
      >
        {grupo.titulo}
        <IconLock size={14} strokeWidth={2.2} className="shrink-0" aria-hidden />
      </div>
      {typeof document !== 'undefined' ? createPortal(balaoDica, document.body) : balaoDica}
    </>
  );
}

interface Painel {
  grupo: string;
  top: number;
  left: number;
}

/**
 * Lista do menu lateral (§M3): mede a própria altura (flex-1 entre a marca e o rodapé). Tudo cabe → tudo aberto, títulos
 * sem seta e sem clique. Não cabe → sanfona: só o grupo da tela atual aberto; ponteiro ou foco de teclado num grupo
 * fechado abre o painel ao lado (fixed, fora do overflow da lista); clique no título troca o grupo aberto. A lista nunca
 * rola para o lado (rótulo longo quebra a linha). A conta (§M4) supõe uma linha por item; se o menu todo aberto transbordar
 * da altura medida, vira sanfona (de novo na conta quando a altura ou os grupos mudam: licença, perfil). Na sanfona, a
 * densidade vem de `densidadeDoMenu` (ou da lista medida que rola na normal); a rolagem é o último recurso.
 */
export function MenuLateral({ grupos, ativo, gaveta = false }: { grupos: GrupoMenuBko[]; ativo: string | null; gaveta?: boolean }) {
  const listaRef = useRef<HTMLDivElement>(null);
  const [disponivel, setDisponivel] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = listaRef.current;
    if (!el || gaveta) return;
    const medir = () => setDisponivel(el.clientHeight);
    medir();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [gaveta]);
  const [transbordou, setTransbordou] = useState(false);
  const [rolouNormal, setRolouNormal] = useState(false);
  // `grupos` é montado de novo a cada render do shell: compara pelo conteúdo, não pela referência
  const medida = `${disponivel}|${grupos.map((g) => `${g.id}:${g.bloqueado ? 'b' : ''}:${g.itens.map((i) => i.label).join(',')}`).join(';')}`;
  const [medidaVista, setMedidaVista] = useState(medida);
  if (medidaVista !== medida) {
    setMedidaVista(medida);
    setTransbordou(false);
    setRolouNormal(false);
  }
  const tudoAberto = !gaveta && !transbordou && disponivel !== null && cabeTudoAberto(grupos, disponivel);
  const densidade: DensidadeMenu = !tudoAberto && disponivel !== null ? (rolouNormal ? 'compacta' : densidadeDoMenu(grupos, disponivel)) : 'normal';
  useLayoutEffect(() => {
    const el = listaRef.current;
    if (tudoAberto && el && el.scrollHeight > el.clientHeight) setTransbordou(true);
  }, [tudoAberto, grupos]);

  // a sanfona acompanha a tela: ao abrir uma tela de outro grupo, o grupo dela abre e o anterior fecha
  const grupoAtual = grupoDaTela(grupos, ativo);
  const [aberto, setAberto] = useState<string | null>(grupoAtual);
  const [grupoVisto, setGrupoVisto] = useState<string | null>(grupoAtual);
  if (grupoVisto !== grupoAtual) {
    setGrupoVisto(grupoAtual);
    setAberto(grupoAtual);
  }
  useLayoutEffect(() => {
    const el = listaRef.current;
    if (!tudoAberto && disponivel !== null && densidade === 'normal' && aberto !== GRUPO_QUE_ROLA && el && el.scrollHeight > el.clientHeight) setRolouNormal(true);
  }, [tudoAberto, disponivel, densidade, grupos, aberto]);

  const [painel, setPainel] = useState<Painel | null>(null);
  const fechar = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelarFechar = () => {
    if (fechar.current) clearTimeout(fechar.current);
    fechar.current = null;
  };
  const fecharPainel = () => {
    cancelarFechar();
    setPainel(null);
  };
  const abrirPainel = (grupo: GrupoMenuBko, titulo: HTMLElement) => {
    cancelarFechar();
    if (gaveta) return;
    const r = titulo.getBoundingClientRect();
    const menu = titulo.closest('nav')?.getBoundingClientRect();
    const altura = grupo.itens.length * ALTURA_ITEM + 18;
    setPainel({ grupo: grupo.id, top: Math.max(8, Math.min(r.top - 6, window.innerHeight - altura - 8)), left: (menu?.right ?? r.right) - 2 });
  };

  // Esc ou clique fora fecham o painel
  useEffect(() => {
    if (!painel) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPainel(null);
    };
    const clique = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest(`[data-menu-grupo="${painel.grupo}"]`)) setPainel(null);
    };
    document.addEventListener('keydown', tecla);
    document.addEventListener('pointerdown', clique);
    return () => {
      document.removeEventListener('keydown', tecla);
      document.removeEventListener('pointerdown', clique);
    };
  }, [painel]);
  useEffect(() => cancelarFechar, []);

  return (
    <div ref={listaRef} data-testid="menu-bko-lista" className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto px-1">
      {grupos.map((g) => {
        if (g.bloqueado) return <EntradaBloqueada key={g.id} grupo={g} densidade={densidade} gaveta={gaveta} />;
        const estaAberto = tudoAberto || aberto === g.id;
        const comPainel = !gaveta && !estaAberto && painel?.grupo === g.id;
        const titulo = (e: { currentTarget: HTMLElement }) => e.currentTarget.querySelector<HTMLElement>('[data-menu-titulo]');
        return (
          <div
            key={g.id}
            data-menu-grupo={g.id}
            className="flex shrink-0 flex-col"
            onMouseEnter={(e: MouseEvent<HTMLDivElement>) => {
              const t = titulo(e);
              if (!estaAberto && t) abrirPainel(g, t);
            }}
            onMouseLeave={() => {
              if (!comPainel) return;
              cancelarFechar();
              fechar.current = setTimeout(() => setPainel(null), 150);
            }}
            onBlur={(e: FocusEvent<HTMLDivElement>) => {
              const alvo = e.relatedTarget instanceof Element ? e.relatedTarget : null;
              if (comPainel && (!alvo || !alvo.closest(`[data-menu-grupo="${g.id}"]`))) setPainel(null);
            }}
          >
            {tudoAberto ? (
              <span data-menu-titulo="" data-testid={g.testId} className={cx('flex h-[30px] shrink-0 items-center px-2.5', TITULO_GRUPO)}>
                {g.titulo}
              </span>
            ) : (
              <button
                type="button"
                data-menu-titulo=""
                data-testid={g.testId}
                aria-expanded={estaAberto}
                aria-controls={`menu-grupo-${g.id}`}
                onClick={() => {
                  fecharPainel();
                  setAberto(estaAberto ? null : g.id);
                }}
                onFocus={(e) => {
                  if (!estaAberto && e.currentTarget.matches(':focus-visible')) abrirPainel(g, e.currentTarget);
                }}
                className={cx('flex w-full shrink-0 items-center justify-between rounded-lg px-2.5 text-left transition-colors hover:bg-nav-active', gaveta ? 'min-h-11' : alturaTitulo(densidade), TITULO_GRUPO, FOCO, comPainel && 'bg-nav-active')}
              >
                {g.titulo}
                <IconChevronRight size={14} strokeWidth={2.2} className={cx('shrink-0 transition-transform', estaAberto && 'rotate-90')} />
              </button>
            )}
            {estaAberto && (
              <div id={`menu-grupo-${g.id}`} className="flex flex-col">
                {g.itens.map((item) => (
                  <NavLink key={item.href} item={item} active={item.href === ativo} densidade={densidade} gaveta={gaveta} />
                ))}
              </div>
            )}
            {comPainel &&
              (() => {
                const painelFlutuante = (
                  <div
                    aria-label={g.titulo}
                    role="group"
                    data-menu-grupo={g.id}
                    data-testid={`menu-bko-painel-${g.id}`}
                    style={{ top: painel.top, left: painel.left }}
                    onMouseEnter={cancelarFechar}
                    onMouseLeave={() => {
                      cancelarFechar();
                      fechar.current = setTimeout(() => setPainel(null), 150);
                    }}
                    onBlur={(e: FocusEvent<HTMLDivElement>) => {
                      const alvo = e.relatedTarget instanceof Element ? e.relatedTarget : null;
                      if (!alvo || !alvo.closest(`[data-menu-grupo="${g.id}"]`)) setPainel(null);
                    }}
                    className="fixed z-50 flex w-[250px] flex-col rounded-[10px] border border-nav-active bg-ink px-1.5 py-2 shadow-[0_8px_24px_rgba(22,32,42,0.35)]"
                  >
                    {g.itens.map((item) => (
                      <NavLink key={item.href} item={item} active={item.href === ativo} recuo={false} onNavegar={fecharPainel} />
                    ))}
                  </div>
                );
                return typeof document !== 'undefined' ? createPortal(painelFlutuante, document.body) : painelFlutuante;
              })()}
          </div>
        );
      })}
    </div>
  );
}
