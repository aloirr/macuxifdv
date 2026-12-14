/**
 * APP-UI-04 (`Perfil → Conta → Trocar senha`):
 * Testa `ProfileScreen` (`apps/mobile/src/app/profile.tsx`) integrado à `FolhaTrocarSenha` real de `@macuxi/core/app`:
 * 1. Toque em `perfil.trocar-senha` abre `FolhaTrocarSenha` sobre o Perfil sem chamar `router.push('/trocar-senha')`;
 * 2. Fluxo de sucesso valida, chama `trocarMinhaSenhaNoApp`, fecha a folha, vibra leve e exibe `AvisoRodape` ("Senha trocada.");
 * 3. Erro de rede no envio exibe aviso claro na folha (`TEXTOS_TROCAR_SENHA.semInternet`);
 * 4. `Esqueci a senha` (`aoEsqueci`) fecha a folha e navega para `/esqueci-senha`;
 * 5. `Folha` usa `evitarTeclado`, rodapé fixo F12 (Salvar à esquerda, Cancelar à direita) e Voltar Android / X / Cancelar fecham limpo preservando o Perfil;
 * 6. Rota direta `/trocar-senha` (`apps/mobile/src/app/trocar-senha.tsx`) permanece íntegra como fallback.
 */
import { TEXTOS_TROCAR_SENHA } from '@macuxi/core/contracts';
import { CARGA_VAZIA, type EstadoMotorSync } from '@macuxi/platform-sdk';
import type { AcaoDaBarra } from '@macuxi/ui/mobile';
import { desenhoBotaoSincronizar } from '@macuxi/ui/mobile/puro';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------- mini-runtime de hooks para re-renderizar ProfileScreen + FolhaTrocarSenha com estado real ----------
const hooks = vi.hoisted(() => ({
  slots: [] as unknown[],
  cursor: 0,
  efeitos: [] as Array<() => void>,
  resetar() {
    this.slots = [];
    this.cursor = 0;
    this.efeitos = [];
  },
  iniciarRender() {
    this.cursor = 0;
    this.efeitos = [];
  },
  rodarEfeitos() {
    const fila = this.efeitos.splice(0);
    for (const fn of fila) fn();
  },
}));

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  return {
    ...real,
    useState<T>(inicial: T | (() => T)): [T, (v: T | ((ant: T) => T)) => void] {
      const i = hooks.cursor++;
      if (!(i in hooks.slots)) {
        hooks.slots[i] = typeof inicial === 'function' ? (inicial as () => T)() : inicial;
      }
      const set = (prox: T | ((ant: T) => T)) => {
        hooks.slots[i] = typeof prox === 'function' ? (prox as (ant: T) => T)(hooks.slots[i] as T) : prox;
      };
      return [hooks.slots[i] as T, set];
    },
    useRef<T>(inicial: T) {
      const i = hooks.cursor++;
      if (!(i in hooks.slots)) hooks.slots[i] = { current: inicial };
      return hooks.slots[i] as { current: T };
    },
    useCallback<T extends (...args: never[]) => unknown>(fn: T) {
      hooks.cursor++;
      return fn;
    },
    useEffect(fn: () => void | (() => void), deps?: readonly unknown[]) {
      const i = hooks.cursor++;
      const anterior = hooks.slots[i] as { deps?: readonly unknown[]; limpar?: void | (() => void) } | undefined;
      const mudou =
        !anterior ||
        !deps ||
        !anterior.deps ||
        deps.length !== anterior.deps.length ||
        deps.some((d, k) => !Object.is(d, anterior.deps![k]));
      if (mudou) {
        hooks.efeitos.push(() => {
          if (typeof anterior?.limpar === 'function') anterior.limpar();
          const limpar = fn();
          hooks.slots[i] = { deps, limpar };
        });
      }
    },
  };
});

// ---------- captura de interações e props ----------
const sim = vi.hoisted(() => ({
  toques: {} as Record<string, () => void>,
  inputs: {} as Record<string, { valor: string; onChange: (v: string) => void }>,
  focarPerfil: null as (() => void) | null,
  usuario: 'u1',
  empresa: 't1',
  rotasPush: [] as string[],
  rotasReplace: [] as string[],
  folha: null as null | Record<string, unknown>,
  avisoRodape: null as null | Record<string, unknown>,
  origem: undefined as undefined | string,
  comMais: false,
  comAtalhos: false,
  saidas: 0,
  vibracoes: 0,
  variante: 'campo' as 'campo' | 'gestao',
  motor: {} as Partial<EstadoMotorSync>,
  completaEmCurso: false,
  semSinal: false,
  alturaPerfil: null as ((altura: number) => void) | null,
  escala: 1,
  largura: 390,
  rolarTudo: undefined as boolean | undefined,
  puxandoPorFora: undefined as boolean | undefined,
  rolarAcoes: undefined as boolean | undefined,
  botoes: {} as Record<string, { height?: number; quebrarLinha?: boolean }>,
  limiteAcoes: undefined as number | undefined,
  tecladoAcoes: undefined as string | undefined,
  puxando: false,
  perfil: 'vendedor' as 'vendedor' | 'promotor' | 'supervisor' | 'gerente',
  modoSessao: 'v1' as 'v1' | 'demo',
  perfilBuild: 'producao' as 'producao' | 'homologacao' | 'desenvolvimento',
  trocarChamadas: [] as Array<{ senha_atual: string; senha_nova: string }>,
  trocarImpl: (async () => undefined) as (c: { senha_atual: string; senha_nova: string }) => Promise<void>,
}));

type PropsBasicas = {
  children?: ReactNode;
  testID?: string;
  onPress?: () => void;
  onLayout?: (evento: { nativeEvent: { layout: { height: number } } }) => void;
  style?: { maxHeight?: number }[];
  scrollEnabled?: boolean;
  refreshControl?: { props: { refreshing: boolean } };
  keyboardShouldPersistTaps?: string;
};

const host = (tag: string) =>
  function Host({ children, testID, onPress, onLayout, style, scrollEnabled, refreshControl, keyboardShouldPersistTaps }: PropsBasicas) {
    if (testID && onPress) sim.toques[testID] = onPress;
    if (testID === 'perfil-area') sim.alturaPerfil = (height) => onLayout?.({ nativeEvent: { layout: { height } } });
    if (testID === 'perfil-rolagem') {
      sim.rolarTudo = scrollEnabled;
      sim.puxandoPorFora = refreshControl?.props.refreshing;
    }
    if (testID === 'perfil-acoes') {
      sim.rolarAcoes = scrollEnabled;
      sim.limiteAcoes = style?.[1]?.maxHeight;
      sim.tecladoAcoes = keyboardShouldPersistTaps;
    }
    return createElement(tag, testID ? { 'data-testid': testID } : null, children);
  };

vi.mock('react-native', () => {
  const vazio: unknown = new Proxy(() => null, { get: (_a, k) => (k === 'then' ? undefined : vazio) });
  const base: Record<string | symbol, unknown> = {
    View: host('div'),
    Text: host('span'),
    Pressable: host('button'),
    TextInput: ({ testID, value, onChangeText }: { testID?: string; value?: string; onChangeText?: (v: string) => void }) => {
      if (testID && onChangeText) sim.inputs[testID] = { valor: value ?? '', onChange: onChangeText };
      return createElement('input', { 'data-testid': testID, defaultValue: value ?? '' });
    },
    ScrollView: host('div'),
    Modal: ({ visible, children }: { visible?: boolean; children?: ReactNode }) => (visible ? createElement('div', null, children) : null),
    StyleSheet: { create: <T,>(s: T) => s, hairlineWidth: 1, absoluteFillObject: {} },
    Platform: { OS: 'android', select: <T,>(o: Record<string, T>) => o.android ?? o.default },
    KeyboardAvoidingView: host('div'),
    BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
    Keyboard: { addListener: () => ({ remove: () => undefined }), isVisible: () => false },
    AccessibilityInfo: { announceForAccessibility: () => undefined, isScreenReaderEnabled: async () => false },
    useWindowDimensions: () => ({ width: sim.largura, height: 844, scale: 3, fontScale: sim.escala }),
  };
  return new Proxy(base, {
    get: (alvo, chave) => (chave in alvo ? alvo[chave] : chave === 'then' ? undefined : vazio),
    has: () => true,
  });
});

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 16, left: 0, right: 0 }),
  SafeAreaProvider: host('div'),
  initialWindowMetrics: null,
}));
vi.mock('react-native-svg', () => import('@/teste/nativo-vazio').then((m) => m.moduloVazio()));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.50' } } }));
vi.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => createElement('div', { 'data-testid': 'redirect', 'data-href': href }),
  useLocalSearchParams: () => ({ origem: sim.origem }),
  useFocusEffect: (efeito: () => void) => { sim.focarPerfil = efeito; },
  router: {
    push: (r: string) => {
      sim.rotasPush.push(r);
    },
    replace: (r: string) => {
      sim.rotasReplace.push(r);
    },
    navigate: (rota: string) => sim.rotasPush.push(rota),
    back: () => undefined,
    canGoBack: () => true,
  },
}));

vi.mock('@macuxi/ui/mobile', () => {
  const vazio: unknown = new Proxy(() => null, { get: (_a, k) => (k === 'then' ? undefined : vazio) });
  const corProxy = new Proxy({}, { get: (_a, k) => String(k) });
  const fonteProxy = new Proxy({}, { get: () => ({}) });
  const simulado: Record<string | symbol, unknown> = {
    colors: corProxy,
    ALVO_TOQUE: 48,
    BARRA_DE_ACOES: { respiro: { lados: 20, entre: 12 }, alturaNoCelular: 52 },
    BarraDeAcoes: ({ acoes }: { acoes: ReadonlyArray<AcaoDaBarra> }) =>
      acoes.map(({ id, testID, rotulo, aoAcionar, carregando, desabilitada }) => {
        if (testID) sim.toques[testID] = aoAcionar;
        return createElement('button', { key: id, 'data-testid': testID, disabled: Boolean(carregando || desabilitada) }, rotulo);
      }),
    CABECALHO: { alturaLinhaTitulo: 28 },
    alturaMinimaCabecalho: (topo: number) => topo + 100,
    layout: { telaLateral: 20 },
    fonte: fonteProxy,
    type: fonteProxy,
    radius: new Proxy({}, { get: () => 8 }),
    space: new Proxy({}, { get: () => 8 }),
    CAMPO_SENHA_NOVA: 'Nova senha',
    CAMPO_REPITA_A_SENHA: 'Repita a nova senha',
    dateTimeLabel: () => 'Hoje, 10:00',
    initials: (n: string) => n.slice(0, 2).toUpperCase(),
    rotuloDoPerfil: () => 'Vendedor',
    useSincronizacao: () => ({ completaEmCurso: sim.completaEmCurso, semSinal: sim.semSinal }),
    useAtualizacaoAutomatica: () => ({ puxando: sim.puxando, puxar: () => undefined }),
    vibrarLeve: () => {
      sim.vibracoes += 1;
    },
    useAvisoRodape: () => {
      const [estado, setEstado] = reactHooksState();
      return {
        mostrar: (a: { texto: string; tom?: string }) => setEstado({ ...a, visivel: true, chave: (estado?.chave ?? 0) + 1 }),
        esconder: () => setEstado(estado ? { ...estado, visivel: false } : null),
        props: {
          visivel: Boolean(estado?.visivel),
          texto: estado?.texto ?? '',
          tom: estado?.tom,
          chave: estado?.chave,
          onFechar: () => setEstado(estado ? { ...estado, visivel: false } : null),
        },
      };
    },
    AvisoRodape: (props: Record<string, unknown>) => {
      sim.avisoRodape = props;
      if (!props.visivel) return null;
      return createElement('aside', { 'data-testid': props.testID, 'data-tom': props.tom }, String(props.texto ?? ''));
    },
    Badge: ({ label }: { label: string }) => createElement('span', null, label),
    Banner: ({ children, testID, tone }: { children?: ReactNode; testID?: string; tone?: string }) =>
      createElement('p', { 'data-testid': testID, 'data-tone': tone }, children),
    Botao: ({ rotulo, testID, onPress, desligado, ocupado }: { rotulo: string; testID?: string; onPress?: () => void; desligado?: boolean; ocupado?: boolean }) => {
      if (testID && onPress) sim.toques[testID] = onPress;
      return createElement('button', { 'data-testid': testID, disabled: Boolean(desligado || ocupado) }, rotulo);
    },
    BotaoSincronizar: ({ testID, progressoExterno }: { testID?: string; progressoExterno?: boolean }) => {
      if (progressoExterno) return createElement('span', { 'data-testid': `${testID}-situacao` }, 'Última às 12:00 · 1 na fila');
      const d = desenhoBotaoSincronizar({ semSinal: sim.semSinal, sincronizadoEm: null, naFila: 1 });
      return createElement('div', null, createElement('button', { 'data-testid': testID, disabled: sim.semSinal }, d.rotulo), d.aviso);
    },
    Button: ({ label, testID, variant, onPress, height, quebrarLinha }: {
      variant?: string; label: string; testID?: string; onPress?: () => void; height?: number; quebrarLinha?: boolean;
    }) => {
      if (testID && onPress) sim.toques[testID] = onPress;
      if (testID) sim.botoes[testID] = { height, quebrarLinha };
      return createElement('button', { 'data-testid': testID, 'data-variant': variant }, label);
    },
    CampoSenha: ({
      rotulo,
      valor,
      aoMudar,
      testID,
    }: {
      rotulo: string;
      valor: string;
      aoMudar: (v: string) => void;
      testID?: string;
    }) => {
      if (testID) sim.inputs[testID] = { valor, onChange: aoMudar };
      return createElement('label', null, rotulo, createElement('input', { 'data-testid': testID, defaultValue: valor }));
    },
    Card: host('section'),
    Folha: (props: Record<string, unknown> & { children?: ReactNode; rodapeFixo?: ReactNode; fechar?: { rotulo: string; testID?: string } }) => {
      sim.folha = props;
      if (!props.visivel) {
        return createElement('dialog', { 'data-testid': props.testID, 'data-visivel': 'false' });
      }
      if (props.fechar?.testID && typeof props.onFechar === 'function') {
        sim.toques[props.fechar.testID] = props.onFechar as () => void;
      }
      return createElement(
        'dialog',
        {
          'data-testid': props.testID,
          'data-visivel': 'true',
          'data-evitar-teclado': String(Boolean(props.evitarTeclado)),
        },
        createElement('header', null, String(props.titulo ?? '')),
        createElement('div', { 'data-area': 'corpo' }, props.children),
        props.rodapeFixo ? createElement('footer', { 'data-area': 'rodape-fixo' }, props.rodapeFixo) : null,
      );
    },
    Icon: () => createElement('i'),
    Pressionavel: host('button'),
    ProgressBar: () => createElement('progress'),
    RegrasDaSenha: ({ testID }: { testID?: string }) => createElement('ul', { 'data-testid': testID }),
    Screen: ({ children, testID, rodape, cabecalho, refreshing, compacta, rolagemExterna }: { rolagemExterna?: boolean; compacta?: boolean; refreshing?: boolean; cabecalho?: { voltar?: { label: string; fallback: string } }; children?: ReactNode; testID?: string; rodape?: ReactNode }) =>
      createElement('main', { 'data-testid': testID, 'data-voltar': cabecalho?.voltar?.label, 'data-fallback': cabecalho?.voltar?.fallback, 'data-puxando': refreshing, 'data-compacta': compacta, 'data-externa': rolagemExterna }, children, createElement('footer', null, rodape)),
    SectionHeader: ({ title, rightTestID, onRightPress }: { title: string; rightTestID?: string; onRightPress?: () => void }) => {
      if (rightTestID && onRightPress) sim.toques[rightTestID] = onRightPress;
      return createElement('h2', null, title);
    },
  };
  return new Proxy(simulado, {
    get: (alvo, chave) => (chave in alvo ? alvo[chave] : chave === 'then' ? undefined : vazio),
    has: () => true,
  });
});

function reactHooksState(): [
  { texto: string; tom?: string; visivel: boolean; chave: number } | null,
  (v: { texto: string; tom?: string; visivel: boolean; chave: number } | null) => void,
] {
  const i = hooks.cursor++;
  if (!(i in hooks.slots)) hooks.slots[i] = null;
  return [
    hooks.slots[i] as { texto: string; tom?: string; visivel: boolean; chave: number } | null,
    (v) => {
      hooks.slots[i] = v;
    },
  ];
}

vi.mock('@macuxi/platform-sdk/react', () => ({
  useExtensoes: (slot: string) => sim.comAtalhos && slot === 'menu.itens' ? ['clientes', 'especial'].map((caminho) => ({
    modulo: 'core', id: caminho, payload: { caminho, testID: `atalho-${caminho}`, rotulo: caminho },
  })) : [],
  useHttp: () => ({ get: async () => ({ variante: sim.variante, versao: '1.0.51', publicada_em: null, fracao_liberada: true }) }),
  useMotorSync: () => ({
    motor: null,
    estado: {
      fila: [],
      aceitos: [],
      enviando: false,
      sincronizando: false,
      etapa: '',
      progresso: 0,
      erro: null,
      sincronizado_em: null,
      modulosAtivos: ['core'],
      limpezaPendente: [],
      avisos: [],
      arquivos: [],
      carga: CARGA_VAZIA,
      ...sim.motor,
    } satisfies EstadoMotorSync,
  }),
}));

vi.mock('@/components/aviso-pos-login', () => ({ AvisoAoVoltar: () => null }));
vi.mock('@/components/enviar-diagnostico', () => ({ EnviarDiagnostico: () => null }));
vi.mock('@/components/acima-do-teclado', () => ({ AcimaDoTeclado: ({ children }: { children?: ReactNode }) => createElement('div', null, children) }));
vi.mock('@/lib/abas', () => ({ abasDaVariante: () => ({ barra: [{ href: '/m/clientes' }], mais: sim.comMais ? [{ href: '/m/alertas' }] : [] }) }));
vi.mock('@/lib/variante', () => ({ varianteAtual: () => sim.variante }));
vi.mock('@/services/device', () => ({ perfilBuildAtual: () => sim.perfilBuild }));
vi.mock('@/services/diagnostico', () => ({ useDiagnosticoNuvem: () => false }));
vi.mock('@/services/erros', () => ({ lerUltimoErro: async () => null }));
vi.mock('@/services/saida-android', () => ({ lerSaidasDoAndroid: () => [] }));
vi.mock('@/services/segundo-plano', () => ({ idDoBuildAtual: () => 'Campo-Oficial-1.0.50' }));
vi.mock('@/state/plataforma', () => ({
  usePlataforma: () => ({
    sessao: {
      token: 'tok-atual',
      user: { id: sim.usuario, name: 'Lucas Silva', email: 'lucas@exemplo.com.br', perfil: sim.perfil },
      tenant: { id: sim.empresa, codigo: 'AM0001', nome: 'Distribuidora Norte', fuso: 'America/Manaus' },
      modo: sim.modoSessao,
    },
    me: null,
    ambiente: { online: () => true },
    perfil: sim.perfil,
    visao: { navegacao: [] },
    falhaSync: { mensagem: 'Erro em https://api.exemplo.invalid/v1', quando: '2026-12-13T10:00:00Z', etapa: 'carga' },
    segundoPlano: null,
    armazenamento: { tipo: 'erro', arquivo: 'fdv.db', detalhe: 'Falha antiga em https://api.exemplo.invalid/v1.' },
    trocarMinhaSenhaNoApp: async (corpo: { senha_atual: string; senha_nova: string }) => {
      sim.trocarChamadas.push(corpo);
      await sim.trocarImpl(corpo);
    },
    logout: async () => { sim.saidas++; },
  }),
}));

const { default: ProfileScreen } = await import('@/app/profile');
const { default: TrocarSenhaScreen } = await import('@/app/trocar-senha');

function renderPerfil(): string {
  sim.toques = {};
  sim.inputs = {};
  sim.folha = null;
  sim.avisoRodape = null;
  hooks.iniciarRender();
  const html = renderToStaticMarkup(createElement(ProfileScreen));
  hooks.rodarEfeitos();
  return html;
}

beforeEach(() => {
  hooks.resetar();
  sim.toques = {};
  sim.inputs = {};
  sim.focarPerfil = null;
  sim.usuario = 'u1';
  sim.empresa = 't1';
  sim.rotasPush = [];
  sim.rotasReplace = [];
  sim.folha = null;
  sim.avisoRodape = null;
  sim.origem = undefined;
  sim.comMais = false;
  sim.comAtalhos = false;
  sim.saidas = 0;
  sim.vibracoes = 0;
  sim.motor = {};
  sim.completaEmCurso = false;
  sim.semSinal = false;
  sim.alturaPerfil = null;
  sim.limiteAcoes = undefined;
  sim.tecladoAcoes = undefined;
  sim.escala = 1;
  sim.largura = 390;
  sim.botoes = {};
  sim.rolarTudo = sim.rolarAcoes = sim.puxandoPorFora = undefined;
  sim.puxando = false;
  sim.perfil = 'vendedor';
  sim.variante = 'campo';
  sim.modoSessao = 'v1';
  sim.perfilBuild = 'producao';
  sim.trocarChamadas = [];
  sim.trocarImpl = async () => undefined;
});

describe.each(['campo', 'gestao'] as const)('Perfil — %s (RN-CORE-23)', (variante) => {
  beforeEach(() => {
    sim.variante = variante;
    sim.perfil = variante === 'campo' ? 'vendedor' : 'gerente';
  });

  it('mantém só o botão compartilhado com seu resumo e não expõe simulação, inclusive no suporte', () => {
    const inicial = renderPerfil();
    expect(inicial).not.toMatch(/Diagnóstico|menu-itens|Sair \/ trocar/);
    expect(inicial).toContain(variante === 'campo' ? 'Versão do Campo 1.0.50' : 'Versão do Gestão 1.0.50');
    expect(inicial).toMatch(/<footer>.*Verificar atualização.*Meus módulos.*data-testid="logout" data-variant="outline">Sair ou trocar usuário.*<\/footer>/);
    for (let i = 0; i < 6; i++) sim.toques['versao-app']!();
    expect(renderPerfil()).not.toContain('Diagnóstico');
    sim.toques['versao-app']!();
    const html = renderPerfil();
    expect(html).toContain('Diagnóstico');
    expect(html.match(/data-testid="sync-now"/g)).toHaveLength(1);
    expect(html).not.toMatch(/offline-switch|sem sinal|Sincronização|last-sync|Última sincronização|outbox-card|Fila do aparelho|Nada pendente/);
    expect(html).toContain('data-testid="logout"');
  });

  const falha = {
    id: 'teste', modulo: 'core', criado_em: '2026-12-13T12:00:00Z', tentativas: 1, situacao: 'falhou',
    ultima_tentativa_em: null, ultimo_erro: 'Envio recusado', codigo: null,
  } as const;

  it('oferece só atalhos adicionais quando não há Mais e não duplica o menu quando há', () => {
    sim.comAtalhos = true;
    const html = renderPerfil();
    expect(html).toContain('Atalhos');
    expect(html).not.toContain('atalho-clientes');
    sim.toques['atalho-especial']!();
    expect(sim.rotasPush).toEqual(['/m/especial']);
    sim.comMais = true;
    expect(renderPerfil()).not.toMatch(/Atalhos|menu-itens|atalho-especial|>Mais</);
  });

  it('Voltar identifica a origem real e não envia para um Mais sem páginas', () => {
    sim.comMais = true;
    expect(renderPerfil()).toContain('data-voltar="Início" data-fallback="/"');
    sim.origem = 'mais';
    expect(renderPerfil()).toContain('data-voltar="Mais" data-fallback="/mais"');
    sim.comMais = false;
    expect(renderPerfil()).toContain('data-voltar="Início" data-fallback="/"');
  });

  it('só sai após confirmação se houver foto na fila, sem apagar o item', async () => {
    sim.motor = { arquivos: [{ ...falha, tipo: 'image/jpeg', rotulo: 'Foto da fachada', caminho: 'foto.jpg', enviado_em: null }] };
    renderPerfil();
    sim.toques.logout!();
    const html = renderPerfil();
    expect(sim.saidas).toBe(0);
    expect(html).toContain('Os envios pendentes ficam neste aparelho e serão retomados quando Lucas entrar de novo.');
    expect(html).not.toContain('1 item na fila');
    expect(html).toContain('data-variant="danger">Sair mesmo assim');
    sim.toques.logout!();
    await Promise.resolve();
    expect(sim.saidas).toBe(1);
    expect(sim.rotasReplace).toEqual(['/login']);
    expect(sim.motor.arquivos).toHaveLength(1);
  });

  it('uma foto com falha mantém sua ação sem cartão vazio ou segunda contagem', () => {
    sim.motor = { arquivos: [{ ...falha, tipo: 'image/jpeg', rotulo: 'Foto da fachada', caminho: 'foto.jpg', enviado_em: null }] };
    const html = renderPerfil();
    expect(html).toContain('Foto da fachada');
    expect(html).toContain('Envio recusado');
    expect(html).toContain('descartar-foto-teste');
    expect(html).not.toMatch(/outbox-card|Fotos pendentes: 1/);
  });

  it('oculta endereços em falhas antigas sem alterar os itens nem tirar o descarte', () => {
    const antigo = 'Sem conexão com https://exemplo.invalid/v1.';
    const foto = { ...falha, tipo: 'image/jpeg', rotulo: 'Foto da fachada', caminho: 'foto.jpg', enviado_em: null, ultimo_erro: antigo } as const;
    sim.motor = { arquivos: [foto] };
    const html = renderPerfil();
    expect(html).not.toContain('exemplo.invalid');
    expect(html).toContain('descartar-foto-teste');
    expect(foto.ultimo_erro).toBe(antigo);
  });

  const perfis = variante === 'campo' ? (['vendedor', 'promotor'] as const) : (['supervisor', 'gerente'] as const);
  it.each(perfis)('mantém a barra próxima da conta e acessível fora da fila longa — %s', (perfil) => {
    sim.perfil = perfil;
    const curto = renderPerfil();
    expect(curto).toContain('data-compacta="true"');
    expect(curto).toMatch(/sync-now.*versao-app.*<footer>.*Verificar atualização.*abrir-meus-modulos.*logout/);
    sim.motor = {
      fila: Array.from({ length: 35 }, (_, i) => ({
        ...falha, id: String(i), entidade: 'cliente', operacao: 'upsert', payload: {}, rotulo: 'Cadastro', detalhe: '',
      })),
    };
    const longo = renderPerfil();
    expect(longo).toMatch(/sync-now.*outbox-card.*descartar-34.*<footer>.*abrir-meus-modulos.*logout/);
    for (const id of ['sync-now', 'abrir-meus-modulos', 'logout']) expect(longo.split(`data-testid="${id}"`)).toHaveLength(2);
  });

  it('deixa o botão informar a falta de sinal sem ocultar outra falha nem a fila', () => {
    sim.semSinal = true;
    sim.motor = {
      erro: 'Sem conexão com o servidor',
      fila: [{ ...falha, entidade: 'cliente', operacao: 'upsert', payload: {}, rotulo: 'Pré-cadastro', detalhe: '' }],
    };
    const offline = renderPerfil();
    expect(offline.match(/Sem sinal/g)).toHaveLength(1);
    expect(offline.match(/Verifique sua conexão\./g)).toHaveLength(1);
    expect(offline).not.toContain('data-testid="sync-erro"');
    expect(offline).toMatch(/sync-now.*descartar-teste/);
    sim.motor.erro = 'Falha na leitura local';
    expect(renderPerfil()).toContain('data-testid="sync-erro"');
    sim.semSinal = false;
    sim.motor.erro = 'Sem conexão com o servidor';
    expect(renderPerfil()).toContain('data-testid="sync-erro"');
  });

  it.each([1.5, 2])('320 × 140 dp com fonte %sx permite rolar tudo sem reiniciar a consulta ou a edição', async (escala) => {
    sim.escala = escala;
    sim.largura = 320;
    sim.puxando = true;
    renderPerfil();
    sim.alturaPerfil!(640);
    expect(renderPerfil()).toContain('data-puxando="true"');
    expect(sim.puxandoPorFora).toBe(false);
    expect(sim.rolarTudo).toBe(false);
    expect(sim.rolarAcoes).toBe(true);
    for (const id of ['logout', 'abrir-meus-modulos', 'verificar-atualizacao-botao']) {
      expect(sim.botoes[id]).toEqual({ height: 48, quebrarLinha: true });
    }
    sim.toques['verificar-atualizacao-botao']!();
    sim.toques['perfil.trocar-senha']!();
    renderPerfil();
    sim.inputs['trocar-senha.atual']!.onChange('rascunho');
    sim.alturaPerfil!(140);
    const reduzido = renderPerfil();
    expect(reduzido).toMatch(/data-externa="true".*sync-now.*Verificando….*logout/);
    expect(sim.rolarTudo).toBe(true);
    expect(reduzido).toContain('data-puxando="false"');
    expect(sim.puxandoPorFora).toBe(true);
    expect(sim.rolarAcoes).toBe(false);
    expect(sim.limiteAcoes).toBeUndefined();
    expect(sim.inputs['trocar-senha.atual']!.valor).toBe('rascunho');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(renderPerfil()).toContain('Versão 1.0.51 disponível');
    sim.alturaPerfil!(640);
    expect(renderPerfil()).toMatch(/data-externa="false".*Versão 1.0.51 disponível/);
    expect(sim.botoes['verificar-atualizacao-nova']).toEqual({ height: 48, quebrarLinha: true });
    expect(sim.inputs['trocar-senha.atual']!.valor).toBe('rascunho');
    expect(sim.rolarTudo).toBe(false);
    expect(sim.rolarAcoes).toBe(true);
  });

  it('reserva espaço para a fila ao abrir o teclado e mantém a confirmação quando a altura volta', () => {
    sim.motor = { arquivos: [{ ...falha, tipo: 'image/jpeg', rotulo: 'Foto', caminho: 'foto.jpg', enviado_em: null }] };
    renderPerfil();
    sim.alturaPerfil!(288);
    sim.escala = 1.5;
    sim.toques.logout!();
    const reduzido = renderPerfil();
    expect(sim.tecladoAcoes).toBe('handled');
    expect(sim.limiteAcoes).toBe(288 - 100 - 14 - 72);
    expect(reduzido).toMatch(/fotos-pendentes.*<footer>.*perfil-acoes.*Sair mesmo assim/);
    sim.alturaPerfil!(140);
    renderPerfil();
    expect(sim.limiteAcoes).toBeUndefined();
    sim.alturaPerfil!(1100);
    expect(renderPerfil()).toContain('Sair mesmo assim');
    expect(sim.limiteAcoes).toBe(1100 - 100 - 14 - 72);
    expect(sim.saidas).toBe(0);
  });

  it.each(perfis)('a janela da completa é a única a mostrar andamento e erro enquanto aberta — %s', (perfil) => {
    sim.perfil = perfil;
    sim.completaEmCurso = true;
    sim.puxando = true;
    sim.motor = { sincronizando: true, progresso: 0.34 };
    const durante = renderPerfil();
    expect(durante).not.toMatch(/sync-now|sync-andamento|34%|<progress/);
    expect(durante).toContain('data-puxando="false"');
    sim.motor = { sincronizando: false, erro: 'Sem conexão com o servidor' };
    expect(renderPerfil()).not.toMatch(/sync-erro|sync-now/);
    sim.completaEmCurso = false;
    const depois = renderPerfil();
    expect(depois).toContain('data-puxando="true"');
    expect(depois.match(/data-testid="sync-erro"/g)).toHaveLength(1);
    expect(depois.match(/data-testid="sync-now"/g)).toHaveLength(1);
  });

  it('preserva falhas, descarte e progresso do motor', () => {
    sim.motor = {
      erro: 'Sem conexão com o servidor',
      fila: [{ ...falha, entidade: 'cliente', operacao: 'upsert', payload: {}, rotulo: 'Pré-cadastro', detalhe: '' }],
    };
    const html = renderPerfil();
    expect(html).toContain('sync-erro');
    expect(html).toContain('descartar-teste');
    expect(html).toContain('Pré-cadastro');
    sim.puxando = true;
    sim.motor = { ...sim.motor, sincronizando: true, progresso: 0.45 };
    const andamento = renderPerfil();
    expect(andamento).not.toContain('data-testid="sync-now"');
    expect(andamento).toContain('data-puxando="false"');
    expect(andamento).toContain('Última às 12:00 · 1 na fila');
    expect(andamento.match(/Sincronizando/g)).toHaveLength(1);
    expect(andamento.match(/45%/g)).toHaveLength(1);
    expect(andamento.match(/<progress/g)).toHaveLength(1);
    expect(andamento).not.toContain('sync-erro');
  });
});

describe('APP-UI-04 — Trocar senha em Folha modal sobre Perfil (profile.tsx)', () => {
  it('toque em perfil.trocar-senha abre FolhaTrocarSenha sobre o Perfil sem chamar router.push("/trocar-senha")', () => {
    const inicial = renderPerfil();
    expect(inicial).toContain('data-testid="profile"');
    expect(inicial).toContain('data-testid="perfil.trocar-senha"');
    expect(sim.folha?.visivel).toBe(false);

    sim.toques['perfil.trocar-senha']!();
    const aberto = renderPerfil();

    expect(sim.rotasPush).toEqual([]);
    expect(aberto).toContain('data-testid="profile"');
    expect(aberto).toContain('data-testid="trocar-senha.folha"');
    expect(sim.folha?.visivel).toBe(true);
  });

  it('usa evitarTeclado e rodapé fixo na ordem F12 (Salvar à esquerda, Cancelar à direita)', () => {
    renderPerfil();
    sim.toques['perfil.trocar-senha']!();
    const html = renderPerfil();

    expect(sim.folha?.evitarTeclado).toBe(true);
    expect(html).toContain('data-evitar-teclado="true"');
    expect(html).toContain('data-area="rodape-fixo"');

    const posSalvar = html.indexOf('data-testid="trocar-senha.salvar"');
    const posCancelar = html.indexOf('data-testid="trocar-senha.cancelar"');
    expect(posSalvar).toBeGreaterThan(0);
    expect(posCancelar).toBeGreaterThan(0);
    expect(posSalvar).toBeLessThan(posCancelar);
  });

  it('fluxo de sucesso chama trocarMinhaSenhaNoApp, fecha a folha, vibra e mostra AvisoRodape no Perfil', async () => {
    renderPerfil();
    sim.toques['perfil.trocar-senha']!();
    renderPerfil();

    sim.inputs['trocar-senha.atual']!.onChange('SenhaAtual@1');
    sim.inputs['trocar-senha.nova']!.onChange('NovaSenha@2026');
    sim.inputs['trocar-senha.repita']!.onChange('NovaSenha@2026');
    renderPerfil();

    sim.toques['trocar-senha.salvar']!();
    await Promise.resolve();
    await Promise.resolve();

    const aposSucesso = renderPerfil();

    expect(sim.trocarChamadas).toEqual([{ senha_atual: 'SenhaAtual@1', senha_nova: 'NovaSenha@2026' }]);
    expect(sim.folha?.visivel).toBe(false);
    expect(sim.rotasPush).toEqual([]);
    expect(sim.vibracoes).toBe(1);
    expect(sim.avisoRodape).toMatchObject({
      visivel: true,
      texto: TEXTOS_TROCAR_SENHA.trocada,
      tom: 'sucesso',
    });
    expect(aposSucesso).toContain(TEXTOS_TROCAR_SENHA.trocada);
    expect(aposSucesso).toContain('data-testid="profile"');
  });

  it('preserva validações de senha antes de chamar a API e mantém a folha aberta sem aviso de sucesso', async () => {
    renderPerfil();
    sim.toques['perfil.trocar-senha']!();
    renderPerfil();

    // Tenta salvar com senha atual vazia e senha nova curta/diferente
    sim.inputs['trocar-senha.nova']!.onChange('123');
    sim.inputs['trocar-senha.repita']!.onChange('456');
    renderPerfil();

    sim.toques['trocar-senha.salvar']!();
    await Promise.resolve();
    const html = renderPerfil();

    expect(sim.trocarChamadas).toEqual([]);
    expect(sim.folha?.visivel).toBe(true);
    expect(sim.avisoRodape?.visivel).toBe(false);
    expect(html).toContain('data-testid="trocar-senha.regras"');
  });

  it('após falha real de conexão, permite salvar de novo mesmo com erro anterior no motor', async () => {
    sim.motor = { erro: 'Sem conexão com o servidor' };
    renderPerfil();
    sim.toques['perfil.trocar-senha']!();
    expect(renderPerfil()).not.toContain('data-testid="trocar-senha.aviso"');

    sim.trocarImpl = async () => {
      throw { status: 0 };
    };
    renderPerfil();
    sim.inputs['trocar-senha.atual']!.onChange('SenhaAtual@1');
    sim.inputs['trocar-senha.nova']!.onChange('NovaSenha@2026');
    sim.inputs['trocar-senha.repita']!.onChange('NovaSenha@2026');
    renderPerfil();

    sim.toques['trocar-senha.salvar']!();
    await Promise.resolve();
    await Promise.resolve();
    const htmlErroRede = renderPerfil();

    expect(sim.folha?.visivel).toBe(true);
    expect(sim.avisoRodape?.visivel).toBe(false);
    expect(htmlErroRede).toContain('data-testid="trocar-senha.aviso"');
    expect(htmlErroRede).toContain(TEXTOS_TROCAR_SENHA.semInternet);

    sim.trocarImpl = async () => undefined;
    sim.toques['trocar-senha.salvar']!();
    await Promise.resolve();
    await Promise.resolve();
    expect(renderPerfil()).toContain(TEXTOS_TROCAR_SENHA.trocada);
    expect(sim.trocarChamadas).toHaveLength(2);
    expect(sim.folha?.visivel).toBe(false);
  });

  it('aoEsqueci fecha a folha limpa e navega para /esqueci-senha', () => {
    renderPerfil();
    sim.toques['perfil.trocar-senha']!();
    renderPerfil();
    expect(sim.folha?.visivel).toBe(true);

    sim.toques['trocar-senha.esqueci']!();
    const aposEsqueci = renderPerfil();

    expect(sim.folha?.visivel).toBe(false);
    expect(sim.rotasPush).toEqual(['/esqueci-senha']);
    expect(aposEsqueci).toContain('data-testid="profile"');
  });

  it.each([
    ['campo', 'vendedor'], ['campo', 'promotor'], ['gestao', 'supervisor'], ['gestao', 'gerente'],
  ] as const)('%s · %s volta da recuperação à folha vazia uma única vez (§6)', (variante, perfil) => {
    sim.variante = variante;
    sim.perfil = perfil;
    renderPerfil();
    sim.toques['perfil.trocar-senha']!();
    renderPerfil();
    const campos = ['trocar-senha.atual', 'trocar-senha.nova', 'trocar-senha.repita'];
    for (const id of campos) sim.inputs[id]!.onChange('Exemplo#1');
    renderPerfil();
    expect(campos.every(id => sim.inputs[id]!.valor !== '')).toBe(true);
    sim.toques['trocar-senha.esqueci']!();
    renderPerfil();
    expect(sim.folha?.visivel).toBe(false);
    sim.focarPerfil?.();
    renderPerfil();
    expect(sim.folha?.visivel).toBe(true);
    expect(campos.map(id => sim.inputs[id]!.valor)).toEqual(['', '', '']);
    sim.toques['trocar-senha.cancelar']!();
    renderPerfil();
    sim.focarPerfil?.();
    renderPerfil();
    expect(sim.folha?.visivel).toBe(false);
    expect(sim.rotasPush).toEqual(['/esqueci-senha']);
    expect(sim.rotasReplace).toEqual([]);
    expect(sim.trocarChamadas).toEqual([]);
    expect(sim.saidas).toBe(0);
  });

  it.each(['usuario', 'empresa'] as const)('descarta o retorno se mudar %s durante a recuperação', (chave) => {
    renderPerfil();
    sim.toques['perfil.trocar-senha']!();
    renderPerfil();
    sim.toques['trocar-senha.esqueci']!();
    renderPerfil();
    sim[chave] = 'outra';
    renderPerfil();
    sim.focarPerfil?.();
    renderPerfil();
    expect(sim.folha?.visivel).toBe(false);
  });

  it('Voltar Android (onVoltar), botão X (trocar-senha.fechar) e Cancelar fecham a folha limpa preservando o Perfil', () => {
    // 1. Voltar Android (onVoltar)
    renderPerfil();
    sim.toques['perfil.trocar-senha']!();
    renderPerfil();
    sim.inputs['trocar-senha.atual']!.onChange('Segredo@1');
    renderPerfil();

    (sim.folha?.onVoltar as () => void)();
    let html = renderPerfil();
    expect(sim.folha?.visivel).toBe(false);
    expect(sim.rotasPush).toEqual([]);
    expect(html).toContain('data-testid="profile"');

    // Reabre e verifica que o campo foi limpo
    sim.toques['perfil.trocar-senha']!();
    renderPerfil();
    expect(sim.inputs['trocar-senha.atual']?.valor).toBe('');

    // 2. Botão X (fechar)
    sim.toques['trocar-senha.fechar']!();
    html = renderPerfil();
    expect(sim.folha?.visivel).toBe(false);
    expect(html).toContain('data-testid="profile"');

    // 3. Botão Cancelar no rodapé fixo
    sim.toques['perfil.trocar-senha']!();
    renderPerfil();
    sim.toques['trocar-senha.cancelar']!();
    html = renderPerfil();
    expect(sim.folha?.visivel).toBe(false);
    expect(sim.rotasPush).toEqual([]);
    expect(html).toContain('data-testid="profile"');
  });

  it('no modo demonstração (sem conta real) não exibe o item nem monta a FolhaTrocarSenha', () => {
    sim.modoSessao = 'demo';
    const html = renderPerfil();
    expect(html).not.toContain('perfil.trocar-senha');
    expect(sim.folha).toBeNull();
  });

  it('mantém a rota direta /trocar-senha funcionando como fallback sem quebrar links', () => {
    hooks.resetar();
    hooks.iniciarRender();
    const html = renderToStaticMarkup(createElement(TrocarSenhaScreen));
    expect(html).toContain('data-testid="trocar-senha.tela"');
    expect(html).toContain('data-testid="trocar-senha.salvar"');
    expect(html.match(/data-testid="trocar-senha\.salvar"/g)).toHaveLength(1);
    expect(html).toMatch(/<footer>.*trocar-senha\.salvar.*<\/footer>/);
    expect(html).toContain(TEXTOS_TROCAR_SENHA.salvar);
    expect(sim.toques['trocar-senha.salvar']).toBeTypeOf('function');
  });

  it.each(['campo', 'gestao'] as const)('%s não revela o endereço nem permite editar, mesmo com suporte aberto', (variante) => {
    sim.variante = variante;
    for (const perfil of ['producao', 'homologacao', 'desenvolvimento'] as const) {
      hooks.resetar();
      sim.perfilBuild = perfil;
      const proibidos = /profile-server|Alterar servidor|Testar e salvar|api\.macuxifdv|>Servidor</;
      expect(renderPerfil()).not.toMatch(proibidos);
      for (let i = 0; i < 7; i++) sim.toques['versao-app']!();
      const suporte = renderPerfil();
      expect(suporte).toContain('Diagnóstico');
      expect(suporte).not.toMatch(proibidos);
      expect(suporte.includes('Diagnóstico de carga')).toBe(perfil === 'desenvolvimento');
      expect(suporte.includes(' · Homologação')).toBe(perfil === 'homologacao');
      expect(suporte.includes(' · Desenvolvimento')).toBe(perfil === 'desenvolvimento');
      sim.toques['diagnostico-alternar']!();
      const aberto = renderPerfil();
      expect(aberto).toContain('diagnostico-sync');
      expect(aberto).not.toMatch(proibidos);
      expect(aberto).not.toMatch(/https?:|api\.exemplo|servidor-input|profile-server/);
      for (let i = 0; i < 7; i++) sim.toques['versao-app']!();
      expect(renderPerfil()).not.toContain('Diagnóstico');
    }
  });
});
