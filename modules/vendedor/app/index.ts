import type { ComponentType } from 'react';
import { definirModuloShell } from '@macuxi/platform-sdk';
import { ENTIDADES_VENDEDOR } from '../contracts/entidades';
import { manifest } from '../manifest';
import type { AcaoPedidoEmNome } from '../contracts/extensoes';
import type { AcaoProduto, PropsFolhaAcaoProduto } from '@macuxi/catalogo/contracts';
import type { AcaoCliente, CardInicio } from '@macuxi/core/contracts';
import { CardsPedidosInicio } from './components/cards-inicio';
import { FolhaAdicionarAoOrcamento } from './components/folha-adicionar-ao-orcamento';
import { consultaPrecoPrazoPadraoAparelho } from './consulta-preco-prazo-padrao';
import { etapasVendedor } from './etapas';
import { adicionarAoPedidoEmCurso } from './lib/pedido-em-curso';
import { pendenciasRascunhosParaAtualizar } from './lib/rascunhos-para-atualizar';
import { irParaAdicionarAoOrcamento, irParaNovoPedido } from './rotas';
import AdicionarAoOrcamentoScreen from './screens/adicionar-ao-orcamento-screen';
import NewOrderScreen from './screens/new-order-screen';
import OrderDetailScreen from './screens/order-detail-screen';
import OrdersScreen from './screens/orders-screen';
import RascunhosScreen from './screens/rascunhos-screen';

export { mergeOrders, pedidosNaFila, upsertOrder } from './lib/pedidos';

/** RN-PRO-01: o promotor nunca vê página de pedido, mesmo que o Vendedor fique efetivo para ele (mesma lista do manifesto e de /alcadas). */
const PERFIS_PAGINAS = manifest.perfis;

/**
 * Telas do Vendedor no app Android (ADR 0003): aba Pedidos, detalhe do pedido e novo pedido (também editar/duplicar).
 * T-0029: o Campo (vendedor) e a Gestão (supervisor/gerente) usam as mesmas telas de lista e detalhe sobre o pull do sync;
 * novo pedido é do Campo e, em nome do vendedor (slot `pedido.criar_em_nome`, RN-VEN-35), da Gestão. Entidades de sync = as do contrato (pedido com push; item, evento e condições só pull).
 * As cargas REST da Fase M ficam como etapas só da demonstração (mock-api).
 */
export const moduloApp = definirModuloShell<ComponentType>({
  manifesto: manifest,
  paginas: [
    { id: 'pedidos', caminho: 'pedidos', titulo: 'Pedidos', navegacao: 'Pedidos', icone: 'clipboard', ordem: 40, perfis: PERFIS_PAGINAS, apps: ['campo', 'gestao'], componente: OrdersScreen },
    { id: 'pedido', caminho: 'pedido', titulo: 'Pedido', perfis: PERFIS_PAGINAS, apps: ['campo', 'gestao'], componente: OrderDetailScreen },
    { id: 'rascunhos', caminho: 'rascunhos', titulo: 'Rascunhos', acao: 'pedido.criar', perfis: PERFIS_PAGINAS, apps: ['campo', 'gestao'], componente: RascunhosScreen },
    { id: 'adicionar-ao-orcamento', caminho: 'adicionar-ao-orcamento', titulo: 'Adicionar ao orçamento', acao: 'pedido.criar', perfis: PERFIS_PAGINAS, apps: ['campo'], componente: AdicionarAoOrcamentoScreen },
    { id: 'novo-pedido', caminho: 'novo-pedido', titulo: 'Novo pedido', acao: 'pedido.criar', perfis: PERFIS_PAGINAS, apps: ['campo', 'gestao'], componente: NewOrderScreen },
  ],
  entidadesSync: ENTIDADES_VENDEDOR,
  etapasSync: etapasVendedor,
  consultas: [consultaPrecoPrazoPadraoAparelho],
  pendenciasParaAtualizar: pendenciasRascunhosParaAtualizar,
  extensoes: [
    // Ficha do cliente (slot do Core, B2). RN-PRO-01: `acao: 'pedido.criar'` esconde o item do promotor.
    // APP-UI-02: `origem: 'cliente'` preserva o retorno exato à ficha do cliente sem perder abas nem estado.
    {
      slot: 'cliente.acoes',
      id: 'novo-pedido',
      acao: 'pedido.criar',
      apps: ['campo'],
      payload: {
        rotulo: 'Novo pedido',
        testID: 'pedido-novo',
        icone: 'plus',
        destaque: true,
        abrir: (ctx) => irParaNovoPedido({ customerId: ctx.clienteId, visitId: ctx.visitaId ?? undefined, stopId: ctx.paradaId ?? undefined, origem: 'cliente' }),
      } satisfies AcaoCliente,
    },
    // T-0187 (RF-GES-05, RN-VEN-35): o supervisor e o gerente abrem o novo pedido pela ficha do cliente no Gestão; o vendedor sai do
    // campo "Em nome de" da aba Venda (padrão: o da carteira). Promotor nunca (regra 7, RN-PRO-01): a ação é só de supervisor e gerente.
    {
      slot: 'cliente.acoes',
      id: 'novo-pedido-em-nome',
      acao: 'pedido.criar_em_nome',
      apps: ['gestao'],
      payload: {
        rotulo: 'Novo pedido',
        testID: 'pedido-novo-em-nome',
        icone: 'plus',
        destaque: true,
        abrir: (ctx) => irParaNovoPedido({ customerId: ctx.clienteId, visitId: ctx.visitaId ?? undefined, stopId: ctx.paradaId ?? undefined, emNome: true, origem: 'cliente' }),
      } satisfies AcaoCliente,
    },
    // R-20261114-151000 / APP-UI-03: o Catálogo é só consulta e não cria nem edita pedido. A ação do Vendedor é "Adicionar ao orçamento":
    // abre `FolhaAdicionarAoOrcamento` diretamente sobre a grade ou ficha do Catálogo (mantendo `abrir` como fallback obrigatório).
    // O promotor não vê (acao pedido.criar, regra 7).
    {
      slot: 'produto.acoes',
      id: 'adicionar-ao-orcamento',
      acao: 'pedido.criar',
      apps: ['campo'],
      payload: {
        rotulo: 'Adicionar ao orçamento',
        testID: 'produto-adicionar-orcamento',
        icone: 'plus',
        onde: 'consulta',
        Folha: FolhaAdicionarAoOrcamento,
        abrir: (ctx) => irParaAdicionarAoOrcamento(ctx.produtoId, ctx.nomeProduto),
      } satisfies AcaoProduto<ComponentType<PropsFolhaAcaoProduto>>,
    },
    // R-20261124-110151 (RN-VEN-49): dentro do Catálogo aberto a partir do Novo pedido, o "+" grava o produto direto no rascunho do
    // aparelho (1 unidade, preço normal). Promotor nunca vê (acao pedido.criar).
    {
      slot: 'produto.acoes',
      id: 'adicionar-ao-pedido',
      acao: 'pedido.criar',
      apps: ['campo'],
      payload: {
        rotulo: 'Adicionar',
        testID: 'produto-adicionar-pedido',
        icone: 'plus',
        onde: 'pedido',
        abrir: (ctx) => adicionarAoPedidoEmCurso(ctx.pedidoEmCurso, ctx.produtoId),
      } satisfies AcaoProduto,
    },
    // T-0085 (RF-GES-05, RN-VEN-35): o Gestor abre o novo pedido pelo vendedor da equipe/área. Só supervisor e gerente
    // (`acao` do manifesto); o promotor nunca vê (regra 7). Vendedor logado não usa: o pedido dele é o do Campo.
    {
      slot: 'pedido.criar_em_nome',
      id: 'novo-pedido-em-nome',
      acao: 'pedido.criar_em_nome',
      apps: ['gestao'],
      payload: {
        rotulo: 'Fazer pedido em nome',
        abrir: (ctx) => irParaNovoPedido({ vendedorId: ctx.vendedor_id, autorId: ctx.autor_id, vendedorNome: ctx.vendedor_nome }),
      } satisfies AcaoPedidoEmNome,
    },
    // T-0076: cards Orçamentos e A faturar no Início do Campo. `acao: 'pedido.criar'` esconde o card do promotor (RN-PRO-01).
    {
      slot: 'inicio.cards',
      id: 'pedidos-resumo',
      acao: 'pedido.criar',
      apps: ['campo'],
      payload: { testID: 'inicio.cards-vendedor', componente: CardsPedidosInicio, ordem: 20 } satisfies CardInicio<ComponentType>,
    },
  ],
});
