// Apenas na API descartável. Cada caso parte do Início. As rotas pertencem
// às telas carregadas, nunca às folhas, aos filtros ou aos estados de erro.
const gestao = ['gerente', 'supervisor'];
const alunos = ['vendedor', 'promotor', ...gestao];
const equipe = ['menu', 'gestor-equipe'];
const aprovacao = 'prefixo:gestor-aprovacao-';
const membro = 'prefixo:gestor-membro-';
const pesquisas = ['menu', 'pesquisa-pesquisas'];
const treinar = ['menu', 'treinamento-treinar'];
const trilha = 'prefixo:treinar-trilha-';
const licao = 'prefixo:treinar-licao-';
const alternativa = n => 'treinar-alternativa-aaab0000-0000-4000-8000-00000000000' + n;

const fotoSe = (id, nome) => ['se', id, [['foto', nome, id]]];
const abrir = id => [['ache', id], ['toque', id]];
const trocar = (id, nome) => [['toque', id], ['pausa', 500], ['foto', nome, id]];
const iniciarPesquisa = [
  pesquisas, ['aguarde', 'pesquisas.disponivel-1'], ['toque', 'pesquisas.disponivel-1'],
  ['aguarde', 'pesquisa.pergunta-1.sim'],
];
// A base mantém os lotes já distribuídos. O toque e a foto já aguardam
// o próprio alvo. Eliminando só essas esperas repetidas, cabe registrar
// também a correção sem rolar pelo usuário nem enviar uma resposta válida.
const baseValidacao = [
  ...iniciarPesquisa, ['foto', 'inicio', 'pesquisa.progresso', '/m/responder-pesquisa'],
  ['ache', 'pesquisa.pergunta-4.numero'], ['foto', 'meio', 'pesquisa.pergunta-4.numero'],
  ['ache', 'pesquisa.pergunta-8.foto-tirar'], ['foto', 'anexo', 'pesquisa.pergunta-8.foto-tirar'],
  // A barra é fixa. Só o último campo comprova que a rolagem chegou ao final do formulário.
  ['ache', 'pesquisa.pergunta-9.codigo', { vertical: 'pesquisa.responder' }], ['foto', 'rodape', 'pesquisa.descartar'],
  ['toque', 'pesquisa.descartar'], ['foto', 'confirmar-descarte', 'pesquisa.confirmar-descartar'],
  ['toque', 'pesquisa.dialogo-descartar-cancelar'], ['aguarde', 'pesquisa.enviar'],
  ['toque', 'pesquisa.enviar'], ['aguarde', 'pesquisa.pergunta-1.erro'],
  ['foto', 'obrigatorias', 'pesquisa.pergunta-1.erro'],
];
const validacaoPesquisa = {
  id: 'pesquisa-validacao', perfis: alunos, passosBase: baseValidacao,
  passos: [
    ...baseValidacao.filter(([acao, alvo], i) => {
      if (acao !== 'aguarde') return true;
      const [proxima, id, ancora] = baseValidacao[i + 1];
      return !(proxima === 'toque' && id === alvo || proxima === 'foto' && ancora === alvo);
    }),
    ['toque', 'pesquisa.pergunta-1.sim'], ['foto', 'corrigida', 'pesquisa.pergunta-1.sim'],
  ],
};

const abrirRanking = [treinar, ...abrir('treinar-abrir-ranking'), ['aguarde', 'treinar-ranking']];

// RN-GES-08. Aprovar é imediato. Documentar o botão e as duas validações
// com motivo vazio, sem enviar qualquer decisão ao módulo Vendedor.
function motivos(acao) {
  return {
    id: 'gestao-' + acao,
    perfis: ['gerente'],
    passos: [
      ['menu', 'gestor-aprovacoes'], ...abrir(aprovacao),
      ['foto', 'decisoes', 'gestor-decidir-aprovar'],
      ['toque', 'gestor-decidir-' + acao],
      ['foto', 'motivo', 'gestor-decidir-motivo'],
      ['toque', 'gestor-decidir-confirmar'],
      ['foto', 'obrigatorio', 'contem:Escreva o motivo com pelo menos'],
      ['toque', 'gestor-decidir-motivo'],
      ['escreva', 'gestor-decidir-motivo', 'Revisar quantidade de teste'],
      ['foto', 'teclado', 'gestor-decidir-motivo'],
      // O Voltar nativo pode fechar a folha. Toque só no rótulo e exija o mesmo texto ao recolher.
      ['teclado', { alvo: 'gestor-rotulo-motivo', ancora: 'gestor-folha-decidir', valor: 'gestor-motivo-preenchido' }],
      ['foto', 'preenchido', 'gestor-decidir-confirmar'],
      ['toque', 'gestor-folha-decidir-rodape'],
      ['aguarde', 'gestor-decidir-aprovar'],
      ['toque', 'gestor-folha-decidir-rodape'],
      ['foto', 'retorno', 'gestor-fila-resumo'],
    ],
  };
}

const indicadores = [
  'vendas_cents', 'pedidos', 'positivados', 'ticket_medio_cents',
  'atingimento_meta_pct', 'cobertura_pct', 'conformidade_pct', 'ruptura_pct',
];
const chip = i => 'ranking-indicador-' + i;

export const casos = [
  // 07. A tela Equipe não tem campo de busca. Período e indicador ficam no ranking.
  {
    id: 'gestao-equipe', perfis: gestao, passos: [
      equipe, ['foto', 'resumo', 'gestor-resumo', '/m/equipe'],
      fotoSe('gestor-equipes', 'equipes'), ['ache', membro], ['foto', 'membros', membro],
      ['toque', membro], ['foto', 'ficha', 'texto:Tempo em cliente', '/m/equipe-membro'],
      ['role'], ['foto', 'indicadores', 'gestor-ficha'],
      ['role'], ['foto', 'fim', 'gestor-ficha'],
      fotoSe('gestor-trajeto', 'trajeto'), fotoSe('gestor-pedido-em-nome', 'pedido-em-nome'),
      ['voltar'], ['foto', 'retorno', 'gestor-equipe'],
    ],
  },
  {
    id: 'gestao-ranking', perfis: gestao, passos: [
      equipe, ['toque', 'gestor-abrir-ranking'],
      ['aguarde', 'gestor-ranking'], ['pausa', 500],
      ['foto', 'mensal', 'ranking-periodo-mensal', '/m/equipe-ranking'],
      ...trocar('ranking-periodo-diario', 'dia'), ...trocar('ranking-periodo-semanal', 'semana'),
      ...indicadores.slice(1).flatMap((indicador, i) => [
        ['horizontal', chip(indicadores[i]), chip(indicador)],
        ...trocar(chip(indicador), indicador.replaceAll('_', '-')),
      ]),
      ['voltar'], ['foto', 'retorno', 'gestor-abrir-ranking'],
    ],
  },
  {
    id: 'gestao-aprovacoes', perfis: gestao, passos: [
      ['menu', 'gestor-aprovacoes'], ['foto', 'fila', 'gestor-fila-resumo', '/m/aprovacoes'],
      fotoSe('texto:Nada aguardando aprovação', 'vazia'), fotoSe(aprovacao, 'pendente'),
      ['role'], ['foto', 'fim', 'gestor-aprovacoes'],
    ],
  },
  motivos('devolver'), motivos('rejeitar'),
  {
    id: 'gestao-alertas', perfis: gestao, passos: [
      ['menu', 'gestor-alertas'], ['foto', 'lista', 'gestor-alertas', '/m/alertas'],
      fotoSe('texto:Nenhum alerta na sua equipe', 'vazia'),
      fotoSe('prefixo:gestor-pendencia-', 'pendencia'),
      fotoSe('prefixo:gestor-alerta-', 'alerta'), ['role'], ['foto', 'fim', 'gestor-alertas'],
      ['se', 'prefixo:gestor-dispensar-', [
        ['toque', 'prefixo:gestor-dispensar-'], ['foto', 'dispensado', 'texto:Dispensado'],
      ]],
    ],
  },

  // 08. A folha na ficha de cliente e a etapa obrigatória ficam em visitas.mjs.
  // A câmera externa não deve fotografar o laboratório do Device Farm.
  {
    id: 'pesquisa-lista', perfis: alunos, passos: [
      pesquisas, ['aguarde', 'pesquisas'], ['pausa', 500],
      ['foto', 'lista', 'pesquisas', '/m/pesquisas'],
      fotoSe('pesquisas.vazio', 'vazia'), fotoSe('pesquisas.fila', 'fila'),
      fotoSe('pesquisas.secao-respondidas', 'respondidas'), fotoSe('pesquisas.secao-cliente', 'por-cliente'),
      ['role'], ['foto', 'fim', 'pesquisas'],
    ],
  },
  validacaoPesquisa,
  {
    id: 'pesquisa-resposta', perfis: alunos, passos: [
      ...iniciarPesquisa, ['toque', 'pesquisa.pergunta-1.sim'],
      ...abrir('pesquisa.pergunta-2.opcao-1'), ['foto', 'unica', 'pesquisa.pergunta-2.opcao-1'],
      ...abrir('pesquisa.pergunta-3.opcao-1'), ...abrir('pesquisa.pergunta-3.opcao-2'),
      ['foto', 'multipla', 'pesquisa.pergunta-3.opcao-2'],
      ...abrir('pesquisa.pergunta-4.numero'), ['escreva', 'pesquisa.pergunta-4.numero', '4'],
      ['foto', 'numerico', 'pesquisa.pergunta-4.numero'], ['teclado'],
      ...abrir('pesquisa.pergunta-5.texto'), ['escreva', 'pesquisa.pergunta-5.texto', 'Amostra de teste'],
      ['foto', 'observacao', 'pesquisa.pergunta-5.texto'], ['teclado'],
      ...abrir('pesquisa.pergunta-6.escala-4'), ['foto', 'escala', 'pesquisa.pergunta-6.escala-4'],
      ...abrir('pesquisa.pergunta-7.data'), ['escreva', 'pesquisa.pergunta-7.data', '30/06/2027'],
      ['foto', 'data', 'pesquisa.pergunta-7.data'], ['teclado'],
      ...abrir('pesquisa.pergunta-9.codigo'), ['escreva', 'pesquisa.pergunta-9.codigo', '7891234567895'],
      ['foto', 'codigo', 'pesquisa.pergunta-9.codigo'], ['teclado'],
      ...abrir('pesquisa.enviar'), ['foto', 'confirmacao', 'pesquisa.confirmar-enviar'],
      ['toque', 'pesquisa.folha-enviar-rodape'], ['foto', 'revisao', 'pesquisa.enviar'],
      ['toque', 'pesquisa.enviar'], ['toque', 'pesquisa.confirmar-enviar'],
      ['foto', 'registrada', 'pesquisa.enviada'], ['toque', 'pesquisa.voltar'],
      ['foto', 'retorno', 'pesquisas'],
    ],
  },

  // 09. O mínimo real da lição é verificado pelo app (RN-TRE-04).
  // A tentativa em branco e o acerto usam apenas as alternativas da base fictícia.
  {
    id: 'treinar-trilha', perfis: alunos, passos: [
      treinar, ['foto', 'nivel', 'treinar-nivel', '/m/treinar'],
      ['ache', 'treinar-medalhas'], ['foto', 'medalhas', 'treinar-medalhas'],
      fotoSe('texto:Nenhuma trilha agora', 'vazia'), ['ache', trilha], ['foto', 'cursos', trilha],
      ['toque', trilha], ['foto', 'mapa', 'prefixo:treinar-modulo-', '/m/treinar-trilha'],
      ['ache', licao], ['foto', 'licoes', licao], ['toque', licao],
      ['foto', 'leitura', 'treinar-licao-texto', '/m/treinar-licao'],
      ['ache', 'treinar-cronometro'], ['foto', 'tempo', 'treinar-cronometro'],
    ],
  },
  {
    id: 'treinar-jornada', perfis: alunos, passos: [
      treinar, ...abrir(trilha), ...abrir(licao), ['ache', 'treinar-cronometro'],
      ['aguarde', 'texto:Mínimo atingido', 40000], ['foto', 'liberada', 'treinar-fazer-quiz'],
      ['toque', 'treinar-fazer-quiz'],
      ['foto', 'questoes', 'prefixo:treinar-questao-', '/m/treinar-quiz'],
      ...abrir(alternativa(2)), ...abrir('treinar-quiz-enviar'),
      ['foto', 'incompleto', 'treinar-quiz-enviar-assim'],
      ['toque', 'treinar-quiz-revisar'], ['foto', 'revisao', 'treinar-quiz-enviar'],
      ['toque', 'treinar-quiz-enviar'], ['toque', 'treinar-quiz-enviar-assim'],
      ['ache', 'treinar-quiz-de-novo'], ['foto', 'reprovacao', 'treinar-quiz-de-novo'],
      ['toque', 'treinar-quiz-de-novo'], ['ache', alternativa(1), 'cima'],
      ['foto', 'repeticao', alternativa(1)], ['toque', alternativa(1)],
      ...abrir(alternativa(3)), ['ache', 'treinar-quiz-enviar'], ['foto', 'completo', 'treinar-quiz-enviar'],
      ['toque', 'treinar-quiz-enviar'], ['ache', 'treinar-quiz-resultado'],
      ['foto', 'resultado', 'treinar-quiz-resultado'], fotoSe('treinar-celebracao', 'conquista'),
      ...abrir('treinar-voltar-trilha'), ['foto', 'retorno', 'prefixo:treinar-modulo-'],
    ],
  },
  {
    id: 'treinar-ranking', perfis: alunos, passos: [
      ...abrirRanking, ['pausa', 500], ['foto', 'semanal', 'treinar-ranking', '/m/treinar-ranking'],
      fotoSe('ranking-minha-posicao', 'minha-posicao'), fotoSe('texto:Ninguém pontuou ainda', 'vazio'),
      ...trocar('ranking-periodo-mensal', 'mes'), ...trocar('ranking-periodo-acumulado', 'geral'),
      ...trocar('ranking-escopo-equipe', 'equipe'),
      ['horizontal', 'ranking-escopo-equipe', 'ranking-escopo-regional'],
      ...trocar('ranking-escopo-regional', 'regional'), ['role'], ['foto', 'fim', 'treinar-ranking'],
    ],
  },
  {
    id: 'treinar-conexao', perfis: alunos, passos: [
      ...abrirRanking, ['aguarde', 'contem:Atualizado às'],
      // Reservar a combinação mês/equipe para a primeira leitura sem rede.
      ['toque', 'ranking-escopo-equipe'], ['pausa', 500], ['aguarde', 'contem:Atualizado às'],
      ['offline', true], ['toque', 'ranking-periodo-mensal'], ['foto', 'sem-rede', 'ranking-aviso'],
      ['toque', 'ranking-periodo-semanal'], ['pausa', 500], ['aguarde', 'ranking-aviso'], ['foto', 'cache', 'contem:Atualizado às'],
      ['offline', false], ['toque', 'ranking-periodo-mensal'], ['pausa', 500], ['foto', 'retomada', 'contem:Atualizado às'],
    ],
  },
];
