/**
 * Novo pedido de distribuidora (T-0061/T-0071/T-0089/T-0136/T-0137), em 4 abas: Venda, Itens, Entrega e Resumo. O Resumo é completo
 * (só leitura, desconto do pedido numa linha) e traz só Salvar e Cancelar (`botoesDoSalvarNovo`, RN-VEN-38): o Salvar grava direto
 * ou abre a folha Orçamento / Pedido; o Pedido fica salvo, sem enviar (o envio é da aba Pedidos, RN-VEN-48). Na edição, `botoesDaEdicao`.
 * Preço da tabela do cliente, medidas (UN/CX), endereços e transportadoras vêm das linhas locais (funciona sem sinal).
 * Preço, desconto e acréscimo por item e por pedido, desconto efetivo e alçada: domain de preço (`lib/novo-pedido`), a mesma
 * regra que a API revalida. Frete CIF/FOB sem valor (RN-VEN-16); endereço de entrega do cadastro (RN-VEN-17).
 * Modo edição (`editId`): "Editar pedido 10xxx", mesmo cliente; rascunho em `edit:<id>` (preenchido pelo detalhe).
 * Duplicar chega aqui como novo pedido com o rascunho do cliente já preenchido; o pedido salvo e a cópia dele abrem pela chave própria (`rascunhoId`, RN-VEN-48).
 */
import { leituraDosCodigos, SEPARADOR_CODIGOS } from '@macuxi/ui/mobile/puro';
import { ROTULO_BUSCA_CLIENTE } from '@macuxi/core/contracts';
import { documentoDoCliente, subtituloDoPedido } from '../lib/detalhe-pedido';
import { localIsoDate } from '@macuxi/comum/fuso';
import { useAmbiente, useExtensoes, useMotorSync, usePode, useVisaoShell } from '@macuxi/platform-sdk/react';
import type { EquipeEmNome, MembroEquipeEmNome } from '../../contracts/extensoes';
import { Abas, ALVO_TOQUE, AvisoRodape, CABECALHO, CabecalhoTela, Dialogo, Badge, Banner, BARRA_DE_ACOES, Botao, BotaoFiltro, Card, CampoBusca, colors, EstadoVazio, EtiquetaFiltro, fonte, FolhaVeiculo, Icon, LinhaEtiquetas, Loading, Pressionavel, radius, Screen, shadow, Strong, TrechosDosCodigos, type as t, useAvisoRodape } from '@macuxi/ui/mobile';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { OrderDetail } from '../../contracts';
import { botoesDaEdicao, botoesDoSalvarNovo, PERGUNTA_DA_ALCADA, perguntaDaAlcada, type QualSalvar } from '../../domain/botoes-resumo';
import { aplicacaoMaxOrcamento, aplicacaoNoOrcamentoPadrao } from '../../domain/aplicacao';
import { aplicarGeralNasLinhas, completarComGeral, linhasComOutroAjuste, linhasDiferentesDoGeral, type AjusteGeral } from '../../domain/desconto-geral';
import { podeEnviarPedido } from '../../domain/quantidade';
import { codigoExatoPrimeiro, paginaDaBusca, resolverBusca } from '../../domain/busca-seletor';
import { equipeEmNomeDosMembros, opcoesEmNome, rotuloVoltarNovoPedido, vendedorPadraoEmNome } from '../../domain/pedido-em-nome';
import { modalidadePadraoDosParametros, percentualAjusteParaBp } from '../../domain/preco-pedido';
import { AcimaDoTeclado, useCampoAcimaDoTeclado } from '../components/acima-do-teclado';
import { AbaEntrega, AbaResumo, AbaVenda, BotoesDoResumoView, CampoEmNomeDe, CardPagamento, FimDaAbaItens, linhasDoLeveMais, useEstilosDasAcoesDoPedido } from '../components/novo-pedido-abas';
import { financeiroParaAprovacao, type ModeloDoCredito } from '../lib/credito-cliente';
import { disponivelParaAlerta } from '../../domain/credito-pedido';
import { efeitosDosParametrosDoPedido, nivelComAprovacoes } from '../../domain/aprovacao';
import { tituloVencidoDias } from '../../domain/pagamento';
import { itensLeveMais, linhasNaFaixa } from '../lib/leve-mais';
import { rascunhoComPagamentoPadrao, rascunhoMantendoPrecoFinal, situacaoDoPagamento } from '../lib/pagamento-pedido';
import { enderecoDoRascunho } from '../lib/endereco-pedido';
import { condicaoPadraoDoPedido } from '../lib/pull';
import { calcularPedido, enderecosDoCliente, lerChaveDaLinha, situacaoDoFrete, politicaParaAutor, textoDoEndereco, type Ajuste, type CalculoPedido } from '../lib/novo-pedido';
import { abaAnteriorDoPedido, abaInicialDoRascunho, AVISO_ORCAMENTO_SALVO, AVISO_PEDIDO_SALVO, abasDoPedido, avisoSalvoNoAparelho, avisoSugestaoAdicionada, confirmacaoDoEnvio, nomeDaSugestao, proximaAbaDoPedido, type AbaNovoPedido } from '../lib/textos-pedido';
import { unidadesDoProduto } from '../lib/novo-pedido';
import { MENSAGEM_ERRO_BUSCA, type ItemBuscaCatalogo } from '../lib/busca-catalogo';
import { alertasDoNovoPedido, alertasNaAba, idDaAba, itensSemEstoque, pendenciasDasAbasTentadas, primeiraAbaComFalta } from '../lib/alertas-novo-pedido';
import { vencidosComEfeito } from '../../domain/alertas-pedido';
import { AreaAlertas } from '../components/area-alertas';
import { MostrarMais, ResultadosDaBusca, SemResultadoDaBusca, VisorDeFoto } from '../components/busca-itens';
import { DescontoGeral } from '../components/desconto-geral';
import { hrefCatalogoNoPedido, leituraDaEtiquetaVeiculo, leituraDoBotaoVeiculo, NAVEGACAO_VEICULO, textoDaBuscaComVeiculo, TEXTOS_VEICULO } from '@macuxi/catalogo/contracts';
import { chaveDoVeiculo, escopoDoCliente, modoDaListaDoPedido, type VeiculoDoPedido } from '../lib/veiculo-pedido';
import { FolhaDoItem } from '../components/folha-do-item';
import { AVISO_ITEM_REMOVIDO, aplicarItemNoRascunho } from '../lib/item-popup';
import { nomesDosVendedores, rotuloAcessivelDaOpcao, seletorEmNome, subtituloDoSeletor, vazioDoSeletor, vendedoresPorCliente, type OpcaoDoSeletor } from '../lib/seletor-em-nome';
import { filterCustomers, PAYMENT_TERMS, searchProducts } from '../lib/catalog';
import { errorMessage } from '../lib/erros';
import { statusBadge } from '../lib/order-status';
import { congeladosDoRascunho, draftKeyFor, ligarRascunho, rascunhoVazio, type Rascunho as Draft } from '../lib/pedidos';
import { hrefFichaDoCliente, hrefPedido, hrefPedidos, irParaPedidos, type OrigemNovoPedido } from '../rotas';
import { adicionarSugestao, aplicarTrocaDeEmbalagem, SUGESTOES_VAZIAS, type SugestoesDaTela } from '../lib/sugestoes-pedido';
import { pendenciasDePreenchimento, type AbaDoPedido } from '../../domain/pendencias-preenchimento';
import { destinoDoSalvarDaSaida, opcoesDaSaida, pedidoAlterado } from '../../domain/sair-do-pedido';
import { avaliarGatilhoCifFilial } from '../../domain/cif-filial';
import { simularImpostosPedidoLocal } from '../../domain/impostos';
import { aplicarItensRepetidosNoRascunho, trocarProdutoPorSimilarNoRascunho, type DadosPrevisaoChegada, type ItemRepeticaoEntrada, type SimilarCandidato } from '../../domain/similares-previsao';
import { FolhaSaidaDoPedido } from '../components/saida-do-pedido';
import { FolhaDeOpcoes } from '../components/folha-de-opcoes';
import { useBloquearSaida } from '../lib/bloquear-saida';
import { StatusIaUsuarioRespostaSchema, SugerirItensIaRespostaSchema, type StatusIaUsuarioResposta } from '@macuxi/platform-sdk';
import type { AlertaDoPedido } from '../../domain/alertas-pedido';
import {
  avisoOfflineAssistenteIa,
  linhasLocaisParaItensAtuaisIa,
  mesclarItensSugeridosNoRascunho,
  podeExibirBotaoOrcamentoIa,
  textoAvisoSugestaoIa,
  valoresDaSugestaoConferem,
} from '../../domain/assistente-ia';
import { BotaoIaEstrelas } from '../components/icone-ia-estrelas';
import { deixarAvisoPendente, pegarAvisoPendente } from '../lib/aviso-pendente';
import { deixarArmazenamentoDoPedido } from '../lib/pedido-em-curso';
import { aplicarValorPendente } from '../lib/valor-pendente';
import { useVendedor } from '../state/use-vendedor';

/** Parâmetros do editor completo de 4 abas (Novo pedido, Editar ou Duplicar). */
export interface ParamsEditorPedido {
  customerId: string;
  editId?: string | null;
  rascunhoId?: string | null;
  visitId?: string | null;
  stopId?: string | null;
  vendedorEmNomeId?: string | null;
  vendedorEmNomeNome?: string | null;
  emNomeLivre?: boolean;
  repetirItens?: string | null;
  origem?: OrigemNovoPedido | null;
}

/** Resultado retornado à tela de origem ao concluir o editor em camada modal (APP-UI-02). */
export interface ResultadoConclusaoEditor {
  aviso?: string;
  transformar?: boolean;
  pedidoId?: string;
}

export interface PropsFolhaEditorPedido extends ParamsEditorPedido {
  visivel: boolean;
  onFechar: () => void;
  onConcluir?: (resultado: ResultadoConclusaoEditor) => void;
}

/** Chaves das linhas com quantidade (as que recebem o Desc./Acrésc. geral). */
function chavesDasLinhas(lines: Record<string, number>): string[] {
  return Object.keys(lines).filter((k) => (lines[k] ?? 0) > 0);
}

/**
 * APP-UI-02: superfície modal quase tela cheia sobre a tela de origem (`OrdersScreen` ou `OrderDetailScreen`),
 * SEM `<Modal>` externo aninhado para evitar empilhamento de `<Modal>` dentro de `<Modal>` no Android
 * (preservando `FolhaDoItem`, `FolhaVeiculo`, `VisorDeFoto`, `Dialogo`, `FolhaSaidaDoPedido`, `FolhaDeOpcoes`,
 * `ListaSuspensa`, `DescontoGeral`, `FolhaEnderecos`/`FormularioEndereco` e `CampoTransportadora`).
 */
export function FolhaEditorPedido({
  visivel,
  customerId,
  editId = null,
  rascunhoId = null,
  visitId = null,
  stopId = null,
  vendedorEmNomeId = null,
  vendedorEmNomeNome = null,
  emNomeLivre = false,
  repetirItens = null,
  origem = null,
  onFechar,
  onConcluir,
}: PropsFolhaEditorPedido) {
  const { carregado, dados } = useVendedor();
  const insets = useSafeAreaInsets();
  if (!visivel) return null;

  const semDados = carregado && ((!dados.me && !vendedorEmNomeId && !emNomeLivre) || !dados.politica);

  return (
    <View
      testID="folha-editor-pedido"
      accessibilityViewIsModal
      style={[styles.camadaModal, { paddingTop: Math.max(insets.top + 8, 24) }]}
    >
      <View style={styles.superficieModal}>
        <View style={styles.alcaModal} />
        {!carregado ? (
          <Loading />
        ) : semDados ? (
          <View style={styles.avisoModal}>
            <EstadoVazio
              titulo="Faltam dados no aparelho"
              texto="Abra a tela Sincronizar, com sinal, e tente de novo."
              acao={{ rotulo: 'Fechar', onPress: onFechar, testID: 'order-editor-fechar-sem-dados' }}
            />
          </View>
        ) : (
          <OrderEditor
            key={`modal:${customerId}:${editId ?? ''}:${rascunhoId ?? ''}:${vendedorEmNomeId ?? ''}:${emNomeLivre ? 'livre' : ''}`}
            customerId={customerId}
            editId={editId}
            rascunhoId={editId ? null : rascunhoId}
            visitId={visitId}
            stopId={stopId}
            vendedorEmNomeId={editId ? null : vendedorEmNomeId}
            vendedorEmNomeNome={editId ? null : vendedorEmNomeNome}
            emNomeLivre={Boolean(emNomeLivre && !vendedorEmNomeId && !editId)}
            repetirItens={editId ? null : repetirItens}
            modo="modal"
            origem={origem}
            onFechar={onFechar}
            onConcluir={onConcluir}
          />
        )}
      </View>
    </View>
  );
}

/** Fallback da rota `/m/novo-pedido` (links diretos, ficha do cliente, retomada de rascunhos e pedido em nome). */
export default function NewOrderScreen() {
  const { customerId, editId, rascunhoId, visitId, stopId, vendedorId, vendedorNome, emNome, repetirItens, origem } = useLocalSearchParams<{ customerId?: string; editId?: string; rascunhoId?: string; visitId?: string; stopId?: string; vendedorId?: string; vendedorNome?: string; emNome?: string; repetirItens?: string; origem?: OrigemNovoPedido }>();
  // T-0187: aberto pela ficha do cliente no Gestão (`emNome=1`): o vendedor sai do campo "Em nome de" da aba Venda
  const emNomeLivre = emNome === '1' && !vendedorId && !editId;
  const { carregado, dados } = useVendedor();
  if (!carregado) return <Loading />;
  // RN-VEN-35: o gestor faz o pedido pelo vendedor e não tem carteira de vendedor (`me`) no aparelho
  if ((!dados.me && !vendedorId && !emNomeLivre) || !dados.politica) return <AvisoDaTela titulo="Faltam dados no aparelho" texto="Abra a tela Sincronizar, com sinal, e tente de novo." />;
  if (!customerId) return <CustomerPicker />;
  return <OrderEditor key={`${customerId}:${editId ?? ''}:${rascunhoId ?? ''}:${vendedorId ?? ''}:${emNomeLivre ? 'livre' : ''}`} customerId={customerId} editId={editId || null} rascunhoId={editId ? null : rascunhoId || null} visitId={visitId || null} stopId={stopId || null} vendedorEmNomeId={editId ? null : vendedorId || null} vendedorEmNomeNome={editId ? null : vendedorNome || null} emNomeLivre={emNomeLivre} repetirItens={editId ? null : repetirItens || null} modo="pagina" origem={origem || null} />;
}

/** Mensagem dentro de Screen (área segura) e com caminho de volta para Pedidos. */

function AvisoDaTela({ titulo, texto, acao }: { titulo: string; texto?: string; acao?: { rotulo: string; onPress: () => void } }) {
  const { vendedorId } = useLocalSearchParams<{ vendedorId?: string }>();
  return (
    <Screen testID="new-order-aviso" cabecalho={{ titulo: 'Novo pedido', voltar: { label: rotuloVoltarNovoPedido(vendedorId), fallback: hrefPedidos() } }}>
      <EstadoVazio titulo={titulo} texto={texto} acao={acao} />
    </Screen>
  );
}

// ---------------------------------------------------------------------------

function CustomerPicker() {
  const { dados, carteiras, pedidos, tz } = useVendedor();
  const { vendedorId, vendedorNome } = useLocalSearchParams<{ vendedorId?: string; vendedorNome?: string }>();
  const [q, setQ] = useState('');
  // RN-VEN-35 (T-0101): pedido em nome mostra a carteira do vendedor dono; o Campo (sem vendedorId) segue como antes
  const emNome = useMemo(() => {
    if (!vendedorId) return null;
    const nomes = nomesDosVendedores(pedidos, { id: vendedorId, nome: vendedorNome });
    return seletorEmNome({ clientes: dados.clientes, carteiras, vendedorId, nomes, busca: q, agora: new Date(), tz });
  }, [vendedorId, vendedorNome, pedidos, dados.clientes, carteiras, q, tz]);
  const opcoes: OpcaoDoSeletor[] = useMemo(
    () => emNome?.opcoes ?? filterCustomers(dados.clientes, q, []).slice(0, 60).map((cliente) => ({ cliente, selecionavel: true, nota: null })),
    [emNome, dados.clientes, q],
  );
  return (
    <Screen gap={12} cabecalho={{ titulo: 'Novo pedido', subtitulo: 'Para qual cliente?', voltar: { label: rotuloVoltarNovoPedido(vendedorId), fallback: hrefPedidos() } }}>
      {emNome ? (
        <Text style={t.small} testID="picker-carteira">
          {subtituloDoSeletor(emNome.nomeDoDono)}
        </Text>
      ) : null}
      <CampoBusca valor={q} onChange={setQ} onLimpar={() => setQ('')} rotuloLimpar="Limpar a busca" placeholder={ROTULO_BUSCA_CLIENTE} rotuloAcessivel="Buscar cliente" testID="picker-search" />
      {opcoes.length === 0 ? (
        <EstadoVazio titulo="Nenhum cliente" texto={vazioDoSeletor(q.trim() !== '')} />
      ) : (
        <Card>
          {opcoes.map((o, i) => {
            const c = o.cliente;
            const ultima = i === opcoes.length - 1;
            return (
              <Pressable
                key={c.id}
                testID={`pick-${c.trade_name}`}
                accessibilityRole="button"
                accessibilityLabel={rotuloAcessivelDaOpcao(o)}
                accessibilityState={o.selecionavel ? undefined : { disabled: true }}
                disabled={!o.selecionavel}
                onPress={() => router.setParams({ customerId: c.id })}
                style={({ pressed }) => [styles.pickRow, !ultima && styles.divider, pressed && o.selecionavel && { backgroundColor: colors.ground }]}>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={o.selecionavel ? t.bodyStrong : [t.bodyStrong, { color: colors.ink2 }]} numberOfLines={1}>
                    {c.trade_name}
                  </Text>
                  <Text style={t.small}>{[c.city, c.district].filter(Boolean).join(' · ')}</Text>
                  {o.nota ? (
                    <Text style={t.small} testID={`pick-outra-${c.trade_name}`}>
                      {o.nota}
                    </Text>
                  ) : null}
                </View>
                {o.selecionavel ? <Icon name="chevron" size={16} color={colors.ink3} /> : null}
              </Pressable>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------------------

type Sent = { kind: 'sent'; order: OrderDetail; snapshot: Snapshot } | { kind: 'queued'; snapshot: Snapshot };
interface Snapshot {
  calculo: CalculoPedido;
  nomes: Array<[string, string]>;
  payment_terms: string;
  /** rascunho no momento do envio (o do aparelho é apagado depois de enviar): frete e endereço do resumo */
  rascunho: Draft;
}

/** Sem contribuição no slot `pedido.equipe_em_nome`: lista vazia (referência estável). */
const SEM_MEMBROS: MembroEquipeEmNome[] = [];
function usarSemMembros(): MembroEquipeEmNome[] {
  return SEM_MEMBROS;
}

function OrderEditor({
  customerId,
  editId,
  rascunhoId,
  visitId,
  stopId,
  vendedorEmNomeId: vendedorEmNomeIdDaRota,
  vendedorEmNomeNome: vendedorEmNomeNomeDaRota,
  emNomeLivre,
  repetirItens,
  modo = 'pagina',
  origem = null,
  onFechar,
  onConcluir,
}: {
  customerId: string;
  editId: string | null;
  rascunhoId: string | null;
  visitId: string | null;
  stopId: string | null;
  vendedorEmNomeId: string | null;
  vendedorEmNomeNome: string | null;
  emNomeLivre: boolean;
  repetirItens: string | null;
  modo?: 'pagina' | 'modal';
  origem?: OrigemNovoPedido | null;
  onFechar?: () => void;
  onConcluir?: (resultado: ResultadoConclusaoEditor) => void;
}) {
  const modoModal = modo === 'modal';
  const barra = useEstilosDasAcoesDoPedido();
  const insets = useSafeAreaInsets();
  const app = useVendedor();
  const avisoRodape = useAvisoRodape();
  const [chaveDaRemocao, setChaveDaRemocao] = useState(0);
  const podeEditar = usePode('pedido.editar');
  const { dados, tz, offline, garantirProdutos: ensureProducts, enviarPedido: submitOrder, salvarEdicao: saveOrderEdit, condicoesDe, v1, formas, prazos, limitesDe, creditoDoCliente } = app;
  // RN-VEN-39/48: o Novo pedido do cliente é um rascunho por cliente; o pedido salvo e a cópia têm chave própria (`rascunhoId`). Ao salvar, a chave passa
  // a ser a própria (`chaveSalva`) e a do cliente fica livre. Estável durante a tela: `pedidoEmCurso`, o "+" do Catálogo grava direto nele.
  const [chaveSalva, setChaveSalva] = useState<string | null>(null);
  const draftKey = chaveSalva ?? draftKeyFor(customerId, editId, rascunhoId);
  const updateDraft = (_customerId: string, fn: (d: Draft) => Draft) => void app.atualizarRascunho(draftKey, customerId, fn);
  // R-20261124-110151 (RN-VEN-49): "Catálogo" na aba Itens só no Campo, com a ação de consulta e a licença do Catálogo (promotor nunca chega aqui)
  const visao = useVisaoShell();
  const { motor } = useMotorSync();
  const podeConsultarProduto = usePode('produto.consultar');
  const catalogoNoPedido = visao.app === 'campo' && podeConsultarProduto && visao.modulosAtivos.includes('catalogo') && Boolean(motor);
  /** Grava o pedido (e a aba Itens) no aparelho antes de abrir o Catálogo. */
  const abrirCatalogo = async () => {
    if (!motor) return;
    aplicarValorPendente();
    await app.atualizarRascunho(draftKey, customerId, (d) => ({ ...d, aba: 'itens' }), { manterAlteracao: Boolean(dados.rascunhos[draftKey]) });
    deixarArmazenamentoDoPedido(motor.armazenamentoDoModulo('vendedor'), { pedidoEmCurso: draftKey, clienteId: customerId, chaveTabela: tableKey });
    router.push(hrefCatalogoNoPedido({ clienteId: customerId, pedidoEmCurso: draftKey }) as never);
  };
  /** pedido em edição (servidor ou fila do aparelho) */
  const editTarget = editId ? (app.pedidos.find((o) => o.id === editId) ?? null) : null;
  const editingServer = Boolean(editTarget && !editTarget.local);
  const condicoes = condicoesDe(customerId);
  const customer = dados.clientes.find((c) => c.id === customerId) ?? null;
  const tableKey = customer ? app.chaveDaTabela(customer) : '';
  const catalogBase = useMemo(() => customer ? app.tabelaDe(customer) : [], [customer, app.tabelaDe, dados.produtos, tableKey, app.sincronizadoEm]);
  // T-0084 §12 (RN-VEN-19): a aplicação vem só dos itens visíveis e do rascunho (cache em memória), não da tabela inteira
  const [textos, setTextos] = useState<ReadonlyMap<string, string>>(new Map());
  const catalog = useMemo(() => (textos.size === 0 ? catalogBase : catalogBase.map((p) => (textos.has(p.id) ? { ...p, applications: textos.get(p.id)! } : p))), [catalogBase, textos]);
  const [query, setQuery] = useState('');
  /** T-0148: popup do item (produto aberto) */
  const [popupId, setPopupId] = useState<string | null>(null);
  /** T-0165: o último Desc./Acrésc. geral aplicado; o item que entra depois leva o mesmo. Não é gravado no pedido (o ajuste vale em cada item). */
  const [geralAplicado, setGeralAplicado] = useState<AjusteGeral | null>(null);
  /** T-0084 C9: resposta da busca do Catálogo para esta consulta; `null` = indisponível, vale a busca local (reserva) */
  const [erroBusca, setErroBusca] = useState(false);
  const [buscaCatalogo, setBuscaCatalogo] = useState<{ q: string; chaveVeiculo: string; itens: ItemBuscaCatalogo[]; sugestao: string | null } | null>(null);
  // RN-CAT-22: o veículo é só filtro da tela; não entra no rascunho, no pedido, no PDF nem no ERP (P5) e não gera alerta (RN-VEN-42)
  const [veiculo, setVeiculo] = useState<VeiculoDoPedido | null>(null);
  const [veiculoDisponivel, setVeiculoDisponivel] = useState(false);
  const [folhaVeiculoAberta, setFolhaVeiculoAberta] = useState(false);
  const [fotoAberta, setFotoAberta] = useState<string | null>(null);
  /** T-0167: páginas de 20 já à vista; volta a 1 a cada nova busca */
  const [paginasBusca, setPaginasBusca] = useState(1);
  const [sent, setSent] = useState<Sent | null>(null);
  const [acaoEmCurso, setAcaoEmCurso] = useState<'salvar' | 'converter' | null>(null);
  const aguardandoEdicao = Boolean(editId && acaoEmCurso);
  const [error, setError] = useState<string | null>(null);
  const draft: Draft = dados.rascunhos[draftKey] ?? rascunhoVazio(customerId);
  const editandoTipo = editId ? (editTarget?.tipo === 'orcamento' || draft.tipo === 'orcamento' ? 'orcamento' : 'pedido') : null;
  const docEdicao = editandoTipo === 'orcamento' ? 'orçamento' : 'pedido';

  // pedido aberto pela ficha do cliente: liga o rascunho à visita e à parada da rota
  useEffect(() => {
    if (!editId && (visitId || stopId)) updateDraft(customerId, (d) => ligarRascunho(d, visitId, stopId));
  }, [visitId, stopId, editId, customerId]);

  // T-0187 (RN-VEN-35, P3 A): com `emNomeLivre` o dono é o do campo "Em nome de" (guardado no rascunho); senão vem da rota
  const vendedorEmNomeId = emNomeLivre ? (draft.vendedor_em_nome_id ?? null) : vendedorEmNomeIdDaRota;
  const vendedorEmNomeNome = emNomeLivre ? (draft.vendedor_em_nome_nome ?? null) : vendedorEmNomeNomeDaRota;
  const hoje = localIsoDate(new Date(), tz);
  const porClienteVigente = useMemo(() => vendedoresPorCliente(app.carteiras, hoje), [app.carteiras, hoje]);
  const ambiente = useAmbiente();
  // RN-CORE-04, RN-PRO-01: a lista "Em nome de" vem do slot `pedido.equipe_em_nome` (o Gestão contribui, lendo o aparelho);
  // sem contribuição (Campo ou Gestor desligado) a lista fica vazia
  const usarMembrosEmNome = useExtensoes<EquipeEmNome>('pedido.equipe_em_nome')[0]?.payload.usarMembros ?? usarSemMembros;
  const membrosEmNome = usarMembrosEmNome();
  const equipeEmNome = useMemo(
    () => (emNomeLivre ? equipeEmNomeDosMembros({ autor: { id: ambiente.usuario()?.id ?? '', perfil: app.perfil ?? '' }, membros: membrosEmNome }) : []),
    [emNomeLivre, membrosEmNome, ambiente, app.perfil],
  );
  const vinculosEmNome = useMemo(() => [...porClienteVigente].flatMap(([cliente_id, us]) => us.map((usuario_id) => ({ usuario_id, cliente_id }))), [porClienteVigente]);
  const opcoesDoEmNome = useMemo(() => {
    if (!emNomeLivre) return [];
    // o rascunho salvo pode ter um vendedor que saiu da equipe: aparece desligado, com o motivo
    const base = draft.vendedor_em_nome_id && !equipeEmNome.some((u) => u.id === draft.vendedor_em_nome_id) ? [...equipeEmNome, { id: draft.vendedor_em_nome_id, nome: draft.vendedor_em_nome_nome ?? 'Vendedor', ativo: false, perfil: 'vendedor' as const }] : equipeEmNome;
    return opcoesEmNome({ clienteId: customerId, carteira: vinculosEmNome, usuarios: base });
  }, [emNomeLivre, equipeEmNome, vinculosEmNome, customerId, draft.vendedor_em_nome_id, draft.vendedor_em_nome_nome]);
  // o padrão entra uma vez, só com o rascunho sem dono (RN-VEN-35: o vendedor da carteira do cliente)
  useEffect(() => {
    if (!emNomeLivre || editId || draft.vendedor_em_nome_id) return;
    const padrao = vendedorPadraoEmNome({ clienteId: customerId, carteira: vinculosEmNome, equipe: equipeEmNome });
    const o = padrao ? opcoesDoEmNome.find((x) => x.id === padrao) : null;
    if (o) updateDraft(customerId, (d) => ({ ...d, vendedor_em_nome_id: o.id, vendedor_em_nome_nome: o.nome }));
  }, [emNomeLivre, editId, customerId, draft.vendedor_em_nome_id, vinculosEmNome, equipeEmNome, opcoesDoEmNome]);

  // RN-VEN-35: o rascunho guarda o dono (vendedor) escolhido pelo gestor; sem o parâmetro, o pedido é do próprio usuário
  useEffect(() => {
    if (editId || emNomeLivre) return;
    if ((draft.vendedor_em_nome_id ?? null) !== vendedorEmNomeId || (draft.vendedor_em_nome_nome ?? null) !== vendedorEmNomeNome) updateDraft(customerId, (d) => ({ ...d, vendedor_em_nome_id: vendedorEmNomeId, vendedor_em_nome_nome: vendedorEmNomeNome }));
  }, [vendedorEmNomeId, vendedorEmNomeNome, editId, emNomeLivre, customerId, draft.vendedor_em_nome_id, draft.vendedor_em_nome_nome]);

  useEffect(() => {
    // vazia calcula; com sync novo (app.sincronizadoEm) recalcula por trás e troca a tabela de uma vez, sem esvaziar a lista
    if (customer) void ensureProducts(customer);
  }, [customer, catalog.length === 0, app.sincronizadoEm, ensureProducts]);

  const draftAtual = useRef(draft);
  draftAtual.current = draft;

  // RN-VEN-24/25: forma e prazo entre os permitidos ao cliente (formas do aparelho). Sem formas (antes do 1º sync com a 0037) vale a
  // lista de condições de antes; a demonstração usa a lista fixa da Fase M.
  const limites = limitesDe(customerId);
  const opcoesLegado = useMemo(
    () => (v1 ? condicoes.map((c) => ({ id: c.id as string | null, rotulo: c.descricao })) : PAYMENT_TERMS.map((p) => ({ id: null as string | null, rotulo: p as string }))),
    [v1, condicoes],
  );
  useEffect(() => {
    if (!v1 || sent) return;
    if (formas.length > 0) {
      // sem pagamento (ou fora da lista do cliente): a primeira forma permitida e o primeiro prazo ativo dela (RN-VEN-25: todos os prazos ativos valem)
      const novo = rascunhoComPagamentoPadrao(draft, formas, prazos, limites);
      if (novo !== draft) updateDraft(customerId, (d) => rascunhoComPagamentoPadrao(d, formas, prazos, limites));
      return;
    }
    // sem formas no aparelho: a condição padrão, como antes
    if (editId || condicoes.length === 0) return;
    if (draft.condicao_pagamento_id && condicoes.some((c) => c.id === draft.condicao_pagamento_id)) return;
    const padrao = condicaoPadraoDoPedido(condicoes)!;
    updateDraft(customerId, (d) => ({ ...d, payment_terms: padrao.descricao, condicao_pagamento_id: padrao.id }));
  }, [v1, formas, prazos, limites.formas_pagamento, condicoes, draft.forma_pagamento_id, draft.prazo_pagamento_id, draft.condicao_pagamento_id, sent, editId]);

  const parametrosVendedor = ambiente.parametros('vendedor');
  const fretePadrao = modalidadePadraoDosParametros(parametrosVendedor);
  const [aba, setAba] = useState<AbaNovoPedido>(() => abaInicialDoRascunho(draft));
  // o rascunho só chega depois de `app.carregado`: acerta a aba uma vez, na carga (volta do Catálogo e retomada pela lista Rascunhos)
  const abaAcertada = useRef(false);
  useEffect(() => {
    if (!app.carregado || abaAcertada.current) return;
    abaAcertada.current = true;
    setAba(abaInicialDoRascunho(draft));
  }, [app.carregado, draft]);
  const saveEditRef = useRef<(opcoes?: { transformar?: boolean }) => Promise<void>>(async () => undefined);
  const gravandoEdicao = useRef(false);
  // Se a tela for desmontada de fora, uma resposta pendente não pode concluir na próxima tela.
  useEffect(() => () => { gravandoEdicao.current = false; }, []);
  const sendRef = useRef<() => Promise<boolean>>(async () => false);
  // RN-VEN-38: a folha do Salvar do Novo pedido (Orçamento ou Pedido)
  const [escolhaDoSalvar, setEscolhaDoSalvar] = useState(false);
  // RN-VEN-38: folha "Sair do pedido?" e a saída que a pessoa pediu (cabeçalho, Android, barra inferior ou Cancelar)
  const [saidaAberta, setSaidaAberta] = useState(false);
  const saidaPedida = useRef<(() => void) | null>(null);
  // RN-VEN-10 (T-0151): a pergunta "Desconto acima da sua alçada. Enviar para aprovação?" guarda o que fazer ao confirmar
  const [perguntaAlcada, setPerguntaAlcada] = useState<{ seguir: () => void } | null>(null);
  /** Novo pedido alterado (edição de pedido salvo segue com o diálogo de antes) */
  const alterado = !editId && !sent && pedidoAlterado(draft);
  // T-0141 (RN-VEN-39): a lista Rascunhos retoma na aba em que o vendedor parou; gravar a aba não renova as 24 h
  const rascunhoGravado = Boolean(dados.rascunhos[draftKey]);
  useEffect(() => {
    if (sent || !rascunhoGravado || !(alterado || editId) || draft.aba === aba) return;
    void app.atualizarRascunho(draftKey, customerId, (d) => ({ ...d, aba }), { manterAlteracao: true });
  }, [aba]);
  /** Saída limpa: no modo modal fecha a folha preservando a tela de origem; na rota volta para a origem ou Pedidos. */
  const sairDoPedidoAtual = () => {
    if (modoModal && onFechar) {
      onFechar();
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace((origem === 'cliente' ? hrefFichaDoCliente(customerId) : hrefPedidos()) as never);
  };
  /** Qualquer saída: com o pedido alterado pergunta (RN-VEN-38); sem alteração, sai direto. */
  const pedirSaida = (prosseguir: () => void) => {
    if (!alterado) {
      prosseguir();
      return;
    }
    saidaPedida.current = prosseguir;
    setSaidaAberta(true);
  };
  /** v1.0.1: Cancelar na edição abre a mesma folha "Sair do pedido?", com as opções da edição; a saída é sempre perguntada. */
  const pedirSaidaDaEdicao = () => {
    if (gravandoEdicao.current) return;
    saidaPedida.current = () => sairDoPedidoAtual();
    setSaidaAberta(true);
  };
  const pedirSaidaRef = useRef(pedirSaida);
  pedirSaidaRef.current = pedirSaida;
  const pedirSaidaDaEdicaoRef = useRef(pedirSaidaDaEdicao);
  pedirSaidaDaEdicaoRef.current = pedirSaidaDaEdicao;
  const sairDoPedidoRef = useRef(sairDoPedidoAtual);
  sairDoPedidoRef.current = sairDoPedidoAtual;
  useBloquearSaida(alterado || aguardandoEdicao, (prosseguir) => {
    if (!gravandoEdicao.current) pedirSaidaRef.current(prosseguir);
  });
  // V1: o campo com foco fica acima do teclado (Android edge-to-edge); V13: o voltar do Android volta uma aba
  const [alturaUtil, setAlturaUtil] = useState(0);
  const [alturaTopo, setAlturaTopo] = useState(0);
  const [alturaAcoes, setAlturaAcoes] = useState(0);
  const temSubFolhaAberta = popupId !== null || folhaVeiculoAberta || fotoAberta !== null || escolhaDoSalvar || perguntaAlcada !== null || saidaAberta;
  const rolagem = useCampoAcimaDoTeclado(!temSubFolhaAberta);
  // W2: o voltar do Android só vale com a tela em foco; no modo modal nunca desmonta a tela de origem
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (gravandoEdicao.current) return true;
        if (sent || temSubFolhaAberta) return false;
        const anterior = abaAnteriorDoPedido(aba);
        if (anterior === null) {
          if (modoModal && !alterado) {
            if (editId) pedirSaidaDaEdicaoRef.current();
            else sairDoPedidoRef.current();
            return true;
          }
          // RN-VEN-38: o botão Voltar do Android sai do pedido alterado só depois da folha (da aba Venda)
          if (!alterado) return false;
          pedirSaidaRef.current(() => sairDoPedidoRef.current());
          return true;
        }
        setAba(anterior);
        return true;
      });
      return () => sub.remove();
    }, [aba, sent, temSubFolhaAberta, alterado, modoModal, editId]),
  );
  const byId = useMemo(() => new Map(catalog.map((p) => [p.id, p])), [catalog]);
  // RN-VEN-10: em nome, a alçada é a do gestor (supervisor/gerente), como na API
  const politica = dados.politica && (vendedorEmNomeId || emNomeLivre) ? politicaParaAutor(dados.politica, app.perfil) : dados.politica;
  const vendedorId = vendedorEmNomeId ?? dados.me?.seller?.id ?? '';
  const percentualAjusteBp = percentualAjusteParaBp(draft.prazo_percentual_ajuste);
  // a parte da entrada do cálculo que não muda entre a tela, a prévia do item e a troca de prazo
  const baseDoCalculo = (r: Draft) => ({ percentual_ajuste_bp: percentualAjusteParaBp(r.prazo_percentual_ajuste), catalogo: catalog, unidades: app.unidades, faixas: dados.produtos[tableKey]?.faixas, precos_embalagens: dados.produtos[tableKey]?.precos_embalagens, ...congeladosDoRascunho(r), aplicacao: { padrao: aplicacaoNoOrcamentoPadrao(parametrosVendedor), max: aplicacaoMaxOrcamento(parametrosVendedor) }, vendedor_id: vendedorId, limite: app.limiteDesconto });
  const calculoAtual = useMemo(
    () =>
      politica
        ? calcularPedido({ ...baseDoCalculo(draft), lines: draft.lines, ajustes: draft.ajustes ?? {}, desconto_pct: draft.discount_pct, acrescimo_pct: draft.acrescimo_pct ?? 0, desconto_valor_cents: draft.desconto_valor_cents, acrescimo_valor_cents: draft.acrescimo_valor_cents, ajuste_em: draft.ajuste_em, politica })
        : null,
    [parametrosVendedor, percentualAjusteBp, draft.lines, draft.ajustes, draft.discount_pct, draft.acrescimo_pct, draft.desconto_valor_cents, draft.acrescimo_valor_cents, draft.ajuste_em, catalog, app.unidades, dados.produtos, tableKey, politica, vendedorId],
  );
  const calculoBase = sent ? sent.snapshot.calculo : calculoAtual;
  const calculoRef = useRef(calculoBase);
  // T-0071 (RF-CAT-03): sugestões do fim da aba Itens, calculadas no aparelho (offline) só quando a aba está aberta
  const [sugestoes, setSugestoes] = useState<SugestoesDaTela>(SUGESTOES_VAZIAS);
  const chaveSugestoes = JSON.stringify(draft.lines);
  useEffect(() => {
    if (aba !== 'itens' || sent || !customer) return;
    let vivo = true;
    void app.sugestoesDoPedido(customer, draft.lines, catalog).then((r) => {
      if (vivo) setSugestoes(r);
    });
    return () => {
      vivo = false;
    };
  }, [aba, sent, chaveSugestoes, catalog.length, customer?.id]);
  // RN-VEN-12/13: crédito do cliente na aba Venda (core.financeiro_cliente@1 no aparelho, vale offline), lido ao abrir o pedido (não só na aba Venda), para o Resumo já mostrar que vai para aprovação (RN-VEN-12/13)
  const [credito, setCredito] = useState<ModeloDoCredito | null | undefined>(undefined);
  // RN-VEN-13 (T-0129): título vencido há mais que o limite nunca bloqueia a forma; o pedido vai para aprovação no nível dos parâmetros (padrão gerente)
  const prazoEscolhido = prazos.find((p) => p.id === draft.prazo_pagamento_id);
  // T-0184 (RN-VEN-12 e RN-VEN-13, P1 A, P4 A): crédito estourado e título vencido (também à vista) mandam o pedido para aprovação
  const financeiroDoPedido = sent ? null : financeiroParaAprovacao(credito, prazoEscolhido?.prazo_medio_dias, tituloVencidoDias(parametrosVendedor));
  // v1.0.39 (RN-VEN-12, RN-VEN-20, RN-VEN-22): o que o tenant manda fazer com crédito excedido, estoque insuficiente e pedido abaixo do mínimo (a mesma regra do servidor)
  const semEstoque = !sent && calculoBase ? itensSemEstoque(calculoBase.linhas, (id) => byId.get(id)) : [];
  const efeitos = efeitosDosParametrosDoPedido({
    parametros: parametrosVendedor,
    tipo: draft.tipo === 'orcamento' || sent ? 'orcamento' : 'pedido',
    total_cents: calculoBase?.total_cents ?? 0,
    prazo_medio_dias: prazoEscolhido?.prazo_medio_dias,
    falta_estoque: semEstoque.length > 0,
    financeiro: financeiroDoPedido,
  });
  const aprovacoesFin = efeitos.aprovacoes;
  const abaixoDoMinimo = efeitos.abaixo_do_minimo_cents;
  const creditoSoOrcamento = efeitos.credito_so_orcamento;
  const calculo = calculoBase && aprovacoesFin.length > 0 ? { ...calculoBase, nivel: nivelComAprovacoes(calculoBase.nivel, aprovacoesFin) } : calculoBase;
  useEffect(() => {
    if (sent) return;
    let vivo = true;
    void creditoDoCliente(customerId)
      .then((m) => vivo && setCredito(m))
      .catch(() => vivo && setCredito(null));
    return () => {
      vivo = false;
    };
  }, [sent, customerId, creditoDoCliente, app.sincronizadoEm]);
  // RN-VEN-23: "Leve mais e pague menos" com as faixas do Catálogo guardadas no aparelho (vazio = o cartão some)
  const leveMais = useMemo(
    () => (calculoAtual ? itensLeveMais({ calculo: calculoAtual, faixas: dados.produtos[tableKey]?.faixas, nomeDoProduto: (id) => byId.get(id)?.description ?? 'Produto', precoTabelaUnidade: (id) => byId.get(id)?.price_cents ?? null }) : []),
    [calculoAtual, dados.produtos, tableKey, byId],
  );
  const terms = sent ? sent.snapshot.payment_terms : draft.payment_terms;
  const nomes = useMemo(() => new Map<string, string>(sent ? sent.snapshot.nomes : catalog.map((p) => [p.id, p.description] as [string, string])), [sent, catalog]);
  const frete = draft.frete ?? { modalidade: fretePadrao };

  // RN-CORE-36: as pendências de preenchimento; na tentativa, a falta aparece no campo e, vista de outra aba, numa linha de Alertas
  const pendencias = calculoBase
    ? pendenciasDePreenchimento({
        itens: calculoBase.linhas.length,
        quantidade_invalida: Object.values(draft.lines).some((q) => !Number.isFinite(q) || q < 0),
        pagamento: situacaoDoPagamento(draft, formas, prazos, limites),
        frete: situacaoDoFrete(frete),
        erros_calculo: calculoBase.pendencias,
        em_nome_sem_vendedor: emNomeLivre && !draft.vendedor_em_nome_id,
      })
    : [];

  // RD-0170 (T-0166): a falta de preenchimento só entra em Alertas nas abas já tentadas; pedido recém-aberto: 0 alertas
  const [tentou, setTentou] = useState<ReadonlySet<AbaDoPedido>>(new Set());
  // RN-VEN-42 (T-0150): a área única Alertas, só na aba Resumo (R-20261119-030234; cliente, faltante, máximo, estoque, crédito, título)
  const codigos = useMemo(() => new Map(catalog.map((p) => [p.id, p.erp_code] as [string, string])), [catalog]);
  const marcas = useMemo(() => new Map(catalog.flatMap((p) => (p.brand?.trim() ? [[p.id, p.brand.trim()] as [string, string]] : []))), [catalog]);
  const semFormaParaOCliente = !sent && situacaoDoPagamento(draft, formas, prazos, limites).tipo === 'sem_forma_permitida';
  const faltaDoVendedor = tentou.has('venda') && emNomeLivre && !draft.vendedor_em_nome_id ? 'Obrigatório' : null;
  const faltaDoCampo = (id: string) => (tentou.has('venda') && pendencias.some((p) => p.id === id) ? 'Obrigatório' : null);
  // RD-0173: a falta de forma permitida já tem alerta próprio de cadastro.
  const pendenciasEmAlertas = pendenciasDasAbasTentadas(pendencias.filter((p) => !(p.id === 'forma' && semFormaParaOCliente)), tentou);
  const alertasDoTopo = alertasDoNovoPedido({
    cliente: app.situacaoDoCliente(customerId),
    pendencias: pendenciasEmAlertas,
    sem_forma_para_o_cliente: semFormaParaOCliente,
    acima_do_maximo: calculoBase?.acima_do_maximo ?? [],
    acima_do_limite: calculoBase?.acima_do_limite ?? null,
    produtoDoCodigo: (codigo) => catalog.find((p) => p.erp_code === codigo)?.id,
    sem_estoque: semEstoque,
    estoque_so_orcamento: efeitos.itens_sem_estoque_bloqueiam,
    abaixo_do_minimo_cents: abaixoDoMinimo,
    credito_so_orcamento: creditoSoOrcamento,
    // RD-0172: título vencido só entra em Alertas quando muda o resultado (acima do limite, com prazo a prazo; RN-VEN-13)
    vencidos: vencidosComEfeito(credito?.tipo === 'dados' && credito.alerta ? { titulos: credito.alerta.titulos, valor_cents: credito.alerta.valorCents, dias: credito.alerta.dias } : null, tituloVencidoDias(parametrosVendedor)),
    disponivel_cents: financeiroDoPedido ? disponivelParaAlerta(financeiroDoPedido) : null,
    total_cents: calculoBase?.total_cents ?? 0,
    // RN-VEN-10 (T-0165): acima da alçada do autor (e dentro do limite do gestor, que já é recusa) vira UMA linha nos Alertas
    acima_da_alcada: !sent && Boolean(calculoBase && calculoBase.nivel !== null && !calculoBase.bloqueado),
    // RD-0174 e RD-0175: o que a cópia deixou de fora e o sinal que falta para salvar a edição entram em Alertas, não em faixa
    itens_fora_da_copia: sent || !draft.notice ? [] : draft.notice.split('\n'),
    sem_sinal_para_salvar: editingServer && offline,
    aba_atual: aba,
  });

  // T-0084 C9 (RN-CAT-12): busca do Catálogo com "Serve em"; indisponível (sem leitura no aparelho, sem sinal, falha) = busca local, sem erro
  const buscarNoCatalogo = app.buscarProdutos;
  // até 5.000 ids: calculados uma vez por catálogo, não a cada busca
  const idsDoCatalogo = useMemo(() => (catalogBase.length <= 5000 ? catalogBase.map((p) => p.id) : null), [catalogBase]);
  // RN-CAT-22 e RN-CAT-06: a cascata usa o mesmo escopo do cliente da busca de itens
  const consultarVeiculosApp = app.consultarVeiculos;
  const consultarVeiculos = useCallback<typeof consultarVeiculosApp>((e) => consultarVeiculosApp({ ...e, ...escopoDoCliente(customerId ?? undefined, idsDoCatalogo) }), [consultarVeiculosApp, customerId, idsDoCatalogo]);
  // o botão Veículo só aparece quando o catálogo do aparelho tem veículo nas aplicações (spec §9)
  useEffect(() => {
    let vivo = true;
    void consultarVeiculos({ escolha: {} }).then((c) => vivo && setVeiculoDisponivel(Boolean(c?.disponivel)));
    return () => {
      vivo = false;
    };
  }, [consultarVeiculos]);
  const veiculoAtivo = veiculo !== null && veiculoDisponivel;
  const textoEfetivo = textoDaBuscaComVeiculo(query.trim(), veiculoAtivo);
  const modoDaLista = modoDaListaDoPedido({ veiculo: veiculoAtivo, texto: query });
  const chaveVeiculo = chaveDoVeiculo(veiculoAtivo ? (veiculo?.veiculo ?? null) : null);
  useEffect(() => {
    setPaginasBusca(1);
    if (modoDaLista === 'itens' || sent) {
      setBuscaCatalogo(null);
      setErroBusca(false);
      return;
    }
    let vivo = true;
    const espera = setTimeout(() => {
      void buscarNoCatalogo(textoEfetivo, idsDoCatalogo, customerId ?? undefined, veiculoAtivo ? veiculo?.veiculo : null).then((r) => {
        if (!vivo) return;
        // sem a consulta (indisponível) não há como filtrar por veículo: tira o veículo e a tela volta à busca de hoje
        if (r.tipo === 'reserva' && veiculoAtivo) {
          setVeiculo(null);
          setVeiculoDisponivel(false);
        }
        setErroBusca(r.tipo === 'erro');
        setBuscaCatalogo(r.tipo === 'ok' ? { q: textoEfetivo, chaveVeiculo, itens: r.itens, sugestao: r.sugestao } : null);
      });
    }, veiculoAtivo && !textoEfetivo ? 0 : 250);
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [textoEfetivo, chaveVeiculo, sent, idsDoCatalogo, buscarNoCatalogo]);
  // T-0167: a lista ranqueada inteira (teto 400) vem uma vez; o app mostra 20 por vez e o código exato fica em 1º
  const buscando = modoDaLista !== 'itens';
  const resultadosDaBusca = buscando ? (buscaCatalogo && buscaCatalogo.q === textoEfetivo && buscaCatalogo.chaveVeiculo === chaveVeiculo ? resolverBusca(buscaCatalogo.itens, byId, 400) : null) : [];
  const todosOsResultados = codigoExatoPrimeiro(resultadosDaBusca ? resultadosDaBusca.map((r) => r.produto) : modoDaLista === 'busca' && !veiculoAtivo ? searchProducts(catalog, query, 400) : [], query);
  const paginaBusca = paginaDaBusca(todosOsResultados.length, paginasBusca);
  const results = todosOsResultados.slice(0, paginaBusca.mostrando);
  const serveEmPorId = useMemo(() => new Map((resultadosDaBusca ?? []).flatMap((r) => (r.serveEm ? [[r.produto.id, r.serveEm] as const] : []))), [buscaCatalogo, query, byId]);
  // T-0084 §12 (RN-VEN-19): lê a aplicação só dos itens visíveis (≤ 40) e dos do rascunho
  const idsComTexto = [...new Set([...results.map((p) => p.id), ...Object.keys(draft.lines).filter((k) => (draft.lines[k] ?? 0) > 0).map((k) => lerChaveDaLinha(k).product_id)])];
  const chaveDosTextos = idsComTexto.join(',');
  const lerTextos = app.textosDeProdutos;
  // T-0148: ícone de câmera nos resultados com foto (consulta sem rede); tocar abre a foto
  const lerFotos = app.fotosDeProdutos;
  const [comFoto, setComFoto] = useState<ReadonlySet<string>>(new Set());
  const idsDosResultados = results.map((p) => p.id).join(',');
  useEffect(() => {
    if (!idsDosResultados) return;
    let vivo = true;
    void lerFotos(idsDosResultados.split(',')).then((ids) => {
      if (vivo) setComFoto(ids);
    });
    return () => {
      vivo = false;
    };
  }, [idsDosResultados, lerFotos]);
  const abrirFoto = useCallback(
    async (id: string) => {
      const r = await app.abrirFotoProduto(id);
      // relato de 14/11 (v1.0.6): o aviso da foto sai em popup no meio da tela, não no rodapé
      if (r.tipo === 'foto') setFotoAberta(r.uri);
      else Alert.alert(r.texto, undefined, [{ text: 'OK' }]);
    },
    [app.abrirFotoProduto],
  );
  useEffect(() => {
    if (idsComTexto.length === 0) return;
    let vivo = true;
    void lerTextos(idsComTexto).then((lidos) => {
      if (!vivo) return;
      setTextos((antes) => {
        let mudou = false;
        const prox = new Map(antes);
        for (const [id, tx] of lidos) if (prox.get(id) !== tx) { prox.set(id, tx); mudou = true; }
        return mudou ? prox : antes;
      });
    });
    return () => {
      vivo = false;
    };
  }, [chaveDosTextos, lerTextos]);

  /**
   * T-0089 / T-0137: `fn` de `depoisDeConfirmar` roda depois do render que já tem o rascunho novo. Estes hooks ficam ANTES dos
   * `return` antecipados (regra dos hooks): depois deles, o render que saía cedo ("Cliente não encontrado") e o seguinte tinham
   * número diferente de hooks, o React lançava e o app fechava ao tocar em "Novo pedido" (relato do dono do produto, 08/11).
   */
  const [rodadaDeConfirmar, setRodadaDeConfirmar] = useState(0);
  const aposConfirmar = useRef<(() => void) | null>(null);
  useEffect(() => {
    const fn = aposConfirmar.current;
    aposConfirmar.current = null;
    fn?.();
  }, [rodadaDeConfirmar]);

  // T-0244: aplica itens selecionados em Cliente 360 › Notas fiscais e itens assim que o catálogo carregar (uma vez por abertura)
  const repeticaoAplicada = useRef(false);
  useEffect(() => {
    if (!repetirItens || editId || repeticaoAplicada.current || catalog.length === 0) return;
    try {
      const parsed = JSON.parse(repetirItens) as unknown;
      if (!Array.isArray(parsed) || parsed.length === 0) return;
      const itensValidos: ItemRepeticaoEntrada[] = parsed
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x) => ({
          produto_id: typeof x.produto_id === 'string' ? x.produto_id : null,
          produto_codigo: typeof x.produto_codigo === 'string' ? x.produto_codigo : null,
          quantidade: Number(x.quantidade ?? 0),
          unidade: typeof x.unidade === 'string' ? x.unidade : null,
        }));
      repeticaoAplicada.current = true;
      updateDraft(customerId, (d) => {
        const res = aplicarItensRepetidosNoRascunho(d.lines, itensValidos, catalog);
        return res.adicionados > 0 ? { ...d, lines: res.lines, aba: 'itens' } : d;
      });
    } catch {
      repeticaoAplicada.current = true;
    }
  }, [repetirItens, editId, catalog, customerId]);

  // Assistente IA na aba Itens (RN-IA-06/10/11): todos os hooks ficam antes dos returns antecipados
  const podeCriarPedido = usePode('pedido.criar');
  const [statusIa, setStatusIa] = useState<StatusIaUsuarioResposta | null>(null);
  const [sugerindoIa, setSugerindoIa] = useState(false);
  const [avisosDaSugestao, setAvisosDaSugestao] = useState<{
    linhas: Draft['lines']; ajustes: Draft['ajustes']; alertas: AlertaDoPedido[]; erro?: string;
  } | null>(null);
  // A gravação da aba preserva as linhas. Uma edição já invalida os avisos, mesmo sem cota para gerar de novo.
  const retornoIa = !sent && aba === 'itens' && avisosDaSugestao &&
    avisosDaSugestao.linhas === draft.lines && avisosDaSugestao.ajustes === draft.ajustes
    ? avisosDaSugestao : null;
  const alertasIa = retornoIa?.alertas ?? [];
  // A ação é fixa. Quem pediu a sugestão no fim da lista também precisa ver a resposta.
  const retornoExibido = useRef<typeof retornoIa>(null);
  useEffect(() => {
    if (!retornoIa || retornoExibido.current === retornoIa || temSubFolhaAberta || !rolagem.ref.current) return;
    retornoExibido.current = retornoIa;
    rolagem.ref.current.scrollTo({ y: 0, animated: false });
  }, [retornoIa, temSubFolhaAberta, rolagem.ref]);
  useEffect(() => {
    setAvisosDaSugestao(null);
  }, [draftKey, vendedorEmNomeId, app.sincronizadoEm, draft.forma_pagamento_id, draft.prazo_pagamento_id,
    draft.prazo_percentual_ajuste, draft.condicao_pagamento_id, draft.discount_pct, draft.acrescimo_pct,
    draft.desconto_valor_cents, draft.acrescimo_valor_cents, draft.ajuste_em]);
  const sugestaoEmCurso = useRef(false);
  const versaoSugestaoIa = useRef(0);
  useEffect(() => () => {
    versaoSugestaoIa.current += 1;
  }, [draftKey, draft, vendedorEmNomeId, aba, sent, acaoEmCurso, geralAplicado, podeCriarPedido,
    app.perfil, app.sincronizadoEm, catalogBase, app.unidades, dados.produtos[tableKey]]);
  const mostrarSugestaoIa = podeExibirBotaoOrcamentoIa({
    perfil: app.perfil,
    disponivel: Boolean(statusIa?.disponivel && statusIa.usado_mes < statusIa.limite_mes),
    podeCriar: podeCriarPedido,
  });
  useEffect(() => {
    if (!v1 || !podeCriarPedido || app.perfil.trim().toLowerCase() === 'promotor' || offline || !ambiente.online()) return;
    let vivo = true;
    void ambiente.http
      .requisitar<unknown>('GET', '/vendedor/orcamentos/ia/status')
      .then((res) => {
        if (vivo) setStatusIa(StatusIaUsuarioRespostaSchema.parse(res));
      })
      .catch(() => {
        // Sem IA habilitada ou sem sinal: botão permanece oculto sem impactar o fluxo offline
      });
    return () => {
      vivo = false;
    };
  }, [v1, podeCriarPedido, app.perfil, offline, ambiente]);

  if (!app.carregado) return <Loading />;

  // A remoção local de dados durante a gravação pode deixar o editor temporariamente incompleto.
  const edicaoIncompleta = editId && (!dados.rascunhos[draftKey] || !editTarget);
  const vendaIncompleta = !customer || !calculo || !politica;
  if (aguardandoEdicao && (edicaoIncompleta || vendaIncompleta)) return <Loading />;

  if (edicaoIncompleta) {
    return (
      <View style={styles.root}>
        {modoModal ? (
          <View style={styles.cabecalhoModal} testID="order-editor-cabecalho-modal">
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.tituloModal} numberOfLines={1}>Editar</Text>
            </View>
            <Pressionavel testID="order-editor-fechar" accessibilityRole="button" accessibilityLabel="Fechar edição" onPress={() => onFechar?.()} style={styles.botaoFecharModal}>
              <Icon name="close" size={20} color={colors.ink} strokeWidth={2.2} />
            </Pressionavel>
          </View>
        ) : (
          <CabecalhoTela titulo="Editar" voltar={{ label: 'Pedido', fallback: hrefPedido(editId) }} />
        )}
        <View style={{ paddingHorizontal: 20, paddingTop: CABECALHO.respiroCorpo }}>
        <EstadoVazio
          titulo={editTarget ? 'A edição ainda não começou' : 'Este pedido não está no aparelho'}
          texto={editTarget ? 'Volte ao pedido e toque em Editar.' : 'Conecte-se e puxe a tela de Pedidos para baixo para sincronizar.'}
          acao={{
            rotulo: modoModal ? 'Fechar' : editTarget ? 'Voltar ao pedido' : 'Ir para Pedidos',
            onPress: () => (modoModal && onFechar ? onFechar() : editTarget ? router.replace(hrefPedido(editId) as never) : irParaPedidos()),
          }}
        />
        </View>
      </View>
    );
  }

  if (vendaIncompleta) {
    return (
      <View style={styles.root}>
        {modoModal ? (
          <View style={styles.cabecalhoModal} testID="order-editor-cabecalho-modal">
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.tituloModal} numberOfLines={1}>{editId ? 'Editar' : 'Novo pedido'}</Text>
            </View>
            <Pressionavel testID="order-editor-fechar" accessibilityRole="button" accessibilityLabel={`Fechar ${docEdicao}`} onPress={() => onFechar?.()} style={styles.botaoFecharModal}>
              <Icon name="close" size={20} color={colors.ink} strokeWidth={2.2} />
            </Pressionavel>
          </View>
        ) : (
          <CabecalhoTela titulo={editId ? 'Editar' : 'Novo pedido'} voltar={{ label: 'Voltar', fallback: hrefPedidos() }} />
        )}
        <View style={{ paddingHorizontal: 20, paddingTop: CABECALHO.respiroCorpo }}>
          <EstadoVazio
            titulo="Cliente não encontrado"
            texto="Sincronize com sinal para atualizar a carteira."
            acao={{ rotulo: modoModal ? 'Fechar' : 'Ir para Pedidos', onPress: () => (modoModal && onFechar ? onFechar() : irParaPedidos()) }}
          />
        </View>
      </View>
    );
  }

  const setLinhas = (lines: Record<string, number>, ajustes: Record<string, Ajuste>) => {
    setError(null);
    updateDraft(customerId, (d) => ({ ...d, lines, ajustes }));
  };
  /** T-0165 (regra 3): item que entra sem ajuste (sugestões, "Leve mais") leva o último geral aplicado. */
  const comGeral = (lines: Record<string, number>, ajustes: Record<string, Ajuste>) => completarComGeral(chavesDasLinhas(lines), ajustes, geralAplicado);
  const aplicarGeral = (g: AjusteGeral) => {
    setGeralAplicado(g);
    setLinhas(draft.lines, aplicarGeralNasLinhas(chavesDasLinhas(draft.lines), draft.ajustes ?? {}, g));
  };

  // A edição no servidor exige conexão e não entra na fila do aparelho.
  const editBlockedOffline = editingServer && offline;
  const situacaoCliente = app.situacaoDoCliente(customerId);
  // RN-VEN-18 (09/11): o orçamento não vence; a etiqueta mostra o dia do preço (hoje, no fuso do tenant)
  const precoData = localIsoDate(new Date(), tz);
  const rascunhoVisivel: Draft = sent ? sent.snapshot.rascunho : draft;
  const enderecosCliente = enderecosDoCliente(app.enderecos, customerId);
  const enderecoEscolhido = enderecoDoRascunho(rascunhoVisivel, enderecosCliente);
  const enderecoPrincipal = enderecosCliente.find((e) => e.principal || e.tipo === 'principal') ?? enderecosCliente[0] ?? null;
  const nomeDaTransportadora = rascunhoVisivel.frete?.modalidade === 'FOB' ? (rascunhoVisivel.frete.transportadora_id ? (app.transportadoras.find((x) => x.id === rascunhoVisivel.frete?.transportadora_id)?.nome ?? null) : (rascunhoVisivel.frete.transportadora_digitada?.nome ?? null)) : null;
  const produtosDoRascunho = [...new Set(Object.keys(draft.lines).filter((k) => (draft.lines[k] ?? 0) > 0).map((k) => lerChaveDaLinha(k).product_id))].flatMap((id) => {
    const p = byId.get(id);
    return p ? [p] : [];
  });

  const idsNoPedido: ReadonlySet<string> = new Set(produtosDoRascunho.map((p) => p.id));
  const medidasDe = (id: string) => unidadesDoProduto(id, app.unidades, byId.get(id)?.unit ?? 'UN');

  const saveEdit = async (opcoes: { transformar?: boolean } = {}) => {
    // Salvar e Converter compartilham a gravação, inclusive antes de os botões refletirem a espera.
    if (!editId || !podeEditar || gravandoEdicao.current) return;
    gravandoEdicao.current = true;
    setAcaoEmCurso(opcoes.transformar ? 'converter' : 'salvar');
    setError(null);
    try {
      const res = await saveOrderEdit(editId, draft, customer, catalog);
      if (!gravandoEdicao.current) return;
      if (res.kind === 'server') {
        const b = statusBadge(res.order.status);
        deixarAvisoPendente(res.order.tipo === 'orcamento' ? `Orçamento ${res.order.number} atualizado` : `Pedido ${res.order.number} atualizado · ${b.label}`);
      } else {
        deixarAvisoPendente(offline ? 'Pedido da fila atualizado no aparelho' : 'Pedido da fila atualizado');
      }
      if (modoModal && onConcluir) {
        onConcluir({ aviso: pegarAvisoPendente() ?? undefined, transformar: opcoes.transformar, pedidoId: editId });
        return;
      }
      if (modoModal && onFechar) {
        onFechar();
        return;
      }
      // T-0137: Converter em pedido abre o detalhe já com a folha do Converter (RN-VEN-18)
      if (opcoes.transformar) router.replace(hrefPedido(editId, true) as never);
      else if (router.canGoBack()) router.back();
      else router.replace(hrefPedido(editId) as never);
    } catch (e) {
      if (gravandoEdicao.current) setError(errorMessage(e));
    } finally {
      if (gravandoEdicao.current) {
        gravandoEdicao.current = false;
        setAcaoEmCurso(null);
      }
    }
  };

  const irParaPedidosAposSalvar = () => {
    if (modoModal && onConcluir) {
      onConcluir({ aviso: pegarAvisoPendente() ?? undefined });
      return;
    }
    if (modoModal && onFechar) {
      onFechar();
      return;
    }
    if (origem === 'cliente' && router.canGoBack()) {
      router.back();
      return;
    }
    router.replace(hrefPedidos() as never);
  };
  /**
   * Orçamento (Novo pedido > Salvar > Orçamento).
   * Devolve `true` quando foi aceito (enviado ou na fila); `false` quando deu erro e a pessoa segue no formulário.
   */
  const send = async (): Promise<boolean> => {
    setAcaoEmCurso('salvar');
    setError(null);
    const rascunhoEnviado: Draft = { ...draft, tipo: 'orcamento' };
    const snapshot: Snapshot = { calculo, nomes: [...nomes.entries()], payment_terms: draft.payment_terms, rascunho: rascunhoEnviado };
    try {
      const res = await submitOrder(rascunhoEnviado, customer, catalog, draftKey);
      // RN-VEN-30: o editor fecha na hora e vai para a lista de Pedidos, onde o documento aparece com o status; o aviso curto vai junto (RN-VEN-48).
      const destino = res.kind === 'sent' ? res.order.id : (res.id ?? null);
      if (destino) {
        deixarAvisoPendente(AVISO_ORCAMENTO_SALVO);
        irParaPedidosAposSalvar();
        return true;
      }
      setSent(res.kind === 'sent' ? { kind: 'sent', order: res.order, snapshot } : { kind: 'queued', snapshot });
      setQuery('');
      setAba('resumo');
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setAcaoEmCurso(null);
    }
  };

  const editTitle = editTarget?.number ? `Editar ${docEdicao} ${editTarget.number}` : `Editar ${docEdicao} no aparelho`;
  const botoesNovo = editId ? null : botoesDoSalvarNovo({ cliente: situacaoCliente, pre_venda_ligada: app.preVendaLigada, itens: calculo.linhas.length });
  const botoesEdicaoBase = editandoTipo ? botoesDaEdicao({ cliente: situacaoCliente, editando: editandoTipo, itens_acima_do_maximo: calculo.acima_do_maximo, acima_do_limite: calculo.acima_do_limite !== null, itens_sem_estoque: efeitos.itens_sem_estoque_bloqueiam ? semEstoque.map((x) => x.codigo) : [], abaixo_do_minimo_cents: abaixoDoMinimo, credito_so_orcamento: creditoSoOrcamento, editando_no_servidor: editingServer }) : null;
  // permissão e sinal (edição de pedido já no servidor) valem além das pendências
  const podeAgir = podeEnviarPedido({ jaEnviado: Boolean(sent), itens: calculo.linhas.length, recusado: false, edicaoSemSinal: editBlockedOffline, edicao: Boolean(editId), podeEditar });
  const liberaSalvar = <B extends { habilitado: boolean }>(b: B): B => ({ ...b, habilitado: b.habilitado && podeAgir });
  const botoesEdicao = botoesEdicaoBase
    ? { ...botoesEdicaoBase, salvarAlteracoes: liberaSalvar(botoesEdicaoBase.salvarAlteracoes), salvarOrcamento: liberaSalvar(botoesEdicaoBase.salvarOrcamento), transformar: liberaSalvar(botoesEdicaoBase.transformar) }
    : null;
  /** RD-0170: salvar, enviar e transformar ficam tocáveis; com falta, o toque marca todas as abas e leva à 1ª com falta */
  const comTentativa = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => {
    const primeira = primeiraAbaComFalta(pendencias);
    if (primeira === null) return fn(...a);
    setTentou(new Set<AbaDoPedido>(['venda', 'itens', 'entrega', 'resumo']));
    irParaAba(primeira);
  };
  const emRascunho = (fn: (r: Draft) => Draft) => updateDraft(customerId, fn);
  // RN-VEN-44: ver rascunhoMantendoPrecoFinal
  const linhasDoRascunho = (r: Draft) =>
    politica ? calcularPedido({ ...baseDoCalculo(r), lines: r.lines, ajustes: r.ajustes ?? {}, desconto_pct: 0, acrescimo_pct: 0, politica }).linhas : [];
  const emTrocaDePagamento = (fn: (r: Draft) => Draft) => emRascunho((d) => rascunhoMantendoPrecoFinal(d, fn(d), linhasDoRascunho));

  const abas = abasDoPedido(calculo.linhas.length);
  const noResumo = aba === 'resumo' || Boolean(sent);
  // o valor digitado no campo em foco vale já no toque (RN-VEN-02): "0" ou vazio tira o item, número válido grava
  saveEditRef.current = saveEdit;
  calculoRef.current = calculoBase;
  sendRef.current = send;
  /**
   * T-0089 / revisão técnica (T-0137): o número digitado vale ao confirmar. `aplicarValorPendente` grava na hora e o teclado fecha
   * em seguida; `fn` roda depois do render que já tem o rascunho novo (sem `setTimeout`, que dependia de o aparelho ser rápido).
   * `saveEditRef` e `sendRef` são lidos nesse momento, então salvam a versão nova.
   */
  const depoisDeConfirmar = (fn: () => void) => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    aposConfirmar.current = fn;
    setRodadaDeConfirmar((n) => n + 1);
  };
  const irParaAba = (destino: AbaNovoPedido) => {
    if (gravandoEdicao.current) return;
    aplicarValorPendente();
    depoisDeConfirmar(() => setAba(destino));
  };
  /**
   * RN-VEN-10 (T-0151): a alçada aparece na edição do pedido e no "Enviar" das Ações (RN-VEN-48), numa pergunta ("Enviar para aprovação" /
   * "Voltar"). Dentro da alçada não pergunta; orçamento e pedido salvo (Salvar > Pedido) não perguntam. Lê o cálculo do render que já tem o número digitado (`calculoRef`).
   */
  const perguntarAlcada = (seguir: () => void) => {
    if (perguntaDaAlcada({ tipo: 'pedido', nivel: calculoRef.current?.nivel ?? null }) === null) seguir();
    else setPerguntaAlcada({ seguir });
  };
  const sairDoPedido = () => sairDoPedidoAtual();
  /** Edição de pedido: salvar as alterações. Sem folha: 1 toque. */
  const aoSalvarAlteracoes = () => {
    aplicarValorPendente();
    depoisDeConfirmar(() => perguntarAlcada(() => void saveEditRef.current()));
  };
  /** Orçamento: valida e congela os preços (RN-VEN-18); vai para a lista de Pedidos. */
  const salvarComoOrcamento = () => void sendRef.current();
  /** RN-VEN-38: Salvar do Novo pedido. Uma opção só tocável grava direto; senão a folha pergunta Orçamento ou Pedido. */
  const aoSalvarNovo = () => {
    aplicarValorPendente();
    depoisDeConfirmar(() => {
      if (!botoesNovo) return;
      if (botoesNovo.direto) executarSalvar(botoesNovo.direto);
      else setEscolhaDoSalvar(true);
    });
  };
  /** Núcleo do Salvar > Orçamento / Pedido, já dentro de uma rodada de confirmação (um render por toque). */
  const executarSalvar = (qual: QualSalvar) => {
    setEscolhaDoSalvar(false);
    // RN-CORE-36: o pedido do Campo só guarda o que foi digitado (grava mesmo com pendência); o orçamento valida tudo
    if (qual === 'orcamento') comTentativa(salvarComoOrcamento)();
    else gravarPedidoSalvo();
  };
  /** Editar orçamento: Salvar orçamento. */
  const aoSalvarOrcamentoEditado = () => {
    aplicarValorPendente();
    depoisDeConfirmar(() => void saveEditRef.current());
  };
  /** Editar orçamento: Converter em pedido salva a edição e abre o detalhe com a folha do Converter (RN-VEN-18 reconfere preço, estoque e alçada lá). */
  const aoTransformarEmPedido = () => {
    aplicarValorPendente();
    depoisDeConfirmar(() => void saveEditRef.current({ transformar: true }));
  };
  /**
   * Salvar > Pedido (RN-VEN-38, RN-VEN-48): guarda o pedido SALVO (`salvo_em`), sem enviar, e ACEITA pendências; o envio é do "Enviar pedido"
   * da aba Pedidos. Vai para a lista de Pedidos (RN-VEN-30) ou para onde a saída pedida ia. Pedido sem nada preenchido não guarda.
   */
  const gravarPedidoSalvo = (depois?: (() => void) | null) => {
    if (pedidoAlterado(draftAtual.current)) {
      const salvo = app.guardarComoPedidoSalvo(draftKey, customerId, (d) => ({ ...d, salvo_em: new Date().toISOString() }));
      setChaveSalva(salvo.chave);
      void salvo.gravado;
      deixarAvisoPendente(AVISO_PEDIDO_SALVO);
    }
    if (modoModal && onConcluir) {
      onConcluir({ aviso: pegarAvisoPendente() ?? undefined });
      return;
    }
    if (depois) depois();
    else irParaPedidosAposSalvar();
  };
  const salvarPedido = (depois?: (() => void) | null) => {
    aplicarValorPendente();
    depoisDeConfirmar(() => gravarPedidoSalvo(depois));
  };
  const destinoDaSaida = () => {
    const destino = saidaPedida.current;
    saidaPedida.current = null;
    return destino;
  };
  const descartar = async () => {
    await app.descartarRascunho(draftKey);
    const destino = destinoDaSaida();
    if (destino) destino();
    else sairDoPedido();
  };
  /** RN-VEN-38: Salvar orçamento ou a edição pela folha valida tudo. Com pendência, fecha a folha, cancela a saída e abre o Resumo. */
  const salvarPelaSaida = () => {
    setSaidaAberta(false);
    aplicarValorPendente();
    saidaPedida.current = null;
    if (destinoDoSalvarDaSaida(pendencias.length) === 'mostrar_pendencias') {
      depoisDeConfirmar(() => setAba('resumo'));
      return;
    }
    if (editId) {
      depoisDeConfirmar(() => (editandoTipo === 'orcamento' ? void saveEditRef.current() : perguntarAlcada(() => void saveEditRef.current())));
      return;
    }
    depoisDeConfirmar(() => void sendRef.current());
  };
  const aoEscolherNaSaida = (acao: 'salvar' | 'salvar_alternativo' | 'descartar' | 'continuar') => {
    if (gravandoEdicao.current) return;
    if (acao === 'continuar') {
      setSaidaAberta(false);
      saidaPedida.current = null;
    } else if (acao === 'descartar') {
      setSaidaAberta(false);
      void descartar();
    } else if (editId) {
      salvarPelaSaida();
    } else if (acao === 'salvar') {
      // Salvar pedido: grava o pedido salvo e segue para onde a pessoa ia (aceita pendências, como o Salvar > Pedido)
      setSaidaAberta(false);
      salvarPedido(destinoDaSaida());
    } else salvarPelaSaida();
  };

  // T-0247: regra da filial e gatilho Frete CIF grátis (offline-first, a partir das filiais sincronizadas no aparelho)
  const filialAtiva =
    app.filiais.find((f) => dados.me?.seller?.branch_id && f.id === dados.me.seller.branch_id) ??
    app.filiais.find((f) => typeof f.minimo_cif_cents === 'number' && f.minimo_cif_cents > 0) ??
    null;
  const cifFilial = filialAtiva
    ? avaliarGatilhoCifFilial({
        valorPedidoCents: calculo.total_cents,
        minimoCifCents: filialAtiva.minimo_cif_cents ?? null,
        minimoFaturamentoCents: filialAtiva.minimo_faturamento_cents ?? null,
        modalidadePadrao: filialAtiva.modalidade_frete_padrao ?? null,
      })
    : null;

  // T-0246: simulação fiscal offline-first (ST / IPI / SUFRAMA em centavos inteiros)
  const resumoImpostos = simularImpostosPedidoLocal({
    itens: calculo.linhas.map((l, idx) => ({
      sequencia: idx + 1,
      produto_id: l.product_id,
      subtotal_cents: l.total_cents,
    })),
  });

  // T-0245: previsão de chegada e produtos similares em estoque para o item aberto no popup (offline-first)
  const popupProduto = popupId ? byId.get(popupId) ?? null : null;
  const previsaoDoPopup: DadosPrevisaoChegada | null = (() => {
    if (!popupProduto) return null;
    const saldosComPrev = app.saldosEstoque
      .filter((s) => s.produto_id === popupProduto.id && (s.previsao_chegada_em || s.oc_numero || s.oc_quantidade_escala4))
      .sort((a, b) => (a.previsao_chegada_em ?? '9999-99-99').localeCompare(b.previsao_chegada_em ?? '9999-99-99'));
    const primeiro = saldosComPrev[0];
    return primeiro
      ? {
          previsao_chegada_em: primeiro.previsao_chegada_em ?? null,
          oc_numero: primeiro.oc_numero ?? null,
          oc_quantidade_escala4: primeiro.oc_quantidade_escala4 ?? null,
          unidade: popupProduto.unit,
        }
      : null;
  })();
  const similaresDoPopup: SimilarCandidato[] = (() => {
    if (!popupProduto) return [];
    const vinculos = app.similaresCatalogo.filter((s) => s.produto_id === popupProduto.id && s.ativo);
    const candidatos: SimilarCandidato[] = [];
    for (const v of vinculos) {
      const prod = byId.get(v.similar_produto_id);
      if (!prod) continue;
      candidatos.push({
        produto_id: prod.id,
        sku: prod.erp_code,
        nome: prod.description,
        marca: prod.brand ?? null,
        unidade: prod.unit,
        quantidade_base: prod.stock_total ?? 0,
        preco_cents: prod.price_cents,
        ordem: v.ordem,
        motivo: v.motivo ?? null,
      });
    }
    return candidatos;
  })();

  const avisoOfflineIa = avisoOfflineAssistenteIa(offline);
  const gerarSugestaoIa = async () => {
    if (sugestaoEmCurso.current || !mostrarSugestaoIa) return;
    if (offline || !ambiente.online()) {
      avisoRodape.mostrar({ tom: 'info', texto: 'Sem sinal. Adicione itens à mão.' });
      return;
    }
    if (!draft.forma_pagamento_id) {
      avisoRodape.mostrar({ tom: 'info', texto: 'Em Venda, defina o pagamento.' });
      return;
    }
    sugestaoEmCurso.current = true;
    const versao = versaoSugestaoIa.current;
    const pedidoAtual = () => versaoSugestaoIa.current === versao && draftAtual.current === draft;
    const avisarFalha = (erro: string) => setAvisosDaSugestao({
      linhas: draft.lines, ajustes: draft.ajustes, alertas: [], erro,
    });
    setSugerindoIa(true);
    setAvisosDaSugestao(null);
    setError(null);
    try {
      const itensAtuais = linhasLocaisParaItensAtuaisIa(draft.lines, (id) => byId.get(id)?.unit);
      const bruto = await ambiente.http.requisitar<unknown>('POST', '/vendedor/orcamentos/sugerir-itens-ia', {
        body: {
          cliente_id: customerId,
          forma_pagamento_id: draft.forma_pagamento_id,
          ...(draft.prazo_pagamento_id ? { prazo_pagamento_id: draft.prazo_pagamento_id } : {}),
          itens_atuais: itensAtuais,
          ...(vendedorEmNomeId ? { em_nome_de_usuario_id: vendedorEmNomeId } : {}),
          origem_app: visao.app === 'gestao' ? 'gestao' : 'campo',
        },
        timeoutMs: 35_000,
      });
      const res = SugerirItensIaRespostaSchema.parse(bruto);
      // Mesmo que o pedido tenha mudado, a chamada já consumiu cota.
      const { usado_mes, limite_mes } = res.cota_usuario;
      setStatusIa((atual) => atual && ({
        ...atual, usado_mes, limite_mes, disponivel: atual.disponivel && usado_mes < limite_mes,
      }));
      if (!pedidoAtual()) return;
      const mescla = mesclarItensSugeridosNoRascunho(draft.lines, res.itens);
      // A API recebe quantidade e medida, sem os ajustes manuais do vendedor.
      const projetado = calcularPedido({
        ...baseDoCalculo(draft), lines: mescla.linhas, ajustes: {}, desconto_pct: 0, acrescimo_pct: 0, politica,
      });
      const porProduto = new Map(projetado.linhas.map((l) => [l.product_id, l]));
      if (mescla.adicionados !== res.itens.length || projetado.linhas.length !== itensAtuais.length + mescla.adicionados ||
          res.itens.some((item) => {
            const linha = porProduto.get(item.product_id);
            const fator = item.caixa_master_unidade === item.unidade ? item.caixa_master_quantidade ?? 1 : 1;
            return !linha || linha.preco_tabela_cents !== item.preco_unitario_cents || linha.unidade_sigla !== item.unidade ||
              linha.fator !== fator || (fator > 1 && !dados.produtos[tableKey]?.precos_embalagens);
          }) ||
          !valoresDaSugestaoConferem(calculo.total_tabela_cents, projetado.total_tabela_cents, res.itens, res.resumo)) {
        avisarFalha('Os preços mudaram. Confira os itens antes de tentar novamente.');
        return;
      }
      const proximo = mescla.adicionados > 0
        ? { ...draft, lines: mescla.linhas, ajustes: comGeral(mescla.linhas, draft.ajustes ?? {}) }
        : draft;
      if (mescla.adicionados > 0) {
        // A memória pode já ter mudado entre dois renders. Confira outra vez no próprio atualizador.
        let descartada = false;
        updateDraft(customerId, (atual) => {
          if (atual !== draft) {
            descartada = true;
            return atual;
          }
          return proximo;
        });
        if (descartada) return;
      }
      const alertas = [...new Set(res.alertas.map((texto) => texto.trim()).filter(Boolean))];
      setAvisosDaSugestao(alertas.length ? {
        linhas: proximo.lines,
        ajustes: proximo.ajustes,
        alertas: alertas.map((texto, idx) => ({
          id: `ia-sugestao-${idx}`,
          tipo: 'copia',
          texto,
          so_orcamento: false,
          impede_enviar: false,
          leitura: texto,
        })),
      } : null);
      if (mescla.adicionados > 0) {
        avisoRodape.mostrar({ tom: 'sucesso', texto: textoAvisoSugestaoIa(mescla.adicionados) });
      } else if (!alertas.length) {
        avisoRodape.mostrar({ tom: 'info', texto: 'Sugestão sem itens novos.' });
      }
    } catch (e) {
      if (pedidoAtual()) avisarFalha(errorMessage(e));
    } finally {
      sugestaoEmCurso.current = false;
      setSugerindoIa(false);
    }
  };

  const solicitarFechamento = () => (editId ? pedirSaidaDaEdicao() : pedirSaida(sairDoPedido));
  const acaoCancelarResumo = () => (editId ? pedirSaidaDaEdicao() : alterado ? pedirSaida(sairDoPedido) : void descartar());
  const tituloEditor = editId ? editTitle : 'Novo pedido';
  const emNomeDe = vendedorEmNomeId ? (vendedorEmNomeNome?.trim() || 'Vendedor') : null;
  const vendedorNoCorpo = noResumo || (aba === 'venda' && emNomeLivre);
  const subtituloEditor = subtituloDoPedido(customer.trade_name, customer.erp_code, vendedorNoCorpo ? null : emNomeDe);
  const documento = documentoDoCliente(customer.cnpj);

  // Com o teclado ou texto ampliado, reserve ao menos dois alvos de toque para o corpo.
  // Quando não couberem, o topo e as ações acompanham a mesma rolagem, sem remontar o campo.
  const rolarTudo = alturaUtil > 0 && alturaUtil < alturaTopo + alturaAcoes + 2 * ALVO_TOQUE;
  const topo = (
    <View testID="order-editor-topo" onLayout={(e) => setAlturaTopo(e.nativeEvent.layout.height)}>
      {modoModal ? (
        <View style={styles.cabecalhoModal} testID="order-editor-cabecalho-modal">
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={styles.tituloModal} numberOfLines={1} accessibilityRole="header">
              {tituloEditor}
            </Text>
            <Text
              testID="order-editor-identificacao"
              style={styles.subtituloModal}
              accessibilityLabel={leituraDosCodigos(subtituloEditor.codigos, subtituloEditor.subtitulo)}>
              {subtituloEditor.codigos.erp ? <TrechosDosCodigos codigos={subtituloEditor.codigos} testID="order-editor-codigo" /> : null}
              {subtituloEditor.codigos.erp && subtituloEditor.subtitulo ? SEPARADOR_CODIGOS : null}
              {subtituloEditor.subtitulo}
            </Text>
          </View>
          <Pressionavel
            testID="order-editor-fechar"
            accessibilityRole="button"
            accessibilityLabel={`Fechar ${docEdicao}`}
            disabled={aguardandoEdicao}
            accessibilityState={{ disabled: aguardandoEdicao }}
            onPress={solicitarFechamento}
            style={styles.botaoFecharModal}
          >
            <Icon name="close" size={20} color={aguardandoEdicao ? colors.ink3 : colors.ink} strokeWidth={2.2} />
          </Pressionavel>
        </View>
      ) : (
        <CabecalhoTela
          testID="order-editor-cabecalho"
          titulo={tituloEditor}
          {...subtituloEditor}
          subtituloCompleto
          voltar={
            editId
              ? { label: 'Pedido', fallback: hrefPedido(editId), aoVoltar: pedirSaidaDaEdicao }
              : {
                  label: origem === 'cliente' ? 'Cliente' : 'Voltar',
                  fallback: origem === 'cliente' ? hrefFichaDoCliente(customerId) : hrefPedidos(),
                  aoVoltar: () => pedirSaida(() => sairDoPedido()),
                }
          }
        />
      )}
      {!sent ? <Abas abas={abas} valor={aba} onChange={irParaAba} testID="abas-pedido" /> : null}
    </View>
  );

  const erroVisivel = retornoIa?.erro ?? error;
  const avisoDeErro = erroVisivel ? (
    <Banner icon="alert" tone="danger" testID="order-error" anunciar>{erroVisivel}</Banner>
  ) : null;

  const corpo = (
    <View key="corpo" style={styles.corpo}>
        {retornoIa?.erro ? avisoDeErro : null}
        {alertasIa.length > 0 ? <AreaAlertas alertas={alertasIa} testID="area-alertas-ia" /> : null}
        {!sent ? <AreaAlertas alertas={alertasNaAba(aba, alertasDoTopo)} aoTocar={(a) => {
          const v = a.vai_para;
          irParaAba(v && 'aba' in v ? idDaAba(v.aba) : 'itens');
          if (v && 'item' in v) setPopupId(v.item);
        }} /> : null}

        {sent?.kind === 'queued' ? (
          <Banner testID="banner-saved">
            <Strong>{avisoSalvoNoAparelho(sent.snapshot.rascunho.tipo === 'orcamento' ? 'orcamento' : 'pedido').titulo}</Strong>
          </Banner>
        ) : sent?.kind === 'sent' ? (
          <SentCard order={sent.order} tipo={sent.snapshot.rascunho.tipo === 'orcamento' ? 'orcamento' : 'pedido'} precoData={precoData} />
        ) : null}

        {!sent && aba === 'venda' ? (
          <AbaVenda
            emNome={emNomeLivre ? <CampoEmNomeDe opcoes={opcoesDoEmNome} valor={draft.vendedor_em_nome_id ?? null} falta={faltaDoVendedor} onChange={(id) => updateDraft(customerId, (d) => ({ ...d, vendedor_em_nome_id: id, vendedor_em_nome_nome: opcoesDoEmNome.find((o) => o.id === id)?.nome ?? null }))} /> : null}
            clienteLinhas={[
              ...(enderecoPrincipal ? [{ rotulo: 'Endereço', valor: textoDoEndereco(enderecoPrincipal) }] : []),
              ...(documento ? [documento] : []),
            ]}
            pagamento={<CardPagamento rascunho={draft} formas={formas} prazos={prazos} cliente={limites} legado={opcoesLegado} onRascunho={emTrocaDePagamento} faltaForma={faltaDoCampo('forma')} faltaPrazo={faltaDoCampo('prazo')} />}
            credito={credito}
            sincronizadoEm={app.sincronizadoEm}
            agora={new Date()}
            tz={tz}
            semSinal={offline}
          />
        ) : null}

        {!sent && aba === 'itens' ? (
          <>
            {/* T-0165: Desc./Acrésc. geral no topo; os itens do pedido aparecem só no Resumo e como ✓ na lista (busca vazia) */}
            <DescontoGeral contarComOutroAjuste={(g) => linhasComOutroAjuste(chavesDasLinhas(draft.lines), draft.ajustes ?? {}, g).length} contarDiferentes={(g) => linhasDiferentesDoGeral(chavesDasLinhas(draft.lines), draft.ajustes ?? {}, g).length} semItens={chavesDasLinhas(draft.lines).length === 0} aoAplicar={aplicarGeral} />
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <CampoBusca valor={query} onChange={setQuery} onLimpar={() => setQuery('')} rotuloLimpar="Limpar busca" placeholder={veiculoDisponivel ? TEXTOS_VEICULO.placeholderBusca : 'Código, descrição ou veículo'} dica={veiculoDisponivel ? TEXTOS_VEICULO.dicaBusca : undefined} rotuloAcessivel="Buscar produto" testID="product-search" />
              </View>
              {veiculoDisponivel ? <BotaoFiltro icone="carro" rotulo={leituraDoBotaoVeiculo(veiculo?.rotulos ?? null)} ativo={veiculoAtivo} onPress={() => setFolhaVeiculoAberta(true)} testID="botao-veiculo" /> : null}
              {catalogoNoPedido ? <BotaoFiltro icone="pacote" rotulo="Catálogo" onPress={() => void abrirCatalogo().catch(() => avisoRodape.mostrar({ tom: 'erro', texto: 'Falha ao abrir o catálogo.' }))} testID="itens-catalogo" /> : null}
            </View>
            {veiculoAtivo && veiculo ? (
              <LinhaEtiquetas>
                <EtiquetaFiltro texto={veiculo.rotulos.curto} rotuloRemover={leituraDaEtiquetaVeiculo(veiculo.rotulos)} onRemover={() => setVeiculo(null)} testID="etiqueta-veiculo" />
              </LinhaEtiquetas>
            ) : null}
            {buscando ? (
              erroBusca ? (
                <EstadoVazio titulo="Busca indisponível" texto={MENSAGEM_ERRO_BUSCA} testID="busca-erro" />
              ) : veiculoAtivo && resultadosDaBusca === null ? null : results.length === 0 ? (
                veiculoAtivo ? (
                  <EstadoVazio icone="search" titulo={textoEfetivo ? TEXTOS_VEICULO.nadaEncontradoPara(textoEfetivo) : TEXTOS_VEICULO.semFiltros} acao={{ rotulo: TEXTOS_VEICULO.tirar, onPress: () => setVeiculo(null), testID: 'tirar-veiculo' }} testID="veiculo-sem-resultado" />
                ) : (
                  <SemResultadoDaBusca busca={query} sugestao={buscaCatalogo?.sugestao ?? null} aoBuscar={setQuery} />
                )
              ) : (
                <>
                  <ResultadosDaBusca produtos={results} medidasDe={medidasDe} noPedido={idsNoPedido} serveEm={serveEmPorId} aoAdicionar={setPopupId} comFoto={comFoto} aoAbrirFoto={(id) => void abrirFoto(id)} />
                  <MostrarMais pagina={paginaBusca} aoMostrarMais={() => setPaginasBusca((n) => n + 1)} />
                </>
              )
            ) : produtosDoRascunho.length === 0 ? (
              <EstadoVazio icone="search" titulo="Nenhum item ainda" texto={catalog.length === 0 ? 'Sincronize com sinal para baixar os preços.' : undefined} testID="itens-vazio" />
            ) : (
              <ResultadosDaBusca produtos={produtosDoRascunho} medidasDe={medidasDe} noPedido={idsNoPedido} aoAdicionar={setPopupId} comFoto={comFoto} aoAbrirFoto={(id) => void abrirFoto(id)} />
            )}
            <FolhaVeiculo visivel={folhaVeiculoAberta} consultar={consultarVeiculos} navegacao={NAVEGACAO_VEICULO} textos={TEXTOS_VEICULO} aplicado={veiculo?.veiculo ?? null} onAplicar={(v) => { setVeiculo(v); setFolhaVeiculoAberta(false); }} onFechar={() => setFolhaVeiculoAberta(false)} />
            <VisorDeFoto uri={fotoAberta} aoFechar={() => setFotoAberta(null)} />
            <FimDaAbaItens
              sugestoes={sugestoes}
            nomeDoProduto={(id) => byId.get(id)?.description ?? 'Produto'}
            onAdicionar={(id) => {
              const antes = { lines: draft.lines, ajustes: draft.ajustes ?? {} };
              {
                const linhas = adicionarSugestao(draft.lines, id);
                setLinhas(linhas, comGeral(linhas, draft.ajustes ?? {}));
              }
              avisoRodape.mostrar({ texto: avisoSugestaoAdicionada(byId.get(id)?.description ?? 'Produto', false), acao: { rotulo: 'Desfazer', onPress: () => setLinhas(antes.lines, antes.ajustes), testID: 'sugestao-desfazer' } });
            }}
            onTrocar={(sg) => {
              const p = byId.get(sg.produto_id);
              const medidas = p ? unidadesDoProduto(p.id, app.unidades, p.unit) : [];
              const de = medidas.find((m) => m.unidade === sg.de_unidade) ?? medidas[0];
              const antes = { lines: draft.lines, ajustes: draft.ajustes ?? {} };
              const r = aplicarTrocaDeEmbalagem(draft.lines, draft.ajustes ?? {}, sg, { unidade_base: p?.unit ?? sg.de_unidade, fator: de?.fator ?? 1 });
              setLinhas(r.lines, comGeral(r.lines, r.ajustes));
              avisoRodape.mostrar({ texto: avisoSugestaoAdicionada(nomeDaSugestao(p?.description ?? 'Produto', sg), true), acao: { rotulo: 'Desfazer', onPress: () => setLinhas(antes.lines, antes.ajustes), testID: 'sugestao-desfazer' } });
            }}
            leveMais={linhasDoLeveMais(leveMais, (chave, quantidade, texto) => {
              const antes = { lines: draft.lines, ajustes: draft.ajustes ?? {} };
              {
                const linhas = linhasNaFaixa(draft.lines, chave, quantidade);
                setLinhas(linhas, comGeral(linhas, draft.ajustes ?? {}));
              }
              avisoRodape.mostrar({ texto, acao: { rotulo: 'Desfazer', onPress: () => setLinhas(antes.lines, antes.ajustes), testID: 'leve-mais-desfazer' } });
            })}
            />
          </>
        ) : null}

        {!sent && aba === 'entrega' ? (
          <AbaEntrega rascunho={draft} clienteId={customerId} enderecos={app.enderecos} onRascunho={emRascunho} fretePadrao={fretePadrao} transportadoras={app.transportadoras} faltaTransportadora={tentou.has('entrega') && pendencias.some((p) => p.id === 'frete' && p.texto === 'Transportadora do frete FOB') ? 'Obrigatório' : null} />
        ) : null}

        {noResumo ? (
          <AbaResumo
            emNomeDe={emNomeDe}
            rascunho={rascunhoVisivel}
            clienteRazao={customer.legal_name}
            clienteCnpj={customer.cnpj}
            calculo={calculo}
            nomes={nomes}
            codigos={codigos}
            marcas={marcas}
            prazo={terms}
            endereco={enderecoEscolhido ? textoDoEndereco(enderecoEscolhido) : null}
            transportadora={nomeDaTransportadora}
            fretePadrao={fretePadrao}
            onRascunho={emRascunho}
            aoAbrirItem={setPopupId}
            botoesNovo={botoesNovo}
            botoesEdicao={botoesEdicao}
            onSalvar={aoSalvarNovo}
            onSalvarAlteracoes={comTentativa(aoSalvarAlteracoes)}
            onSalvarOrcamento={comTentativa(aoSalvarOrcamentoEditado)}
            onTransformar={comTentativa(aoTransformarEmPedido)}
            onCancelar={acaoCancelarResumo}
            salvando={acaoEmCurso === 'salvar'}
            convertendo={acaoEmCurso === 'converter'}
            somenteLeitura={Boolean(sent)}
            ocultarBotoes
            cifFilial={cifFilial}
            resumoImpostos={resumoImpostos}
          />
        ) : null}

        {retornoIa?.erro ? null : avisoDeErro}
    </View>
  );

  const acoes = (
    <View testID="order-editor-acoes" onLayout={(e) => setAlturaAcoes(e.nativeEvent.layout.height)}>
      {sent ? (
        <View style={[styles.footer, { paddingBottom: Math.max(16, insets.bottom) }]} testID="order-editor-rodape-fixo">
          <Botao
            testID="send-order-done"
            nivel="principal"
            quebrarLinha
            rotulo={modoModal ? 'Fechar' : 'Ir para Pedidos'}
            onPress={() => (modoModal ? (onConcluir ? onConcluir({}) : sairDoPedido()) : irParaPedidos())}
          />
        </View>
      ) : noResumo ? (
        <View style={[styles.footer, { paddingBottom: Math.max(BARRA_DE_ACOES.respiro.baixoMinimo, insets.bottom) }]} testID="order-editor-rodape-fixo">
          {/* No acesso direto ao Resumo, o bloqueio ainda não tem a linha clicável de Alertas. */}
          {botoesNovo?.salvar.motivo && !pendenciasEmAlertas.some((p) => p.id === 'sem-item') ? (
            <Pressionavel
              testID="salvar-pedido-motivo"
              accessibilityRole="link"
              accessibilityHint="Abre a aba Itens"
              style={styles.motivoSalvar}
              onPress={() => irParaAba('itens')}>
              <Text style={styles.textoMotivoSalvar}>{botoesNovo.salvar.motivo}</Text>
            </Pressionavel>
          ) : null}
          <BotoesDoResumoView
            botoesNovo={botoesNovo}
            botoesEdicao={botoesEdicao}
            salvando={acaoEmCurso === 'salvar'}
            convertendo={acaoEmCurso === 'converter'}
            onSalvar={aoSalvarNovo}
            onSalvarAlteracoes={comTentativa(aoSalvarAlteracoes)}
            onSalvarOrcamento={comTentativa(aoSalvarOrcamentoEditado)}
            onTransformar={comTentativa(aoTransformarEmPedido)}
            onCancelar={acaoCancelarResumo}
          />
        </View>
      ) : (
        <View style={[styles.footer, { paddingBottom: Math.max(BARRA_DE_ACOES.respiro.baixoMinimo, insets.bottom) }]} testID="order-editor-rodape-fixo">
          {aba === 'itens' && mostrarSugestaoIa ? (
            <View style={{ gap: 8 }} testID="itens-acoes-rodape">
              {avisoOfflineIa ? (
                <Text style={t.small} testID="itens-sugestao-ia-offline">
                  {avisoOfflineIa}
                </Text>
              ) : null}
              <BotaoIaEstrelas
                testID="itens-gerar-sugestao-ia"
                nivel="secundario"
                alto
                quebrarLinha
                rotulo={sugerindoIa ? 'Gerando sugestão…' : 'Gerar sugestão com IA'}
                ocupado={sugerindoIa}
                desligado={offline || sugerindoIa}
                onPress={() => void gerarSugestaoIa()}
              />
            </View>
          ) : null}
          <View style={barra.linha}>
            <Botao testID="avancar" nivel="principal" rotulo="Avançar" quebrarLinha style={barra.botao} onPress={() => {
              setTentou((t) => new Set([...t, aba as AbaDoPedido]));
              irParaAba(proximaAbaDoPedido(aba));
            }} />
            {modoModal ? (
              <Botao testID="order-editor-rodape-cancelar" rotulo="Cancelar" alto quebrarLinha style={barra.botao} desligado={aguardandoEdicao} onPress={solicitarFechamento} />
            ) : null}
          </View>
        </View>
      )}

    </View>
  );

  return (
    <View style={styles.root}>
      <AcimaDoTeclado>
        <View style={styles.root} testID="order-editor-area" onLayout={(e) => setAlturaUtil(e.nativeEvent.layout.height)}>
          {rolarTudo ? null : topo}
          <ScrollView
            ref={rolagem.ref}
            onScroll={rolagem.onScroll}
            onFocus={rolagem.onFocus}
            onLayout={(e) => {
              if (rolarTudo || e.nativeEvent.layout.height >= 2 * ALVO_TOQUE) rolagem.onLayout();
            }}
            scrollEventThrottle={32}
            style={!sent && (aba === 'itens' || aba === 'entrega') ? styles.rolagemAjustada : undefined}
            keyboardShouldPersistTaps="handled"
            testID="new-order"
          >
            {rolarTudo ? topo : null}
            {corpo}
            {rolarTudo ? acoes : null}
          </ScrollView>
          {rolarTudo ? null : acoes}
          <AvisoRodape {...avisoRodape.props} respiroInferior={rolarTudo ? 0 : Math.max(84, alturaAcoes)} {...(avisoRodape.props.chave === chaveDaRemocao ? { duracaoMs: AVISO_ITEM_REMOVIDO.duracao_ms } : {})} />
        </View>
      </AcimaDoTeclado>

      {popupId && popupProduto && !sent ? (
        <FolhaDoItem
          key={popupId}
          produto={popupProduto}
          medidas={unidadesDoProduto(popupId, app.unidades, popupProduto.unit)}
          lines={draft.lines}
          ajustes={draft.ajustes ?? {}}
          geral={geralAplicado}
          percentualAjusteBp={percentualAjusteBp}
          previsaoChegada={previsaoDoPopup}
          similares={similaresDoPopup}
          onTrocarSimilar={(similarId) => {
            const proximas = trocarProdutoPorSimilarNoRascunho(draft.lines, popupId, similarId);
            setLinhas(proximas, comGeral(proximas, draft.ajustes ?? {}));
            setPopupId(similarId);
          }}
          previa={(lines, ajustes) =>
            politica
              ? calcularPedido({ ...baseDoCalculo(draft), lines, ajustes, desconto_pct: 0, acrescimo_pct: 0, politica })
              : null
          }
          onConfirmar={(estado) => {
            const r = aplicarItemNoRascunho(draft.lines, draft.ajustes ?? {}, popupId, unidadesDoProduto(popupId, app.unidades, popupProduto.unit), estado, ambiente.fracaoLiberada());
            setLinhas(r.lines, r.ajustes);
            setPopupId(null);
          }}
          onRemover={() => {
            const antes = { lines: draft.lines, ajustes: draft.ajustes ?? {} };
            const r = aplicarItemNoRascunho(draft.lines, draft.ajustes ?? {}, popupId, unidadesDoProduto(popupId, app.unidades, popupProduto.unit), null);
            setLinhas(r.lines, r.ajustes);
            setPopupId(null);
            // §5.8: sem pergunta; Desfazer por 5 s devolve o item com a embalagem, a quantidade e o ajuste
            setChaveDaRemocao((avisoRodape.props.chave ?? 0) + 1);
            avisoRodape.mostrar({ texto: AVISO_ITEM_REMOVIDO.texto, acao: { rotulo: AVISO_ITEM_REMOVIDO.desfazer, onPress: () => setLinhas(antes.lines, antes.ajustes), testID: 'item-removido-desfazer' } });
          }}
          onFechar={() => setPopupId(null)}
        />
      ) : null}

      <Dialogo
        visivel={perguntaAlcada !== null}
        titulo={PERGUNTA_DA_ALCADA.titulo}
        cancelar={{ rotulo: PERGUNTA_DA_ALCADA.voltar, onPress: () => setPerguntaAlcada(null), testID: 'alcada-voltar' }}
        confirmar={{
          rotulo: PERGUNTA_DA_ALCADA.enviar,
          testID: 'alcada-enviar',
          onPress: () => {
            const seguir = perguntaAlcada?.seguir;
            setPerguntaAlcada(null);
            seguir?.();
          },
        }}
        testID="pergunta-alcada"
      />
      <FolhaSaidaDoPedido
        visivel={saidaAberta}
        tipoEdicao={editandoTipo}
        opcoes={opcoesDaSaida({ cliente: situacaoCliente, pre_venda_ligada: app.preVendaLigada })}
        onAcao={aoEscolherNaSaida}
      />
      {botoesNovo ? (
        <FolhaDeOpcoes
          visivel={escolhaDoSalvar}
          titulo={botoesNovo.escolha.titulo}
          opcoes={(['orcamento', 'pedido'] as const).filter((q) => botoesNovo.escolha[q].visivel).map((q) => ({ id: q, rotulo: botoesNovo.escolha[q].rotulo, testID: `salvar-como-${q}` }))}
          onEscolher={(id) => executarSalvar(id as QualSalvar)}
          onFechar={() => setEscolhaDoSalvar(false)}
          testID="folha-salvar"
        />
      ) : null}
    </View>
  );
}

function SentCard({ order, tipo, precoData }: { order: OrderDetail; tipo: 'pedido' | 'orcamento'; precoData: string }) {
  const b = statusBadge(order.status);
  const c = confirmacaoDoEnvio({ tipo, numero: order.number, status: order.status, preco_data: precoData, pending_reason: order.pending_reason, rejection_reason: order.rejection_reason });
  return (
    <View style={styles.sent} testID="sent-card">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Icon name="check" size={18} color={colors.success} strokeWidth={2.4} />
        <Text style={[t.bodyStrong, { color: colors.success }]}>{c.titulo}</Text>
        {c.mostrarStatus ? <Badge label={b.label} fg={b.fg} bg={b.bg} /> : null}
      </View>
      {c.nota ? <Text style={[t.small, { color: colors.ink }]}>{c.nota}</Text> : null}
      <Botao testID="ver-pedido-enviado" quebrarLinha rotulo={tipo === 'orcamento' ? 'Ver orçamento' : 'Ver pedido'} onPress={() => router.navigate(hrefPedido(order.id) as never)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ground },
  corpo: { paddingTop: 12, paddingHorizontal: 12, paddingBottom: 16, gap: 12 },
  camadaModal: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 40,
    elevation: 24,
    backgroundColor: colors.scrim,
  },
  superficieModal: {
    flex: 1,
    backgroundColor: colors.ground,
    borderTopLeftRadius: radius.folha,
    borderTopRightRadius: radius.folha,
    overflow: 'hidden',
    ...shadow.folha,
  },
  alcaModal: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.lineStrong,
    marginTop: 8,
    marginBottom: 4,
  },
  avisoModal: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  cabecalhoModal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.lineSoft,
  },
  tituloModal: { ...fonte.bold, fontSize: 18, color: colors.ink },
  subtituloModal: t.sub,
  botaoFecharModal: {
    width: ALVO_TOQUE,
    height: ALVO_TOQUE,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  motivoSalvar: { minHeight: ALVO_TOQUE, justifyContent: 'center' },
  textoMotivoSalvar: { ...t.sub, color: colors.accentInk, textAlign: 'center', textDecorationLine: 'underline' },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.lineSoft },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 14, minHeight: 56 },
  prod: { gap: 6, paddingVertical: 12, paddingHorizontal: 14 },
  qtyBtn: { width: 48, height: 48, borderRadius: 10, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  qty: { width: 44, height: 48, textAlign: 'center', ...fonte.semibold, fontSize: 16, color: colors.ink, fontVariant: ['tabular-nums'], padding: 0 },
  step: { width: 44, height: 44, borderRadius: radius.md, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  pctBox: { flex: 1, height: 44, borderRadius: radius.md, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  pctInput: { flex: 1, minWidth: 0, height: 42, textAlign: 'right', ...fonte.semibold, fontSize: 18, color: colors.ink, padding: 0 },
  pctSuffix: { flex: 1, ...fonte.semibold, fontSize: 18, color: colors.ink2, marginLeft: 2 },
  segment: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  segItem: { flexGrow: 1, minWidth: 72, paddingHorizontal: 10, height: 48, borderRadius: 10, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  segText: { ...fonte.semibold, fontSize: 14, color: colors.ink },
  sent: { backgroundColor: colors.successBg, borderRadius: radius.lg, padding: 12, gap: 8 },
  // O corpo ocupa só o conteúdo até o limite da janela. Depois disso, apenas a lista rola.
  rolagemAjustada: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  footer: { flexShrink: 0, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: BARRA_DE_ACOES.respiro.topo, paddingHorizontal: 16, gap: BARRA_DE_ACOES.respiro.entre },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  sumLabel: { ...fonte.body, fontSize: 14, color: colors.ink2 },
  sumValue: { ...fonte.body, fontSize: 14, color: colors.ink, fontVariant: ['tabular-nums'] },
  total: { ...fonte.semibold, fontSize: 22, color: colors.ink, fontVariant: ['tabular-nums'] },
});
