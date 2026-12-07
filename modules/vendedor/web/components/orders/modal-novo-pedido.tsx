'use client';

/**
 * Modal "Novo pedido" no BKO Web › Pedidos em 2 etapas:
 *  1. Cliente + Forma de pagamento + Prazo (RN-VEN-24/25 e RN-VEN-48);
 *  2. Aba Itens com botão "Gerar sugestão com IA" (estrelas brilhando) na barra inferior,
 *     inserindo os itens sugeridos diretamente na tabela sem duplicar SKU e permitindo
 *     editar quantidades ou remover itens.
 *
 * Respeita "MENOS É MAIS", "Botões sempre embaixo e juntos" e RN-VEN-42 (área Alertas única).
 */
import { useMemo, useState } from 'react';
import { formatBRL } from '@macuxi/comum';
import type { SugerirItensIaEntrada, SugerirItensIaResposta } from '@macuxi/platform-sdk';
import { errorMessage } from '@macuxi/platform-sdk/web';
import { Button, cx, Dialog, Notice, TableScroll, td, th } from '@macuxi/ui/web';
import {
  mesclarItensSugeridosNoRascunho,
  textoAvisoSugestaoIa,
} from '../../../domain/assistente-ia';
import { validarValorMinimoPrazo } from '../../../domain/pagamento';
import { IconeIaEstrelas } from './icone-ia-estrelas';
import {
  SeletorClientePagamentoWeb,
  type EstadoPagamentoWeb,
} from './seletor-cliente-pagamento-web';

export interface ItemPedidoWeb {
  chave: string;
  product_id: string;
  sku: string;
  nome: string;
  unidade: string;
  quantidade: number;
  preco_unitario_cents: number;
}

export interface PropsModalNovoPedidoWeb {
  aberto: boolean;
  iaDisponivel: boolean;
  onFechar: () => void;
  onSugerirItens: (entrada: SugerirItensIaEntrada) => Promise<SugerirItensIaResposta>;
  etapaInicial?: 'cliente' | 'itens';
  pagamentoInicial?: EstadoPagamentoWeb;
  itensIniciais?: readonly ItemPedidoWeb[];
}

const PAGAMENTO_VAZIO: EstadoPagamentoWeb = {
  cliente: null,
  forma: null,
  prazo: null,
};

/** Mescla itens sugeridos da API na lista do modal preservando itens atuais e sem duplicar SKU. */
export function mesclarItensSugeridosWeb(
  atuais: readonly ItemPedidoWeb[],
  sugeridos: SugerirItensIaResposta['itens'],
): { itens: ItemPedidoWeb[]; adicionados: number } {
  const mapaAtual: Record<string, number> = {};
  for (const it of atuais) {
    if (it.quantidade > 0) mapaAtual[it.chave] = it.quantidade;
  }
  const res = mesclarItensSugeridosNoRascunho(mapaAtual, sugeridos);
  if (res.adicionados === 0) return { itens: [...atuais], adicionados: 0 };

  const chavesExistentes = new Set(atuais.map((i) => i.chave));
  const novos: ItemPedidoWeb[] = [...atuais];
  const porProduto = new Map(sugeridos.map((s) => [s.product_id, s]));

  for (const [chave, qtd] of Object.entries(res.linhas)) {
    if (chavesExistentes.has(chave) || qtd <= 0) continue;
    const pid = chave.includes('@') ? chave.slice(0, chave.indexOf('@')) : chave;
    const s = porProduto.get(pid);
    if (!s) continue;
    novos.push({
      chave,
      product_id: s.product_id,
      sku: s.sku,
      nome: s.nome,
      unidade: s.unidade,
      quantidade: qtd,
      preco_unitario_cents: s.preco_unitario_cents,
    });
  }
  return { itens: novos, adicionados: res.adicionados };
}

export function ModalNovoPedidoWeb({
  aberto,
  iaDisponivel,
  onFechar,
  onSugerirItens,
  etapaInicial = 'cliente',
  pagamentoInicial,
  itensIniciais,
}: PropsModalNovoPedidoWeb) {
  const [etapa, setEtapa] = useState<'cliente' | 'itens'>(etapaInicial);
  const [pagamento, setPagamento] = useState<EstadoPagamentoWeb>(pagamentoInicial ?? PAGAMENTO_VAZIO);
  const [itens, setItens] = useState<ItemPedidoWeb[]>(() => [...(itensIniciais ?? [])]);
  const [sugerindo, setSugerindo] = useState(false);
  const [avisoCurto, setAvisoCurto] = useState<string | null>(null);
  const [alertasIa, setAlertasIa] = useState<string[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  const selecaoCompleta = Boolean(pagamento.cliente && pagamento.forma && pagamento.prazo);

  const totalCents = useMemo(
    () => itens.reduce((acc, it) => acc + Math.round(it.quantidade * it.preco_unitario_cents), 0),
    [itens],
  );

  const elegibilidadePrazo = useMemo(() => {
    if (!pagamento.prazo) return null;
    const min = pagamento.prazo.valor_minimo_cents ?? 0;
    if (min <= 0) return null;
    return validarValorMinimoPrazo(pagamento.prazo, totalCents);
  }, [pagamento.prazo, totalCents]);

  const limparEFechar = () => {
    setEtapa(etapaInicial);
    setPagamento(pagamentoInicial ?? PAGAMENTO_VAZIO);
    setItens([...(itensIniciais ?? [])]);
    setAvisoCurto(null);
    setAlertasIa([]);
    setErro(null);
    onFechar();
  };

  const gerarSugestao = async () => {
    if (!pagamento.cliente || !pagamento.forma || !pagamento.prazo || sugerindo) return;
    setSugerindo(true);
    setErro(null);
    setAvisoCurto(null);
    try {
      const res = await onSugerirItens({
        cliente_id: pagamento.cliente.id,
        forma_pagamento_id: pagamento.forma.id,
        prazo_pagamento_id: pagamento.prazo.id,
        itens_atuais: itens
          .filter((it) => it.quantidade > 0)
          .map((it) => ({
            product_id: it.product_id,
            unidade: it.unidade,
            quantidade: it.quantidade,
          })),
        ...(pagamento.cliente.filial_id ? { filial_id: pagamento.cliente.filial_id } : {}),
        origem_app: 'bko',
      });
      const mescla = mesclarItensSugeridosWeb(itens, res.itens);
      setItens(mescla.itens);
      setAlertasIa(res.alertas);
      setAvisoCurto(textoAvisoSugestaoIa(mescla.adicionados));
    } catch (e) {
      setErro(errorMessage(e));
    } finally {
      setSugerindo(false);
    }
  };

  const alterarQuantidade = (chave: string, valor: string) => {
    const num = Number(valor.replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0) return;
    setItens((lista) => lista.map((it) => (it.chave === chave ? { ...it, quantidade: num } : it)));
  };

  const removerItem = (chave: string) => {
    setItens((lista) => lista.filter((it) => it.chave !== chave));
  };

  const footer =
    etapa === 'cliente' ? (
      <div className="flex w-full flex-wrap items-center justify-between gap-2" data-testid="novo-pedido-web.rodape">
        <Button
          variant="primary"
          disabled={!selecaoCompleta}
          data-testid="novo-pedido-web.avancar-itens"
          onClick={() => {
            setErro(null);
            setEtapa('itens');
          }}
        >
          Continuar para itens
        </Button>
        <Button data-testid="novo-pedido-web.fechar" onClick={limparEFechar}>
          Fechar
        </Button>
      </div>
    ) : (
      <div className="flex w-full flex-wrap items-center justify-between gap-2" data-testid="novo-pedido-web.rodape">
        <div className="flex flex-wrap items-center gap-2">
          {iaDisponivel && (
            <Button
              variant="primary"
              disabled={sugerindo}
              data-testid="novo-pedido-web.sugerir-ia"
              onClick={() => void gerarSugestao()}
            >
              <span className="inline-flex items-center gap-1.5">
                <IconeIaEstrelas size={15} />
                <span>{sugerindo ? 'Gerando sugestão…' : 'Gerar sugestão com IA'}</span>
              </span>
            </Button>
          )}
          <Button
            data-testid="novo-pedido-web.voltar"
            disabled={sugerindo}
            onClick={() => setEtapa('cliente')}
          >
            Voltar
          </Button>
        </div>
        <Button data-testid="novo-pedido-web.fechar" onClick={limparEFechar}>
          Fechar
        </Button>
      </div>
    );

  return (
    <Dialog
      open={aberto}
      onClose={limparEFechar}
      title={etapa === 'cliente' ? 'Novo pedido · Cliente e pagamento' : 'Novo pedido · Itens'}
      largura="larga"
      footer={footer}
    >
      <div className="flex flex-col gap-3" data-testid="novo-pedido-web.conteudo">
        <div className="flex items-center gap-2 text-[12px] font-semibold" data-testid="novo-pedido-web.etapas">
          <span className={etapa === 'cliente' ? 'text-accent-ink' : 'text-ink-2'}>1. Cliente e pagamento</span>
          <span aria-hidden="true" className="text-ink-3">›</span>
          <span className={etapa === 'itens' ? 'text-accent-ink' : 'text-ink-2'}>
            2. Itens ({itens.length})
          </span>
        </div>

        {erro && (
          <Notice tone="danger" onClose={() => setErro(null)}>
            {erro}
          </Notice>
        )}

        {etapa === 'cliente' ? (
          <SeletorClientePagamentoWeb
            aberto={aberto}
            prefixoTestId="novo-pedido-web"
            estado={pagamento}
            onMudar={(proximo) => {
              setPagamento(proximo);
              setErro(null);
            }}
          />
        ) : (
          <div className="flex flex-col gap-3" data-testid="novo-pedido-web.aba-itens">
            {pagamento.cliente && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-ground px-3 py-2 text-[13px]">
                <div>
                  <span className="font-semibold text-ink">{pagamento.cliente.nome}</span>
                  {pagamento.cliente.codigo && (
                    <span className="ml-2 text-ink-2">Cód. {pagamento.cliente.codigo}</span>
                  )}
                </div>
                <div className="text-[12px] text-ink-2">
                  {pagamento.forma?.nome}
                  {pagamento.prazo ? ` · ${pagamento.prazo.descricao}` : ''}
                </div>
              </div>
            )}

            {avisoCurto && (
              <Notice tone="success" onClose={() => setAvisoCurto(null)}>
                {avisoCurto}
              </Notice>
            )}

            {/* RN-VEN-42: alertas exclusivamente na área Alertas: */}
            {(alertasIa.length > 0 || (elegibilidadePrazo && !elegibilidadePrazo.elegivel)) && (
              <div
                data-testid="novo-pedido-web.alertas"
                className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-[12px] text-warning"
                role="alert"
              >
                <span className="font-semibold">Alertas: </span>
                {[
                  ...alertasIa,
                  ...(elegibilidadePrazo && !elegibilidadePrazo.elegivel
                    ? [`Faltam ${formatBRL(elegibilidadePrazo.faltante_cents)} para atingir o valor mínimo deste prazo (${formatBRL(elegibilidadePrazo.valor_minimo_cents)}).`]
                    : []),
                ].join(' · ')}
              </div>
            )}

            {itens.length === 0 ? (
              <div
                className="rounded-md border border-dashed border-line bg-surface p-6 text-center text-[13px] text-ink-2"
                data-testid="novo-pedido-web.itens-vazio"
              >
                {iaDisponivel
                  ? 'Nenhum item adicionado ainda. Use "Gerar sugestão com IA" no rodapé para preencher o mix recomendado.'
                  : 'Nenhum item adicionado ainda.'}
              </div>
            ) : (
              <TableScroll minWidth={640}>
                <table className="w-full table-auto border-collapse text-[13px]" data-testid="novo-pedido-web.tabela-itens">
                  <thead>
                    <tr>
                      <th className={cx(th, 'w-[1%] whitespace-nowrap text-left')}>Código</th>
                      <th className={cx(th, 'text-left')}>Produto</th>
                      <th className={cx(th, 'w-[1%] whitespace-nowrap text-left')}>Medida</th>
                      <th className={cx(th, 'w-[96px] text-right whitespace-nowrap')}>Qtd</th>
                      <th className={cx(th, 'text-right whitespace-nowrap')}>Preço</th>
                      <th className={cx(th, 'text-right whitespace-nowrap')}>Subtotal</th>
                      <th className={cx(th, 'w-[1%] whitespace-nowrap text-right')}>Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itens.map((it) => {
                      const subtotal = Math.round(it.quantidade * it.preco_unitario_cents);
                      return (
                        <tr key={it.chave} data-testid={`novo-pedido-web.item-${it.sku}`}>
                          <td className={cx(td, 'w-[1%] whitespace-nowrap font-mono text-[12px] text-ink-2')}>{it.sku}</td>
                          <td className={td}>{it.nome}</td>
                          <td className={cx(td, 'w-[1%] whitespace-nowrap text-ink-2')}>{it.unidade}</td>
                          <td className={cx(td, 'text-right')}>
                            <input
                              type="number"
                              min={1}
                              step={1}
                              aria-label={`Quantidade de ${it.nome}`}
                              data-testid={`novo-pedido-web.qtd-${it.sku}`}
                              value={it.quantidade}
                              onChange={(e) => alterarQuantidade(it.chave, e.target.value)}
                              className="w-20 rounded border border-line bg-surface px-2 py-1 text-right tabular-nums text-[13px] text-ink outline-none focus:border-accent"
                            />
                          </td>
                          <td className={cx(td, 'text-right tabular-nums whitespace-nowrap')}>
                            {formatBRL(it.preco_unitario_cents)}
                          </td>
                          <td className={cx(td, 'text-right tabular-nums whitespace-nowrap font-semibold')}>
                            {formatBRL(subtotal)}
                          </td>
                          <td className={cx(td, 'text-right whitespace-nowrap')}>
                            <button
                              type="button"
                              data-testid={`novo-pedido-web.remover-${it.sku}`}
                              onClick={() => removerItem(it.chave)}
                              className="text-[12px] font-medium text-danger hover:underline"
                            >
                              Remover
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-line bg-ground">
                      <td colSpan={5} className={cx(td, 'text-right font-semibold')}>Total</td>
                      <td className={cx(td, 'text-right tabular-nums font-bold')} data-testid="novo-pedido-web.total">
                        {formatBRL(totalCents)}
                      </td>
                      <td className={td} />
                    </tr>
                  </tfoot>
                </table>
              </TableScroll>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
