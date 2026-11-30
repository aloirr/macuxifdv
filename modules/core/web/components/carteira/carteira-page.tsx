'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, downloadBlob, errorMessage } from '@macuxi/platform-sdk/web';
import {
  Badge,
  CampoFormulario,
  CLASSE_CAMPO,
  ErrorBlock,
  EtiquetaCadastroIncompleto,
  JanelaCadastro,
  ListaCadastro,
  LoadingBlock,
  Notice,
  rotuloComContagem,
  SelectField,
  useToast,
  type AcaoDoMenu,
  type ColunaDaTabela,
} from '@macuxi/ui/web';
import { CarteiraDoUsuarioRespostaSchema, ClienteListaRespostaSchema, type ClienteListaItem } from '../../../contracts';
import { MINIMO_BUSCA_CLIENTE_BKO, ROTULO_BUSCA_CLIENTE_BKO } from '../../../domain';
import { csvDaCarteira, DIAS_DA_SEMANA, rotuloFrequencia } from '../../lib/carteira';
import { acoesDaCarteira, corpoDoVinculo, filtrarCarteira, janelaDaCarteiraNaUrl, podeSalvarVinculo, TEXTO_CLIENTE_DESVINCULADO, TEXTO_VINCULO_SALVO } from '../../lib/carteira-cadastro';
import { usePapeisDeCampo, useSellersDeCampo } from '../../lib/queries';
import type { ClienteDaCarteira } from '../../lib/rotas-api';
import { CodigosDoCliente } from '../codigos-cliente';

type Frequencia = 1 | 2 | 4 | null;

interface Vinculo {
  busca: string;
  cliente: ClienteListaItem | null;
  frequencia: Frequencia;
  dia: number | null;
}
const VINCULO_VAZIO: Vinculo = { busca: '', cliente: null, frequencia: null, dia: null };

const CLASSE_SELECT_LINHA = 'h-[44px] rounded-xl border border-field bg-surface px-2 text-[15px] disabled:text-ink-2';

/**
 * Carteira (RF-CORE-02; RN-CORE-04; padrão de cadastro T-0213, F6): vínculos cliente × usuário × papel, com a frequência e o dia
 * da visita que alimentam "gerar rotas pela frequência". Escolha o vendedor ou promotor; a linha não tem "Editar" (frequência e dia
 * se editam nela; "Desvincular" é a ação escrita) e o "+ Novo" do rodapé abre a janela "Vincular cliente" (`?novo=1`).
 * Só analista e admin editam (`carteira.editar`); a API revalida e audita. Filtros na URL.
 */
function CarteiraConteudo() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const toast = useToast();
  const pode = usePode('carteira.editar');
  const [busca, setBusca] = useState('');
  const [vinculo, setVinculo] = useState<Vinculo | null>(null);
  const [erroDaJanela, setErroDaJanela] = useState<string | null>(null);
  const equipe = useSellersDeCampo();
  const papeis = usePapeisDeCampo();
  const usuario = params.get('usuario') ?? '';
  const papel: 'vendedor' | 'promotor' = papeis.data?.[usuario] ?? 'vendedor';

  const lista = useQuery({
    queryKey: ['core', 'carteira-do-usuario', usuario],
    queryFn: async () => CarteiraDoUsuarioRespostaSchema.parse(await api<unknown>(`/core/usuarios/${usuario}/clientes`)).itens,
    enabled: Boolean(usuario),
  });
  const termo = vinculo?.busca.trim() ?? '';
  const candidatos = useQuery({
    queryKey: ['core', 'clientes-busca', termo],
    queryFn: async () => ClienteListaRespostaSchema.parse(await api<unknown>('/core/clientes', { query: { q: termo, limite: 8 } })).itens,
    enabled: !!vinculo && !vinculo.cliente && termo.length >= MINIMO_BUSCA_CLIENTE_BKO,
  });

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const itens = useMemo(() => lista.data ?? [], [lista.data]);
  const visiveis = useMemo(() => filtrarCarteira(itens, busca), [itens, busca]);
  const nome = equipe.data?.find((s) => s.id === usuario)?.name ?? '';

  // F11: `?novo=1` abre o "Vincular cliente"; sem permissão ou sem vendedor escolhido, só um aviso curto.
  const novoNaUrl = params.get('novo');
  const fechou = useRef(false);
  const avisado = useRef(false);
  useEffect(() => {
    const j = janelaDaCarteiraNaUrl({ novo: novoNaUrl, usuario }, pode);
    if (j.tipo === 'nenhuma') {
      fechou.current = false;
      avisado.current = false;
      return;
    }
    if (j.tipo === 'aviso') {
      if (!avisado.current) {
        avisado.current = true;
        toast('warning', j.texto);
      }
      set({ novo: null });
      return;
    }
    if (!fechou.current) setVinculo((atual) => atual ?? VINCULO_VAZIO);
  }, [novoNaUrl, usuario, pode]);

  const fechar = () => {
    fechou.current = true;
    setVinculo(null);
    setErroDaJanela(null);
    set({ novo: null });
  };

  const atualizar = (msg: string) => {
    toast('success', msg);
    return qc.invalidateQueries({ queryKey: ['core', 'carteira-do-usuario', usuario] });
  };
  const salvar = useMutation({
    mutationFn: (c: ReturnType<typeof corpoDoVinculo>) => api('/core/carteira', { method: 'PUT', body: c }),
    onSuccess: () => atualizar(TEXTO_VINCULO_SALVO),
    onError: (e) => toast('danger', errorMessage(e)),
  });
  const vincular = useMutation({
    mutationFn: (c: ReturnType<typeof corpoDoVinculo>) => api('/core/carteira', { method: 'PUT', body: c }),
    onSuccess: async () => {
      fechar();
      await atualizar(TEXTO_VINCULO_SALVO);
    },
    onError: (e) => setErroDaJanela(errorMessage(e)),
  });
  const desvincular = useMutation({
    mutationFn: (carteiraId: string) => api(`/core/carteira/${carteiraId}`, { method: 'DELETE' }),
    onSuccess: () => atualizar(TEXTO_CLIENTE_DESVINCULADO),
    onError: (e) => toast('danger', errorMessage(e)),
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
          <span data-testid={`carteira.situacao.${c.id}`}>
            {c.cadastro_incompleto ? <EtiquetaCadastroIncompleto /> : c.lat === null ? <Badge tone="warning">Sem coordenada</Badge> : null}
          </span>
        </>
      ),
      texto: (c) => c.nome,
    },
    { id: 'codigo', titulo: 'Código', celula: (c) => <CodigosDoCliente cliente={c} forma="empilhado" testId={`carteira.codigo.${c.id}`} />, prioridade: 2, naoQuebra: true },
    { id: 'cidade', titulo: 'Cidade', celula: (c) => c.cidade ?? '', texto: (c) => c.cidade ?? '', prioridade: 2 },
    { id: 'frequencia', titulo: 'Frequência', celula: (c) => frequencia(c) },
    { id: 'dia', titulo: 'Dia da visita', celula: (c) => dia(c) },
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

  const vazio = !usuario ? 'Escolha um vendedor ou promotor para ver os clientes dele' : 'Nenhum cliente na carteira';
  const naCarteira = (id: string) => itens.some((i) => i.id === id);

  return (
    <div className="w-full max-w-[1180px]">
      <ListaCadastro<ClienteDaCarteira>
        testId="carteira.tela"
        titulo={usuario && lista.data ? rotuloComContagem('Carteira', itens.length) : 'Carteira'}
        topo={
          <>
            {!pode && <Notice tone="info">Só analista e administrador alteram a carteira. Você pode consultar.</Notice>}
            {lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
          </>
        }
        busca={{ rotulo: 'Buscar cliente na carteira', valor: busca, aoMudar: setBusca, testId: 'carteira.busca' }}
        filtros={
          <SelectField label="Vendedor ou promotor" value={usuario} onChange={(e) => set({ usuario: e.target.value, novo: null })} data-testid="carteira.filtro-usuario">
            <option value="">Escolha um usuário</option>
            {(equipe.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
        }
        carregando={Boolean(usuario) && lista.isPending}
        tabela={{
          rotulo: 'Carteira',
          colunas,
          linhas: visiveis,
          chave: (c) => c.id,
          testId: 'carteira.tabela',
          linhaTestId: (c) => `carteira.linha.${c.id}`,
          acoesExtras: (c) =>
            acoesDaCarteira(c, pode).desvincular
              ? [{ id: 'desvincular', rotulo: 'Desvincular', perigo: true, desligada: desvincular.isPending, aoEscolher: () => c.carteira_id && desvincular.mutate(c.carteira_id), testId: `carteira.desvincular.${c.id}` }]
              : [],
          // 390 px: o cliente e, embaixo do nome, a frequência e o dia (ainda editáveis); a partir de 512 px viram colunas.
          resumo: (c) => (
            <>
              {frequencia(c, '-resumo')}
              {dia(c, '-resumo')}
            </>
          ),
        }}
        vazio={vazio}
        vazioComFiltro="Nenhum cliente com essa busca."
        filtrado={busca.trim() !== ''}
        rodape={{
          acoes: acoesDaPagina,
          novo: pode ? { aoClicar: () => set({ novo: '1' }), desligado: !usuario, testId: 'carteira.novo' } : undefined,
        }}
      />

      {vinculo && pode && usuario && (
        <JanelaCadastro
          open
          titulo="Vincular cliente"
          subtitulo={nome ? `Carteira de ${nome}` : undefined}
          tamanho="media"
          alterado={vinculo.busca !== '' || vinculo.cliente !== null || vinculo.frequencia !== null}
          salvando={vincular.isPending}
          aoSalvar={() => {
            setErroDaJanela(null);
            if (!podeSalvarVinculo({ cliente_id: vinculo.cliente?.id ?? null, usuario_id: usuario })) {
              setErroDaJanela('Busque e escolha o cliente para vincular.');
              return;
            }
            vincular.mutate(corpoDoVinculo({ cliente_id: vinculo.cliente!.id, usuario_id: usuario, papel, frequencia: vinculo.frequencia, dia: vinculo.dia }));
          }}
          onClose={fechar}
          testId="carteira.janela"
        >
          <div className="flex flex-col gap-4" data-testid="carteira.form">
            {erroDaJanela && <Notice tone="danger">{erroDaJanela}</Notice>}
            <CampoFormulario rotulo={ROTULO_BUSCA_CLIENTE_BKO}>
              <input
                value={vinculo.busca}
                onChange={(e) => setVinculo({ ...vinculo, busca: e.target.value, cliente: null })}
                data-testid="carteira.busca-cliente"
                className={CLASSE_CAMPO}
              />
            </CampoFormulario>
            {!vinculo.cliente && candidatos.data && candidatos.data.length === 0 && <p className="m-0 text-[13px] text-ink-2">Nenhum cliente encontrado.</p>}
            {!vinculo.cliente && (candidatos.data?.length ?? 0) > 0 && (
              <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Clientes encontrados">
                {(candidatos.data ?? []).map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      disabled={naCarteira(c.id)}
                      onClick={() => setVinculo({ ...vinculo, cliente: c, busca: c.nome_fantasia || c.razao_social })}
                      data-testid={`carteira.vincular.${c.id}`}
                      className="flex min-h-11 w-full flex-wrap items-center gap-x-3 gap-y-0.5 rounded-xl border border-field bg-surface px-3 py-2 text-left text-[13px] hover:bg-neutral-soft disabled:cursor-not-allowed disabled:text-ink-2"
                    >
                      <span className="font-semibold">{c.nome_fantasia || c.razao_social}</span>
                      <CodigosDoCliente cliente={c} forma="linha" testId={`carteira.candidato.${c.id}.codigos`} />
                      <span className="text-ink-2">{c.cidade ?? ''}</span>
                      {naCarteira(c.id) ? <span className="text-ink-2">Já na carteira</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
              <CampoFormulario rotulo="Frequência" opcional>
                <select
                  value={vinculo.frequencia ?? ''}
                  onChange={(e) => setVinculo({ ...vinculo, frequencia: e.target.value ? (Number(e.target.value) as Frequencia) : null })}
                  data-testid="carteira.nova-frequencia"
                  className={CLASSE_CAMPO}
                >
                  <option value="">Sem frequência</option>
                  {([1, 2, 4] as const).map((f) => (
                    <option key={f} value={f}>
                      {rotuloFrequencia(f)}
                    </option>
                  ))}
                </select>
              </CampoFormulario>
              <CampoFormulario rotulo="Dia da visita" opcional>
                <select
                  value={vinculo.dia ?? ''}
                  disabled={!vinculo.frequencia}
                  onChange={(e) => setVinculo({ ...vinculo, dia: e.target.value ? Number(e.target.value) : null })}
                  data-testid="carteira.novo-dia"
                  className={CLASSE_CAMPO}
                >
                  <option value="">—</option>
                  {DIAS_DA_SEMANA.map((d) => (
                    <option key={d.valor} value={d.valor}>
                      {d.rotulo}
                    </option>
                  ))}
                </select>
              </CampoFormulario>
            </div>
          </div>
        </JanelaCadastro>
      )}
    </div>
  );
}

export function CarteiraPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Carregando a carteira…" />}>
      <CarteiraConteudo />
    </Suspense>
  );
}
