// Blocos 04 e 05. Somente a massa de db/seeds/fixtures/dois-tenants.ts.
// RN-PRO-01: o promotor consulta produtos, nunca abre pedidos ou orçamentos.
// Nada confirma envio, conversão, exclusão, aprovação, rejeição, IA ou exportação.
const vendedor = ['vendedor'];
const gestao = ['gerente', 'supervisor'];
const venda = [...vendedor, ...gestao];
const consulta = [...venda, 'promotor'];
const toque = id => ['toque', id];
const ache = id => ['ache', id];
const se = (id, ...passos) => ['se', id, passos];
const foto = (nome, id, ...rota) => ['foto', nome, id, ...rota];
const foco = (id, texto) => [toque(id), ['escreva', id, texto]];
const teclado = ['teclado'];
const voltar = ['voltar'];
const pedidos = [['menu', 'vendedor-pedidos'], ['aguarde', 'orders']];
const todos = [...pedidos, se('chip-todos', toque('chip-todos'))];
const vitrine = [['menu', 'catalogo-catalogo'], ['aguarde', 'catalogo-busca']];
const sku = 'ALFA-001';
const ajuste = 'ajuste-popup-' + sku + '-campo';
const produto = [...vitrine, ache('catalogo-item-' + sku), toque('catalogo-item-' + sku)];
const porFilial = [['aguarde', 'estoque-folha'], foto('estoques', 'estoque-duas-filiais'), toque('estoque-folha-fechar')];
const cliente = 'aaaaaaaa-0004-4000-8000-000000000001';
const pix = 'aaaaaaaa-0037-4000-8000-000000000001';
const prazo = 'aaaaaaaa-003a-4000-8000-000000000001';
const inicial = 'novo-pedido-inicial-';
const periodo = [...pedidos, toque('orders-filtro')];
const orcamento = 'aabb1000-0000-4000-8000-000000000003';
const abrirOrcamento = [...todos, ache('order-' + orcamento), toque('order-' + orcamento), ['aguarde', 'detalhe-cabecalho']];
const detalhes = [...todos, ache('order-000003'), toque('order-000003'), ['aguarde', 'detalhe-cabecalho']];
const aba = id => toque('abas-pedido-' + id);
const selecionar = (id, nome) => [toque(id), foto(nome, id + '-menu'), voltar];
const caso = (id, perfis, ...passos) => ({ id, perfis, passos });

// Navegação pela ficha em vez da folha de Pedidos. Só a ficha empilha a rota do editor.
// Cada caso começa de novo na tela Início, inclusive se o anterior encontrou um bloqueio.
function editor(id, ...passos) {
  return [vendedor, gestao].map(perfis => {
    const campo = perfis === vendedor;
    return caso('venda-' + id + (campo ? '-campo' : '-gestao'), perfis,
      ['menu', 'core-clientes'], toque('customer-Auto Peças Um'),
      toque(campo ? 'pedido-novo' : 'pedido-novo-em-nome'), ['aguarde', 'abas-pedido'], ...passos);
  });
}

const itens = [aba('itens'), ['aguarde', 'product-search']];
const buscar = [...itens, ...foco('product-search', 'Pastilha'), teclado, ['aguarde', 'adicionar-' + sku]];
const abrirItem = [...buscar, toque('adicionar-' + sku), ['aguarde', 'popup-item']];
// O rodapé do Resumo é fixo. A observação do pedido fica na rolagem do
// editor, diferente de observacao-entrega. A folha do item tem rolagem própria.
const noPedido = id => ['ache', id, { vertical: 'new-order' }];
const localizarConfirmacao = ['ache', 'popup-item-confirmar', { vertical: 'popup-item-rolagem' }];
// Voltar pode fechar a folha. Tocar no saldo, que não tem ação, e exigir a folha aberta.
const ajustarItem = valor => [...foco(ajuste + '-valor', valor),
  ['teclado', { alvo: 'popup-item-estoque', ancora: 'popup-item' }],
  localizarConfirmacao, toque('popup-item-confirmar')];
const incluirItem = [...abrirItem, toque('popup-item-qtd-mais'), localizarConfirmacao,
  toque('popup-item-confirmar'), ['aguarde', 'product-search']];

// RN-VEN-10. Somente nos dados descartáveis. Interromper a API local antes
// da tentativa e voltar no diálogo. Nunca tocar em alcada-enviar.
const salvo = [['menu', 'core-clientes'], toque('customer-Auto Peças Um'), toque('pedido-novo'),
  ['aguarde', 'abas-pedido'], ...abrirItem, ...ajustarItem('12'), aba('resumo'), ache('salvar-pedido'),
  toque('salvar-pedido'), toque('salvar-como-pedido'), ['aguarde', 'orders'],
  ache('prefixo:order-acoes-'), toque('prefixo:order-acoes-')];
const pergunta = [foto('alcada', 'pergunta-alcada'), toque('alcada-voltar')];

// O plano original define o lote. Os passos extras entram no orçamento de
// tempo real do mesmo lote, sem deslocar casos para outros lotes.
const baseAssistente = caso('venda-assistente', venda, ...pedidos, toque('orders-gerar-ia'),
  foto('assistente', 'ia-orcamento-mobile-sheet'), toque('ia-orcamento-mobile-campo'),
  foto('teclado', 'ia-orcamento-mobile-campo'), teclado, toque('ia-orcamento-mobile-cancelar'));
const assistente = {
  ...baseAssistente,
  passosBase: baseAssistente.passos,
  passos: baseAssistente.passos.flatMap(passo => {
    if (passo[0] !== 'toque') return [passo];
    if (passo[1] === 'orders-gerar-ia') return [foto('atalho', 'orders-gerar-ia', '/m/pedidos'), passo];
    if (passo[1] === 'ia-orcamento-mobile-cancelar') return [passo, foto('retorno', 'orders-gerar-ia')];
    return [passo];
  }),
};

// A distribuição usa o peso do roteiro anterior. Só os passos específicos de cada perfil são executados.
const baseFiltro = [...vitrine, toque('catalogo-filtro'),
  foto('aberto', 'catalogo-filtro-fechar'),
  se('catalogo-chip-sistema-FREIOS', toque('catalogo-chip-sistema-FREIOS'),
    foto('sistema', 'catalogo-chip-sistema-FREIOS'),
    se('catalogo-chip-familia-FREIOS-PASTILHAS', toque('catalogo-chip-familia-FREIOS-PASTILHAS'),
      foto('familia', 'catalogo-chip-familia-FREIOS-PASTILHAS'))),
  ache('catalogo-filtro-ver'), foto('rodape', 'catalogo-filtro-ver'),
  toque('catalogo-filtro-ver'), foto('aplicado', 'catalogo-busca')];

// RN-CAT-22. A massa A só tem Freios > Pastilhas. A única escolha possível é entre filiais.
const gradeCarregada = [...vitrine, ['aguarde', 'catalogo-item-' + sku]];
const filtroDuasFiliais = {
  ...caso('produtos-filtro', ['vendedor', 'supervisor'], ...gradeCarregada,
    ['aguarde', 'catalogo-estoque-filial-' + sku], ['ausente', 'catalogo-etiqueta-filial'],
    toque('catalogo-filtro'), foto('aberto', 'catalogo-filtro-fechar'),
    ['aguarde', 'catalogo-filtro-filial-todas'], toque('catalogo-filtro-filial-aaaaaaaa-000a-4000-8000-000000000001'),
    ache('catalogo-filtro-ver'), foto('rodape', 'catalogo-filtro-ver'), toque('catalogo-filtro-ver'),
    ['sumiu', 'catalogo-filtro-fechar'], ['aguarde', 'catalogo-busca'], foto('aplicado', 'catalogo-etiqueta-filial')),
  passosBase: baseFiltro,
};
const filtroUmaFilial = {
  ...caso('produtos-filtro-unica', ['promotor', 'gerente'], ...gradeCarregada,
    ['aguarde', 'catalogo-estoque-' + sku], ['ausente', 'catalogo-estoque-filial-' + sku],
    ['ausente', 'catalogo-filtro'], foto('sem-filtro', 'catalogo-estoque-' + sku, '/m/catalogo'),
    ['ausente', 'catalogo-filtro']),
  passosBase: baseFiltro,
};

// A busca do T-0077 fica no cabeçalho, atrás da folha de período. Só o Gestão tem o seletor de vendedor.
const buscarPedido = [...foco('orders-busca', '000003'), foto('teclado', 'orders-busca'), teclado,
  foto('resultado', 'orders-busca-resumo')];
const abrirFiltros = [...periodo, ['aguarde', 'periodo-atalhos']];
const fecharFiltros = [voltar, ['sumiu', 'periodo']];
// A distribuição original reserva o mesmo tempo nos dois apps. O plano valida o custo dos passos completos.
const baseConsulta = [...abrirFiltros, se('orders-vendedor', ...selecionar('orders-vendedor', 'vendedores')),
  voltar, ...buscarPedido];
const consultaCampo = {
  ...caso('venda-consulta', vendedor, ...abrirFiltros, ['ausente', 'orders-vendedor'], ...fecharFiltros, ...buscarPedido),
  passosBase: baseConsulta,
};
const consultaGestao = {
  ...caso('venda-consulta-gestao', gestao, ...abrirFiltros,
    ['ache', 'orders-vendedor', { vertical: 'periodo-rolagem' }], ...selecionar('orders-vendedor', 'vendedores'),
    ['sumiu', 'orders-vendedor-menu'], ...fecharFiltros, ...buscarPedido),
  passosBase: baseConsulta,
};

export const casos = [
  caso('alcada-lista', vendedor, ...salvo, ['offline', true], toque('orders-acoes-folha-enviar'), ...pergunta),
  caso('alcada-edicao', vendedor, ...salvo, toque('orders-acoes-folha-editar'),
    ['aguarde','abas-pedido'], aba('resumo'), ache('send-order'), ['offline', true], toque('send-order'), ...pergunta),
  caso('alcada-detalhe', vendedor, ...abrirOrcamento, toque('orcamento-converter'),
    ['aguarde','folha-conferencia'], ache('conferencia-enviar'), ['offline', true], toque('conferencia-enviar'), ...pergunta),
  caso('venda-pedidos', venda, ...pedidos,
    foto('lista', 'orders-filtro', '/m/pedidos'),
    se('chip-todos', toque('chip-todos'), foto('todos', 'chip-todos')),
    se('chip-aguardando', toque('chip-aguardando'), foto('aguardando', 'chip-aguardando')),
    se('chip-aprovados', toque('chip-aprovados'), foto('aprovados', 'chip-aprovados')),
    se('chip-rejeitados', toque('chip-rejeitados'), foto('rejeitados', 'chip-rejeitados')),
    se('chip-na_fila', toque('chip-na_fila'), foto('fila', 'chip-na_fila')),
    se('orders-card-orcamentos', toque('orders-card-orcamentos'), foto('orcamentos', 'chip-card-orc'))),
  caso('venda-periodo', venda, ...periodo, foto('atalhos', 'periodo-atalhos'),
    ache('periodo-escolher'), toque('periodo-escolher'),
    ...['dia', 'mes', 'ano'].flatMap(t => [toque('periodo-aba-' + t), foto(t, 'periodo-' + t)]),
    toque('periodo-voltar'), foto('retorno', 'periodo-atalhos')),
  consultaCampo, consultaGestao,
  caso('venda-acoes', vendedor, ...todos, ache('order-acoes-000003'),
    toque('order-acoes-000003'), foto('opcoes', 'orders-acoes-folha'),
    se('orders-acoes-folha-excluir', toque('orders-acoes-folha-excluir'),
      foto('confirmacao', 'delete-sheet'), toque('delete-cancel'))),
  caso('venda-detalhe', venda, ...detalhes, foto('cabecalho', 'detalhe-cabecalho', '/m/pedido'),
    ache('order-items'), foto('itens', 'order-items'),
    ache('detalhe-total'), foto('total', 'detalhe-total'),
    ache('detalhe-historico'), foto('historico', 'detalhe-historico')),
  // Na ficha o primeiro toque só confere preços (RN-VEN-18). A ação na lista enviaria diretamente.
  caso('venda-orcamento', vendedor, ...abrirOrcamento, foto('detalhe', 'detalhe-cabecalho'),
    toque('orcamento-converter'), ['pausa', 800],
    se('folha-precos-de-hoje', foto('precos', 'folha-precos-de-hoje'), toque('precos-voltar')),
    se('folha-conferencia', foto('conferencia', 'folha-conferencia'), toque('conferencia-voltar'))),
  caso('venda-editar', vendedor, ...abrirOrcamento, toque('pedido-editar'),
    foto('edicao', 'order-editor-cabecalho-modal'), aba('itens'), foto('itens', 'product-search'),
    toque('order-editor-fechar'), foto('saida', 'folha-sair'), toque('sair-descartar'),
    foto('confirmacao', 'folha-sair-descarte'), toque('folha-sair-descarte-voltar')),
  caso('venda-documento', venda, ...detalhes, toque('action-pdf'), foto('escolha', 'pdf-sheet'),
    toque('pdf-close'), foto('retorno', 'detalhe-cabecalho')),
  caso('venda-pendente', ['gerente'], ...todos, ache('order-000002'), toque('order-000002'),
    foto('decisao', 'rodape-decisao'), toque('pedido-rejeitar'), foto('motivo', 'reject-sheet'),
    toque('reject-reason'), foto('teclado', 'reject-reason'), teclado, toque('reject-cancel')),
  // A rota direta pode abrir vazia ou com a lista. Uma falha de leitura não comprova nenhum dos dois estados.
  {
    ...caso('venda-rascunhos', venda, ['rota', '/m/rascunhos'], ['aguarde', 'rascunhos'], ['sumiu', 'rascunhos-carregando'],
      se('rascunhos-vazio', foto('vazio', 'rascunhos-vazio', '/m/rascunhos')),
      se('rascunhos-lista', foto('lista', 'rascunhos-lista', '/m/rascunhos'),
        toque('prefixo:rascunho-'), foto('retomada', 'abas-pedido'))),
    rotaObrigatoria: '/m/rascunhos',
  },
  caso('venda-folha-inicial', venda, ...pedidos, toque('orders-novo-pedido'),
    foto('cliente', inicial + 'sheet'), toque(inicial + 'cliente-' + cliente),
    foto('selecionado', inicial + 'cliente-selecionado'),
    toque(inicial + 'forma'), foto('formas', inicial + 'forma-menu'), toque(inicial + 'forma-' + pix),
    toque(inicial + 'prazo'), foto('prazos', inicial + 'prazo-menu'), toque(inicial + 'prazo-' + prazo),
    toque(inicial + 'continuar'), foto('editor-modal', 'order-editor-cabecalho-modal'),
    toque('order-editor-fechar'), se('folha-sair', foto('saida', 'folha-sair'))),
  caso('venda-cliente-ausente', venda, ...pedidos, toque('orders-novo-pedido'),
    ...foco(inicial + 'busca-cliente', 'zzzinexistente'), foto('vazio', inicial + 'cliente-vazio'),
    teclado, toque(inicial + 'cancelar'), foto('retorno', 'orders')),
  // Na API de ensaio só a disponibilidade é simulada. Não gerar nem gravar voz.
  assistente,
  ...editor('abas', aba('venda'), foto('venda', 'aba-venda-conteudo', '/m/novo-pedido'),
    se('em-nome-de', ...selecionar('em-nome-de', 'vendedor')),
    ache('card-pagamento'), foto('pagamento', 'card-pagamento'),
    ...itens, foto('itens', 'product-search'), toque('avancar'), foto('entrega', 'aba-entrega-conteudo'),
    toque('avancar'), foto('resumo', 'aba-resumo-conteudo'), noPedido('observacao'),
    toque('observacao'), foto('teclado', 'observacao'), teclado, foto('rodape', 'botoes-resumo')),
  ...editor('endereco', aba('entrega'), toque('entrega-alterar'),
    se('folha-entrega', foto('enderecos', 'folha-entrega'), toque('endereco-editar-neste-pedido')),
    foto('formulario', 'folha-endereco-pedido'), ache('endereco-complemento'),
    ...foco('endereco-complemento', 'Sala de teste'), foto('edicao', 'endereco-complemento'),
    ['teclado', { alvo: 'endereco-rotulo-complemento', ancora: 'folha-endereco-pedido', valor: 'endereco-complemento-preenchido' }],
    ache('endereco-uf'), ...selecionar('endereco-uf', 'estados'), toque('endereco-fechar'),
    foto('descarte', 'dialogo-descartar-endereco'), toque('endereco-continuar')),
  ...editor('frete', aba('entrega'), ache('frete-CIF'), toque('frete-CIF'), foto('cif', 'card-frete'),
    toque('frete-FOB'), foto('fob', 'frete-transportadora'), ache('transportadora-campo'),
    toque('transportadora-campo'), foto('lista', 'transportadora-folha'), ache('transp-outra'),
    toque('transp-outra'), ache('transp-nome'), foto('outra', 'transp-nome')),
  ...editor('busca', ...itens, ...foco('product-search', 'zzzinexistente'),
    foto('sem-resultado', 'busca-sem-resultado'), teclado, toque('product-search-limpar'),
    se('botao-veiculo', toque('botao-veiculo'), foto('veiculo', 'veiculo-folha'))),
  ...editor('foto', ...buscar, foto('resultado', 'resultados-busca'),
    toque('foto-' + sku), foto('foto', 'visor-foto-carregada')),
  ...editor('item', ...abrirItem, foto('quantidade', 'popup-item'), toque('popup-item-qtd-mais'),
    foto('alteracao', 'popup-item-qtd-valor'), ...selecionar(ajuste + '-tipo', 'ajustes'),
    localizarConfirmacao, foto('totais', 'popup-item-confirmar'), toque('popup-item-fechar')),
  ...editor('resumo', ...incluirItem, aba('resumo'), foto('resumo', 'resumo-pedido'),
    noPedido('resumo-itens'), foto('itens', 'resumo-itens'), noPedido('resumo-entrega'), foto('entrega', 'resumo-entrega'),
    ache('salvar-pedido'), toque('salvar-pedido'), foto('opcoes', 'folha-salvar')),
  // O ajuste geral pergunta antes de substituir um ajuste individual existente.
  ...editor('ajuste', ...abrirItem, ...ajustarItem('1'), ache('desconto-geral-mais'),
    toque('desconto-geral-mais'), toque('desconto-geral-mais'), foto('geral', 'desconto-geral'),
    toque('desconto-geral-aplicar'), foto('troca', 'pergunta-geral'), toque('geral-voltar')),
  caso('produtos-vitrine', consulta, ...vitrine,
    foto('lista', 'prefixo:catalogo-item-', '/m/catalogo'),
    se('catalogo-chave-estoque', toque('catalogo-chave-estoque'),
      foto('estoque', 'catalogo-chave-estoque'), toque('catalogo-chave-estoque')),
    ['role'], foto('rolagem', 'pagina-catalogo-catalogo')),
  // Na massa local ALFA-002 não tem saldo e o preço está com vigência encerrada.
  caso('produtos-sem-saldo', consulta, ...vitrine, ...foco('catalogo-busca', 'ALFA-002'), teclado,
    foto('resultado', 'catalogo-item-ALFA-002'), toque('catalogo-item-ALFA-002'),
    ['aguarde', 'produto-preco-estoque'], foto('ficha', 'estoque-zerado'), se('produto-equivale-a', foto('alternativa', 'produto-equivale-a'))),
  caso('produtos-promotor', ['promotor'], ...vitrine,
    foto('permissoes', 'catalogo-item-' + sku),
    ['ausente', 'produto-adicionar-orcamento-' + sku], ['ausente', 'produto-adicionar-pedido-' + sku]),
  caso('produtos-local', consulta, ...vitrine, ['aguarde', 'catalogo-item-' + sku],
    ['offline', true], ...foco('catalogo-busca', 'Pastilha'), teclado, ['pausa', 800],
    foto('busca', 'catalogo-item-' + sku), toque('catalogo-item-' + sku), foto('ficha', 'produto-preco-estoque'),
    ['offline', false], voltar, foto('retorno', 'catalogo-busca')),
  caso('produtos-busca', consulta, ...vitrine, ...foco('catalogo-busca', 'Pastilha'),
    foto('teclado', 'catalogo-busca'), teclado, foto('resultado', 'catalogo-item-' + sku),
    toque('catalogo-busca-limpar'), ...foco('catalogo-busca', 'zzzinexistente'), teclado,
    foto('vazio', 'catalogo-vazio'), toque('catalogo-busca-limpar'), foto('retorno', 'prefixo:catalogo-item-')),
  filtroDuasFiliais,
  filtroUmaFilial,
  caso('produtos-veiculo', consulta, ...vitrine, toque('catalogo-veiculo'),
    ['aguarde', 'veiculo-folha'], foto('seletor', 'veiculo-opcao-Fiat'), toque('veiculo-opcao-Fiat'),
    ['aguarde', 'veiculo-folha'], foto('nivel', 'veiculo-opcao-Uno')),
  caso('produtos-ficha', consulta, ...produto, foto('ficha', 'produto-preco-estoque', '/m/produto'),
    se('produto-estoque-por-filial', toque('produto-estoque-por-filial'), ...porFilial),
    ache('produto-aplicacao'), foto('aplicacao', 'produto-aplicacao'),
    se('produto-oferece-junto', foto('sugestoes', 'produto-oferece-junto')),
    se('produto-equivale-a', foto('similares', 'produto-equivale-a')),
    ache('produto-atributos'), foto('atributos', 'produto-atributos')),
  caso('produtos-galeria', consulta, ...produto, toque('galeria-foto-1'),
    foto('imagem', 'visor-foto-carregada'), ['zoom', 'visor-foto-imagem'], foto('zoom', 'visor-foto-carregada')),
  caso('produtos-estoque', ['vendedor', 'supervisor'], ...vitrine,
    ache('catalogo-estoque-filial-' + sku), toque('catalogo-estoque-filial-' + sku), ...porFilial),
  caso('produtos-estoque-unica', ['promotor', 'gerente'], ...vitrine, ache('catalogo-estoque-' + sku),
    foto('unica', 'catalogo-estoque-' + sku),
    ['ausente', 'catalogo-estoque-filial-' + sku]),
  caso('produtos-orcamento', vendedor, ...vitrine, toque('produto-adicionar-orcamento-' + sku),
    foto('escolher', 'folha-adicionar-ao-orcamento'),
    se('adicionar-ao-orcamento-lista', toque('orcamento-' + orcamento), foto('selecao', 'adicionar-ao-orcamento-confirmar')),
    toque('adicionar-ao-orcamento-cancelar'), foto('retorno', 'catalogo-busca')),
  // O catálogo dá preferência à folha. A rota de contingência precisa ser aberta separadamente.
  caso('produtos-orcamento-rota', vendedor,
    ['rota', '/m/adicionar-ao-orcamento?produtoId=aaaaaaaa-0003-4000-8000-000000000001&nome=Pastilha'],
    foto('pagina', 'adicionar-ao-orcamento', '/m/adicionar-ao-orcamento')),
  caso('produtos-pedido', vendedor, ['menu', 'core-clientes'], toque('customer-Auto Peças Um'),
    toque('pedido-novo'), ...itens, toque('itens-catalogo'),
    foto('catalogo', 'produto-adicionar-pedido-' + sku, '/m/catalogo-no-pedido'),
    toque('produto-adicionar-pedido-' + sku), voltar, foto('retorno', 'product-search'),
    ache('editar-' + sku), foto('item', 'editar-' + sku)),
];
