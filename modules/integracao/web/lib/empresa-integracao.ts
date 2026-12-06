import { z } from 'zod';
import {
  CompatCredencialGeradaResposta,
  CompatModoDesativadoResposta,
  CompatModoStatusResposta,
  ConexaoErpRestDesativadaResposta,
  ConexaoErpRestEntrada,
  ConexaoErpRestResposta,
  ConexaoErpRestRotacaoWebhookResposta,
  ConexaoErpRestRotacionarWebhookEntrada,
  ConexaoErpRestSalvarResposta,
  ConexaoErpRestTesteResultado,
  EmpresaModoAlterarEntrada,
  EmpresaModoResumo,
} from '../../contracts/api-rest';
import { Uuid } from '../../contracts/base';
import {
  ChaveCopiada,
  ChaveNovaConector,
  ConectorAtualizar,
  ConectorCriado,
  ConectorCriar,
  ConectorResumo,
  CopiarChaveEntrada,
  RotacionarChaveEntrada,
} from '../../contracts/bko';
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
const rotaModo = '/integracao/modo';
const rotaConexaoErp = '/integracao/conexao-erp';
const rotaCompat = '/integracao/compat';
export const CAMINHO_VIEWS_WINTHOR_SQL = '/api-proxy/v1/integracao/compat/views-winthor.sql';
const lista = z.object({ itens: ConectorResumo.array() });
const caminho = (id: string) => colecao + '/' + Uuid.parse(id);

type MetodoHttpIntegracao = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
type Chamar = (
  rota: string,
  opcoes?: { method?: MetodoHttpIntegracao; body?: unknown; signal?: AbortSignal },
) => Promise<unknown>;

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

  async function gerarChave(id: string, entrada?: RotacionarChaveEntrada) {
    const body = entrada ? RotacionarChaveEntrada.parse(entrada) : {};
    return ChaveNovaConector.parse(await chamar(caminho(id) + '/chave', { method: 'POST', body }));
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
    async reativar(
      id: string,
      entrada: Required<Pick<ConectorAtualizar, 'entidades' | 'recebe_pedidos'>> &
        Pick<RotacionarChaveEntrada, 'escopos' | 'nome'>,
    ) {
      const { entidades, recebe_pedidos, escopos, nome } = entrada;
      await atualizar(id, { entidades, recebe_pedidos, ativo: true });
      const opcoesChave: RotacionarChaveEntrada = {};
      if (escopos !== undefined) opcoesChave.escopos = escopos;
      if (nome !== undefined) opcoesChave.nome = nome;
      return gerarChave(id, Object.keys(opcoesChave).length > 0 ? opcoesChave : undefined);
    },
    async copiarChave(id: string, senha: string) {
      const body = CopiarChaveEntrada.parse({ senha });
      return ChaveCopiada.parse(await chamar(caminho(id) + '/chave/copia', { method: 'POST', body }));
    },
    async baixarConector() {
      return LinkDownloadConectorSchema.parse(await chamar('/integracao/conector/download', { method: 'POST', body: {} }));
    },
    // T-0227 Fase 4: gestão do modo de integração (`/v1/integracao/modo`, RN-INT-24, RN-INT-33)
    async lerModo(signal?: AbortSignal) {
      return EmpresaModoResumo.parse(await chamar(rotaModo, { signal }));
    },
    async alterarModo(entrada: z.input<typeof EmpresaModoAlterarEntrada>) {
      const body = EmpresaModoAlterarEntrada.parse(entrada);
      return EmpresaModoResumo.parse(await chamar(rotaModo, { method: 'PUT', body }));
    },
    // T-0227 Fase 4: gestão da conexão nativa ao Macuxi ERP (`/v1/integracao/conexao-erp*`, RN-INT-28..32)
    async lerConexaoErp(signal?: AbortSignal) {
      return ConexaoErpRestResposta.parse(await chamar(rotaConexaoErp, { signal }));
    },
    async salvarConexaoErp(entrada: z.input<typeof ConexaoErpRestEntrada>) {
      const body = ConexaoErpRestEntrada.parse(entrada);
      return ConexaoErpRestSalvarResposta.parse(await chamar(rotaConexaoErp, { method: 'PUT', body }));
    },
    async testarConexaoErp() {
      return ConexaoErpRestTesteResultado.parse(await chamar(rotaConexaoErp + '/testar', { method: 'POST', body: {} }));
    },
    async rotacionarWebhookErp(entrada?: z.input<typeof ConexaoErpRestRotacionarWebhookEntrada>) {
      const body = entrada ? ConexaoErpRestRotacionarWebhookEntrada.parse(entrada) : {};
      return ConexaoErpRestRotacaoWebhookResposta.parse(
        await chamar(rotaConexaoErp + '/rotacionar-webhook', { method: 'POST', body }),
      );
    },
    async desativarConexaoErp() {
      return ConexaoErpRestDesativadaResposta.parse(await chamar(rotaConexaoErp, { method: 'DELETE' }));
    },
    // Frente F (ADR 0092): gestão do Modo 3 — Compatibilidade Plug-and-Play (`/v1/integracao/compat/*`)
    async lerCompatStatus(signal?: AbortSignal) {
      return CompatModoStatusResposta.parse(await chamar(rotaCompat + '/status', { signal }));
    },
    async ativarCompat() {
      return CompatCredencialGeradaResposta.parse(await chamar(rotaCompat + '/ativar', { method: 'POST', body: {} }));
    },
    async rotacionarSenhaCompat() {
      return CompatCredencialGeradaResposta.parse(await chamar(rotaCompat + '/rotacionar-senha', { method: 'POST', body: {} }));
    },
    async desativarCompat() {
      return CompatModoDesativadoResposta.parse(await chamar(rotaCompat + '/desativar', { method: 'POST', body: {} }));
    },
  };
}
