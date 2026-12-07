'use client';

/**
 * Modal "Gerar orçamento com IA" no BKO Web › Pedidos (ADR 0090, RF-IA-06..08, RN-IA-06..12, RN-VEN-15, RN-VEN-42).
 *
 * Enxugamento obrigatório aplicado (Parecer 05/12/2026):
 * - Zero subtítulo de bastidores ("Ferramentas oficiais do catálogo e tabela do cliente") — exibe só `Cota do mês: X / Y`;
 * - Exclusivamente os 3 atalhos rápidos autorizados pelo Alexandre;
 * - Alertas (estoque/crédito/inadimplência) exibidos APENAS na barra `Alertas:` no topo da prévia (RN-VEN-42),
 *   nunca duplicados como selo dentro da linha do item;
 * - Prévia enxuta: `Código | Produto | Medida | Qtd | Preço | Subtotal` + `Total`;
 * - Botões sempre embaixo e juntos em barra única no rodapé do modal.
 */
import { useEffect, useState } from 'react';
import { formatBRL } from '@macuxi/comum';
import {
  type AtalhoRapidoIa,
  type RascunhoOrcamentoIaResposta,
} from '@macuxi/platform-sdk';
import { errorMessage } from '@macuxi/platform-sdk/web';
import { Button, cx, Dialog, Notice, TableScroll, td, th } from '@macuxi/ui/web';
import {
  ATALHOS_RAPIDOS_ORCAMENTO_IA,
  COLUNAS_PREVIA_ORCAMENTO_IA,
  rotuloCotaMesIa,
} from '../../../domain/assistente-ia';
import { IconeIaEstrelas } from './icone-ia-estrelas';
import {
  SeletorClientePagamentoWeb,
  type EstadoPagamentoWeb,
} from './seletor-cliente-pagamento-web';

export interface PropsModalOrcamentoIa {
  aberto: boolean;
  usadoMes: number;
  limiteMes: number;
  onFechar: () => void;
  onGerar: (entrada: {
    cliente_id: string;
    forma_pagamento_id: string;
    prazo_pagamento_id: string;
    solicitacao: string;
    canal: 'texto' | 'voz';
    atalho_rapido?: AtalhoRapidoIa;
  }) => Promise<RascunhoOrcamentoIaResposta>;
  onAbrirRevisao?: (rascunho: RascunhoOrcamentoIaResposta) => void | Promise<void>;
}

interface ReconhecimentoVozBrowser {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

const PAGAMENTO_INICIAL_VAZIO: EstadoPagamentoWeb = {
  cliente: null,
  forma: null,
  prazo: null,
};

export function ModalOrcamentoIa({
  aberto,
  usadoMes,
  limiteMes,
  onFechar,
  onGerar,
  onAbrirRevisao,
}: PropsModalOrcamentoIa) {
  const [pagamento, setPagamento] = useState<EstadoPagamentoWeb>(PAGAMENTO_INICIAL_VAZIO);
  const [solicitacao, setSolicitacao] = useState('');
  const [atalho, setAtalho] = useState<AtalhoRapidoIa | undefined>(undefined);
  const [canal, setCanal] = useState<'texto' | 'voz'>('texto');
  const [gravando, setGravando] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<RascunhoOrcamentoIaResposta | null>(null);
  const [cotaAtual, setCotaAtual] = useState({ usado: usadoMes, limite: limiteMes });

  const selecaoCompleta = Boolean(pagamento.cliente && pagamento.forma && pagamento.prazo);

  useEffect(() => {
    setCotaAtual({ usado: usadoMes, limite: limiteMes });
  }, [usadoMes, limiteMes]);

  const limparEFechar = () => {
    setPagamento(PAGAMENTO_INICIAL_VAZIO);
    setSolicitacao('');
    setAtalho(undefined);
    setCanal('texto');
    setErro(null);
    setRascunho(null);
    onFechar();
  };

  const iniciarVoz = () => {
    if (typeof window === 'undefined') return;
    const w = window as unknown as {
      SpeechRecognition?: new () => ReconhecimentoVozBrowser;
      webkitSpeechRecognition?: new () => ReconhecimentoVozBrowser;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setErro('Reconhecimento de voz não disponível neste navegador. Digite o pedido no campo.');
      return;
    }
    setErro(null);
    const rec = new Ctor();
    rec.lang = 'pt-BR';
    rec.interimResults = false;
    setGravando(true);
    rec.onresult = (ev) => {
      const texto = ev.results[0]?.[0]?.transcript?.trim() ?? '';
      if (texto) {
        setSolicitacao((atual) => (atual.trim() ? `${atual.trim()} ${texto}` : texto));
        setCanal('voz');
      }
    };
    rec.onerror = () => {
      setGravando(false);
      setErro('Não foi possível capturar o áudio agora.');
    };
    rec.onend = () => setGravando(false);
    rec.start();
  };

  const gerar = async () => {
    if (!pagamento.cliente) {
      setErro('Selecione um cliente antes de gerar o orçamento.');
      return;
    }
    if (!pagamento.forma || !pagamento.prazo) {
      setErro('Escolha a forma de pagamento e o prazo permitidos para este cliente.');
      return;
    }
    const texto = solicitacao.trim();
    if (texto.length < 3) {
      setErro('Descreva os itens, o veículo ou o valor alvo para montar o orçamento.');
      return;
    }
    setGerando(true);
    setErro(null);
    try {
      const res = await onGerar({
        cliente_id: pagamento.cliente.id,
        forma_pagamento_id: pagamento.forma.id,
        prazo_pagamento_id: pagamento.prazo.id,
        solicitacao: texto,
        canal,
        ...(atalho ? { atalho_rapido: atalho } : {}),
      });
      setRascunho(res);
      setCotaAtual({ usado: res.cota_usuario.usado_mes, limite: res.cota_usuario.limite_mes });
    } catch (e) {
      setErro(errorMessage(e));
    } finally {
      setGerando(false);
    }
  };

  const footer = rascunho ? (
    <div className="flex w-full flex-wrap items-center justify-between gap-2" data-testid="ia-orcamento.rodape">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          data-testid="ia-orcamento.abrir-revisao"
          onClick={() => {
            void onAbrirRevisao?.(rascunho);
            limparEFechar();
          }}
        >
          Abrir rascunho para revisão
        </Button>
        <Button
          data-testid="ia-orcamento.ajustar-pedido"
          onClick={() => setRascunho(null)}
        >
          Refazer pedido
        </Button>
      </div>
      <Button variant="danger" data-testid="ia-orcamento.descartar" onClick={limparEFechar}>
        Descartar
      </Button>
    </div>
  ) : (
    <div className="flex w-full flex-wrap items-center justify-between gap-2" data-testid="ia-orcamento.rodape">
      <Button
        variant="primary"
        disabled={gerando || !selecaoCompleta || solicitacao.trim().length < 3}
        data-testid="ia-orcamento.gerar"
        onClick={() => void gerar()}
      >
        <span className="inline-flex items-center gap-1.5">
          <IconeIaEstrelas size={15} />
          <span>{gerando ? 'Montando orçamento…' : 'Gerar orçamento'}</span>
        </span>
      </Button>
      <Button data-testid="ia-orcamento.fechar" onClick={limparEFechar}>
        Fechar
      </Button>
    </div>
  );

  return (
    <Dialog
      open={aberto}
      onClose={limparEFechar}
      title="Gerar orçamento com IA"
      largura="larga"
      footer={footer}
    >
      <div className="flex flex-col gap-3" data-testid="ia-orcamento.conteudo">
        <div className="flex items-center justify-between text-[12px] text-ink-2">
          <span data-testid="ia-orcamento.cota">{rotuloCotaMesIa(cotaAtual.usado, cotaAtual.limite)}</span>
        </div>

        {erro && (
          <Notice tone="danger" onClose={() => setErro(null)}>
            {erro}
          </Notice>
        )}

        {!rascunho ? (
          <>
            <SeletorClientePagamentoWeb
              aberto={aberto}
              prefixoTestId="ia-orcamento"
              estado={pagamento}
              onMudar={(proximo) => {
                setPagamento(proximo);
                setErro(null);
              }}
            />

            <div className="flex flex-wrap gap-2" role="group" aria-label="Atalhos rápidos" data-testid="ia-orcamento.atalhos">
              {ATALHOS_RAPIDOS_ORCAMENTO_IA.map((a) => {
                const ativo = atalho === a.codigo;
                return (
                  <button
                    key={a.codigo}
                    type="button"
                    data-testid={`ia-orcamento.atalho-${a.codigo}`}
                    onClick={() => {
                      setAtalho(a.codigo);
                      setSolicitacao(a.modeloPrompt);
                      setCanal('texto');
                    }}
                    className={cx(
                      'rounded-md border px-2.5 py-1.5 text-[12px] font-medium transition-colors',
                      ativo
                        ? 'border-accent bg-accent text-white'
                        : 'border-line bg-surface text-ink hover:bg-ground',
                    )}
                  >
                    {a.rotulo}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="ia-orcamento-solicitacao" className="text-[12px] font-semibold text-ink-2">
                  Descreva o orçamento
                </label>
                <Button
                  type="button"
                  size="sm"
                  data-testid="ia-orcamento.voz"
                  disabled={gravando || gerando}
                  onClick={iniciarVoz}
                >
                  {gravando ? 'Ouvindo…' : 'Voz'}
                </Button>
              </div>
              <textarea
                id="ia-orcamento-solicitacao"
                data-testid="ia-orcamento.campo"
                rows={4}
                maxLength={1500}
                value={solicitacao}
                onChange={(e) => {
                  setSolicitacao(e.target.value);
                  setCanal('texto');
                }}
                placeholder="Ex.: 2 caixas de filtro de óleo Hilux e 4 jogos de pastilha Corolla"
                className="w-full rounded-md border border-line bg-surface p-2.5 text-[13px] text-ink outline-none focus:border-accent"
              />
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-3" data-testid="ia-orcamento.previa">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-ground px-3 py-2 text-[13px]">
              <div>
                <span className="font-semibold text-ink">{rascunho.cliente.nome}</span>
                <span className="ml-2 text-ink-2">{rascunho.cliente.codigo}</span>
              </div>
              <div className="text-[12px] text-ink-2">
                {rascunho.cliente.tabela_preco_nome} · {rascunho.frete_tipo}
                {rascunho.forma_pagamento_nome ? ` · ${rascunho.forma_pagamento_nome}` : ''}
                {rascunho.prazo_pagamento_nome ? ` (${rascunho.prazo_pagamento_nome})` : ''}
              </div>
            </div>

            {/* RN-VEN-42: alertas exclusivamente na barra Alertas:, nunca repetidos dentro da linha do item */}
            {rascunho.alertas.length > 0 && (
              <div
                data-testid="ia-orcamento.alertas"
                className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-[12px] text-warning"
                role="alert"
              >
                <span className="font-semibold">Alertas: </span>
                {rascunho.alertas.map((a) => a.mensagem).join(' · ')}
              </div>
            )}

            <TableScroll minWidth={640}>
              <table className="w-full table-auto border-collapse text-[13px]" data-testid="ia-orcamento.tabela">
                <thead>
                  <tr>
                    {COLUNAS_PREVIA_ORCAMENTO_IA.map((col, idx) => (
                      <th
                        key={col}
                        className={cx(
                          th,
                          idx >= 3 ? 'text-right whitespace-nowrap' : 'text-left',
                          idx === 0 || idx === 2 ? 'w-[1%] whitespace-nowrap' : '',
                        )}
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rascunho.itens.map((it) => (
                    <tr key={`${it.product_id}-${it.unidade}`} data-testid={`ia-orcamento.item-${it.sku}`}>
                      <td className={cx(td, 'w-[1%] whitespace-nowrap font-mono text-[12px] text-ink-2')}>{it.sku}</td>
                      <td className={td}>{it.nome}</td>
                      <td className={cx(td, 'w-[1%] whitespace-nowrap text-ink-2')}>{it.embalagem_rotulo}</td>
                      <td className={cx(td, 'text-right tabular-nums whitespace-nowrap')}>{it.quantidade}</td>
                      <td className={cx(td, 'text-right tabular-nums whitespace-nowrap')}>{formatBRL(it.preco_embalagem_cents)}</td>
                      <td className={cx(td, 'text-right tabular-nums whitespace-nowrap font-semibold')}>{formatBRL(it.subtotal_cents)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line bg-ground">
                    <td colSpan={5} className={cx(td, 'text-right font-semibold')}>Total</td>
                    <td className={cx(td, 'text-right tabular-nums font-bold')} data-testid="ia-orcamento.total">
                      {formatBRL(rascunho.total_cents)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </TableScroll>

            {rascunho.nao_encontrados.length > 0 && (
              <p className="text-[12px] text-ink-2" data-testid="ia-orcamento.nao-encontrados">
                Sem correspondência na tabela: {rascunho.nao_encontrados.join(', ')}
              </p>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
