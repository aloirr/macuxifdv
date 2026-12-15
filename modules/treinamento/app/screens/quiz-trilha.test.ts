import { CABECALHO, layout } from '@macuxi/ui/mobile/puro';
import type { AcaoDaBarra } from '@macuxi/ui/mobile';
import React, { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { moduloApp } from '../index';
import LicaoScreen from './licao-screen';
import QuizScreen from './quiz-screen';
import RankingScreen from './ranking-screen';
import TreinarScreen from './treinar-screen';
import TrilhaScreen from './trilha-screen';

const teste = vi.hoisted(() => ({
  gestao: false, sequencia: { dias: 0, maior: 0, ativa_hoje: false, em_risco: false },
  cartoes: new Map<string, Bloco>(),
  indice: 0, estados: [] as unknown[], largura: 320, escala: 1, concluida: false, arquivada: false, outra: false, obrigatoria: false, proxima: null as string | null,
  efeitos: [] as (() => void)[], dependencias: [] as unknown[][], indiceEfeito: 0, atraso: 0,
  origem: undefined as string | undefined, comQuiz: false, minimo: 0, anunciar: vi.fn(), selo: vi.fn(),
  alternativas: new Map<string, { disabled: boolean; accessibilityState: { checked: boolean; disabled: boolean } }>(),
  emLicao: false, substituir: vi.fn(), voltar: vi.fn(),
  abrir: vi.fn(), registrar: vi.fn(), rolar: vi.fn(), pagina: vi.fn(),
  controles: new Map<string, () => void>(),
  medir: new Map<string, (altura: number) => void>(),
  acoes: [] as AcaoDaBarra[],
  botoes: new Map<string, { rotulo: string; quebrarLinha: boolean; desligado?: boolean; style: object }>(),
}));

// O renderizador de servidor precisa preservar as respostas entre os toques.
vi.stubGlobal('React', React);
afterAll(() => vi.unstubAllGlobals());
vi.mock('react', async (importar) => ({
  ...await importar<typeof import('react')>(),
  useEffect(efeito: () => void, dependencias: unknown[]) {
    const indice = teste.indiceEfeito++;
    const anterior = teste.dependencias[indice];
    if (!anterior || dependencias.some((valor, i) => !Object.is(valor, anterior[i]))) teste.efeitos.push(efeito);
    teste.dependencias[indice] = dependencias;
  },
  useState<T>(inicio: T) {
    const i = teste.indice++;
    if (!(i in teste.estados)) teste.estados[i] = inicio;
    return [teste.estados[i], (valor: T | ((v: T) => T)) => {
      teste.estados[i] = typeof valor === 'function' ? (valor as (v: T) => T)(teste.estados[i] as T) : valor;
    }];
  },
}));

type Bloco = {
  style?: object; ref?: { current: object }; testID?: string; children?: ReactNode; accessibilityLabel?: string; onPress?: () => void;
  onLayout?: (evento: { nativeEvent: { layout: { height: number; y: number } } }) => void;
};
function bloco({ children, testID, onLayout, onPress, accessibilityLabel, style }: Bloco) {
  if (testID && onPress) teste.controles.set(testID, onPress);
  if (testID && onLayout) teste.medir.set(testID, (height) => onLayout({ nativeEvent: { layout: { height, y: 800 } } }));
  const estilo = Object.assign({}, ...[style].flat());
  return createElement('div', { id: testID, 'aria-label': accessibilityLabel, 'data-direcao': estilo.flexDirection, 'data-quebra': estilo.flexWrap }, children);
}

vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ licao: 'l', tempo: '30', origem: teste.origem, id: teste.emLicao ? 'l' : 't' }),
  router: { push: teste.abrir, replace: teste.substituir },
}));
vi.mock('./ranking-screen', () => ({ default: () => null }));
vi.mock('@macuxi/platform-sdk/react', () => ({ SePode: () => null }));
vi.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: teste.anunciar },
  StyleSheet: { create: (s: object) => s }, Text: bloco, Pressable: (p: Bloco & {
    testID: string; disabled: boolean; accessibilityState: { checked: boolean; disabled: boolean };
  }) => {
    if (p.testID.startsWith('treinar-alternativa-')) teste.alternativas.set(p.testID, p);
    return bloco(p);
  }, View: bloco, ScrollView: (p: Bloco) => {
    if (p.ref) p.ref.current = { scrollTo: teste.pagina };
    return bloco(p);
  },
  useWindowDimensions: () => ({ width: teste.largura, fontScale: teste.escala }),
}));
vi.mock('@macuxi/ui/mobile', async () => ({
  ...await import('@macuxi/ui/mobile/puro'),
  BARRA_DE_ACOES: { alturaNoCelular: 52, respiro: { entre: 12 } },
  Cartao: (p: Bloco) => {
    if (p.testID) teste.cartoes.set(p.testID, p);
    return bloco(p);
  },
  fonte: {}, type: {}, SeloAtualizacao: bloco, Icon: () => null, CabecalhoTela: ({ voltar }: { voltar: object }) => {
    teste.voltar(voltar);
    return null;
  },
  IconTile: ({ icon, tone }: { icon: string; tone: string }) => createElement('i', { 'data-icone': icon + '-' + tone }),
  ProgressBar: ({ pct }: { pct: number }) => `${pct}%`,
  ChipEstado: (p: { texto: string; style?: object }) => {
    teste.selo(p);
    return p.texto;
  },
  Screen: ({ children, rodape, rolagemExterna, rolagemRef, cabecalho }: Bloco & {
    cabecalho?: { voltar: object };
    rodape?: ReactNode; rolagemExterna?: boolean; rolagemRef?: { current: object };
  }) => {
    if (cabecalho) teste.voltar(cabecalho.voltar);
    if (rolagemRef) rolagemRef.current = { scrollTo: teste.rolar };
    return createElement('section', { 'data-externa': rolagemExterna }, children, rodape);
  },
  BarraDeAcoes: ({ acoes }: { acoes: AcaoDaBarra[] }) => {
    teste.acoes = acoes;
    for (const a of acoes) teste.controles.set(a.testID!, a.aoAcionar);
    return createElement('footer', null, acoes.map((a) => a.rotulo).join('/'));
  },
  Botao: (p: Bloco & { testID: string; rotulo: string; quebrarLinha: boolean; desligado?: boolean; style: object }) => {
    teste.botoes.set(p.testID, p);
    return bloco({ ...p, children: p.rotulo });
  },
  Folha: ({ visivel, rolavel, rodape, rodapeFixo, children }: Bloco & {
    visivel: boolean; rolavel?: boolean; rodape?: Bloco; rodapeFixo?: React.ReactElement<{ style: object }>;
  }) => visivel ? createElement('aside', { 'data-rolavel': rolavel }, children,
    rodape && bloco(rodape), createElement('footer', { 'data-barra': JSON.stringify(rodapeFixo?.props.style) }, rodapeFixo)) : null,
}));
vi.mock('../state/use-treinamento', () => ({
  useTreinamento: () => ({
    auto: { puxando: false, puxar: vi.fn() }, offline: false, mostraHora: teste.gestao, recusadas: [],
    jornada: {
      nivel: { nivel: 1, nivel_maximo: true }, streak: teste.sequencia,
      obrigatorias_pendentes: 0, xp_total: 0, xp_hoje: teste.sequencia.ativa_hoje ? 15 : 0, medalhas: [],
    },
    trilhas: [{
      obrigatoria: teste.obrigatoria, id: 't', titulo: 'Atendimento', status: teste.arquivada ? 'arquivada' : 'publicada', publico_alvo: { perfis: [], equipes: [] },
      modulos: [{ id: 'm', titulo: 'Começo', pre_requisitos: [], licoes: [{
        id: 'l', ordem: 1, titulo: 'Visita', tipo: 'texto', pre_requisitos: [], duracao_estimada_seg: null,
        quiz: teste.emLicao && !teste.comQuiz ? null : { id: 'q', questoes: [1, 2].map((n) => ({
          id: 'q' + n, ordem: n, enunciado: 'Pergunta ' + n, alternativas: [
            { id: 'a' + n, texto: 'Resposta', correta: true }, { id: 'b' + n, texto: 'Outra', correta: n === 2 },
          ],
        })) },
      }, ...(teste.outra ? [{ id: 'l2', ordem: 2, titulo: 'Outra', tipo: 'texto', pre_requisitos: ['l'] }] : [])] }],
    }],
    listaDeTrilhas: [{
      prazo: teste.atraso ? '2026-01-01' : null, dias_para_prazo: -teste.atraso, atrasada: teste.atraso > 0,
      trilha_id: 't', proxima_licao_id: teste.proxima, concluida: teste.concluida && !teste.outra,
      licoes_total: teste.outra ? 2 : 1, licoes_concluidas: Number(teste.concluida), progresso_pct: teste.concluida ? (teste.outra ? 50 : 100) : 0,
    }],
    estado: { tentativas: [], conclusoes: teste.concluida ? [{ trilha_id: 't', licao_id: 'l' }] : [] },
    params: { nota_minima_pct: 70, segundos_minimos_licao: teste.minimo }, agora: () => '2026-12-14T12:00:00Z', novoId: () => 'id', registrar: teste.registrar,
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  teste.gestao = false;
  teste.cartoes.clear();
  teste.sequencia = { dias: 0, maior: 0, ativa_hoje: false, em_risco: false };
  teste.estados = [];
  teste.emLicao = false;
  teste.comQuiz = false;
  teste.minimo = 0;
  teste.origem = undefined;
  teste.dependencias = [];
  teste.largura = 320;
  teste.escala = 1;
  teste.atraso = 0;
  teste.concluida = false;
  teste.arquivada = false;
  teste.outra = false;
  teste.obrigatoria = false;
  teste.proxima = null;
});
function render(tela = QuizScreen) {
  teste.indice = 0;
  teste.indiceEfeito = 0;
  teste.acoes = [];
  teste.controles.clear();
  teste.botoes.clear();
  teste.medir.clear();
  teste.efeitos = [];
  teste.alternativas.clear();
  const html = renderToStaticMarkup(createElement(tela));
  for (const efeito of teste.efeitos) efeito();
  return html;
}
const tocar = (id: string) => teste.controles.get('treinar-' + id)!();
const resposta = (aprovada: boolean) => ({
  ok: true, resultados: [{ resultado: {
    status: 'aceito', correcao: { por_questao: [], nota_pct: aprovada ? 100 : 0, acertos: aprovada ? 2 : 0, total: 2 },
    tentativa: { aprovada }, xp_ganho: 0, conquistas: aprovada ? [{ nome: 'Início' }, { nome: 'Visita' }] : [],
  } }, { resultado: { status: 'duplicado' } }],
});

it.each(['campo', 'gestao'] as const)('o %s abre as mesmas telas de aluno e anuncia a lição concluída uma única vez na trilha', (app) => {
  for (const tela of [TreinarScreen, TrilhaScreen, LicaoScreen, QuizScreen, RankingScreen]) {
    expect(moduloApp.paginas?.find((p) => p.componente === tela)?.apps).toContain(app);
  }
  expect(render(TrilhaScreen)).toContain('Liberada');
  teste.concluida = true;
  const html = render(TrilhaScreen);
  expect(html.replace(/<[^>]+>/g, '').match(/Concluíd[oa]/g)).toHaveLength(1);
  expect(html).toContain('100%');
  expect(html).toContain('data-icone="file-accent"');
  expect(html).not.toContain('check-success');
  expect(html).toContain('id="treinar-modulo-m"');
  expect(html).toMatch(/aria-label="[^"]*Visita[^"]*concluída/);
  tocar('licao-l');
  expect(teste.abrir).toHaveBeenCalledWith('/m/treinar-licao?id=l');
});

it('mantém o estado de cada lição na trilha em andamento e a distinção de uma trilha arquivada', () => {
  teste.outra = true;
  expect(render(TrilhaScreen)).toContain('Bloqueada');
  teste.concluida = true;
  const parcial = render(TrilhaScreen);
  for (const texto of ['50%', 'Em andamento', 'Concluída', 'Liberada']) expect(parcial).toContain(texto);
  expect(parcial.match(/Em andamento/g)).toHaveLength(1);
  expect(parcial).toContain('check-success');
  teste.obrigatoria = true;
  const obrigatoria = render(TrilhaScreen);
  expect(obrigatoria).toContain('Obrigatória');
  expect(obrigatoria).toContain('Em andamento');
  teste.outra = false;
  teste.arquivada = true;
  const arquivada = render(TrilhaScreen);
  expect(arquivada).toContain('Arquivada');
  expect(arquivada).toContain('Concluída');
});

it.each([1, 2])('confirmação a 320 dp e escala %s mantém as duas ações no rodapé da folha rolável', (escala) => {
  teste.escala = escala;
  render();
  tocar('alternativa-a1');
  render();
  tocar('quiz-enviar');
  const html = render();
  expect(html).toContain('O quiz incompleto não conta para a sequência de dias. Concluir a lição conta.');
  expect(html).toContain('data-rolavel="true"');
  expect(html).toMatch(/<footer data-barra="[^"]*">.*Enviar assim.*Voltar ao quiz.*<\/footer>/);
  const barra = html.match(/data-barra="([^"]+)"/)?.[1]?.replaceAll('&quot;', '"');
  expect(JSON.parse(barra!)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', gap: 12 });
  expect([...teste.botoes.keys()]).toEqual(['treinar-quiz-enviar-assim', 'treinar-quiz-revisar']);
  for (const botao of teste.botoes.values()) {
    expect(botao.quebrarLinha).toBe(true);
    expect(botao.style).toMatchObject({ flexBasis: '40%', flexGrow: 1, minWidth: escala === 2 ? 240 : 136 });
  }
  tocar('quiz-revisar');
  expect(render()).toContain('Enviar (1 de 2)');
});

it('permite revisar a resposta, refazer o quiz e voltar sem perder os controles do Android', async () => {
  expect(render()).toContain('Enviar (0 de 2)/Voltar à trilha');
  expect(teste.acoes[0]?.desabilitada).toBe(true);
  tocar('alternativa-a1');
  expect(render()).toContain('Enviar (1 de 2)');
  tocar('quiz-enviar');
  render();
  tocar('quiz-revisar');
  expect(render()).toContain('Enviar (1 de 2)');
  expect(teste.registrar).not.toHaveBeenCalled();
  tocar('quiz-enviar');
  render();
  teste.registrar.mockResolvedValueOnce(resposta(false));
  tocar('quiz-enviar-assim');
  await Promise.resolve();
  const retorno = render();
  expect(retorno).toContain('Tentar de novo/Voltar à trilha');
  expect(teste.anunciar).toHaveBeenCalledWith('Não passou. Nota 0%. 0 de 2 certas.');
  expect(retorno).not.toContain('Marque todas as certas.');
  teste.medir.get('treinar-resultado-area')!(200);
  render();
  expect(teste.pagina).toHaveBeenCalledWith({ animated: false, y: 800 - CABECALHO.respiroCorpo });
  tocar('quiz-de-novo');
  expect(teste.pagina).toHaveBeenLastCalledWith({ animated: false, y: 0 });
  const repeticao = render();
  expect(repeticao).toContain('Enviar (0 de 2)');
  expect(repeticao).toContain('Marque todas as certas.');
  tocar('voltar-trilha');
  expect(teste.substituir).toHaveBeenCalledWith('/m/treinar-trilha?id=t');
  expect(teste.abrir).not.toHaveBeenCalled();
});

it.each([null, 'seguinte'])('a aprovação mantém as duas medalhas e a próxima ação disponível (%s)', async (proxima) => {
  teste.proxima = proxima;
  render();
  teste.medir.get('treinar-quiz-rolagem')!(680);
  teste.medir.get('treinar-quiz-topo')!(136);
  teste.medir.get('treinar-quiz-acoes')!(80);
  render();
  tocar('alternativa-a1');
  tocar('alternativa-a2');
  expect(render()).toContain('Enviar respostas');
  teste.registrar.mockResolvedValueOnce(resposta(true));
  tocar('quiz-enviar');
  await Promise.resolve();
  const html = render();
  expect(html).toContain('treinar-quiz-resultado');
  expect(html).not.toContain('Marque todas as certas.');
  teste.medir.get('treinar-resultado-area')!(220);
  render();
  expect(teste.rolar).toHaveBeenCalledWith({ animated: false, y: 800 - CABECALHO.respiroCorpo });
  expect(teste.pagina).not.toHaveBeenCalled();
  expect(teste.anunciar).toHaveBeenCalledTimes(1);
  expect(teste.anunciar).toHaveBeenCalledWith('Aprovado. Nota 100%. 2 de 2 certas.');
  expect(html).toContain('Medalha nova: Início');
  expect(html).toContain('Medalha nova: Visita');
  expect(teste.acoes.map((a) => a.papel)).toEqual(proxima ? ['principal', 'secundaria'] : ['principal']);
  if (proxima) {
    tocar('proxima-licao');
    expect(teste.substituir).toHaveBeenCalledWith('/m/treinar-licao?id=seguinte');
  } else {
    tocar('voltar-trilha');
    expect(teste.substituir).toHaveBeenCalledWith('/m/treinar-trilha?id=t');
  }
});

it('mostra a falha no corpo e libera novo envio sem apagar as respostas', async () => {
  render();
  tocar('alternativa-a1');
  tocar('alternativa-a2');
  render();
  teste.registrar.mockResolvedValueOnce({ ok: false, mensagem: 'Tentativa não registrada.' });
  tocar('quiz-enviar');
  render();
  expect(teste.acoes[0]?.carregando).toBe(true);
  await Promise.resolve();
  const html = render();
  expect(html).toContain('Tentativa não registrada.');
  expect(teste.anunciar).not.toHaveBeenCalled();
  expect(html).toContain('Enviar respostas');
  expect(teste.acoes[0]?.carregando).toBe(false);
});

it('cede a rolagem ao conjunto se a barra ou o topo crescerem e recupera o corpo com espaço', () => {
  teste.escala = 2;
  render();
  teste.medir.get('treinar-quiz-rolagem')!(600);
  teste.medir.get('treinar-quiz-topo')!(220);
  teste.medir.get('treinar-quiz-acoes')!(180);
  expect(render()).toContain('data-externa="false"');
  teste.medir.get('treinar-quiz-rolagem')!(480);
  expect(render()).toContain('data-externa="true"');
  teste.medir.get('treinar-quiz-topo')!(120);
  expect(render()).toContain('data-externa="false"');
  teste.medir.get('treinar-quiz-acoes')!(300);
  expect(render()).toContain('data-externa="true"');
});

it('o prazo extenso da trilha usa texto com quebra e preserva o conteúdo', () => {
  teste.obrigatoria = true;
  teste.escala = 2;
  teste.atraso = 120;
  expect(render(TrilhaScreen)).toContain('id="treinar-prazo">Atrasada há 120 dias');
});

it('trava as alternativas na tela e no leitor até o registro terminar', async () => {
  let resolver!: (valor: unknown) => void;
  teste.registrar.mockReturnValueOnce(new Promise((resolve) => { resolver = resolve; }));
  render();
  tocar('alternativa-a1');
  tocar('alternativa-a2');
  render();
  tocar('quiz-enviar');
  render();
  expect(teste.anunciar).not.toHaveBeenCalled();
  expect(teste.alternativas.size).toBe(4);
  for (const opcao of teste.alternativas.values()) {
    expect(opcao.disabled).toBe(true);
    expect(opcao.accessibilityState.disabled).toBe(true);
  }
  tocar('alternativa-b1');
  render();
  expect(teste.alternativas.get('treinar-alternativa-a1')?.accessibilityState.checked).toBe(true);
  resolver({ ok: false, mensagem: 'Repita o envio.' });
  await Promise.resolve();
  render();
  expect(teste.alternativas.get('treinar-alternativa-a1')?.disabled).toBe(false);
});

it.each([true, false])('realinha o retorno já medido depois que a barra encolhe (sucesso %s)', async (sucesso) => {
  teste.escala = 2;
  render();
  teste.medir.get('treinar-quiz-rolagem')!(480);
  teste.medir.get('treinar-quiz-topo')!(220);
  teste.medir.get('treinar-quiz-acoes')!(180);
  tocar('alternativa-a1');
  tocar('alternativa-a2');
  render();
  teste.registrar.mockResolvedValueOnce(sucesso ? resposta(true) : { ok: false, mensagem: 'Repita o envio.' });
  tocar('quiz-enviar');
  await Promise.resolve();
  render();
  teste.medir.get(sucesso ? 'treinar-resultado-area' : 'treinar-quiz-erro')!(160);
  render();
  expect(teste.pagina).toHaveBeenCalledWith({ animated: false, y: 1020 - CABECALHO.respiroCorpo });
  teste.medir.get('treinar-quiz-acoes')!(80);
  expect(render()).toContain('data-externa="false"');
  expect(teste.rolar).toHaveBeenCalledWith({ animated: false, y: 800 - CABECALHO.respiroCorpo });
});

it('o retorno de um quiz sem histórico aponta para o mapa da trilha indicada no cabeçalho', () => {
  render();
  expect(teste.voltar).toHaveBeenCalledWith({ label: 'Atendimento', fallback: '/m/treinar-trilha?id=t' });
});

it.each([null, 'seguinte'])('a lição concluída sai do histórico ao voltar ao mapa ou continuar (%s)', async (proxima) => {
  vi.useFakeTimers();
  try {
    teste.emLicao = true;
    teste.proxima = proxima;
    render(LicaoScreen);
    expect(teste.voltar).toHaveBeenCalledWith({ label: 'Atendimento', fallback: '/m/treinar-trilha?id=t' });
    teste.registrar.mockResolvedValueOnce({ ok: true, resultados: [] });
    tocar('concluir');
    await Promise.resolve();
    render(LicaoScreen);
    tocar(proxima ? 'proxima-licao' : 'voltar-trilha');
    expect(teste.substituir).toHaveBeenCalledWith(proxima ? '/m/treinar-licao?id=seguinte' : '/m/treinar-trilha?id=t');
    expect(teste.abrir).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  { app: 'campo', dias: 0, maior: 0, ativa: false, dica: 'Comece hoje', recorde: '' },
  { app: 'campo', dias: 1, maior: 1, ativa: true, dica: 'Hoje já conta', recorde: 'Recorde pessoal' },
  { app: 'campo', dias: 3, maior: 8, ativa: true, dica: 'Hoje já conta', recorde: 'Recorde: 8 dias' },
  { app: 'gestao', dias: 0, maior: 0, ativa: false, dica: 'Comece hoje', recorde: '' },
  { app: 'gestao', dias: 0, maior: 1, ativa: false, dica: 'Comece hoje', recorde: 'Recorde: 1 dia' },
  { app: 'gestao', dias: 4, maior: 4, ativa: false, dica: 'Faça uma lição hoje', recorde: 'Recorde pessoal' },
])('no $app a sequência atual ($dias) e o recorde ($maior) ficam separados do XP', ({
  app, dias, maior, ativa, dica, recorde,
}) => {
  teste.gestao = app === 'gestao';
  teste.sequencia = { dias, maior, ativa_hoje: ativa, em_risco: dias > 0 && !ativa };
  render(TreinarScreen);
  const texto = (id: string) => renderToStaticMarkup(teste.cartoes.get(id)?.children).replace(/<[^>]+>/g, '');
  expect(texto('treinar-sequencia')).toBe(`Sequência${dias} ${dias === 1 ? 'dia' : 'dias'}${dica}${recorde}`);
  expect(texto('treinar-xp-hoje')).toBe(`XP de hoje${ativa ? 15 : 0}`);
});

it.each([1, 2])('os cartões de Treinar podem mudar de linha em 320 dp com escala %s', (escala) => {
  teste.escala = escala;
  expect(render(TreinarScreen)).toContain('data-quebra="wrap"><div id="treinar-sequencia"');
  const estilos = ['treinar-sequencia', 'treinar-xp-hoje'].map((id) =>
    Object.assign({}, ...[teste.cartoes.get(id)?.style].flat()),
  );
  for (const estilo of estilos) {
    expect(estilo).toMatchObject({ flexGrow: 1, flexShrink: 1 });
    expect(estilo.flexBasis).toBeGreaterThanOrEqual(64 * escala + 2 * layout.cartao);
    expect(estilo.flexBasis * 2 + layout.entreCartoes <= 320 - 2 * layout.telaLateral).toBe(escala === 1);
  }
});

it.each(['Começar', 'Continuar'])('%s sinaliza a origem Treinar e abrir o mapa mantém a rota normal', (acao) => {
  teste.concluida = acao === 'Continuar';
  teste.outra = true;
  teste.proxima = teste.concluida ? 'l2' : 'l';
  expect(render(TreinarScreen)).toContain(acao);
  tocar('continuar-t');
  expect(teste.abrir).toHaveBeenLastCalledWith(`/m/treinar-licao?id=${teste.proxima}&origem=treinar`);
  tocar('trilha-t');
  expect(teste.abrir).toHaveBeenLastCalledWith('/m/treinar-trilha?id=t');
});

it('o atalho mantém Treinar no cabeçalho da lição e propaga a origem ao abrir o quiz', () => {
  vi.useFakeTimers();
  try {
    teste.emLicao = true;
    teste.comQuiz = true;
    teste.origem = 'treinar';
    render(LicaoScreen);
    expect(teste.voltar).toHaveBeenCalledWith({ label: 'Treinar', fallback: '/m/treinar' });
    tocar('fazer-quiz');
    expect(teste.substituir).toHaveBeenCalledWith('/m/treinar-quiz?licao=l&tempo=0&origem=treinar');
  } finally {
    vi.useRealTimers();
  }
});

it('a 320 dp e 200% a lição concluída deixa o selo crescer e a próxima ação quebrar', () => {
  vi.useFakeTimers();
  try {
    teste.emLicao = true;
    teste.concluida = true;
    teste.outra = true;
    teste.escala = 2;
    teste.origem = 'treinar';
    teste.proxima = 'l2';
    expect(render(LicaoScreen)).toContain('data-quebra="wrap">Concluída<div id="treinar-proxima-licao"');
    expect(teste.selo).toHaveBeenCalledWith(expect.objectContaining({
      texto: 'Concluída', style: expect.objectContaining({ height: 'auto', maxWidth: '100%' }),
    }));
    expect(teste.botoes.get('treinar-proxima-licao')).toMatchObject({
      quebrarLinha: true, style: { maxWidth: '100%', flexGrow: 1 },
    });
    tocar('proxima-licao');
    expect(teste.substituir).toHaveBeenCalledWith('/m/treinar-licao?id=l2&origem=treinar');
  } finally {
    vi.useRealTimers();
  }
});

it('com o tempo mínimo pendente, o quiz volta à mesma lição e preserva a ação de abrir o mapa', async () => {
  teste.origem = 'treinar';
  teste.proxima = 'l';
  render();
  expect(teste.voltar).toHaveBeenCalledWith({ label: 'Treinar', fallback: '/m/treinar' });
  tocar('alternativa-a1');
  tocar('alternativa-a2');
  render();
  const aprovado = resposta(true);
  teste.registrar.mockResolvedValueOnce({
    ...aprovado, resultados: aprovado.resultados.slice(0, 1), mensagem: 'Tempo mínimo pendente.',
  });
  tocar('quiz-enviar');
  await Promise.resolve();
  const html = render();
  expect(html).toContain('Tempo mínimo pendente.');
  expect(html).toContain('Voltar à lição/Voltar à trilha');
  expect(html).not.toContain('Lição concluída.');
  tocar('proxima-licao');
  expect(teste.substituir).toHaveBeenLastCalledWith('/m/treinar-licao?id=l&origem=treinar');
  tocar('voltar-trilha');
  expect(teste.substituir).toHaveBeenLastCalledWith('/m/treinar-trilha?id=t');
  expect(teste.abrir).not.toHaveBeenCalled();
});

it('ignora uma origem fora das opções da navegação do treinamento', () => {
  teste.origem = '/outra-tela';
  render();
  expect(teste.voltar).toHaveBeenCalledWith({ label: 'Atendimento', fallback: '/m/treinar-trilha?id=t' });
});

it('anuncia novamente a mesma nota só após outra tentativa, mesmo quando a barra muda de altura', async () => {
  render();
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    tocar('alternativa-a1');
    tocar('alternativa-a2');
    render();
    teste.registrar.mockResolvedValueOnce(resposta(false));
    tocar('quiz-enviar');
    await Promise.resolve();
    render();
    teste.medir.get('treinar-quiz-acoes')!(80 * tentativa);
    render();
    expect(teste.anunciar).toHaveBeenCalledTimes(tentativa);
    tocar('quiz-de-novo');
    render();
  }
});

it.each([
  { comQuiz: true, id: 'treinar-fazer-quiz', acao: 'Fazer o quiz' },
  { comQuiz: false, id: 'treinar-concluir', acao: 'Concluir lição' },
])('a 320 dp e 200% o cronômetro e $id aceitam quebra durante e após o tempo mínimo', ({ comQuiz, id, acao }) => {
  vi.useFakeTimers();
  try {
    teste.emLicao = true;
    teste.comQuiz = comQuiz;
    teste.minimo = 30;
    teste.escala = 2;
    const antes = render(LicaoScreen);
    expect(antes).toContain('data-quebra="wrap"><div id="treinar-cronometro">Tempo: 0:00');
    expect(antes).toContain('Mínimo: 0:30');
    expect(teste.botoes.get(id)).toMatchObject({ rotulo: 'Leia por mais 0:30', desligado: true, quebrarLinha: true });
    vi.advanceTimersByTime(29_000);
    expect(render(LicaoScreen)).toContain('Leia por mais 0:01');
    expect(teste.botoes.get(id)?.desligado).toBe(true);
    vi.advanceTimersByTime(1000);
    const depois = render(LicaoScreen);
    expect(depois).toContain('Tempo: 0:30');
    expect(depois).toContain('Mínimo atingido');
    expect(teste.botoes.get(id)).toMatchObject({ rotulo: acao, desligado: false, quebrarLinha: true });
  } finally {
    vi.useRealTimers();
  }
});

it('Issue #1478: Começar/Continuar fica alinhado à direita em 390 dp e empilha em tela estreita (320 dp) ou fonte ampliada', () => {
  teste.proxima = 'licao-1';
  teste.largura = 390;
  teste.escala = 1;
  const normal = render(TreinarScreen);
  expect(normal).toContain('data-direcao="row"><div id="treinar-trilha-t"');
  expect(teste.botoes.get('treinar-continuar-t')).toMatchObject({ rotulo: 'Começar' });
  teste.largura = 320;
  expect(render(TreinarScreen)).not.toContain('data-direcao="row"><div id="treinar-trilha-t"');
  teste.largura = 390;
  teste.escala = 2;
  expect(render(TreinarScreen)).not.toContain('data-direcao="row"><div id="treinar-trilha-t"');
});
