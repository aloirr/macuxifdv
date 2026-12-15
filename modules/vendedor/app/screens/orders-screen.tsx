/**
 * Pedidos: busca e filtro na linha clara do cabeçalho e criação (+ Novo pedido / Gerar orçamento com IA)
 * logo abaixo, mantendo a faixa azul somente com o título. No Gestão, a folha de filtro traz o seletor de vendedor.
 * Abaixo ficam os totais e as situações, incluindo pedidos na fila do aparelho. A busca ignora o período e procura em toda a janela
 * de 90 dias do aparelho. O período fora dessa janela (inteiro ou em parte) consulta o servidor, com sinal.
 * RN-CORE-23 (T-0054): sem consulta periódica própria. Ao abrir a tela só relê o aparelho; o pull vem do motor de sync da
 * plataforma (a cada `sync_auto_min`, ao abrir o app e ao voltar ao primeiro plano depois de 30 min); puxar = Sincronizar.
 */
import { formatBRL } from '@macuxi/comum';
import { SePode, useAmbiente, usePode, useVisaoShell } from '@macuxi/platform-sdk/react';
import { ALVO_TOQUE, Badge, Botao, BotaoFiltro, CABECALHO, CabecalhoTela, CampoBusca, Card, Chip, colors, Dialogo, Empty, EtiquetaFiltro, FolhaPeriodo, Icon, LinhaAtalho, ListaSuspensa, Pressionavel, radius, relativeWhen, rotuloComContador, Selo, SeloAtualizacao, type as t, useAtualizacaoAutomatica } from '@macuxi/ui/mobile';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import {
  chipsComAtivo,
  contarPorSituacao,
  destacarTrecho,
  type TrechoDoTexto,
  deslocarPeriodo,
  diasComPedido,
  filtrarLista,
  itemNaSituacao,
  normalizarTexto,
  periodoDe,
  periodoForaDaJanela,
  periodoParcialNaJanela,
  situacaoEfetiva,
  type ItemDaBusca,
  type Periodo,
  type SituacaoDaLista,
} from '../../domain/busca-periodo';
import { ajudaDaJanela, ATALHO_PADRAO, ATALHOS_DE_PERIODO, atalhoEmVigor, contarFiltros, ehAtalhoDePeriodo, escolhaEmVigor, periodoDaEscolha, periodoDoAtalho, textoDaEtiquetaDoPeriodo } from '../../domain/filtro-periodo';
import { filtrarPorVendedor, opcoesDeVendedor, TODOS_OS_VENDEDORES } from '../../domain/filtro-vendedor';
import { ROTULO_A_FATURAR } from '../../domain/resumo-inicio';
import { validadeOrcamentoDias } from '../../domain/orcamento';
import { pedidoAFaturar } from '../../domain/resumo-inicio';
import { orcamentoEmAberto } from '../../domain/resumo-inicio';
import { pedidoEnviado, resumoDePedidos } from '../../domain/resumo-pedidos';
import { CardsDePedidos, type CardDePedidos } from '../components/cards-pedidos';
import { relogioReal } from '@macuxi/comum/relogio';
import { caminhoDaConsultaPorPeriodo, estadoDaConsulta, juntarServidorComAparelho, pedidosDaConsulta, resumoDaBusca, rotuloRemoverVendedor, situacaoAoEscolherPeriodo, textoDoVazio, PAGINAS_MAXIMAS_DA_CONSULTA } from '../lib/consulta-periodo';
import { periodoSemPedidos } from '../lib/cards-pedidos';
import { razaoDaBusca } from '../lib/lista-pedidos';
import { trechosDoNumero } from '../lib/destaque-numero';
import { seloDaLinha } from '../lib/selo-lista';
import { pegarAvisoPendente } from '../lib/aviso-pendente';
import { statusBadgeDaLinha } from '../lib/order-status';
import { TEXTOS_RASCUNHOS } from '../lib/rascunhos-lista';
import type { PedidoDaLista } from '../lib/pedidos';
import { rascunhosDaTela, rascunhosSalvosComoPedidos } from '../lib/rascunhos-salvos';
import { PedidosPage, type Order } from '../../contracts';
import { irParaPedido, irParaRascunhos } from '../rotas';
import { AvisoRapido, useAviso } from '../components/aviso';
import { DeleteOrderSheet } from '../components/order-sheets';
import { FolhaDeOpcoes } from '../components/folha-de-opcoes';
import { acoesDaLinha, apresentacaoDaIa, opcoesDaFolhaDeAcoes, rotuloAcessivelDoBotaoAcoes, tituloDaFolhaDeAcoes } from '../lib/acoes-da-lista';
import { AVISO_NA_FILA_SEM_SINAL, AVISO_PEDIDO_ENVIADO } from '../lib/salvar-na-fila';
import { avisoDeCancelamento } from '../lib/textos-pedido';
import { PERGUNTA_DA_ALCADA } from '../../domain/botoes-resumo';
import { errorMessage } from '../lib/erros';
import type { AcaoDaLista } from '../../domain/acoes-da-lista';
import { RascunhoOrcamentoIaRespostaSchema, StatusIaUsuarioRespostaSchema, type StatusIaUsuarioResposta } from '@macuxi/platform-sdk';
import { podeExibirBotaoOrcamentoIa, podeExibirNovoPedido } from '../../domain/assistente-ia';
import { FolhaNovoPedidoInicial } from '../components/folha-novo-pedido-inicial';
import { BotaoIaEstrelas } from '../components/icone-ia-estrelas';
import { ModalOrcamentoIaMobile } from '../components/modal-orcamento-ia';
import type { ResultadoCancelamento } from '../lib/acoes-pedido';
import { useVendedor } from '../state/use-vendedor';
import { FolhaEditorPedido, type ParamsEditorPedido } from './new-order-screen';

type Situacao = SituacaoDaLista | 'decide' | 'a_faturar' | 'card_orc' | 'card_env';

export default function OrdersScreen() {
  const app = useVendedor();
  const { width, fontScale } = useWindowDimensions();
  const { dados, rascunhosDaLista, pedidos: pedidosDoApp, vendedor, preVendaLigada, tz, offline, atualizarPedidos: refreshOrders, aguardandoMinhaDecisao } = app;
  // Gestão (supervisor/gerente): lista da equipe com a aba "Para aprovar" primeiro (T-0029 §8); o Campo é do vendedor
  const gestao = useVisaoShell().app === 'gestao';
  const paraDecidir = useMemo(() => new Set(aguardandoMinhaDecisao.map((p) => p.id)), [aguardandoMinhaDecisao]);
  const ambiente = useAmbiente();
  const avisos = useAviso();
  // RN-VEN-48: ações de cada item (permissões do perfil; promotor nunca vê, regra 7)
  const podeCriar = usePode('pedido.criar');
  const podeEditar = usePode('pedido.editar');
  const podeCancelar = usePode('pedido.cancelar');
  const pode = useMemo(() => ({ criar: podeCriar, editar: podeEditar, cancelar: podeCancelar }), [podeCriar, podeEditar, podeCancelar]);
  const [statusIa, setStatusIa] = useState<StatusIaUsuarioResposta | null>(null);
  const [novoPedidoAberto, setNovoPedidoAberto] = useState(false);
  const [editorModal, setEditorModal] = useState<ParamsEditorPedido | null>(null);
  const [iaAberta, setIaAberta] = useState(false);
  // Regra 7 inegociável: promotor nunca vê "Novo pedido" nem "Gerar orçamento com IA"
  const mostrarNovoPedido = podeExibirNovoPedido({
    perfil: app.perfil,
    podeCriar,
  });
  const acessoIa = podeExibirBotaoOrcamentoIa({
    perfil: app.perfil,
    disponivel: Boolean(statusIa?.disponivel),
    podeCriar,
  });
  // A última geração continua disponível para revisão até fechar a prévia.
  const mostrarBotaoIa = acessoIa && Boolean(statusIa && statusIa.usado_mes < statusIa.limite_mes);
  useEffect(() => {
    if (!app.v1 || !mostrarNovoPedido || offline || !ambiente.online()) return;
    let cancelado = false;
    void ambiente.http
      .requisitar<unknown>('GET', '/vendedor/orcamentos/ia/status')
      .then((res) => {
        if (!cancelado) setStatusIa(StatusIaUsuarioRespostaSchema.parse(res));
      })
      .catch(() => {
        // Sem IA habilitada ou sem sinal: o botão IA permanece oculto sem afetar o fluxo offline
      });
    return () => {
      cancelado = true;
    };
  }, [app.v1, mostrarNovoPedido, offline, ambiente]);
  const [acoesDe, setAcoesDe] = useState<PedidoDaLista | null>(null);
  // a folha fica montada para a animação de saída: segura o último item enquanto fecha
  const ultimoDaFolha = useRef<PedidoDaLista | null>(null);
  if (acoesDe) ultimoDaFolha.current = acoesDe;
  const daFolha = acoesDe ?? ultimoDaFolha.current;
  const [excluirDe, setExcluirDe] = useState<PedidoDaLista | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [erroExcluir, setErroExcluir] = useState<string | null>(null);
  // Editar, Duplicar e Converter correm um por vez (a leitura do rascunho e a ida ao servidor); o duplo toque no Enviar é do hook (`enviandoSalvos`)
  const emAcao = useRef(false);
  // RN-VEN-10 / RN-VEN-48: o pedido salvo acima da alçada espera o "Enviar" da pergunta antes de entrar na fila
  const [perguntaAlcadaDe, setPerguntaAlcadaDe] = useState<PedidoDaLista | null>(null);
  const executarAcao = async (acao: AcaoDaLista, o: PedidoDaLista, confirmouAlcada = false) => {
    const trava = acao === 'editar' || acao === 'duplicar' || acao === 'converter';
    if (trava) {
      if (emAcao.current) return;
      emAcao.current = true;
    }
    setAcoesDe(null);
    try {
      if (acao === 'excluir') {
        setErroExcluir(null);
        setExcluirDe(o);
      } else if (acao === 'editar' && o.status === 'draft') {
        // APP-UI-02: abre o editor modal 4 abas sobre a lista preservando busca, filtros e rolagem
        setEditorModal({ customerId: o.customer_id, rascunhoId: o.id, emNomeLivre: gestao, origem: 'pedidos' });
      } else if (acao === 'duplicar' && o.status === 'draft') {
        // RN-VEN-48: Duplicar do salvo cria outro rascunho (chave nova) e abre no editor modal; ao salvar, vira mais um salvo
        const r = await app.duplicarPedidoSalvo(o.id);
        setEditorModal({ customerId: r.customerId, rascunhoId: r.chave, emNomeLivre: gestao, origem: 'pedidos' });
      } else if (acao === 'editar' || acao === 'duplicar') {
        const r = await app.prepararRascunhoDoPedido(o.id, acao === 'editar' ? 'edit' : 'duplicate');
        setEditorModal(acao === 'editar' ? { customerId: r.customerId, editId: o.id, origem: 'pedidos' } : { customerId: r.customerId, rascunhoId: r.chave, emNomeLivre: gestao, origem: 'pedidos' });
      } else if (acao === 'converter') {
        const r = await app.converterOrcamento(o.id);
        if (r.kind === 'sent') irParaPedido(r.order.id);
        else avisos.mostrar(AVISO_NA_FILA_SEM_SINAL);
      } else {
        // enviar: o pedido salvo vai pela fila offline (sem sinal, entra na fila e nada se perde)
        const r = await app.enviarPedidoSalvo(o.id, confirmouAlcada);
        if (r.kind === 'pergunta_alcada') setPerguntaAlcadaDe(o);
        // 2º toque com o 1º em curso: ignorado, sem aviso
        else if (r.kind !== 'em_envio') avisos.mostrar(r.kind === 'sent' ? AVISO_PEDIDO_ENVIADO : AVISO_NA_FILA_SEM_SINAL);
      }
    } catch (e) {
      avisos.mostrar(errorMessage(e), 'erro');
    } finally {
      if (trava) emAcao.current = false;
    }
  };
  const confirmarExclusao = async (motivo: string) => {
    if (!excluirDe) return;
    setExcluindo(true);
    setErroExcluir(null);
    try {
      let resultado: ResultadoCancelamento | 'rascunho_excluido';
      if (excluirDe.status === 'draft') {
        await app.descartarRascunho(excluirDe.id);
        resultado = 'rascunho_excluido';
      } else {
        resultado = await app.excluirPedido(excluirDe.id, motivo);
      }
      setExcluirDe(null);
      avisos.mostrar(avisoDeCancelamento({ resultado, ehOrcamento: excluirDe.tipo === 'orcamento' }));
    } catch (e) {
      setErroExcluir(errorMessage(e));
    } finally {
      setExcluindo(false);
    }
  };
  const [situacao, setSituacao] = useState<Situacao | null>(null);
  const [busca, setBusca] = useState('');
  // T-0077: seletor de vendedor só no Gestão; o filtro vale antes da busca, do período, dos chips e do resumo
  const [vendedorId, setVendedorId] = useState(TODOS_OS_VENDEDORES);
  const [folhaAberta, setFolhaAberta] = useState(false);
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDe('mes', new Date(), tz));
  // T-0076: os cards do Início abrem a lista já filtrada (`?filtro=orcamentos|a_faturar`), sem período, na janela toda do aparelho
  const { filtro: filtroDoInicio } = useLocalSearchParams<{ filtro?: string }>();
  const [semPeriodo, setSemPeriodo] = useState(false);
  useEffect(() => {
    if (filtroDoInicio === 'a_faturar') setSituacao('a_faturar');
    else return;
    setSemPeriodo(true);
  }, [filtroDoInicio]);
  // RN-CORE-23: puxar para baixo = Sincronizar; o spinner é só do puxar (o sync do agendador não gira a lista); depois de cada sync relê o aparelho
  const auto = useAtualizacaoAutomatica({ tz });
  // T-0077 item 6: período fora dos 90 dias do aparelho = consulta ao servidor (com sinal); sem sinal, 'Disponível com conexão'
  const [consulta, setConsulta] = useState<{ chave: string; itens: PedidoDaLista[]; estado: 'carregando' | 'ok' | 'erro'; cortada?: boolean } | null>(null);
  const [tentativa, setTentativa] = useState(0);

  // RN-CORE-23: ao focar, só relê o aparelho (sem rede, sem timer)
  useFocusEffect(
    useCallback(() => {
      const aviso = pegarAvisoPendente();
      if (aviso) avisos.mostrar(aviso);
      void refreshOrders();
    }, [refreshOrders, avisos]),
  );

  const agora = new Date();
  // T-0141 (RN-VEN-39, spec F.1): a linha "Rascunhos (n)" só aparece com 1 ou mais; Gestão e Campo (pedido em nome) iguais
  // RN-VEN-48: o pedido salvo (rascunho com "salvo_em") entra na lista como "draft" para o menu da linha (Enviar, Editar, Duplicar, Excluir); sem duplicar por id
  const linhasDosRascunhos = useMemo(() => rascunhosDaLista(new Date()), [rascunhosDaLista, dados.rascunhos]);
  const orders = useMemo(() => {
    if (!gestao && !vendedor) return pedidosDoApp;
    const salvos = rascunhosSalvosComoPedidos({ linhas: linhasDosRascunhos, rascunhos: dados.rascunhos, vendedor: vendedor ?? null, emNome: gestao, idsNaLista: new Set(pedidosDoApp.map((p) => p.id)) });
    return salvos.length > 0 ? [...salvos, ...pedidosDoApp] : pedidosDoApp;
  }, [gestao, vendedor, pedidosDoApp, linhasDosRascunhos, dados.rascunhos]);
  // RN-VEN-35/48: documento da equipe que não está no aparelho: nenhuma ação (no Gestão só o pedido salvo em nome do vendedor tem Ações)
  const ehDoAparelho = (p: PedidoDaLista) => !gestao || p.status === 'draft';
  const totalRascunhos = useMemo(() => rascunhosDaTela(linhasDosRascunhos, dados.rascunhos).length, [linhasDosRascunhos, dados.rascunhos]);
  const razaoDe = useMemo(() => new Map(dados.clientes.map((c) => [c.id, c.legal_name])), [dados.clientes]);
  const opcoes = useMemo(() => (gestao ? opcoesDeVendedor(orders) : []), [gestao, orders]);
  const vendedorAtivo = gestao && opcoes.some((o) => o.id === vendedorId) ? vendedorId : TODOS_OS_VENDEDORES;
  const nomeDoVendedor = vendedorAtivo !== TODOS_OS_VENDEDORES ? (opcoes.find((o) => o.id === vendedorAtivo)?.nome ?? 'Vendedor') : null;
  const buscando = normalizarTexto(busca) !== '';
  const fora = !buscando && !semPeriodo && periodoForaDaJanela(periodo, agora, tz);
  const semSinal = offline || !ambiente.online();
  // T-0090: período que sai da janela do aparelho (inteiro ou em parte) consulta o servidor, com sinal; sem sinal, a parte parcial mostra o que o aparelho tem
  const parcial = !buscando && !semPeriodo && periodoParcialNaJanela(periodo, agora, tz);
  const modoConsulta = parcial && !semSinal ? 'consultar' : estadoDaConsulta({ fora, offline: semSinal });
  const chaveConsulta = `${periodo.tipo}:${periodo.valor}`;
  useEffect(() => {
    if (modoConsulta !== 'consultar') return;
    let cancelado = false;
    setConsulta({ chave: chaveConsulta, itens: [], estado: 'carregando' });
    void (async () => {
      try {
        const todos: Order[] = [];
        let cortada = false;
        let cursor: string | null = null;
        for (let pagina = 0; pagina < PAGINAS_MAXIMAS_DA_CONSULTA; pagina++) {
          const r = PedidosPage.parse(await ambiente.http.requisitar('GET', caminhoDaConsultaPorPeriodo(periodo, cursor)));
          todos.push(...r.itens);
          cursor = r.proximo_cursor;
          if (!cursor) break;
          if (pagina === PAGINAS_MAXIMAS_DA_CONSULTA - 1) cortada = true;
        }
        if (!cancelado) setConsulta({ chave: chaveConsulta, itens: pedidosDaConsulta(todos), estado: 'ok', cortada });
      } catch {
        if (!cancelado) setConsulta({ chave: chaveConsulta, itens: [], estado: 'erro' });
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [modoConsulta, chaveConsulta, tentativa]);
  const doServidor = modoConsulta === 'consultar' && consulta?.chave === chaveConsulta ? consulta : null;
  // T-0090: fora inteiro = só o servidor; em parte = servidor + aparelho (a fila e as edições locais têm prioridade, sem duplicar por id)
  const semResposta = fora && doServidor?.estado !== 'ok';
  const fonte = useMemo(
    () => (doServidor?.estado === 'ok' ? (fora ? doServidor.itens : juntarServidorComAparelho(doServidor.itens, orders)) : orders),
    [doServidor, fora, orders],
  );
  const doVendedor = useMemo(() => (gestao ? filtrarPorVendedor(fonte, vendedorAtivo) : fonte), [gestao, fonte, vendedorAtivo]);
  const itens = useMemo(
    () =>
      doVendedor.map(
        (o): ItemDaBusca & { pedido: PedidoDaLista } => ({
          id: o.id,
          numero: o.number,
          nome_fantasia: o.customer_name,
          razao_social: razaoDe.get(o.customer_id) ?? '',
          tipo: o.tipo,
          status: o.status,
          local: o.local,
          total_cents: o.total_cents,
          emitido_em: o.received_at,
          status_alterado_em: o.status_changed_at !== undefined ? o.status_changed_at : o.updated_at || null,
          pedido: o,
        }),
      ),
    [doVendedor, razaoDe],
  );
  // RF-VEN-05: texto na busca ignora o período; o card do Início também (janela toda do aparelho)
  const base = useMemo(
    () => (semPeriodo && !buscando ? itens : filtrarLista(itens, { periodo, busca, tz })),
    [itens, periodo, busca, tz, semPeriodo, buscando],
  );
  const contagem = useMemo(() => contarPorSituacao(base), [base]);
  // V9: busca por id em Map (era um find dentro do map de cada linha, O(n²))
  const pedidoPorId = useMemo(() => new Map(itens.map((i) => [i.id, i.pedido])), [itens]);
  const aFaturar = useMemo(() => itens.filter(pedidoAFaturar), [itens]);
  // V1: o card do Início conta só os orçamentos em aberto (RN-VEN-18); a lista aberta por ele usa a mesma função
  const diasValidade = validadeOrcamentoDias(ambiente.parametros('vendedor'));
  const numeroDoPedido = useCallback((id: string) => pedidoPorId.get(id)?.number ?? null, [pedidoPorId]);
  // R1: com texto a busca procura em tudo (situação Todos); ao apagar o texto volta o chip escolhido antes
  const atual: Situacao = situacaoEfetiva<Situacao>(situacao ?? (gestao && itens.some((i) => paraDecidir.has(i.id)) ? 'decide' : 'todos'), buscando);
  // Y1: o chip ativo fica na linha mesmo com 0
  const chips = chipsComAtivo(contagem.chips, atual).filter((c) => c.id !== 'orcamentos' || preVendaLigada || atual === 'orcamentos');

  // trocar período ou situação só refaz este filtro sobre o que já está na memória (sem reler o SQLite nem sincronizar)
  const visiveis = useMemo(
    () => (atual === 'card_orc' ? base.filter((i) => { const p = pedidoPorId.get(i.id); return p ? orcamentoEmAberto(p) : false; }) : atual === 'card_env' ? base.filter((i) => { const p = pedidoPorId.get(i.id); return p ? pedidoEnviado(p) : false; }) : atual === 'decide' ? base.filter((i) => paraDecidir.has(i.id)) : atual === 'a_faturar' ? aFaturar : base.filter((i) => itemNaSituacao(i, atual))),
    [atual, base, paraDecidir, aFaturar, pedidoPorId],
  );
  // RN-VEN-47 (D5): os cards resumem o período pela data de emissão; busca e chip de situação não os mudam
  const cards = useMemo(
    () => (semResposta ? null : resumoDePedidos(itens.map((i) => ({ ...i.pedido, emitido_em: i.emitido_em })), { periodo, tz })),
    [itens, periodo, tz, semResposta],
  );
  // RD-0307: período sem pedido fica só com a frase do vazio (sem os 3 cartões zerados nem o chip "Todos" sozinho)
  const periodoVazio = periodoSemPedidos({ resumo: cards, itensNoPeriodo: base.length, buscando });
  const abrirCard = (c: CardDePedidos) => setSituacao(c === 'orcamentos' ? 'card_orc' : 'card_env');
  // T-0090: a folha Período e a etiqueta; tudo derivado do período em vigor (cálculo barato, refeito só quando ele muda)
  const hojeDia = periodoDe('dia', new Date(), tz).valor;
  const filtro = useMemo(() => {
    const em = new Date();
    return {
      hoje: hojeDia,
      atalho: atalhoEmVigor(periodo, em, tz),
      escolha: escolhaEmVigor(periodo, em, tz),
      etiqueta: textoDaEtiquetaDoPeriodo(periodo, em, tz),
      ajuda: ajudaDaJanela(periodo, em, tz),
      contagem: contarFiltros({ periodo, agora: em, tz, vendedorEscolhido: vendedorAtivo !== TODOS_OS_VENDEDORES }),
      periodoPadrao: contarFiltros({ periodo, agora: em, tz, vendedorEscolhido: false }) === 0,
    };
  }, [periodo, tz, vendedorAtivo, hojeDia]);
  // pontos do calendário: só calculados com a folha aberta (a janela do aparelho tem 3 meses)
  const diasMarcados = useMemo(() => {
    if (!folhaAberta) return [];
    let mes = filtro.hoje.slice(0, 7);
    const dias: string[] = [];
    for (let k = 0; k < 4; k++) {
      dias.push(...diasComPedido(itens, mes, tz));
      mes = deslocarPeriodo({ tipo: 'mes', valor: mes }, -1).valor;
    }
    return dias;
  }, [folhaAberta, itens, tz, filtro.hoje]);

  const escolherPeriodo = (p: Periodo) => {
    setSemPeriodo(false);
    setSituacao((s) => situacaoAoEscolherPeriodo(s));
    setPeriodo(p);
  };
  const aplicarAtalho = (id: string) => escolherPeriodo(periodoDoAtalho(ehAtalhoDePeriodo(id) ? id : ATALHO_PADRAO, new Date(), tz));
  const removerPeriodo = () => aplicarAtalho(ATALHO_PADRAO);
  const limparFiltros = () => {
    removerPeriodo();
    setVendedorId(TODOS_OS_VENDEDORES);
  };
  // Y12: fora dos 90 dias sem resposta do servidor, "0 pedidos" seria falso; o cartão mostra o estado
  const vazio = textoDoVazio({ fora, modoConsulta, estadoDoServidor: doServidor?.estado, buscando, situacao: atual, gestao });

  const ia = apresentacaoDaIa(width, fontScale);
  const empilharCriacao = mostrarBotaoIa && !ia.naLinha;
  const temAcoesPorId = useMemo(() => {
    const agoraAcoes = relogioReal().agora();
    const ids = new Set<string>();
    for (const i of visiveis) {
      const pedido = pedidoPorId.get(i.id);
      if (pedido && acoesDaLinha(pedido, { agora: agoraAcoes, pode, comAcoes: !gestao || pedido.status === 'draft' }).lista.length > 0) {
        ids.add(i.id);
      }
    }
    return ids;
  }, [visiveis, pedidoPorId, pode, gestao, hojeDia]);
  const algumaLinhaTemAcoes = temAcoesPorId.size > 0;
  // No Campo a lista só puxa para atualizar. O Gestão preserva o selo ao lado das situações, inclusive durante a busca.
  const selo = gestao ? (
    <SeloAtualizacao
      testID="orders-selo-sync"
      semRede={!ambiente.online()}
      onSincronizar={() => {
        setTentativa((n) => n + 1);
        auto.puxar();
      }}
      onAbrirPerfil={() => router.push('/profile' as never)}
    />
  ) : null;

  return (
    <View style={styles.root}>
      <CabecalhoTela
        titulo={gestao ? 'Pedidos da equipe' : 'Pedidos'}
        direita={
          <View style={styles.linhaFiltro}>
            <View style={styles.campoBusca}>
              <CampoBusca
                testID="orders-busca"
                valor={busca}
                onChange={setBusca}
                placeholder="Cliente ou nº"
                rotuloAcessivel="Buscar pedido por nome fantasia, razão social ou número"
                onLimpar={() => setBusca('')}
                rotuloLimpar="Limpar a busca"
              />
            </View>
            <BotaoFiltro
              testID="orders-filtro"
              contagem={filtro.contagem}
              rotulo="Filtrar pedidos"
              onPress={() => setFolhaAberta(true)}
            />
          </View>
        }
        abaixo={
          mostrarNovoPedido ? (
            <View style={[styles.criacao, empilharCriacao && styles.criacaoEmpilhada]} testID="orders-rodape">
              <Botao
                testID="orders-novo-pedido"
                nivel="principal"
                icone="plus"
                quebrarLinha
                rotulo="Novo pedido"
                rotuloAcessivel="Novo pedido"
                style={empilharCriacao ? styles.acaoEmpilhada : styles.acaoNaLinha}
                onPress={() => setNovoPedidoAberto(true)}
              />
              {mostrarBotaoIa ? (
                <BotaoIaEstrelas
                  testID="orders-gerar-ia"
                  nivel="secundario"
                  alto
                  quebrarLinha
                  rotulo={ia.rotulo}
                  rotuloAcessivel="Gerar orçamento com IA"
                  style={empilharCriacao ? styles.acaoEmpilhada : styles.acaoNaLinha}
                  onPress={() => setIaAberta(true)}
                />
              ) : null}
            </View>
          ) : undefined
        }
      />
      <FlatList
        testID="orders"
        style={styles.root}
        contentContainerStyle={{
          paddingTop: CABECALHO.respiroCorpo,
          paddingHorizontal: 20,
          paddingBottom: 20,
        }}
        keyboardShouldPersistTaps="handled"
        data={visiveis}
        keyExtractor={(i) => i.id}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        removeClippedSubviews
        refreshing={auto.puxando}
        progressViewOffset={CABECALHO.respiroCorpo}
        onRefresh={() => {
          setTentativa((n) => n + 1);
          auto.puxar();
        }}
        renderItem={({ item: i, index: k }) => {
          const pedido = pedidoPorId.get(i.id);
          return pedido ? (
            <OrderRow
              o={pedido}
              razao={i.razao_social}
              busca={busca}
              primeiro={k === 0}
              last={k === visiveis.length - 1}
              tz={tz}
              mostrarVendedor={gestao}
              diasValidade={diasValidade}
              numeroDoPedido={numeroDoPedido}
              temAcoes={temAcoesPorId.has(i.id)}
              reservarMenu={algumaLinhaTemAcoes}
              onAcoes={setAcoesDe}
            />
          ) : null;
        }}
        ListEmptyComponent={
          <Card>
            <Empty text={vazio} />
          </Card>
        }
        ListHeaderComponent={
          <View style={styles.cabecalho}>
            {periodoVazio ? null : <CardsDePedidos resumo={cards} onAbrir={abrirCard} />}

            {totalRascunhos > 0 ? (
              <SePode acao="pedido.criar">
                <LinhaAtalho
                  testID="orders-rascunhos"
                  icone="edit"
                  rotulo={rotuloComContador(TEXTOS_RASCUNHOS.titulo, totalRascunhos)}
                  onPress={irParaRascunhos}
                />
              </SePode>
            ) : null}

            {buscando ? (
              <>
                <View style={styles.situacoes}>
                  <Text style={[t.small, { flex: 1 }]} testID="orders-busca-resumo">
                    {resumoDaBusca(visiveis.length)}
                  </Text>
                  {selo}
                </View>
                {nomeDoVendedor ? (
                  <View style={styles.etiquetas} testID="orders-etiquetas">
                    <EtiquetaFiltro testID="orders-etiqueta-vendedor" texto={nomeDoVendedor} rotuloRemover={rotuloRemoverVendedor(nomeDoVendedor)} onRemover={() => setVendedorId(TODOS_OS_VENDEDORES)} />
                  </View>
                ) : null}
              </>
            ) : (
              <>
                {(filtro.contagem > 0 && !semPeriodo) || vendedorAtivo !== TODOS_OS_VENDEDORES ? (
                  <View style={styles.etiquetas} testID="orders-etiquetas">
                    {filtro.periodoPadrao || semPeriodo ? null : (
                      <EtiquetaFiltro testID="orders-etiqueta-periodo" texto={filtro.etiqueta} rotuloRemover={`Remover filtro ${filtro.etiqueta}`} onRemover={removerPeriodo} />
                    )}
                    {vendedorAtivo !== TODOS_OS_VENDEDORES ? (
                      <EtiquetaFiltro testID="orders-etiqueta-vendedor" texto={nomeDoVendedor ?? 'Vendedor'} rotuloRemover={rotuloRemoverVendedor(nomeDoVendedor ?? 'Vendedor')} onRemover={() => setVendedorId(TODOS_OS_VENDEDORES)} />
                    ) : null}
                  </View>
                ) : null}

                <View style={styles.situacoes}>
                  {semResposta || periodoVazio ? null : (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={{ flex: 1 }}
                      contentContainerStyle={{ gap: 6 }}
                    >
                      {gestao ? <Chip testID="chip-decide" label="Para aprovar" active={atual === 'decide'} onPress={() => setSituacao('decide')} /> : null}
                      {atual === 'a_faturar' ? <Chip testID="chip-a-faturar" label={ROTULO_A_FATURAR} active onPress={() => setSituacao('a_faturar')} /> : null}
                      {atual === 'card_orc' ? <Chip testID="chip-card-orc" label="Orçamentos em aberto" active onPress={() => setSituacao('card_orc')} /> : null}
                      {atual === 'card_env' ? <Chip testID="chip-card-env" label="Pedidos" active onPress={() => setSituacao('card_env')} /> : null}
                      {chips.map((c) => (
                        <Chip key={c.id} testID={`chip-${c.id}`} label={c.rotulo} active={atual === c.id} onPress={() => setSituacao(c.id)} />
                      ))}
                    </ScrollView>
                  )}
                  {selo}
                </View>
              </>
            )}
          </View>
        }
      />
      <FolhaPeriodo
        testID="periodo"
        visivel={folhaAberta}
        onFechar={() => setFolhaAberta(false)}
        textos={TEXTOS_DA_FOLHA}
        atalhos={ATALHOS_DE_PERIODO}
        atalhoAtivo={semPeriodo ? null : filtro.atalho}
        onAtalho={aplicarAtalho}
        escolha={semPeriodo ? null : filtro.escolha}
        onEscolher={(e) => escolherPeriodo(periodoDaEscolha(e))}
        onLimpar={limparFiltros}
        limparDesligado={filtro.contagem === 0 && !semPeriodo}
        hoje={filtro.hoje}
        diasMarcados={diasMarcados}
        ajuda={filtro.ajuda}
        extra={
          gestao ? (
            <ListaSuspensa
              testID="orders-vendedor"
              rotulo="Vendedor"
              rotuloAcessivel="Filtrar por vendedor"
              opcoes={opcoes.map((o) => ({ id: o.id, rotulo: o.nome }))}
              valor={vendedorAtivo}
              onChange={setVendedorId}
              placeholder="Todos os vendedores"
              ordem="recebida"
              rotuloFechar="Fechar a lista"
            />
          ) : undefined
        }
      />
      <Dialogo
        visivel={perguntaAlcadaDe !== null}
        titulo={PERGUNTA_DA_ALCADA.titulo}
        cancelar={{ rotulo: PERGUNTA_DA_ALCADA.voltar, onPress: () => setPerguntaAlcadaDe(null), testID: 'alcada-voltar' }}
        confirmar={{
          rotulo: PERGUNTA_DA_ALCADA.enviar,
          testID: 'alcada-enviar',
          onPress: () => {
            const o = perguntaAlcadaDe;
            setPerguntaAlcadaDe(null);
            if (o) void executarAcao('enviar', o, true);
          },
        }}
        testID="pergunta-alcada"
      />
      <FolhaDeOpcoes
        visivel={acoesDe !== null}
        titulo={daFolha ? tituloDaFolhaDeAcoes(daFolha) : ''}
        testID="orders-acoes-folha"
        opcoes={daFolha ? opcoesDaFolhaDeAcoes(acoesDaLinha(daFolha, { agora: relogioReal().agora(), pode, comAcoes: ehDoAparelho(daFolha) }), daFolha) : []}
        onFechar={() => setAcoesDe(null)}
        onEscolher={(id) => acoesDe && void executarAcao(id as AcaoDaLista, acoesDe)}
      />
      {excluirDe ? (
        <DeleteOrderSheet visible title={tituloDaFolhaDeAcoes(excluirDe)} queued={excluirDe.local || excluirDe.status === 'draft'} rascunhoSalvo={excluirDe.status === 'draft'} ehOrcamento={excluirDe.tipo === 'orcamento'} busy={excluindo} error={erroExcluir} onClose={() => setExcluirDe(null)} onConfirm={(r) => void confirmarExclusao(r)} />
      ) : null}
      {mostrarNovoPedido ? (
        <FolhaNovoPedidoInicial
          visivel={novoPedidoAberto}
          clientes={dados.clientes}
          formas={app.formas}
          prazos={app.prazos}
          limitesDe={app.limitesDe}
          emNome={gestao}
          onFechar={() => setNovoPedidoAberto(false)}
          onConfirmar={async (escolha) => {
            await app.prepararNovoPedidoInicial({
              customerId: escolha.cliente.id,
              formaPagamentoId: escolha.formaPagamentoId,
              prazoPagamentoId: escolha.prazoPagamentoId,
              prazoPercentualAjuste: escolha.prazoPercentualAjuste,
              paymentTerms: escolha.paymentTerms,
            });
          }}
          onAbrirEditor={({ customerId, emNome }) => {
            setEditorModal({ customerId, emNomeLivre: Boolean(emNome), origem: 'pedidos' });
          }}
        />
      ) : null}
      {acessoIa && (mostrarBotaoIa || iaAberta) ? (
        <ModalOrcamentoIaMobile
          visivel={iaAberta}
          offline={semSinal}
          usadoMes={statusIa?.usado_mes ?? 0}
          limiteMes={statusIa?.limite_mes ?? 300}
          clientes={dados.clientes}
          formas={app.formas}
          prazos={app.prazos}
          limitesDe={app.limitesDe}
          onFechar={() => setIaAberta(false)}
          onGerar={async (entrada) => {
            const bruto = await ambiente.http.requisitar<unknown>('POST', '/vendedor/orcamentos/gerar-ia', {
              body: { ...entrada, origem_app: gestao ? 'gestao' : 'campo' },
              timeoutMs: 35_000,
            });
            const parsed = RascunhoOrcamentoIaRespostaSchema.parse(bruto);
            setStatusIa((atual) =>
              atual
                ? {
                    ...atual,
                    usado_mes: parsed.cota_usuario.usado_mes,
                    limite_mes: parsed.cota_usuario.limite_mes,
                    restante_mes: Math.max(0, parsed.cota_usuario.limite_mes - parsed.cota_usuario.usado_mes),
                  }
                : atual,
            );
            return parsed;
          }}
          onAbrirRevisao={async (rascunho) => {
            const salvo = await app.salvarRascunhoIa(rascunho);
            void ambiente.http
              .requisitar('POST', '/vendedor/orcamentos/ia/conversao', {
                body: { telemetria_id: rascunho.telemetria_id, tipo: 'orcamento' },
              })
              .catch(() => undefined);
            setEditorModal({ customerId: salvo.customerId, rascunhoId: salvo.chave, emNomeLivre: gestao, origem: 'pedidos' });
          }}
        />
      ) : null}
      {editorModal ? (
        <FolhaEditorPedido
          visivel
          {...editorModal}
          onFechar={() => {
            setEditorModal(null);
            void refreshOrders();
          }}
          onConcluir={({ aviso, transformar, pedidoId }) => {
            setEditorModal(null);
            void refreshOrders();
            if (aviso) avisos.mostrar(aviso);
            if (transformar && pedidoId) irParaPedido(pedidoId);
          }}
        />
      ) : null}
      <AvisoRapido aviso={avisos.aviso} />
    </View>
  );
}

/** Texto com o trecho achado em destaque (sem acento e sem maiúscula); fundo e tinta do kit, legíveis ao sol (Y11). */
function Destacado({ texto, busca, style, tabular, trechos, testID, testIDDestaque, linhaUnica = true }: { texto: string; busca: string; style?: object; tabular?: boolean; trechos?: TrechoDoTexto[]; testID?: string; testIDDestaque?: string; linhaUnica?: boolean }) {
  return (
    <Text style={[style, tabular && { fontVariant: ['tabular-nums'] as const }]} numberOfLines={linhaUnica ? 1 : undefined} testID={testID}>
      {(trechos ?? destacarTrecho(texto, busca)).map((p, i) => (
        <Text key={i} style={p.destaque ? styles.destaque : undefined} testID={p.destaque ? testIDDestaque : undefined}>
          {p.texto}
        </Text>
      ))}
    </Text>
  );
}

const TEXTOS_DA_FOLHA = {
  titulo: 'Período',
  fechar: 'Fechar o filtro',
  escolher: 'Escolher dia, mês ou ano',
  voltar: 'Atalhos',
  dia: 'Dia',
  mes: 'Mês',
  ano: 'Ano',
  mesAnterior: 'Mês anterior',
  proximoMes: 'Próximo mês',
  anoAnterior: 'Ano anterior',
  proximoAno: 'Próximo ano',
  limpar: 'Limpar',
  diaComPedido: 'tem pedido',
};

const OrderRow = memo(function OrderRow({ o, razao, busca, primeiro, last, tz, mostrarVendedor, diasValidade, numeroDoPedido, temAcoes, reservarMenu, onAcoes }: { o: PedidoDaLista; razao: string; busca: string; primeiro: boolean; last: boolean; tz: string; mostrarVendedor: boolean; diasValidade: number; numeroDoPedido: (id: string) => string | null; temAcoes: boolean; reservarMenu: boolean; onAcoes: (o: PedidoDaLista) => void }) {
  const b = statusBadgeDaLinha(o);
  const titulo = o.customer_name || 'Pedido no aparelho';
  const razaoEncontrada = razaoDaBusca(titulo, razao, busca);
  const buscando = normalizarTexto(busca) !== '';
  // RD-0206: a linha 2 tem um fato só (o número que a busca achou; senão o vendedor, no Gestão; senão quando) e o selo
  const trechosDoNumeroAchado = o.number && buscando ? trechosDoNumero(o.number, busca) : null;
  const trechosNumero = trechosDoNumeroAchado?.some((p) => p.destaque) ? trechosDoNumeroAchado : null;
  // T-0053: orçamento mostra a situação (offline, pela validade; RN-VEN-32); V7: o mesmo selo do detalhe
  const seloOrc = o.tipo === 'orcamento' ? seloDaLinha(o, { agora: relogioReal().agora(), fuso: tz, dias: diasValidade, numeroDoPedido }) : null;
  return (
    <View style={[styles.linhaCartao, primeiro && styles.linhaPrimeira, last ? styles.linhaUltima : styles.divider]}>
      <Pressable
        testID={`order-${o.number || o.id}`}
        accessibilityRole="button"
        onPress={() => {
          irParaPedido(o.id);
        }}
        style={({ pressed }) => [styles.row, temAcoes ? styles.comMenu : reservarMenu && styles.comReservaMenu, pressed && { backgroundColor: colors.ground }]}>
        <View style={styles.line}>
          <Destacado texto={titulo} busca={busca} style={[t.bodyStrong, styles.identificacao]} linhaUnica={false} />
          <Text style={[t.bodyStrong, { fontVariant: ['tabular-nums'] }, o.status === 'cancelled' && styles.cancelledTotal]}>{formatBRL(o.total_cents)}</Text>
        </View>
        {razaoEncontrada ? <Destacado texto={razaoEncontrada} busca={busca} style={t.small} /> : null}
        <View style={styles.line}>
          <Text style={[t.small, styles.identificacao]}>
            {trechosNumero ? (
              <>
                {'Nº '}
                <Destacado texto={o.number} busca={busca} trechos={trechosNumero} tabular linhaUnica={false} testID={`order-numero-${o.number}`} testIDDestaque="order-numero-destaque" />
              </>
            ) : mostrarVendedor && o.seller_name ? (
              o.seller_name
            ) : (
              relativeWhen(o.received_at, new Date(), tz)
            )}
          </Text>
          {seloOrc ? <Selo texto={seloOrc.texto} tom={seloOrc.tom} tamanho="p" pilula /> : <Badge label={b.label} fg={b.fg} bg={b.bg} />}
        </View>
      </Pressable>
      {temAcoes ? (
        <Pressionavel
          testID={`order-acoes-${o.number || o.id}`}
          accessibilityRole="button"
          accessibilityLabel={rotuloAcessivelDoBotaoAcoes(o)}
          onPress={() => onAcoes(o)}
          style={styles.menuLinha}>
          <Icon name="mais" size={20} color={colors.ink} />
        </Pressionavel>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ground },
  cabecalho: { gap: 10, marginBottom: 12 },
  // a lista virtualizada desenha o Card linha a linha: borda dos lados em todas, em cima na primeira e embaixo na última
  linhaCartao: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.line,
  },
  linhaPrimeira: {
    borderTopWidth: 1,
    borderTopLeftRadius: radius.cartao,
    borderTopRightRadius: radius.cartao,
    overflow: 'hidden',
  },
  linhaUltima: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: radius.cartao,
    borderBottomRightRadius: radius.cartao,
    overflow: 'hidden',
  },
  linhaFiltro: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  campoBusca: { flex: 1, minWidth: 0 },
  situacoes: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  etiquetas: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: -6 },
  destaque: { backgroundColor: colors.accentSoft, color: colors.accentInk },
  row: { flex: 1, minWidth: 0, minHeight: ALVO_TOQUE, gap: 3, paddingVertical: 11, paddingHorizontal: 14 },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.lineSoft },
  comMenu: { paddingRight: 0 },
  comReservaMenu: { paddingRight: ALVO_TOQUE },
  menuLinha: { width: ALVO_TOQUE, minHeight: ALVO_TOQUE, alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 8, rowGap: 3 },
  identificacao: { flexBasis: 94, flexGrow: 1 },
  cancelledTotal: { color: colors.ink3, textDecorationLine: 'line-through' },
  criacao: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  criacaoEmpilhada: { flexDirection: 'column', alignItems: 'stretch' },
  acaoNaLinha: { flex: 1, paddingHorizontal: 10 },
  acaoEmpilhada: { width: '100%', paddingHorizontal: 12 },
});
