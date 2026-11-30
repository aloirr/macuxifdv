'use client';

import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, downloadBlob, errorMessage } from '@macuxi/platform-sdk/web';
import { Abas, Badge, Button, Dialog, ErrorBlock, EtiquetaCadastroIncompleto, ListaCadastro, LoadingBlock, PainelAba, SelectField, useToast, type AcaoDoMenu, type ColunaDaTabela, type ItemAba } from '@macuxi/ui/web';
import { HistoricoCarteiraRespostaSchema, ResultadoOperacaoCarteiraSchema } from '../../../contracts';
import { normalizarBusca } from '../../../domain';
import { avisoDoResultado, corpoDaOperacao, csvDoHistorico, inicioDoPeriodo, linhasDoHistorico, PERIODO_PADRAO_DO_HISTORICO, PERIODOS_DO_HISTORICO, rotuloDeClientes, type LinhaDoHistorico } from '../../lib/carteira-operacoes';
import { csvDaCarteira, DIAS_DA_SEMANA, rotuloFrequencia } from '../../lib/carteira';
import { acoesDaCarteira, corpoDoVinculo, filtrarCarteira, FILTRO_SEM_VENDEDOR, TEXTO_VINCULO_SALVO } from '../../lib/carteira-cadastro';
import { useCarteiraDoUsuario, useHojeDoTenant, useMe, usePapeisDeCampo, useSellersDeCampo } from '../../lib/queries';
import type { ClienteDaCarteira } from '../../lib/rotas-api';
import { SemVendedorDaCarteira } from './sem-vendedor';
import { TransferirCarteiraJanela } from './transferir-carteira-janela';

type Frequencia = 1 | 2 | 4 | null;
type AbaDaCarteira = 'clientes' | 'historico';

const CLASSE_SELECT_LINHA = 'h-[44px] rounded-xl border border-field bg-surface px-2 text-[15px] disabled:text-ink-2';
const ID_DAS_ABAS = 'carteira-abas';
const ABAS: ItemAba<AbaDaCarteira>[] = [
  { id: 'clientes', rotulo: 'Clientes', testid: 'carteira.aba-clientes' },
  { id: 'historico', rotulo: 'Histórico', testid: 'carteira.aba-historico' },
];

/**
 * Parâmetros › Carteira (RF-CORE-02; RN-CORE-04, 86, 87; T-0213 F6 e T-0214 §6): duas abas, Clientes e Histórico. Clientes mostra a carteira do
 * vendedor ou promotor escolhido (só os que quem está logado pode ver, RN-CORE-90), com frequência e dia da visita mudando na própria linha e
 * a ação escrita "Retirar"; o rodapé leva "Exportar CSV" e "Transferir carteira" (a janela única das três operações). O histórico mora só aqui;
 * com um vendedor no filtro mostra "Outro vendedor". Filtros na URL (`?usuario=`, `?aba=historico`, `?periodo=`).
 */
function CarteiraConteudo() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const aba: AbaDaCarteira = params.get('aba') === 'historico' ? 'historico' : 'clientes';
  const filtroDaUrl = params.get('usuario') ?? '';
  // "Sem vendedor" só existe em Clientes; no Histórico o filtro volta para "Todos"
  const semVendedor = aba === 'clientes' && filtroDaUrl === FILTRO_SEM_VENDEDOR;
  const usuario = filtroDaUrl === FILTRO_SEM_VENDEDOR ? '' : filtroDaUrl;
  const equipe = useSellersDeCampo();
  const nome = equipe.data?.find((s) => s.id === usuario)?.name ?? '';

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const abasNoTopo = (
    <Abas abas={ABAS} valor={aba} onChange={(id) => set({ aba: id === 'historico' ? 'historico' : null })} rotulo="Partes da carteira" idBase={ID_DAS_ABAS} testid="carteira.abas" />
  );
  const filtroDoUsuario = (
    <SelectField label="Vendedor ou promotor" value={semVendedor ? FILTRO_SEM_VENDEDOR : usuario} onChange={(e) => set({ usuario: e.target.value })} data-testid="carteira.filtro-usuario">
      <option value="">{aba === 'historico' ? 'Todos' : 'Escolha um usuário'}</option>
      {aba === 'clientes' && <option value={FILTRO_SEM_VENDEDOR}>Sem vendedor</option>}
      {(equipe.data ?? []).map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </SelectField>
  );

  return (
    <div className="w-full max-w-[1180px]">
      <PainelAba idBase={ID_DAS_ABAS} id="clientes" ativo={aba === 'clientes'}>
        {aba === 'clientes' && !semVendedor && <ClientesDaCarteira usuario={usuario} nome={nome} topo={abasNoTopo} filtro={filtroDoUsuario} />}
        {aba === 'clientes' && semVendedor && <SemVendedorDaCarteira topo={abasNoTopo} filtro={filtroDoUsuario} />}
      </PainelAba>
      <PainelAba idBase={ID_DAS_ABAS} id="historico" ativo={aba === 'historico'}>
        {aba === 'historico' && <HistoricoDaCarteira usuario={usuario} topo={abasNoTopo} filtro={filtroDoUsuario} periodo={Number(params.get('periodo')) || PERIODO_PADRAO_DO_HISTORICO} aoMudarPeriodo={(p) => set({ periodo: p === PERIODO_PADRAO_DO_HISTORICO ? null : String(p) })} />}
      </PainelAba>
    </div>
  );
}

interface PropsDaAba {
  usuario: string;
  topo: React.ReactNode;
  filtro: React.ReactNode;
}

function ClientesDaCarteira({ usuario, nome, topo, filtro }: PropsDaAba & { nome: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const pode = usePode('carteira.editar');
  const papeis = usePapeisDeCampo();
  const [busca, setBusca] = useState('');
  const [transferindo, setTransferindo] = useState(false);
  const [retirando, setRetirando] = useState<ClienteDaCarteira | null>(null);
  const papel: 'vendedor' | 'promotor' = papeis.data?.[usuario] ?? 'vendedor';

  const lista = useCarteiraDoUsuario(usuario);
  const itens = useMemo(() => lista.data ?? [], [lista.data]);
  const visiveis = useMemo(() => filtrarCarteira(itens, busca), [itens, busca]);

  const atualizar = (msg: string) => {
    toast('success', msg);
    return Promise.all([qc.invalidateQueries({ queryKey: ['core', 'carteira-do-usuario', usuario] }), qc.invalidateQueries({ queryKey: ['core', 'carteira-historico'] })]);
  };
  const salvar = useMutation({
    mutationFn: (c: ReturnType<typeof corpoDoVinculo>) => api('/core/carteira', { method: 'PUT', body: c }),
    onSuccess: () => atualizar(TEXTO_VINCULO_SALVO),
    onError: (e) => toast('danger', errorMessage(e)),
  });
  // "Retirar" é a operação do histórico (RN-CORE-86): o cliente fica sem vendedor e a linha vira "Retirado"
  const retirar = useMutation({
    mutationFn: async (c: ClienteDaCarteira) =>
      ResultadoOperacaoCarteiraSchema.parse(await api<unknown>('/core/carteira/movimentos', { method: 'POST', body: corpoDaOperacao({ id: crypto.randomUUID(), op: 'retirar', papel, origemId: usuario, paraId: '', clienteIds: [c.id] }) })),
    onSuccess: async (r) => {
      setRetirando(null);
      await atualizar(avisoDoResultado('retirar', r.afetados));
    },
    onError: (e) => {
      setRetirando(null);
      toast('danger', errorMessage(e));
    },
  });

  const editarLinha = (c: ClienteDaCarteira, frequencia: Frequencia, dia: number | null) => salvar.mutate(corpoDoVinculo({ cliente_id: c.id, usuario_id: usuario, papel: c.papel ?? papel, frequencia, dia }));

  const frequencia = (c: ClienteDaCarteira, sufixo = '') => (
    <select
      value={c.frequencia_semanas ?? ''}
      disabled={!acoesDaCarteira(c, pode).editarNaLinha}
      aria-label={`Frequência de ${c.nome}`}
      data-testid={`carteira.frequencia${sufixo}.${c.id}`}
      onChange={(e) => editarLinha(c, e.target.value ? (Number(e.target.value) as Frequencia) : null, c.dia_semana)}
      className={CLASSE_SELECT_LINHA}
    >
      <option value="">Sem frequência</option>
      {([1, 2, 4] as const).map((f) => (
        <option key={f} value={f}>
          {rotuloFrequencia(f)}
        </option>
      ))}
    </select>
  );
  const dia = (c: ClienteDaCarteira, sufixo = '') => (
    <select
      value={c.dia_semana ?? ''}
      disabled={!acoesDaCarteira(c, pode).editarNaLinha || !c.frequencia_semanas}
      aria-label={`Dia da visita de ${c.nome}`}
      data-testid={`carteira.dia${sufixo}.${c.id}`}
      onChange={(e) => editarLinha(c, (c.frequencia_semanas as Frequencia) ?? null, Number(e.target.value))}
      className={CLASSE_SELECT_LINHA}
    >
      <option value="">—</option>
      {DIAS_DA_SEMANA.map((d) => (
        <option key={d.valor} value={d.valor}>
          {d.rotulo}
        </option>
      ))}
    </select>
  );

  const colunas: ColunaDaTabela<ClienteDaCarteira>[] = [
    {
      id: 'cliente',
      titulo: 'Cliente',
      celula: (c) => (
        <>
          <Link href={`/cliente?id=${c.id}`} className="font-semibold text-accent-ink no-underline hover:underline">
            {c.nome}
          </Link>{' '}
          <span data-testid={`carteira.situacao.${c.id}`}>{c.cadastro_incompleto ? <EtiquetaCadastroIncompleto /> : c.lat === null ? <Badge tone="warning">Sem coordenada</Badge> : null}</span>
        </>
      ),
      texto: (c) => c.nome,
    },
    { id: 'cidade', titulo: 'Cidade', celula: (c) => c.cidade ?? '', texto: (c) => c.cidade ?? '', prioridade: 2 },
    { id: 'frequencia', titulo: 'Frequência', celula: (c) => frequencia(c) },
    { id: 'dia', titulo: 'Dia', celula: (c) => dia(c) },
  ];

  const acoesDaPagina: AcaoDoMenu[] = [
    {
      id: 'csv',
      rotulo: 'Exportar CSV',
      desligada: itens.length === 0,
      aoEscolher: () => downloadBlob(new Blob([csvDaCarteira(itens, nome)], { type: 'text/csv;charset=utf-8' }), `carteira_${nome.replace(/\s+/g, '_') || 'usuario'}.csv`),
      testId: 'carteira.exportar-csv',
    },
  ];

  return (
    <>
      <ListaCadastro<ClienteDaCarteira>
        testId="carteira.tela"
        titulo="Carteira"
        subtitulo={usuario && lista.data ? <span data-testid="carteira.total">{rotuloDeClientes(itens.length)}</span> : undefined}
        topo={
          <>
            {topo}
            {lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
          </>
        }
        busca={{ rotulo: 'Buscar cliente', valor: busca, aoMudar: setBusca, testId: 'carteira.busca' }}
        filtros={filtro}
        carregando={Boolean(usuario) && lista.isPending}
        tabela={{
          rotulo: 'Carteira',
          colunas,
          linhas: visiveis,
          chave: (c) => c.id,
          testId: 'carteira.tabela',
          linhaTestId: (c) => `carteira.linha.${c.id}`,
          acaoPrincipal: (c) => (acoesDaCarteira(c, pode).retirar ? { id: 'retirar', rotulo: 'Retirar', perigo: true, aoEscolher: () => setRetirando(c), testId: `carteira.retirar.${c.id}` } : null),
          // 390 px: o cliente e, embaixo do nome, a frequência e o dia (ainda editáveis); a partir de 512 px viram colunas.
          resumo: (c) => (
            <>
              {frequencia(c, '-resumo')}
              {dia(c, '-resumo')}
            </>
          ),
        }}
        vazio={usuario ? 'Nenhum cliente na carteira' : 'Escolha um vendedor ou promotor'}
        vazioComFiltro="Nenhum cliente com essa busca."
        filtrado={busca.trim() !== ''}
        rodape={{
          acoes: acoesDaPagina,
          novo: pode ? { aoClicar: () => setTransferindo(true), rotulo: 'Transferir carteira', desligado: !usuario, testId: 'carteira.transferir' } : undefined,
        }}
      />

      {transferindo && usuario && <TransferirCarteiraJanela origem={{ id: usuario, nome }} onClose={() => setTransferindo(false)} />}

      <Dialog
        open={retirando !== null}
        title={retirando ? `Retirar ${retirando.nome} da carteira de ${nome}?` : 'Retirar'}
        onClose={() => setRetirando(null)}
        footer={
          <>
            <Button variant="danger" disabled={retirar.isPending} onClick={() => retirando && retirar.mutate(retirando)} data-testid="carteira.retirar-confirmar">
              {retirar.isPending ? 'Retirando…' : 'Retirar'}
            </Button>
            <Button onClick={() => setRetirando(null)} data-testid="carteira.retirar-cancelar">
              Cancelar
            </Button>
          </>
        }
      />
    </>
  );
}

function HistoricoDaCarteira({ usuario, topo, filtro, periodo, aoMudarPeriodo }: PropsDaAba & { periodo: number; aoMudarPeriodo: (dias: number) => void }) {
  const hoje = useHojeDoTenant()();
  const fuso = useMe().data.tenant.timezone;
  const [busca, setBusca] = useState('');
  const de = inicioDoPeriodo(hoje, periodo);

  const pagina = useInfiniteQuery({
    queryKey: ['core', 'carteira-historico', usuario, de],
    initialPageParam: '',
    queryFn: async ({ pageParam }) => HistoricoCarteiraRespostaSchema.parse(await api<unknown>('/core/carteira/movimentos', { query: { usuario_id: usuario || undefined, de, limite: 100, cursor: pageParam || undefined } })),
    getNextPageParam: (ultima) => ultima.proximo_cursor ?? undefined,
  });
  const formatarData = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: fuso });
  const linhas = useMemo(() => {
    const todos = (pagina.data?.pages ?? []).flatMap((p) => p.itens);
    const termo = normalizarBusca(busca);
    return linhasDoHistorico(todos, usuario, formatarData).filter((l) => !termo || normalizarBusca(l.cliente).includes(termo));
  }, [pagina.data, usuario, busca, fuso]);

  const comVendedor = Boolean(usuario);
  const colunas: ColunaDaTabela<LinhaDoHistorico>[] = [
    { id: 'cliente', titulo: 'Cliente', celula: (l) => l.cliente, texto: (l) => l.cliente },
    { id: 'quando', titulo: 'Quando', celula: (l) => l.quando, texto: (l) => l.quando, prioridade: 2, naoQuebra: true },
    { id: 'operacao', titulo: 'Operação', celula: (l) => l.operacao, texto: (l) => l.operacao, prioridade: 2 },
    ...(comVendedor
      ? [{ id: 'outro', titulo: 'Outro vendedor', celula: (l: LinhaDoHistorico) => l.outroVendedor, texto: (l: LinhaDoHistorico) => l.outroVendedor, prioridade: 2 as const }]
      : [
          { id: 'de', titulo: 'De', celula: (l: LinhaDoHistorico) => l.de, texto: (l: LinhaDoHistorico) => l.de, prioridade: 2 as const },
          { id: 'para', titulo: 'Para', celula: (l: LinhaDoHistorico) => l.para, texto: (l: LinhaDoHistorico) => l.para, prioridade: 2 as const },
        ]),
    { id: 'por', titulo: 'Por', celula: (l) => l.por, texto: (l) => l.por, prioridade: 3 },
  ];
  const acoes: AcaoDoMenu[] = [
    {
      id: 'csv',
      rotulo: 'Exportar CSV',
      desligada: linhas.length === 0,
      aoEscolher: () => downloadBlob(new Blob([csvDoHistorico(linhas, comVendedor)], { type: 'text/csv;charset=utf-8' }), 'carteira_historico.csv'),
      testId: 'carteira.historico-exportar-csv',
    },
  ];

  return (
    <>
    <ListaCadastro<LinhaDoHistorico>
      testId="carteira.historico"
      titulo="Carteira"
      topo={
        <>
          {topo}
          {pagina.isError && <ErrorBlock message={errorMessage(pagina.error)} onRetry={() => void pagina.refetch()} />}
        </>
      }
      busca={{ rotulo: 'Buscar cliente', valor: busca, aoMudar: setBusca, testId: 'carteira.historico-busca' }}
      filtros={
        <>
          {filtro}
          <SelectField label="Período" value={String(periodo)} onChange={(e) => aoMudarPeriodo(Number(e.target.value))} data-testid="carteira.filtro-periodo">
            {PERIODOS_DO_HISTORICO.map((p) => (
              <option key={p.dias} value={p.dias}>
                {p.rotulo}
              </option>
            ))}
          </SelectField>
        </>
      }
      carregando={pagina.isPending}
      tabela={{
        rotulo: 'Histórico da carteira',
        colunas,
        linhas,
        chave: (l) => l.chave,
        testId: 'carteira.historico-tabela',
        linhaTestId: (l) => `carteira.historico-linha.${l.chave}`,
        acoesExtras: () => [], // liga o modo cadastro da tabela: a 390 px o resumo vai embaixo do cliente
        // 390 px: "30/11/2026 · Acrescentado · de Júlia Nunes" (sem a outra ponta, só "21/11/2026 · Retirado")
        resumo: (l) => <span>{[l.quando, l.operacao, comVendedor && l.outroVendedor !== '—' ? l.outroVendedor : ''].filter(Boolean).join(' · ')}</span>,
      }}
      vazio="Nenhuma mudança no período"
      vazioComFiltro="Nenhuma mudança com essa busca."
      filtrado={busca.trim() !== ''}
      rodape={{ acoes }}
    />
    {pagina.hasNextPage && (
      <div className="mb-24 mt-3">
        <Button onClick={() => void pagina.fetchNextPage()} disabled={pagina.isFetchingNextPage} data-testid="carteira.historico-mais">
          {pagina.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
        </Button>
      </div>
    )}
    </>
  );
}

export function CarteiraPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Carregando a carteira…" />}>
      <CarteiraConteudo />
    </Suspense>
  );
}
