'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatBRL } from '@macuxi/comum';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, downloadBlob, errorMessage } from '@macuxi/platform-sdk/web';
import {
  Badge,
  Button,
  ConfirmarExclusao,
  Dialog,
  ErrorBlock,
  FilterBar,
  formatDateTimeFull,
  ListaCadastro,
  LoadingBlock,
  mensagemParaTela,
  Notice,
  Panel,
  RodapeCadastro,
  SelectField,
  td,
  tdNum,
  th,
  thNum,
  TableScroll,
  rotuloDoPerfil,
  textoDeSalvo,
  useToast,
  type AcaoDoMenu,
  type ColunaDaTabela,
} from '@macuxi/ui/web';
import {
  EquipeListaRespostaSchema,
  PlanosRvSchema,
  RvPainelSchema,
  type PlanoRvDto,
  type PlanoRvPut,
} from '../../../contracts';
import {
  acoesDoPlano,
  avisoDoPrimeiroPlanoNoPassado,
  buscarPlanos,
  csvDeRv,
  formDoPlano,
  formDuplicado,
  formNovo,
  seloDoPlano,
  ROTULO_INDICADOR_RV,
  textoDaMeta,
  textoDaSituacao,
  textoDoErroRv,
  textoDoGatilho,
  textoDoMes,
  textoDePbp,
} from '../../lib/plano-rv';
import { aoEscolherEquipe, aoEscolherVendedor } from '../../lib/farol';
import { useHojeDoTenant, useMe, useSellersDeCampo } from '../../lib/queries';
import { PlanoRvEditor } from './plano-rv-editor';

const CAMPO =
  'h-[38px] rounded-[10px] border border-field bg-surface px-2.5 text-[15px] font-medium text-ink';
const CHAVE_PLANOS = ['core', 'plano-rv'] as const;
const TEXTO_DESCARTAR = 'Descartar as alterações?';

type Edicao =
  | { tipo: 'novo'; id: string; inicial: ReturnType<typeof formNovo>; duplicado?: boolean }
  | { tipo: 'editar'; plano: PlanoRvDto }
  | { tipo: 'ver'; plano: PlanoRvDto }
  | null;

type AcaoDaLinha = 'editar' | 'ver' | 'duplicar' | 'excluir';

/** DELETE repetido (duplo clique, outra aba): o plano já não existe, o resultado é o mesmo da exclusão. */
function erroJaExcluido(e: unknown): boolean {
  const status = (e as { status?: number } | null)?.status;
  return status === 404;
}

function colunasDosPlanos(vigenteId: string | null, mesAberto: string, fuso: string): ColunaDaTabela<PlanoRvDto>[] {
  return [
    {
      id: 'nome',
      titulo: 'Plano',
      texto: (p) => p.nome,
      celula: (p) => {
        const selo = seloDoPlano(p.vigencia_inicio, p.id === vigenteId, mesAberto);
        return (
          <>
            {p.nome} {selo && <Badge tone={selo === 'Agendado' ? 'pending' : 'neutral'}>{selo}</Badge>}
          </>
        );
      },
    },
    { id: 'vigencia', titulo: 'Vigência a partir de', prioridade: 2, celula: (p) => textoDoMes(p.vigencia_inicio), texto: (p) => textoDoMes(p.vigencia_inicio) },
    { id: 'perfis', titulo: 'Vale para', prioridade: 2, celula: (p) => p.perfis.map((x) => rotuloDoPerfil(x)).join(', ') },
    { id: 'valor', titulo: 'Valor com 100%', prioridade: 2, numero: true, celula: (p) => formatBRL(p.valor_maximo_cents) },
    {
      id: 'indicadores',
      titulo: 'Indicadores',
      prioridade: 3,
      celula: (p) =>
        p.regras.map((r) => `${ROTULO_INDICADOR_RV[r.indicador]}${r.gatilho ? ' (gatilho)' : ` ${r.peso_pct}%`}`).join(' · '),
    },
    {
      id: 'edicao',
      titulo: 'Última edição',
      prioridade: 3,
      celula: (p) => (
        <>
          {p.atualizado_por_nome ?? '—'}
          {p.updated_at && <span className="block text-[12px] text-ink-2">{formatDateTimeFull(p.updated_at, fuso)}</span>}
        </>
      ),
    },
  ];
}

/** Filtros do mês, da equipe e da pessoa na URL e a RV do recorte (o painel mostra; o rodapé da página exporta). */
function useRvDoMes() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const hoje = useHojeDoTenant();
  const mes = params.get('mes') || hoje().slice(0, 7);
  const equipe = params.get('equipe') ?? '';
  const vendedor = params.get('vendedor') ?? '';
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const rv = useQuery({
    queryKey: ['core', 'rv', mes, equipe, vendedor],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) =>
      RvPainelSchema.parse(
        await api<unknown>('/core/rv', {
          query: {
            periodo: mes,
            ...(equipe ? { equipe_id: equipe } : {}),
            ...(vendedor ? { usuario_id: vendedor } : {}),
          },
          signal,
        }),
      ),
  });
  return { mes, equipe, vendedor, set, rv, params };
}

function PainelDeRv({ filtros }: { filtros: ReturnType<typeof useRvDoMes> }) {
  const hoje = useHojeDoTenant();
  const { mes, equipe, vendedor, set, rv } = filtros;
  const equipes = useQuery({
    queryKey: ['core', 'equipes'],
    queryFn: async () => EquipeListaRespostaSchema.parse(await api('/core/equipes')).itens,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 5 * 60_000,
  });
  const vendedores = useSellersDeCampo();
  const d = rv.data;
  const total = (d?.pessoas ?? []).reduce((s, p) => s + p.rv_cents, 0);

  return (
    <Panel title="RV por pessoa">
      <div className="flex flex-col gap-4" data-testid="plano-rv.rv">
        <FilterBar>
          <label className="flex flex-col gap-[3px] text-[12px] font-semibold text-ink-2">
            Mês
            <input
              type="month"
              value={mes}
              max={hoje().slice(0, 7)}
              onChange={(e) => e.target.value && set({ mes: e.target.value })}
              className={CAMPO}
              data-testid="plano-rv.filtro-mes"
            />
          </label>
          {(equipes.data ?? []).length > 0 && (
            <SelectField
              label="Equipe"
              value={equipe}
              onChange={(e) => set(aoEscolherEquipe(e.target.value))}
              data-testid="plano-rv.filtro-equipe"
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
            label="Pessoa"
            value={vendedor}
            onChange={(e) => set(aoEscolherVendedor(e.target.value))}
            data-testid="plano-rv.filtro-vendedor"
          >
            <option value="">Todos</option>
            {(vendedores.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
        </FilterBar>
        {rv.isError && <ErrorBlock message={errorMessage(rv.error)} onRetry={() => void rv.refetch()} />}
        {rv.isFetching && !rv.isPending && <p className="m-0 text-[12px] text-ink-2">Calculando a RV…</p>}
        {rv.isPending && <LoadingBlock label="Calculando a RV…" />}
        {d && (
          <>
            <Notice
              tone={d.situacao === 'fechado' ? 'success' : 'info'}
            >{`${textoDaSituacao(d.situacao, d.fechamento_em, d.periodo)}`}</Notice>
            {d.pessoas.length === 0 ? (
              <Notice tone="info">
                {d.plano_id
                  ? 'Ninguém com plano de RV neste recorte. Troque a equipe ou a pessoa nos filtros.'
                  : 'Nenhum plano vale para este mês. Cadastre um plano com início neste mês ou antes.'}
              </Notice>
            ) : (
              <>
                <p className="m-0 text-[15px] font-semibold text-ink" data-testid="plano-rv.rv.total">
                  {d.pessoas.length} {d.pessoas.length === 1 ? 'pessoa' : 'pessoas'} · RV total{' '}
                  {formatBRL(total)}
                </p>
                <TableScroll minWidth={980}>
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr>
                        <th className={th}>Pessoa</th>
                        <th className={th}>Indicador</th>
                        <th className={thNum}>Meta</th>
                        <th className={thNum}>Realizado</th>
                        <th className={thNum}>
                          {d.situacao === 'parcial' ? 'Atingimento projetado' : 'Atingimento'}
                        </th>
                        <th className={thNum}>Paga</th>
                        <th className={thNum}>Valor</th>
                        <th className={th}>Gatilho</th>
                        <th className={thNum}>RV do mês</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.pessoas.flatMap((p) =>
                        p.indicadores.map((i, idx) => (
                          <tr
                            key={`${p.usuario_id}.${i.indicador}`}
                            data-testid={`plano-rv.rv.${p.usuario_id}.${i.indicador}`}
                            className={idx === 0 ? 'border-t border-line' : undefined}
                          >
                            {idx === 0 && (
                              <td className={`${td} align-top`} rowSpan={p.indicadores.length}>
                                <strong>{p.nome}</strong>
                              </td>
                            )}
                            <td className={td}>{ROTULO_INDICADOR_RV[i.indicador]}</td>
                            <td className={tdNum}>{textoDaMeta(i.indicador, i.meta)}</td>
                            <td className={tdNum}>{textoDaMeta(i.indicador, i.realizado)}</td>
                            <td className={tdNum}>
                              {i.sem_meta
                                ? '—'
                                : textoDePbp(d.situacao === 'parcial' ? i.projetado_pbp : i.atingimento_pbp)}
                            </td>
                            <td className={tdNum}>{i.gatilho ? '—' : `${i.pagamento_pct}%`}</td>
                            <td className={tdNum}>{i.gatilho ? '—' : formatBRL(i.valor_cents)}</td>
                            <td className={td}>
                              {i.gatilho
                                ? textoDoGatilho(
                                    i.gatilho_ok,
                                    p.bloqueada_por.includes(i.indicador),
                                    d.situacao,
                                  )
                                : ''}
                            </td>
                            {idx === 0 && (
                              <td className={`${tdNum} align-top`} rowSpan={p.indicadores.length}>
                                <strong>{formatBRL(p.rv_cents)}</strong>
                                {p.rv_bruta_cents !== p.rv_cents && (
                                  <span className="block text-[12px] text-ink-2">
                                    seria {formatBRL(p.rv_bruta_cents)} sem o gatilho
                                  </span>
                                )}
                              </td>
                            )}
                          </tr>
                        )),
                      )}
                    </tbody>
                  </table>
                </TableScroll>
              </>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

/**
 * Plano de RV (RN-CORE-29/30; T-0082; T-0213): cadastro do plano e da vigência no padrão de cadastro do BKO (lista, janela grande,
 * rodapé com "Exportar RV por pessoa" e "+ Novo"; analista e admin editam; supervisor e gerente só veem) e a consulta da RV por
 * vendedor, no recorte do escopo. O cálculo e a validação são do domain; a API repete. Filtros na URL (`mes`, `equipe`,
 * `vendedor`, `busca`). testIDs: `plano-rv.tela` · `plano-rv.novo` · `plano-rv.lista` · `plano-rv.editor` · `plano-rv.rv`.
 */
function PlanoRvConteudo() {
  const qc = useQueryClient();
  const toast = useToast();
  const hoje = useHojeDoTenant();
  const podeEditar = usePode('plano_rv.editar');
  const podeVerRv = usePode('rv.ver');
  const fuso = useMe().data.tenant.timezone;
  const filtros = useRvDoMes();
  // quem abriu a janela: o foco volta para lá ao fechar ou salvar
  const abridor = useRef<HTMLElement | null>(null);
  const voltarFoco = useRef(false);
  const [edicao, setEdicao] = useState<Edicao>(null);
  const [excluindo, setExcluindo] = useState<PlanoRvDto | null>(null);
  const [sujo, setSujo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [falhaAoExcluir, setFalhaAoExcluir] = useState<string | null>(null);
  const [confirmacaoPendente, setConfirmacaoPendente] = useState<{
    titulo: string;
    mensagem: string;
    rotuloConfirmar: string;
    aoConfirmar: () => void;
  } | null>(null);
  const [busca, setBusca] = useState(filtros.params.get('busca') ?? '');
  const planos = useQuery({
    queryKey: CHAVE_PLANOS,
    queryFn: async ({ signal }) => PlanosRvSchema.parse(await api<unknown>('/core/plano-rv', { signal })),
  });

  // depois do commit (botões já montados e liberados): foco volta a quem abriu a janela; se "+ Novo" estava desmontado
  // ou a linha sumiu (excluir), vai para "+ Novo"
  useEffect(() => {
    if (edicao !== null || !voltarFoco.current) return;
    voltarFoco.current = false;
    const alvo = abridor.current?.isConnected
      ? abridor.current
      : document.querySelector<HTMLElement>('[data-testid="plano-rv.novo"]');
    alvo?.focus();
  }, [edicao, planos.dataUpdatedAt]);

  // Janela com alterações não salvas: fechar a aba/atualizar pede confirmação do navegador, e clicar em qualquer link da própria
  // página (menu, voltar) abre diálogo do kit antes de descartar (a navegação interna do Next não dispara o beforeunload).
  useEffect(() => {
    if (!sujo) return;
    const aoSair = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const aoClicar = (e: MouseEvent) => {
      const link = (e.target as HTMLElement | null)?.closest?.('a[href]');
      if (!link || link.getAttribute('target') === '_blank') return;
      const destino = (link as HTMLAnchorElement).href;
      e.preventDefault();
      e.stopPropagation();
      setConfirmacaoPendente({
        titulo: 'Descartar alterações?',
        mensagem: TEXTO_DESCARTAR,
        rotuloConfirmar: 'Descartar',
        aoConfirmar: () => {
          setSujo(false);
          setEdicao(null);
          window.location.assign(destino);
        },
      });
    };
    window.addEventListener('beforeunload', aoSair);
    document.addEventListener('click', aoClicar, true);
    return () => {
      window.removeEventListener('beforeunload', aoSair);
      document.removeEventListener('click', aoClicar, true);
    };
  }, [sujo]);

  const depois = async () => {
    setEdicao(null);
    setExcluindo(null);
    setErro(null);
    voltarFoco.current = true;
    await qc.invalidateQueries({ queryKey: CHAVE_PLANOS });
    await qc.invalidateQueries({ queryKey: ['core', 'rv'] });
  };
  const gravar = useMutation({
    mutationFn: ({ id, corpo }: { id: string; corpo: PlanoRvPut }) =>
      api<unknown>(`/core/plano-rv/${id}`, { method: 'PUT', body: corpo }),
    onSuccess: async () => {
      toast('success', textoDeSalvo('Plano', 'm'));
      await depois();
    },
    onError: (e) =>
      setErro(
        mensagemParaTela(
          textoDoErroRv(errorMessage(e)),
          'Não foi possível salvar o plano. Tente de novo; se continuar, avise o suporte.',
        ),
      ),
  });
  const excluir = useMutation({
    mutationFn: (id: string) => api<unknown>(`/core/plano-rv/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      toast('success', 'Plano excluído');
      await depois();
    },
    onError: async (e) => {
      if (erroJaExcluido(e)) {
        toast('success', 'Plano excluído');
        await depois();
        return;
      }
      setExcluindo(null);
      setFalhaAoExcluir(
        mensagemParaTela(
          textoDoErroRv(errorMessage(e)),
          'Não foi possível excluir o plano. Tente de novo; se continuar, avise o suporte.',
        ),
      );
    },
  });

  const abrirNovo = () => {
    voltarFoco.current = false;
    abridor.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setErro(null);
    setFalhaAoExcluir(null);
    setEdicao({ tipo: 'novo', id: crypto.randomUUID(), inicial: formNovo(hoje().slice(0, 7)) });
  };
  const escolher = (acao: AcaoDaLinha, plano: PlanoRvDto) => {
    setErro(null);
    setFalhaAoExcluir(null);
    voltarFoco.current = false;
    abridor.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (acao === 'editar') return setEdicao({ tipo: 'editar', plano });
    if (acao === 'ver') return setEdicao({ tipo: 'ver', plano });
    if (acao === 'excluir') return setExcluindo(plano);
    // Duplicar (F5): plano novo, id novo e vigência em branco; a pessoa escolhe o mês (RN-CORE-30)
    setEdicao({ tipo: 'novo', id: crypto.randomUUID(), duplicado: true, inicial: formDuplicado(plano) });
  };
  const acoesDaLinha = (p: PlanoRvDto) => {
    const a = acoesDoPlano(p, podeEditar);
    const desligada = excluir.isPending;
    const rotulos: Record<'duplicar' | 'excluir', string> = { duplicar: 'Duplicar', excluir: 'Excluir' };
    return {
      principal: {
        id: a.principal,
        rotulo: a.principal === 'editar' ? 'Editar' : 'Ver',
        aoEscolher: () => escolher(a.principal, p),
        desligada,
        testId: `plano-rv.${a.principal}.${p.id}`,
      } satisfies AcaoDoMenu,
      extras: a.extras.map(
        (x): AcaoDoMenu => ({
          id: x,
          rotulo: rotulos[x],
          aoEscolher: () => escolher(x, p),
          perigo: x === 'excluir',
          desligada,
          testId: `plano-rv.${x}.${p.id}`,
        }),
      ),
    };
  };

  const d = planos.data;
  const rvDoMes = filtros.rv.data;
  const mesAberto = hoje().slice(0, 7);
  const linhas = buscarPlanos(d?.planos ?? [], busca);
  const acoesDaPagina: AcaoDoMenu[] = podeVerRv
    ? [
        {
          id: 'exportar-rv',
          rotulo: 'Exportar RV por pessoa',
          aoEscolher: () =>
            rvDoMes &&
            downloadBlob(new Blob([csvDeRv(rvDoMes)], { type: 'text/csv;charset=utf-8' }), `rv_${filtros.mes}.csv`),
          desligada: !rvDoMes || rvDoMes.pessoas.length === 0,
          testId: 'plano-rv.exportar-csv',
        },
      ]
    : [];
  return (
    <div className="flex w-full flex-col gap-5" data-testid="plano-rv.tela">
      <ListaCadastro<PlanoRvDto>
        testId="plano-rv.cadastro"
        titulo="Plano de RV"
        topo={
          <>
            {falhaAoExcluir && (
              <Notice tone="danger" onClose={() => setFalhaAoExcluir(null)}>
                {falhaAoExcluir}
              </Notice>
            )}
            {planos.isError && (
              <ErrorBlock message={errorMessage(planos.error)} onRetry={() => void planos.refetch()} />
            )}
          </>
        }
        busca={{
          rotulo: 'Buscar plano',
          valor: busca,
          aoMudar: (v) => {
            setBusca(v);
            filtros.set({ busca: v.trim() || null });
          },
        }}
        tabela={{
          colunas: colunasDosPlanos(d?.vigente?.id ?? null, mesAberto, fuso),
          linhas,
          chave: (p) => p.id,
          rotulo: 'Planos de RV',
          testId: 'plano-rv.lista',
          linhaTestId: (p) => `plano-rv.plano.${p.id}`,
          acaoPrincipal: (p) => acoesDaLinha(p).principal,
          acoesExtras: (p) => acoesDaLinha(p).extras,
          resumo: (p) => `desde ${textoDoMes(p.vigencia_inicio)} · ${formatBRL(p.valor_maximo_cents).replace(/\s/g, '\u00a0')}`,
        }}
        vazio="Nenhum plano cadastrado"
        vazioComFiltro="Nenhum plano com essa busca"
        filtrado={busca.trim() !== ''}
        carregando={planos.isPending}
      />

      {podeVerRv && <PainelDeRv filtros={filtros} />}

      <RodapeCadastro
        acoes={acoesDaPagina}
        novo={podeEditar ? { aoClicar: abrirNovo, testId: 'plano-rv.novo' } : undefined}
        testId="plano-rv.rodape"
      />

      {edicao && (
        <PlanoRvEditor
          key={edicao.tipo === 'novo' ? edicao.id : edicao.plano.id}
          titulo={
            edicao.tipo === 'novo'
              ? edicao.duplicado
                ? 'Duplicar plano'
                : 'Novo plano'
              : edicao.tipo === 'editar'
                ? 'Editar plano'
                : 'Ver plano'
          }
          motivoLeitura={
            edicao.tipo === 'ver' ? (podeEditar ? 'fechado' : 'permissao') : undefined
          }
          inicial={edicao.tipo === 'novo' ? edicao.inicial : formDoPlano(edicao.plano)}
          salvando={gravar.isPending}
          erroApi={erro}
          aoMudarSujo={setSujo}
          aoCancelar={() => {
            setEdicao(null);
            setErro(null);
            voltarFoco.current = true;
          }}
          aoSalvar={(corpo) => {
            const idAlvo = edicao.tipo === 'novo' ? edicao.id : edicao.plano.id;
            const confirmacao = avisoDoPrimeiroPlanoNoPassado(corpo.vigencia_inicio, hoje(), d?.planos.length ?? 0);
            if (confirmacao) {
              setConfirmacaoPendente({
                titulo: 'Confirmar vigência',
                mensagem: confirmacao,
                rotuloConfirmar: 'Salvar',
                aoConfirmar: () => {
                  setErro(null);
                  gravar.mutate({ id: idAlvo, corpo });
                },
              });
              return;
            }
            setErro(null);
            gravar.mutate({ id: idAlvo, corpo });
          }}
        />
      )}

      <ConfirmarExclusao
        open={excluindo !== null}
        acao="Excluir"
        objeto="o plano"
        nome={excluindo?.nome ?? ''}
        aoConfirmar={() => excluindo && excluir.mutate(excluindo.id)}
        onClose={() => setExcluindo(null)}
        executando={excluir.isPending}
        testId="plano-rv.excluir"
      />

      <Dialog
        open={confirmacaoPendente !== null}
        title={confirmacaoPendente?.titulo ?? ''}
        onClose={() => setConfirmacaoPendente(null)}
        footer={
          <>
            <Button
              variant="primary"
              data-testid="plano-rv.confirmar-dialogo"
              onClick={() => {
                const acao = confirmacaoPendente?.aoConfirmar;
                setConfirmacaoPendente(null);
                acao?.();
              }}
            >
              {confirmacaoPendente?.rotuloConfirmar ?? 'Confirmar'}
            </Button>
            <Button data-testid="plano-rv.cancelar-dialogo" onClick={() => setConfirmacaoPendente(null)}>
              Cancelar
            </Button>
          </>
        }
      >
        <p className="m-0 text-[13px] text-ink">{confirmacaoPendente?.mensagem}</p>
      </Dialog>
    </div>
  );
}

export function PlanoRvPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Carregando o plano de RV…" />}>
      <PlanoRvConteudo />
    </Suspense>
  );
}
