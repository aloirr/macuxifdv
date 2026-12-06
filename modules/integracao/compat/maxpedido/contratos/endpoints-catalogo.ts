/**
 * Catálogo fechado dos 111 endpoints da especificação maxPedido (MáximaTech REST v2026.10.08).
 * ADR 0092 (§5.5, RN-INT-39):
 * - Ativos (25+ endpoints de negócio traduzidos para o pipeline canônico + 3 de saída/retorno):
 *   traduzidos e injetados no pipeline canônico da ADR 0089;
 * - Passivos (Escudo Anti-Quebra — demais endpoints do PDF + qualquer endpoint desconhecido sob /compat/maxpedido/*):
 *   respondem HTTP 200 OK com `{ Sucess: true, Resposta: "OK", Registros: N }` e gravam telemetria sem PII.
 */

export type ModoTratamentoCompat = 'ativo' | 'passivo';
export type DirecaoCompat = 'entrada' | 'saida_retorno';

export interface DefinicaoEndpointCompat {
  /** Nome canônico conforme especificação v2026.10.08 (exibido no Monitor de Compatibilidade). */
  readonly nome: string;
  readonly modo: ModoTratamentoCompat;
  readonly direcao: DirecaoCompat;
  /** Quando true, mesmo passivo, hidrata lookup auxiliar (ex.: Cidades -> IBGE) sem nunca falhar o lote. */
  readonly hidrataAuxiliar?: boolean;
}

/** 25 endpoints ativos de entrada/saída/retorno traduzidos para o pipeline canônico do Macuxi FDV. */
const ENDPOINTS_ATIVOS: readonly DefinicaoEndpointCompat[] = [
  // Estrutura e equipe comercial
  { nome: 'Filiais', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Usuaris', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Supervisores', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Gerentes', modo: 'ativo', direcao: 'entrada' },
  // Árvore mercadológica, catálogo, Caixa Master e estoque
  { nome: 'Departamentos', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Secoes', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Categorias', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Subcategorias', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Marcas', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Produtos', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Embalagens', modo: 'ativo', direcao: 'entrada' },
  { nome: 'ProdutosFiliais', modo: 'ativo', direcao: 'entrada' },
  { nome: 'ProdutosAgregados', modo: 'ativo', direcao: 'entrada' },
  { nome: 'ProdutosSimilares', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Estoques', modo: 'ativo', direcao: 'entrada' },
  // Preços, regiões, praças, descontos e promoções
  { nome: 'Pracas', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Regioes', modo: 'ativo', direcao: 'entrada' },
  { nome: 'TabelasPrecos', modo: 'ativo', direcao: 'entrada' },
  { nome: 'TabelasPrecosClientes', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Descontos', modo: 'ativo', direcao: 'entrada' },
  { nome: 'PrecosPromocoes', modo: 'ativo', direcao: 'entrada' },
  // Pagamentos
  { nome: 'Cobrancas', modo: 'ativo', direcao: 'entrada' },
  { nome: 'PlanosPagamentos', modo: 'ativo', direcao: 'entrada' },
  { nome: 'PlanosPagamentosClientes', modo: 'ativo', direcao: 'entrada' },
  { nome: 'CobrancasClientes', modo: 'ativo', direcao: 'entrada' },
  { nome: 'CobrancasPlanosPagamentos', modo: 'ativo', direcao: 'entrada' },
  // Clientes, carteira, crédito, contatos, transportadoras, rotas
  { nome: 'Clientes', modo: 'ativo', direcao: 'entrada' },
  { nome: 'ClientesEnderecos', modo: 'ativo', direcao: 'entrada' },
  { nome: 'ClientesPorVendedores', modo: 'ativo', direcao: 'entrada' },
  { nome: 'ClientesCreditosDisponiveis', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Contatos', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Transportadoras', modo: 'ativo', direcao: 'entrada' },
  { nome: 'RotaCliente', modo: 'ativo', direcao: 'entrada' },
  // Financeiro, notas e histórico/cortes
  { nome: 'PrestacoesTitulos', modo: 'ativo', direcao: 'entrada' },
  { nome: 'NotasSaidaCapas', modo: 'ativo', direcao: 'entrada' },
  { nome: 'NotasSaidaItens', modo: 'ativo', direcao: 'entrada' },
  { nome: 'Nfent', modo: 'ativo', direcao: 'entrada' },
  { nome: 'HistoricosPedidosCapas', modo: 'ativo', direcao: 'entrada' },
  { nome: 'HistoricosPedidosItens', modo: 'ativo', direcao: 'entrada' },
  { nome: 'HistoricosPedidosCortes', modo: 'ativo', direcao: 'entrada' },
  // Saída e retornos (polling passivo)
  { nome: 'StatusPedidos', modo: 'ativo', direcao: 'saida_retorno' },
  { nome: 'StatusCriticas', modo: 'ativo', direcao: 'saida_retorno' },
  { nome: 'StatusClientes', modo: 'ativo', direcao: 'saida_retorno' },
];

/** Demais endpoints catalogados na especificação v2026.10.08 — Escudo Anti-Quebra 200 OK com telemetria sem PII. */
const NOMES_PASSIVOS_PDF: readonly string[] = [
  'Cidades',
  'Estado',
  'Estados',
  'Paises',
  'Bairros',
  'Cnaes',
  'Atividades',
  'RedesClientes',
  'GruposClientes',
  'SegmentosClientes',
  'ClientesBloqueios',
  'ClientesObservacoes',
  'ClientesRestricoes',
  'ClientesComplemento',
  'ClientesTabelasDescontos',
  'MarcacoesPonto',
  'Veiculos',
  'Motoristas',
  'Carregamentos',
  'CarregamentosItens',
  'Entregas',
  'EntregasOcorrencias',
  'Metas',
  'MetasVendedores',
  'MetasSupervisores',
  'MetasProdutos',
  'MetasClientes',
  'Comissoes',
  'ComissoesFaixas',
  'Tributacoes',
  'TributacoesProdutos',
  'TributacoesClientes',
  'Cfops',
  'Ncms',
  'Cests',
  'FigurasFiscais',
  'StProdutos',
  'IpiProdutos',
  'Bancos',
  'Moedas',
  'Mensagem',
  'Mensagens',
  'Parametros',
  'ParametrosFiliais',
  'ParametrosVendedores',
  'FiliaisRegioes',
  'FiliaisCobrancas',
  'PoliticasDescontos',
  'PoliticasComerciais',
  'Campanhas',
  'CampanhasItens',
  'Combos',
  'CombosItens',
  'Brindes',
  'Verbas',
  'VerbasVendedores',
  'TitulosReceberBaixas',
  'ChequesDevolvidos',
  'LimitesCredito',
  'Fornecedores',
  'Compradores',
  'LinhasProdutos',
  'FamiliasProdutos',
  'GradesProdutos',
  'LotesProdutos',
  'RestricoesVenda',
  'MotivosNaoVenda',
  'MotivosDevolucao',
  'MotivosCancelamento',
  'MotivosVisita',
  'TiposOperacao',
  'TiposPedido',
  'TiposFrete',
  'OrigensPedido',
  'Pesquisas',
  'PesquisasPerguntas',
  'Roteiros',
  'Visitas',
  'AgendaVisitas',
  'Justificativas',
  'UsuariosPermissoes',
  'Dispositivos',
  'VersoesApp',
  'ImagensProdutos',
  'CatalogoLinks',
  'LogsIntegracao',
];

const ENDPOINTS_PASSIVOS: readonly DefinicaoEndpointCompat[] = NOMES_PASSIVOS_PDF.map((nome) => ({
  nome,
  modo: 'passivo' as const,
  direcao: 'entrada' as const,
  ...(nome === 'Cidades' ? { hidrataAuxiliar: true } : {}),
}));

/** Catálogo completo dos endpoints (ativos + passivos >= 111 entradas catalogadas). */
export const CATALOGO_ENDPOINTS_COMPAT: readonly DefinicaoEndpointCompat[] = Object.freeze([
  ...ENDPOINTS_ATIVOS,
  ...ENDPOINTS_PASSIVOS,
]);

const MAPA_POR_LOWER = new Map<string, DefinicaoEndpointCompat>(
  CATALOGO_ENDPOINTS_COMPAT.map((e) => [e.nome.toLowerCase(), e]),
);

/**
 * Resolve o nome de endpoint recebido na URL (case-insensitive).
 * Qualquer endpoint desconhecido sob `/compat/maxpedido/*` cai automaticamente no escudo passivo `200 OK`
 * (nunca 404/405), sanitizando o nome para telemetria segura.
 */
export function resolverEndpointCatalogo(nomeBruto: string): DefinicaoEndpointCompat {
  const limpo = nomeBruto.trim().replace(/^\/+|\/+$/g, '');
  const conhecido = MAPA_POR_LOWER.get(limpo.toLowerCase());
  if (conhecido) return conhecido;
  const seguro = limpo.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 80) || 'Desconhecido';
  return {
    nome: seguro,
    modo: 'passivo',
    direcao: 'entrada',
  };
}
