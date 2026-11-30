'use client';

/**
 * Layout do BKO (copiado de components/app-shell.tsx da Fase M). O menu deixou de ser fixo: vem do
 * registro dos módulos efetivos do usuário (lib/modulos.ts → `criarShell`), filtrado por perfil e por
 * permissão por ação (ADR 0004), mais as páginas da plataforma (Auditoria, no grupo Acesso). Promotor e vendedor não
 * usam o BKO (Q6, doc 03). Cada item tem `data-testid` estável (`nav-<modulo>-<id>`). Itens do slot
 * `menu.itens` do Core (`ItemMenu`, modules/core/contracts/extensoes.ts) entram no grupo "Mais".
 * Menu (R-20261114-192700; docs/design/telas/bko-revisao.md §M2–§M4): grupos do SDK (`grupoMenu`/`rotuloGrupo`, ADR 0050), em ordem alfabética
 * (lib/menu-bko.ts); tudo aberto quando cabe na altura, senão sanfona com o grupo da tela atual aberto e painel ao lado
 * do menu ao passar o ponteiro (ou dar foco) num grupo fechado. Marca: logo A negativo para o grafite (MC-0056).
 * ADR 0060 (spec docs/design/menu-parametros/spec.md §2–§3; `menuParametros: true` no SDK) e T-0214: o bloco Empresa,
 * Parâmetros e Acesso fixo no fim, depois de uma divisa, com Parâmetros com uma opção por seção (`/parametros/<secao>`); todo grupo tem a seta, mesmo com um item só (R-20261124-094002); Pesquisa, Trade e Treinamento sem a licença da EMPRESA (`modulos_contratados`
 * de `/v1/me/modulos`) aparecem com cadeado, não navegam e mostram o balão "Contrate o módulo para usar"; os endereços
 * antigos que viraram painel de Parâmetros (`/perfis`, `/motivos`, `/alcadas`…) vão para `/parametros/<secao>#<ancora>`
 * (`visao.destinoParametros`), e os que viraram Empresa ou Parâmetros › Carteira vão para a tela nova quando ela existe
 * (`destinoDeEnderecoAntigo`), com a query preservada.
 * As páginas recebem o ambiente do navegador (`useHttp()`/`useAmbiente()` — lib/ambiente.ts).
 * RN-CORE-33 (T-0094; spec docs/design/ciclo-de-senha.md §1): perfil sem backoffice (a sessão cujo perfil não tem `acesso.bko`
 * no motor de permissões do SDK, `entraEm`, ou o 403 `PERFIL_SEM_BKO` de qualquer chamada) encerra a sessão e volta ao
 * Entrar com o aviso. Nenhuma lista de perfis no shell: onde entra e o que aparece vêm do motor (ADR 0033).
 * T-0176 (RN-CORE-39; ADR 0056): conta sem filial de cadastro (403 `USUARIO_SEM_FILIAL` nos módulos ou em qualquer chamada): o
 * BKO abre só a "Escolha a sua filial" (spec docs/design/filial-cadastro-venda §5), sem menu; a sessão fica (`eu/filial-cadastro`).
 */
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FocusEvent, type MouseEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { TrocarSenhaRequestSchema, type ItemMenu } from '@macuxi/core/contracts';
import { ehUsuarioSemFilial, entraEm, rotuloDaLogo, type Perfil, type VisaoShell } from '@macuxi/platform-sdk';
import { ShellProvider } from '@macuxi/platform-sdk/react';
import { errorMessage, MODO_API, tentarRestaurarSessao } from '@macuxi/platform-sdk/web';
import { cx, ErrorBlock, IconChevronRight, IconLock, LoadingBlock } from '@macuxi/ui/web';
import { criarAmbienteWeb } from '@/lib/ambiente';
import { aoPerfilSemBko, guardarAvisoDoLogin, mensagemSemBko } from '@/lib/ciclo-senha';
import { estadoDaSessao, estadoDoConteudo } from '@/lib/estado-shell';
import { PROPORCAO_LOGO_HORIZONTAL, SRC_LOGO_NEGATIVO_GRAFITE } from '@/lib/logo-marca';
import {
  ALTURA_ITEM,
  cabeTudoAberto,
  densidadeDoMenu,
  destinoComBusca,
  destinoDeEnderecoAntigo,
  existeNoShell,
  grupoDaTela,
  GRUPO_QUE_ROLA,
  hrefAtivo,
  hrefsNavegaveis,
  indiceDaDivisa,
  montarGruposMenu,
  TEXTO_SEM_LICENCA,
  type DensidadeMenu,
  type GrupoMenuBko,
  type ItemMenuBko,
} from '@/lib/menu-bko';
import { esquecerCodigoDaEmpresa } from '@/lib/login';
import { identidadeDoBko } from '@/lib/menu-usuario';
import { SHELL_WEB } from '@/lib/modulos';
import { secoesParametros } from '@/lib/parametros';
import { INICIO_DO_BKO } from '@/lib/portal';
import { aoSemFilial } from '@/lib/sem-filial';
import { consultaLogoDaEmpresa, consultaMeusModulos, qk, useLogoQueSubstituiAMarca, useMe, useModulosContratados, useModulosEfetivos, useParametrosDosModulos } from '@/lib/queries';
import { encerrarSessao, lembrarEmailDaSessao, pedirTrocaDeSenha, PORTA_DA_SESSAO_BKO, salvarSessaoReal, useSessao, type UsuarioSessao } from '@/lib/session';
import { useUrlDoBlob } from '@/lib/url-do-blob';
import { CHAVE_MINHA_FILIAL, EscolherFilial } from './escolher-filial';
import { MenuUsuario, useTelaLarga, type PedidoDeTroca, type TrocaDeSenhaNoMenu } from './menu-usuario';
import { SessaoSemConexao } from './sessao-sem-conexao';
import { VigiaDeSessao } from './vigia-sessao';

/** Largura do logo A a 28 px de altura (viewBox 514,41 × 110,85 → ≈ 130 px). */
const ALTURA_LOGO = 28;
const LARGURA_LOGO = Math.round(ALTURA_LOGO * PROPORCAO_LOGO_HORIZONTAL);

// foco branco no grafite (o Azul noite do outline-accent some no grafite, 1,29:1; T-0172); por dentro, para a lista
// com rolagem (abaixo de 640 px de altura) não cortar o contorno
const FOCO = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white';

/**
 * Item do menu. `lateral` (padrão): 32 px no mínimo, uma linha por padrão, com recuo sob o título do grupo (`recuo=false` no painel ao lado); tela
 * atual com a barra de 3 px em Sol claro à esquerda (§M3 item 4). Rótulo mais largo que o menu (ex.: "Formas de pagamento e
 * prazos" com a fonte do sistema) quebra a linha, como na simulação (spec menu-parametros §5: altura mínima 32 px, linha de
 * 20 px), em vez de vazar para o lado e abrir a barra de rolagem da lista. `compact`: chip da faixa de rolagem da tela estreita.
 * `densidade="compacta"` (sanfona em tela baixa, v1.0.18): 28 px (py-1, 15 px, linha de 20 px), uma linha só com reticências e
 * o nome completo no `title`; a barrinha da tela atual fica em top/bottom 6 px.
 */
export function NavLink({
  item,
  active,
  variante = 'lateral',
  recuo = true,
  densidade = 'normal',
  onNavegar,
}: {
  item: ItemMenuBko;
  active: boolean;
  variante?: 'lateral' | 'compact';
  recuo?: boolean;
  densidade?: DensidadeMenu;
  onNavegar?: () => void;
}) {
  const lateral = variante === 'lateral';
  const compacta = lateral && densidade === 'compacta';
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
        lateral
          ? cx('relative pr-2.5 leading-5', compacta ? 'h-7 py-1 text-[15px] whitespace-nowrap' : 'min-h-8 py-1.5 text-[15px]', recuo ? 'pl-5' : 'pl-2.5')
          : 'h-9 px-3 text-[13px] whitespace-nowrap',
        active ? 'bg-nav-active font-semibold text-white' : 'text-nav-text hover:bg-nav-active hover:text-white',
        active &&
          lateral &&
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

/**
 * Logo A (MC-0056) no grafite e, abaixo, o nome da distribuidora fora da área de proteção (manual §2.3: margem igual à
 * altura do "M", ≈ 17,4 px a 28 px de altura → 18 px). Item 15 (v1.0.17): com a logomarca do Macuxi oculta pela empresa e a
 * logo dela, só a logo do cliente, numa placa branca (a logo do cliente some no grafite), na mesma altura.
 */
export function Brand({ company, logoCliente = null }: { company: string; logoCliente?: string | null }) {
  return (
    <div className="flex min-w-0 flex-col items-start">
      {logoCliente ? (
        <span data-testid="menu-bko.logo-cliente" className="box-border flex h-10 max-w-[200px] items-center rounded-xl bg-surface px-2 py-1.5">
          <img src={logoCliente} alt={rotuloDaLogo(company)} className="block h-7 w-auto max-w-full object-contain" />
        </span>
      ) : (
        <img src={SRC_LOGO_NEGATIVO_GRAFITE} alt="Macuxi Força de Vendas" width={LARGURA_LOGO} height={ALTURA_LOGO} className="block h-7 w-auto shrink-0" />
      )}
      {company && <span className="mt-[18px] max-w-full truncate text-[12px] leading-4 text-nav-text">{company}</span>}
    </div>
  );
}

const TITULO_TEXTO = 'text-[12px] font-semibold tracking-[0.07em] uppercase';
const TITULO_GRUPO = cx(TITULO_TEXTO, 'text-nav-grupo');

/**
 * Entrada de módulo de vitrine que a empresa não contratou (ADR 0060, spec §3): cinza no grafite com cadeado no lugar da
 * seta; não abre nem navega; `aria-disabled`, foco de teclado e o balão "Contrate o módulo para usar" no passar do
 * ponteiro, no foco, no clique e no Enter/Espaço (some ao sair, no Esc ou ao perder o foco). O balão é `fixed` à direita do
 * menu, na altura da entrada (a mesma conta do painel da sanfona), com a seta para a esquerda: não ocupa lugar na lista.
 */
export function EntradaBloqueada({ grupo, densidade = 'normal' }: { grupo: GrupoMenuBko; densidade?: DensidadeMenu }) {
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
        className={cx('flex shrink-0 cursor-not-allowed items-center justify-between rounded-lg px-2.5 text-disabled', alturaTitulo(densidade), TITULO_TEXTO, FOCO)}
      >
        {grupo.titulo}
        <IconLock size={14} strokeWidth={2.2} className="shrink-0" aria-hidden />
      </div>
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
export function MenuLateral({ grupos, ativo }: { grupos: GrupoMenuBko[]; ativo: string | null }) {
  const listaRef = useRef<HTMLDivElement>(null);
  const [disponivel, setDisponivel] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = listaRef.current;
    if (!el) return;
    const medir = () => setDisponivel(el.clientHeight);
    medir();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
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
  const tudoAberto = !transbordou && disponivel !== null && cabeTudoAberto(grupos, disponivel);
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
  const divisa = indiceDaDivisa(grupos);

  return (
    <div ref={listaRef} data-testid="menu-bko-lista" className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto px-1">
      {grupos.map((g, i) => {
        if (g.bloqueado) return <EntradaBloqueada key={g.id} grupo={g} densidade={densidade} />;
        const estaAberto = tudoAberto || aberto === g.id;
        const comPainel = !estaAberto && painel?.grupo === g.id;
        const titulo = (e: { currentTarget: HTMLElement }) => e.currentTarget.querySelector<HTMLElement>('[data-menu-titulo]');
        return (
          <div
            key={g.id}
            data-menu-grupo={g.id}
            // T-0214: divisa de 1 px antes do bloco de administração, 8 px acima e abaixo (gap de 2 + margem de 15 = `ESPACO_DA_DIVISA`)
            {...(i === divisa ? { 'data-divisa': '' } : {})}
            className={cx(
              'flex shrink-0 flex-col',
              i === divisa && "relative mt-[15px] before:absolute before:inset-x-1 before:-top-[9px] before:h-px before:bg-nav-active before:content-['']",
            )}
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
              if (comPainel && !e.currentTarget.contains(e.relatedTarget as Node | null)) setPainel(null);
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
                className={cx('flex w-full shrink-0 items-center justify-between rounded-lg px-2.5 text-left transition-colors hover:bg-nav-active', alturaTitulo(densidade), TITULO_GRUPO, FOCO, comPainel && 'bg-nav-active')}
              >
                {g.titulo}
                <IconChevronRight size={14} strokeWidth={2.2} className={cx('shrink-0 transition-transform', estaAberto && 'rotate-90')} />
              </button>
            )}
            {estaAberto && (
              <div id={`menu-grupo-${g.id}`} className="flex flex-col">
                {g.itens.map((item) => (
                  <NavLink key={item.href} item={item} active={item.href === ativo} densidade={densidade} />
                ))}
              </div>
            )}
            {comPainel && (
              <div
                aria-label={g.titulo}
                role="group"
                style={{ top: painel.top, left: painel.left }}
                className="fixed z-50 flex w-[250px] flex-col rounded-[10px] border border-nav-active bg-ink px-1.5 py-2 shadow-[0_8px_24px_rgba(22,32,42,0.35)]"
              >
                {g.itens.map((item) => (
                  <NavLink key={item.href} item={item} active={item.href === ativo} recuo={false} onNavegar={fecharPainel} />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Âncora do endereço (`#...`) para o redirecionamento de `/parametros/acesso#usuarios-e-modulos` (T-0214). */
function assinarHash(aviso: () => void) {
  window.addEventListener('hashchange', aviso);
  return () => window.removeEventListener('hashchange', aviso);
}

/** Tela estreita: seletor do grupo e a faixa lateral só com os itens dele (padrão: o grupo da tela atual; §M3 item 5). */
export function MenuEstreito({ grupos, ativo }: { grupos: GrupoMenuBko[]; ativo: string | null }) {
  const grupoAtual = grupoDaTela(grupos, ativo);
  const [escolhido, setEscolhido] = useState<string | null>(grupoAtual);
  const [grupoVisto, setGrupoVisto] = useState<string | null>(grupoAtual);
  if (grupoVisto !== grupoAtual) {
    setGrupoVisto(grupoAtual);
    setEscolhido(grupoAtual);
  }
  const grupo = grupos.find((g) => g.id === escolhido) ?? grupos[0];
  const divisa = indiceDaDivisa(grupos);
  if (!grupo) return null;
  return (
    <div className="flex items-center gap-2">
      <select
        aria-label="Grupo do menu"
        value={grupo.id}
        onChange={(e) => setEscolhido(e.target.value)}
        className={cx('h-9 max-w-[45%] shrink-0 rounded-lg border border-nav-active bg-ink px-2', TITULO_GRUPO, FOCO)}
      >
        {grupos.flatMap((g, i) => [
          // T-0214: divisa entre os blocos na lista de grupos (`<hr>` no `<select>`)
          ...(i === divisa ? [<hr key="divisa" data-testid="menu-bko-divisa-estreita" className="border-line" />] : []),
          <option key={g.id} value={g.id}>
            {g.titulo}
          </option>,
        ])}
      </select>
      <div className="-mr-4 flex min-w-0 flex-1 gap-1 overflow-x-auto pr-4 pb-1">
        {grupo.bloqueado ? (
          <span aria-disabled="true" className="flex h-9 shrink-0 items-center gap-1.5 px-3 text-[13px] whitespace-nowrap text-disabled">
            <IconLock size={14} strokeWidth={2.2} className="shrink-0" aria-hidden />
            {TEXTO_SEM_LICENCA}
          </span>
        ) : (
          grupo.itens.map((i) => <NavLink key={i.href} item={i} active={i.href === ativo} variante="compact" />)
        )}
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const session = useSessao();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const me = useMe();
  const perfil = session.user?.perfil ?? null;
  const modulos = useModulosEfetivos(perfil);
  const contratados = useModulosContratados(perfil);
  // item 15: a logo do cliente no lugar da do Macuxi (chave ligada no portal e a logo da empresa)
  const logoCliente = useUrlDoBlob(useLogoQueSubstituiAMarca(perfil));

  // T-0117 (G2): só `anonymous` (401/423 ou sem usuário) vai ao login; `sem_conexao` fica na aba com o aviso
  const estadoSessao = estadoDaSessao(session.status);
  useEffect(() => {
    if (estadoSessao === 'ir_ao_login') router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [estadoSessao, router, pathname]);
  // T-0209 (ADR 0078 D4): quem já estava dentro continua; só a chave antiga do código da empresa sai do navegador
  useEffect(() => esquecerCodigoDaEmpresa(), []);
  // T-0211: o Entrar deixa o e-mail preenchido quando a sessão acaba por inatividade ou no teto (só na memória da aba)
  const emailDaSessao = session.user?.email;
  useEffect(() => lembrarEmailDaSessao(emailDaSessao), [emailDaSessao]);

  // menu: só o Core enquanto `/v1/me/modulos` carrega; o miolo (páginas, que decidem 404) espera os efetivos (D-B30)
  // ADR 0060: menu novo (Parâmetros, grupos de módulo, vitrine) ligado com a rota `/parametros`; `modulosContratados` só
  // quando a API manda (ausente: nada aparece desativado)
  const visao = useMemo(
    () => SHELL_WEB.montar({ perfil, modulosAtivos: modulos.data ?? ['core'], menuParametros: true, ...(contratados ? { modulosContratados: contratados } : {}) }),
    [perfil, modulos.data, contratados],
  );
  const secoes = useMemo(() => secoesParametros(visao), [visao]);
  // ADR 0060: endereço antigo que virou painel de Parâmetros (`/perfis` → `/parametros/acesso#core-perfis`), com os efetivos
  // já carregados e a query preservada; as rotas `/parametros/...` são da página Parâmetros (não vão ao SDK). T-0214: depois,
  // os endereços que viraram Empresa ou Parâmetros › Carteira, só com a tela nova no shell (`destinoDeEnderecoAntigo`)
  const existe = useMemo(() => existeNoShell(visao, secoes), [visao, secoes]);
  const hash = useSyncExternalStore(assinarHash, () => window.location.hash, () => '');
  const destinoAntigo = modulos.data ? destinoDeEnderecoAntigo(pathname, hash, visao, existe) : null;
  useEffect(() => {
    if (destinoAntigo) router.replace(destinoComBusca(destinoAntigo, window.location.search));
  }, [destinoAntigo, router]);
  const usuario = session.user;
  // D-PAR-04: os parâmetros do tenant (`useParametros` das páginas) saem da mesma consulta `qk.modulos` (RD-0700)
  const parametros = useParametrosDosModulos(perfil);
  // RD-0700 e RD-1325: a logo do PDF sai do cache de `/v1/me/modulos` (a mesma consulta do menu) e da logo, sem nova chamada
  const ambiente = useMemo(
    () =>
      criarAmbienteWeb(
        () => (usuario ? { id: usuario.id, nome: usuario.name, perfil: usuario.perfil } : null),
        async () => {
          const logo = perfil ? (await qc.fetchQuery(consultaMeusModulos(perfil))).logo : null;
          return logo ? qc.fetchQuery(consultaLogoDaEmpresa(logo.sha256)) : null;
        },
        parametros,
      ),
    [usuario, perfil, qc, parametros],
  );

  const telaLarga = useTelaLarga();
  const sair = () => {
    void encerrarSessao();
    qc.clear();
    router.replace('/login');
  };

  // RN-CORE-33: perfil sem backoffice durante o uso (403 PERFIL_SEM_BKO): sai e mostra o motivo no Entrar
  useEffect(
    () =>
      aoPerfilSemBko(() => {
        guardarAvisoDoLogin(mensagemSemBko(perfil));
        void encerrarSessao();
        qc.clear();
        router.replace('/login');
      }),
    [perfil, qc, router],
  );

  // T-0176: 403 USUARIO_SEM_FILIAL numa página (o dos módulos efetivos o shell lê direto da consulta)
  const [semFilialNaPagina, setSemFilialNaPagina] = useState(false);
  useEffect(() => aoSemFilial(() => setSemFilialNaPagina(true)), []);
  // T-0176 (spec §5, 16e): filial salva = some a tela, os módulos efetivos são relidos e o BKO entra no Início, com o menu
  const filialSalva = useCallback(() => {
    setSemFilialNaPagina(false);
    qc.removeQueries({ queryKey: CHAVE_MINHA_FILIAL });
    void qc.resetQueries({ queryKey: qk.modulos });
    router.replace(INICIO_DO_BKO);
  }, [qc, router]);

  if (session.status === 'sem_conexao') return <SessaoSemConexao aviso={session.aviso} onTentar={() => void tentarRestaurarSessao()} />;
  if (session.status !== 'authenticated') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ground">
        <LoadingBlock label={estadoSessao === 'ir_ao_login' ? 'Indo para o login…' : 'Carregando…'} />
      </div>
    );
  }

  // API real: empresa do login (Core); demonstração: `GET /me` do mock-api
  const company = MODO_API === 'demo' ? (me.data?.tenant.name ?? '') : (session.user?.empresa ?? '');
  const user = session.user;
  const grupos = montarGruposMenu({
    navegacao: visao.navegacao,
    mais: visao.extensoes<ItemMenu>('menu.itens').map((i) => i.payload),
    plataforma: entraEm('bko', perfil),
    parametros: secoes,
    existe,
  });
  const ativo = hrefAtivo(pathname, hrefsNavegaveis(grupos));
  const conteudo = estadoDoConteudo({
    erroMe: MODO_API === 'demo' && me.isError,
    perfilUsaWeb: entraEm('bko', perfil),
    modulos,
    semFilial: semFilialNaPagina || ehUsuarioSemFilial(modulos.error),
  });

  // T-0176 (spec §5): sem filial de cadastro, o BKO abre só a "Escolha a sua filial" (moldura do login, sem menu)
  if (conteudo === 'sem_filial') {
    return (
      <>
        <VigiaDeSessao porta={PORTA_DA_SESSAO_BKO} />
        <EscolherFilial onSalvo={filialSalva} onSair={sair} />
      </>
    );
  }

  // R-20261124-083005/083110/083356: nome, perfil e cargo só no menu do usuário, no canto superior direito
  const menuUsuario = user ? (
    <MenuUsuario identidade={identidadeDoBko(user, company || null)} onSair={sair} trocarSenha={trocaDeSenhaDoBko(user)} tom={telaLarga ? 'claro' : 'escuro'} className="shrink-0" />
  ) : null;

  return (
    // T-0213: `--menu-lateral-largura` (app/globals.css) é a largura do menu e o início do rodapé fixo das páginas de cadastro
    <div className="flex min-h-screen flex-col bg-ground md:flex-row md:[--menu-lateral-largura:240px]">
      {/* T-0211 (ADR 0079): aviso "Sua sessão vai expirar" e os ouvintes de uso da área logada */}
      <VigiaDeSessao porta={PORTA_DA_SESSAO_BKO} />
      {/* menu lateral (desktop): a lista ocupa o espaço entre a marca e o rodapé; o menu em si não rola */}
      <nav aria-label="Menu do backoffice" data-testid="menu-bko" className="sticky top-0 hidden h-screen w-(--menu-lateral-largura) shrink-0 flex-col bg-ink px-3 pt-3.5 pb-3 text-white md:flex">
        <div className="shrink-0 px-2 pb-3">
          <Brand company={company} logoCliente={logoCliente} />
        </div>
        <MenuLateral grupos={grupos} ativo={ativo} />
      </nav>

      {/* menu no topo (tela estreita) */}
      <nav aria-label="Menu do backoffice" className="flex flex-col gap-3 bg-ink px-4 pt-4 pb-3 text-white md:hidden">
        <div className="flex items-start justify-between gap-3">
          <Brand company={company} logoCliente={logoCliente} />
          {!telaLarga && menuUsuario}
        </div>
        <MenuEstreito grupos={grupos} ativo={ativo} />
      </nav>

      {/* T-0213: com o rodapé fixo da página (`RodapeFixo` do kit), a reserva dele no fim do conteúdo é o respiro de baixo */}
      <main className="flex min-w-0 flex-1 flex-col gap-5 px-4 pt-5 pb-10 has-[footer.fixed]:pb-0 md:px-8 md:pt-4">
        {/* barra do topo (tela larga): o menu do usuário no canto superior direito, em todas as páginas do BKO */}
        {telaLarga && <div className="-mb-2 flex justify-end">{menuUsuario}</div>}
        {conteudo === 'erro_me' ? (
          <ErrorBlock message={errorMessage(me.error)} onRetry={() => void me.refetch()} />
        ) : conteudo === 'perfil_fora_do_bko' ? (
          <SemBko perfil={perfil} />
        ) : conteudo === 'erro_modulos' ? (
          <ErrorBlock message={errorMessage(modulos.error)} onRetry={() => void modulos.refetch()} />
        ) : conteudo === 'carregando_modulos' || destinoAntigo ? (
          <div data-testid="shell-carregando-modulos">
            <LoadingBlock label="Carregando…" />
          </div>
        ) : (
          <ShellProvider visao={visao as VisaoShell<unknown>} ambiente={ambiente}>
            {children}
          </ShellProvider>
        )}
      </main>
    </div>
  );
}

/**
 * "Trocar a senha" do BKO (só na API real; a demonstração não tem a rota): vai o e-mail da sessão (T-0209: a empresa vem do
 * usuário) e a sessão nova substitui a atual (a troca revoga as antigas).
 */
function trocaDeSenhaDoBko(u: UsuarioSessao): TrocaDeSenhaNoMenu | undefined {
  if (MODO_API !== 'v1') return undefined;
  return {
    enviar: async (p: PedidoDeTroca) => {
      const corpo = TrocarSenhaRequestSchema.parse({ email: u.email, senha_atual: p.senha_atual, senha_nova: p.senha_nova, app: 'web' });
      salvarSessaoReal(await pedirTrocaDeSenha(corpo, { semToken: true }));
      return true;
    },
  };
}

/** Sessão de um perfil sem backoffice (ex.: aberta antes da RN-CORE-33): encerra e volta ao Entrar com o aviso do SDK. */
function SemBko({ perfil }: { perfil: Perfil | null }) {
  const router = useRouter();
  const qc = useQueryClient();
  useEffect(() => {
    guardarAvisoDoLogin(mensagemSemBko(perfil));
    void encerrarSessao();
    qc.clear();
    router.replace('/login');
  }, [perfil, qc, router]);
  return (
    <div data-testid="shell-sem-bko">
      <LoadingBlock label="Indo para o login…" />
    </div>
  );
}
