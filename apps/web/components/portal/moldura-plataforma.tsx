'use client';

/**
 * Shell do portal Plataforma (T-0234, paridade 100% com CascaBko e Macuxi ERP):
 * - Cabeçalho fixo Azul noite (64 px, `CabecalhoBko`) com logo Macuxi, data/hora em Manaus, menu móvel e `MenuUsuario`
 *   com `soPerfil` (Avatar + Nome + Papel integrados na faixa azul, nunca em pílula grafite solta no conteúdo).
 * - Menu lateral escuro (`bg-ink`, 240 px, sticky abaixo da faixa azul) com o `SeletorEmpresa` clicável no topo e os grupos
 *   `Empresa` e `Plataforma` em ordem alfabética (no celular, gaveta `GavetaMenuMovel`).
 * - `<main>` sobre o fundo Pérola (`bg-ground`) com `TrilhaBko` no topo do conteúdo e `has-[footer]:pb-0` para o `RodapeFixo`
 *   ficar rente acima do rodapé legal azul escuro (`RodapeLegalDasPaginas`).
 */
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useId, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cx } from '@macuxi/ui/web';

import { CabecalhoBko } from '@/components/cabecalho-bko';
import { RodapeLegalDasPaginas } from '@/components/legal/rodape-legal-paginas';
import { BotaoMenuMovel, GavetaMenuMovel, MarcaMenuMovel } from '@/components/menu-movel';
import { MenuUsuario, type TrocaDeSenhaNoMenu } from '@/components/menu-usuario';
import { TrilhaBko } from '@/components/trilha-bko';
import { identidadeDoPortal } from '@/lib/menu-usuario';
import { ENTRADA_DO_PORTAL } from '@/lib/portal';
import { sairDoPortal, sessaoAtivaPortal } from '@/lib/portal-api';
import { ehMasterNaSessao } from '@/lib/portal-perfis';
import {
  ITEM_MENU_INICIO,
  navegacaoDaSessaoPortal,
  type GrupoMenuPlataforma,
  type ItemMenuPlataforma,
} from '@/lib/portal-plataforma';
import { ehTimeMacuxi } from '@/lib/portal-sessao';
import { erroDaTrocaNoPortal, podeTrocarSenhaNoPortal, trocarSenhaNoPortal } from '@/lib/portal-senha';
import { podeVerUsuariosPlataforma } from '@/lib/portal-usuarios';

import { AvisoModoFalso, GuardaPortal, useSessaoPortal } from './base';
import { SeletorEmpresa } from './seletor-empresa';

const FOCO = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white';
const TITULO_GRUPO = 'text-[12px] font-semibold tracking-[0.07em] uppercase text-nav-grupo';

function ItemDoMenu({
  item,
  ativo,
  gaveta = false,
  recuo = true,
}: {
  item: ItemMenuPlataforma;
  ativo: boolean;
  gaveta?: boolean;
  recuo?: boolean;
}) {
  return (
    <Link
      href={item.href}
      data-testid={item.testId}
      aria-current={ativo ? 'page' : undefined}
      className={cx(
        'relative flex shrink-0 items-center rounded-lg no-underline transition-colors',
        FOCO,
        gaveta
          ? `min-h-11 py-2 pr-3 ${recuo ? 'pl-5' : 'pl-2.5'} text-[15px] leading-5`
          : `min-h-8 py-1.5 pr-2.5 ${recuo ? 'pl-5' : 'pl-2.5'} text-[15px] leading-5`,
        ativo
          ? 'bg-nav-active font-semibold text-white'
          : 'text-nav-text hover:bg-nav-active hover:text-white',
        ativo &&
          "before:absolute before:top-2 before:bottom-2 before:left-2 before:w-[3px] before:rounded-sm before:bg-nav-grupo before:content-['']",
      )}
    >
      {item.rotulo}
    </Link>
  );
}

function MenuLateral({
  ativo,
  menu,
  gaveta = false,
}: {
  ativo: string | null;
  menu: readonly GrupoMenuPlataforma[];
  gaveta?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <ItemDoMenu item={ITEM_MENU_INICIO} ativo={ITEM_MENU_INICIO.href === ativo} gaveta={gaveta} recuo={false} />
      {menu.map((g) => (
        <div key={g.id} className="flex flex-col" role="group" aria-labelledby={`portal-grupo-${g.id}${gaveta ? '-gaveta' : ''}`}>
          <span
            id={`portal-grupo-${g.id}${gaveta ? '-gaveta' : ''}`}
            data-testid={gaveta ? undefined : `portal.grupo-${g.id}`}
            className={cx('flex h-[30px] items-center px-2.5', TITULO_GRUPO)}
          >
            {g.titulo}
          </span>
          {g.itens.map((i) => (
            <ItemDoMenu key={i.href} item={i} ativo={i.href === ativo} gaveta={gaveta} />
          ))}
        </div>
      ))}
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
      soPerfil
      className="shrink-0"
    />
  );
}

/** Moldura das páginas do portal Plataforma (T-0234: casca única em paridade com BKO e Macuxi ERP). */
export function MolduraPlataforma({
  children,
  titulo,
}: {
  children: ReactNode;
  titulo?: ReactNode;
}) {
  return (
    <GuardaPortal>
      <Shell titulo={titulo}>
        {children}
      </Shell>
    </GuardaPortal>
  );
}

function Shell({
  children,
  titulo,
}: {
  children: ReactNode;
  titulo?: ReactNode;
}) {
  const caminho = usePathname();
  const [aberta, setAberta] = useState(false);
  const idGaveta = useId();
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
  const podeVerUsuarios = podeVerUsuariosPlataforma(sessaoAtiva.data);
  const { ativo, trilha, menu, inicio, exibeSeletor } = navegacaoDaSessaoPortal(
    sessao,
    caminho,
    ehMaster,
    podeVerUsuarios,
  );

  return (
    <div className="flex min-h-screen w-full max-w-full flex-col overflow-x-clip bg-ground [--faixa-rodape-altura:58px] max-sm:[--faixa-rodape-altura:80px] md:[--menu-lateral-largura:240px]">
      <AvisoModoFalso />
      <div className="flex min-w-0 flex-1 flex-col md:flex-row">
        <CabecalhoBko
          empresa="Plataforma"
          inicio={inicio}
          fuso="America/Manaus"
          menuUsuario={menuUsuario}
          acaoMenu={<BotaoMenuMovel aberto={aberta} idGaveta={idGaveta} aoAbrir={() => setAberta(true)} />}
          marcaEstreita={<MarcaMenuMovel local="cabecalho" empresa="Plataforma" inicio={inicio} />}
          selo={
            <span
              data-testid="portal.selo-plataforma"
              className="inline-flex shrink-0 items-center rounded-[10px] border border-[var(--mx-cor-azul-claro)] bg-transparent px-[7px] py-[1px] text-[12px] leading-4 font-semibold text-white"
            >
              Plataforma
            </span>
          }
        />

        {!aberta && (
          <div className="relative z-30 hidden w-(--menu-lateral-largura) shrink-0 bg-ink pt-16 md:block">
            <nav
              aria-label="Menu do portal"
              data-testid="portal.menu"
              className="sticky top-16 z-30 flex max-h-[calc(100vh-4rem-var(--faixa-rodape-altura,0px))] flex-col gap-3 overflow-y-auto px-3 pt-3.5 pb-3 text-white"
            >
              {exibeSeletor && <SeletorEmpresa />}
              <MenuLateral ativo={ativo} menu={menu} />
            </nav>
          </div>
        )}

        <GavetaMenuMovel
          aberta={aberta}
          idGaveta={idGaveta}
          aoFechar={() => setAberta(false)}
          empresa=""
          inicio={inicio}
        >
          <nav aria-label="Menu do portal" data-testid="portal.menu-estreito" className="flex flex-col gap-3 px-3 py-3 text-white">
            {exibeSeletor && <SeletorEmpresa />}
            <MenuLateral ativo={ativo} menu={menu} gaveta />
          </nav>
        </GavetaMenuMovel>

        <main className="mt-16 flex w-full max-w-full min-w-0 flex-1 flex-col gap-5 overflow-x-clip px-4 pt-5 pb-10 has-[footer]:pb-0 md:px-8 md:pt-6">
          <TrilhaBko niveis={trilha} />
          {titulo}
          {children}
        </main>
      </div>
      <RodapeLegalDasPaginas comBaixarApp />
    </div>
  );
}
