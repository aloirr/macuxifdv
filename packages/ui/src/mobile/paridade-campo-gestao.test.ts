/** Renderiza o kit real em memória. Os elementos nativos registram as props recebidas, sem simular pixels do aparelho. */
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { View } from 'react-native';
import { describe, expect, it, vi } from 'vitest';

import { criarAgendadorSync } from './atualizacao';
import { CampoEscolha } from './campo-escolha-rn';
import { CampoSenha } from './campo-senha-rn';
import { CampoLeitura, CampoTexto, RotuloCampo } from './campo-texto-rn';
import * as componentes from './componentes';
import { Folha } from './folha';
import { LinhaChips } from './navegacao';
import { BotaoSincronizar, SincronizacaoProvider } from './sincronizacao';
import { ListaSuspensa } from './suspensa';
import { colors, contraste } from './tokens';
import { CabecalhoTela, Chip, Screen, type PropsCabecalhoTela } from './ui';
import { ProvedorSinoCabecalho } from './voltar';

vi.mock('expo-router', () => ({ router: {} }));
vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  type Props = {
    children?: ReactNode; style?: object; testID?: string; numberOfLines?: number; accessibilityLabel?: string;
    importantForAccessibility?: string; accessibilityRole?: string; accessible?: boolean; collapsable?: boolean; onPress?: () => void;
    pointerEvents?: string;
  };
  const elemento = (tag: string) => ({ children, style, testID, numberOfLines, accessibilityLabel, importantForAccessibility, accessibilityRole, accessible, collapsable, onPress, pointerEvents }: Props) => {
    const s = Object.assign({}, ...[style].flat(3).filter(Boolean));
    return createElement(tag, {
      'data-toque': pointerEvents, 'data-quebra': s.flexWrap,
      'data-nativo': collapsable === false ? 'sim' : undefined, 'data-acessivel': accessible, 'data-acao': onPress ? 'sim' : undefined,
      'data-papel': accessibilityRole, id: testID, 'aria-label': accessibilityLabel, 'data-linhas': numberOfLines, 'data-fundo': s.backgroundColor,
      'data-alinhamento': s.alignSelf, 'data-max': s.maxWidth, 'data-esquerda': s.left, 'data-direita': s.right,
      'data-altura-min': s.minHeight, 'data-cor': s.color, 'data-flex': s.flex,
      'data-cor-borda': s.borderColor, 'data-espessura': s.borderWidth,
      'data-oculto': importantForAccessibility === 'no-hide-descendants' ? 'sim' : undefined, 'data-rodape': s.bottom,
    }, children);
  };
  const View = elemento('div');
  return {
    View, Text: elemento('span'), TextInput: elemento('textarea'), Modal: View, ScrollView: elemento('section'), Pressable: elemento('button'),
    Platform: { OS: 'android', select: (x: { android: unknown }) => x.android },
    useWindowDimensions: () => ({ width: 320, height: 580, fontScale: 2 }),
    StyleSheet: { create: (s: object) => s, absoluteFill: {} },
    Animated: { View, Value: class { interpolate() { return 0; } } },
  };
});
vi.mock('react-native-safe-area-context', async () => ({
  SafeAreaProvider: (await import('react')).Fragment, initialWindowMetrics: null,
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native-svg', () => ({ default: 'svg', Circle: 'circle' }));
const iconeRenderizado = vi.hoisted(() => vi.fn());
vi.mock('./icon', () => ({ Icon: iconeRenderizado }));
vi.mock('./base', () => ({ useDentroDeCartao: () => false }));
vi.mock('./movimento-rn', async () => ({
  Pressionavel: (await import('react-native')).Pressable, useReduzirMovimento: () => true, useLeitorDeTela: () => false,
}));
vi.mock('./formulario', () => ({ CampoBusca: () => 'Busca', RotuloSecao: () => null }));

describe('AvisoRodape no Campo e Gestão', () => {
  it.each(['info', 'erro', 'sucesso'] as const)('o texto longo de %s cresce acima das ações e deixa o toque passar', async (tom) => {
    const { AvisoRodape } = await vi.importActual<typeof import('./base')>('./base');
    const texto = 'Escolha a forma de pagamento na aba Venda antes de gerar a sugestão.';
    const html = renderToStaticMarkup(h(AvisoRodape, { visivel: true, tom, texto, onFechar: vi.fn(), respiroInferior: 140 }));
    expect(html).toContain(texto);
    expect(html).not.toContain('data-linhas=');
    expect(html).toContain('data-toque="none"');
    expect(html).toContain('data-rodape="152"');
  });

  it('mostra Desfazer com o texto claro de apoio no grafite', async () => {
    const { AvisoRodape } = await vi.importActual<typeof import('./base')>('./base');
    const html = renderToStaticMarkup(h(AvisoRodape, {
      visivel: true, texto: 'Item removido', onFechar: vi.fn(), acao: { rotulo: 'Desfazer', onPress: vi.fn() },
    }));
    expect(html).toContain(`data-cor="${colors.darkMuted}">Desfazer</span>`);
    expect(html).toContain('data-quebra="wrap"');
    expect(html).toContain('data-toque="box-none"');
    expect(html).toContain('data-altura-min="48"');
    expect(html).not.toContain('data-linhas=');
  });

  it.each([
    ['erro', 'alert', colors.dangerOnDark, 'alert'],
    ['sucesso', 'check', colors.successOnDark, 'text'],
    ['info', null, null, 'text'],
  ] as const)('mantém o significado e o contraste do aviso de %s sobre grafite', async (tom, icone, cor, papel) => {
    const { AvisoRodape } = await vi.importActual<typeof import('./base')>('./base');
    iconeRenderizado.mockClear();
    const html = renderToStaticMarkup(h(AvisoRodape, { visivel: true, tom, texto: 'Aviso de teste', onFechar: vi.fn() }));
    expect(html).toContain(`data-fundo="${colors.ink}"`);
    expect(html).toContain(`data-papel="${papel}"`);
    if (icone && cor) {
      expect(iconeRenderizado.mock.calls[0]?.[0]).toMatchObject({ name: icone, color: cor });
      expect(contraste(cor, colors.ink)).toBeGreaterThanOrEqual(4.5);
    } else {
      expect(iconeRenderizado).not.toHaveBeenCalled();
    }
  });
});

describe('Rótulo visual de CampoTexto no Campo e Gestão', () => {
  it.each([
    ['novo-cliente-razao_social', 'Nome', true],
    ['gestor-decidir-motivo', 'Motivo', true],
    ['filtro-datas-de', 'De', false],
    ['filtro-datas-ate', 'Até', false],
  ] as const)('separa o alvo inerte da entrada %s e mantém uma única leitura', (testID, rotulo, obrigatorio) => {
    const html = renderToStaticMarkup(h(CampoTexto, { testID, rotulo, obrigatorio, valor: '', aoMudar: vi.fn() }));
    expect(html).toContain(`<div data-nativo="sim" data-acessivel="false" id="${testID}-rotulo">`);
    expect(html).toContain('data-oculto="sim"');
    expect(html).toContain(`</div><textarea id="${testID}"`);
    expect(html.match(/aria-label="[^"]*"/g)).toEqual([`aria-label="${rotulo}${obrigatorio ? ', obrigatório' : ''}"`]);
  });

  it('mantém o rótulo direto e sem identificador quando o chamador não define testID', () => {
    const html = renderToStaticMarkup(h(CampoTexto, { rotulo: 'De', valor: '', aoMudar: vi.fn() }));
    expect(html).toContain('</span><textarea');
    expect(html).not.toContain(' id=');
  });
});

describe('ListaSuspensa no Campo e Gestão', () => {
  const opcao = { id: 'pix', rotulo: 'Pix' };
  const lista = (props: Partial<Parameters<typeof ListaSuspensa>[0]>) => renderToStaticMarkup(
    h(ListaSuspensa, { rotulo: 'Forma', opcoes: [opcao], valor: null, placeholder: 'Escolha', rotuloFechar: 'Fechar', onChange: () => {}, ...props }),
  );
  it('mostra a indicação antes da tentativa, mantendo o valor e o nome acessível', () => {
    const html = lista({ obrigatorio: true, valor: 'pix' });
    expect(html).toContain('aria-label="Forma, obrigatório, Pix"');
    expect(html).toContain('>*</span>');
    expect(html).toContain(`data-fundo="${colors.campoObrigatorioBg}"`);
    expect(html).toContain(`data-cor-borda="${colors.campoObrigatorioBorda}"`);
  });
  it('destaca a falta visível e a anuncia uma vez, sem perder erros diferentes', () => {
    const html = lista({ obrigatorio: true, falta: 'Obrigatório' });
    expect(html).toContain('aria-label="Forma, obrigatório, Escolha"');
    expect(html).toContain('>Obrigatório</span>');
    expect(html).toContain(`data-cor-borda="${colors.danger}" data-espessura="2"`);
    expect(lista({ obrigatorio: true, falta: 'Saiu da lista' })).toContain('aria-label="Forma, obrigatório, Escolha, Saiu da lista"');
  });
  it.each([
    ['filtro', {}],
    ['bloqueado', { obrigatorio: true, desligado: true }],
    ['lista vazia', { obrigatorio: true, opcoes: [] }],
    ['todas vedadas', { obrigatorio: true, opcoes: [{ ...opcao, desabilitada: true }] }],
  ] as const)('preserva o aspecto sem indicação quando é %s', (_cenario, props) => {
    const html = lista(props);
    expect(html).not.toContain('>*</span>');
    expect(html).not.toContain(colors.campoObrigatorioBg);
    expect(html).not.toContain('obrigatório');
  });
});

describe('estrutura compartilhada do Campo e Gestão', () => {
  const cabecalho = (props: PropsCabecalhoTela) => renderToStaticMarkup(
    h(ProvedorSinoCabecalho, { value: h('button', null, 'Sino') }, h(CabecalhoTela, props)),
  );
  it('Voltar, ação contextual e sino ficam fora do azul sem perder o subtítulo em duas linhas', () => {
    const html = cabecalho({ titulo: 'Pedido', subtitulo: 'Cliente · em nome do vendedor', voltar: { label: 'Clientes', fallback: '/' }, direita: 'Atalho' });
    const [faixa, acoes] = html.split('id="cabecalho-tela-acoes"');
    expect(faixa).toContain(colors.faixa);
    expect(faixa).toMatch(/data-linhas="2"[^>]*>Cliente · em nome do vendedor/);
    expect(faixa).not.toContain('<button');
    expect(acoes).toContain(colors.surface);
    expect(acoes).toMatch(/Clientes.*Atalho.*Sino/);
  });
  it.each([null, 'C5007'])('o editor preserva cliente e vendedor ao ampliar o texto, com código %s', (erp) => {
    const subtitulo = 'Oficina de Manutenção de Veículos\nUnidade Norte\nEm nome de Vendedora da Filial Norte';
    const [faixa, acoes] = cabecalho({
      titulo: 'Novo pedido', subtitulo, subtituloCompleto: true, codigos: { erp },
      voltar: { label: 'Pedidos', fallback: '/' },
    }).split('id="cabecalho-tela-acoes"');
    expect(faixa).toContain(subtitulo);
    expect(faixa).toContain(`data-cor="${colors.faixaSub}"`);
    expect(faixa).toMatch(/data-linhas="2"[^>]*>Novo pedido/);
    expect(faixa!.match(/data-linhas=/g)).toHaveLength(1);
    if (erp) expect(faixa).toContain(`aria-label="Código ERP ${erp}, ${subtitulo}"`);
    expect(acoes).toMatch(/Pedidos.*Sino/);
  });
  it('mantém o título branco no azul mesmo com o sino sozinho na primeira linha clara', () => {
    const html = cabecalho({ titulo: 'Pedidos' });
    const [faixa, acoes] = html.split('id="cabecalho-tela-acoes"');
    expect(faixa).toContain(colors.faixa);
    expect(faixa).toContain(`data-cor="${colors.faixaTitulo}">Pedidos`);
    expect(faixa).not.toContain('<button');
    expect(acoes).toContain(colors.surface);
    expect(acoes).toContain('data-altura-min="48"><button>Sino</button>');
    expect(html.match(/Pedidos/g)).toHaveLength(1);
  });
  it('mantém o título na faixa compacta e a contagem junto aos atalhos da carteira', () => {
    const html = cabecalho({ titulo: 'Clientes', subtitulo: '5 na carteira', direita: h('button', null, 'Novo cliente') });
    const [faixa, acoes] = html.split('id="cabecalho-tela-acoes"');
    expect(faixa).toContain('Clientes');
    expect(faixa).not.toContain('<button');
    expect(acoes).toContain(colors.surface);
    expect(acoes).toMatch(/5 na carteira.*Novo cliente.*Sino/);
  });
  it.each(['Pedidos', 'Pedidos da equipe'])('%s oferece todo o espaço antes do sino ao grupo de ações', (titulo) => {
    const grupo = h(View, { style: { flex: 1 }, testID: 'grupo' },
      h('button', null, 'Filtro'), h('button', null, 'Novo'), h('button', null, 'Orçamento com IA'));
    const [faixa, acoes] = cabecalho({ titulo, direita: grupo }).split('id="cabecalho-tela-acoes"');
    expect(faixa).toContain(titulo);
    expect(faixa).not.toContain('<button');
    expect(acoes).toContain(colors.surface);
    expect(acoes).toMatch(/^[^>]*><div id="grupo" data-flex="1"><button>Filtro.*Novo.*Orçamento com IA<\/button><\/div><button>Sino/);
  });
  it('mantém a segunda linha (abaixo) na superfície clara sem colocar botões na faixa azul', () => {
    const busca = h(View, { style: { flex: 1 }, testID: 'busca-filtro' }, h('button', null, 'Filtro'));
    const criacao = h(View, { testID: 'barra-criacao' }, h('button', null, 'Novo pedido'), h('button', null, 'Gerar orçamento com IA'));
    const html = cabecalho({ titulo: 'Pedidos', direita: busca, abaixo: criacao });
    const [faixa, resto] = html.split('id="cabecalho-tela-acoes"');
    const [acoes, abaixo] = resto!.split('id="cabecalho-tela-abaixo"');
    expect(faixa).toContain('Pedidos');
    expect(faixa).not.toContain('<button');
    expect(acoes).toContain(colors.surface);
    expect(acoes).toMatch(/Filtro.*Sino/);
    expect(abaixo).toContain(colors.surface);
    expect(abaixo).toMatch(/Novo pedido.*Gerar orçamento com IA/);
  });
  it.each([
    [140, 122, 77, 1, true], [224, 122, 77, 1, true], [224, 150, 77, 2, true],
    [248, 150, 77, 2, true], [418, 150, 77, 2, true], [419, 150, 77, 2, false],
    [650, 150, 77, 2, false], [224, 122, 0, 1, false],
  ] as const)('formulário com %i dp úteis, topo %i, ações %i, fonte %f', (altura, topo, acoes, fonte, integral) => {
    expect(componentes.rolarFormularioInteiro(altura, topo, acoes, fonte)).toBe(integral);
  });
  it.each([true, false])('conta preserva os campos em uma rolagem, com barra móvel apenas se faltar altura (%s)', (integral) => {
    const decidir = vi.spyOn(componentes, 'rolarFormularioInteiro').mockReturnValue(integral);
    try {
      const html = renderToStaticMarkup(h(Screen, {
        cabecalho: { titulo: 'Trocar senha', voltar: { label: 'Perfil', fallback: '/' } },
        compacta: true, adaptarAltura: true, testID: 'trocar-senha.tela',
        children: h('input', { name: 'nova' }), rodape: h('button', null, 'Salvar senha'),
      }));
      expect(html.match(/<section/g)).toHaveLength(1);
      expect(html.match(/name="nova"/g)).toHaveLength(1);
      expect(html.match(/Salvar senha/g)).toHaveLength(1);
      expect(html).toMatch(/Trocar senha.*name="nova".*Salvar senha/);
      const corpo = html.split('<section')[1]!.split('</section>')[0]!;
      expect(corpo).toContain('name="nova"');
      expect(corpo.includes('Trocar senha')).toBe(integral);
      expect(corpo.includes('Salvar senha')).toBe(integral);
    } finally {
      decidir.mockRestore();
    }
  });
  it('folha com e sem teclado limita largura sem ancoragem lateral', () => {
    for (const evitarTeclado of [false, true]) {
      const html = renderToStaticMarkup(h(Folha, { visivel: true, rotuloFechar: 'Fechar', onFechar: vi.fn(), evitarTeclado, children: 'Itens' }));
      const abertura = html.match(/<div id="folha"[^>]*>/)?.[0];
      expect(abertura).toContain('data-alinhamento="center"');
      expect(abertura).toContain('data-max="560"');
      expect(abertura).not.toMatch(/data-(esquerda|direita)=/);
      expect(html.includes('folha-rolagem')).toBe(evitarTeclado);
    }
  });
  it.each([false, true])('folha com pouco espaço põe o título e as ações na mesma rolagem do campo apenas quando necessário (%s)', (rolar) => {
    const decidir = vi.spyOn(componentes, 'rolarFolhaInteira').mockReturnValue(rolar);
    try {
      const html = renderToStaticMarkup(h(Folha, {
        visivel: true, evitarTeclado: true, titulo: 'Novo pedido', rotuloFechar: 'Fechar', onFechar: vi.fn(),
        children: h('input', { name: 'cliente' }), rodapeFixo: h('button', null, 'Continuar para itens'),
        rodape: { rotulo: 'Voltar', onPress: vi.fn() },
      }));
      expect(html.match(/<section/g)).toHaveLength(1);
      expect(html.match(/name="cliente"/g)).toHaveLength(1);
      expect(html.match(/Continuar para itens/g)).toHaveLength(1);
      expect(html).toMatch(/Novo pedido.*name="cliente".*Continuar para itens.*Voltar/);
      const corpo = html.split('<section')[1]!.split('</section>')[0]!;
      expect(corpo).toContain('name="cliente"');
      for (const rotulo of ['Novo pedido', 'Continuar para itens', 'Voltar']) expect(corpo.includes(rotulo)).toBe(rolar);
    } finally {
      decidir.mockRestore();
    }
  });
  it('lista vazia explica a ausência sem uma busca inútil nem opção falsa', () => {
    const html = renderToStaticMarkup(h(CampoEscolha, {
      titulo: 'Cidade', onEscolher: vi.fn(), opcoes: [], valor: null, placeholder: 'Todas', placeholderBusca: 'Buscar',
      rotuloFechar: 'Fechar', textoSemOpcoes: 'Nenhuma cidade nesta rota',
    }));
    expect(html).toContain('Nenhuma cidade nesta rota');
    expect(html).not.toMatch(/Busca|campo-escolha-opcao-/);
  });
  it('filtros com quebra dispensam rolagem horizontal e mantêm cada ação', () => {
    const children = ['Semanal', 'Mensal'].map(label => h(Chip, { label, key: label, active: false, onPress: vi.fn() }));
    for (const quebrarLinhas of [false, true]) {
      const html = renderToStaticMarkup(h(LinhaChips, { quebrarLinhas, children }));
      expect(html.includes('<section')).toBe(!quebrarLinhas);
      expect(html).toMatch(/Semanal.*Mensal/);
    }
  });
  it('Voltar na linha clara permite duas linhas em Recados e tarefas com o sino presente', () => {
    const html = cabecalho({ titulo: 'Tarefa', voltar: { label: 'Recados e tarefas', fallback: '/' } });
    const [faixa, acoes] = html.split('id="cabecalho-tela-acoes"');
    expect(faixa).not.toContain('Recados e tarefas');
    expect(acoes).toMatch(/data-altura-min="48"[^>]*><span data-linhas="2"[^>]*>Recados e tarefas<\/span>.*Sino/);
  });
  function sincronizacao({ completaEmCurso = false, semSinal = false, parcial = false, avisoDados = '', compacto = false } = {}) {
    const agendador = criarAgendadorSync({ intervaloMs: () => 1800000, podeSincronizar: () => true, ultimaSincronizacao: () => null, sincronizar: async () => true });
    return renderToStaticMarkup(h(SincronizacaoProvider, {
      value: { agendador, completaEmCurso, estado: { puxando: false }, sincronizadoEm: '2026-12-14T10:17:00Z', tz: 'America/Manaus', naFila: 2, semSinal, sincronizando: completaEmCurso || parcial },
      children: h(BotaoSincronizar, { testID: 'sync-now', progressoExterno: parcial, avisoDados,
        ...(compacto ? { compacto: { altura: 48, fonte: 14, ultima: '06:17' } } : {}) }),
    }));
  }
  it('Perfil mantém hora e fila acessíveis e cede o progresso ao popup da sincronização completa', () => {
    expect(sincronizacao()).toMatch(/aria-label="Última sincronização 06:17 · 2 na fila"[^>]*>Última às 06:17 · 2 na fila/);
    expect(sincronizacao()).toContain('id="sync-now"');
    expect(sincronizacao({ completaEmCurso: true })).toBe('');
    const parcial = sincronizacao({ parcial: true });
    expect(parcial).not.toContain('id="sync-now"');
    expect(parcial).toContain('Última às 06:17 · 2 na fila');
  });
  it.each([false, true])('preserva o aviso de rede e o de dados antigos com o modo compacto em %s', (compacto) => {
    expect(colors.warningInk).toBe(colors.warning);
    expect(colors.warning).toBe('#7A4F00');
    for (const parcial of [true, false]) {
      const offline = sincronizacao({ semSinal: true, parcial, compacto });
      expect(offline.match(/Verifique sua conexão\./g)).toHaveLength(1);
      expect(offline.includes('id="sync-now"')).toBe(!parcial);
      if (!parcial) expect(offline).toContain('Sem sinal');
    }
    const html = sincronizacao({ avisoDados: 'Dados de ontem', compacto });
    expect(html).toContain('Dados de ontem · 2 na fila');
    expect(html).not.toContain('Última às');
  });

  it.each([
    ['Nome', true, false, null, 'Nome, obrigatório'],
    ['Nome', true, false, 'Obrigatório', 'Nome, obrigatório'],
    ['Nome', false, false, 'Obrigatório', 'Nome, Obrigatório'],
    ['CEP', true, false, 'CEP inválido', 'CEP, obrigatório, CEP inválido'],
    ['Complemento', false, true, null, 'Complemento, opcional'],
    ['Detalhes', false, false, null, 'Detalhes'],
  ] as const)('anuncia uma vez o campo %s e mantém a falta distinta (%s, %s, %s)', (rotulo, obrigatorio, opcional, falta, leitura) => {
    const html = renderToStaticMarkup(h(CampoTexto, { rotulo, obrigatorio, opcional, falta, valor: '', aoMudar: vi.fn() }));
    expect(html.match(/aria-label="[^"]*"/g)).toEqual([`aria-label="${leitura}"`]);
    expect(html).toContain('data-oculto="sim"');
    expect(html.includes('>*</span>')).toBe(obrigatorio);
  });
  it('o controle anuncia o nome uma única vez e o rótulo isolado continua acessível', () => {
    const senha = renderToStaticMarkup(h(CampoSenha, { rotulo: 'Senha', obrigatorio: true, valor: '', visivel: false, aoMudar: vi.fn() }));
    expect(senha.match(/aria-label="[^"]*"/g)).toEqual(['aria-label="Senha, obrigatório"']);
    const leitura = renderToStaticMarkup(h(CampoLeitura, { rotulo: 'Parcelas', valor: 'À vista' }));
    expect(leitura.match(/aria-label="[^"]*"/g)).toEqual(['aria-label="Parcelas, À vista"']);
    expect(renderToStaticMarkup(h(RotuloCampo, { children: 'Nome', obrigatorio: true }))).toContain('aria-label="Nome, obrigatório"');
  });
});
