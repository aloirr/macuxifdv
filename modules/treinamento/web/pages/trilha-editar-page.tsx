'use client';

import { LoadingBlock } from '@macuxi/ui/web';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { hrefTrilhaNaJanela } from '../lib/rotas';

/**
 * T-0213: a edição deixou de ser uma página e virou a janela grande sobre a lista de Trilhas. O link antigo
 * (`/trilha-editar` e `/trilha-editar?id=<uuid>`) continua válido: redireciona para a lista com a janela aberta no mesmo
 * registro (ou em "Nova trilha", sem `id`).
 */
export function TrilhaEditarPage() {
  const router = useRouter();
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('id');
    router.replace(hrefTrilhaNaJanela(id));
  }, [router]);
  return <LoadingBlock label="Abrindo a trilha…" />;
}
