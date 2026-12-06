'use client';

import { useState, type ReactNode } from 'react';
import { formatBRL, formatPct } from '@macuxi/comum';
import { useAmbiente } from '@macuxi/platform-sdk/react';
import { errorMessage } from '@macuxi/platform-sdk/web';
import { Button, Drawer, ErrorBlock, formatDateTime, HistoricoEmTags, LoadingBlock, Notice, tagsDoHistorico, td, tdNum, th, thNum } from '@macuxi/ui/web';
import type { Order } from '../../../contracts';
import { avaliarGatilhoCifFilial } from '../../../domain/cif-filial';
import { corteDoItemNoPedido, etapasOperacionaisDoPedido } from '../../../domain/operacional-ui';
import { chaveAcessoAgrupada, rotuloAcessivelCopiarChave, rotuloCopiarChave } from '../../../domain/retorno-erp';
import { copiarChaveNf } from '../../../app/lib/copiar-chave';
import { eventosDoOrcamento, eventosDoPedido } from '../../../domain/historico-pedido';
import { enviadoAoErp, MSG_CANCELAR_APOS_ENVIO } from '../../../domain/order';
import { descontoDoPedidoPct } from '../../../domain/preco-pedido';
import { quantidadeDoPdf, type OrderPdfView } from '../../../domain/pdf-pedido';
import { DICA_PDF_SEM_DETALHE, MSG_ITENS_INDISPONIVEIS, MSG_SEM_DOCUMENTO, textoDaModalidade, textoDaTransportadora, textoDoAjusteDoItem, textoDoEnderecoEntrega, enderecoFoiEditado, SELO_ENDERECO_EDITADO } from '../../lib/detalhe-pedido';
import { usePedido } from '../../lib/queries';
import { ERRO_IMPRESSAO, exportarPdfDoPedido } from './exportar-pdf';
import { OrderStatusBadge } from './status';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-[12px] text-ink-2">{label}</span>
      <span className="text-[15px] font-medium">{children}</span>
    </div>
  );
}


/** Gaveta do pedido (RF-VEN-04/05/06; T-0242/T-0246/T-0247): estágio operacional, críticas, cortes, frete CIF, resumo fiscal e ações no rodapé. */
export function OrderDrawer({ order, tz, onClose }: { order: Order | null; tz: string; onClose: () => void }) {
  const detail = usePedido(order?.id ?? null);
  const dados = detail.data?.pedido ?? null;
  const semDocumento = detail.data?.semDocumento ?? false;
  const ambiente = useAmbiente();
  const [erroPdf, setErroPdf] = useState<string | null>(null);
  const [gerando, setGerando] = useState<OrderPdfView | null>(null);
  const [chaveCopiadaNaNota, setChaveCopiadaNaNota] = useState<number | null>(null);
  const [chaveFalhouNaNota, setChaveFalhouNaNota] = useState<number | null>(null);
  const o = dados ?? order;

  const copiarChave = async (chave: string | null | undefined, indice: number) => {
    const r = await copiarChaveNf(chave, (t) => navigator.clipboard.writeText(t));
    if (r.ok) {
      setChaveFalhouNaNota(null);
      setChaveCopiadaNaNota(indice);
    } else setChaveFalhouNaNota(indice);
  };

  const exportar = async (view: OrderPdfView) => {
    if (!dados) return;
    setGerando(view);
    setErroPdf(null);
    try {
      await exportarPdfDoPedido(dados, view, { ambiente, tz });
    } catch (e) {
      setErroPdf(errorMessage(e));
    } finally {
      setGerando(null);
    }
  };

  // T-0138 (RN-VEN-30/18): o orçamento mostra Salvo · Convertido em pedido nº · Cancelado (o orçamento não vence); o pedido, o status de cada evento
  const eventos = dados
    ? dados.tipo === 'orcamento'
      ? eventosDoOrcamento(dados.history, { vendedorNome: dados.seller_name, situacao: dados.situacao_orcamento ?? 'aberto', criadoEm: dados.received_at, convertidoEm: dados.updated_at, numeroPedido: null })
      : eventosDoPedido(dados.history, { vendedorNome: dados.seller_name, motivoDoFechamento: dados.rejection_reason })
    : [];
  // T-0054: coluna "Faturado" só quando o retorno do ERP trouxe quantidades
  const temFaturado = dados?.items.some((it) => it.quantity_invoiced !== undefined) ?? false;
  // T-0242: cortes, críticas e estágio operacional
  const criticas = o?.criticas_erp ?? [];
  const itensCortados = o?.itens_cortados_erp ?? [];
  const temCortes = itensCortados.length > 0;
  const exibirStepper = Boolean(o && (o.posicao_operacional || enviadoAoErp(o.status)));
  const etapas = o && exibirStepper ? etapasOperacionaisDoPedido({ posicao_operacional: o.posicao_operacional, status: o.status, temCorte: temCortes }) : [];
  // T-0247: gatilho de Frete CIF grátis pela filial do pedido
  const cif = o
    ? avaliarGatilhoCifFilial({
        valorPedidoCents: o.total_cents,
        minimoCifCents: o.filial?.minimo_cif_cents ?? null,
        minimoFaturamentoCents: o.filial?.minimo_faturamento_cents ?? null,
        modalidadePadrao: o.filial?.modalidade_frete_padrao ?? null,
      })
    : null;
  // T-0246: resumo fiscal por fora (ICMS-ST, IPI e Desconto SUFRAMA)
  const vSt = o?.v_icms_st_cents ?? 0;
  const vIpi = o?.v_ipi_cents ?? 0;
  const vSuframa = o?.v_desconto_suframa_cents ?? 0;
  const temImpostos = Boolean(o && (o.v_icms_st_cents != null || o.v_ipi_cents != null || o.v_desconto_suframa_cents != null || vSt > 0 || vIpi > 0 || vSuframa > 0));
  const totalComImpostos = o ? Math.max(0, o.total_cents + vSt + vIpi - vSuframa) : 0;

  return (
    <Drawer
      open={!!order}
      onClose={onClose}
      title={o ? <span className="tabular-nums">{o.tipo === 'orcamento' ? 'Orçamento' : 'Pedido'} {o.number}</span> : 'Pedido'}
      subtitle={o ? `${o.customer_name} · ${o.seller_name}` : undefined}
    >
      {o && (
        <div className="flex flex-col gap-4" data-testid="pedido.detalhe">
          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={o.status} situacaoOrcamento={o.situacao_orcamento} />
            {o.erp_order_code && <span className="text-[12px] text-ink-2">ERP {o.erp_order_code}</span>}
          </div>
          {erroPdf && <Notice tone="danger">{ERRO_IMPRESSAO(erroPdf)}</Notice>}
          {semDocumento && <Notice tone="warning">{MSG_SEM_DOCUMENTO}</Notice>}
          {enviadoAoErp(o.status) && <Notice tone="info">{MSG_CANCELAR_APOS_ENVIO}</Notice>}

          {/* T-0242: stepper horizontal de 4 estágios (posicao_operacional) — zero badge verde, selo só na exceção */}
          {exibirStepper && etapas.length > 0 ? (
            <section className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface p-3 sm:grid-cols-4" aria-label="Estágio operacional do pedido" data-testid="pedido.stepper">
              {etapas.map((st) => (
                <div
                  key={st.id}
                  aria-current={st.estado === 'atual' ? 'step' : undefined}
                  className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 ${
                    st.estado === 'atual'
                      ? 'border-[#1E3350] bg-[#1E3350]/5'
                      : st.estado === 'concluido'
                        ? 'border-line bg-ground/40'
                        : 'border-dashed border-line bg-surface opacity-70'
                  }`}
                >
                  <span
                    className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      st.estado === 'pendente' ? 'bg-line text-ink-2' : 'bg-[#1E3350] text-white'
                    }`}
                  >
                    {st.numero}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-semibold text-ink">
                      <span>{st.titulo}</span>
                      {st.seloExcecao ? (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            st.seloExcecao.tom === 'danger' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900'
                          }`}
                          data-testid={`pedido.stepper.selo.${st.id}`}
                        >
                          {st.seloExcecao.texto}
                        </span>
                      ) : null}
                    </div>
                    {st.subtitulo ? <span className="block text-[11px] text-ink-2">{st.subtitulo}</span> : null}
                  </div>
                </div>
              ))}
            </section>
          ) : null}

          {/* T-0242: críticas estruturadas do pedido (renderizado SOMENTE quando há críticas) */}
          {criticas.length > 0 ? (
            <section className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50/70 p-4" aria-label="Críticas do pedido" data-testid="pedido.criticas">
              <h3 className="m-0 text-[15px] font-bold text-amber-950">Críticas do pedido ({criticas.length})</h3>
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {criticas.map((c, idx) => (
                  <li key={`${c.codigo}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-surface px-3 py-2 text-[13px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-950">{c.codigo}</span>
                      <span className="text-ink">{c.mensagem}</span>
                    </div>
                    <span className={`text-[11px] font-semibold ${c.severidade === 'erro' ? 'text-danger' : 'text-amber-900'}`}>
                      {c.severidade === 'erro' ? 'Bloqueante' : c.severidade === 'aviso' ? 'Atenção' : 'Informativo'}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-surface p-4">
            <Field label="Condição">{o.payment_terms || '—'}</Field>
            <Field label="Recebido">{formatDateTime(o.received_at, tz)}</Field>
            <Field label="Feito sem sinal">{o.created_offline_at ? formatDateTime(o.created_offline_at, tz) : 'Não'}</Field>
            <Field label="Itens">
              {o.items_count} · {o.units} un.
            </Field>
            {o.price_table_name ? <Field label="Tabela de preço">{o.price_table_name}</Field> : null}
            {dados?.cliente?.documento ? <Field label="Documento do cliente">{dados.cliente.documento}</Field> : null}
          </div>

          <div className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-4 text-[15px] tabular-nums">
            <div className="flex justify-between">
              <span className="text-ink-2">Subtotal</span>
              <span>{formatBRL(o.subtotal_cents)}</span>
            </div>
            {(o.surcharge_pct ?? 0) > 0 ? (
              <div className="flex justify-between">
                <span className="text-ink-2">Acréscimo ({formatPct(o.surcharge_pct!)})</span>
                <span>+ {formatBRL(Math.max(0, o.total_cents - o.subtotal_cents))}</span>
              </div>
            ) : (
              <div className="flex justify-between">
                <span className="text-ink-2">Desconto ({formatPct(descontoDoPedidoPct(o.subtotal_cents, o.total_cents))})</span>
                <span>− {formatBRL(o.discount_cents)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-line-2 pt-1.5 text-[20px] font-semibold">
              <span>Total</span>
              <span>{formatBRL(o.total_cents)}</span>
            </div>
          </div>

          {/* T-0247 + T-0246: grade 12 colunas — Frete CIF grátis + Resumo fiscal (impostos por fora) */}
          {(o.freight || o.delivery_address || cif?.configurado || temImpostos) && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {(o.freight || o.delivery_address || cif?.configurado) && (
                <section className={`${temImpostos ? 'lg:col-span-7' : 'lg:col-span-12'} flex flex-col gap-2.5 rounded-xl border border-line bg-surface p-4`} data-testid="pedido.entrega">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="m-0 text-[16px] font-bold">{cif?.configurado ? 'Frete CIF grátis' : 'Frete e entrega'}</h3>
                    {cif?.textoStatus ? (
                      <span
                        className={`text-[13px] font-semibold ${cif.atingido ? 'text-ink' : 'text-amber-900'}`}
                        data-testid="pedido.cif.status"
                      >
                        {cif.textoStatus}
                      </span>
                    ) : null}
                  </div>
                  {cif?.configurado ? (
                    <div className="h-2 w-full overflow-hidden rounded-full bg-ground" role="progressbar" aria-valuenow={cif.progressoPct} aria-valuemin={0} aria-valuemax={100}>
                      <div className="h-full rounded-full bg-[#1E3350] transition-all" style={{ width: `${cif.progressoPct}%` }} />
                    </div>
                  ) : null}
                  {o.freight ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Frete">{textoDaModalidade(o.freight)}</Field>
                      {cif?.configurado && o.filial?.minimo_cif_cents ? <Field label="Mínimo CIF">{formatBRL(o.filial.minimo_cif_cents)}</Field> : null}
                      {textoDaTransportadora(o.freight) ? <Field label="Transportadora">{textoDaTransportadora(o.freight)}</Field> : null}
                    </div>
                  ) : cif?.configurado && o.filial?.minimo_cif_cents ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Mínimo CIF">{formatBRL(o.filial.minimo_cif_cents)}</Field>
                      <Field label="Valor atendido">{formatBRL(o.total_cents)}</Field>
                    </div>
                  ) : null}
                  {textoDoEnderecoEntrega(o.delivery_address) ? (
                    <Field label="Endereço de entrega">
                      {textoDoEnderecoEntrega(o.delivery_address)}
                      {enderecoFoiEditado(o.delivery_address) ? (
                        <span className="ml-2 rounded-md bg-accent-soft px-2 py-0.5 text-[12px] font-semibold text-accent-ink" data-testid="pedido.endereco-editado">
                          {SELO_ENDERECO_EDITADO}
                        </span>
                      ) : null}
                    </Field>
                  ) : null}
                </section>
              )}

              {temImpostos ? (
                <section className={`${o.freight || o.delivery_address || cif?.configurado ? 'lg:col-span-5' : 'lg:col-span-12'} flex flex-col gap-2 rounded-xl border border-line bg-surface p-4 text-[13px] tabular-nums`} data-testid="pedido.resumo-fiscal">
                  <h3 className="m-0 text-[16px] font-bold">Resumo fiscal (impostos por fora)</h3>
                  <div className="flex justify-between">
                    <span className="text-ink-2">Subtotal mercadorias</span>
                    <span className="font-semibold">{formatBRL(o.total_cents)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-2">ICMS-ST</span>
                    <span>{formatBRL(vSt)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-2">IPI</span>
                    <span>{formatBRL(vIpi)}</span>
                  </div>
                  {vSuframa > 0 ? (
                    <div className="flex justify-between">
                      <span className="text-ink-2">Desconto SUFRAMA (ZFM)</span>
                      <span>− {formatBRL(vSuframa)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between border-t border-line pt-2 text-[15px] font-bold">
                    <span>Total com impostos</span>
                    <span data-testid="pedido.resumo-fiscal.total">{formatBRL(totalComImpostos)}</span>
                  </div>
                </section>
              ) : null}
            </div>
          )}

          {(o.situacao_faturamento?.length || dados?.faturamento) && (
            <section className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4" data-testid="pedido.faturamento">
              <h3 className="m-0 text-[17px] font-bold">Faturamento e devolução</h3>
              {(o.situacao_faturamento ?? []).map((l) => (
                <span key={l} className="text-[13px]">
                  {l}
                </span>
              ))}
              {dados?.faturamento && dados.faturamento.notas.length + dados.faturamento.devolucoes.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[420px] border-collapse text-[13px]" data-testid="pedido.notas">
                    <thead>
                      <tr>
                        <th scope="col" className={th}>Nota</th>
                        <th scope="col" className={th}>Tipo</th>
                        <th scope="col" className={th}>Data</th>
                        <th scope="col" className={thNum}>Un.</th>
                        <th scope="col" className={thNum}>Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dados.faturamento.notas.map((n, i) => {
                        const chaveAgrupada = chaveAcessoAgrupada(n.chave_acesso);
                        return (
                        <tr key={`nf-${n.numero ?? i}-${n.faturado_em}`}>
                          <td className={`${td} tabular-nums`}>
                            <span className="whitespace-nowrap">{n.numero ? `${n.numero}${n.serie ? `/${n.serie}` : ''}` : '—'}</span>
                            {chaveAgrupada ? (
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
                                <span data-testid={`pedido.nota-${i}.chave`}>Chave {chaveAgrupada}</span>
                                <Button size="sm" className="!h-11" aria-label={rotuloAcessivelCopiarChave(n.numero)} onClick={() => void copiarChave(n.chave_acesso, i)} data-testid={`pedido.nota-${i}.copiar-chave`}>
                                  {rotuloCopiarChave({ falhou: chaveFalhouNaNota === i, copiada: chaveCopiadaNaNota === i })}
                                </Button>
                              </div>
                            ) : null}
                          </td>
                          <td className={td}>{n.parcial ? 'Faturamento parcial' : 'Faturamento'}</td>
                          <td className={`${td} whitespace-nowrap`}>{formatDateTime(n.faturado_em, tz)}</td>
                          <td className={tdNum}>{n.unidades}</td>
                          <td className={`${tdNum} whitespace-nowrap`}>{n.total_cents === null ? '—' : formatBRL(n.total_cents)}</td>
                        </tr>
                        );
                      })}
                      {dados.faturamento.devolucoes.map((d, i) => (
                        <tr key={`dev-${d.numero}-${i}`}>
                          <td className={`${td} tabular-nums whitespace-nowrap`}>{`${d.numero}${d.serie ? `/${d.serie}` : ''}`}</td>
                          <td className={td}>Devolução</td>
                          <td className={`${td} whitespace-nowrap`}>{formatDateTime(d.emitida_em, tz)}</td>
                          <td className={tdNum}>—</td>
                          <td className={`${tdNum} whitespace-nowrap`}>− {formatBRL(d.total_cents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {detail.isPending && <LoadingBlock label="Carregando itens e histórico…" />}
          {detail.isError && <ErrorBlock message={errorMessage(detail.error)} fallback={MSG_ITENS_INDISPONIVEIS} onRetry={() => void detail.refetch()} />}
          {dados && (
            <>
              <section className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
                <h3 className="m-0 text-[17px] font-bold">Itens ({dados.items.length})</h3>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] border-collapse text-[13px]" data-testid="pedido.itens">
                    <thead>
                      <tr>
                        <th scope="col" className={th}>Código</th>
                        <th scope="col" className={th}>Descrição</th>
                        <th scope="col" className={th}>Medida</th>
                        {temCortes ? (
                          <>
                            <th scope="col" className={thNum}>Qtd pedida</th>
                            <th scope="col" className={thNum}>Qtd atendida</th>
                            <th scope="col" className={thNum}>Corte</th>
                          </>
                        ) : (
                          <th scope="col" className={thNum}>Qtd</th>
                        )}
                        <th scope="col" className={thNum}>Tabela</th>
                        <th scope="col" className={thNum}>Desc./Acr.</th>
                        <th scope="col" className={thNum}>Total</th>
                        {temFaturado && <th scope="col" className={thNum}>Faturado</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {dados.items.map((it, idx) => {
                        const corte = temCortes ? corteDoItemNoPedido(it, idx + 1, itensCortados) : null;
                        return (
                        <tr key={it.id} className={corte?.cortado ? 'bg-amber-50/50' : undefined}>
                          <td className={`${td} font-mono whitespace-nowrap`}>{it.erp_code}</td>
                          <td className={td}>
                            {it.description}
                            {it.application ? <span className="block text-[12px] text-ink-2" data-testid={`aplicacao-${it.erp_code}`}>Aplicação: {it.application}</span> : null}
                            {corte?.cortado && corte.motivo ? <span className="block text-[11px] text-amber-900">{corte.motivo}</span> : null}
                          </td>
                          <td className={`${td} whitespace-nowrap`}>{it.unit_label || 'UN'}</td>
                          {temCortes && corte ? (
                            <>
                              <td className={tdNum}>{quantidadeDoPdf({ quantity: corte.qtdPedida, unit_label: it.unit_label })}</td>
                              <td className={tdNum}>{quantidadeDoPdf({ quantity: corte.qtdAtendida, unit_label: it.unit_label })}</td>
                              <td className={tdNum}>
                                {corte.cortado ? (
                                  <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-950" data-testid={`pedido.item.corte.${it.erp_code}`}>
                                    {quantidadeDoPdf({ quantity: corte.qtdCortada, unit_label: it.unit_label })} · Corte parcial
                                  </span>
                                ) : (
                                  <span className="text-ink-2">0</span>
                                )}
                              </td>
                            </>
                          ) : (
                            <td className={tdNum}>{quantidadeDoPdf(it)}</td>
                          )}
                          <td className={`${tdNum} whitespace-nowrap`}>{formatBRL(it.unit_price_cents)}</td>
                          <td className={`${tdNum} whitespace-nowrap`}>{textoDoAjusteDoItem(it)}</td>
                          <td className={`${tdNum} whitespace-nowrap`}>{formatBRL(it.total_cents)}</td>
                          {temFaturado && <td className={tdNum}>{`${quantidadeDoPdf({ quantity: it.quantity_invoiced ?? 0, unit_label: it.unit_label })} de ${quantidadeDoPdf({ quantity: it.quantity_base ?? it.quantity, unit_label: it.unit_label })}`}</td>}
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4" data-testid="pedido.historico">
                <h3 className="m-0 text-[17px] font-bold">Histórico</h3>
                {/* T-0138 (RN-VEN-30): só tags de status, com data e hora curtas; motivo em 1 linha no Rejeitado e no Cancelado; autor só quando não é o vendedor */}
                <HistoricoEmTags tags={tagsDoHistorico(eventos, { tipo: dados.tipo === 'orcamento' ? 'orcamento' : 'pedido', tz, agora: new Date() })} titulo="Histórico" testId="pedido.historico.tags" />
              </section>
            </>
          )}

          {/* Barra única de ações no rodapé do bloco (MENOS É MAIS — botões sempre embaixo e juntos) */}
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3" data-testid="pedido.rodape-acoes">
            <Button size="sm" variant="primary" disabled={!dados || gerando !== null} title={dados ? undefined : DICA_PDF_SEM_DETALHE} onClick={() => void exportar('customer')} data-testid="pedido.pdf.cliente">
              {gerando === 'customer' ? 'Gerando…' : 'PDF do cliente'}
            </Button>
            <Button size="sm" variant="secondary" disabled={!dados || gerando !== null} title={dados ? undefined : DICA_PDF_SEM_DETALHE} onClick={() => void exportar('bko')} data-testid="pedido.pdf.interno">
              {gerando === 'bko' ? 'Gerando…' : 'PDF interno'}
            </Button>
          </div>
        </div>
      )}
    </Drawer>
  );
}
