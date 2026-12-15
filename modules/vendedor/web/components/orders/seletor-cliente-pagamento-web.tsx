'use client';

/**
 * Seletor reutilizável de Cliente + Forma de pagamento + Prazo (RN-VEN-24/25 e RN-VEN-48)
 * para os modais "Novo pedido" e "Gerar orçamento com IA" no BKO Web.
 *
 * Respeita "MENOS É MAIS": grade horizontal de 12 colunas preenchendo a largura útil antes de descer.
 * Consulta `GET /v1/core/clientes`, `GET /v1/core/clientes/:id` (limites do cliente) e
 * `GET /v1/vendedor/pedidos/formas-pagamento` (com `valor_minimo_cents`) em `useEffect`.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatBRL } from '@macuxi/comum';
import type { ClienteListaItem } from '@macuxi/core/contracts';
import { AsteriscoObrigatorio, CampoBusca, CampoFormulario, CLASSE_CAMPO, cx, FOCO_VISIVEL } from '@macuxi/ui/web';
import type { FormaPagamento, PrazoPagamento } from '../../../contracts';
import {
  descricaoDoPrazo,
  formasDaLista,
  formasDoCliente,
  pagamentoPadrao,
  prazosDaForma,
  type LimitePagamentoDoCliente,
} from '../../../domain/pagamento';
import {
  buscarClientesParaPedido,
  buscarFormasEPrazosPedido,
  buscarLimitesClientePedido,
} from '../../lib/queries';

export interface ClienteSelecionadoWeb {
  id: string;
  nome: string;
  codigo: string | null;
  filial_id: string | null;
}

export interface EstadoPagamentoWeb {
  cliente: ClienteSelecionadoWeb | null;
  forma: FormaPagamento | null;
  prazo: PrazoPagamento | null;
}

export interface PropsSeletorClientePagamentoWeb {
  aberto: boolean;
  prefixoTestId: string;
  estado: EstadoPagamentoWeb;
  onMudar: (proximo: EstadoPagamentoWeb, conferencia?: 'pendente' | 'confirmada' | 'alterada' | 'falha') => void;
  /** Dados opcionais pré-carregados (útil em testes ou quando o chamador já carregou). */
  clientesIniciais?: readonly ClienteListaItem[];
  formasIniciais?: readonly FormaPagamento[];
  prazosIniciais?: readonly PrazoPagamento[];
}

export function SeletorClientePagamentoWeb({
  aberto,
  prefixoTestId,
  estado,
  onMudar,
  clientesIniciais,
  formasIniciais,
  prazosIniciais,
}: PropsSeletorClientePagamentoWeb) {
  const [busca, setBusca] = useState('');
  const [clientes, setClientes] = useState<readonly ClienteListaItem[]>(clientesIniciais ?? []);
  const [carregandoClientes, setCarregandoClientes] = useState(false);
  const [falhaBusca, setFalhaBusca] = useState(false);
  const [formas, setFormas] = useState<readonly FormaPagamento[]>(formasIniciais ?? []);
  const [prazos, setPrazos] = useState<readonly PrazoPagamento[]>(prazosIniciais ?? []);
  const [limites, setLimites] = useState<LimitePagamentoDoCliente>({
    formas_pagamento: null,
    prazo_medio_max_dias: null,
  });
  const [carregandoLimites, setCarregandoLimites] = useState(false);
  const [falhaLimites, setFalhaLimites] = useState(false);
  const [formasProntas, setFormasProntas] = useState(Boolean(formasIniciais));
  const ultimaSelecao = useRef({ estado, onMudar });
  useEffect(() => { ultimaSelecao.current = { estado, onMudar }; }, [estado, onMudar]);

  // Busca clientes da carteira autorizada com debounce curto
  useEffect(() => {
    if (clientesIniciais) return;
    setClientes([]);
    setFalhaBusca(false);
    if (!aberto || estado.cliente) {
      setCarregandoClientes(false);
      return;
    }
    const ctrl = new AbortController();
    setCarregandoClientes(true);
    const timer = setTimeout(() => {
      void buscarClientesParaPedido(busca, ctrl.signal)
        .then((itens) => {
          if (ctrl.signal.aborted) return;
          setClientes(itens);
          setCarregandoClientes(false);
        })
        .catch(() => {
          if (ctrl.signal.aborted) return;
          setClientes([]);
          setFalhaBusca(true);
          setCarregandoClientes(false);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [aberto, busca, clientesIniciais, estado.cliente]);

  const opcoesForma = useMemo(
    () => formasDaLista(formas, limites.formas_pagamento),
    [formas, limites.formas_pagamento],
  );
  const opcoesPrazo = useMemo(
    () => (estado.forma ? prazosDaForma(prazos, estado.forma.id, limites.prazo_medio_max_dias) : []),
    [prazos, estado.forma, limites.prazo_medio_max_dias],
  );

  // Ajustar remonta o seletor. Confira os limites tanto nessa volta quanto ao trocar de cliente.
  const clienteId = estado.cliente?.id;
  useEffect(() => {
    setFormasProntas(false);
    setFormas([]);
    setPrazos([]);
    setLimites({ formas_pagamento: null, prazo_medio_max_dias: null });
    if (!aberto || !clienteId) {
      setCarregandoLimites(false);
      setFalhaLimites(false);
      return;
    }
    const { cliente, forma, prazo } = ultimaSelecao.current.estado;
    if (!cliente || cliente.id !== clienteId) return;
    const ctrl = new AbortController();
    setCarregandoLimites(true);
    setFalhaLimites(false);
    if (forma || prazo) ultimaSelecao.current.onMudar({ cliente, forma: null, prazo: null }, 'pendente');
    // As listas vigentes e os limites do cliente têm de pertencer à mesma abertura.
    const opcoes = formasIniciais ? Promise.resolve({ formas: formasIniciais, prazos: prazosIniciais ?? [] }) :
      buscarFormasEPrazosPedido(ctrl.signal);
    void Promise.all([buscarLimitesClientePedido(clienteId, ctrl.signal), opcoes])
      .then(([lim, dados]) => {
        if (ctrl.signal.aborted || ultimaSelecao.current.estado.cliente?.id !== clienteId) return;
        setFormas(dados.formas);
        setPrazos(dados.prazos);
        setFormasProntas(true);
        setLimites({ formas_pagamento: lim.formas_pagamento, prazo_medio_max_dias: lim.prazo_medio_max_dias });
        const permitidas = formasDoCliente(dados.formas, lim.formas_pagamento);
        const antiga = permitidas.find((f) => f.id === forma?.id);
        const anterior = antiga && prazosDaForma(dados.prazos, antiga.id, lim.prazo_medio_max_dias).find((p) => p.id === prazo?.id);
        const padrao = forma || prazo ? null : pagamentoPadrao(permitidas, dados.prazos, lim.prazo_medio_max_dias);
        const vigente = antiga && anterior && cliente.filial_id === lim.filial_id &&
          (anterior.percentual_ajuste ?? 0) === (prazo?.percentual_ajuste ?? 0) &&
          (anterior.valor_minimo_cents ?? 0) === (prazo?.valor_minimo_cents ?? 0);
        ultimaSelecao.current.onMudar({
          cliente: { ...cliente, filial_id: lim.filial_id },
          forma: ((antiga ?? padrao?.forma) as FormaPagamento | undefined) ?? null,
          prazo: ((anterior ?? padrao?.prazo) as PrazoPagamento | undefined) ?? null,
        }, forma || prazo ? vigente ? 'confirmada' : 'alterada' : undefined);
      })
      .catch(() => {
        if (ctrl.signal.aborted || ultimaSelecao.current.estado.cliente?.id !== clienteId) return;
        setFalhaLimites(true);
        ultimaSelecao.current.onMudar({ cliente: { ...cliente, filial_id: null }, forma: null, prazo: null }, 'falha');
      })
      .finally(() => { if (!ctrl.signal.aborted) setCarregandoLimites(false); });
    return () => ctrl.abort();
  }, [aberto, clienteId, formasIniciais, prazosIniciais]);

  const selecionarCliente = (item: ClienteListaItem) => {
    const cliente = {
      id: item.id,
      nome: item.nome_fantasia?.trim() || item.razao_social,
      codigo: item.external_id ?? item.codigo_fdv ?? null,
      filial_id: null,
    };
    setBusca('');
    setClientes([]);
    onMudar({ cliente, forma: null, prazo: null });
  };

  const trocarForma = (formaId: string) => {
    const f = formas.find((x) => x.id === formaId && x.ativo &&
      (!limites.formas_pagamento?.length || limites.formas_pagamento.includes(x.codigo))) ?? null;
    if (!f) {
      onMudar({ ...estado, forma: null, prazo: null });
      return;
    }
    const prazosDisponiveis = prazosDaForma(prazos, f.id, limites.prazo_medio_max_dias);
    const prazoMantido = prazosDisponiveis.find((p) => p.id === estado.prazo?.id) ?? prazosDisponiveis[0] ?? null;
    onMudar({
      ...estado,
      forma: f,
      prazo: (prazoMantido as PrazoPagamento | null) ?? null,
    });
  };

  const trocarPrazo = (prazoId: string) => {
    const p = prazos.find((x) => x.id === prazoId && opcoesPrazo.some((op) => op.id === x.id)) ?? null;
    onMudar({ ...estado, prazo: p });
  };

  const listaFiltrada = useMemo(() => {
    if (!clientesIniciais) return clientes.slice(0, 8);
    const termo = busca.trim().toLowerCase();
    if (!termo) return clientesIniciais.slice(0, 8);
    return clientesIniciais
      .filter((c) =>
        `${c.nome_fantasia ?? ''} ${c.razao_social} ${c.external_id ?? ''} ${c.documento ?? ''}`
          .toLowerCase()
          .includes(termo),
      )
      .slice(0, 8);
  }, [clientes, clientesIniciais, busca]);

  const prontas = Boolean(estado.cliente && formasProntas && !carregandoLimites && !falhaLimites);
  const semForma = prontas && !opcoesForma.some((o) => o.habilitada);
  const semPrazo = prontas && !semForma && (estado.forma ? !opcoesPrazo.length :
    !pagamentoPadrao(formasDoCliente(formas, limites.formas_pagamento), prazos, limites.prazo_medio_max_dias));
  const orientacao = falhaLimites ? 'Não foi possível consultar as condições. Selecione o cliente de novo.'
    : semForma ? 'Sem forma de pagamento disponível. Troque o cliente.'
    : semPrazo ? 'Sem prazo disponível. Troque a forma de pagamento ou o cliente.'
    : null;

  return (
    <div
      className="grid min-w-0 grid-cols-12 gap-3 rounded-md border border-line bg-ground p-3 [overflow-wrap:anywhere]"
      data-testid={`${prefixoTestId}.cliente-pagamento`}
    >
      <div className="col-span-12 flex min-w-0 flex-col gap-1 md:col-span-6">
        {estado.cliente ? (
          <>
          <span className="text-[12px] font-semibold text-accent-ink">Cliente<AsteriscoObrigatorio /></span>
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-accent bg-accent-soft px-3 py-1.5 text-[13px]"
            data-testid={`${prefixoTestId}.cliente-selecionado`}
          >
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-ink">{estado.cliente.nome}</div>
              {estado.cliente.codigo && (
                <div className="font-mono text-[12px] text-ink-2 tabular-nums">{estado.cliente.codigo}</div>
              )}
            </div>
            <button
              type="button"
              disabled={carregandoLimites}
              data-testid={`${prefixoTestId}.trocar-cliente`}
              onClick={() => {
                setFormasProntas(false);
                setFormas([]);
                setPrazos([]);
                setClientes([]);
                setFalhaLimites(false);
                setCarregandoLimites(false);
                setLimites({ formas_pagamento: null, prazo_medio_max_dias: null });
                onMudar({ cliente: null, forma: null, prazo: null });
              }}
              className={cx('shrink-0 text-[13px] font-semibold text-accent-ink hover:underline max-md:min-h-11', FOCO_VISIVEL)}
            >
              Trocar
            </button>
          </div>
          </>
        ) : (
          <div className="flex flex-col gap-1.5">
            <CampoFormulario rotulo="Cliente">
            <CampoBusca
              rotulo="Buscar cliente por nome, código ou CNPJ"
              className="max-w-full sm:w-full!"
              value={busca}
              maxLength={80}
              onChange={(e) => {
                setClientes([]);
                setFalhaBusca(false);
                setBusca(e.target.value);
              }}
              data-testid={`${prefixoTestId}.busca-cliente`}
            />
            </CampoFormulario>
            <div
              aria-live="polite"
              className="max-h-36 overflow-y-auto rounded-md border border-line bg-surface divide-y divide-line-soft"
              data-testid={`${prefixoTestId}.lista-clientes`}
            >
              {carregandoClientes ? (
                <div className="px-3 py-2 text-[12px] text-ink-2">Buscando clientes…</div>
              ) : falhaBusca ? (
                <div role="alert" className="px-3 py-2 text-[13px] text-danger">Não foi possível buscar os clientes. Tente outra busca.</div>
              ) : listaFiltrada.length === 0 ? (
                <div className="px-3 py-2 text-[12px] text-ink-2">Nenhum cliente encontrado.</div>
              ) : (
                listaFiltrada.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    data-testid={`${prefixoTestId}.cliente-${c.id}`}
                    onClick={() => selecionarCliente(c)}
                    className={cx('flex w-full flex-col px-3 py-1.5 text-left hover:bg-ground max-md:min-h-11', FOCO_VISIVEL)}
                  >
                    <span className="text-[13px] font-medium text-ink">
                      {c.nome_fantasia?.trim() || c.razao_social}
                    </span>
                    <span className="text-[12px] text-ink-2">
                      {(c.external_id || c.codigo_fdv) && <span className="font-mono tabular-nums">{c.external_id || c.codigo_fdv}</span>}
                      {(c.external_id || c.codigo_fdv) && (c.cidade || c.uf) ? ' · ' : ''}
                      {[c.cidade, c.uf].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      <CampoFormulario rotulo="Forma de pagamento" className="col-span-12 md:col-span-3">
        <select
          required
          className={CLASSE_CAMPO}
          value={prontas ? estado.forma?.id ?? '' : ''}
          disabled={!prontas || semForma}
          onChange={(e) => trocarForma(e.target.value)}
          data-testid={`${prefixoTestId}.forma`}
        >
          <option value="">{carregandoLimites ? 'Consultando…' : !estado.cliente ? 'Selecione o cliente' : semForma || falhaLimites ? '—' : 'Escolha'}</option>
          {prontas && opcoesForma.map((op) => (
            <option key={op.forma.id} value={op.forma.id} disabled={!op.habilitada}>
              {op.habilitada ? op.forma.nome : `${op.forma.nome} (não aceita)`}
            </option>
          ))}
        </select>
      </CampoFormulario>

      <CampoFormulario rotulo="Prazo" className="col-span-12 md:col-span-3">
        <select
          required
          className={CLASSE_CAMPO}
          value={prontas ? estado.prazo?.id ?? '' : ''}
          disabled={!prontas || !estado.forma || semPrazo}
          onChange={(e) => trocarPrazo(e.target.value)}
          data-testid={`${prefixoTestId}.prazo`}
        >
          <option value="">{semForma || semPrazo || falhaLimites ? '—' : estado.forma ? 'Escolha' : 'Escolha a forma'}</option>
          {prontas && opcoesPrazo.map((p) => {
            const minCents = p.valor_minimo_cents ?? 0;
            const rotulo =
              minCents > 0
                ? `${descricaoDoPrazo(p)} (mín. ${formatBRL(minCents)})`
                : descricaoDoPrazo(p);
            return (
              <option key={p.id} value={p.id}>
                {rotulo}
              </option>
            );
          })}
        </select>
      </CampoFormulario>
      {orientacao && <p role="alert" className="col-span-12 text-[13px] text-danger">{orientacao}</p>}
    </div>
  );
}
