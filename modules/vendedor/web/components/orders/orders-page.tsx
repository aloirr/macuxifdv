'use client';

import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { RascunhoOrcamentoIaResposta, StatusIaUsuarioResposta, SugerirItensIaEntrada } from '@macuxi/platform-sdk';
import { localIsoDate } from '@macuxi/comum/fuso';
import { downloadBlob, errorMessage } from '@macuxi/platform-sdk/web';
import { Button, CampoBusca, CLASSE_CAMPO_BASE, ErrorBlock, EstadoVazio, FilterBar, LoadingBlock, type NoticeTone, PageHeader, RodapeFixo, rotuloComContagem, SelectField, useToast } from '@macuxi/ui/web';
import { ORDER_STATUS_LABEL, ORDER_STATUSES, type Order } from '../../../contracts';
import { correspondeASelecaoIa, opcoesDoRascunhoIa, podeExibirBotaoOrcamentoIa, podeExibirNovoPedido, prepararItensDeRevisaoIa } from '../../../domain/assistente-ia';
import { ordersToCsv } from '../../lib/csv';
import { type FiltrosPedidos, temFiltro } from '../../lib/filtros-url';
import { gerarOrcamentoIa, qk, sugerirItensIa, usePedidos, useSessaoDoBko, useStatusIa } from '../../lib/queries';
import { useFiltrosNaUrl } from '../../lib/use-filtros';
import { CardsPedidosErp } from './cards-pedidos-erp';
import { DecisoesAlcada } from './decisoes-alcada';
import { AvisoDeDecisao, useAtualizarPedidos } from './decisao';
import { IconeIaEstrelas } from './icone-ia-estrelas';
import { ModalNovoPedidoWeb, totalDosItensWeb } from './modal-novo-pedido';
import type { EstadoPagamentoWeb } from './seletor-cliente-pagamento-web';
import { ModalOrcamentoIa } from './modal-orcamento-ia';
import { OrderDrawer } from './order-drawer';
import { PainelRepetirFase2 } from './painel-repetir-fase2';
import { TabelaPedidos } from './tabela-pedidos';

/** "14/11 09:12" no fuso do tenant: cabe na coluna de 116 px sem reticências (o `title` traz a data completa). */
function dataCurta(iso: string, tz: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('pt-BR', { timeZone: tz, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

/**
 * Pedidos no BKO (RF-VEN-04/09, T-0029 §8; tabela simples R-20261118-214740, prancha 04): título com a contagem do
 * filtro inteiro (vem da API), busca com lupa, filtros na URL e uma tabela só: o pedido aguardando aprovação fica
 * na lista, com o botão "Ações ▾" na linha (sem quadro à parte). Atualiza ao abrir, ao focar a janela e depois
 * de decidir (RN-CORE-23, sem consulta periódica própria). A proteção real é na API (escopo, perfil, alçada).
 */
export function OrdersPage() {
  const sessao = useSessaoDoBko();
  const toast = useToast();
  const [filtros, mudar] = useFiltrosNaUrl();
  const [aberto, setAberto] = useState<Order | null>(null);
  const [novoPedidoAberto, setNovoPedidoAberto] = useState(false);
  const [iaAberta, setIaAberta] = useState(false);
  const [revisaoAberta, setRevisaoAberta] = useState(false);
  const [pagamentoAlterado, setPagamentoAlterado] = useState(false);
  const [revisao, setRevisao] = useState<{ rascunho: RascunhoOrcamentoIaResposta; pagamento: EstadoPagamentoWeb } | null>(null);
  const lista = usePedidos(filtros);
  const cache = useQueryClient();
  const statusIa = useStatusIa();
  const [aviso, setAviso] = useState<{ tom: NoticeTone; texto: string } | null>(null);
  const atualizar = useAtualizarPedidos();
  const tz = sessao.fuso;
  const perfilNorm = sessao.perfil.trim().toLowerCase();
  const podeCriar = Boolean(perfilNorm) && perfilNorm !== 'promotor' && perfilNorm !== 'admin';
  const mostrarNovoPedido = podeExibirNovoPedido({
    perfil: sessao.perfil,
    podeCriar,
  });
  const mostrarBotaoIa = podeExibirBotaoOrcamentoIa({
    perfil: sessao.perfil,
    disponivel: Boolean(statusIa.data?.disponivel && statusIa.data.usado_mes < statusIa.data.limite_mes),
    podeCriar,
  });

  // A chamada também consome cota quando o usuário altera a descrição ou sai durante a resposta.
  const atualizarCota = async <T extends Pick<RascunhoOrcamentoIaResposta, 'cota_usuario'>>(chamada: Promise<T>) => {
    try {
      const resposta = await chamada;
      const { usado_mes, limite_mes } = resposta.cota_usuario;
      cache.setQueryData<StatusIaUsuarioResposta>(qk.iaStatus, (atual) => atual && ({
        ...atual, usado_mes, limite_mes, disponivel: atual.disponivel && usado_mes < limite_mes,
      }));
      return resposta;
    } finally {
      void statusIa.refetch();
    }
  };
  const sugerir = (entrada: SugerirItensIaEntrada) => atualizarCota(sugerirItensIa(entrada));

  const pedidos = useMemo(() => lista.data?.pages.flatMap((p) => p.itens) ?? [], [lista.data]);
  const totalDoFiltro = lista.data?.pages[0]?.total_filtro;
  // vendedores para o filtro: os que aparecem nas páginas carregadas e nos pendentes (a API devolve só o escopo do usuário)
  const vendedores = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of pedidos) m.set(o.seller_id, o.seller_name);
    if (filtros.seller_id && !m.has(filtros.seller_id)) m.set(filtros.seller_id, 'Vendedor selecionado');
    return [...m.entries()];
  }, [pedidos, filtros.seller_id]);
  // filiais para o filtro: as dos pedidos carregados (T-0149; o nome vem do retrato do pedido)
  const filiais = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of pedidos) if (o.branch_id) m.set(o.branch_id, o.branch_name ?? 'Filial');
    if (filtros.branch_id && !m.has(filtros.branch_id)) m.set(filtros.branch_id, 'Filial selecionada');
    return [...m.entries()];
  }, [pedidos, filtros.branch_id]);
  const set = <K extends keyof FiltrosPedidos>(k: K, v: FiltrosPedidos[K]) => mudar({ [k]: v } as Partial<FiltrosPedidos>);

  const exportarCsv = () => {
    downloadBlob(new Blob([ordersToCsv(pedidos, tz)], { type: 'text/csv;charset=utf-8' }), `pedidos_${localIsoDate(new Date(), tz)}.csv`);
    toast('success', `CSV com ${pedidos.length} pedidos exportado.`);
  };
  // §P6 regra 3: a contagem é do filtro inteiro (vem da API); sem ela, a contagem das linhas carregadas e o "+"
  const quantidade = totalDoFiltro ? totalDoFiltro.quantidade : pedidos.length;
  const titulo = lista.data ? rotuloComContagem('Pedidos', quantidade, !totalDoFiltro && !!lista.hasNextPage) : 'Pedidos';

  const atualizarLista = () => {
    void lista.refetch();
    atualizar();
  };

  const vazio = (
    <EstadoVazio testId="pedidos.vazio" titulo={temFiltro(filtros) ? 'Nenhum pedido com esses filtros.' : 'Nenhum pedido ainda.'} />
  );

  return (
    <>
      <PageHeader title={titulo} />

      <CardsPedidosErp />

      <PainelRepetirFase2 />

      <FilterBar>
        <CampoBusca rotulo="Buscar cliente ou nº do pedido" value={filtros.q} maxLength={100} onChange={(e) => set('q', e.target.value)} data-testid="pedidos.filtro-busca" />
        <SelectField label="Situação" value={filtros.status} onChange={(e) => set('status', e.target.value)} data-testid="pedidos.filtro-status">
          <option value="">Todas</option>
          {ORDER_STATUSES.filter((s) => s !== 'draft' && s !== 'queued').map((s) => (
            <option key={s} value={s}>
              {ORDER_STATUS_LABEL[s]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Vendedor" value={filtros.seller_id} onChange={(e) => set('seller_id', e.target.value)} data-testid="pedidos.filtro-vendedor">
          <option value="">Todos</option>
          {vendedores.map(([id, nome]) => (
            <option key={id} value={id}>
              {nome}
            </option>
          ))}
        </SelectField>
        <SelectField label="Filial" value={filtros.branch_id} onChange={(e) => set('branch_id', e.target.value)} data-testid="pedidos.filtro-filial">
          <option value="">Todas</option>
          {filiais.map(([id, nome]) => (
            <option key={id} value={id}>
              {nome}
            </option>
          ))}
        </SelectField>
        <fieldset className="m-0 flex min-w-0 flex-col gap-[3px] border-0 p-0">
          <legend className="float-left mb-[3px] p-0 text-[12px] font-semibold text-ink-2">Período</legend>
          <div className={`${CLASSE_CAMPO_BASE} clear-both flex h-[34px] max-sm:min-h-[44px] items-center gap-1 px-2`}>
            <input type="date" aria-label="Período: de" className="w-[120px] bg-transparent text-[13px] outline-none" value={filtros.from} max={filtros.to || undefined} onChange={(e) => set('from', e.target.value)} data-testid="pedidos.filtro-de" />
            <span aria-hidden="true" className="text-ink-2">a</span>
            <input type="date" aria-label="Período: até" className="w-[120px] bg-transparent text-[13px] outline-none" value={filtros.to} min={filtros.from || undefined} onChange={(e) => set('to', e.target.value)} data-testid="pedidos.filtro-ate" />
          </div>
        </fieldset>
        {temFiltro(filtros) && (
          <Button size="sm" onClick={() => mudar({ status: '', seller_id: '', branch_id: '', from: '', to: '', q: '' })} data-testid="pedidos.limpar-filtros">
            Limpar filtros
          </Button>
        )}
      </FilterBar>

      {lista.isError && !lista.data && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
      {lista.isError && lista.data && <ErrorBlock message={`Não deu para atualizar agora: ${errorMessage(lista.error)}`} />}
      {lista.isPending && <LoadingBlock />}

      {lista.data && (
        <>
          <AvisoDeDecisao aviso={aviso} onClose={() => setAviso(null)} />

          <section aria-label="Pedidos" className={pedidos.length === 0 ? '' : 'overflow-hidden rounded-lg border border-line bg-surface'}>
            {pedidos.length === 0 ? vazio : <TabelaPedidos pedidos={pedidos} tz={tz} dataCurta={dataCurta} onAbrir={setAberto} onFeito={(tom, texto) => setAviso({ tom, texto })} />}
            {lista.hasNextPage && (
              <div className="flex justify-center p-3">
                <Button onClick={() => void lista.fetchNextPage()} disabled={lista.isFetchingNextPage} data-testid="pedidos.carregar-mais">
                  {lista.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
                </Button>
              </div>
            )}
          </section>

          <DecisoesAlcada />
        </>
      )}

      <RodapeFixo testId="pedidos.rodape" rotulo="Ações de pedidos">
        {mostrarNovoPedido && (
          <Button variant="primary" onClick={() => setNovoPedidoAberto(true)} data-testid="pedidos.novo-pedido">
            Novo pedido
          </Button>
        )}
        {mostrarNovoPedido && revisao ? (
          <Button variant="secondary" onClick={() => setRevisaoAberta(true)} data-testid="pedidos.retomar-ia">
            Retomar rascunho
          </Button>
        ) : mostrarBotaoIa && (
          <Button variant="secondary" onClick={() => setIaAberta(true)} data-testid="pedidos.gerar-ia">
            <span className="inline-flex items-center gap-1.5">
              <IconeIaEstrelas size={15} />
              <span>Gerar orçamento com IA</span>
            </span>
          </Button>
        )}
        <Button variant="secondary" onClick={atualizarLista} disabled={lista.isFetching} data-testid="pedidos.atualizar">
          {lista.isFetching ? 'Atualizando…' : 'Atualizar'}
        </Button>
        <Button variant="secondary" onClick={exportarCsv} disabled={pedidos.length === 0} data-testid="pedidos.exportar-csv">
          Exportar CSV
        </Button>
      </RodapeFixo>

      {mostrarNovoPedido && novoPedidoAberto && (
        <ModalNovoPedidoWeb
          aberto
          iaDisponivel={mostrarBotaoIa}
          onFechar={() => setNovoPedidoAberto(false)}
          onSugerirItens={sugerir}
        />
      )}

      {mostrarNovoPedido && revisao && (
        <ModalNovoPedidoWeb
          key={revisao.rascunho.telemetria_id}
          aberto={revisaoAberta}
          iaDisponivel={mostrarBotaoIa && !pagamentoAlterado}
          pagamentoAlterado={pagamentoAlterado}
          etapaInicial="itens"
          itensIniciais={prepararItensDeRevisaoIa(revisao.rascunho.itens)}
          pagamentoInicial={revisao.pagamento}
          alertasIniciais={revisao.rascunho.alertas}
          foraDoTotal={opcoesDoRascunhoIa(revisao.rascunho.nao_encontrados)}
          onFechar={() => setRevisaoAberta(false)}
          onDescartar={() => {
            setRevisaoAberta(false);
            setRevisao(null);
          }}
          onAjustar={() => {
            setRevisaoAberta(false);
            setIaAberta(true);
          }}
          onSugerirItens={sugerir}
        />
      )}

      {mostrarNovoPedido && (mostrarBotaoIa || iaAberta || revisao) && (
        <ModalOrcamentoIa
          aberto={iaAberta}
          iaDisponivel={mostrarBotaoIa}
          emRevisao={Boolean(revisao)}
          onPagamentoDaRevisao={(valido) => setPagamentoAlterado(!valido)}
          usadoMes={statusIa.data?.usado_mes ?? 0}
          limiteMes={statusIa.data?.limite_mes ?? 300}
          onFechar={() => {
            setIaAberta(false);
            if (revisao) setRevisaoAberta(true);
          }}
          onGerar={(entrada) => atualizarCota(gerarOrcamentoIa({ ...entrada, origem_app: 'bko' }))}
          onAbrirRevisao={(rascunho, pagamento) => {
            if (!pagamento.cliente || !pagamento.forma || !pagamento.prazo ||
                !correspondeASelecaoIa(rascunho, pagamento.cliente.id, pagamento.forma.id, pagamento.prazo.id)) {
              throw new Error('Confira o cliente e as condições de pagamento antes de revisar.');
            }
            const total = totalDosItensWeb(prepararItensDeRevisaoIa(rascunho.itens));
            if (!Number.isSafeInteger(total) || total !== rascunho.total_cents) {
              throw new Error('O total mudou. Confira os valores da prévia.');
            }
            setIaAberta(false);
            setPagamentoAlterado(false);
            const minimo = (rascunho as { minimo_prazo_cents?: number }).minimo_prazo_cents;
            setRevisao({
              rascunho,
              pagamento: minimo === undefined ? pagamento : {
                ...pagamento, prazo: { ...pagamento.prazo, valor_minimo_cents: minimo },
              },
            });
            setRevisaoAberta(true);
          }}
        />
      )}

      <OrderDrawer order={aberto} tz={tz} onClose={() => setAberto(null)} />
    </>
  );
}
