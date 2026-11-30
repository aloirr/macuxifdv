'use client';

/**
 * T-0214 (desenho §8.3; spec §3): o `/config` é do time Macuxi. O admin do cliente (sessão do portal `admin_cliente`) em
 * qualquer `/config/**`, inclusive logo depois do login na entrada, sai do portal (a sessão do portal é encerrada) e vai ao BKO
 * no destino equivalente (`destinoDoClienteNoBko`), só quando a página de destino existe no registro de páginas do BKO
 * (`clienteVaiAoBko`; o registro é carregado sob demanda, só para ele). Sem a página, ele fica no portal, no grupo Empresa da
 * empresa dele. Sem sessão do BKO, o BKO pede o login e volta. Fica no layout do portal: vale para todas as páginas.
 */
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LoadingBlock } from '@macuxi/ui/web';

import { sairDoPortal } from '@/lib/portal-api';
import { clienteVaiAoBko, enderecoDoBko } from '@/lib/portal-plataforma';
import { apagarRetornoPortal, lerRetornoPortal } from '@/lib/portal-sessao';

import { useSessaoPortal } from './base';

export function ClienteVaiAoBko({ children }: { children: ReactNode }) {
  const sessao = useSessaoPortal();
  const caminho = usePathname();
  const cliente = sessao?.tipo === 'admin_cliente';
  // o caminho em que o admin do cliente fica no portal (já decidido) e a ida ao BKO em curso
  const [fica, setFica] = useState<string | null>(null);
  const [indo, setIndo] = useState(false);
  // a página de onde a guarda mandou para a entrada: lida antes do login, porque a entrada a apaga ao entrar
  const retorno = useRef<string | null>(null);
  useEffect(() => {
    if (!cliente) retorno.current = lerRetornoPortal()?.caminho ?? null;
  });

  useEffect(() => {
    if (!cliente || indo || fica === caminho) return;
    let vivo = true;
    void import('@/lib/portal-paginas-bko').then(({ paginaDoBkoExiste }) => {
      if (!vivo) return;
      const l = window.location;
      const destino = clienteVaiAoBko(l.pathname, l.hash, lerRetornoPortal()?.caminho ?? retorno.current, paginaDoBkoExiste);
      if (!destino) {
        setFica(caminho);
        return;
      }
      setIndo(true);
      apagarRetornoPortal();
      void sairDoPortal().then(() => l.replace(enderecoDoBko(destino, l)));
    });
    return () => {
      vivo = false;
    };
  }, [cliente, indo, fica, caminho]);

  if (indo) return <Abrindo rotulo="Abrindo o Backoffice…" />;
  // decidindo: a página fica montada e escondida (a entrada segue o login dela); o mesmo invólucro sempre, sem remontar
  const decidindo = cliente && fica !== caminho;
  return (
    <>
      {decidindo && <Abrindo rotulo="Abrindo…" />}
      <div className={decidindo ? 'hidden' : 'contents'}>{children}</div>
    </>
  );
}

function Abrindo({ rotulo }: { rotulo: string }) {
  return (
    <div data-testid="portal.indo-ao-bko" className="flex min-h-screen items-center justify-center bg-ground">
      <LoadingBlock label={rotulo} />
    </div>
  );
}
