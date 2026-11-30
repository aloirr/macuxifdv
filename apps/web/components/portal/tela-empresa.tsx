'use client';

/**
 * Ficha antiga `/config/empresas/<id>` (T-0087; abas Integração, Dados e Empresa). T-0214 (spec docs/design/T-0214/README.md §3):
 * as abas viraram as telas do grupo Empresa do portal Plataforma. O endereço antigo (favorito, link da Nova empresa) escolhe a
 * empresa no seletor e leva à tela equivalente: `#integracao` e `#dados` → Integração; `#empresa` e o resto → Dados cadastrais.
 * O admin do cliente nem chega aqui: o layout do portal o leva ao BKO (`ClienteVaiAoBko`).
 */
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { LoadingBlock } from '@macuxi/ui/web';

import { destinoDaFichaAntiga, guardarEmpresaAtual } from '@/lib/portal-plataforma';

import { GuardaPortal } from './base';

/** Sem sessão, a guarda leva à entrada (e volta para cá depois do login, com o `#`); com sessão, à tela nova. */
export function TelaEmpresa({ id }: { id: string }) {
  return (
    <GuardaPortal>
      <IrParaATelaNova id={id} />
    </GuardaPortal>
  );
}

function IrParaATelaNova({ id }: { id: string }) {
  const router = useRouter();
  useEffect(() => {
    guardarEmpresaAtual(id);
    router.replace(destinoDaFichaAntiga(id, window.location.hash));
  }, [id, router]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-ground">
      <LoadingBlock label="Abrindo a empresa…" />
    </div>
  );
}
