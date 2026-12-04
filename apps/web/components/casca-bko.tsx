'use client';

import { useId, useState, type ReactNode } from 'react';
import type { NivelDaTrilha } from '@/lib/cabecalho-bko';
import type { GrupoMenuBko } from '@/lib/menu-bko';
import { CabecalhoBko } from './cabecalho-bko';
import { RodapeLegalDasPaginas } from './legal/rodape-legal-paginas';
import { MenuLateral, NavLink } from './menu-lateral';
import { BotaoMenuMovel, GavetaMenuMovel, MarcaMenuMovel } from './menu-movel';

/** A sessão titular da rota fornece o menu, a identidade e as ações já autorizados. */
export interface FonteDaCasca {
  grupos: GrupoMenuBko[];
  ativo: string | null;
  trilha: readonly NivelDaTrilha[];
  inicio: string;
  empresa: string;
  logoCliente?: string | null;
  fuso?: string | null;
  sino?: ReactNode;
  menuUsuario: ReactNode;
}

export function CascaBko({ fonte, children }: { fonte: FonteDaCasca; children: ReactNode }) {
  const { grupos, ativo, trilha, inicio, empresa, logoCliente, fuso, sino, menuUsuario } = fonte;
  const [aberta, setAberta] = useState(false);
  const idGaveta = useId();
  const home = { href: inicio, label: 'Início', testId: 'nav-shell-inicio' };
  return (
    // T-0213: `--menu-lateral-largura` e `--rodape-fixo-altura` (app/globals.css) reservam a barra fixa abaixo do rodapé azul sem sobreposição
    <div className="flex min-h-screen flex-col bg-ground has-[footer.fixed]:pb-(--rodape-fixo-altura) md:[--menu-lateral-largura:240px]">
      <div className="flex flex-1 flex-col md:flex-row">
        {/* T-0216: cabeçalho fixo (64 px) com a marca, a data, a trilha, o sino e o menu do usuário; o menu e o miolo descem 64 px */}
        <CabecalhoBko empresa={empresa} logoCliente={logoCliente} fuso={fuso} inicio={inicio} trilha={trilha} sino={sino} menuUsuario={menuUsuario}
          acaoMenu={<BotaoMenuMovel aberto={aberta} idGaveta={idGaveta} aoAbrir={() => setAberta(true)} />}
          marcaEstreita={<MarcaMenuMovel local="cabecalho" empresa={empresa} inicio={inicio} logoCliente={logoCliente} />}
        />
        {!aberta && (
          <div className="hidden w-(--menu-lateral-largura) shrink-0 bg-ink pt-16 md:block">
            <nav aria-label="Menu do backoffice" data-testid="menu-bko" className="sticky top-16 flex max-h-[calc(100vh-4rem)] flex-col overflow-y-auto px-3 pt-3.5 pb-3 text-white">
              <NavLink item={home} active={ativo === inicio} recuo={false} />
              <MenuLateral grupos={grupos} ativo={ativo} />
            </nav>
          </div>
        )}
        <GavetaMenuMovel aberta={aberta} idGaveta={idGaveta} aoFechar={() => setAberta(false)} empresa={empresa} inicio={inicio} logoCliente={logoCliente}>
          <nav aria-label="Menu do backoffice" data-testid="menu-bko" className="px-3 py-2">
            <NavLink item={home} active={ativo === inicio} recuo={false} gaveta />
            <MenuLateral grupos={grupos} ativo={ativo} gaveta />
          </nav>
        </GavetaMenuMovel>
        {/* T-0213: com o rodapé fixo da página (`RodapeFixo` do kit), a reserva dele no fim do conteúdo é o respiro de baixo */}
        <main className="flex min-w-0 flex-1 flex-col gap-5 px-4 pt-5 pb-10 has-[footer.fixed]:pb-0 mt-16 md:px-8 md:pt-6">
          {children}
        </main>
      </div>
      <RodapeLegalDasPaginas comBaixarApp />
    </div>
  );
}
