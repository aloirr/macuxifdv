'use client';

/**
 * T-0214 (desenho §8.3; spec §3): o `/config` é só do time Macuxi. O admin do cliente (sessão do portal `admin_cliente`) em
 * qualquer `/config/**`, inclusive logo depois do login na entrada, sai do portal (a sessão do portal é encerrada) e vai ao BKO
 * no destino equivalente (`destinoDoClienteNoBko`). Sem sessão do BKO, o BKO pede o login e volta. Fica no layout do portal:
 * vale para todas as páginas, e as páginas não abrem para o admin do cliente.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LoadingBlock } from '@macuxi/ui/web';

import { sairDoPortal } from '@/lib/portal-api';
import { destinoDoClienteNoBko, enderecoDoBko } from '@/lib/portal-plataforma';
import { apagarRetornoPortal, lerRetornoPortal } from '@/lib/portal-sessao';

import { useSessaoPortal } from './base';

export function ClienteVaiAoBko({ children }: { children: ReactNode }) {
  const sessao = useSessaoPortal();
  const [indo, setIndo] = useState(false);
  const cliente = sessao?.tipo === 'admin_cliente';
  // a página de onde a guarda mandou para a entrada: lida antes do login, porque a entrada a apaga ao entrar
  const retorno = useRef<string | null>(null);
  useEffect(() => {
    if (!cliente) retorno.current = lerRetornoPortal()?.caminho ?? null;
  });

  useEffect(() => {
    if (!cliente || indo) return;
    setIndo(true);
    const l = window.location;
    const destino = destinoDoClienteNoBko(l.pathname, l.hash, lerRetornoPortal()?.caminho ?? retorno.current);
    apagarRetornoPortal();
    void sairDoPortal().then(() => l.replace(enderecoDoBko(destino, l)));
  }, [cliente, indo]);

  if (cliente || indo) {
    return (
      <div
        data-testid="portal.indo-ao-bko"
        className="flex min-h-screen items-center justify-center bg-ground"
      >
        <LoadingBlock label="Abrindo o Backoffice…" />
      </div>
    );
  }
  return <>{children}</>;
}
