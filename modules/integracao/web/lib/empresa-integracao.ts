import { z } from 'zod';
import { Uuid } from '../../contracts/base';
import { ChaveCopiada, ChaveNovaConector, ConectorAtualizar, ConectorCriado, ConectorCriar, ConectorResumo, CopiarChaveEntrada } from '../../contracts/bko';
import { LinkDownloadConectorSchema } from '../../contracts/conector-download';

// O servidor aplica os padrões da criação. No transporte, omissão e valor explícito precisam continuar distintos.
const corpoDaCriacao = ConectorCriar.partial({
  tipo: true,
  recebe_pedidos: true,
  aceita_cancelamento: true,
  entidades: true,
  ips_permitidos: true,
});

const colecao = '/integracao/conectores';
const lista = z.object({ itens: ConectorResumo.array() });
const caminho = (id: string) => colecao + '/' + Uuid.parse(id);

type Chamar = (rota: string, opcoes?: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; signal?: AbortSignal }) => Promise<unknown>;

/** As rotas usam a empresa da sessão autenticada. A interface não recebe tenant nem seletor de plataforma. */
export function servicoIntegracaoDaEmpresa(transportar: Chamar, mesmaSessao: () => boolean = () => true) {
  function conferirSessao() {
    if (!mesmaSessao()) throw new Error('A sessão da empresa mudou.');
  }

  async function chamar(rota: string, opcoes?: Parameters<Chamar>[1]) {
    conferirSessao();
    const resposta = await transportar(rota, opcoes);
    conferirSessao();
    return resposta;
  }

  async function atualizar(id: string, entrada: ConectorAtualizar) {
    return ConectorResumo.parse(await chamar(caminho(id), { method: 'PATCH', body: ConectorAtualizar.parse(entrada) }));
  }

  async function gerarChave(id: string) {
    return ChaveNovaConector.parse(await chamar(caminho(id) + '/chave', { method: 'POST', body: {} }));
  }


  return {
    async listar(signal?: AbortSignal) {
      return lista.parse(await chamar(colecao, { signal })).itens;
    },
    async criar(entrada: z.input<typeof ConectorCriar>) {
      return ConectorCriado.parse(await chamar(colecao, { method: 'POST', body: corpoDaCriacao.parse(entrada) }));
    },
    atualizar,
    gerarChave,
    async reativar(id: string, bases: Required<Pick<ConectorAtualizar, 'entidades' | 'recebe_pedidos'>>) {
      await atualizar(id, { ...bases, ativo: true });
      return gerarChave(id);
    },
    async copiarChave(id: string, senha: string) {
      const body = CopiarChaveEntrada.parse({ senha });
      return ChaveCopiada.parse(await chamar(caminho(id) + '/chave/copia', { method: 'POST', body }));
    },
    async baixarConector() {
      return LinkDownloadConectorSchema.parse(await chamar('/integracao/conector/download', { method: 'POST', body: {} }));
    },
  };
}
