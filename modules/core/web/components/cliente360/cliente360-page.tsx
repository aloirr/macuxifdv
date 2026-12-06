'use client';

import { Suspense, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '@macuxi/platform-sdk/web';
import { formatBRL } from '@macuxi/comum';
import { Badge, classesDoBotao, ErrorBlock, KpiCard, KpiGrid, LoadingBlock, Notice, ObservacoesCliente, PageHeader, Panel, RodapeFixo, td, th, tdNum, thNum, TableScroll } from '@macuxi/ui/web';
import { Cliente360Schema, FormasPagamentoDisponiveisSchema } from '../../../contracts';
import { dataLocal, listarEnderecosDoCliente, linksDeContato, mesNaJanela12, observacaoComCadastro, resumoSemCompras, situacaoTitulo } from '../../../domain';
import { CodigosDoCliente } from '../codigos-cliente';
import { FotosCliente } from './fotos-cliente';
import { FilialCliente } from './filial-cliente';
import { NotasFiscaisItens } from './notas-fiscais-itens';
import { PagamentoCliente } from './pagamento-cliente';
import { useMe } from '../../lib/queries';
import { quando, rotuloResultado, sinais } from '../../lib/visitas';

/**
 * Cliente 360 no BKO (RF-CORE-04): cadastro, contatos (ligar e WhatsApp), financeiro (limite, saldo, crédito, bloqueio),
 * títulos, histórico de compras dos últimos 12 meses e últimas visitas. Lê `GET /v1/core/clientes/:id`, que responde 404
 * para cliente fora do escopo (RN-CORE-04) — a tela mostra a mesma mensagem nos dois casos.
 */
function Cliente360Conteudo() {
  const id = useSearchParams().get('id') ?? '';
  const fuso = useMe().data.tenant.timezone;
  const q = useQuery({
    queryKey: ['core', 'cliente360', id],
    queryFn: async () => Cliente360Schema.parse(await api<unknown>(`/core/clientes/${id}`)),
    enabled: Boolean(id),
  });
  // T-0089: lista das formas ativas do Vendedor; sem ela (Vendedor desligado, erro) as formas ficam só leitura
  const formasQ = useQuery({
    queryKey: ['core', 'formas-pagamento'],
    queryFn: async () => FormasPagamentoDisponiveisSchema.parse(await api<unknown>('/core/formas-pagamento')),
    enabled: Boolean(id),
    retry: false,
    staleTime: 5 * 60_000,
  });
  const ultimoDestino = useRef('');
  const fichaPronta = q.isSuccess;
  useEffect(() => {
    if (!fichaPronta) return;
    let observador: MutationObserver | undefined;
    let quadro = 0;
    function irParaSecao() {
      observador?.disconnect();
      cancelAnimationFrame(quadro);
      const hash = window.location.hash;
      if (hash !== '#filial-cliente' && hash !== '#pagamento-cliente') return;
      const chave = id + hash;
      if (ultimoDestino.current === chave) return;
      const painel = document.getElementById(hash.slice(1));
      if (!painel) return;
      const focarQuandoMontado = () => {
        // A filial depende de uma segunda consulta e inicialmente não renderiza seu painel.
        if (!painel.firstElementChild) return;
        observador?.disconnect();
        quadro = requestAnimationFrame(() => {
          ultimoDestino.current = chave;
          painel.focus({ preventScroll: true });
          painel.scrollIntoView({ block: 'start' });
        });
      };
      if (!painel.firstElementChild) {
        observador = new MutationObserver(focarQuandoMontado);
        observador.observe(painel, { childList: true });
      } else focarQuandoMontado();
    }
    irParaSecao();
    window.addEventListener('hashchange', irParaSecao);
    return () => {
      window.removeEventListener('hashchange', irParaSecao);
      observador?.disconnect();
      cancelAnimationFrame(quadro);
    };
  }, [id, fichaPronta]);
  if (!id) return <Notice tone="info">Abra um cliente pela Carteira ou pela lista de clientes.</Notice>;
  if (q.isPending) return <LoadingBlock label="Carregando o cliente…" />;
  if (q.isError) return <ErrorBlock message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  const { cliente, contatos, enderecos = [], financeiro, titulos, historico: historicoBruto, resumo_compras: compras, resumo_financeiro: fin, ultimas_visitas: visitas } = q.data;
  const hoje = dataLocal(new Date(), fuso);
  // RN-CORE-40: a lista usa a mesma janela de 12 meses dos cartões (o sync traz um mês a mais)
  const historico = historicoBruto.filter((h) => mesNaJanela12(h.ano_mes, hoje));
  const nome = cliente.nome_fantasia || cliente.razao_social;
  // depois dos códigos (ERP, FDV): o que não existe sai, como os códigos
  const identificacao = [cliente.razao_social !== nome ? cliente.razao_social : '', cliente.documento ?? '', [cliente.cidade, cliente.uf].filter(Boolean).join(' / ')].filter(Boolean).join(' · ');
  // RF-CORE-12 / RN-VEN-17: a API já manda o padrão primeiro; a mesma função pura do app marca o padrão e monta a linha
  const listaEnderecos = listarEnderecosDoCliente(enderecos, cliente.id);
  return (
    <>
    <div className="flex w-full flex-col gap-5" data-testid="cliente360.tela">
      <PageHeader
        title={nome}
        subtitle={<CodigosDoCliente cliente={cliente} forma="linha" depois={identificacao} testId="cliente360.codigos" />}
        badge={
          fin?.bloqueado ? (
            <Badge tone="danger">Bloqueado</Badge>
          ) : undefined
        }
      />
      {/* RN-CORE-81: até 3 fotos por item, logo abaixo do cabeçalho; o tipo que o perfil não abre não aparece */}
      <FotosCliente clienteId={cliente.id} nomeCliente={nome} fuso={fuso} />
      {/* RN-CORE-40: sem compra na janela de 12 meses, uma linha no lugar dos indicadores, sem zeros */}
      {resumoSemCompras(compras) ? (
        <p className="text-[13px] text-ink-2" data-testid="cliente360.sem-compras">
          Sem compras em 12 meses
        </p>
      ) : (
      <KpiGrid>
        <KpiCard label="Última compra" value={compras.ultima_compra_em ?? 'Nunca'} sub={compras.dias_sem_compra === null ? undefined : `há ${compras.dias_sem_compra} dias`} />
        <KpiCard label="Ticket médio" value={formatBRL(compras.ticket_medio_cents)} sub={compras.frequencia_media_dias ? `compra a cada ~${Math.round(compras.frequencia_media_dias)} dias` : undefined} />
        <KpiCard label="Compras em 12 meses" value={formatBRL(compras.total_12m_cents)} />
      </KpiGrid>
      )}
      <Panel title="Financeiro">
        {fin ? (
          <KpiGrid>
            <KpiCard label="Limite" value={formatBRL(fin.limite_cents)} />
            <KpiCard label="Crédito disponível" value={formatBRL(fin.credito_disponivel_cents)} />
            <KpiCard label="Crédito devolução (NCC)" value={formatBRL(fin.credito_devolucao_cents ?? 0)} />
            <KpiCard label="Vencidos" value={String(fin.vencidos_qtd)} sub={fin.vencidos_qtd > 0 ? `${formatBRL(fin.vencidos_cents)} · maior atraso ${fin.maior_atraso_dias} dias` : undefined} valueClass={fin.vencidos_qtd > 0 ? 'text-danger' : undefined} />
          </KpiGrid>
        ) : (
          <p className="text-[13px] text-ink-2">Sem dados do ERP.</p>
        )}
        {fin?.bloqueado && fin.motivo_bloqueio ? <p className="mt-2 text-[13px] font-semibold text-danger">Motivo do bloqueio: {fin.motivo_bloqueio}</p> : null}
      </Panel>

      <Panel title="Contatos">
        {contatos.length === 0 && <p className="text-[13px] text-ink-2">Nenhum contato cadastrado.</p>}
        <ul className="flex flex-col gap-2">
          {contatos.map((c) => {
            const links = linksDeContato(c);
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-3 text-[13px]" data-testid={`cliente360.contato.${c.id}`}>
                <span className="min-w-[200px] font-semibold">
                  {c.nome}
                  {c.principal ? ' (principal)' : ''}
                  {c.cargo ? <span className="block font-normal text-ink-2">{c.cargo}</span> : null}
                </span>
                {links.tel ? (
                  <a href={links.tel} className="font-semibold text-accent-ink underline">
                    Ligar
                  </a>
                ) : null}
                {links.whatsapp ? (
                  <a href={links.whatsapp} target="_blank" rel="noreferrer" className="font-semibold text-accent-ink underline">
                    WhatsApp
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel title={`Endereços de entrega (${listaEnderecos.length})`}>
        {listaEnderecos.length === 0 && <p className="text-[13px] text-ink-2">Nenhum endereço no ERP.</p>}
        <ul className="flex flex-col gap-2">
          {listaEnderecos.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-2 text-[13px]" data-testid={`cliente360.endereco.${e.id}`}>
              {e.padrao ? <Badge tone="neutral">Padrão</Badge> : null}
              {e.tipo === 'cobranca' ? <Badge tone="neutral">Cobrança</Badge> : null}
              {e.descricao ? <span className="font-semibold">{e.descricao}</span> : null}
              <span className={e.padrao ? 'font-semibold' : undefined}>{e.resumo}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <div id="filial-cliente" role="region" aria-label="Filial do cliente" tabIndex={-1} className="scroll-mt-20"><FilialCliente key={`filial-${cliente.id}`} clienteId={cliente.id} filialId={cliente.filial_id} externalId={cliente.external_id} /></div>

      <div id="pagamento-cliente" role="region" aria-label="Pagamento do cliente" tabIndex={-1} className="scroll-mt-20"><PagamentoCliente key={cliente.id} clienteId={cliente.id} prazoMedioMaxDias={cliente.prazo_medio_max_dias ?? null} formas={cliente.formas_pagamento ?? []} formasDisponiveis={formasQ.data?.formas ?? null} /></div>

      {/* RN-CORE-17: linha automática no topo, texto do ERP intacto abaixo */}
      <ObservacoesCliente automatica={observacaoComCadastro(null, cliente.cadastro_campos_faltantes ?? [])} texto={cliente.observacao ?? null} />

      <Panel title={`Títulos (${titulos.length})`}>
        <TableScroll minWidth={620}>
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr>
                <th className={th}>Documento</th>
                <th className={th}>Vencimento</th>
                <th className={thNum}>Valor</th>
                <th className={thNum}>Saldo</th>
                <th className={th}>Situação</th>
              </tr>
            </thead>
            <tbody>
              {titulos.length === 0 && (
                <tr>
                  <td className={td} colSpan={5}>
                    Sem títulos na janela de 90 dias.
                  </td>
                </tr>
              )}
              {titulos.map((t) => {
                const s = situacaoTitulo(t, hoje);
                return (
                  <tr key={t.id}>
                    <td className={td}>
                      {t.documento}
                      {t.parcela ? `/${t.parcela}` : ''}
                    </td>
                    <td className={td}>{t.vencimento}</td>
                    <td className={tdNum}>{formatBRL(t.valor_cents)}</td>
                    <td className={tdNum}>{formatBRL(t.saldo_cents)}</td>
                    <td className={td}>
                      <Badge tone={s.situacao === 'vencido' ? 'danger' : s.situacao === 'a_vencer' ? 'warning' : 'neutral'}>
                        {s.situacao === 'vencido' ? `Vencido há ${s.dias_atraso} dias` : s.situacao === 'a_vencer' ? 'A vencer' : s.situacao === 'liquidado' ? 'Liquidado' : 'Cancelado'}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      </Panel>

      <NotasFiscaisItens clienteId={cliente.id} />

      <Panel title="Histórico de compras (12 meses)">
        <TableScroll minWidth={520}>
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr>
                <th className={th}>Mês</th>
                <th className={thNum}>Valor</th>
                <th className={thNum}>Pedidos</th>
                <th className={thNum}>Itens</th>
              </tr>
            </thead>
            <tbody>
              {historico.length === 0 && (
                <tr>
                  <td className={td} colSpan={4}>
                    Sem compras no período.
                  </td>
                </tr>
              )}
              {[...historico].sort((a, b) => b.ano_mes.localeCompare(a.ano_mes)).map((h) => (
                <tr key={h.id}>
                  <td className={td}>{h.ano_mes}</td>
                  <td className={tdNum}>{formatBRL(h.valor_cents)}</td>
                  <td className={tdNum}>{h.pedidos}</td>
                  <td className={tdNum}>{h.itens}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Panel>

      <Panel title="Últimas visitas">
        {visitas.length === 0 && <p className="text-[13px] text-ink-2">Nenhuma visita registrada.</p>}
        <ul className="flex flex-col gap-1 text-[13px]">
          {visitas.map((v) => (
            <li key={v.id}>
              {quando(v.checkin_em, fuso)} · {rotuloResultado(v.resultado ?? null)}
              {sinais({ fora_do_raio: v.fora_do_raio, sem_gps: v.sem_gps, sugere_coordenada: v.sugere_coordenada, extra: v.extra }).length > 0 ? ` · ${sinais({ fora_do_raio: v.fora_do_raio, sem_gps: v.sem_gps, sugere_coordenada: v.sugere_coordenada, extra: v.extra }).join(', ')}` : ''}
            </li>
          ))}
        </ul>
      </Panel>
      {!financeiro && <Notice tone="info">O financeiro deste cliente ainda não veio do ERP.</Notice>}
    </div>
    <RodapeFixo testId="cliente360.rodape" rotulo="Ações do cliente">
      <Link href="/carteira" className={classesDoBotao('secondary')}>
        Voltar à carteira
      </Link>
    </RodapeFixo>
    </>
  );
}

export function Cliente360Page() {
  return (
    <Suspense fallback={<LoadingBlock label="Carregando o cliente…" />}>
      <Cliente360Conteudo />
    </Suspense>
  );
}
