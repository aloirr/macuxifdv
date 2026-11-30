'use client';

import { useQuery } from '@tanstack/react-query';
import { caminhoMiniaturaArquivo } from '@macuxi/platform-sdk';
import { apiFetch } from '@macuxi/platform-sdk/web';
import { Button } from '@macuxi/ui/web';
import { TEXTOS_FOTOS } from '../../lib/fotos-cliente';
import { useUrlDoBlob } from './url-do-blob';

/** Caminho relativo à base da API (o `apiFetch` já leva o `/v1`). */
const semV1 = (caminho: string) => caminho.replace(/^\/v1/, '');

/** Baixa a foto com a sessão (o arquivo só abre para quem tem a carteira do cliente e o perfil do tipo) e devolve o arquivo; o endereço local nasce e é liberado em `useUrlDoBlob`. */
export function useImagemDoArquivo(arquivoId: string, lado: 'original' | 'miniatura') {
  return useQuery({
    queryKey: lado === 'original' ? ['core', 'arquivo', arquivoId] : ['core', 'arquivo', arquivoId, 'miniatura'],
    queryFn: async () => (await apiFetch(lado === 'original' ? `/arquivos/${arquivoId}` : semV1(caminhoMiniaturaArquivo(arquivoId)))).blob(),
    staleTime: Infinity,
    retry: false,
  });
}

/**
 * Imagem de um arquivo com os três estados da simulação: carregando (retângulo `neutral-soft` do mesmo tamanho), erro
 * ("Foto indisponível" + "Tentar de novo") e a foto. Na miniatura o erro é só o retângulo (não cabe texto na linha).
 */
export function ImagemDoArquivo({ arquivoId, lado, alt, className, escura = false }: { arquivoId: string; lado: 'original' | 'miniatura'; alt: string; className: string; escura?: boolean }) {
  const q = useImagemDoArquivo(arquivoId, lado);
  const url = useUrlDoBlob(q.data);
  // No ampliar a classe é max-h/max-w (0x0 sem a imagem): carregando e erro ganham tamanho próprio.
  const caixa = escura ? `${className} h-[60vh] w-full max-w-[960px]` : className;
  if (q.isPending || (q.data && !url)) return <div className={`${caixa} animate-pulse ${escura ? 'bg-white/10' : 'bg-neutral-soft'}`} data-testid="fotos.carregando" />;
  if (q.isError) {
    if (lado === 'miniatura') return <div className={`${className} bg-neutral-soft`} />;
    return (
      <div role="alert" className={`${caixa} flex flex-col items-center justify-center gap-2 ${escura ? 'bg-white/10 text-white' : 'bg-neutral-soft text-ink-2'}`} data-testid="fotos.erro">
        <span className="text-[15px] font-semibold">{TEXTOS_FOTOS.indisponivel}</span>
        <Button onClick={() => void q.refetch()}>{TEXTOS_FOTOS.tentarDeNovo}</Button>
      </div>
    );
  }
  return <img src={url ?? undefined} alt={alt} className={className} />;
}
