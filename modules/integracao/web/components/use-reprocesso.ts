'use client';

import { useState, type ComponentProps } from 'react';
import type { Perfil } from '@macuxi/platform-sdk';
import { errorMessage } from '@macuxi/platform-sdk/web';
import { formatDateTime, useToast } from '@macuxi/ui/web';
import type { LoteListagemItem } from '../../contracts';
import { podeExecutar } from '../lib/apresentacao';
import { paraAFila, precisaAutorizador, useReprocessarLote } from '../lib/queries';
import { reprocessarLotes, textoResultadoReprocesso } from '../lib/reprocessar-lotes';
import type { AutorizarReprocessamento } from './autorizar-reprocessamento';

/**
 * Reprocessar lotes com a autorização de quem age (RN-INT-15, RN-INT-16), comum ao quadro de entidades (`EntidadesPanel`) e ao log da
 * entidade (`LogDaEntidade`): com `lote.reprocessar` vai direto; sem, ou se a API pedir, abre a autorização (`autorizacao` são as props
 * do `AutorizarReprocessamento`). `aoTerminar` (opcional) roda quando o fluxo acaba sem autorização pendente ou quando ela se fecha.
 * A API revalida perfil, licença e tenant.
 */
export function useReprocessoDeLotes(lotes: readonly LoteListagemItem[], tz: string, perfil: Perfil | null, aoTerminar?: () => void) {
  const toast = useToast();
  const reprocessar = useReprocessarLote();
  const [autorizando, setAutorizando] = useState<readonly string[] | null>(null);
  const direto = podeExecutar('lote.reprocessar', perfil);

  const rotuloDoLote = (id: string) => {
    const l = lotes.find((x) => x.lote_id === id);
    return l ? `o lote de ${formatDateTime(l.recebido_em, tz)}` : 'um lote';
  };

  const iniciar = async (ids: readonly string[]) => {
    if (!direto) return setAutorizando(ids);
    const r = await reprocessarLotes(ids, (loteId) => reprocessar.mutateAsync({ loteId }), paraAFila);
    if (r.interrompido && precisaAutorizador(r.interrompido)) return setAutorizando(r.restantes);
    const falhas = r.interrompido ? [...r.falhas, { loteId: r.restantes[0]!, erro: r.interrompido }] : r.falhas;
    toast(falhas.length === 0 ? 'success' : 'danger', textoResultadoReprocesso({ ...r, falhas }, ids.length, rotuloDoLote, errorMessage));
    aoTerminar?.();
  };

  const autorizacao: ComponentProps<typeof AutorizarReprocessamento> = {
    loteIds: autorizando,
    rotuloDoLote,
    onRestantes: setAutorizando,
    onClose: () => {
      setAutorizando(null);
      aoTerminar?.();
    },
    onConcluido: (texto, ok) => {
      setAutorizando(null);
      toast(ok ? 'success' : 'danger', texto);
      aoTerminar?.();
    },
  };

  return { reprocessando: reprocessar.isPending, iniciar: (ids: readonly string[]) => void iniciar(ids), autorizacao };
}
