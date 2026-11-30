'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@macuxi/platform-sdk/web';
import { classesDoBotao, ErrorBlock, LoadingBlock } from '@macuxi/ui/web';
import { CarteiraDoUsuarioRespostaSchema } from '../../../contracts';
import { errorMessage } from '@macuxi/platform-sdk/web';
import { rotuloDeClientes, rotaDaCarteira } from '../../lib/carteira-operacoes';

/**
 * Aba "Carteira" da janela do usuário (T-0214, §5; Vendedor e Promotor já salvos): só "N clientes" e o botão "Abrir a carteira", que leva a
 * Parâmetros › Carteira já filtrado por este vendedor. A lista, a busca e as mudanças ficam só lá (uma informação, um lugar).
 */
export function AbaCarteira({ usuarioId }: { usuarioId: string }) {
  const q = useQuery({
    queryKey: ['core', 'carteira-do-usuario', usuarioId],
    queryFn: async () => CarteiraDoUsuarioRespostaSchema.parse(await api<unknown>(`/core/usuarios/${usuarioId}/clientes`)).itens.length,
  });
  if (q.isPending) return <LoadingBlock label="Buscando a carteira…" />;
  if (q.isError) return <ErrorBlock message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3" data-testid="usuarios.carteira">
      <p className="m-0 text-[15px] font-semibold text-ink" data-testid="usuarios.carteira-total">
        {rotuloDeClientes(q.data)}
      </p>
      <Link href={rotaDaCarteira(usuarioId)} className={`${classesDoBotao('secondary')} no-underline max-sm:h-11`} data-testid="usuarios.abrir-carteira">
        Abrir a carteira
      </Link>
    </div>
  );
}
