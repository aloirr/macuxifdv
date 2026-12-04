'use client';

/**
 * Shell do portal Plataforma (T-0214; spec docs/design/T-0214/README.md §1 e §7; desenho §8.3): o `/config` é só do time Macuxi e
 * ganha o mesmo shell visual do BKO. A partir de 768 px, menu lateral grafite de 240 px com a logo, o seletor de empresa a 18 px
 * dela e dois grupos sem divisa, sempre abertos (seis itens cabem): Empresa (Dados cadastrais · Licenças · Integração, da empresa
 * do seletor) e Plataforma (Empresas · Diagnósticos · Frases da carga). O menu do usuário fica no canto superior direito.
 * Abaixo de 768 px, o topo do BKO: logo, seletor (até 180 px) e o menu do usuário; embaixo, o "Grupo" e os itens dele em chips
 * que rolam de lado. A guarda de sessão é a de sempre (`GuardaPortal`).
 * O admin do cliente só fica aqui enquanto a página dele não existe no BKO (`ClienteVaiAoBko`): vê só o grupo Empresa, da empresa
 * da sessão, sem o seletor (`menuDaSessao`).
 */
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cx } from '@macuxi/ui/web';

import { MenuUsuario, type TrocaDeSenhaNoMenu } from '@/components/menu-usuario';
import { PROPORCAO_LOGO_HORIZONTAL, SRC_LOGO_NEGATIVO_GRAFITE } from '@/lib/logo-marca';
import { identidadeDoPortal } from '@/lib/menu-usuario';
import { ENTRADA_DO_PORTAL } from '@/lib/portal';
import { sairDoPortal, sessaoAtivaPortal } from '@/lib/portal-api';
import { ehMasterNaSessao } from '@/lib/portal-perfis';
import {
  grupoDaPlataforma,
  navegacaoDaSessaoPortal,
  type GrupoMenuPlataforma,
  type ItemMenuPlataforma,
} from '@/lib/portal-plataforma';
import { ehTimeMacuxi } from '@/lib/portal-sessao';
import { erroDaTrocaNoPortal, podeTrocarSenhaNoPortal, trocarSenhaNoPortal } from '@/lib/portal-senha';

import { AvisoModoFalso, GuardaPortal, useSessaoPortal } from './base';
import { SeletorEmpresa } from './seletor-empresa';

const ALTURA_LOGO = 28;
const LARGURA_LOGO = Math.round(ALTURA_LOGO * PROPORCAO_LOGO_HORIZONTAL);
const FOCO = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white';
/** Tela larga (≥ 768 px, o `md` do Tailwind): menu lateral; abaixo disso, o topo grafite. Um menu só no DOM; o servidor e o
 * 1º quadro supõem a tela larga (o `useTelaLarga` saiu do menu do usuário com o cabeçalho do BKO, T-0216). */
const CONSULTA_TELA_LARGA = '(min-width: 768px)';
function assinarLargura(ouvinte: () => void): () => void {
  const m = window.matchMedia(CONSULTA_TELA_LARGA);
  m.addEventListener('change', ouvinte);
  return () => m.removeEventListener('change', ouvinte);
}
function useTelaLarga(): boolean {
  return useSyncExternalStore(
    assinarLargura,
    () => window.matchMedia(CONSULTA_TELA_LARGA).matches,
    () => true,
  );
}
const TITULO_GRUPO = 'text-[12px] font-semibold tracking-[0.07em] uppercase text-nav-grupo';

function Logo({ href }: { href: string }) {
  return (
    <Link
      href={href}
      data-testid="portal.marca"
      className={cx('inline-flex shrink-0 rounded-md', FOCO)}
    >
      <img
        src={SRC_LOGO_NEGATIVO_GRAFITE}
        alt="Macuxi Força de Vendas"
        width={LARGURA_LOGO}
        height={ALTURA_LOGO}
        className="block h-7 w-auto"
      />
    </Link>
  );
}

/** Item do menu: 32 px no lateral (barra de 3 px em Sol claro na tela atual, como o BKO); chip de 44 px na tela estreita. */
function ItemDoMenu({
  item,
  ativo,
  chip = false,
}: {
  item: ItemMenuPlataforma;
  ativo: boolean;
  chip?: boolean;
}) {
  return (
    <Link
      href={item.href}
      data-testid={item.testId}
      aria-current={ativo ? 'page' : undefined}
      className={cx(
        'flex shrink-0 items-center rounded-lg no-underline transition-colors',
        FOCO,
        chip
          ? 'h-11 px-3 text-[13px] whitespace-nowrap'
          : 'relative min-h-8 py-1.5 pr-2.5 pl-5 text-[15px] leading-5',
        ativo
          ? 'bg-nav-active font-semibold text-white'
          : 'text-nav-text hover:bg-nav-active hover:text-white',
        ativo &&
          !chip &&
          "before:absolute before:top-2 before:bottom-2 before:left-2 before:w-[3px] before:rounded-sm before:bg-nav-grupo before:content-['']",
      )}
    >
      {item.rotulo}
    </Link>
  );
}

function MenuLateral({ ativo, menu }: { ativo: string | null; menu: readonly GrupoMenuPlataforma[] }) {
  return (
    <div className="flex flex-col gap-0.5">
      {menu.map((g) => (
        <div key={g.id} className="flex flex-col" role="group" aria-labelledby={`portal-grupo-${g.id}`}>
          <span
            id={`portal-grupo-${g.id}`}
            data-testid={`portal.grupo-${g.id}`}
            className={cx('flex h-[30px] items-center px-2.5', TITULO_GRUPO)}
          >
            {g.titulo}
          </span>
          {g.itens.map((i) => (
            <ItemDoMenu key={i.href} item={i} ativo={i.href === ativo} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Tela estreita: o grupo (o da tela atual, de saída) e os itens dele em chips. */
function MenuEstreito({ ativo, menu }: { ativo: string | null; menu: readonly GrupoMenuPlataforma[] }) {
  const atual = grupoDaPlataforma(ativo);
  const [escolhido, setEscolhido] = useState(atual);
  const [visto, setVisto] = useState(atual);
  if (visto !== atual) {
    setVisto(atual);
    setEscolhido(atual);
  }
  const grupo = menu.find((g) => g.id === escolhido) ?? menu[0];
  if (!grupo) return null;
  return (
    <div className="flex items-center gap-2">
      <select
        aria-label="Grupo do menu"
        data-testid="portal.grupo-estreito"
        value={grupo.id}
        onChange={(e) => setEscolhido(e.target.value as typeof escolhido)}
        className={cx(
          'h-11 max-w-[45%] shrink-0 rounded-lg border border-nav-active bg-ink px-2',
          TITULO_GRUPO,
          FOCO,
        )}
      >
        {menu.map((g) => (
          <option key={g.id} value={g.id}>
            {g.titulo}
          </option>
        ))}
      </select>
      <div className="-mr-4 flex min-w-0 flex-1 gap-1 overflow-x-auto pr-4 pb-1">
        {grupo.itens.map((i) => (
          <ItemDoMenu key={i.href} item={i} ativo={i.href === ativo} chip />
        ))}
      </div>
    </div>
  );
}

function useMenuDoUsuario() {
  const sessao = useSessaoPortal();
  const router = useRouter();
  if (!sessao) return null;
  const irParaEntrada = () => router.replace(ENTRADA_DO_PORTAL);
  const sair = () => {
    void sairDoPortal().then(irParaEntrada);
  };
  // ADR 0075: a troca derruba a sessão e a pessoa vai à entrada com o aviso
  const trocarSenha: TrocaDeSenhaNoMenu | undefined = podeTrocarSenhaNoPortal(sessao)
    ? {
        enviar: async (p) => {
          await trocarSenhaNoPortal(p);
          irParaEntrada();
          return false;
        },
        erro: erroDaTrocaNoPortal,
      }
    : undefined;
  return (
    <MenuUsuario
      identidade={identidadeDoPortal(sessao)}
      onSair={sair}
      trocarSenha={trocarSenha}
      className="shrink-0"
    />
  );
}

/** Moldura das páginas do portal Plataforma (as mesmas props da moldura antiga: título e o "← voltar" opcional). */
export function MolduraPlataforma({
  children,
  titulo,
  voltar,
}: {
  children: ReactNode;
  titulo?: ReactNode;
  voltar?: { href: string; rotulo: string };
}) {
  return (
    <GuardaPortal>
      <Shell titulo={titulo} voltar={voltar}>
        {children}
      </Shell>
    </GuardaPortal>
  );
}

function Shell({
  children,
  titulo,
  voltar,
}: {
  children: ReactNode;
  titulo?: ReactNode;
  voltar?: { href: string; rotulo: string };
}) {
  const caminho = usePathname();
  const telaLarga = useTelaLarga();
  const menuUsuario = useMenuDoUsuario();
  const sessao = useSessaoPortal();
  const timeMacuxi = ehTimeMacuxi(sessao);
  const sessaoAtiva = useQuery({
    queryKey: ['portal', 'sessao-ativa', sessao?.tipo ?? '', sessao?.usuario?.nome ?? ''],
    queryFn: sessaoAtivaPortal,
    enabled: timeMacuxi,
    retry: false,
    staleTime: 60_000,
  });
  const ehMaster = ehMasterNaSessao(sessaoAtiva.data);
  const { ativo, menu, inicio, exibeSeletor } = navegacaoDaSessaoPortal(sessao, caminho, ehMaster);
  return (
    <div className="flex min-h-screen flex-col bg-ground">
      <AvisoModoFalso />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* um menu só no DOM (testIDs únicos): o lateral na tela larga, o do topo na estreita */}
        {telaLarga ? (
          <nav
            aria-label="Menu do portal"
            data-testid="portal.menu"
            className="sticky top-0 flex h-screen w-[240px] shrink-0 flex-col bg-ink px-3 pt-3.5 pb-3 text-white"
          >
            <div className="flex shrink-0 flex-col items-start gap-[18px] px-2 pb-3">
              <Logo href={inicio} />
              {exibeSeletor && <SeletorEmpresa />}
            </div>
            <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
              <MenuLateral ativo={ativo} menu={menu} />
            </div>
          </nav>
        ) : (
          <nav
            aria-label="Menu do portal"
            data-testid="portal.menu-estreito"
            className="flex flex-col gap-3 bg-ink px-4 pt-4 pb-3 text-white"
          >
            <div className="flex items-center gap-4">
              <Logo href={inicio} />
              {exibeSeletor && <SeletorEmpresa estreito />}
              <div className="ml-auto">{menuUsuario}</div>
            </div>
            <MenuEstreito ativo={ativo} menu={menu} />
          </nav>
        )}

        <main className="flex min-w-0 flex-1 flex-col gap-5 px-4 pt-5 pb-10 md:px-8 md:pt-4">
          {/* o menu do usuário é sempre grafite (T-0216): na tela larga, sobre um fundo grafite no canto superior direito */}
          {telaLarga && menuUsuario && (
            <div className="-mb-2 flex justify-end">
              <div className="rounded-xl bg-ink">{menuUsuario}</div>
            </div>
          )}
          {voltar && (
            <Link
              href={voltar.href}
              data-testid="portal.voltar"
              className="text-[13px] font-semibold text-accent-ink no-underline hover:underline"
            >
              ← {voltar.rotulo}
            </Link>
          )}
          {titulo}
          {children}
        </main>
      </div>
    </div>
  );
}
