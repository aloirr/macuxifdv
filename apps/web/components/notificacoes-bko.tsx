'use client';

/**
 * T-0217 (desenho docs/desenho/T-0217.md §7; referência aprovada `docs/design/simulacoes/sino-rodape-download-cabecalho`,
 * `?v=fdv-sino` e `?v=fdv-sino-cel`): o sino do cabeçalho do BKO e a página "Ver todas" (`/bko/notificacoes`).
 * - Sino: `BotaoSino` + `PainelNotificacoes` do kit. A lista (5 itens) é lida ao carregar o shell e de novo ao abrir o sino; o
 *   ponto vem de `nao_lidas` (sem polling). Com falha (sem rede, API fora), o sino fica sem ponto e o painel mostra a falha curta.
 * - Abrir um item marca a leitura (RN-CORE-94) e segue o `link`: rota interna pelo router, `https://` em nova aba.
 * - Página: a mesma linha do painel, paginada pelo cursor ("Carregar mais").
 * Regras puras em `lib/notificacoes-bko.ts`.
 */
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { NotificacaoBkoLidaSchema, NotificacoesBkoTodasLidasSchema, PaginaNotificacoesSchema, type ItemNotificacao, type PaginaNotificacoes } from '@macuxi/platform-sdk';
import { api } from '@macuxi/platform-sdk/web';
import {
  BotaoSino,
  Button,
  CLASSES_PAINEL_NOTIFICACOES,
  DEFAULT_TZ,
  ErrorBlock,
  EstadoVazio,
  LinhaNotificacao,
  LoadingBlock,
  PageHeader,
  PainelNotificacoes,
  ligarPainel,
} from '@macuxi/ui/web';

import {
  CHAVE_NOTIFICACOES,
  comItemLido,
  comTodasLidas,
  destinoDoLink,
  juntarPaginas,
  LIMITE_DO_SINO,
  PAGINA_NOTIFICACOES,
  ROTAS_NOTIFICACOES,
  TEXTOS_NOTIFICACOES as T,
} from '@/lib/notificacoes-bko';
import { useSessao } from '@/lib/session';

const CHAVE_SINO = [...CHAVE_NOTIFICACOES, 'sino'] as const;
const CHAVE_PAGINA = [...CHAVE_NOTIFICACOES, 'pagina'] as const;

async function lerPagina(limite?: number, cursor?: string): Promise<PaginaNotificacoes> {
  return PaginaNotificacoesSchema.parse(await api<unknown>(ROTAS_NOTIFICACOES.pagina, { query: { limite, cursor } }));
}

type NoCache = PaginaNotificacoes | InfiniteData<PaginaNotificacoes, string | undefined>;

/** Aplica a troca no sino (uma página) e na lista "Ver todas" (várias). */
function trocarNoCache(dado: NoCache | undefined, troca: (p: PaginaNotificacoes) => PaginaNotificacoes): NoCache | undefined {
  if (!dado) return dado;
  return 'pages' in dado ? { ...dado, pages: dado.pages.map(troca) } : troca(dado);
}

/** Marcar como lida (um item ou todos): troca o cache na hora e relê o sino e a lista depois da resposta. */
function useMarcarLidas() {
  const qc = useQueryClient();
  const reler = useCallback(() => void qc.invalidateQueries({ queryKey: CHAVE_NOTIFICACOES }), [qc]);
  const marcarItem = useCallback(
    (item: ItemNotificacao) => {
      if (item.lida) return;
      qc.setQueriesData<NoCache>({ queryKey: CHAVE_NOTIFICACOES }, (d) => trocarNoCache(d, (p) => comItemLido(p, item.id)));
      void api<unknown>(ROTAS_NOTIFICACOES.lida(item.id), { method: 'POST' })
        .then((r) => NotificacaoBkoLidaSchema.parse(r))
        .catch(() => undefined)
        .finally(reler);
    },
    [qc, reler],
  );
  const marcarTodas = useCallback(() => {
    qc.setQueriesData<NoCache>({ queryKey: CHAVE_NOTIFICACOES }, (d) => trocarNoCache(d, comTodasLidas));
    void api<unknown>(ROTAS_NOTIFICACOES.todas, { method: 'POST', body: {} })
      .then((r) => NotificacoesBkoTodasLidasSchema.parse(r))
      .catch(() => undefined)
      .finally(reler);
  }, [qc, reler]);
  return { marcarItem, marcarTodas };
}

/** Abrir um item: marca a leitura e segue o link (rota interna no BKO; `https://` em nova aba). Devolve se saiu da tela. */
function useAbrirNotificacao() {
  const router = useRouter();
  const { marcarItem, marcarTodas } = useMarcarLidas();
  const abrir = useCallback(
    (item: ItemNotificacao): boolean => {
      marcarItem(item);
      const destino = destinoDoLink(item.link);
      if (!destino) return false;
      if (destino.tipo === 'externo') {
        window.open(destino.href, '_blank', 'noopener,noreferrer');
        return false;
      }
      router.push(destino.href);
      return true;
    },
    [marcarItem, router],
  );
  return { abrir, marcarTodas };
}

/** Painel aberto com a falha da leitura: título, a falha curta e "Tentar de novo" (o foco, o Esc e o clique fora são os do kit). */
function PainelComFalha({ id, aoFechar, tentar, tentando }: { id: string; aoFechar: () => void; tentar: () => void; tentando: boolean }) {
  const idTitulo = useId();
  const ref = useRef<HTMLDivElement>(null);
  const aoFecharRef = useRef(aoFechar);
  useEffect(() => {
    aoFecharRef.current = aoFechar;
  });
  useEffect(() => {
    const painel = ref.current;
    return painel ? ligarPainel(document, painel, () => aoFecharRef.current()) : undefined;
  }, []);
  return (
    <>
      <div aria-hidden="true" className="fixed inset-0 z-40 bg-ink/45 sm:hidden" />
      <div ref={ref} id={id} role="dialog" aria-modal="true" aria-labelledby={idTitulo} tabIndex={-1} data-testid="sino.falha" className={CLASSES_PAINEL_NOTIFICACOES}>
        <h2 id={idTitulo} className="m-0 shrink-0 border-b border-line-2 px-4 py-3.5 text-[17px] font-bold text-ink">
          {T.titulo}
        </h2>
        <div className="flex flex-col items-start gap-3 px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <p role="alert" className="m-0 text-[15px] text-ink-2">
            {T.falha}
          </p>
          <Button onClick={tentar} disabled={tentando}>
            {T.tentar}
          </Button>
        </div>
      </div>
    </>
  );
}

/** Sino do cabeçalho do BKO (vai na prop `sino` do `CabecalhoBko`). */
export function SinoBko({ fuso }: { fuso?: string | null }) {
  const router = useRouter();
  const idPainel = useId();
  const [aberto, setAberto] = useState(false);
  const autenticado = useSessao().status === 'authenticated';
  const q = useQuery({ queryKey: CHAVE_SINO, queryFn: () => lerPagina(LIMITE_DO_SINO), enabled: autenticado, retry: false });
  const { abrir, marcarTodas } = useAbrirNotificacao();
  const falhou = q.isError;
  const naoLidas = falhou ? 0 : (q.data?.nao_lidas ?? 0);
  const fechar = useCallback(() => setAberto(false), []);

  const alternar = () => {
    if (!aberto) void q.refetch();
    setAberto(!aberto);
  };

  return (
    <div className="relative">
      <BotaoSino naoLidas={naoLidas} aberto={aberto} aoClicar={alternar} idDoPainel={idPainel} />
      {aberto &&
        (falhou ? (
          <PainelComFalha id={idPainel} aoFechar={fechar} tentar={() => void q.refetch()} tentando={q.isFetching} />
        ) : (
          <PainelNotificacoes
            id={idPainel}
            aberto
            aoFechar={fechar}
            itens={q.data?.itens ?? []}
            naoLidas={naoLidas}
            carregando={q.isPending}
            fusoHorario={fuso || DEFAULT_TZ}
            aoAbrirItem={(item) => {
              if (abrir(item)) setAberto(false);
            }}
            aoMarcarTodas={marcarTodas}
            aoVerTodas={() => {
              setAberto(false);
              router.push(PAGINA_NOTIFICACOES);
            }}
          />
        ))}
    </div>
  );
}

/** Página "Ver todas" (`/bko/notificacoes`): título só, a mesma linha do painel e "Carregar mais" pelo cursor. */
export function PaginaNotificacoesBko() {
  const fuso = useSessao().user?.fuso || DEFAULT_TZ;
  const [agora] = useState(() => new Date());
  const q = useInfiniteQuery({
    queryKey: CHAVE_PAGINA,
    queryFn: ({ pageParam }) => lerPagina(undefined, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (p) => p.proximo_cursor ?? undefined,
  });
  const { abrir } = useAbrirNotificacao();
  const itens = juntarPaginas(q.data?.pages ?? []);

  return (
    <div className="flex flex-col gap-4" data-testid="notificacoes.pagina">
      <PageHeader title={T.titulo} />
      {q.isPending ? (
        <LoadingBlock label={T.carregando} />
      ) : q.isError && itens.length === 0 ? (
        <ErrorBlock message={T.falha} onRetry={() => void q.refetch()} />
      ) : itens.length === 0 ? (
        <EstadoVazio titulo={T.vazio} testId="notificacoes.vazio" />
      ) : (
        <section aria-label={T.titulo} className="overflow-hidden rounded-2xl border border-line bg-surface">
          <ul data-testid="notificacoes.lista" className="m-0 list-none p-0">
            {itens.map((item) => (
              <LinhaNotificacao key={item.id} item={item} agora={agora} fuso={fuso} aoAbrir={(i) => void abrir(i)} />
            ))}
          </ul>
        </section>
      )}
      {q.hasNextPage && (
        <div className="flex justify-center">
          <Button data-testid="notificacoes.mais" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
            {T.carregarMais}
          </Button>
        </div>
      )}
      {q.isFetchNextPageError && <ErrorBlock message={T.falha} onRetry={() => void q.fetchNextPage()} />}
    </div>
  );
}
