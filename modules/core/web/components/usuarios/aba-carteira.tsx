'use client';

import Link from 'next/link';
import { classesDoBotao, ErrorBlock, LoadingBlock } from '@macuxi/ui/web';
import { errorMessage } from '@macuxi/platform-sdk/web';
import { rotuloDeClientes, rotaDaCarteira } from '../../lib/carteira-operacoes';
import { useCarteiraDoUsuario } from '../../lib/queries';

/**
 * Aba "Carteira" da janela do usuário (T-0214, §5; Vendedor e Promotor já salvos): só "N clientes" e o botão "Abrir a carteira", que leva a
 * Parâmetros › Carteira já filtrado por este vendedor. A lista, a busca e as mudanças ficam só lá (uma informação, um lugar).
 */
export function AbaCarteira({ usuarioId }: { usuarioId: string }) {
  const q = useCarteiraDoUsuario(usuarioId);
  if (q.isPending) return <LoadingBlock label="Buscando a carteira…" />;
  if (q.isError) return <ErrorBlock message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3" data-testid="usuarios.carteira">
      <p className="m-0 text-[15px] font-semibold text-ink" data-testid="usuarios.carteira-total">
        {rotuloDeClientes(q.data.length)}
      </p>
      <Link href={rotaDaCarteira(usuarioId)} className={`${classesDoBotao('secondary')} no-underline max-sm:h-11`} data-testid="usuarios.abrir-carteira">
        Abrir a carteira
      </Link>
    </div>
  );
}
