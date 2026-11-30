'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage } from '@macuxi/platform-sdk/web';
import { ErrorBlock, ListaCadastro, type ColunaDaTabela } from '@macuxi/ui/web';
import { ClienteListaRespostaSchema } from '../../../contracts';
import { clienteCasaBusca } from '../../../domain';
import { linhaSemVendedor, type LinhaSemVendedor } from '../../lib/carteira-cadastro';
import { rotuloDeClientes } from '../../lib/carteira-operacoes';
import { TransferirCarteiraJanela } from './transferir-carteira-janela';

interface Props {
  topo: React.ReactNode;
  filtro: React.ReactNode;
}

/**
 * Parâmetros › Carteira com o filtro "Sem vendedor" (T-0214, §6; RN-CORE-89): os clientes que a API devolve com `sem_vendedor`. Sem
 * "Retirar" (não há de quem retirar); a ação escrita é "Escolher vendedor", que abre "Transferir carteira" em Acrescentar com o cliente marcado.
 */
export function SemVendedorDaCarteira({ topo, filtro }: Props) {
  const pode = usePode('carteira.editar');
  const [busca, setBusca] = useState('');
  const [escolhendo, setEscolhendo] = useState<LinhaSemVendedor | null>(null);
  const lista = useQuery({
    queryKey: ['core', 'clientes-sem-vendedor'],
    queryFn: async () => ClienteListaRespostaSchema.parse(await api<unknown>('/core/clientes', { query: { sem_vendedor: 'true', limite: 500 } })).itens.map(linhaSemVendedor),
  });
  const itens = useMemo(() => lista.data ?? [], [lista.data]);
  const visiveis = useMemo(
    () => (busca.trim() ? itens.filter((c) => clienteCasaBusca(busca, { razao_social: c.razao_social, nome_fantasia: c.nome, external_id: c.external_id, codigo_fdv: c.codigo_fdv, documento: c.documento })) : itens),
    [itens, busca],
  );

  const colunas: ColunaDaTabela<LinhaSemVendedor>[] = [
    { id: 'cliente', titulo: 'Cliente', celula: (c) => c.nome, texto: (c) => c.nome },
    { id: 'cidade', titulo: 'Cidade', celula: (c) => c.cidade ?? '', texto: (c) => c.cidade ?? '', prioridade: 2 },
  ];

  return (
    <>
      <ListaCadastro<LinhaSemVendedor>
        testId="carteira.sem-vendedor"
        titulo="Carteira"
        subtitulo={lista.data ? <span data-testid="carteira.total">{rotuloDeClientes(itens.length)}</span> : undefined}
        topo={
          <>
            {topo}
            {lista.isError && <ErrorBlock message={errorMessage(lista.error)} onRetry={() => void lista.refetch()} />}
          </>
        }
        busca={{ rotulo: 'Buscar cliente', valor: busca, aoMudar: setBusca, testId: 'carteira.busca' }}
        filtros={filtro}
        carregando={lista.isPending}
        tabela={{
          rotulo: 'Clientes sem vendedor',
          colunas,
          linhas: visiveis,
          chave: (c) => c.id,
          testId: 'carteira.tabela',
          linhaTestId: (c) => `carteira.linha.${c.id}`,
          acaoPrincipal: (c) => (pode ? { id: 'escolher-vendedor', rotulo: 'Escolher vendedor', aoEscolher: () => setEscolhendo(c), testId: `carteira.escolher-vendedor.${c.id}` } : null),
        }}
        vazio="Nenhum cliente sem vendedor"
        vazioComFiltro="Nenhum cliente com essa busca."
        filtrado={busca.trim() !== ''}
      />
      {escolhendo && <TransferirCarteiraJanela origem={null} clientesIniciais={[escolhendo]} onClose={() => setEscolhendo(null)} />}
    </>
  );
}
