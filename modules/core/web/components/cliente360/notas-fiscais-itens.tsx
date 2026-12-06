'use client';

import { Fragment, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage } from '@macuxi/platform-sdk/web';
import { formatBRL } from '@macuxi/comum';
import { formatarQuantidade } from '@macuxi/comum/quantidade';
import { Badge, Button, ErrorBlock, LoadingBlock, Panel, TableScroll, td, tdNum, th, thNum } from '@macuxi/ui/web';
import { HistoricoNfRespostaSchema, type ItemNf, type LinhaHistoricoNfContrato, type StatusNf } from '../../../contracts';
import { prepararItensRepeticaoNf, rotuloStatusNf } from '../../../domain';

export type PeriodoNotasWeb = '90d' | '180d' | 'todas';

const PERIODOS: ReadonlyArray<{ id: PeriodoNotasWeb; rotulo: string }> = [
  { id: '90d', rotulo: '90 dias' },
  { id: '180d', rotulo: '180 dias' },
  { id: 'todas', rotulo: 'Todas' },
];

function dataBr(iso: string): string {
  return iso.length >= 10 ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso;
}

/** Exceções recebem selo (amber/red); situação normal (Pago/Autorizada) fica em texto limpo, zero badge verde. */
function renderSituacaoNf(status: StatusNf) {
  if (status === 'pago') return <span className="text-ink">Autorizada</span>;
  if (status === 'em_atraso') return <Badge tone="danger">{rotuloStatusNf(status)}</Badge>;
  if (status === 'devolvido_parcial') return <Badge tone="warning">Devolução parcial</Badge>;
  if (status === 'devolvido') return <Badge tone="neutral">{rotuloStatusNf(status)}</Badge>;
  return <Badge tone="warning">{rotuloStatusNf(status)}</Badge>;
}

function exportarCsvNotas(notas: readonly LinhaHistoricoNfContrato[]) {
  const linhas = [['NF-e', 'Emissão', 'Pedido', 'Itens', 'Valor (R$)', 'Situação'].join(';')];
  for (const n of notas) {
    linhas.push([
      `${n.numero_nf}${n.serie ? `/${n.serie}` : ''}`,
      dataBr(n.data),
      n.pedido_uuid ?? '',
      String(n.quantidade_itens ?? n.itens?.length ?? 0),
      formatBRL(n.valor_cents).replace(/\u00A0/g, ' '),
      n.status === 'pago' ? 'Autorizada' : rotuloStatusNf(n.status),
    ].join(';'));
  }
  const blob = new Blob([`\uFEFF${linhas.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'notas-fiscais-cliente.csv';
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Cliente 360 › Notas fiscais e itens (T-0244): filtro obrigatório `90 dias | 180 dias | Todas`, busca por NF-e/código/produto,
 * Tabela Modelo 1 com linha expandível de `nota_itens` + checkboxes e barra única de ações no rodapé do bloco
 * ("Repetir itens no pedido (N)" oculto para quem não cria pedido — Regra 7 / ADR 0073).
 */
export function NotasFiscaisItens({ clienteId }: { clienteId: string }) {
  const router = useRouter();
  const podeVerPedidos = usePode('pedido.ver');
  const podeCriarPedido = usePode('pedido.criar');

  const [periodo, setPeriodo] = useState<PeriodoNotasWeb>('90d');
  const [busca, setBusca] = useState('');
  const [expandidas, setExpandidas] = useState<Record<string, boolean>>({});
  const [selecionados, setSelecionados] = useState<Record<string, ItemNf>>({});

  const q = useQuery({
    queryKey: ['core', 'cliente360', 'notas-itens', clienteId, periodo, busca.trim()],
    queryFn: async () => {
      const params = new URLSearchParams({ periodo, incluir_itens: 'true', limite: '200' });
      if (busca.trim()) params.set('busca', busca.trim());
      return HistoricoNfRespostaSchema.parse(await api<unknown>(`/core/clientes/${clienteId}/notas?${params.toString()}`));
    },
    enabled: Boolean(clienteId) && podeVerPedidos,
    retry: false,
  });

  const notas = useMemo(() => q.data?.itens ?? [], [q.data]);
  const listaSelecionados = useMemo(() => Object.values(selecionados), [selecionados]);
  const consolidados = useMemo(() => prepararItensRepeticaoNf(listaSelecionados), [listaSelecionados]);

  if (!podeVerPedidos) return null;

  const alternarNota = (notaId: string) => setExpandidas((prev) => ({ ...prev, [notaId]: !prev[notaId] }));
  const chaveItem = (notaId: string, item: ItemNf, idx: number) => `${notaId}::${item.id ?? item.sequencia ?? idx}`;
  const alternarItem = (chave: string, item: ItemNf) => {
    setSelecionados((prev) => {
      const next = { ...prev };
      if (next[chave]) delete next[chave];
      else next[chave] = item;
      return next;
    });
  };

  const repetirNoPedido = () => {
    if (!podeCriarPedido || consolidados.length === 0) return;
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem('macuxi.repetir_itens_pedido', JSON.stringify({ clienteId, itens: consolidados }));
      }
    } catch {
      // storage indisponível: segue só pela query string
    }
    const params = new URLSearchParams({ clienteId, repetir: '1' });
    router.push(`/pedidos?${params.toString()}`);
  };

  return (
    <Panel title="Notas fiscais e itens comprados">
      <div className="flex flex-col gap-3" data-testid="cliente360.notas-itens">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar NF-e, código ou produto"
            aria-label="Buscar nota fiscal ou produto"
            data-testid="cliente360.notas.busca"
            className="min-h-[38px] min-w-[240px] flex-1 rounded-md border border-line bg-surface px-3 text-[13px] text-ink outline-none focus:border-ink"
          />
          <div className="inline-flex overflow-hidden rounded-md border border-line bg-surface" role="tablist" aria-label="Período das notas fiscais" data-testid="cliente360.notas.periodo">
            {PERIODOS.map((p) => {
              const ativo = periodo === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={ativo}
                  onClick={() => setPeriodo(p.id)}
                  data-testid={`cliente360.notas.periodo.${p.id}`}
                  className={`min-h-[38px] px-3.5 text-[13px] font-medium transition-colors ${ativo ? 'bg-[#1E3350] text-white' : 'bg-surface text-ink-2 hover:bg-ground'}`}
                >
                  {p.rotulo}
                </button>
              );
            })}
          </div>
        </div>

        {q.isPending ? <LoadingBlock label="Carregando notas fiscais e itens…" /> : null}
        {q.isError ? <ErrorBlock message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : null}

        {q.isSuccess ? (
          <TableScroll minWidth={680}>
            <table className="w-full border-collapse text-[13px]" data-testid="cliente360.notas.tabela">
              <thead>
                <tr>
                  <th scope="col" className={th}>NF-e</th>
                  <th scope="col" className={th}>Emissão</th>
                  <th scope="col" className={th}>Forma de pagamento</th>
                  <th scope="col" className={thNum}>Itens</th>
                  <th scope="col" className={thNum}>Valor total</th>
                  <th scope="col" className={th}>Situação</th>
                </tr>
              </thead>
              <tbody>
                {notas.length === 0 ? (
                  <tr>
                    <td className={td} colSpan={6}>
                      Nenhuma nota fiscal encontrada para este período.
                    </td>
                  </tr>
                ) : null}
                {notas.map((n, idx) => {
                  const aberta = expandidas[n.id] ?? idx === 0;
                  const itensNota = n.itens ?? [];
                  const qtdItens = itensNota.length > 0 ? itensNota.length : (n.quantidade_itens ?? 0);
                  const selecionadosNaNota = itensNota.filter((it, i) => Boolean(selecionados[chaveItem(n.id, it, i)])).length;
                  const excecao = n.status === 'em_atraso' || n.status === 'devolvido_parcial' || n.status === 'devolvido';
                  return (
                    <Fragment key={n.id}>
                      <tr className={excecao ? 'bg-amber-50/50' : undefined} data-testid={`cliente360.nota.${n.numero_nf}`}>
                        <td className={`${td} font-mono`}>
                          <button
                            type="button"
                            onClick={() => alternarNota(n.id)}
                            aria-expanded={aberta}
                            data-testid={`cliente360.nota.expandir.${n.numero_nf}`}
                            className="inline-flex items-center gap-1.5 font-semibold text-ink hover:underline"
                          >
                            <span aria-hidden="true">{aberta ? '▾' : '▸'}</span>
                            <span>{n.numero_nf}{n.serie ? `/${n.serie}` : ''}</span>
                          </button>
                        </td>
                        <td className={`${td} tabular-nums`}>{dataBr(n.data)}</td>
                        <td className={td}>{n.forma_pagamento || '—'}</td>
                        <td className={tdNum}>{qtdItens}</td>
                        <td className={`${tdNum} font-semibold`}>
                          {formatBRL(n.valor_cents)}
                          {n.devolvido_cents && n.devolvido_cents > 0 ? (
                            <span className="block text-[11px] font-normal text-ink-2">− {formatBRL(n.devolvido_cents)} devolv.</span>
                          ) : null}
                        </td>
                        <td className={td}>{renderSituacaoNf(n.status)}</td>
                      </tr>
                      {aberta ? (
                        <tr data-testid={`cliente360.nota.itens.${n.numero_nf}`}>
                          <td colSpan={6} className="border-b border-line bg-ground/60 p-3">
                            <div className="mb-2 flex items-center justify-between gap-2 text-[12px]">
                              <span className="font-semibold text-ink">Itens da NF-e {n.numero_nf} ({itensNota.length})</span>
                              {selecionadosNaNota > 0 ? (
                                <span className="tabular-nums text-ink-2">{selecionadosNaNota} selecionado{selecionadosNaNota === 1 ? '' : 's'} para repetir</span>
                              ) : null}
                            </div>
                            {itensNota.length === 0 ? (
                              <p className="text-[12px] text-ink-2">O ERP ainda não enviou os itens detalhados desta nota.</p>
                            ) : (
                              <div
                                role="table"
                                aria-label={`Itens da NF-e ${n.numero_nf}`}
                                className="w-full overflow-hidden rounded-md border border-line bg-surface text-[12px]"
                              >
                                <div role="rowgroup">
                                  <div
                                    role="row"
                                    className={`grid items-center ${podeCriarPedido ? 'grid-cols-[3rem_minmax(96px,0.9fr)_minmax(180px,2.4fr)_3.5rem_5rem_7rem_7rem]' : 'grid-cols-[minmax(96px,0.9fr)_minmax(180px,2.4fr)_3.5rem_5rem_7rem_7rem]'}`}
                                  >
                                    {podeCriarPedido ? <div role="columnheader" className={th}>Sel.</div> : null}
                                    <div role="columnheader" className={th}>Código</div>
                                    <div role="columnheader" className={th}>Produto</div>
                                    <div role="columnheader" className={th}>UN</div>
                                    <div role="columnheader" className={thNum}>Qtd</div>
                                    <div role="columnheader" className={thNum}>Preço pago</div>
                                    <div role="columnheader" className={thNum}>Subtotal</div>
                                  </div>
                                </div>
                                <div role="rowgroup">
                                  {itensNota.map((it, i) => {
                                    const k = chaveItem(n.id, it, i);
                                    const marcado = Boolean(selecionados[k]);
                                    const unitCents = it.preco_unitario_cents ?? (it.quantidade > 0 ? Math.round(it.total_cents / it.quantidade) : 0);
                                    return (
                                      <div
                                        key={k}
                                        role="row"
                                        className={`grid items-center border-b border-line last:border-b-0 ${podeCriarPedido ? 'grid-cols-[3rem_minmax(96px,0.9fr)_minmax(180px,2.4fr)_3.5rem_5rem_7rem_7rem]' : 'grid-cols-[minmax(96px,0.9fr)_minmax(180px,2.4fr)_3.5rem_5rem_7rem_7rem]'}`}
                                      >
                                        {podeCriarPedido ? (
                                          <div role="cell" className="px-3.5 py-2">
                                            <input
                                              type="checkbox"
                                              checked={marcado}
                                              onChange={() => alternarItem(k, it)}
                                              aria-label={`Selecionar ${it.produto_codigo}`}
                                              data-testid={`cliente360.nota.item.chk.${it.produto_codigo}`}
                                              className="h-4 w-4 accent-[#1E3350]"
                                            />
                                          </div>
                                        ) : null}
                                        <div role="cell" className="px-3.5 py-2 font-mono text-[12px] font-semibold">{it.produto_codigo}</div>
                                        <div role="cell" className="px-3.5 py-2 text-[12px]">{it.produto_nome}</div>
                                        <div role="cell" className="px-3.5 py-2 text-[12px]">{it.unidade || 'UN'}</div>
                                        <div role="cell" className="px-3.5 py-2 text-right text-[12px] tabular-nums">{formatarQuantidade(it.quantidade, it.unidade ?? null, { semSigla: true })}</div>
                                        <div role="cell" className="px-3.5 py-2 text-right text-[12px] tabular-nums">{formatBRL(unitCents)}</div>
                                        <div role="cell" className="px-3.5 py-2 text-right text-[12px] font-semibold tabular-nums">{formatBRL(it.total_cents)}</div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        ) : null}

        {/* Barra única de ações no rodapé do bloco (MENOS É MAIS + botões sempre embaixo e juntos) */}
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3" data-testid="cliente360.notas.acoes">
          {podeCriarPedido ? (
            <Button
              variant="primary"
              size="sm"
              disabled={consolidados.length === 0}
              onClick={repetirNoPedido}
              data-testid="cliente360.notas.repetir"
            >
              Repetir itens no pedido ({consolidados.length})
            </Button>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            disabled={notas.length === 0}
            onClick={() => exportarCsvNotas(notas)}
            data-testid="cliente360.notas.csv"
          >
            Exportar CSV
          </Button>
        </div>
      </div>
    </Panel>
  );
}
