'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage } from '@macuxi/platform-sdk/web';
import { Button, CLASSE_CAMPO, Notice, Panel } from '@macuxi/ui/web';
import { ClienteFilialPutSchema, FiliaisListaSchema, type FilialListaItem } from '../../../contracts';
import { filialEfetiva, podeEditarFilialDoCliente, rotuloDaFilial } from '../../../domain';
import { ordenarPorRotulo } from '@macuxi/comum/ordem';

/** Consulta compartilhada da lista de filiais da empresa (usada no Cliente 360 e na JanelaDoCliente). */
export function useFiliaisAtivas(enabled = true) {
  return useQuery({
    queryKey: ['core', 'filiais'],
    queryFn: async () => FiliaisListaSchema.parse(await api<unknown>('/core/filiais')).itens,
    staleTime: 5 * 60_000,
    enabled,
  });
}

/** Filiais ativas (mais a atual, mesmo se inativa) ordenadas alfabeticamente pelo rótulo. */
export function opcoesFilialOrdenadas(lista: readonly FilialListaItem[], atualId: string): FilialListaItem[] {
  return ordenarPorRotulo(
    lista.filter((f) => f.ativo || f.id === atualId),
    rotuloDaFilial,
  );
}

/**
 * Campos reutilizáveis da filial do cliente (RN-CORE-39): editável só quando `pode && podeEditarFilialDoCliente({ external_id })`.
 * Clientes vindos do ERP (`external_id` preenchido) ficam sempre somente leitura.
 */
export function CamposFilialCliente({
  lista,
  atual,
  valor,
  editavel,
  externalId,
  pode,
  onChange,
  testIdPrefixo = 'cliente360.filial',
}: {
  lista: readonly FilialListaItem[];
  atual: FilialListaItem;
  valor: string;
  editavel: boolean;
  externalId: string | null;
  pode: boolean;
  onChange: (filialId: string) => void;
  testIdPrefixo?: string;
}) {
  if (!editavel) {
    return (
      <span className="text-[15px] font-semibold text-ink" data-testid={`${testIdPrefixo}.texto`}>
        {rotuloDaFilial(atual)}
        {externalId && pode ? <span className="ml-2 text-[13px] font-normal text-ink-2">vem do ERP</span> : null}
      </span>
    );
  }
  return (
    <select
      value={valor}
      onChange={(e) => onChange(e.target.value)}
      aria-label="Filial do cliente"
      data-testid={`${testIdPrefixo}.escolha`}
      className={CLASSE_CAMPO}
    >
      {opcoesFilialOrdenadas(lista, atual.id).map((f) => (
        <option key={f.id} value={f.id}>
          {rotuloDaFilial(f)}
        </option>
      ))}
    </select>
  );
}

/**
 * Filial do cliente (RN-CORE-39; T-0149): "Filial: 0002 · Boa Vista/RR". Sem filial informada vale a padrão. O BKO só troca a filial
 * de cliente que NÃO veio do ERP (a do ERP vem do ERP) e só analista e admin (`cliente.filial_editar`); a API revalida.
 */
export function FilialCliente({ clienteId, filialId, externalId }: { clienteId: string; filialId: string | null | undefined; externalId: string | null }) {
  const pode = usePode('cliente.filial_editar');
  const qc = useQueryClient();
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ tom: 'info' | 'warning'; texto: string } | null>(null);
  const filiais = useFiliaisAtivas();
  const salvar = useMutation({
    mutationFn: (id: string) => api(`/core/clientes/${clienteId}/filial`, { method: 'PUT', body: ClienteFilialPutSchema.parse({ filial_id: id }) }),
    onSuccess: async () => {
      setAviso({ tom: 'info', texto: 'Filial do cliente salva. O aparelho recebe na próxima sincronização.' });
      await qc.invalidateQueries({ queryKey: ['core', 'cliente360', clienteId] });
    },
    onError: (e) => setAviso({ tom: 'warning', texto: errorMessage(e) }),
  });
  const lista = filiais.data ?? [];
  if (lista.length === 0 || !lista.some((f) => f.padrao)) return null;
  const atual = filialEfetiva(filialId, lista);
  const editavel = pode && podeEditarFilialDoCliente({ external_id: externalId });
  const valor = escolhida ?? atual.id;
  return (
    <Panel title="Filial">
      <div className="flex flex-wrap items-center gap-3 text-[13px]" data-testid="cliente360.filial">
        <div className="min-w-[240px] flex-1">
          <CamposFilialCliente
            lista={lista}
            atual={atual}
            valor={valor}
            editavel={editavel}
            externalId={externalId}
            pode={pode}
            onChange={setEscolhida}
            testIdPrefixo="cliente360.filial"
          />
        </div>
        {editavel && (
          <Button disabled={salvar.isPending || valor === atual.id} onClick={() => salvar.mutate(valor)} data-testid="cliente360.filial.salvar">
            Salvar
          </Button>
        )}
      </div>
      {aviso ? <Notice tone={aviso.tom}>{aviso.texto}</Notice> : null}
    </Panel>
  );
}
