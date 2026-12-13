// Somente na homologação isolada. Os dois IDs identificam registros da carga de teste
// sem destino externo. Não abrir o primeiro recado arbitrariamente (pode ter um link).
const recado = 'aabb1000-0000-4000-8000-000000000001';
const tarefa = 'aabb1000-0000-4000-8000-000000000002';
const campo = ['vendedor', 'promotor'];
const gestao = ['gerente', 'supervisor'];
const todos = [...campo, ...gestao];
const perfil = [['toque', 'abrir-perfil'], ['aguarde', 'perfil-rotulo']];
const troca = [...perfil, ['toque', 'perfil.trocar-senha'], ['aguarde', 'trocar-senha.folha']];

// O ProvedorSinoCabecalho fornece o sino no Campo. A Gestão tem seu próprio sino.
// O filtro por tipo evita confundir um recado com a caixa que marca a tarefa feita.
function central(variante, perfis, sino) {
  const lista = [
    ['toque', sino],
    ['aguarde', 'balao-recados'],
    ['ache', 'balao-ver-todos'],
    ['toque', 'balao-ver-todos'],
    ['aguarde', 'recados.tela'],
  ];
  return [
    {
      id: 'inicio-recados-' + variante, perfis,
      passos: [
        ['toque', sino],
        ['foto', 'balao', 'balao-recados'],
        ['ache', 'balao-ver-todos'],
        ['foto', 'balao-fim', 'balao-ver-todos'],
        ['toque', 'balao-ver-todos'],
        ['aguarde', 'recados-lista'],
        ['foto', 'todos', 'recados.tela', '/m/recados-e-tarefas'],
        ['toque', 'recados-filtro-recados'],
        ['ache', 'recados-item-' + recado],
        ['foto', 'recados', 'recados-item-' + recado],
        ['toque', 'recados-item-' + recado],
        ['foto', 'leitura', 'recados-folha-corpo'],
        ['toque', 'recados-folha-fechar'],
        ['foto', 'retorno', 'recados-item-' + recado],
      ],
    },
    {
      id: 'inicio-tarefas-' + variante, perfis,
      passos: [
        ...lista,
        ['toque', 'recados-filtro-tarefas'],
        ['ache', 'recados-item-' + tarefa],
        ['foto', 'tarefas', 'recados-item-' + tarefa],
        ['toque', 'recados-item-' + tarefa],
        // tarefa.tela também aparece no erro de registro ausente.
        ['foto', 'detalhe', 'tarefa-apoio', '/m/tarefa'],
        ['se', 'tarefa-observacao', [
          ['toque', 'tarefa-observacao'],
          ['foto', 'observacao', 'tarefa-observacao'],
          ['teclado'],
        ]],
        ['role'],
        ['foto', 'acoes', 'tarefa.tela'],
        ['toque', 'tarefa-voltar'],
        ['aguarde', 'recados.tela'],
      ],
    },
  ];
}

export const casos = [
  {
    id: 'inicio-resumo', perfis: todos,
    passos: [
      ['foto', 'inicio', 'abrir-perfil', '/'],
      ['role'],
      ['foto', 'indicadores', 'inicio'],
      ['ache', 'inicio-sincronizar'],
      ['foto', 'rodape', 'inicio-sincronizar'],
      ['ache', 'abrir-perfil', 'cima'],
    ],
  },
  {
    id: 'inicio-mais', perfis: campo,
    passos: [
      ['toque', 'tab-mais'],
      ['foto', 'lista', 'tela-mais', '/mais'],
      ['ache', 'mais-perfil'],
      ['foto', 'conta', 'mais-perfil'],
      ['se', 'mais-licenciado', [['foto', 'licenca', 'mais-licenciado']]],
      ['toque', 'mais-perfil'],
      ['aguarde', 'perfil-rotulo'],
      ['voltar'],
      ['aguarde', 'tela-mais'],
    ],
  },
  {
    id: 'inicio-perfil', perfis: todos,
    passos: [
      ...perfil,
      ['foto', 'conta', 'profile', '/profile'],
      ['ache', 'sync-now'],
      ['foto', 'sincronizacao', 'sync-now'],
      ['role'],
      ['foto', 'opcoes', 'profile'],
      ['se', 'outbox-card', [['foto', 'fila', 'outbox-card']]],
      ['ache', 'versao-app'],
      ['foto', 'versao', 'versao-app'],
    ],
  },
  {
    id: 'inicio-modulos', perfis: todos,
    passos: [
      ...perfil,
      ['ache', 'abrir-meus-modulos'],
      ['toque', 'abrir-meus-modulos'],
      ['foto', 'lista', 'meus-modulos.lista', '/m/meus-modulos'],
      ['ache', 'meus-modulos.atualizar'],
      ['foto', 'rodape', 'meus-modulos.atualizar'],
      ['voltar'],
      ['aguarde', 'profile'],
    ],
  },
  {
    id: 'inicio-atualizacao', perfis: todos,
    passos: [
      ...perfil,
      ['ache', 'verificar-atualizacao-botao'],
      ['toque', 'verificar-atualizacao-botao'],
      // A versão de teste é recente. Não instalar, baixar nem bloquear o APK.
      ['foto', 'aviso', 'verificar-atualizacao-nova'],
      ['toque', 'verificar-atualizacao-nova'],
      ['foto', 'detalhe', 'folha-atualizacao-bloco', '/atualizar-app'],
      ['toque', 'folha-atualizacao-fechar'],
      ['aguarde', 'profile'],
    ],
  },
  {
    id: 'inicio-troca-folha', perfis: todos,
    passos: [
      ...troca,
      ['foto', 'folha', 'trocar-senha.cancelar'],
      ['toque', 'trocar-senha.atual'],
      ['foto', 'teclado', 'trocar-senha.atual'],
      ['teclado'],
      // Campos sempre vazios. O precheck local bloqueia a chamada de troca.
      ['toque', 'trocar-senha.salvar'],
      ['teclado'],
      ['foto', 'validacao', 'trocar-senha.folha'],
      ['toque', 'trocar-senha.cancelar'],
      ['aguarde', 'perfil.trocar-senha'],
    ],
  },
  {
    id: 'inicio-recuperacao', perfis: todos,
    passos: [
      ...troca,
      ['toque', 'trocar-senha.esqueci'],
      // Só a recuperação autenticada tem e-mail fixo. Sem disparar mensagem.
      ['foto', 'conta', 'esqueci.email-fixo', '/esqueci-senha'],
      ['voltar'],
      ['aguarde', 'profile'],
    ],
  },
  {
    // O Perfil abre a folha, nunca a rota alternativa. Validá-las separadamente.
    id: 'inicio-troca-rota', perfis: todos,
    passos: [
      ['rota', '/trocar-senha'],
      ['aguarde', 'trocar-senha.tela'],
      ['teclado'],
      ['foto', 'formulario', 'trocar-senha.tela', '/trocar-senha'],
      ['ache', 'trocar-senha.salvar'],
      ['foto', 'rodape', 'trocar-senha.salvar'],
    ],
  },
  ...central('campo', campo, 'sino'),
  ...central('gestao', gestao, 'inicio-sino'),
  {
    // O sino atual abre Recados e tarefas. A central anterior continua registrada.
    id: 'inicio-notificacoes', perfis: todos,
    passos: [
      ['rota', '/m/notificacoes'],
      ['aguarde', 'notificacoes.tela'],
      ['ache', 'notificacoes.item.' + recado],
      ['foto', 'avisos', 'notificacoes.item.' + recado, '/m/notificacoes'],
      ['toque', 'notificacoes.item.' + recado],
      ['foto', 'leitura', 'notificacoes-folha-corpo'],
      ['toque', 'notificacoes-folha-fechar'],
      ['foto', 'retorno', 'notificacoes.tela'],
    ],
  },
  {
    id: 'inicio-metas', perfis: campo,
    passos: [
      ['rota', '/m/metas'],
      // O painel existe com e sem metas. O identificador goals só vem com dados.
      ['foto', 'painel', 'painel-metas', '/m/metas'],
      ['se', 'painel-metas-vazio', [['foto', 'sem-metas', 'painel-metas-vazio']]],
      ['role'],
      ['foto', 'indicadores', 'pagina-core-metas'],
      ['se', 'goals-idle-link', [['foto', 'sem-compra', 'goals-idle-link']]],
    ],
  },
  {
    id: 'inicio-performance', perfis: campo,
    passos: [
      ['ache', 'inicio.produtividade.abrir'],
      ['toque', 'inicio.produtividade.abrir'],
      ['foto', 'resultados', 'performance.tela', '/m/performance'],
      ['toque', 'performance-produtividade'],
      ['foto', 'produtividade', 'performance-visao'],
      ['toque', 'performance-filtro'],
      ['foto', 'atalhos', 'performance-folha-atalhos'],
      ['toque', 'performance-periodo-hoje'],
      ['foto', 'hoje', 'performance-periodo'],
      ['role'],
      ['foto', 'rodape', 'performance.tela'],
    ],
  },
  {
    id: 'inicio-periodo', perfis: campo,
    passos: [
      ['menu', 'core-performance'],
      ['toque', 'performance-filtro'],
      ['ache', 'performance-folha-escolher'],
      ['toque', 'performance-folha-escolher'],
      ...['dia', 'mes', 'ano'].flatMap(periodo => [
        ['toque', 'performance-folha-aba-' + periodo],
        ['foto', periodo, 'performance-folha-' + periodo],
      ]),
      ['toque', 'performance-folha-voltar'],
      ['aguarde', 'performance-folha-atalhos'],
      ['voltar'],
      ['aguarde', 'performance.tela'],
    ],
  },
  ...[campo, gestao].map(perfis => ({
    id: 'inicio-diagnostico-' + (perfis === campo ? 'campo' : 'gestao'), perfis,
    passos: [
      ...perfil,
      // Só o Campo exige sete toques com até três segundos entre eles para mostrar o suporte.
      ...(perfis === campo ? [['ache', 'versao-app'], ['toques', 'versao-app', 7]] : []),
      ['ache', 'diagnostico-alternar'],
      ['foto', 'suporte', 'diagnostico-alternar'],
      ['ache', 'diagnostico-enviar'],
      ['toque', 'diagnostico-enviar'],
      ['foto', 'folha', 'diagnostico-folha'],
      ['toque', 'diagnostico-descricao'],
      ['foto', 'teclado', 'diagnostico-descricao'],
      ['teclado'],
      ['toque', 'diagnostico-fechar'],
      ['aguarde', 'profile'],
    ],
  })),
  {
    id: 'inicio-sync-completa', perfis: todos,
    passos: [
      ...perfil,
      ['ache', 'sync-now'],
      ['segure', 'sync-now', 10500],
      // Se o intervalo mínimo ainda estiver ativo, o aviso não substitui o diálogo.
      ['se', 'sync-now-aviso-intervalo', [['foto', 'intervalo', 'sync-now-aviso-intervalo']]],
      ['foto', 'progresso', 'sync-completa'],
      ['se', 'sync-completa-fechar', [
        ['foto', 'falha', 'sync-completa-tentar'],
        ['toque', 'sync-completa-fechar'],
      ]],
      ['aguarde', 'profile', 25000],
    ],
  },
  ...[campo, gestao].map(perfis => ({
    id: 'inicio-sem-sinal-' + (perfis === campo ? 'campo' : 'gestao'), perfis,
    passos: [
      ...perfil,
      // No Campo a ação fica fixa mesmo rolando até a versão, com o suporte fechado.
      ...(perfis === campo ? [['ache', 'versao-app'], ['ausente', 'diagnostico-enviar']] : []),
      ['ache', 'verificar-atualizacao-botao'],
      ['foto', 'antes', 'verificar-atualizacao-botao'],
      // A consulta é pública, sem cache nem intervalo mínimo. Não abrir o download.
      ['offline', true, 'verificar-atualizacao-botao'],
      ['ache', 'texto:Sem sinal. Tente de novo com internet.'],
      ['foto', 'aviso', 'texto:Sem sinal. Tente de novo com internet.'],
      ['offline', false, 'verificar-atualizacao-botao'],
      ['foto', 'reconexao', 'verificar-atualizacao-nova'],
    ],
  })),
];
