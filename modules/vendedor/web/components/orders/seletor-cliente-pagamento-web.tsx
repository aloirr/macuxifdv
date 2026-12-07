'use client';

/**
 * Seletor reutilizável de Cliente + Forma de pagamento + Prazo (RN-VEN-24/25 e RN-VEN-48)
 * para os modais "Novo pedido" e "Gerar orçamento com IA" no BKO Web.
 *
 * Respeita "MENOS É MAIS": grade horizontal de 12 colunas preenchendo a largura útil antes de descer.
 * Consulta `GET /v1/core/clientes`, `GET /v1/core/clientes/:id` (limites do cliente) e
 * `GET /v1/vendedor/pedidos/formas-pagamento` (com `valor_minimo_cents`) em `useEffect`.
 */
import { useEffect, useMemo, useState } from 'react';
import { formatBRL } from '@macuxi/comum';
import type { ClienteListaItem } from '@macuxi/core/contracts';
import { CampoBusca, SelectField } from '@macuxi/ui/web';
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
  onMudar: (proximo: EstadoPagamentoWeb) => void;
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
  const [formas, setFormas] = useState<readonly FormaPagamento[]>(formasIniciais ?? []);
  const [prazos, setPrazos] = useState<readonly PrazoPagamento[]>(prazosIniciais ?? []);
  const [limites, setLimites] = useState<LimitePagamentoDoCliente>({
    formas_pagamento: null,
    prazo_medio_max_dias: null,
  });
  const [carregandoLimites, setCarregandoLimites] = useState(false);

  // Carrega formas e prazos ativos ao abrir o modal
  useEffect(() => {
    if (!aberto || formasIniciais) return;
    const ctrl = new AbortController();
    void buscarFormasEPrazosPedido(ctrl.signal)
      .then((res) => {
        setFormas(res.formas);
        setPrazos(res.prazos);
      })
      .catch(() => {
        // Falha silenciosa: mantém lista atual se offline ou cancelado
      });
    return () => ctrl.abort();
  }, [aberto, formasIniciais]);

  // Busca clientes da carteira autorizada com debounce curto
  useEffect(() => {
    if (!aberto || clientesIniciais || estado.cliente) return;
    const ctrl = new AbortController();
    setCarregandoClientes(true);
    const timer = setTimeout(() => {
      void buscarClientesParaPedido(busca, ctrl.signal)
        .then((itens) => {
          setClientes(itens);
          setCarregandoClientes(false);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setCarregandoClientes(false);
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

  const selecionarCliente = (item: ClienteListaItem) => {
    const clienteSel: ClienteSelecionadoWeb = {
      id: item.id,
      nome: item.nome_fantasia?.trim() || item.razao_social,
      codigo: item.external_id ?? item.codigo_fdv ?? null,
      filial_id: null,
    };
    setBusca('');
    const padraoSemLimite = pagamentoPadrao(formasDoCliente(formas, null), prazos, null);
    onMudar({
      cliente: clienteSel,
      forma: (padraoSemLimite?.forma as FormaPagamento | undefined) ?? null,
      prazo: (padraoSemLimite?.prazo as PrazoPagamento | undefined) ?? null,
    });

    setCarregandoLimites(true);
    void buscarLimitesClientePedido(item.id)
      .then((lim) => {
        setLimites({
          formas_pagamento: lim.formas_pagamento,
          prazo_medio_max_dias: lim.prazo_medio_max_dias,
        });
        const padrao = pagamentoPadrao(
          formasDoCliente(formas, lim.formas_pagamento),
          prazos,
          lim.prazo_medio_max_dias,
        );
        onMudar({
          cliente: { ...clienteSel, filial_id: lim.filial_id },
          forma: (padrao?.forma as FormaPagamento | undefined) ?? null,
          prazo: (padrao?.prazo as PrazoPagamento | undefined) ?? null,
        });
      })
      .catch(() => {
        setLimites({ formas_pagamento: null, prazo_medio_max_dias: null });
      })
      .finally(() => setCarregandoLimites(false));
  };

  const trocarForma = (formaId: string) => {
    const f = formas.find((x) => x.id === formaId) ?? null;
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
    const p = prazos.find((x) => x.id === prazoId) ?? null;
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

  return (
    <div
      className="grid grid-cols-12 gap-3 rounded-md border border-line bg-ground/60 p-3"
      data-testid={`${prefixoTestId}.cliente-pagamento`}
    >
      <div className="col-span-12 md:col-span-6 flex flex-col gap-1.5">
        <span className="text-[12px] font-semibold text-ink-2">Cliente *</span>
        {estado.cliente ? (
          <div
            className="flex items-center justify-between gap-2 rounded-md border border-accent bg-accent-soft/60 px-3 py-1.5 text-[13px]"
            data-testid={`${prefixoTestId}.cliente-selecionado`}
          >
            <div className="min-w-0">
              <div className="truncate font-semibold text-ink">{estado.cliente.nome}</div>
              {estado.cliente.codigo && (
                <div className="text-[11px] text-ink-2">Cód. {estado.cliente.codigo}</div>
              )}
            </div>
            <button
              type="button"
              data-testid={`${prefixoTestId}.trocar-cliente`}
              onClick={() => {
                setLimites({ formas_pagamento: null, prazo_medio_max_dias: null });
                onMudar({ cliente: null, forma: null, prazo: null });
              }}
              className="shrink-0 text-[12px] font-semibold text-accent-ink hover:underline"
            >
              Trocar
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <CampoBusca
              rotulo="Buscar cliente por nome, código ou CNPJ"
              value={busca}
              maxLength={80}
              onChange={(e) => setBusca(e.target.value)}
              data-testid={`${prefixoTestId}.busca-cliente`}
            />
            <div
              className="max-h-36 overflow-y-auto rounded-md border border-line bg-surface divide-y divide-line-soft"
              data-testid={`${prefixoTestId}.lista-clientes`}
            >
              {carregandoClientes ? (
                <div className="px-3 py-2 text-[12px] text-ink-2">Buscando clientes…</div>
              ) : listaFiltrada.length === 0 ? (
                <div className="px-3 py-2 text-[12px] text-ink-2">Nenhum cliente encontrado.</div>
              ) : (
                listaFiltrada.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    data-testid={`${prefixoTestId}.cliente-${c.id}`}
                    onClick={() => selecionarCliente(c)}
                    className="flex w-full flex-col px-3 py-1.5 text-left hover:bg-ground"
                  >
                    <span className="truncate text-[13px] font-medium text-ink">
                      {c.nome_fantasia?.trim() || c.razao_social}
                    </span>
                    <span className="truncate text-[11px] text-ink-2">
                      {[c.external_id ? `Cód. ${c.external_id}` : null, c.cidade, c.uf]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      <div className="col-span-12 md:col-span-3">
        <SelectField
          label="Forma de pagamento *"
          ordem="recebida"
          value={estado.forma?.id ?? ''}
          disabled={!estado.cliente || carregandoLimites}
          onChange={(e) => trocarForma(e.target.value)}
          data-testid={`${prefixoTestId}.forma`}
        >
          <option value="">{estado.cliente ? 'Escolha' : 'Selecione o cliente'}</option>
          {opcoesForma.map((op) => (
            <option key={op.forma.id} value={op.forma.id} disabled={!op.habilitada}>
              {op.habilitada ? op.forma.nome : `${op.forma.nome} (não aceita)`}
            </option>
          ))}
        </SelectField>
      </div>

      <div className="col-span-12 md:col-span-3">
        <SelectField
          label="Prazo *"
          ordem="recebida"
          value={estado.prazo?.id ?? ''}
          disabled={!estado.cliente || !estado.forma || carregandoLimites}
          onChange={(e) => trocarPrazo(e.target.value)}
          data-testid={`${prefixoTestId}.prazo`}
        >
          <option value="">{estado.forma ? 'Escolha' : 'Escolha a forma'}</option>
          {opcoesPrazo.map((p) => {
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
        </SelectField>
      </div>
    </div>
  );
}
