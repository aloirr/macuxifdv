'use client';

import { useId, useState, type ReactNode } from 'react';
import type { NivelDaTrilha } from '@/lib/cabecalho-bko';
import type { GrupoMenuBko } from '@/lib/menu-bko';
import { CabecalhoBko } from './cabecalho-bko';
import { RodapeLegalDasPaginas } from './legal/rodape-legal-paginas';
import { MenuLateral, NavLink } from './menu-lateral';
import { BotaoMenuMovel, GavetaMenuMovel, MarcaMenuMovel } from './menu-movel';
import { SeletorEmpresaLateral } from './seletor-empresa-lateral';
import { TrilhaBko } from './trilha-bko';

/** A sessão titular da rota fornece o menu, a identidade e as ações já autorizados. */
export interface FonteDaCasca {
  grupos: GrupoMenuBko[];
  ativo: string | null;
  trilha: readonly NivelDaTrilha[];
  inicio: string;
  empresa: string;
  codigoEmpresa?: string | null;
  logoCliente?: string | null;
  fuso?: string | null;
  sino?: ReactNode;
  menuUsuario: ReactNode;
}

export function CascaBko({ fonte, children }: { fonte: FonteDaCasca; children: ReactNode }) {
  const { grupos, ativo, trilha, inicio, empresa, codigoEmpresa, logoCliente, fuso, sino, menuUsuario } = fonte;
  const [aberta, setAberta] = useState(false);
  const idGaveta = useId();
  const home = { href: inicio, label: 'Início', testId: 'nav-shell-inicio' };
  return (
    // T-0228 / T-0235 / T-0236: o rodapé legal azul escuro é sempre fixo na base da janela; `--faixa-rodape-altura` garante que `RodapeFixo` e o menu fiquem sempre acima dele.
    <div className="flex min-h-screen w-full max-w-full flex-col overflow-x-clip bg-ground [--faixa-rodape-altura:58px] max-sm:[--faixa-rodape-altura:80px] md:[--menu-lateral-largura:240px]">
      <div className="flex min-w-0 flex-1 flex-col md:flex-row">
        {/* T-0216 / T-0230: cabeçalho fixo (64 px) com marca, data/hora, sino e menu do usuário; a trilha fica no topo do `<main>` */}
        <CabecalhoBko empresa={empresa} logoCliente={logoCliente} fuso={fuso} inicio={inicio} sino={sino} menuUsuario={menuUsuario}
          acaoMenu={<BotaoMenuMovel aberto={aberta} idGaveta={idGaveta} aoAbrir={() => setAberta(true)} />}
          marcaEstreita={<MarcaMenuMovel local="cabecalho" empresa={empresa} inicio={inicio} logoCliente={logoCliente} />}
        />
        {!aberta && (
          <div className="relative z-30 hidden w-(--menu-lateral-largura) shrink-0 bg-ink pt-16 md:block">
            <nav aria-label="Menu do backoffice" data-testid="menu-bko" className="sticky top-16 z-30 flex max-h-[calc(100vh-4rem-var(--faixa-rodape-altura,0px))] flex-col overflow-y-auto px-3 pt-3.5 pb-3 text-white">
              <SeletorEmpresaLateral empresa={empresa} codigo={codigoEmpresa} />
              <NavLink item={home} active={ativo === inicio} recuo={false} />
              <MenuLateral grupos={grupos} ativo={ativo} />
            </nav>
          </div>
        )}
        <GavetaMenuMovel aberta={aberta} idGaveta={idGaveta} aoFechar={() => setAberta(false)} empresa={empresa} codigoEmpresa={codigoEmpresa} inicio={inicio} logoCliente={logoCliente}>
          <nav aria-label="Menu do backoffice" data-testid="menu-bko" className="px-3 py-2">
            <NavLink item={home} active={ativo === inicio} recuo={false} gaveta />
            <MenuLateral grupos={grupos} ativo={ativo} gaveta />
          </nav>
        </GavetaMenuMovel>
        {/* T-0228: com `RodapeFixo` sticky no fim do `<main>`, o `pb-10` zera para a barra encostar rente acima do rodapé azul */}
        <main className="mt-16 flex w-full max-w-full min-w-0 flex-1 flex-col gap-5 overflow-x-clip px-4 pt-5 pb-10 has-[footer]:pb-0 md:px-8 md:pt-6">
          <TrilhaBko niveis={trilha} />
          {children}
        </main>
      </div>
      <RodapeLegalDasPaginas comBaixarApp />
    </div>
  );
}
