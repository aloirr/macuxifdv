'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { api, ApiRequestError, errorMessage, useSession } from '@macuxi/platform-sdk/web';
import { usePode } from '@macuxi/platform-sdk/react';
import { Button, CLASSE_CAMPO, ErrorBlock, JanelaCadastro, LoadingBlock, Notice, Panel, TabelaDados } from '@macuxi/ui/web';
import { Cliente360Schema, ClienteListaRespostaSchema, listarEnderecosDoCliente, resumoDoEndereco, type Cliente360, type ClienteListaResposta, type ClienteListaItem } from '../../../contracts';
import { podeEditarFilialDoCliente } from '../../../domain/filial';
import { CodigosDoCliente } from '../codigos-cliente';

const nome = (cliente: ClienteListaItem) => cliente.nome_fantasia || cliente.razao_social;
const municipio = (cliente: ClienteListaItem) => [cliente.cidade, cliente.uf].filter(Boolean).join(' / ');
const tipos = { principal: 'Principal', entrega: 'Entrega', cobranca: 'Cobrança' } as const;

function Localizacao({ latitude, longitude }: { latitude: string | number | null; longitude: string | number | null }) {
  if (latitude === null && longitude === null) return <p className="text-sm text-ink-2">Coordenadas não informadas.</p>;
  return <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
    <div><dt className="font-semibold">Latitude</dt><dd>{latitude ?? 'Não informada'}</dd></div>
    <div><dt className="font-semibold">Longitude</dt><dd>{longitude ?? 'Não informada'}</dd></div>
  </dl>;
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
  return <div className="flex flex-col gap-4">
    <Panel title="Endereço cadastral">
      <p>{principal || 'Endereço cadastral não informado.'}</p>
      <Localizacao latitude={cliente.latitude} longitude={cliente.longitude} />
    </Panel>
    <Panel title="Endereços vinculados">
      {cliente.external_id && <p className="mb-3 text-sm text-ink-2">Os endereços integrados são alterados no ERP.</p>}
      {linhas.length === 0 && <p>Nenhum endereço vinculado.</p>}
      <ul className="flex flex-col gap-4">
        {linhas.map(linha => <li key={linha.id} data-testid={`clientes.endereco.${linha.id}`}>
          <h3 className="font-semibold">{tituloEndereco(linha.tipo, linha.descricao, linha.padrao)}</h3>
          <p>{linha.resumo}</p>
          <Localizacao latitude={linha.latitude} longitude={linha.longitude} />
        </li>)}
      </ul>
    </Panel>
  </div>;
}

function JanelaDoCliente({ id, escopo, fechar }: { id: string; escopo: string; fechar: () => void }) {
  const qc = useQueryClient();
  const podePagamento = usePode('cliente.pagamento_editar');
  const podeFilial = usePode('cliente.filial_editar');
  const detalhe = useQuery({
    queryKey: ['core', 'clientes', 'janela', escopo, id],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => Cliente360Schema.parse(await api<unknown>(`/core/clientes/${id}`, { signal })),
  });
  const acessoRecusado = detalhe.error instanceof ApiRequestError && [403, 404].includes(detalhe.error.status);
  useEffect(() => {
    if (!acessoRecusado) return;
    const filtro = { queryKey: ['core', 'clientes', 'cadastro', escopo] };
    qc.setQueriesData<InfiniteData<ClienteListaResposta>>(filtro, anterior => anterior && ({
      ...anterior, pages: anterior.pages.map(pagina => ({ ...pagina, itens: pagina.itens.filter(c => c.id !== id) })),
    }));
    void qc.invalidateQueries(filtro);
  }, [acessoRecusado, escopo, id, qc]);
  const cliente = detalhe.isSuccess ? detalhe.data.cliente : undefined;
  const filialEditavel = cliente && podeFilial && podeEditarFilialDoCliente(cliente);
  return <JanelaCadastro open titulo={cliente && (podePagamento || filialEditavel) ? 'Cadastro do cliente' : 'Consultar cliente'} tamanho="grande" somenteLeitura aoSalvar={fechar} onClose={fechar}
    subtitulo={cliente?.nome_fantasia || cliente?.razao_social} testId="clientes.integrado.janela">
    {detalhe.isPending && <LoadingBlock label="Carregando o cliente…" />}
    {acessoRecusado && <Notice tone="warning">Cliente indisponível nesta carteira.</Notice>}
    {detalhe.isError && !acessoRecusado && <ErrorBlock message={errorMessage(detalhe.error)} onRetry={() => void detalhe.refetch()} />}
    {detalhe.isSuccess && <div className="flex flex-col gap-4">
      <CodigosDoCliente cliente={detalhe.data.cliente} forma="linha" />
      <EnderecosDoCadastro dados={detalhe.data} />
      <div className="flex flex-wrap gap-4">
        <Link className="font-semibold text-accent-ink underline" href={`/cliente?id=${id}`}>Abrir ficha completa</Link>
        {filialEditavel && <Link className="font-semibold text-accent-ink underline" href={`/cliente?id=${id}#filial-cliente`}>Editar filial</Link>}
        {podePagamento && <Link className="font-semibold text-accent-ink underline" href={`/cliente?id=${id}#pagamento-cliente`}>Editar pagamento</Link>}
      </div>
    </div>}
  </JanelaCadastro>;
}

export function ClientesDaCarteira() {
  const sessao = useSession<{ id: string }>();
  // Cada sessão tem um espaço de cache opaco. A credencial não vai à chave nem ao log.
  const credencial = sessao.token;
  const escopo = useMemo(() => credencial ? crypto.randomUUID() : null, [credencial]);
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
    queryFn: async ({ pageParam, signal }) => ClienteListaRespostaSchema.parse(await api<unknown>('/core/clientes', {
      query: { q: busca, limite: 50, ...(pageParam ? { cursor: pageParam } : {}) }, signal,
    })),
    getNextPageParam: pagina => pagina.proximo_cursor ?? undefined,
  });
  function fechar() {
    setId(null);
    requestAnimationFrame(() => (origem.current?.isConnected ? origem.current : campoBusca.current)?.focus());
  }
  const itens = lista.data?.pages.flatMap(pagina => pagina.itens) ?? [];
  return <div className="flex flex-col gap-4">
    <form className="flex flex-wrap items-end gap-2" onSubmit={evento => { evento.preventDefault(); setBusca(texto.trim()); }}>
      <label className="grid gap-1">Buscar cliente<input ref={campoBusca} className={CLASSE_CAMPO} value={texto} onChange={e => setTexto(e.target.value)} /></label>
      <Button type="submit">Buscar</Button>
    </form>
    {lista.isPending && <LoadingBlock label="Carregando os clientes…" />}
    {lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
    {lista.isSuccess && itens.length === 0 && <p>Nenhum cliente encontrado na carteira.</p>}
    {lista.isSuccess && itens.length > 0 && <TabelaDados<ClienteListaItem>
      rotulo="Clientes" testId="clientes.lista" linhas={itens} chave={cliente => cliente.id}
      colunas={[
        { id: 'nome', titulo: 'Cliente', celula: nome, texto: nome },
        { id: 'codigos', titulo: 'Identificação', celula: cliente => <CodigosDoCliente cliente={cliente} forma="empilhado" /> },
        { id: 'cidade', titulo: 'Cidade/UF', celula: municipio },
      ]}
      resumo={cliente => <CodigosDoCliente cliente={cliente} forma="linha" depois={municipio(cliente)} />}
      acaoPrincipal={cliente => ({ id: 'abrir', rotulo: podePagamento || (podeFilial && podeEditarFilialDoCliente({ external_id: cliente.external_id })) ? 'Editar' : 'Ver', aoEscolher: () => {
        origem.current = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
        setId(cliente.id);
      } })}
    />}
    {lista.hasNextPage && <Button disabled={lista.isFetchingNextPage} onClick={() => void lista.fetchNextPage()}>Carregar mais</Button>}
    {id && <JanelaDoCliente id={id} escopo={escopo} fechar={fechar} />}
  </div>;
}
