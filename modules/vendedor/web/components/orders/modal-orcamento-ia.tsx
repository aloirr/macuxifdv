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
import { useEffect, useRef, useState } from 'react';
import { formatBRL } from '@macuxi/comum';
import { formatarQuantidade } from '@macuxi/comum/quantidade';
import {
  type AtalhoRapidoIa,
  type RascunhoOrcamentoIaResposta,
} from '@macuxi/platform-sdk';
import { errorMessage } from '@macuxi/platform-sdk/web';
import { Button, CampoFormulario, CLASSE_CAMPO_BASE, ConfirmarPerigo, cx, Dialog, FOCO_VISIVEL, Notice, TableScroll, td, th } from '@macuxi/ui/web';
import {
  ATALHOS_RAPIDOS_ORCAMENTO_IA,
  COLUNAS_PREVIA_ORCAMENTO_IA,
  avisosDoRascunhoIa,
  correspondeASelecaoIa,
  complementoDoModelo,
  complementoPendente,
  EXEMPLO_ORCAMENTO_IA,
  motivoDaLinhaIa,
  opcoesDoRascunhoIa,
  ORIENTACAO_OPCOES_IA,
  rotuloCotaMesIa,
} from '../../../domain/assistente-ia';
import { IconeIaEstrelas } from './icone-ia-estrelas';
import {
  SeletorClientePagamentoWeb,
  type EstadoPagamentoWeb,
} from './seletor-cliente-pagamento-web';

export interface PropsModalOrcamentoIa {
  aberto: boolean;
  emRevisao?: boolean;
  iaDisponivel?: boolean;
  onPagamentoDaRevisao?: (valido: boolean) => void;
  usadoMes: number;
  limiteMes: number;
  onFechar: () => void;
  onGerar: (entrada: {
    cliente_id: string;
    forma_pagamento_id: string;
    prazo_pagamento_id: string;
    filial_id?: string;
    solicitacao: string;
    canal: 'texto' | 'voz';
    atalho_rapido?: AtalhoRapidoIa;
  }) => Promise<RascunhoOrcamentoIaResposta>;
  onAbrirRevisao?: (rascunho: RascunhoOrcamentoIaResposta, pagamento: EstadoPagamentoWeb) => void | Promise<void>;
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

interface EntradaRevisada {
  previa: RascunhoOrcamentoIaResposta;
  pagamento: EstadoPagamentoWeb;
  solicitacao: string;
  canal: 'texto' | 'voz';
  atalho: AtalhoRapidoIa | undefined;
}

export function ModalOrcamentoIa({
  aberto,
  emRevisao = false,
  iaDisponivel = true,
  onPagamentoDaRevisao,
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
  const [abrindo, setAbrindo] = useState(false);
  const [conferindo, setConferindo] = useState(false);
  const [confirmar, setConfirmar] = useState<'descartar' | 'substituir' | null>(null);
  const [opcoes, setOpcoes] = useState<string[]>([]);
  const [anterior, setAnterior] = useState<EntradaRevisada | null>(null);
  const entradaRevisada = useRef<EntradaRevisada | null>(null);
  const foraDoTotal = rascunho ? opcoesDoRascunhoIa(rascunho.nao_encontrados) : opcoes;
  const avisos = rascunho ? avisosDoRascunhoIa(rascunho).filter((a) => !foraDoTotal.includes(a)) : [];
  const versao = useRef(0);
  const emCurso = useRef(false);
  const descricao = useRef<HTMLTextAreaElement>(null);
  const topo = useRef<HTMLDivElement>(null);
  const voz = useRef<ReconhecimentoVozBrowser | null>(null);
  const invalidar = (manterOpcoes = false) => {
    versao.current += 1;
    const rec = voz.current;
    voz.current = null;
    rec?.stop();
    setGravando(false);
    if (!manterOpcoes) setOpcoes([]);
    setRascunho(null);
    setErro(null);
  };

  useEffect(() => {
    if (!aberto) {
      if (!emRevisao) entradaRevisada.current = null;
      const entrada = entradaRevisada.current;
      setOpcoes(entrada ? opcoesDoRascunhoIa(entrada.previa.nao_encontrados) : []);
      setPagamento(entrada?.pagamento ?? PAGAMENTO_INICIAL_VAZIO);
      setSolicitacao(entrada?.solicitacao ?? '');
      setAtalho(entrada?.atalho);
      setCanal(entrada?.canal ?? 'texto');
      setRascunho(null);
      setAnterior(null);
      setConferindo(false);
      setConfirmar(null);
      setErro(null);
      setGravando(false);
    }
    return () => {
      versao.current += 1;
      const rec = voz.current;
      voz.current = null;
      rec?.stop();
    };
  }, [aberto, emRevisao]);

  useEffect(() => {
    if (!aberto) return;
    if (rascunho || erro) {
      topo.current?.focus();
      topo.current?.scrollIntoView({ block: 'nearest' });
    } else if (anterior || emRevisao) {
      descricao.current?.focus();
    }
  }, [aberto, anterior, emRevisao, erro, rascunho]);

  const ajustar = () => {
    if (!rascunho || emCurso.current) return;
    setAnterior({ previa: rascunho, pagamento, solicitacao, canal, atalho });
    setOpcoes(foraDoTotal);
    invalidar(true);
  };
  const [cotaAtual, setCotaAtual] = useState({ usado: usadoMes, limite: limiteMes });
  const cotaEsgotada = cotaAtual.usado >= cotaAtual.limite;
  const podeGerar = iaDisponivel && !cotaEsgotada;

  const selecaoCompleta = Boolean(pagamento.cliente && pagamento.forma && pagamento.prazo);
  const modelo = ATALHOS_RAPIDOS_ORCAMENTO_IA.find((a) => a.codigo === atalho);
  const pendencia = complementoPendente(modelo, solicitacao);

  useEffect(() => {
    setCotaAtual({ usado: usadoMes, limite: limiteMes });
  }, [usadoMes, limiteMes]);

  const limparEFechar = () => {
    invalidar();
    setConfirmar(null);
    setAnterior(null);
    onFechar();
  };

  const pedirSaida = () => {
    if (abrindo || confirmar || (conferindo && podeGerar)) return;
    if (rascunho) {
      setConfirmar('descartar');
    } else if (anterior) {
      invalidar();
      setRascunho(anterior.previa);
      setPagamento(anterior.pagamento);
      setSolicitacao(anterior.solicitacao);
      setAtalho(anterior.atalho);
      setCanal(anterior.canal);
      setAnterior(null);
    } else {
      limparEFechar();
    }
  };

  const iniciarVoz = () => {
    if (typeof window === 'undefined' || voz.current || emCurso.current) return;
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
    voz.current = rec;
    setGravando(true);
    rec.onresult = (ev) => {
      if (rec !== voz.current) return;
      const texto = ev.results[0]?.[0]?.transcript?.trim() ?? '';
      if (texto) {
        setSolicitacao((atual) => (atual.trim() ? `${atual.trim()} ${texto}` : texto).slice(0, 1500));
        setCanal('voz');
      }
    };
    rec.onerror = () => {
      if (rec !== voz.current) return;
      voz.current = null;
      setGravando(false);
      setErro('Não foi possível capturar o áudio agora.');
    };
    rec.onend = () => {
      if (rec !== voz.current) return;
      voz.current = null;
      setGravando(false);
    };
    try {
      rec.start();
    } catch {
      rec.onerror?.();
    }
  };

  const gerar = async () => {
    if (emCurso.current || voz.current || !podeGerar) return;
    if (!pagamento.cliente) {
      setErro('Selecione um cliente antes de gerar o orçamento.');
      return;
    }
    if (!pagamento.forma || !pagamento.prazo) {
      setErro('Escolha a forma de pagamento e o prazo permitidos para este cliente.');
      return;
    }
    const texto = solicitacao.trim();
    if (texto.length < 3 || pendencia) {
      setErro(pendencia ?? 'Descreva os itens, o veículo ou o valor alvo para montar o orçamento.');
      return;
    }
    const atual = ++versao.current;
    emCurso.current = true;
    setOpcoes([]);
    setGerando(true);
    setErro(null);
    try {
      const res = await onGerar({
        cliente_id: pagamento.cliente.id,
        ...(pagamento.cliente.filial_id ? { filial_id: pagamento.cliente.filial_id } : {}),
        forma_pagamento_id: pagamento.forma.id,
        prazo_pagamento_id: pagamento.prazo.id,
        solicitacao: texto,
        canal,
        ...(atalho ? { atalho_rapido: atalho } : {}),
      });
      setCotaAtual({ usado: res.cota_usuario.usado_mes, limite: res.cota_usuario.limite_mes });
      if (versao.current !== atual) return;
      if (!correspondeASelecaoIa(res, pagamento.cliente.id, pagamento.forma.id, pagamento.prazo.id)) {
        setErro('Confira o cliente e o pagamento antes de gerar novamente.');
        return;
      }
      setAnterior(null);
      setRascunho(res);
    } catch (e) {
      if (versao.current === atual) setErro(errorMessage(e));
    } finally {
      // Editar invalida a resposta. O envio só é liberado quando o anterior terminar.
      emCurso.current = false;
      setGerando(false);
    }
  };

  const abrirRevisao = async () => {
    if (!rascunho || !onAbrirRevisao || emCurso.current) return;
    emCurso.current = true;
    setConfirmar(null);
    setAbrindo(true);
    const antiga = entradaRevisada.current;
    entradaRevisada.current = { previa: rascunho, pagamento, solicitacao, canal, atalho };
    setErro(null);
    try {
      await onAbrirRevisao(rascunho, pagamento);
      // A página alterna as janelas. Mantenha o texto para Ajustar sem reenviar a solicitação.
    } catch (e) {
      entradaRevisada.current = antiga;
      setErro(errorMessage(e));
    } finally {
      emCurso.current = false;
      setAbrindo(false);
    }
  };

  const footer = rascunho ? (
    <div className="flex w-full flex-wrap items-center justify-between gap-2" data-testid="ia-orcamento.rodape">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          data-testid="ia-orcamento.abrir-revisao"
          disabled={!onAbrirRevisao || abrindo}
          onClick={() => emRevisao ? setConfirmar('substituir') : void abrirRevisao()}
        >
          Abrir para revisão
        </Button>
        <Button
          data-testid="ia-orcamento.ajustar-pedido"
          disabled={abrindo}
          onClick={ajustar}
        >
          Ajustar
        </Button>
      </div>
      <Button variant="danger" disabled={abrindo} data-testid="ia-orcamento.descartar" onClick={pedirSaida}>
        Descartar
      </Button>
    </div>
  ) : (
    <div className="flex w-full flex-wrap items-center justify-between gap-2" data-testid="ia-orcamento.rodape">
      {podeGerar && <Button
        variant="primary"
        disabled={gerando || gravando || !selecaoCompleta || Boolean(pendencia) || solicitacao.trim().length < 3}
        data-testid="ia-orcamento.gerar"
        onClick={() => void gerar()}
      >
        <span className="inline-flex items-center gap-1.5">
          <IconeIaEstrelas size={15} />
          <span>{gerando ? 'Montando orçamento…' : 'Gerar orçamento'}</span>
        </span>
      </Button>}
      {podeGerar && <Button
        type="button"
        data-testid="ia-orcamento.voz"
        disabled={gravando || gerando}
        onClick={iniciarVoz}
      >
        {gravando ? 'Ouvindo…' : 'Ditar por voz'}
      </Button>}
      <Button data-testid="ia-orcamento.fechar" disabled={conferindo && podeGerar} onClick={pedirSaida}>
        {anterior ? 'Voltar à prévia' : emRevisao ? 'Voltar à revisão' : 'Fechar'}
      </Button>
    </div>
  );

  return (
    <Dialog
      open={aberto}
      onClose={pedirSaida}
      title={rascunho ? 'Prévia do orçamento' : 'Orçamento com IA'}
      largura="larga"
      footer={footer}
    >
      <div className="flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]" data-testid="ia-orcamento.conteudo">
        <div ref={topo} tabIndex={-1} className="text-right text-[12px] text-ink-2 outline-none">
          <span data-testid="ia-orcamento.cota">{!rascunho && !podeGerar
            ? cotaEsgotada ? 'Cota mensal esgotada' : 'Geração indisponível'
            : rotuloCotaMesIa(cotaAtual.usado, cotaAtual.limite)}</span>
        </div>

        {erro && (
          <Notice tone="danger" className="whitespace-pre-line [overflow-wrap:anywhere]" onClose={() => setErro(null)}>
            {erro}
          </Notice>
        )}

        {(avisos.length > 0 || foraDoTotal.length > 0) && (
          <div
            data-testid="ia-orcamento.alertas"
            className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-[13px] text-warning whitespace-pre-line [overflow-wrap:anywhere]"
            role="alert"
          >
            <span className="font-semibold">Alertas</span>
            {avisos.map((aviso) => <p key={aviso}>{aviso}</p>)}
            {foraDoTotal.length > 0 && <p className="font-semibold">{ORIENTACAO_OPCOES_IA}</p>}
            {foraDoTotal.map((opcao) => <p key={opcao}>{opcao}</p>)}
          </div>
        )}

        {!rascunho ? (
          <>
            {podeGerar && <SeletorClientePagamentoWeb
              aberto={aberto}
              prefixoTestId="ia-orcamento"
              estado={pagamento}
              onMudar={(proximo, conferencia) => {
                setConferindo(conferencia === 'pendente');
                invalidar(conferencia === 'pendente' || conferencia === 'confirmada');
                if (conferencia === 'alterada' || conferencia === 'falha') {
                  setAnterior(null);
                  if (conferencia === 'alterada') setErro('As condições mudaram. Confira o pagamento.');
                }
                if (emRevisao && !anterior && conferencia && conferencia !== 'pendente') {
                  onPagamentoDaRevisao?.(conferencia === 'confirmada');
                }
                setPagamento(proximo);
              }}
            />}

            {podeGerar && <div className="flex flex-wrap gap-2" role="group" aria-label="Atalhos rápidos" data-testid="ia-orcamento.atalhos">
              {ATALHOS_RAPIDOS_ORCAMENTO_IA.map((a) => {
                const ativo = atalho === a.codigo;
                return (
                  <button
                    key={a.codigo}
                    type="button"
                    aria-pressed={ativo}
                    data-testid={`ia-orcamento.atalho-${a.codigo}`}
                    onClick={() => {
                      invalidar();
                      setAtalho(a.codigo);
                      setSolicitacao(a.modeloPrompt);
                      setCanal('texto');
                      descricao.current?.focus();
                    }}
                    className={cx(
                      'min-h-[34px] min-w-0 flex-1 rounded-md border px-2.5 py-1.5 text-[13px] font-medium transition-colors max-md:min-h-11 max-sm:basis-full',
                      FOCO_VISIVEL,
                      ativo
                        ? 'border-accent bg-accent text-white'
                        : 'border-field bg-surface text-ink hover:bg-ground',
                    )}
                  >
                    {a.rotulo}
                  </button>
                );
              })}
            </div>}

            {podeGerar ? <CampoFormulario rotulo={pendencia ?? 'Descreva o orçamento'}>
              <textarea
                required
                ref={descricao}
                id="ia-orcamento-solicitacao"
                data-testid="ia-orcamento.campo"
                rows={4}
                maxLength={1500}
                value={solicitacao}
                onChange={(e) => {
                  invalidar(true);
                  if (modelo && complementoDoModelo(modelo, e.target.value) === null) setAtalho(undefined);
                  setSolicitacao(e.target.value);
                  setCanal('texto');
                }}
                placeholder={EXEMPLO_ORCAMENTO_IA}
                className={cx(CLASSE_CAMPO_BASE, 'w-full resize-y p-2.5 text-[15px]!')}
              />
            </CampoFormulario> : (
              <textarea
                ref={descricao}
                data-testid="ia-orcamento.campo"
                readOnly
                aria-label="Descrição do orçamento"
                rows={4}
                value={solicitacao}
                className={cx(CLASSE_CAMPO_BASE, 'w-full resize-y bg-ground p-2.5 text-[15px]!')}
              />
            )}
          </>
        ) : (
          <div className="flex min-w-0 flex-col gap-3" data-testid="ia-orcamento.previa">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-ground px-3 py-2 text-[13px]">
              <div>
                <span className="font-semibold text-ink">{rascunho.cliente.nome}</span>
                <span className="ml-2 font-mono text-ink-2 tabular-nums">{rascunho.cliente.codigo}</span>
              </div>
              <div className="text-[12px] text-ink-2">
                {rascunho.cliente.tabela_preco_nome} · {rascunho.frete_tipo}
                {rascunho.forma_pagamento_nome ? ` · ${rascunho.forma_pagamento_nome}` : ''}
                {rascunho.prazo_pagamento_nome ? ` (${rascunho.prazo_pagamento_nome})` : ''}
              </div>
            </div>

            {/* RN-VEN-42: alertas exclusivamente na barra Alertas:, nunca repetidos dentro da linha do item */}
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
                          idx === 1 && 'min-w-[136px]',
                        )}
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rascunho.itens.map((it) => {
                    const motivo = motivoDaLinhaIa(it.justificativa_curta, it.sku);
                    return (
                    <tr key={`${it.product_id}-${it.unidade}`} data-testid={`ia-orcamento.item-${it.sku}`}>
                      <td className={cx(td, 'min-w-20 max-w-40 font-mono text-[12px] text-ink-2 tabular-nums')}>{it.sku}</td>
                      <td className={td}>
                        {it.nome}
                        {motivo && <div className="text-[12px] text-ink-2">{motivo}</div>}
                      </td>
                      <td className={cx(td, 'w-[1%] whitespace-nowrap text-ink-2')}>{it.embalagem_rotulo}</td>
                      <td className={cx(td, 'text-right tabular-nums whitespace-nowrap')}>{formatarQuantidade(it.quantidade, it.unidade, { semSigla: true })}</td>
                      <td className={cx(td, 'text-right tabular-nums whitespace-nowrap')}>{formatBRL(it.preco_embalagem_cents)}</td>
                      <td className={cx(td, 'text-right tabular-nums whitespace-nowrap font-semibold')}>{formatBRL(it.subtotal_cents)}</td>
                    </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line bg-ground">
                    <td colSpan={5} className={cx(td, 'text-right font-semibold')}>Total</td>
                    <td className={cx(td, 'text-right whitespace-nowrap tabular-nums font-semibold')} data-testid="ia-orcamento.total">
                      {formatBRL(rascunho.total_cents)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </TableScroll>
          </div>
        )}
      </div>
      <ConfirmarPerigo
        open={confirmar !== null}
        titulo={confirmar === 'substituir' ? 'Substituir o rascunho anterior?' : 'Descartar a prévia do orçamento?'}
        rotulo={confirmar === 'substituir' ? 'Substituir' : 'Descartar'}
        testIds={{ confirmar: 'ia-orcamento.confirmar', cancelar: 'ia-orcamento.cancelar' }}
        aoConfirmar={() => confirmar === 'substituir' ? void abrirRevisao() : limparEFechar()}
        onClose={() => setConfirmar(null)}
      />
    </Dialog>
  );
}
