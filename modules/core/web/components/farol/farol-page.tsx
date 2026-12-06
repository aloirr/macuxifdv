'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, downloadBlob, errorMessage } from '@macuxi/platform-sdk/web';
import {
  type AcaoDoMenu,
  Badge,
  Button,
  CLASSES_DESTAQUE,
  ErrorBlock,
  FilterBar,
  intervaloSyncAutoMs,
  LoadingBlock,
  MenuAcoes,
  Notice,
  PageHeader,
  PainelAba,
  Panel,
  RodapeFixo,
  SelectField,
  SYNC_AUTO_PADRAO_MIN,
  td,
  tdNum,
  th,
  thNum,
  TableScroll,
} from '@macuxi/ui/web';
import { EquipeListaRespostaSchema, FarolSchema, type CorFarol, type Farol } from '../../../contracts';
import {
  aoEscolherEquipe,
  aoEscolherVendedor,
  corAoClicarNoContador,
  consultaDoFarol,
  csvDoFarol,
  filtrosDaUrl,
  dicaDaPositivacao,
  estadoDaPositivacao,
  legendaDoCliente,
  tomDoContador,
  mesMaximo,
  avisoDoMesPassado,
  ORDEM_DAS_CORES,
  ORDEM_DOS_CONTADORES,
  ROTULO_PLURAL_DA_COR,
  rotuloDaCor,
  rotuloDoExportar,
  textoDeData,
  textoDeDias,
  textoDePositivacao,
  tomDaCor,
} from '../../lib/farol';
import { useHojeDoTenant, useSellersDeCampo } from '../../lib/queries';
import { BotaoAtualizar } from '../botao-atualizar';

const CAMPO =
  'h-[38px] rounded-[10px] border border-field bg-surface px-2.5 text-[15px] font-medium text-ink';

const TEXTO_DO_TOM = { neutral: 'text-ink', warning: 'text-warning', danger: 'text-danger' } as const;

/** Dois cartões executivos: positivação do mês (cor só abaixo do limite) e carteira (cada número filtra a lista). */
export function ResumoDoFarol({
  farol,
  corAtiva,
  aoFiltrar,
}: {
  farol: Farol;
  corAtiva: string;
  aoFiltrar: (cor: CorFarol | '') => void;
}) {
  const [dica, setDica] = useState(false);
  const pos = estadoDaPositivacao(farol.resumo, farol.fonte_positivacao, farol.parametros);
  return (
    <div className="grid gap-3 md:grid-cols-[minmax(260px,1fr)_2fr]">
      <section
        aria-label="Positivação do mês"
        className="flex flex-col gap-1 rounded-[14px] border border-line bg-surface px-4 py-3.5"
        data-testid="farol.positivacao"
      >
        <span className="flex items-center gap-1.5 text-[13px] text-ink-2">
          Positivação do mês
          <button
            type="button"
            className={`inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-line bg-transparent text-[12px] font-semibold text-ink-2 ${CLASSES_DESTAQUE.foco}`}
            aria-label="Como o vendedor é avaliado"
            aria-expanded={dica}
            aria-controls={dica ? 'farol-dica-positivacao' : undefined}
            onClick={() => setDica((v) => !v)}
            data-testid="farol.dica-positivacao"
          >
            i
          </button>
        </span>
        <span className={`text-[32px] leading-tight font-semibold tabular-nums ${TEXTO_DO_TOM[pos.tom]}`}>
          {pos.valor}
        </span>
        <span className="text-[13px] text-ink-2">
          {pos.detalhe}
          {pos.alerta && (
            <>
              {' · '}
              <strong className={`font-semibold ${TEXTO_DO_TOM[pos.tom]}`}>{pos.alerta}</strong>
            </>
          )}
        </span>
        {dica && <span id="farol-dica-positivacao" className="text-[12px] text-ink-2">{dicaDaPositivacao(farol.parametros)}</span>}
      </section>
      <section
        aria-label="Carteira"
        className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-[14px] border border-line bg-surface px-4 py-3.5 sm:grid-cols-5"
        data-testid="farol.carteira"
      >
        <div className="flex flex-col gap-1">
          <span className="text-[13px] text-ink-2">Clientes na carteira</span>
          <span className="text-[32px] leading-tight font-semibold text-ink tabular-nums">
            {farol.resumo.carteira}
          </span>
        </div>
        {ORDEM_DOS_CONTADORES.map((cor) => {
          const rotulo = ROTULO_PLURAL_DA_COR[cor];
          const n = farol.resumo.por_cor[cor];
          return (
            <button
              key={cor}
              type="button"
              className={`flex min-h-11 cursor-pointer flex-col gap-1 border-0 border-l border-line pl-4 text-left ${corAtiva === cor ? 'bg-accent-soft' : 'bg-transparent'} ${CLASSES_DESTAQUE.foco}`}
              onClick={() => aoFiltrar(corAoClicarNoContador(corAtiva, cor))}
              aria-pressed={corAtiva === cor}
              aria-label={`Ver só os clientes: ${rotulo.toLowerCase()} (${n})`}
              data-testid={`farol.contador.${cor}`}
            >
              <span className="text-[13px] text-ink-2">{rotulo}</span>
              <span className={`text-[32px] leading-tight font-semibold tabular-nums ${TEXTO_DO_TOM[tomDoContador(cor, n)]}`}>
                {n}
              </span>
            </button>
          );
        })}
      </section>
    </div>
  );
}

function Cor({ cor }: { cor: CorFarol | null }) {
  return <Badge tone={tomDaCor(cor)}>{rotuloDaCor(cor)}</Badge>;
}

/**
 * Farol de clientes (RN-CORE-28; T-0081): a carteira do escopo com dias sem compra, positivação do mês e a cor de cada cliente e vendedor.
 * Resumo e vendedores são do recorte inteiro; a lista tem filtro por cor e busca e carrega mais por página. Filtros na URL
 * (`mes`, `equipe`, `vendedor`, `cor`, `q`). Os limites do tenant ficam no painel de parâmetros (`parametro.farol`).
 * Na página Clientes (v1.0.30), é a aba Farol: `abas` (a barra) vem da página quando há a aba "Pré-cadastros recusados".
 * testIDs: `farol.tela` · `farol.filtro-*` · `farol.resumo` · `farol.vendedor.<id>` · `farol.cliente.<id>` · `farol.exportar-csv` · `farol.atualizar` · `farol.ir-parametros` (itens do "Ações ▾" do rodapé na página Clientes) · `farol.mais`.
 */
export function FarolConteudo({ abas, rodape }: { abas?: ReactNode; rodape?: (acoes: AcaoDoMenu[], atualizar?: ReactNode) => ReactNode }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const hoje = useHojeDoTenant();
  const podeParametros = usePode('parametro.farol');
  const filtros = filtrosDaUrl(params);
  const mes = filtros.mes || hoje().slice(0, 7);
  const [buscaDigitada, setBuscaDigitada] = useState<string | null>(null);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const lista = useInfiniteQuery({
    queryKey: ['core', 'farol', { ...filtros, mes }],
    initialPageParam: '',
    queryFn: async ({ signal, pageParam }) =>
      FarolSchema.parse(
        await api<unknown>('/core/farol', {
          query: consultaDoFarol({ ...filtros, mes }, pageParam || undefined),
          signal,
        }),
      ),
    getNextPageParam: (p) => p.proximo_cursor ?? undefined,
    refetchInterval: intervaloSyncAutoMs(SYNC_AUTO_PADRAO_MIN), // RN-CORE-23 item 6
    placeholderData: keepPreviousData, // mantém cartões e foco ao trocar filtro/contador
  });
  // supervisor/gerente/admin leem as equipes; sem permissão (analista) o filtro some e o resto segue
  const equipes = useQuery({
    queryKey: ['core', 'equipes'],
    queryFn: async () => EquipeListaRespostaSchema.parse(await api('/core/equipes')).itens,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 5 * 60_000,
  });
  const vendedores = useSellersDeCampo();

  const primeira: Farol | undefined = lista.data?.pages[0];
  const clientes = (lista.data?.pages ?? []).flatMap((p) => p.clientes);
  const nomes = useMemo(() => {
    const m = new Map<string, string>((vendedores.data ?? []).map((s) => [s.id, s.name]));
    for (const v of primeira?.vendedores ?? []) m.set(v.usuario_id, v.nome);
    return m;
  }, [vendedores.data, primeira?.vendedores]);
  const nomeDe = (id: string) => nomes.get(id) ?? '—';
  const temFiltro = Boolean(filtros.cor || filtros.busca || filtros.vendedor || filtros.equipe);
  const busca = buscaDigitada ?? filtros.busca;
  // Atualizar fica como botão padrão no RodapeFixo; Parâmetros do farol e Exportar CSV vão ao menu "Ações ▾" do rodapé.
  const botaoAtualizar = (
    <BotaoAtualizar
      atualizando={lista.isFetching}
      aoAtualizar={() => lista.refetch()}
      ariaLabel="Atualizar o farol"
      testId="farol.atualizar"
    />
  );
  const acoes: AcaoDoMenu[] = [
    ...(podeParametros
      ? [{ id: 'parametros', rotulo: 'Parâmetros do farol', aoEscolher: () => document.getElementById('farol-parametros')?.scrollIntoView({ behavior: 'smooth' }), testId: 'farol.ir-parametros' }]
      : []),
    {
      id: 'csv',
      rotulo: rotuloDoExportar(clientes.length, Boolean(lista.hasNextPage)),
      aoEscolher: () => downloadBlob(new Blob([csvDoFarol(clientes, nomeDe)], { type: 'text/csv;charset=utf-8' }), `farol_${mes}.csv`),
      desligada: clientes.length === 0,
      testId: 'farol.exportar-csv',
    },
  ];

  return (
    <>
    <div className="flex w-full flex-col gap-5" data-testid="farol.tela">
      <PageHeader title="Clientes" />

      {abas}
      <PainelDoFarol comAbas={Boolean(abas)}>
      <FilterBar>
        <label className="flex flex-col gap-[3px] text-[12px] font-semibold text-ink-2">
          Mês
          <input
            type="month"
            value={mes}
            max={mesMaximo(hoje())}
            onChange={(e) => e.target.value && set({ mes: e.target.value })}
            className={CAMPO}
            data-testid="farol.filtro-mes"
          />
        </label>
        {(equipes.data ?? []).length > 0 && (
          <SelectField
            label="Equipe"
            value={filtros.equipe}
            onChange={(e) => set(aoEscolherEquipe(e.target.value))}
            data-testid="farol.filtro-equipe"
          >
            <option value="">Todas as equipes</option>
            {(equipes.data ?? []).map((e) => (
              <option key={e.id} value={e.id}>
                {e.nome}
              </option>
            ))}
          </SelectField>
        )}
        <SelectField
          label="Vendedor"
          value={filtros.vendedor}
          onChange={(e) => set(aoEscolherVendedor(e.target.value))}
          data-testid="farol.filtro-vendedor"
        >
          <option value="">Todos os vendedores</option>
          {(vendedores.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Farol"
          value={filtros.cor}
          onChange={(e) => set({ cor: e.target.value })}
          data-testid="farol.filtro-cor"
        >
          <option value="">Todas as cores</option>
          {ORDEM_DAS_CORES.map((c) => (
            <option key={c} value={c}>
              {rotuloDaCor(c)}
            </option>
          ))}
        </SelectField>
        <label className="flex flex-col gap-[3px] text-[12px] font-semibold text-ink-2">
          Cliente ou CNPJ
          <input
            type="search"
            className={`${CAMPO} w-[220px]`}
            placeholder="Nome ou CNPJ e Enter"
            maxLength={60}
            value={busca}
            onChange={(e) => setBuscaDigitada(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && set({ q: busca.trim() || null })}
            onBlur={() => buscaDigitada !== null && set({ q: busca.trim() || null })}
            data-testid="farol.filtro-busca"
          />
        </label>
      </FilterBar>

      {avisoDoMesPassado(mes, hoje()) && (
        <Notice tone="info" data-testid="farol.aviso-mes-passado">
          {avisoDoMesPassado(mes, hoje())}
        </Notice>
      )}

      {lista.isError && (
        <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />
      )}
      {lista.isPending && <LoadingBlock label="Carregando o farol…" />}

      {primeira && (
        <>
          <ResumoDoFarol
            farol={primeira}
            corAtiva={filtros.cor}
            aoFiltrar={(c) => set({ cor: c })}
          />
          <p className="m-0 text-[13px] text-ink-2" data-testid="farol.resumo">
            {legendaDoCliente(primeira.parametros)}
          </p>

          <Panel title={`Por vendedor (${primeira.vendedores.length})`}>
            {primeira.vendedores.length === 0 ? (
              <Notice tone="info">
                Nenhum vendedor com carteira neste recorte. Troque a equipe ou o vendedor nos filtros.
              </Notice>
            ) : (
              <TableScroll minWidth={760}>
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr>
                      <th className={th}>Vendedor</th>
                      <th className={thNum}>Carteira</th>
                      <th className={thNum}>Positivados</th>
                      <th className={thNum}>Positivação</th>
                      <th className={th}>Farol</th>
                      <th className={thNum}>Verdes</th>
                      <th className={thNum}>Amarelos</th>
                      <th className={thNum}>Vermelhos</th>
                      <th className={thNum}>Sem compra</th>
                    </tr>
                  </thead>
                  <tbody>
                    {primeira.vendedores.map((v) => (
                      <tr key={v.usuario_id} data-testid={`farol.vendedor.${v.usuario_id}`}>
                        <td className={td}>
                          <button
                            type="button"
                            className="min-h-[44px] bg-transparent p-0 text-left font-semibold text-accent-ink hover:underline"
                            onClick={() => set({ vendedor: v.usuario_id })}
                            aria-label={`Ver só os clientes de ${v.nome}`}
                          >
                            {v.nome}
                          </button>
                        </td>
                        <td className={tdNum}>{v.carteira}</td>
                        <td className={tdNum}>{v.positivados}</td>
                        <td className={tdNum}>{textoDePositivacao(v.positivacao_pct)}</td>
                        <td className={td}>
                          <Cor cor={v.cor} />
                        </td>
                        <td className={tdNum}>{v.por_cor.verde}</td>
                        <td className={tdNum}>{v.por_cor.amarelo}</td>
                        <td className={tdNum}>{v.por_cor.vermelho}</td>
                        <td className={tdNum}>{v.por_cor.sem_compra}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Panel>

          <Panel title={`Clientes (${clientes.length}${lista.hasNextPage ? '+' : ''})`}>
            {clientes.length === 0 ? (
              <div className="flex flex-col items-start gap-2">
                <Notice tone="info">
                  {temFiltro
                    ? 'Nenhum cliente com esses filtros. Limpe os filtros para ver a carteira inteira.'
                    : 'Nenhum cliente na carteira deste recorte. Vincule clientes na Carteira.'}
                </Notice>
                {temFiltro && (
                  <Button
                    variant="link"
                    onClick={() => {
                      setBuscaDigitada(null);
                      set({ cor: null, q: null, vendedor: null, equipe: null });
                    }}
                    data-testid="farol.limpar-filtros"
                  >
                    Limpar filtros
                  </Button>
                )}
              </div>
            ) : (
              <TableScroll minWidth={860}>
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr>
                      <th className={th}>Cliente</th>
                      <th className={th}>Documento</th>
                      <th className={th}>Vendedor</th>
                      <th className={th}>Última compra</th>
                      <th className={thNum}>Dias sem compra</th>
                      <th className={th}>Positivado no mês</th>
                      <th className={th}>Farol</th>
                      <th className={`${th} w-[1%] text-right whitespace-nowrap`}>
                        <span className="sr-only">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {clientes.map((c) => (
                      <tr
                        key={`${c.cliente_id}.${c.usuario_id}`}
                        data-testid={`farol.cliente.${c.cliente_id}.${c.usuario_id}`}
                      >
                        <td className={td}>
                          <Link
                            href={`/cliente?id=${c.cliente_id}`}
                            className="font-semibold text-accent-ink no-underline hover:underline"
                          >
                            {c.nome}
                          </Link>
                        </td>
                        <td className={td}>{c.documento_mascarado ?? '—'}</td>
                        <td className={td}>{nomeDe(c.usuario_id)}</td>
                        <td className={td}>{textoDeData(c.ultima_compra_em)}</td>
                        <td className={tdNum}>{textoDeDias(c.dias_sem_compra)}</td>
                        <td className={td}>{c.positivado_mes ? 'Sim' : 'Não'}</td>
                        <td className={td}>
                          <Cor cor={c.cor} />
                        </td>
                        <td className={`${td} w-[1%] text-right whitespace-nowrap`}>
                          <MenuAcoes
                            variante="acoes"
                            rotulo={`Ações de ${c.nome}`}
                            testId={`farol.acoes.${c.cliente_id}.${c.usuario_id}`}
                            acoes={[
                              {
                                id: 'abrir',
                                rotulo: 'Abrir cliente',
                                aoEscolher: () => router.push(`/cliente?id=${c.cliente_id}`),
                              },
                            ]}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
            {lista.hasNextPage && (
              <div className="mt-3">
                <Button
                  onClick={() => void lista.fetchNextPage()}
                  disabled={lista.isFetchingNextPage}
                  data-testid="farol.mais"
                >
                  {lista.isFetchingNextPage ? 'Carregando…' : 'Carregar mais clientes'}
                </Button>
              </div>
            )}
          </Panel>
        </>
      )}
      </PainelDoFarol>
    </div>
    {rodape ? (
      rodape(acoes, botaoAtualizar)
    ) : (
      <RodapeFixo testId="farol.rodape" rotulo="Ações do farol">
        {botaoAtualizar}
        <MenuAcoes acoes={acoes} variante="rodape" rotulo="Ações" testId="farol.rodape.acoes" />
      </RodapeFixo>
    )}
    </>
  );
}

/** Com a barra de abas, o conteúdo do Farol é o painel da aba; sem ela, segue direto na página. */
function PainelDoFarol({ comAbas, children }: { comAbas: boolean; children: ReactNode }) {
  if (!comAbas) return <>{children}</>;
  return (
    <PainelAba idBase="clientes" id="farol" ativo className="flex flex-col gap-5">
      {children}
    </PainelAba>
  );
}
