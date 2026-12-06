'use client';

import { Suspense, useMemo, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { Abas, Button, LoadingBlock, MenuAcoes, PageHeader, PainelAba, RodapeFixo, type AcaoDoMenu } from '@macuxi/ui/web';
import { BotaoAtualizar } from '../botao-atualizar';
import { ClientesDaCarteira } from './clientes-da-carteira';
import { FarolConteudo } from '../farol/farol-page';
import { CHAVE_RECUSADOS, criarApiRecusados } from '../pre-cadastro/api';
import { JanelaPreCadastro } from '../pre-cadastro/janela-pre-cadastro';
import { PreCadastrosRecusados } from '../pre-cadastro/pre-cadastros-recusados';
import { ABA_PRE_CADASTROS, contadorDaAba, filtrosRecusadosDaUrl } from '../../lib/pre-cadastro';
import { janelaDaUrl, LIMPAR_JANELA } from '../../lib/pre-cadastro-janela';
import { useMe } from '../../lib/queries';

type AbaClientes = 'lista' | 'farol' | typeof ABA_PRE_CADASTROS;

/**
 * Cadastros › Clientes (v1.0.30; spec `bko-pre-cadastros-recusados.md` §1): abas Lista | Farol | Pré-cadastros recusados. A aba dos recusados
 * só existe com `cliente.pre_cadastro_recusados`; sem ela, `?aba=pre-cadastros` cai no Farol.
 * O número da aba é o dos pré-cadastros na situação Recusado.
 * T-0213 (padrão de cadastro do BKO): rodapé fixo com "+ Novo" (pré-cadastro pelo BKO, `cliente.pre_cadastrar`) e a janela do pré-cadastro
 * por `?novo=1` e `?editar=<id>`; o "Editar" fica na linha do recusado. Sem Duplicar (CPF/CNPJ único).
 */
function ClientesConteudo() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const podeRecusados = usePode('cliente.pre_cadastro_recusados');
  const api = useMemo(() => criarApiRecusados(), []);
  const qc = useQueryClient();
  const atualizandoRecusados = useIsFetching({ queryKey: CHAVE_RECUSADOS }) > 0;
  const fuso = useMe().data.tenant.timezone;
  const podeNovo = usePode('cliente.pre_cadastrar');
  const podeCorrigir = usePode('cliente.pre_cadastro_corrigir');
  const abaDaUrl = params.get('aba');
  const filtroFarol = ['mes', 'equipe', 'vendedor', 'cor', 'q'].some(chave => params.has(chave));
  let aba: AbaClientes = 'lista';
  if (abaDaUrl === 'farol' || (!abaDaUrl && filtroFarol)) aba = 'farol';
  if (abaDaUrl === ABA_PRE_CADASTROS) aba = podeRecusados ? ABA_PRE_CADASTROS : 'farol';
  const contador = useQuery({
    queryKey: [...CHAVE_RECUSADOS, 'contador'],
    queryFn: ({ signal }) => api.listar({ situacao: 'recusado', limite: 200 }, signal),
    enabled: podeRecusados,
  });

  const mudar = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const abas = (
    <Abas<AbaClientes>
      idBase="clientes"
      rotulo="Clientes"
      abas={[
        { id: 'lista', rotulo: 'Lista' },
        { id: 'farol', rotulo: 'Farol' },
        ...(podeRecusados ? [{ id: ABA_PRE_CADASTROS, rotulo: 'Pré-cadastros recusados', contador: contadorDaAba(contador.data), testid: 'core.pre_cadastros.aba' } as const] : []),
      ]}
      valor={aba}
      onChange={(a) => router.replace(a === 'lista' ? pathname : `${pathname}?aba=${a}`, { scroll: false })}
      testid="clientes.abas"
    />
  );

  // a correção lê o pré-cadastro (`cliente.pre_cadastro_recusados`) e reenvia (`cliente.pre_cadastro_corrigir`); a API revalida
  const janela = janelaDaUrl(params, { podeNovo, podeEditar: podeCorrigir && podeRecusados });
  const botaoAtualizarRecusados = (
    <BotaoAtualizar
      atualizando={atualizandoRecusados}
      aoAtualizar={() => qc.refetchQueries({ queryKey: CHAVE_RECUSADOS })}
      ariaLabel="Atualizar os pré-cadastros recusados"
      testId="clientes.atualizar"
    />
  );
  // aba Farol: o botão Atualizar e as demais ações (Parâmetros do farol, Exportar CSV) vêm do próprio Farol, que guarda a lista e a consulta
  const rodapeCom = (acoesDaPagina: AcaoDoMenu[], atualizar?: ReactNode) => {
    if (!podeNovo && !atualizar && acoesDaPagina.length === 0) return null;
    return (
      <RodapeFixo testId="clientes.rodape" rotulo="Ações de clientes">
        {podeNovo && (
          <Button variant="primary" onClick={() => mudar({ novo: '1', editar: null })} data-testid="clientes.novo" className="max-md:h-11">
            + Novo
          </Button>
        )}
        {atualizar}
        <MenuAcoes acoes={acoesDaPagina} variante="rodape" rotulo="Ações" testId="clientes.rodape.acoes" />
      </RodapeFixo>
    );
  };
  const janelaAberta = janela && <JanelaPreCadastro key={janela.tipo === 'editar' ? janela.id : 'novo'} modo={janela} api={api} fuso={fuso} aoFechar={() => mudar(LIMPAR_JANELA)} />;

  if (aba === 'lista') {
    return <>
      <div className="flex w-full flex-col gap-5">
        <PageHeader title="Clientes" />
        {abas}
        <PainelAba idBase="clientes" id="lista" ativo><ClientesDaCarteira /></PainelAba>
      </div>
      {rodapeCom([])}
      {janelaAberta}
    </>;
  }
  if (aba === 'farol') {
    return (
      <>
        <FarolConteudo abas={abas} rodape={rodapeCom} />
        {janelaAberta}
      </>
    );
  }
  return (
    <>
      <div className="flex w-full flex-col gap-5" data-testid="clientes.tela">
        <PageHeader title="Clientes" />
        {abas}
        <PainelAba idBase="clientes" id={ABA_PRE_CADASTROS} ativo>
          <PreCadastrosRecusados filtros={filtrosRecusadosDaUrl(params)} mudar={mudar} aoEditar={(id) => mudar({ editar: id, novo: null })} api={api} />
        </PainelAba>
      </div>
      {rodapeCom([], botaoAtualizarRecusados)}
      {janelaAberta}
    </>
  );
}

export function ClientesPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Carregando os clientes…" />}>
      <ClientesConteudo />
    </Suspense>
  );
}
