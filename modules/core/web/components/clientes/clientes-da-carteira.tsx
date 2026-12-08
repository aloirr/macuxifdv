'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { api, ApiRequestError, errorMessage, useSession } from '@macuxi/platform-sdk/web';
import { usePode } from '@macuxi/platform-sdk/react';
import { Button, CLASSE_CAMPO, ErrorBlock, JanelaCadastro, LoadingBlock, Notice, PainelAba, Panel, TabelaDados, useToast } from '@macuxi/ui/web';
import {
  Cliente360Schema,
  ClienteFilialPutSchema,
  ClienteListaRespostaSchema,
  ClientePagamentoPutSchema,
  listarEnderecosDoCliente,
  resumoDoEndereco,
  type Cliente360,
  type ClienteListaItem,
  type ClienteListaResposta,
} from '../../../contracts';
import { filialEfetiva, podeEditarFilialDoCliente, rotuloDaFilial } from '../../../domain/filial';
import { prazoMedioDoCampo } from '../../lib/pagamento-cliente';
import { CamposFilialCliente, useFiliaisAtivas } from '../cliente360/filial-cliente';
import { CamposPagamentoCliente, mesmasFormasPagamento, resumoPagamentoCliente, useFormasPagamentoDisponiveis } from '../cliente360/pagamento-cliente';
import { CodigosDoCliente } from '../codigos-cliente';

type AbaClienteJanela = 'resumo' | 'filial' | 'pagamento';

const nome = (cliente: ClienteListaItem) => cliente.nome_fantasia || cliente.razao_social;
const municipio = (cliente: ClienteListaItem) => [cliente.cidade, cliente.uf].filter(Boolean).join(' / ');
const tipos = { principal: 'Principal', entrega: 'Entrega', cobranca: 'Cobrança' } as const;

function Localizacao({ latitude, longitude }: { latitude: string | number | null; longitude: string | number | null }) {
  if (latitude === null && longitude === null) return <p className="text-sm text-ink-2">Coordenadas não informadas.</p>;
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
      <div>
        <dt className="font-semibold">Latitude</dt>
        <dd>{latitude ?? 'Não informada'}</dd>
      </div>
      <div>
        <dt className="font-semibold">Longitude</dt>
        <dd>{longitude ?? 'Não informada'}</dd>
      </div>
    </dl>
  );
}

function tituloEndereco(tipo: keyof typeof tipos, descricao: string | null, padrao: boolean) {
  const rotulo = tipos[tipo];
  const texto = descricao?.trim();
  const complemento = texto && texto.localeCompare(rotulo, 'pt-BR', { sensitivity: 'base' }) !== 0 ? texto : null;
  return [rotulo, complemento, padrao ? 'Padrão de entrega' : null].filter(Boolean).join(' · ');
}

export function EnderecosDoCadastro({ dados }: { dados: Cliente360 }) {
  const { cliente } = dados;
  const linhas = listarEnderecosDoCliente(dados.enderecos ?? [], cliente.id);
  const principal = resumoDoEndereco({ ...cliente, logradouro: cliente.logradouro ?? '', cidade: cliente.cidade ?? '', uf: cliente.uf ?? '', complemento: null });
  return (
    <div className="flex flex-col gap-4">
      <Panel title="Endereço cadastral">
        <p>{principal || 'Endereço cadastral não informado.'}</p>
        <Localizacao latitude={cliente.latitude} longitude={cliente.longitude} />
      </Panel>
      <Panel title="Endereços vinculados">
        {cliente.external_id && <p className="mb-3 text-sm text-ink-2">Os endereços integrados são alterados no ERP.</p>}
        {linhas.length === 0 && <p>Nenhum endereço vinculado.</p>}
        <ul className="flex flex-col gap-4">
          {linhas.map((linha) => (
            <li key={linha.id} data-testid={`clientes.endereco.${linha.id}`}>
              <h3 className="font-semibold">{tituloEndereco(linha.tipo, linha.descricao, linha.padrao)}</h3>
              <p>{linha.resumo}</p>
              <Localizacao latitude={linha.latitude} longitude={linha.longitude} />
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

/**
 * Janela do cliente sobre a lista da carteira (FDV-UI-05 e FDV-UI-06): edita Filial (RN-CORE-39) e Pagamento permitido (RN-VEN-25)
 * internamente, sem segundo modal sobreposto e sem colidir com `?novo=1`/`?editar=` da `JanelaPreCadastro`.
 */
export function JanelaDoCliente({
  id,
  escopo,
  fechar,
  abaInicial = 'resumo',
}: {
  id: string;
  escopo: string;
  fechar: () => void;
  abaInicial?: AbaClienteJanela;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const podePagamento = usePode('cliente.pagamento_editar');
  const podeFilial = usePode('cliente.filial_editar');
  const [aba, setAba] = useState<AbaClienteJanela>(abaInicial);
  const [filialEscolhida, setFilialEscolhida] = useState<string | null>(null);
  const [prazo, setPrazo] = useState<string | null>(null);
  const [formasEscolhidas, setFormasEscolhidas] = useState<string[] | null>(null);
  const [erroSalvar, setErroSalvar] = useState<string | null>(null);

  const detalhe = useQuery({
    queryKey: ['core', 'clientes', 'janela', escopo, id],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => Cliente360Schema.parse(await api<unknown>(`/core/clientes/${id}`, { signal })),
  });
  const filiais = useFiliaisAtivas(detalhe.isSuccess);
  const formasQ = useFormasPagamentoDisponiveis(detalhe.isSuccess);

  const acessoRecusado = detalhe.error instanceof ApiRequestError && [403, 404].includes(detalhe.error.status);
  useEffect(() => {
    if (!acessoRecusado) return;
    const filtro = { queryKey: ['core', 'clientes', 'cadastro', escopo] };
    qc.setQueriesData<InfiniteData<ClienteListaResposta>>(filtro, (anterior) =>
      anterior && {
        ...anterior,
        pages: anterior.pages.map((pagina) => ({ ...pagina, itens: pagina.itens.filter((c) => c.id !== id) })),
      },
    );
    void qc.invalidateQueries(filtro);
  }, [acessoRecusado, escopo, id, qc]);

  const cliente = detalhe.isSuccess ? detalhe.data.cliente : undefined;
  const listaFiliais = filiais.data ?? [];
  const temFiliais = listaFiliais.length > 0 && listaFiliais.some((f) => f.padrao);
  const filialAtual = cliente && temFiliais ? filialEfetiva(cliente.filial_id, listaFiliais) : null;
  const filialEditavel = Boolean(cliente && podeFilial && podeEditarFilialDoCliente(cliente) && filialAtual);

  const prazoInicial = cliente && cliente.prazo_medio_max_dias !== null && cliente.prazo_medio_max_dias !== undefined ? String(cliente.prazo_medio_max_dias) : '';
  const formasIniciais = useMemo(() => [...(cliente?.formas_pagamento ?? [])], [cliente?.formas_pagamento]);
  const prazoAtual = prazo ?? prazoInicial;
  const formasAtuais = formasEscolhidas ?? formasIniciais;
  const filialValor = filialEscolhida ?? filialAtual?.id ?? '';

  const filialMudou = Boolean(filialEditavel && filialAtual && filialValor !== '' && filialValor !== filialAtual.id);
  const pagamentoMudou = Boolean(podePagamento && cliente && (prazoAtual !== prazoInicial || !mesmasFormasPagamento(formasAtuais, formasIniciais)));
  const alterado = filialMudou || pagamentoMudou;
  const podeEditarNaJanela = Boolean(cliente && (podePagamento || filialEditavel));

  const salvar = useMutation({
    mutationFn: async () => {
      if (!cliente) throw new Error('Cliente não carregado.');
      let novoPrazo: number | null | undefined;
      let novasFormas: string[] | null | undefined;
      if (pagamentoMudou) {
        const p = prazoMedioDoCampo(prazoAtual);
        if (!p.ok) {
          setAba('pagamento');
          throw new Error(p.mensagem);
        }
        novoPrazo = p.valor;
        novasFormas = formasAtuais.length > 0 ? formasAtuais : null;
      }
      if (filialMudou) {
        await api(`/core/clientes/${id}/filial`, { method: 'PUT', body: ClienteFilialPutSchema.parse({ filial_id: filialValor }) });
      }
      if (pagamentoMudou) {
        const corpo = ClientePagamentoPutSchema.parse({ prazo_medio_max_dias: novoPrazo ?? null, formas_pagamento: novasFormas ?? null });
        await api(`/core/clientes/${id}/pagamento`, { method: 'PUT', body: corpo });
      }
      return {
        filialId: filialMudou ? filialValor : cliente.filial_id,
        prazoMedioMaxDias: pagamentoMudou ? (novoPrazo ?? null) : (cliente.prazo_medio_max_dias ?? null),
        formasPagamento: pagamentoMudou ? (novasFormas ?? []) : (cliente.formas_pagamento ?? []),
      };
    },
    onSuccess: async (salvo) => {
      setErroSalvar(null);
      qc.setQueryData<Cliente360>(['core', 'clientes', 'janela', escopo, id], (anterior) =>
        anterior
          ? {
              ...anterior,
              cliente: {
                ...anterior.cliente,
                filial_id: salvo.filialId,
                prazo_medio_max_dias: salvo.prazoMedioMaxDias,
                formas_pagamento: salvo.formasPagamento,
              },
            }
          : anterior,
      );
      setFilialEscolhida(null);
      setPrazo(null);
      setFormasEscolhidas(null);
      toast('success', 'Cadastro do cliente salvo.');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['core', 'clientes', 'janela', escopo, id] }),
        qc.invalidateQueries({ queryKey: ['core', 'cliente360', id] }),
        qc.invalidateQueries({ queryKey: ['core', 'clientes', 'cadastro', escopo] }),
      ]);
    },
    onError: (e) => setErroSalvar(errorMessage(e)),
  });

  const alternarForma = (codigo: string) => {
    setErroSalvar(null);
    setFormasEscolhidas((atual) => {
      const base = atual ?? formasIniciais;
      return base.includes(codigo) ? base.filter((c) => c !== codigo) : [...base, codigo];
    });
  };

  const resumoPagamento = cliente ? resumoPagamentoCliente(cliente.prazo_medio_max_dias ?? null, cliente.formas_pagamento ?? [], formasQ.data?.formas ?? null) : null;

  return (
    <JanelaCadastro<AbaClienteJanela>
      open
      titulo={podeEditarNaJanela ? 'Cadastro do cliente' : 'Consultar cliente'}
      subtitulo={cliente?.nome_fantasia || cliente?.razao_social}
      tamanho="grande"
      abas={
        detalhe.isSuccess
          ? {
              idBase: 'cliente-janela',
              rotulo: 'Seções do cliente',
              valor: aba,
              onChange: setAba,
              itens: [
                { id: 'resumo', rotulo: 'Resumo', testid: 'clientes.janela.aba.resumo' },
                { id: 'filial', rotulo: 'Filial', testid: 'clientes.janela.aba.filial' },
                { id: 'pagamento', rotulo: 'Pagamento', testid: 'clientes.janela.aba.pagamento' },
              ],
            }
          : undefined
      }
      somenteLeitura={!podeEditarNaJanela}
      alterado={alterado}
      salvando={salvar.isPending}
      salvarDesligado={!alterado}
      aoSalvar={() => {
        setErroSalvar(null);
        salvar.mutate();
      }}
      onClose={fechar}
      testId="clientes.integrado.janela"
    >
      {detalhe.isPending && <LoadingBlock label="Carregando o cliente…" />}
      {acessoRecusado && <Notice tone="warning">Cliente indisponível nesta carteira.</Notice>}
      {detalhe.isError && !acessoRecusado && <ErrorBlock message={errorMessage(detalhe.error)} onRetry={() => void detalhe.refetch()} />}
      {detalhe.isSuccess && cliente && (
        <>
          {erroSalvar && (
            <div className="mb-4">
              <Notice tone="danger">
                <span data-testid="clientes.janela.erro">{erroSalvar}</span>
              </Notice>
            </div>
          )}

          <PainelAba idBase="cliente-janela" id="resumo" ativo={aba === 'resumo'} className="flex flex-col gap-4">
            <CodigosDoCliente cliente={cliente} forma="linha" />
            <Panel title="Condições comerciais">
              <dl className="grid grid-cols-1 gap-4 text-[14px] sm:grid-cols-3" data-testid="clientes.janela.resumo">
                <div>
                  <dt className="text-[12px] font-semibold text-ink-2">Filial</dt>
                  <dd className="m-0 font-semibold text-ink" data-testid="clientes.janela.resumo.filial">
                    {filialAtual ? rotuloDaFilial(filialAtual) : 'Padrão da empresa'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] font-semibold text-ink-2">Prazo médio máximo</dt>
                  <dd className="m-0 font-semibold text-ink" data-testid="clientes.janela.resumo.prazo">
                    {resumoPagamento?.prazoTexto ?? 'Sem teto'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] font-semibold text-ink-2">Formas permitidas</dt>
                  <dd className="m-0 font-semibold text-ink" data-testid="clientes.janela.resumo.formas">
                    {resumoPagamento?.formasTexto ?? 'Todas'}
                  </dd>
                </div>
              </dl>
            </Panel>
            <EnderecosDoCadastro dados={detalhe.data} />
            <div className="flex flex-wrap gap-4">
              <Link className="font-semibold text-accent-ink underline" href={`/cliente?id=${id}`} data-testid="clientes.janela.ficha-completa">
                Abrir ficha completa
              </Link>
            </div>
          </PainelAba>

          <PainelAba idBase="cliente-janela" id="filial" ativo={aba === 'filial'} className="flex flex-col gap-4">
            <Panel title="Filial do cliente">
              {filiais.isPending ? (
                <LoadingBlock label="Carregando as filiais…" />
              ) : filiais.isError ? (
                <ErrorBlock message={errorMessage(filiais.error)} onRetry={() => void filiais.refetch()} />
              ) : !filialAtual ? (
                <p className="m-0 text-[14px] text-ink-2">Nenhuma filial cadastrada para esta empresa.</p>
              ) : (
                <div className="flex flex-col gap-2" data-testid="clientes.janela.filial">
                  <CamposFilialCliente
                    lista={listaFiliais}
                    atual={filialAtual}
                    valor={filialValor}
                    editavel={filialEditavel}
                    externalId={cliente.external_id}
                    pode={podeFilial}
                    onChange={(v) => {
                      setErroSalvar(null);
                      setFilialEscolhida(v);
                    }}
                    testIdPrefixo="clientes.janela.filial"
                  />
                </div>
              )}
            </Panel>
          </PainelAba>

          <PainelAba idBase="cliente-janela" id="pagamento" ativo={aba === 'pagamento'} className="flex flex-col gap-4">
            <Panel title="Pagamento permitido">
              <CamposPagamentoCliente
                prazo={prazoAtual}
                escolhidas={formasAtuais}
                formasDisponiveis={formasQ.data?.formas ?? null}
                pode={podePagamento}
                ocultarControlesSemPermissao
                onPrazo={(v) => {
                  setErroSalvar(null);
                  setPrazo(v);
                }}
                onAlternar={alternarForma}
                testIdPrefixo="clientes.janela.pagamento"
              />
            </Panel>
          </PainelAba>
        </>
      )}
    </JanelaCadastro>
  );
}

export function ClientesDaCarteira() {
  const sessao = useSession<{ id: string }>();
  // Cada sessão tem um espaço de cache opaco. A credencial não vai à chave nem ao log.
  const credencial = sessao.token;
  const escopo = useMemo(() => (credencial ? crypto.randomUUID() : null), [credencial]);
  if (!escopo) return <LoadingBlock label="Aguardando a sessão…" />;
  return <ListaDaSessao key={sessao.user?.id} escopo={escopo} />;
}

function ListaDaSessao({ escopo }: { escopo: string }) {
  const podePagamento = usePode('cliente.pagamento_editar');
  const podeFilial = usePode('cliente.filial_editar');
  const [texto, setTexto] = useState('');
  const [busca, setBusca] = useState('');
  const [id, setId] = useState<string | null>(null);
  const campoBusca = useRef<HTMLInputElement | null>(null);
  const origem = useRef<HTMLButtonElement | null>(null);
  const lista = useInfiniteQuery({
    queryKey: ['core', 'clientes', 'cadastro', escopo, busca],
    gcTime: 0,
    initialPageParam: '',
    queryFn: async ({ pageParam, signal }) =>
      ClienteListaRespostaSchema.parse(
        await api<unknown>('/core/clientes', {
          query: { q: busca, limite: 50, ...(pageParam ? { cursor: pageParam } : {}) },
          signal,
        }),
      ),
    getNextPageParam: (pagina) => pagina.proximo_cursor ?? undefined,
  });
  function fechar() {
    setId(null);
    requestAnimationFrame(() => (origem.current?.isConnected ? origem.current : campoBusca.current)?.focus());
  }
  const itens = lista.data?.pages.flatMap((pagina) => pagina.itens) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(evento) => {
          evento.preventDefault();
          setBusca(texto.trim());
        }}
      >
        <label className="grid gap-1">
          Buscar cliente
          <input ref={campoBusca} className={CLASSE_CAMPO} value={texto} onChange={(e) => setTexto(e.target.value)} />
        </label>
        <Button type="submit">Buscar</Button>
      </form>
      {lista.isPending && <LoadingBlock label="Carregando os clientes…" />}
      {lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
      {lista.isSuccess && itens.length === 0 && <p>Nenhum cliente encontrado na carteira.</p>}
      {lista.isSuccess && itens.length > 0 && (
        <TabelaDados<ClienteListaItem>
          rotulo="Clientes"
          testId="clientes.lista"
          linhas={itens}
          chave={(cliente) => cliente.id}
          colunas={[
            { id: 'nome', titulo: 'Cliente', celula: nome, texto: nome },
            { id: 'codigos', titulo: 'Identificação', celula: (cliente) => <CodigosDoCliente cliente={cliente} forma="empilhado" /> },
            { id: 'cidade', titulo: 'Cidade/UF', celula: municipio },
          ]}
          resumo={(cliente) => <CodigosDoCliente cliente={cliente} forma="linha" depois={municipio(cliente)} />}
          acaoPrincipal={(cliente) => ({
            id: 'abrir',
            rotulo: podePagamento || (podeFilial && podeEditarFilialDoCliente({ external_id: cliente.external_id })) ? 'Editar' : 'Ver',
            aoEscolher: () => {
              origem.current = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
              setId(cliente.id);
            },
          })}
        />
      )}
      {lista.hasNextPage && (
        <Button disabled={lista.isFetchingNextPage} onClick={() => void lista.fetchNextPage()}>
          Carregar mais
        </Button>
      )}
      {id && <JanelaDoCliente key={id} id={id} escopo={escopo} fechar={fechar} />}
    </div>
  );
}
