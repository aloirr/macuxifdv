'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage } from '@macuxi/platform-sdk/web';
import { Badge, Button, CLASSE_CAMPO, Notice, Panel } from '@macuxi/ui/web';
import { ClientePagamentoPutSchema, FormasPagamentoDisponiveisSchema } from '../../../contracts';
import { prazoMedioDoCampo } from '../../lib/pagamento-cliente';

export interface FormaPagamentoOpcao {
  codigo: string;
  nome: string;
}

/** Consulta compartilhada das formas de pagamento ativas do Vendedor (Cliente 360 e JanelaDoCliente). */
export function useFormasPagamentoDisponiveis(enabled = true) {
  return useQuery({
    queryKey: ['core', 'formas-pagamento'],
    queryFn: async () => FormasPagamentoDisponiveisSchema.parse(await api<unknown>('/core/formas-pagamento')),
    enabled,
    retry: false,
    staleTime: 5 * 60_000,
  });
}

/** Compara dois conjuntos de códigos de formas de pagamento sem depender da ordem. */
export function mesmasFormasPagamento(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((c) => setA.has(c));
}

/** Resumo textual curto do prazo e das formas permitidas para exibição em leitura. */
export function resumoPagamentoCliente(
  prazoMedioMaxDias: number | null,
  formas: readonly string[],
  formasDisponiveis: readonly FormaPagamentoOpcao[] | null,
): { prazoTexto: string; formasTexto: string } {
  const prazoTexto = prazoMedioMaxDias === null ? 'Sem teto' : `${prazoMedioMaxDias} ${prazoMedioMaxDias === 1 ? 'dia' : 'dias'}`;
  if (formas.length === 0) return { prazoTexto, formasTexto: 'Todas' };
  const nomes = new Map((formasDisponiveis ?? []).map((f) => [f.codigo, f.nome]));
  return { prazoTexto, formasTexto: formas.map((c) => nomes.get(c) ?? c).join(', ') };
}

/**
 * Campos reutilizáveis do pagamento permitido ao cliente (RN-VEN-25).
 * Quando `pode === false` e `ocultarControlesSemPermissao === true`, exibe somente leitura sem inputs/checkboxes editáveis.
 */
export function CamposPagamentoCliente({
  prazo,
  escolhidas,
  formasDisponiveis,
  pode,
  onPrazo,
  onAlternar,
  ocultarControlesSemPermissao = false,
  testIdPrefixo = 'cliente360.pagamento',
}: {
  prazo: string;
  escolhidas: readonly string[];
  formasDisponiveis: readonly FormaPagamentoOpcao[] | null;
  pode: boolean;
  onPrazo: (valor: string) => void;
  onAlternar: (codigo: string) => void;
  ocultarControlesSemPermissao?: boolean;
  testIdPrefixo?: string;
}) {
  if (!pode && ocultarControlesSemPermissao) {
    const prazoNum = prazo.trim() === '' ? null : Number(prazo);
    const resumo = resumoPagamentoCliente(Number.isFinite(prazoNum) ? prazoNum : null, escolhidas, formasDisponiveis);
    return (
      <dl className="grid grid-cols-1 gap-4 text-[15px] sm:grid-cols-2" data-testid={`${testIdPrefixo}.leitura`}>
        <div>
          <dt className="text-[13px] font-semibold text-ink-2">Prazo médio máximo</dt>
          <dd className="m-0 font-semibold text-ink">{resumo.prazoTexto}</dd>
        </div>
        <div>
          <dt className="text-[13px] font-semibold text-ink-2">Formas permitidas</dt>
          <dd className="m-0 font-semibold text-ink">{resumo.formasTexto}</dd>
        </div>
      </dl>
    );
  }
  return (
    <div className="flex flex-col gap-4 text-[13px]" data-testid={testIdPrefixo}>
      <label className="flex max-w-[280px] flex-col gap-1 font-semibold text-ink">
        Prazo médio máximo (dias)
        <input
          type="number"
          min={0}
          max={365}
          inputMode="numeric"
          value={prazo}
          disabled={!pode}
          onChange={(e) => onPrazo(e.target.value)}
          placeholder="Sem teto"
          data-testid={`${testIdPrefixo}.prazo`}
          className={CLASSE_CAMPO}
        />
      </label>
      {formasDisponiveis ? (
        <fieldset className="flex flex-wrap gap-3" data-testid={`${testIdPrefixo}.formas`}>
          <legend className="mb-1 font-semibold text-ink">Formas permitidas (nenhuma marcada = todas)</legend>
          {formasDisponiveis.map((f) => (
            <label key={f.codigo} className="flex min-h-[40px] items-center gap-2 text-[15px] text-ink">
              <input type="checkbox" checked={escolhidas.includes(f.codigo)} disabled={!pode} onChange={() => onAlternar(f.codigo)} />
              {f.nome}
            </label>
          ))}
        </fieldset>
      ) : (
        <div data-testid={`${testIdPrefixo}.formas-leitura`}>
          <span className="font-semibold">Formas permitidas: </span>
          {escolhidas.length === 0 ? 'todas' : escolhidas.map((c) => <Badge key={c} tone="neutral">{c}</Badge>)}
        </div>
      )}
    </div>
  );
}

/**
 * Pagamento permitido ao cliente (T-0089, RN-VEN-25): prazo médio máximo em dias (vazio = sem teto) e formas permitidas por
 * código. A lista de formas vem da consulta opcional `vendedor.formas_pagamento@1` (ADR 0019); sem ela (Vendedor ausente ou
 * inativo) as formas ficam só leitura e o prazo médio segue editável. A API revalida o perfil (`cliente.pagamento_editar`).
 */
export function PagamentoCliente({ clienteId, prazoMedioMaxDias, formas, formasDisponiveis }: { clienteId: string; prazoMedioMaxDias: number | null; formas: readonly string[]; formasDisponiveis: readonly FormaPagamentoOpcao[] | null }) {
  const pode = usePode('cliente.pagamento_editar');
  const qc = useQueryClient();
  const [prazo, setPrazo] = useState(prazoMedioMaxDias === null ? '' : String(prazoMedioMaxDias));
  const [escolhidas, setEscolhidas] = useState<string[]>([...formas]);
  const [aviso, setAviso] = useState<{ tom: 'info' | 'warning'; texto: string } | null>(null);
  const salvar = useMutation({
    mutationFn: async () => {
      const p = prazoMedioDoCampo(prazo);
      if (!p.ok) throw new Error(p.mensagem);
      const corpo = ClientePagamentoPutSchema.parse({ prazo_medio_max_dias: p.valor, formas_pagamento: escolhidas.length > 0 ? escolhidas : null });
      return api(`/core/clientes/${clienteId}/pagamento`, { method: 'PUT', body: corpo });
    },
    onSuccess: async () => {
      setAviso({ tom: 'info', texto: 'Pagamento do cliente salvo. O aparelho recebe na próxima sincronização.' });
      await qc.invalidateQueries({ queryKey: ['core', 'cliente360', clienteId] });
    },
    onError: (e) => setAviso({ tom: 'warning', texto: errorMessage(e) }),
  });
  const alternar = (codigo: string) => setEscolhidas((atual) => (atual.includes(codigo) ? atual.filter((c) => c !== codigo) : [...atual, codigo]));
  return (
    <Panel title="Pagamento permitido">
      <div className="flex flex-col gap-3">
        <CamposPagamentoCliente
          prazo={prazo}
          escolhidas={escolhidas}
          formasDisponiveis={formasDisponiveis}
          pode={pode}
          onPrazo={setPrazo}
          onAlternar={alternar}
          testIdPrefixo="cliente360.pagamento"
        />
        {aviso ? <Notice tone={aviso.tom}>{aviso.texto}</Notice> : null}
        {pode ? (
          <div>
            <Button onClick={() => salvar.mutate()} disabled={salvar.isPending} data-testid="cliente360.pagamento.salvar">
              Salvar pagamento
            </Button>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
