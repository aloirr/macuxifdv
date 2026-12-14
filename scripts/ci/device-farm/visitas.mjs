// Casos independentes da homologação. Os nomes de clientes e a NF vêm de
// db/seeds/fixtures/dois-tenants.ts. Nenhum toque em telefone, mapa ou compartilhamento.
import { linhasDaFicha } from './gestos.mjs';

const vendedor = ['vendedor'];
const promotor = ['promotor'];
const campo = [...vendedor, ...promotor];
const gestao = ['gerente', 'supervisor'];
const todos = [...campo, ...gestao];
const comHistorico = [...vendedor, ...gestao];
const carteira = [['menu', 'core-clientes'], ['aguarde', 'clientes-locais']];
const ficha = [...carteira, ['ache', 'customer-Auto Peças Um'], ['toque', 'customer-Auto Peças Um'], ['aguarde', 'cliente-resumo']];
const historico = [...ficha, ['toque', 'abas-cliente-historico'], ['aguarde', 'cliente-historico']];
const documentos = [...ficha, ['toque', 'abas-cliente-documentacao'], ['aguarde', 'cliente-documentacao']];
// FOTOS_PDV_FIXTURE.A.tipos.fachada. A mesma ficha também pode conter um documento restrito.
const verFachada = 'cliente-foto-ver-87758a09-e692-54eb-8bc6-85da99db0fd2';
const novaFicha = [...carteira, ['toque', 'clientes-novo'], ['aguarde', 'folha-novo-cliente']];
const caso = (id, perfis, passos) => ({ id, perfis, passos });
const trechoDaFicha = estado => [
  ['ache', linhasDaFicha[estado], { vertical: 'cliente-rolagem' }],
  ['foto', estado, linhasDaFicha[estado]],
];

function rotas(sufixo, perfis) {
  const rota = 'rota' + sufixo;
  const abrir = [['menu', 'core-' + rota], ['aguarde', 'rota-filtro']];
  const filtrar = [...abrir, ['toque', 'rota-filtro'], ['aguarde', 'rota-folha']];
  return [
    caso(rota + '-dia', perfis, [
      ...abrir, ['foto', 'visitas', 'rota-filtro', '/m/' + rota],
      ['se', 'rota-vazia', [['foto', 'sem-visitas', 'rota-vazia']]],
      ['se', 'route', [
        ['ache', 'prefixo:stop-open-'], ['foto', 'paradas', 'prefixo:stop-open-'],
        ['toque', 'prefixo:stop-open-'], ['foto', 'ficha-da-parada', 'cliente-resumo'],
        ['voltar'], ['foto', 'retorno', 'rota-filtro'],
      ]],
    ]),
    caso(rota + '-filtros', perfis, [
      ...filtrar, ['foto', 'filtros', 'rota-folha'],
      ['toque', 'rota-filtro-cidade-campo'], ['foto', 'cidades', 'rota-filtro-cidade-folha'],
      ['toque', 'rota-filtro-cidade-fechar'], ['toque', 'rota-filtro-bairro-campo'],
      ['foto', 'bairros', 'rota-filtro-bairro-folha'], ['toque', 'rota-filtro-bairro-fechar'],
      ['toque', 'rota-filtro-cliente'], ['escreva', 'rota-filtro-cliente', 'SemVisitaXYZ'],
      ['foto', 'busca', 'rota-filtro-cliente-limpar'],
      ['teclado', { alvo: 'rota-rotulo-cliente', ancora: 'rota-folha', valor: 'rota-busca-preenchida' }],
      ['ache', 'rota-folha-ver'], ['toque', 'rota-folha-ver'],
      ['foto', 'filtro-aplicado', 'rota-etiquetas'],
      ['se', 'rota-filtro-vazio', [['foto', 'sem-resultados', 'rota-filtro-vazio']]],
      ['toque', 'rota-filtro'], ['ache', 'rota-folha-limpar'], ['toque', 'rota-folha-limpar'], ['toque', 'rota-folha-ver'],
      ['foto', 'limpo', 'rota-filtro'],
    ]),
    caso(rota + '-calendario', perfis, [
      ...filtrar, ['ache', 'rota-filtro-data'], ['toque', 'rota-filtro-data'],
      ['foto', 'dia', 'rota-data-dia'], ['toque', 'rota-data-aba-mes'],
      ['foto', 'mes', 'rota-data-mes'], ['toque', 'rota-data-aba-ano'],
      ['foto', 'ano', 'rota-data-ano'], ['toque', 'rota-data-voltar'],
      ['foto', 'atalhos', 'rota-data-hoje'], ['toque', 'rota-data-hoje'],
      ['foto', 'volta-filtro', 'rota-folha'],
    ]),
  ];
}

// Uma parte das visitas já pode estar aberta na massa local. Se o aparelho
// solicitar justificativa de GPS, fornecê-la somente no banco descartável.
const checkin = [
  ...carteira, ['ache', 'customer-Auto Peças Quatro'], ['toque', 'customer-Auto Peças Quatro'],
  ['aguarde', 'cliente-resumo'],
  ['se', 'customer-checkin', [
    ['toque', 'customer-checkin'], ['foto', 'checkin', 'checkin-sheet'],
    ['sumiu', 'contem:Registrando check-in'],
    ['se', 'checkin-justificar', [
      ['foto', 'fora-do-raio', 'checkin-justificativa-ajuda'],
      ['escreva', 'checkin-justificativa', 'Visita simulada em homologacao'], ['teclado'],
      ['foto', 'justificativa', 'checkin-confirmar-justificativa'],
      ['toque', 'checkin-confirmar-justificativa'],
    ]],
    ['foto', 'registrado', 'checkin-abrir-ficha'], ['toque', 'checkin-abrir-ficha'],
  ]],
  ['foto', 'visita-aberta', 'customer-checkout'],
];
const checkout = [
  ...checkin, ['toque', 'customer-checkout'], ['foto', 'checkout', 'checkout-sheet'],
  ['se', 'checkout-with-order', [
    // A visita recém-aberta ainda não tem pedido. A alternativa desabilitada é visível.
    ['foto', 'sem-pedido-na-visita', 'checkout-with-order'],
    ['toque', 'checkout-no-order'], ['foto', 'motivos-sem-pedido', 'checkout-no-order'],
  ]],
  ['se', 'checkout-atendido', [['foto', 'atendimento', 'checkout-atendido']]],
  ['se', 'checkout-etapa-pesquisa', [
    ['foto', 'pesquisa', 'checkout-etapa-pesquisa'],
    ['se', 'pesquisa.etapa', [['foto', 'pendente', 'pesquisa.etapa']]],
    ['se', 'pesquisa.etapa-vazia', [['foto', 'sem-pendencia', 'pesquisa.etapa-vazia']]],
  ]],
  ['ache', 'reason-loja_fechada'], ['toque', 'reason-loja_fechada'],
  ['ache', 'checkout-tirar-foto'], ['foto', 'fachada-obrigatoria', 'checkout-foto-fachada'],
  // A foto não foi tirada. Não concluir a visita nem abrir câmera externa.
  ['toque', 'checkout-continue'], ['foto', 'continuar-visita', 'customer-checkout'],
];

const loja = [['menu', 'promotor-loja'], ['aguarde', 'loja.tela']];
const coletas = [
  ...checkin, ['rota', '/'], ['aguarde', 'abrir-perfil'], ...loja,
  ['se', 'loja.iniciar.botao', [
    ['foto', 'antes-de-iniciar', 'loja.iniciar'], ['toque', 'loja.iniciar.botao'],
  ]],
  ['aguarde', 'loja.checklist'],
];

export const casos = [
  caso('clientes-busca', todos, [
    ...carteira, ['foto', 'carteira', 'customer-search', '/m/clientes'],
    ['toque', 'customer-search'], ['escreva', 'customer-search', 'SemClienteXYZ'],
    ['foto', 'teclado', 'customer-search-limpar'], ['teclado'],
    ['foto', 'sem-resultados', 'clientes-vazio'], ['toque', 'customer-search-limpar'],
    ['ache', 'customer-Auto Peças Um'], ['foto', 'carteira-restaurada', 'customer-Auto Peças Um'],
  ]),
  caso('clientes-situacao', todos, [
    ...carteira, ['toque', 'clientes-filtro'], ['foto', 'situacoes', 'clientes-folha'],
    ['toque', 'clientes-folha-vencidos'], ['foto', 'devendo', 'clientes-folha-ver'],
    ['toque', 'clientes-folha-ver'], ['foto', 'resultado', 'filter-vencidos'],
    ['toque', 'clientes-filtro'], ['toque', 'clientes-folha-bloqueados'],
    ['toque', 'clientes-folha-sem_compra'], ['foto', 'combinados', 'clientes-folha'],
    ['toque', 'clientes-folha-limpar'], ['toque', 'clientes-folha-ver'], ['foto', 'sem-filtros', 'customer-search'],
  ]),
  caso('cliente-ficha', todos, [
    ...ficha, ['foto', 'resumo', 'cliente-cadastro', '/m/cliente'],
    ['se', 'cliente-credito', [['foto', 'credito', 'cliente-credito']]],
    ['ache', 'cliente-enderecos'], ['foto', 'enderecos', 'cliente-enderecos'],
    ...trechoDaFicha('contatos'), ...trechoDaFicha('performance'),
    ['se', 'cliente-ver-itens', [['toque', 'cliente-ver-itens'], ['foto', 'compras', 'cliente-ultimos-itens']]],
    ...trechoDaFicha('fim'), ['voltar'], ['foto', 'retorno-lista', 'customer-search'],
  ]),
  caso('cliente-pesquisa', todos, [
    ...ficha, ['toque', 'customer-pesquisa'], ['foto', 'pesquisas', 'folha-pesquisa-cliente'],
    ['foto', 'conteudo', 'pesquisa.ficha'], ['voltar'], ['foto', 'retorno', 'cliente-resumo'],
  ]),
  caso('cliente-historico', comHistorico, [
    ...historico, ['foto', 'historico', 'historico-contagem'], ['toque', 'historico-filtro'],
    ['foto', 'filtrar-notas', 'folha-filtrar-notas'], ['toque', 'filtro-periodo-datas'],
    ['foto', 'intervalo', 'filtro-datas'], ['toque', 'campo:De'],
    ['escreva', 'campo:De', '31022026'],
    ['teclado', { alvo: 'historico-rotulo-de', ancora: 'folha-filtrar-notas', valor: 'historico-de-preenchido' }],
    ['ache', 'filtro-datas-erro'],
    ['foto', 'datas-invalidas', 'filtro-datas-erro'], ['ache', 'filtro-ver'],
    ['foto', 'acoes', 'filtro-ver'], ['toque', 'filtro-limpar'], ['toque', 'filtro-ver'],
    ['foto', 'retorno', 'historico-contagem'],
  ]),
  caso('cliente-historico-sem-sinal', comHistorico, [
    ...ficha, ['offline', true], ['toque', 'abas-cliente-historico'],
    ['foto', 'sem-rede', 'historico-erro'], ['offline', false], ['toque', 'historico-erro-tentar'],
    ['foto', 'reconectado', 'nota-5001'],
  ]),
  caso('cliente-nota', comHistorico, [
    ...historico, ['foto', 'notas', 'nota-5001'], ['toque', 'nota-5001'],
    ['foto', 'folha-nota', 'folha-nota'],
    ['se', 'nota-baixar', [['foto', 'confirmacao', 'nota-baixar'], ['toque', 'nota-baixar']]],
    ['se', 'nota-erro', [['foto', 'falha-nota', 'nota-erro']]],
    ['foto', 'detalhe', 'nota-detalhe'],
    ['se', 'tabela-parcelas', [['foto', 'parcelas', 'tabela-parcelas']]],
    ['ache', 'nota-ver-itens'], ['toque', 'nota-ver-itens'], ['foto', 'itens-da-nota', 'folha-itens-nf'],
    ['voltar'], ['foto', 'retorno-nota', 'folha-nota'],
  ]),
  caso('cliente-documentos', todos, [
    ...documentos, ['foto', 'documentos', 'cliente-documentacao'],
    ['se', 'documentos-erro', [['foto', 'consulta-erro', 'documentos-erro']]],
    ['se', 'documentos-vazio', [['foto', 'sem-documentos', 'documentos-vazio']]],
    ['foto', 'lista', 'tabela-documentos'],
    ['se', 'prefixo:documento-', [
      ['toque', 'prefixo:documento-'],
      ['se', 'folha-documento-erro', [['foto', 'documento-erro', 'documento-erro'], ['voltar']]],
    ]],
    ['se', 'prefixo:cliente-foto-adicionar-', [
      ['toque', 'prefixo:cliente-foto-adicionar-'], ['foto', 'origem-foto', 'folha-foto-pdv'],
      ['toque', 'folha-foto-pdv-cancelar'], ['foto', 'retorno', 'cliente-documentacao'],
    ]],
  ]),
  caso('cliente-documentos-sem-sinal', todos, [
    ...ficha, ['offline', true], ['toque', 'abas-cliente-documentacao'],
    ['foto', 'sem-rede', 'documentos-erro'], ['offline', false], ['toque', 'documentos-erro-tentar'],
    ['sumiu', 'documentos-carregando'], ['ausente', 'documentos-erro'],
    ['foto', 'reconectado', 'tabela-documentos'],
  ]),
  caso('cliente-visor-foto', todos, [
    ...documentos, ['toque', verFachada], ['aguarde', 'visor-foto'],
    ['sumiu', 'visor-foto-carregando'], ['ausente', 'visor-foto-erro'],
    // A montagem da imagem permite o gesto. Só o onLoad libera as capturas.
    ['aguarde', 'visor-foto-imagem', 3000], ['foto', 'fachada', 'visor-foto-carregada', '/foto'],
    ['zoom', 'visor-foto-imagem'], ['foto', 'ampliada', 'visor-foto-carregada'],
    ['se', 'visor-foto-mais', [
      ['toque', 'visor-foto-mais'], ['foto', 'menu', 'visor-foto-menu'], ['toque', 'visor-foto-trocar'],
      ['foto', 'troca', 'folha-foto-pdv'], ['toque', 'folha-foto-pdv-cancelar'],
    ]],
    ['toque', 'visor-foto-fechar'], ['foto', 'retorno', 'cliente-documentacao'],
  ]),
  // repositorioNotasSql devolve pdf nulo. O atalho abaixo testa somente o visor
  // com PDF local de duas páginas, nunca comprova a integração da NF com o PDF.
  caso('cliente-visor-pdf', todos, [
    ...ficha, ['rota', '/pdf?arquivo=bbbbbbbb-0003-4000-8000-000000000001'],
    ['aguarde', 'visor-foto'], ['sumiu', 'visor-foto-carregando'],
    ['ausente', 'visor-foto-erro'], ['ausente', 'visor-foto-imagem'], ['ausente', 'visor-pdf-pagina-2'],
    ['foto', 'primeira-pagina', 'visor-pdf-pagina-1', '/pdf'], ['role'], ['role'],
    ['ausente', 'visor-foto-erro'], ['foto', 'segunda-pagina', 'visor-pdf-pagina-2'],
    ['zoom', 'visor-foto'], ['foto', 'ampliada', 'visor-pdf-pagina-2'],
    ['toque', 'visor-foto-fechar'], ['foto', 'retorno', 'cliente-resumo'],
  ]),
  caso('cliente-pdf-indisponivel', todos, [
    ...ficha, ['rota', '/pdf?arquivo=bbbbbbbb-0003-4000-8000-000000000002'],
    ['foto', 'erro', 'visor-foto-erro'], ['toque', 'visor-foto-fechar'], ['foto', 'retorno', 'cliente-resumo'],
  ]),
  caso('cliente-anexos-sem-sinal', todos, [
    ...documentos, ['aguarde', verFachada], ['offline', true],
    ['toque', verFachada], ['foto', 'foto-indisponivel', 'visor-foto-erro'],
    ['toque', 'visor-foto-fechar'], ['aguarde', 'cliente-documentacao'],
    ['rota', '/pdf?arquivo=bbbbbbbb-0003-4000-8000-000000000001'],
    ['foto', 'pdf-indisponivel', 'visor-foto-erro'], ['offline', false], ['toque', 'visor-foto-fechar'],
  ]),
  caso('cliente-inclusao', vendedor, [
    ...novaFicha, ['foto', 'folha', 'novo-cliente-documento'], ['toque', 'novo-cliente-salvar'],
    ['foto', 'obrigatorios', 'novo-cliente-documento'], ['toque', 'novo-cliente-razao_social'],
    ['escreva', 'novo-cliente-razao_social', 'Loja Teste FDV'], ['foto', 'teclado', 'novo-cliente-salvar'],
    ['teclado', { alvo: 'novo-cliente-rotulo-nome', ancora: 'novo-cliente-salvar', valor: 'novo-cliente-nome-preenchido' }],
    ['toque', 'novo-cliente-cancelar'], ['foto', 'confirmar-descarte', 'novo-cliente-folha-descartar'],
    ['toque', 'novo-cliente-continuar'], ['foto', 'continuar', 'folha-novo-cliente'],
    ['toque', 'novo-cliente-cancelar'], ['toque', 'novo-cliente-descartar'], ['foto', 'retorno', 'customer-search'],
  ]),
  caso('cliente-duplicado', vendedor, [
    ...novaFicha, ['toque', 'novo-cliente-documento'], ['escreva', 'novo-cliente-documento', '33333333000191'],
    ['teclado'], ['foto', 'ja-cadastrado', 'novo-cliente-abrir-existente'],
    ['toque', 'novo-cliente-abrir-existente'], ['foto', 'confirmacao', 'novo-cliente-folha-descartar'],
    ['toque', 'novo-cliente-descartar'], ['foto', 'ficha-existente', 'cliente-resumo'],
  ]),
  caso('cliente-enderecos', vendedor, [
    ...novaFicha, ['ache', 'novo-cliente-uf-campo'], ['foto', 'principal', 'novo-cliente-uf-campo'],
    ['toque', 'novo-cliente-uf-campo'], ['foto', 'estados', 'novo-cliente-uf-folha'],
    ['ache', 'novo-cliente-uf-opcao-AM'], ['toque', 'novo-cliente-uf-opcao-AM'], ['pausa', 500],
    ['se', 'novo-cliente-municipio-ibge-campo', [
      ['toque', 'novo-cliente-municipio-ibge-campo'], ['foto', 'municipios', 'novo-cliente-municipio-ibge-folha'],
      ['escreva', 'novo-cliente-municipio-ibge-busca', 'Manaus'], ['teclado'],
      ['toque', 'novo-cliente-municipio-ibge-opcao-1302603'], ['pausa', 500],
      ['se', 'novo-cliente-bairro-ibge-campo', [
        ['toque', 'novo-cliente-bairro-ibge-campo'], ['foto', 'bairros', 'novo-cliente-bairro-ibge-folha'],
        ['toque', 'novo-cliente-bairro-ibge-fechar'],
      ]],
    ]],
    ['ache', 'novo-cliente-cobranca-mesmo'],
    ['foto', 'cobranca', 'novo-cliente-cobranca-mesmo'], ['ache', 'novo-cliente-entrega-mesmo'],
    ['foto', 'entrega', 'novo-cliente-entrega-mesmo'], ['toque', 'novo-cliente-cancelar'],
    ['toque', 'novo-cliente-descartar'],
  ]),
  caso('cliente-pagina-alternativa', vendedor, [
    ['rota', '/m/novo-cliente'], ['aguarde', 'tela-novo-cliente'], ['ausente', 'folha-novo-cliente'],
    ['foto', 'pagina', 'novo-cliente-documento', '/m/novo-cliente'], ['toque', 'novo-cliente-cancelar'],
  ]),
  caso('cliente-recusado', vendedor, [
    ...carteira, ['ache', 'customer-Auto Peças Seis'], ['toque', 'customer-Auto Peças Seis'],
    ['foto', 'recusa', 'cliente-recusado-erp'], ['toque', 'cliente-corrigir-reenviar'],
    ['foto', 'corrigir', 'folha-novo-cliente'], ['toque', 'novo-cliente-cancelar'],
  ]),
  ...rotas('', campo),
  ...rotas('-gestao', gestao),
  caso('cliente-visita', todos, checkout),
  caso('cliente-bloqueio', vendedor, [
    ...checkin, ['rota', '/'], ['aguarde', 'abrir-perfil'], ['menu', 'core-rota'],
    ['ache', 'stop-action-4'],
    ['toque', 'stop-action-4'], ['foto', 'bloqueio', 'blocked-sheet'],
    ['toque', 'blocked-checkout'], ['foto', 'checkout', 'checkout-sheet'], ['toque', 'checkout-continue'],
  ]),
  caso('loja-promotor', promotor, [
    ...loja, ['foto', 'loja', 'loja.tela', '/m/loja'],
    ['se', 'loja.sem-checkin', [['foto', 'sem-visita', 'loja.sem-checkin']]],
    ['se', 'loja.encerrada', [['foto', 'encerrada', 'loja.encerrada']]],
    ['se', 'loja.iniciar', [['foto', 'inicio', 'loja.iniciar']]],
    ['ausente', 'pedido-novo'], ['ausente', 'pedido-novo-em-nome'],
  ]),
  caso('loja-coleta', promotor, [
    ...coletas, ['foto', 'checklist', 'loja.checklist'], ['ache', 'loja.share.nossas'],
    ['foto', 'share', 'loja.share'],
    ['se', 'loja.share.nossas', [
      ['toque', 'prefixo:loja.categoria.'], ['escreva', 'loja.share.nossas', '5'], ['teclado'], ['escreva', 'loja.share.total', '1'],
      ['foto', 'teclado', 'loja.share.total'], ['teclado'], ['ache', 'loja.share.salvar'], ['toque', 'loja.share.salvar'],
      ['foto', 'share-invalido', 'loja.share'],
    ]],
    ['ache', 'loja.gondola.nao_conforme'], ['toque', 'loja.gondola.nao_conforme'],
    ['ache', 'loja.gondola.salvar'], ['foto', 'gondola', 'loja.gondola.motivo'], ['toque', 'loja.gondola.salvar'],
    ['foto', 'foto-pendente', 'loja.gondola'],
  ]),
  caso('loja-ruptura', promotor, [
    ...coletas, ['ache', 'loja.ruptura'], ['foto', 'ruptura', 'loja.ruptura'],
    ['se', 'loja.ruptura.vazio', [['foto', 'sem-mix', 'loja.ruptura.vazio']]],
    ['ache', 'prefixo:loja.mix.'], ['toque', 'prefixo:loja.mix.'],
    ['foto', 'opcoes', 'loja.mix.folha'], ['voltar'], ['foto', 'retorno', 'loja.ruptura'],
  ]),
  caso('loja-preco', promotor, [
    ...coletas, ['ache', 'loja.preco.produto'], ['foto', 'preco', 'loja.preco'],
    ['toque', 'loja.preco.produto'], ['foto', 'produtos', 'loja.preco.folha'],
    ['toque', 'prefixo:loja.preco.produto.'], ['escreva', 'loja.preco.valor', '999999'],
    ['teclado'], ['ache', 'loja.preco.salvar'], ['toque', 'loja.preco.salvar'],
    ['foto', 'conferencia', 'loja.preco'], ['se', 'loja.aviso', [['foto', 'registro', 'loja.aviso']]],
    ['ache', 'loja.encerrar'], ['foto', 'pendencias', 'loja.encerrar'],
  ]),
];
