'use client';

import { FotosCliente } from '../cliente360/fotos-cliente';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { errorMessage } from '@macuxi/platform-sdk/web';
import {
  Badge,
  Button,
  CampoBusca,
  type ColunaDaTabela,
  Drawer,
  ErrorBlock,
  EstadoVazio,
  FilterBar,
  formatDateTimeFull,
  IconAlert,
  LoadingBlock,
  SelectField,
  SEPARADOR_CODIGOS,
  TabelaDados,
} from '@macuxi/ui/web';
import type { HistoricoPreCadastro, RecusadoItem } from '../../../contracts';
import { CodigosDoCliente, textoDosCodigosDoCliente } from '../codigos-cliente';
import { rotuloDoCampo } from '../../../app/lib/pre-cadastro-formulario';
import {
  buscaDoQDaUrl,
  buscaParaApi,
  codigoErpDoAceite,
  LIMPAR_FILTROS_RECUSADOS,
  ROTULO_BUSCA_RECUSADOS,
  seloDaSituacao,
  situacaoDaGaveta,
  SITUACOES_RECUSADO,
  temFiltroRecusados,
  tentativasEmOrdem,
  textoDeQuemEnviou,
  textoDoResultado,
  type FiltrosRecusados,
} from '../../lib/pre-cadastro';
import { acoesDaLinhaDoPreCadastro } from '../../lib/pre-cadastro-janela';
import { useMe } from '../../lib/queries';
import { CHAVE_RECUSADOS, criarApiRecusados, type ApiRecusados } from './api';

const P = 'core.pre_cadastros';

export interface PropsPreCadastrosRecusados {
  filtros: FiltrosRecusados;
  /** Muda a URL (`null` apaga a chave). */
  mudar: (patch: Record<string, string | null>) => void;
  /** "Editar" da linha: a página abre a janela (`?editar=<id>`). */
  aoEditar: (clienteId: string) => void;
  api?: ApiRecusados;
}

/**
 * Clientes › Pré-cadastros recusados (v1.0.30; RN-CORE-78 e RN-CORE-79; ADR 0069 §7; spec `bko-pre-cadastros-recusados.md`): lista com
 * filtros na URL, "Ver histórico" (gaveta com as tentativas) e "Editar" (janela do pré-cadastro, revisão nova do mesmo cliente; só no
 * recusado). Ver exige `cliente.pre_cadastro_recusados` (a página monta a aba só com ela); editar, `cliente.pre_cadastro_corrigir`. A API revalida.
 */
export function PreCadastrosRecusados({ filtros, mudar, aoEditar, api: apiInjetada }: PropsPreCadastrosRecusados) {
  const apiR = useMemo(() => apiInjetada ?? criarApiRecusados(), [apiInjetada]);
  const fuso = useMe().data.tenant.timezone;
  const [busca, setBusca] = useState(filtros.q);
  const [aberto, setAberto] = useState<RecusadoItem | null>(null);
  const podeCorrigir = usePode('cliente.pre_cadastro_corrigir');

  // o último `q` que o próprio campo mandou à URL: o eco dele não volta ao campo (apagaria o que foi digitado durante a espera)
  const qEnviado = useRef(filtros.q);
  // busca ao digitar, com espera de 300 ms (§P4)
  useEffect(() => {
    if (busca.trim() === filtros.q) return;
    const t = setTimeout(() => {
      qEnviado.current = busca.trim();
      mudar({ q: busca.trim() || null });
    }, 300);
    return () => clearTimeout(t);
  }, [busca]);
  // o `q` da URL mudou por fora (voltar, limpar filtros): o campo acompanha
  useEffect(() => {
    const novo = buscaDoQDaUrl(filtros.q, qEnviado.current);
    qEnviado.current = filtros.q;
    if (novo !== null) setBusca(novo);
  }, [filtros.q]);

  const lista = useInfiniteQuery({
    queryKey: [...CHAVE_RECUSADOS, 'lista', { situacao: filtros.situacao, q: filtros.q }],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => apiR.listar({ situacao: filtros.situacao, busca: buscaParaApi(filtros.q), cursor: pageParam || undefined }, signal),
    getNextPageParam: (p) => p.proximo_cursor ?? undefined,
  });
  const linhas = useMemo(() => (lista.data?.pages ?? []).flatMap((p) => p.itens), [lista.data]);
  const comFiltro = temFiltroRecusados(filtros);

  const colunas: ColunaDaTabela<RecusadoItem>[] = [
    { id: 'codigo', titulo: 'Código', celula: (l) => <CodigosDoCliente cliente={l} forma="empilhado" testId={`${P}.linha.${l.cliente_id}.codigo`} />, texto: (l) => textoDosCodigosDoCliente(l), largura: '92px' },
    { id: 'documento', titulo: 'CPF/CNPJ', celula: (l) => <span className="tabular-nums">{l.documento_mascarado ?? '—'}</span>, texto: (l) => l.documento_mascarado ?? '', largura: '190px' },
    { id: 'razao', titulo: 'Razão social', celula: (l) => <span className="block truncate font-semibold" title={l.razao_social}>{l.razao_social}</span>, texto: (l) => l.razao_social },
    { id: 'vendedor', titulo: 'Vendedor', celula: (l) => l.vendedor?.nome ?? '—', texto: (l) => l.vendedor?.nome ?? '', largura: '128px', prioridade: 2 },
    { id: 'data', titulo: 'Recusado em', celula: (l) => <span className="tabular-nums">{formatDateTimeFull(l.recusado_em, fuso)}</span>, texto: (l) => formatDateTimeFull(l.recusado_em, fuso), largura: '168px' },
    { id: 'motivo', titulo: 'Motivo da recusa', celula: (l) => <span className="block truncate" title={l.motivo ?? undefined}>{l.motivo ?? '—'}</span>, texto: (l) => l.motivo ?? '', largura: '220px', prioridade: 2 },
    // selo só na exceção: com o filtro em Recusado (o padrão) toda linha seria "Recusado"
    ...(filtros.situacao === 'recusado'
      ? []
      : [{ id: 'situacao', titulo: 'Situação', celula: (l: RecusadoItem) => <Badge tone={seloDaSituacao(l.situacao).tom}>{seloDaSituacao(l.situacao).texto}</Badge>, texto: (l: RecusadoItem) => seloDaSituacao(l.situacao).texto, largura: '118px' }]),
  ];

  const vazio = comFiltro ? (
    <EstadoVazio
      testId={`${P}.vazio`}
      titulo="Nenhum pré-cadastro com estes filtros."
      acao={
        <Button
          onClick={() => {
            setBusca('');
            mudar(LIMPAR_FILTROS_RECUSADOS);
          }}
        >
          Limpar filtros
        </Button>
      }
    />
  ) : (
    <EstadoVazio testId={`${P}.vazio`} titulo="Nenhum pré-cadastro recusado." />
  );

  return (
    <div className="flex flex-col gap-4">
      <FilterBar>
        <CampoBusca rotulo={ROTULO_BUSCA_RECUSADOS} className="sm:w-[340px]" value={busca} maxLength={60} onChange={(e) => setBusca(e.target.value)} data-testid={`${P}.filtro.busca`} />
        <SelectField label="Situação" value={filtros.situacao} onChange={(e) => mudar({ situacao: e.target.value === 'recusado' ? null : e.target.value })} data-testid={`${P}.filtro.situacao`}>
          {SITUACOES_RECUSADO.map((s) => (
            <option key={s.id} value={s.id}>
              {s.texto}
            </option>
          ))}
        </SelectField>
      </FilterBar>

      {lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
      {lista.isPending && <LoadingBlock label="Carregando os pré-cadastros…" />}
      {lista.data && (
        <div className={linhas.length === 0 ? '' : 'rounded-2xl border border-line bg-surface p-4'}>
          <TabelaDados rotulo="Pré-cadastros recusados" colunas={colunas} linhas={linhas} chave={(l) => l.cliente_id} linhaTestId={(l) => `${P}.linha.${l.cliente_id}`}
            vazio={vazio}
            acaoPrincipal={(l) => (acoesDaLinhaDoPreCadastro(l.situacao, { podeEditar: podeCorrigir }).editar ? { id: 'editar', rotulo: 'Editar', aoEscolher: () => aoEditar(l.cliente_id), testId: `${P}.editar.${l.cliente_id}` } : null)}
            acoesExtras={(l) => [{ id: 'historico', rotulo: 'Ver histórico', aoEscolher: () => setAberto(l), testId: `${P}.historico.${l.cliente_id}` }]}
          />
          {lista.hasNextPage && (
            <div className="mt-3">
              <Button onClick={() => void lista.fetchNextPage()} disabled={lista.isFetchingNextPage}>
                {lista.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
              </Button>
            </div>
          )}
        </div>
      )}

      {aberto && <GavetaDoPreCadastro item={aberto} api={apiR} fuso={fuso} aoFechar={() => setAberto(null)} />}
    </div>
  );
}

/** Gaveta com o histórico das tentativas (§3); a correção é a janela do pré-cadastro. */
function GavetaDoPreCadastro({ item, api, fuso, aoFechar }: { item: RecusadoItem; api: ApiRecusados; fuso: string; aoFechar: () => void }) {
  const historico = useQuery({ queryKey: [...CHAVE_RECUSADOS, 'historico', item.cliente_id], queryFn: () => api.historico(item.cliente_id) });
  // a situação vem do histórico (alguém pode ter corrigido depois que a lista carregou); até ele chegar, ou se falhar, a da linha
  const situacao = situacaoDaGaveta(item.situacao, historico.data);
  const selo = situacao ? seloDaSituacao(situacao) : null;

  return (
    <Drawer
      open
      onClose={aoFechar}
      title={item.razao_social}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          <span>
            <CodigosDoCliente cliente={{ codigo_fdv: item.codigo_fdv }} forma="linha" depois={[item.documento_mascarado, item.vendedor?.nome].filter(Boolean).join(' · ')} />
          </span>
          {selo && <Badge tone={selo.tom}>{selo.texto}</Badge>}
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        <FotosCliente clienteId={item.cliente_id} nomeCliente={item.razao_social} fuso={fuso} colunas={1} />
        <Historico consulta={historico} fuso={fuso} />
      </div>
    </Drawer>
  );
}

function Historico({ consulta, fuso }: { consulta: UseQueryResult<HistoricoPreCadastro>; fuso: string }) {
  if (consulta.isError) return <ErrorBlock message={errorMessage(consulta.error)} onRetry={() => void consulta.refetch()} />;
  if (!consulta.data) return <LoadingBlock label="Carregando o histórico…" />;
  return (
    <section className="flex flex-col gap-3" data-testid={`${P}.historico`} aria-label="Tentativas">
      <span className="text-[12px] font-semibold text-ink-2">Tentativas</span>
      {tentativasEmOrdem(consulta.data).map((t) => (
        <article key={t.revisao} className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-3 text-[13px] text-ink" data-testid={`${P}.tentativa.${t.revisao}`}>
          <strong className="font-semibold">Revisão {t.revisao}</strong>
          <span className="text-ink-2">{textoDeQuemEnviou(t, fuso)}</span>
          <span>
            {textoDoResultado(t, fuso)}
            {codigoErpDoAceite(t) && (
              <>
                {SEPARADOR_CODIGOS}<span className="text-[12px] font-medium text-ink-2">Código ERP</span>{' '}
                <span className="font-mono text-[13px] tabular-nums" data-testid={`${P}.tentativa.${t.revisao}.codigo-erp`}>
                  {codigoErpDoAceite(t)}
                </span>
              </>
            )}
          </span>
          {t.resultado === 'recusado' && t.motivo && (
            <span className="flex items-start gap-1 text-danger">
              <IconAlert size={13} className="mt-[2px] shrink-0" />
              {t.motivo}
            </span>
          )}
          {t.resultado === 'recusado' &&
            t.erros.map((e, i) => (
              <span key={`${e.campo}.${i}`}>
                <strong className="font-semibold">{rotuloDoCampo(e.campo)}:</strong> {e.mensagem}
              </span>
            ))}
        </article>
      ))}
    </section>
  );
}
