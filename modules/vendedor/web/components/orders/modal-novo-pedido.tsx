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
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatBRL } from '@macuxi/comum';
import { formatarQuantidade, quantidadeBase, somarQuantidades, totalDaLinhaCents } from '@macuxi/comum/quantidade';
import type { RascunhoOrcamentoIaResposta, SugerirItensIaEntrada, SugerirItensIaResposta } from '@macuxi/platform-sdk';
import { errorMessage } from '@macuxi/platform-sdk/web';
import { Button, CLASSE_CAMPO, ConfirmarPerigo, cx, Dialog, MenuAcoes, Notice, TableScroll, td, th } from '@macuxi/ui/web';
import {
  avisosComMinimoPrazoIa,
  mesclarItensSugeridosNoRascunho,
  ORIENTACAO_OPCOES_IA,
  textoAvisoSugestaoIa,
  valoresDaSugestaoConferem,
} from '../../../domain/assistente-ia';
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
  embalagem_rotulo?: string;
  justificativa_curta?: string;
  quantidade: number;
  preco_unitario_cents: number;
  estoque_disponivel_base?: number | null;
  estoque_suficiente?: boolean;
  fator_embalagem?: number;
  /** O SDK anterior descarta o campo adicional. Sem oferta de faixas, a quantidade fica em leitura. */
  faixas_de_preco?: readonly { quantidade_minima: number; preco_cents: number }[];
}

/** A edição manual usa exclusivamente as faixas da última oferta autorizada para esse cliente e prazo. */
export function atualizarQuantidadeSugerida(item: ItemPedidoWeb, quantidade: number): ItemPedidoWeb {
  if (!Number.isSafeInteger(quantidade) || quantidade < 1 || quantidade > 1_000_000) return item;
  const faixa = item.faixas_de_preco?.filter((f) => f.quantidade_minima <= quantidade)
    .sort((a, b) => b.quantidade_minima - a.quantidade_minima)[0];
  if (!faixa || !Number.isSafeInteger(faixa.preco_cents * quantidade)) return item;
  return { ...item, quantidade, preco_unitario_cents: faixa.preco_cents };
}

export interface PropsModalNovoPedidoWeb {
  aberto: boolean;
  iaDisponivel: boolean;
  onFechar: () => void;
  onSugerirItens: (entrada: SugerirItensIaEntrada) => Promise<SugerirItensIaResposta>;
  etapaInicial?: 'cliente' | 'itens';
  pagamentoInicial?: EstadoPagamentoWeb;
  itensIniciais?: readonly ItemPedidoWeb[];
  alertasIniciais?: RascunhoOrcamentoIaResposta['alertas'];
  foraDoTotal?: readonly string[];
  onAjustar?: () => void;
  onDescartar?: () => void;
  pagamentoAlterado?: boolean;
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
  type SugestaoComFaixas = SugerirItensIaResposta['itens'][number] & Pick<ItemPedidoWeb, 'faixas_de_preco'>;
  const porProduto = new Map<string, SugestaoComFaixas>();
  for (const s of sugeridos) if (!porProduto.has(s.product_id)) porProduto.set(s.product_id, s);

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
      embalagem_rotulo: chave.includes('@') ? `${s.unidade} c/ ${s.caixa_master_quantidade}` : s.unidade,
      quantidade: qtd,
      preco_unitario_cents: s.preco_unitario_cents,
      faixas_de_preco: s.faixas_de_preco,
      estoque_disponivel_base: s.estoque_disponivel_base,
      fator_embalagem: chave.includes('@') ? s.caixa_master_quantidade ?? 1 : 1,
    });
  }
  return { itens: novos, adicionados: res.adicionados };
}

export function totalDosItensWeb(itens: readonly ItemPedidoWeb[]) {
  return itens.reduce((total, i) => total + totalDaLinhaCents(i.preco_unitario_cents, i.quantidade), 0);
}

/** RN-VEN-20: um só saldo por produto, mesmo quando vendido por unidade e por caixa. */
function avisosDeEstoqueWeb(itens: readonly ItemPedidoWeb[]) {
  const totais = new Map<string, number>();
  for (const i of itens) {
    const qtd = quantidadeBase(i.quantidade, i.fator_embalagem ?? 1);
    totais.set(i.product_id, somarQuantidades(totais.get(i.product_id) ?? 0, qtd));
  }
  const conferir = new Set<string>();
  const faltas = new Set<string>();
  for (const i of itens) {
    if (i.estoque_disponivel_base != null) {
      if (i.estoque_disponivel_base < totais.get(i.product_id)!) faltas.add(i.sku);
    } else if (i.estoque_suficiente === false) conferir.add(i.sku);
  }
  return [
    ...(faltas.size ? ['Quantidade acima do estoque da filial — ' + [...faltas].join(', ') + '.'] : []),
    ...(conferir.size ? ['Confira o estoque na filial — ' + [...conferir].join(', ') + '.'] : []),
  ];
}

/** Bloqueio, títulos em aberto e cadastro incompleto continuam válidos após editar os itens. */
export function avisosDaRevisaoWeb({
  alertas, alterado, pagamentoAlterado, sugestao, opcoes, minimo, total, itens = [],
}: {
  alertas: RascunhoOrcamentoIaResposta['alertas'];
  alterado: boolean;
  pagamentoAlterado: boolean;
  sugestao: readonly string[];
  itens?: readonly ItemPedidoWeb[];
  opcoes: readonly string[];
  minimo?: number;
  total: number;
}) {
  const creditoAtualizado = sugestao.some((s) => /crédito disponível/iu.test(s));
  const atuais = alertas
    .filter((a) => !(a.tipo === 'credito' && creditoAtualizado))
    .filter((a) => (!alterado && !pagamentoAlterado) || a.tipo === 'inadimplencia' || a.tipo === 'cadastro_incompleto')
    .map((a) => a.mensagem);
  if (pagamentoAlterado) return avisosComMinimoPrazoIa([...atuais, 'Confira o pagamento em Ajustar.']);
  if (alterado) atuais.push(...avisosDeEstoqueWeb(itens));
  return avisosComMinimoPrazoIa([...atuais, ...sugestao].filter((a) => !opcoes.includes(a.trim())), minimo, total);
}

export function conferirSugestaoWeb(
  atuais: readonly ItemPedidoWeb[],
  resposta: Pick<SugerirItensIaResposta, 'itens' | 'resumo'>,
) {
  const mescla = mesclarItensSugeridosWeb(atuais, resposta.itens);
  if (mescla.adicionados !== resposta.itens.length ||
      !valoresDaSugestaoConferem(totalDosItensWeb(atuais), totalDosItensWeb(mescla.itens), resposta.itens, resposta.resumo)) {
    throw new Error('Os preços mudaram. Confira os itens antes de tentar novamente.');
  }
  return mescla;
}

export function ModalNovoPedidoWeb({
  aberto,
  iaDisponivel,
  onFechar,
  onSugerirItens,
  etapaInicial = 'cliente',
  pagamentoInicial,
  itensIniciais,
  alertasIniciais = [],
  foraDoTotal = [],
  onAjustar,
  onDescartar,
  pagamentoAlterado = false,
}: PropsModalNovoPedidoWeb) {
  const [etapa, setEtapa] = useState<'cliente' | 'itens'>(etapaInicial);
  const [pagamento, setPagamento] = useState<EstadoPagamentoWeb>(pagamentoInicial ?? PAGAMENTO_VAZIO);
  const [itens, setItens] = useState<ItemPedidoWeb[]>(() => [...(itensIniciais ?? [])]);
  const [sugerindo, setSugerindo] = useState(false);
  const emCurso = useRef(false);
  const [avisoCurto, setAvisoCurto] = useState<string | null>(null);
  const [avisosSugestao, setAvisosSugestao] = useState<string[]>([]);
  const [confirmar, setConfirmar] = useState<'ajustar' | 'voltar' | 'fechar' | 'descartar' | null>(null);
  const [excluir, setExcluir] = useState<ItemPedidoWeb | null>(null);
  const alterado = itens.length !== (itensIniciais?.length ?? 0) ||
    itens.some((item, i) => item.chave !== itensIniciais?.[i]?.chave || item.quantidade !== itensIniciais?.[i]?.quantidade);
  const versao = useRef(0);
  useEffect(() => {
    return () => { versao.current += 1; };
  }, [aberto]);
  const [erro, setErro] = useState<string | null>(null);

  const selecaoCompleta = Boolean(pagamento.cliente && pagamento.forma && pagamento.prazo);

  const totalCents = useMemo(() => totalDosItensWeb(itens), [itens]);
  const opcoes = alterado || pagamentoAlterado ? [] : foraDoTotal;
  const alertasIa = avisosDaRevisaoWeb({
    alertas: alertasIniciais, alterado, pagamentoAlterado, sugestao: avisosSugestao, opcoes,
    minimo: pagamento.prazo?.valor_minimo_cents, total: totalCents, itens,
  });

  const limparEFechar = () => {
    versao.current += 1;
    setEtapa(etapaInicial);
    setPagamento(pagamentoInicial ?? PAGAMENTO_VAZIO);
    setItens([...(itensIniciais ?? [])]);
    setAvisoCurto(null);
    setAvisosSugestao([]);
    setConfirmar(null);
    setErro(null);
    onFechar();
  };

  const sair = (acao: 'ajustar' | 'voltar' | 'fechar' | 'descartar') => {
    setConfirmar(null);
    if (acao === 'descartar') return onDescartar?.();
    if (acao === 'fechar') return onDescartar ? onFechar() : limparEFechar();
    if (acao === 'ajustar') return onAjustar?.();
    versao.current += 1;
    setItens([]);
    setAvisosSugestao([]);
    setAvisoCurto(null);
    setEtapa('cliente');
  };
  const pedirSaida = (acao: 'ajustar' | 'voltar' | 'fechar' | 'descartar') => {
    if (emCurso.current && itensIniciais) return;
    if (acao === 'descartar' || (alterado && !onDescartar)) setConfirmar(acao);
    else sair(acao);
  };
  const gerarSugestao = async () => {
    if (!iaDisponivel || !pagamento.cliente || !pagamento.forma || !pagamento.prazo || emCurso.current) return;
    const atual = ++versao.current;
    emCurso.current = true;
    setSugerindo(true);
    setErro(null);
    setAvisoCurto(null);
    setAvisosSugestao([]);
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
      if (versao.current !== atual) return;
      const mescla = conferirSugestaoWeb(itens, res);
      setItens(mescla.itens);
      const minimo = pagamento.prazo.valor_minimo_cents;
      const explicaDiferenca = minimo != null && res.resumo.piso_minimo_cents === minimo && res.resumo.total_projetado_cents < minimo;
      setAvisosSugestao(res.alertas.filter((texto) => !(explicaDiferenca && /^O total projetado .* não superou o mínimo/iu.test(texto))));
      if (mescla.adicionados || !res.alertas.length) setAvisoCurto(textoAvisoSugestaoIa(mescla.adicionados));
    } catch (e) {
      if (versao.current === atual) setErro(errorMessage(e));
    } finally {
      emCurso.current = false;
      setSugerindo(false);
    }
  };

  const alterarQuantidade = (chave: string, valor: string) => {
    const num = Number(valor.replace(',', '.'));
    if (emCurso.current || !Number.isSafeInteger(num) || num <= 0 || num > 1_000_000) return;
    setItens((lista) => lista.map((it) => (it.chave === chave ? atualizarQuantidadeSugerida(it, num) : it)));
    setAvisosSugestao([]);
    setAvisoCurto(null);
    setErro(null);
  };

  const removerItem = (chave: string) => {
    if (emCurso.current) return;
    setExcluir(null);
    setErro(null);
    setItens((lista) => lista.filter((it) => it.chave !== chave));
    setAvisosSugestao([]);
    setAvisoCurto(null);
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
        <Button data-testid="novo-pedido-web.fechar" disabled={sugerindo && Boolean(itensIniciais)} onClick={() => pedirSaida('fechar')}>
          Fechar
        </Button>
      </div>
    ) : (
      <div className="flex w-full flex-wrap items-center justify-between gap-2" data-testid="novo-pedido-web.rodape">
        {onDescartar && (
          <Button variant="primary" disabled={sugerindo} data-testid="novo-pedido-web.fechar" onClick={() => pedirSaida('fechar')}>
            Manter em Pedidos
          </Button>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {iaDisponivel && (
            <Button
              variant={onDescartar ? 'secondary' : 'primary'}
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
            disabled={sugerindo || Boolean(itensIniciais && !onAjustar)}
            onClick={() => pedirSaida(itensIniciais ? 'ajustar' : 'voltar')}
          >
            {itensIniciais ? 'Ajustar' : 'Voltar'}
          </Button>
          {onDescartar && (
            <Button variant="danger" disabled={sugerindo} data-testid="novo-pedido-web.descartar-previa" onClick={() => pedirSaida('descartar')}>
              Descartar
            </Button>
          )}
        </div>
        {!onDescartar && <Button data-testid="novo-pedido-web.fechar" disabled={sugerindo && Boolean(itensIniciais)} onClick={() => pedirSaida('fechar')}>
          Fechar
        </Button>}
      </div>
    );

  return (
    <Dialog
      open={aberto}
      onClose={() => { if (!confirmar && !excluir) pedirSaida('fechar'); }}
      title={itensIniciais ? 'Revisar orçamento' : 'Novo pedido'}
      subtitle={onDescartar ? 'Rascunho temporário até sair de Pedidos' : undefined}
      largura="larga"
      footer={footer}
    >
      <div className="flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]" data-testid="novo-pedido-web.conteudo">
        {!itensIniciais && <div className="flex flex-wrap items-center gap-2 text-[12px] font-semibold" data-testid="novo-pedido-web.etapas">
          <span className={etapa === 'cliente' ? 'text-accent-ink' : 'text-ink-2'}>1. Cliente e pagamento</span>
          <span aria-hidden="true" className="text-ink-3">›</span>
          <span className={etapa === 'itens' ? 'text-accent-ink' : 'text-ink-2'}>
            2. Itens ({itens.length})
          </span>
        </div>}

        {erro && (
          <Notice tone="danger" className="whitespace-pre-line [overflow-wrap:anywhere]" onClose={() => setErro(null)}>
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
          <div className="flex min-w-0 flex-col gap-3" data-testid="novo-pedido-web.aba-itens">
            {pagamento.cliente && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-ground px-3 py-2 text-[13px]">
                <div>
                  <span className="font-semibold text-ink">{pagamento.cliente.nome}</span>
                  {pagamento.cliente.codigo && (
                    <span className="ml-2 font-mono text-ink-2 tabular-nums">{pagamento.cliente.codigo}</span>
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
            {(alertasIa.length > 0 || opcoes.length > 0) && (
              <div
                data-testid="novo-pedido-web.alertas"
                className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-[13px] text-warning whitespace-pre-line [overflow-wrap:anywhere]"
                role="alert"
              >
                <span className="font-semibold">Alertas</span>
                {alertasIa.map((aviso) => <p key={aviso}>{aviso}</p>)}
                {opcoes.length > 0 && <p className="font-semibold">{ORIENTACAO_OPCOES_IA}</p>}
                {opcoes.map((opcao) => <p key={opcao}>{opcao}</p>)}
              </div>
            )}

            {itens.length === 0 ? (
              <div
                className="rounded-md border border-dashed border-line bg-surface p-6 text-center text-[13px] text-ink-2"
                data-testid="novo-pedido-web.itens-vazio"
              >
                Nenhum item adicionado.
              </div>
            ) : (
              <TableScroll minWidth={640}>
                <table className="w-full table-auto border-collapse text-[13px]" data-testid="novo-pedido-web.tabela-itens">
                  <thead>
                    <tr>
                      <th className={cx(th, 'w-[1%] whitespace-nowrap text-left')}>Código</th>
                      <th className={cx(th, 'min-w-[136px] text-left')}>Produto</th>
                      <th className={cx(th, 'w-[1%] whitespace-nowrap text-left')}>Medida</th>
                      <th className={cx(th, 'w-[1%] text-right whitespace-nowrap')}>Qtd</th>
                      <th className={cx(th, 'text-right whitespace-nowrap')}>Preço</th>
                      <th className={cx(th, 'text-right whitespace-nowrap')}>Subtotal</th>
                      <th className={cx(th, 'w-[1%] whitespace-nowrap text-right')}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itens.map((it) => {
                      const subtotal = totalDaLinhaCents(it.preco_unitario_cents, it.quantidade);
                      return (
                        <tr key={it.chave} data-testid={`novo-pedido-web.item-${it.sku}`}>
                          <td className={cx(td, 'min-w-20 max-w-40 font-mono text-[12px] text-ink-2 tabular-nums')}>{it.sku}</td>
                          <td className={td}>
                            {it.nome}
                            {it.justificativa_curta && <div className="text-[12px] text-ink-2">{it.justificativa_curta}</div>}
                          </td>
                          <td className={cx(td, 'w-[1%] whitespace-nowrap text-ink-2')}>{it.embalagem_rotulo ?? it.unidade}</td>
                          <td className={cx(td, 'text-right')}>
                            {!it.faixas_de_preco?.length ? (
                              <span className="tabular-nums">{formatarQuantidade(it.quantidade, it.unidade, { semSigla: true })}</span>
                            ) : <input
                              type="number"
                              min={1}
                              max={1_000_000}
                              step={1}
                              aria-label={`Quantidade de ${it.nome}`}
                              data-testid={`novo-pedido-web.qtd-${it.sku}`}
                              disabled={sugerindo}
                              value={it.quantidade}
                              onChange={(e) => alterarQuantidade(it.chave, e.target.value)}
                              className={cx(CLASSE_CAMPO, 'min-w-20 text-right tabular-nums')}
                            />}
                          </td>
                          <td className={cx(td, 'text-right tabular-nums whitespace-nowrap')}>
                            {formatBRL(it.preco_unitario_cents)}
                          </td>
                          <td className={cx(td, 'text-right tabular-nums whitespace-nowrap font-semibold')}>
                            {formatBRL(subtotal)}
                          </td>
                          <td className={cx(td, 'text-right whitespace-nowrap')} onKeyDown={(evento) => {
                            // Esc fecha apenas o menu de linha antes de voltar ao diálogo.
                            if (evento.key === 'Escape' && evento.defaultPrevented) evento.stopPropagation();
                          }}>
                            <MenuAcoes
                              variante="acoes"
                              rotulo={`Ações de ${it.nome} (${it.embalagem_rotulo ?? it.unidade})`}
                              testId={`novo-pedido-web.acoes-${it.sku}`}
                              acoes={[{
                                id: 'excluir', rotulo: 'Excluir', perigo: true, desligada: sugerindo,
                                testId: `novo-pedido-web.remover-${it.sku}`,
                                aoEscolher: () => setExcluir(it),
                              }]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-line bg-ground">
                      <td colSpan={5} className={cx(td, 'text-right font-semibold')}>Total</td>
                      <td className={cx(td, 'text-right whitespace-nowrap tabular-nums font-semibold')} data-testid="novo-pedido-web.total">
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
      <ConfirmarPerigo
        open={excluir !== null}
        titulo="Excluir este item?"
        rotulo="Excluir"
        testIds={{ confirmar: 'novo-pedido-web.excluir', cancelar: 'novo-pedido-web.cancelar-exclusao' }}
        aoConfirmar={() => { if (excluir) removerItem(excluir.chave); }}
        onClose={() => setExcluir(null)}
      >
        {excluir && <span className="[overflow-wrap:anywhere]">{excluir.nome} · {excluir.embalagem_rotulo ?? excluir.unidade}</span>}
      </ConfirmarPerigo>
      <ConfirmarPerigo
        open={confirmar !== null}
        titulo={confirmar === 'descartar' ? 'Descartar o rascunho do orçamento?' : 'Descartar as alterações?'}
        rotulo="Descartar"
        testIds={{ confirmar: 'novo-pedido-web.descartar', cancelar: 'novo-pedido-web.continuar' }}
        aoConfirmar={() => { if (confirmar) sair(confirmar); }}
        onClose={() => setConfirmar(null)}
      >
        {confirmar === 'descartar' ? pagamento.cliente?.nome : itensIniciais ? 'As mudanças feitas nesta revisão serão perdidas.' : 'Os itens atuais serão removidos.'}
      </ConfirmarPerigo>
    </Dialog>
  );
}
