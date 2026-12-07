'use client';

/**
 * Redirecionamento limpo das rotas legadas `/config/empresa/{dados,licencas,integracao}` e `/config/empresas/[id]`
 * para as rotas canônicas `/empresa/{dados,licencas,integracao}`, aplicando `?empresa=<id>` ou `[id]` em `guardarEmpresaAtual`.
 */
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { LoadingBlock } from '@macuxi/ui/web';

import { atualizarEmpresaAtualPortal } from '@/lib/portal-api';
import {
  BKO_EMPRESA_DADOS,
  BKO_EMPRESA_INTEGRACAO,
  BKO_EMPRESA_LICENCAS,
  buscaSemEmpresa,
  empresaDoEndereco,
  guardarEmpresaAtual,
} from '@/lib/portal-plataforma';
import { ehTimeMacuxi, lerSessaoPortal } from '@/lib/portal-sessao';

export type DestinoEmpresaLegado =
  | typeof BKO_EMPRESA_DADOS
  | typeof BKO_EMPRESA_LICENCAS
  | typeof BKO_EMPRESA_INTEGRACAO
  | 'ficha';

/** Calcula a empresa a guardar no seletor e a URL canônica final no BKO (puro, para teste). */
export function resolverRedirectEmpresaLegado({
  destino,
  empresaId,
  search = '',
  hash = '',
}: {
  destino: DestinoEmpresaLegado;
  empresaId?: string;
  search?: string;
  hash?: string;
}): { empresaParaGuardar: string | null; urlDestino: string } {
  const empresaParaGuardar = empresaId ?? empresaDoEndereco(search);
  const restoBusca = buscaSemEmpresa(search);
  if (destino === 'ficha') {
    const aba = hash.replace(/^#/, '');
    const base = aba === 'integracao' || aba === 'dados' ? BKO_EMPRESA_INTEGRACAO : BKO_EMPRESA_DADOS;
    return { empresaParaGuardar, urlDestino: `${base}${restoBusca}` };
  }
  return { empresaParaGuardar, urlDestino: `${destino}${restoBusca}${hash}` };
}

export function RedirecionarEmpresaLegado({
  destino,
  empresaId,
}: {
  destino: DestinoEmpresaLegado;
  empresaId?: string;
}) {
  const router = useRouter();
  useEffect(() => {
    const { empresaParaGuardar, urlDestino } = resolverRedirectEmpresaLegado({
      destino,
      empresaId,
      search: window.location.search,
      hash: window.location.hash,
    });
    if (empresaParaGuardar) {
      guardarEmpresaAtual(empresaParaGuardar);
      if (ehTimeMacuxi(lerSessaoPortal())) {
        void atualizarEmpresaAtualPortal(empresaParaGuardar).catch(() => undefined);
      }
    }
    router.replace(urlDestino);
  }, [destino, empresaId, router]);

  return (
    <div data-testid="redirect-empresa-bko" className="flex min-h-[240px] items-center justify-center">
      <LoadingBlock label="Abrindo a empresa…" />
    </div>
  );
}
