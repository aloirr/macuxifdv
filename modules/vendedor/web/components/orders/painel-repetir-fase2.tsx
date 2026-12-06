'use client';

import { useEffect, useMemo, useState } from 'react';
import { formatBRL } from '@macuxi/comum';
import { SimilaresProdutoSaidaSchema, type SimilaresProdutoSaida } from '@macuxi/catalogo/contracts';
import { usePode } from '@macuxi/platform-sdk/react';
import { api } from '@macuxi/platform-sdk/web';
import { Badge, Button, Panel } from '@macuxi/ui/web';
import { SimularImpostosVendedorSaidaSchema, type SimularImpostosVendedorSaida } from '../../../contracts';
import { avaliarGatilhoCifFilial } from '../../../domain/cif-filial';
import { simularImpostosPedidoLocal } from '../../../domain/impostos';
import { formatarPrevisaoChegada, ordenarSimilaresEmEstoque } from '../../../domain/similares-previsao';

export interface ItemRepeticaoWeb {
  produto_id?: string | null;
  produto_codigo: string;
  descricao: string;
  quantidade: number;
  unidade: string;
  preco_unitario_cents: number;
}

interface PacoteRepeticao {
  clienteId?: string;
  filialId?: string | null;
  minimoCifCents?: number | null;
  minimoFaturamentoCents?: number | null;
  itens: ItemRepeticaoWeb[];
}

const CHAVE_STORAGE = 'macuxi.repetir_itens_pedido';

function lerPacoteRepeticao(): PacoteRepeticao | null {
  if (typeof window === 'undefined') return null;
  try {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('repetir') !== '1') return null;
    const bruto = window.sessionStorage?.getItem(CHAVE_STORAGE);
    if (!bruto) return null;
    const parsed = JSON.parse(bruto) as Partial<PacoteRepeticao>;
    if (!Array.isArray(parsed.itens) || parsed.itens.length === 0) return null;
    return {
      clienteId: typeof parsed.clienteId === 'string' ? parsed.clienteId : qs.get('clienteId') ?? undefined,
      filialId: typeof parsed.filialId === 'string' ? parsed.filialId : null,
      minimoCifCents: typeof parsed.minimoCifCents === 'number' ? parsed.minimoCifCents : null,
      minimoFaturamentoCents: typeof parsed.minimoFaturamentoCents === 'number' ? parsed.minimoFaturamentoCents : null,
      itens: parsed.itens
        .filter((it) => it && typeof it.quantidade === 'number' && it.quantidade > 0)
        .map((it) => ({
          produto_id: it.produto_id ?? null,
          produto_codigo: String(it.produto_codigo ?? ''),
          descricao: String(it.descricao ?? it.produto_codigo ?? 'Item'),
          quantidade: Number(it.quantidade),
          unidade: String(it.unidade ?? 'UN'),
          preco_unitario_cents: Math.max(0, Math.round(Number(it.preco_unitario_cents ?? 0))),
        })),
    };
  } catch {
    return null;
  }
}

/**
 * Painel da Fase 2 (T-0244, T-0245, T-0246, T-0247) no BKO Web:
 * aberto quando o vendedor/assistente clica em "Repetir itens no pedido (N)" na tela Cliente 360 › Notas fiscais e itens.
 * Regra 7: oculto quando o usuário não tem `pedido.criar` (Promotor nunca vê nem acessa).
 * Regra visual (MENOS É MAIS): largura 100% em 12 colunas, zero badge verde, selo apenas em exceção ("Sem estoque"),
 * e barra única de botões no rodapé.
 */
export function PainelRepetirFase2() {
  const podeCriar = usePode('pedido.criar');
  const [pacote, setPacote] = useState<PacoteRepeticao | null>(() => lerPacoteRepeticao());
  const [similaresPorProduto, setSimilaresPorProduto] = useState<Record<string, SimilaresProdutoSaida>>({});
  const [simulacaoApi, setSimulacaoApi] = useState<SimularImpostosVendedorSaida | null>(null);
  const [simulandoImpostos, setSimulandoImpostos] = useState(false);

  const itens = useMemo(() => pacote?.itens ?? [], [pacote]);

  // T-0245: consulta estoque, previsão de chegada e similares para cada item com produto_id
  useEffect(() => {
    if (!podeCriar || itens.length === 0) return;
    let ativo = true;
    const ids = [...new Set(itens.map((i) => i.produto_id).filter((id): id is string => Boolean(id)))];
    if (ids.length === 0) return;
    void Promise.all(
      ids.map(async (produtoId) => {
        try {
          const qs = new URLSearchParams();
          if (pacote?.filialId) qs.set('filial_id', pacote.filialId);
          if (pacote?.clienteId) qs.set('cliente_id', pacote.clienteId);
          const sufixo = qs.toString() ? `?${qs.toString()}` : '';
          const raw = await api<unknown>(`/catalogo/produtos/${produtoId}/similares${sufixo}`);
          const parsed = SimilaresProdutoSaidaSchema.safeParse(raw);
          return parsed.success ? ([produtoId, parsed.data] as const) : null;
        } catch {
          return null;
        }
      }),
    ).then((resultados) => {
      if (!ativo) return;
      const mapa: Record<string, SimilaresProdutoSaida> = {};
      for (const r of resultados) {
        if (r) mapa[r[0]] = r[1];
      }
      setSimilaresPorProduto(mapa);
    });
    return () => {
      ativo = false;
    };
  }, [podeCriar, itens, pacote?.filialId, pacote?.clienteId]);

  const subtotalCents = useMemo(
    () => itens.reduce((acc, it) => acc + Math.round(it.preco_unitario_cents * it.quantidade), 0),
    [itens],
  );

  // T-0246: simulação local offline-first sempre disponível; botão ou efeito consulta API para confirmar ST/IPI/SUFRAMA
  const simulacaoLocal = useMemo(
    () =>
      simularImpostosPedidoLocal({
        itens: itens.map((it, idx) => ({
          sequencia: idx + 1,
          produto_id: it.produto_id ?? undefined,
          produto_codigo: it.produto_codigo,
          quantidade: it.quantidade,
          subtotal_cents: Math.round(it.preco_unitario_cents * it.quantidade),
        })),
      }),
    [itens],
  );

  const resumoImpostos = simulacaoApi ?? simulacaoLocal;

  // T-0247: regra da filial e gatilho de Frete CIF grátis
  const cif = useMemo(
    () =>
      avaliarGatilhoCifFilial({
        valorPedidoCents: subtotalCents,
        minimoCifCents: pacote?.minimoCifCents ?? null,
        minimoFaturamentoCents: pacote?.minimoFaturamentoCents ?? null,
      }),
    [subtotalCents, pacote?.minimoCifCents, pacote?.minimoFaturamentoCents],
  );

  const simularImpostosOnline = async () => {
    if (!podeCriar || itens.length === 0) return;
    setSimulandoImpostos(true);
    try {
      const raw = await api<unknown>('/vendedor/pedidos/simular-impostos', {
        method: 'POST',
        body: {
          cliente_id: pacote?.clienteId,
          filial_id: pacote?.filialId ?? undefined,
          itens: itens.map((it, idx) => ({
            sequencia: idx + 1,
            produto_id: it.produto_id ?? undefined,
            produto_codigo: it.produto_codigo,
            quantidade: it.quantidade,
            subtotal_cents: Math.round(it.preco_unitario_cents * it.quantidade),
          })),
        },
      });
      const parsed = SimularImpostosVendedorSaidaSchema.safeParse(raw);
      if (parsed.success) setSimulacaoApi(parsed.data);
    } catch {
      // mantém fallback local sem travar a tela
    } finally {
      setSimulandoImpostos(false);
    }
  };

  if (!podeCriar || !pacote || itens.length === 0) return null;

  const trocarPorSimilar = (idxOrigem: number, similar: SimilaresProdutoSaida['similares'][number]) => {
    setPacote((atual) => {
      if (!atual) return null;
      const prox = [...atual.itens];
      const orig = prox[idxOrigem];
      if (!orig) return atual;
      prox[idxOrigem] = {
        produto_id: similar.produto_id,
        produto_codigo: similar.sku,
        descricao: similar.nome,
        quantidade: orig.quantidade,
        unidade: similar.unidade || orig.unidade,
        preco_unitario_cents: similar.preco_cents ?? orig.preco_unitario_cents,
      };
      return { ...atual, itens: prox };
    });
    setSimulacaoApi(null);
  };

  const fechar = () => {
    try {
      window.sessionStorage?.removeItem(CHAVE_STORAGE);
      const url = new URL(window.location.href);
      url.searchParams.delete('repetir');
      url.searchParams.delete('clienteId');
      window.history.replaceState(window.history.state, '', url.pathname + url.search);
    } catch {
      // ignora em ambiente sem history
    }
    setPacote(null);
  };

  const itensSemEstoque = itens
    .map((it, idx) => ({ it, idx, info: it.produto_id ? similaresPorProduto[it.produto_id] : undefined }))
    .filter((x) => x.info && x.info.quantidade_base !== null && x.info.quantidade_base <= 0);

  return (
    <section className="mb-4" data-testid="pedidos.repetir-fase2">
      <Panel title={`Itens repetidos da nota fiscal (${itens.length})`}>
        <div className="flex flex-col gap-4">
          {/* Tabela Modelo 1: itens repetidos */}
          <div className="overflow-x-auto rounded-md border border-line">
            <table className="w-full border-collapse text-[13px]">
              <thead className="border-b border-line bg-ground/70 text-[11px] uppercase tracking-wide text-ink-2">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Código</th>
                  <th className="px-3 py-2 text-left font-semibold">Produto</th>
                  <th className="px-3 py-2 text-right font-semibold">Qtd</th>
                  <th className="px-3 py-2 text-right font-semibold">Unitário</th>
                  <th className="px-3 py-2 text-right font-semibold">Subtotal</th>
                  <th className="px-3 py-2 text-left font-semibold">Estoque</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {itens.map((it, idx) => {
                  const info = it.produto_id ? similaresPorProduto[it.produto_id] : undefined;
                  const semEstoque = info !== undefined && info.quantidade_base !== null && info.quantidade_base <= 0;
                  const prev = semEstoque ? formatarPrevisaoChegada({ ...info, unidade: it.unidade }) : null;
                  return (
                    <tr key={`${it.produto_codigo}-${idx}`}>
                      <td className="px-3 py-2 font-mono text-[12px] text-ink-2">{it.produto_codigo || '—'}</td>
                      <td className="px-3 py-2 text-ink">{it.descricao}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{it.quantidade} {it.unidade}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatBRL(it.preco_unitario_cents)}</td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums">
                        {formatBRL(Math.round(it.preco_unitario_cents * it.quantidade))}
                      </td>
                      <td className="px-3 py-2">
                        {semEstoque ? (
                          <div className="flex flex-col gap-0.5">
                            <Badge tone="warning">Sem estoque</Badge>
                            {prev ? (
                              <span className="text-[11px] text-ink-2">
                                {prev.titulo}{prev.subtitulo ? ` · ${prev.subtitulo}` : ''}
                              </span>
                            ) : null}
                          </div>
                        ) : info && info.quantidade_base !== null ? (
                          <span className="text-[12px] text-ink-2 tabular-nums">{info.quantidade_base} {it.unidade}</span>
                        ) : (
                          <span className="text-[12px] text-ink-2">Disponível</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* T-0245: Produtos similares em estoque quando algum item estiver sem saldo */}
          {itensSemEstoque.map(({ it, idx, info }) => {
            const lista = ordenarSimilaresEmEstoque(info?.similares ?? []);
            if (lista.length === 0) return null;
            return (
              <div key={`sim-${idx}`} className="rounded-md border border-line bg-surface p-3" data-testid={`pedidos.repetir.similares.${idx}`}>
                <div className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-2">
                  Produtos similares em estoque para {it.produto_codigo} · {it.descricao}
                </div>
                <table className="w-full border-collapse text-[13px]">
                  <thead className="border-b border-line text-[11px] uppercase tracking-wide text-ink-2">
                    <tr>
                      <th className="py-1.5 text-left font-semibold">Código</th>
                      <th className="py-1.5 text-left font-semibold">Produto</th>
                      <th className="py-1.5 text-right font-semibold">Saldo</th>
                      <th className="py-1.5 text-right font-semibold">Preço</th>
                      <th className="py-1.5 text-right font-semibold">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {lista.map((sim) => (
                      <tr key={sim.produto_id}>
                        <td className="py-1.5 font-mono text-[12px] text-ink-2">{sim.sku}</td>
                        <td className="py-1.5 text-ink">
                          {sim.nome}{sim.marca ? ` · ${sim.marca}` : ''}
                          {sim.motivo ? <span className="ml-1.5 text-[11px] text-ink-2">({sim.motivo})</span> : null}
                        </td>
                        <td className="py-1.5 text-right tabular-nums">{sim.quantidade_base} {sim.unidade}</td>
                        <td className="py-1.5 text-right tabular-nums">{sim.preco_cents !== null ? formatBRL(sim.preco_cents) : '—'}</td>
                        <td className="py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => trocarPorSimilar(idx, sim)}
                            className="text-[12px] font-semibold text-accent-ink underline-offset-2 hover:underline"
                            data-testid={`pedidos.repetir.trocar.${sim.produto_id}`}
                          >
                            Trocar por similar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}

          {/* T-0247 + T-0246: 12 colunas lado a lado — Regra da filial / Frete CIF grátis + Simulação fiscal */}
          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-12 rounded-md border border-line bg-ground/40 p-3 md:col-span-6" data-testid="pedidos.repetir.cif">
              <div className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-ink-2">
                Regra da filial e Frete CIF grátis
              </div>
              {cif.configurado ? (
                <>
                  <div className="mb-2 text-[13px] font-semibold text-ink">{cif.textoStatus}</div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-line">
                    <div className="h-full bg-brand-700" style={{ width: `${cif.progressoPct}%` }} />
                  </div>
                  <div className="mt-1.5 text-[12px] text-ink-2 tabular-nums">
                    Pedido atual: {formatBRL(subtotalCents)} · Mínimo CIF: {formatBRL(pacote.minimoCifCents ?? 0)}
                  </div>
                </>
              ) : (
                <div className="text-[13px] text-ink-2">
                  Pedido atual: <strong className="text-ink tabular-nums">{formatBRL(subtotalCents)}</strong> · Sem gatilho mínimo de Frete CIF configurado para a filial.
                </div>
              )}
              {cif.abaixoMinimoFaturamento ? (
                <div className="mt-2">
                  <Badge tone="warning">Faltam {formatBRL(cif.faltaFaturamentoCents)} para o mínimo de faturamento</Badge>
                </div>
              ) : null}
            </div>

            <div className="col-span-12 rounded-md border border-line bg-ground/40 p-3 md:col-span-6" data-testid="pedidos.repetir.impostos">
              <div className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-ink-2">
                Resumo fiscal (impostos por fora)
              </div>
              <dl className="grid grid-cols-2 gap-y-1 text-[13px]">
                <dt className="text-ink-2">Subtotal</dt>
                <dd className="text-right tabular-nums text-ink">{formatBRL(resumoImpostos.subtotal_mercadorias_cents)}</dd>
                <dt className="text-ink-2">ICMS-ST</dt>
                <dd className="text-right tabular-nums text-ink">{formatBRL(resumoImpostos.v_icms_st_cents)}</dd>
                <dt className="text-ink-2">IPI</dt>
                <dd className="text-right tabular-nums text-ink">{formatBRL(resumoImpostos.v_ipi_cents)}</dd>
                <dt className="text-ink-2">Desconto SUFRAMA (ZFM)</dt>
                <dd className="text-right tabular-nums text-ink">
                  {resumoImpostos.v_desconto_suframa_cents > 0 ? `− ${formatBRL(resumoImpostos.v_desconto_suframa_cents)}` : formatBRL(0)}
                </dd>
                <dt className="border-t border-line pt-1 font-semibold text-ink">Total estimado com impostos</dt>
                <dd className="border-t border-line pt-1 text-right font-semibold tabular-nums text-ink">
                  {formatBRL(resumoImpostos.total_com_impostos_cents)}
                </dd>
              </dl>
            </div>
          </div>

          {/* Barra única de botões no rodapé (MENOS É MAIS) */}
          <div className="flex flex-wrap items-center justify-start gap-2 border-t border-line pt-3" data-testid="pedidos.repetir.rodape">
            <Button variant="primary" size="sm" onClick={() => void simularImpostosOnline()} disabled={simulandoImpostos} data-testid="pedidos.repetir.simular-impostos">
              {simulandoImpostos ? 'Simulando impostos…' : 'Simular impostos'}
            </Button>
            <Button size="sm" onClick={fechar} data-testid="pedidos.repetir.fechar">
              Fechar seleção
            </Button>
          </div>
        </div>
      </Panel>
    </section>
  );
}
