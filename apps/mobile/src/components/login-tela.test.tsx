/**
 * T-0094 — teste de componente do login do app (rota `/login`), renderizado com `react-dom/server`, com `react-native`, o
 * roteador, o estado da plataforma e as telas do Core simulados:
 * - T-0209 (ADR 0078): a `TelaLogin` do Core não recebe nada da empresa (nem código salvo, nem `rodape`) e, na primeira
 *   abertura, nenhum e-mail inicial (o retorno com o e-mail é coberto em lib/etapa-login.test.ts); a entrada não tem
 *   "Avançado" nem campo de servidor;
 * - T-0204: o rodapé legal (`RodapeLegal` do kit) fica no pé do Entrar, só nessa etapa, e some com o teclado aberto; T-0220:
 *   com os endereços dos Termos e da Política no site;
 * - contraste do laranja (docs/design/componentes.md §1.1, R-20261108-103740): o texto laranja do shell (marca da
 *   demonstração) usa `accentInk`, nunca o `accent` cru; o `accent` fica só em ícone e spinner;
 * - faixa do login (T-0172, quadro 3 de docs/marca/propostas/2026-11-12-entrada-sync): a faixa Azul noite com o logo e o
 *   nome da área fica no topo das três etapas (Entrar, Esqueci a senha e Crie sua senha) e não entra na demonstração;
 * - T-0176 (tela 13): conta sem filial de cadastro — o aviso aprovado vai na prop `aviso` da `TelaLogin` (no lugar do erro), o
 *   "Entrar" não lança (a senha fica no campo) e quem saiu pelo 403 volta com o e-mail preenchido.
 */
import { MENSAGEM_USUARIO_SEM_FILIAL } from '@macuxi/platform-sdk';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------- simulações ----------
type Estilo = Record<string, unknown> | false | null | undefined | Estilo[];
const achatar = (s: Estilo): Record<string, unknown> =>
  Array.isArray(s) ? Object.assign({}, ...s.map(achatar)) : s ? (s as Record<string, unknown>) : {};
type Props = { children?: ReactNode; testID?: string; style?: Estilo; color?: string };
const host = (tag: string) =>
  function Host({ children, testID, style }: Props) {
    const cor = achatar(style ?? null).color;
    return createElement(tag, { 'data-testid': testID, 'data-cor': typeof cor === 'string' ? cor : undefined }, children);
  };

vi.mock('react-native', () => ({
  View: host('div'),
  Text: host('span'),
  Pressable: host('button'),
  TextInput: host('input'),
  KeyboardAvoidingView: host('div'),
  ScrollView: ({ children, testID, keyboardShouldPersistTaps }: Props & { keyboardShouldPersistTaps?: string }) =>
    createElement('section', { 'data-testid': testID, 'data-toque': keyboardShouldPersistTaps }, children),
  ActivityIndicator: ({ color }: Props) => createElement('progress', { 'data-cor': color }),
  StyleSheet: { create: <T,>(s: T) => s },
  useWindowDimensions: () => ({ width: 360, height: 800, scale: 3, fontScale: 1 }),
  BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  Keyboard: { addListener: () => ({ remove: () => undefined }), isVisible: () => sim.teclado },
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('expo-router', () => ({ router: { replace: () => undefined } }));
vi.mock('@macuxi/ui/mobile', () => ({
  // a cor vira o nome do token: o teste lê qual token cada texto usa
  colors: new Proxy({}, { get: (_, k) => String(k) }),
  ESTILO_CAMPO: { entrada: {} },
  fonte: new Proxy({}, { get: () => ({}) }),
  radius: new Proxy({}, { get: () => 8 }),
  type: new Proxy({}, { get: () => ({}) }),
  initials: (n: string) => n.slice(0, 2),
  Banner: host('p'),
  Button: ({ label, testID }: { label: string; testID?: string }) => createElement('button', { 'data-testid': testID }, label),
  Card: host('section'),
  Icon: ({ color }: Props) => createElement('i', { 'data-cor': color }),
  Screen: host('main'),
  RodapeLegal: ({ testID = 'login.rodape-legal', termosUrl, privacidadeUrl }: Props & { termosUrl?: string; privacidadeUrl?: string }) =>
    createElement('footer', { 'data-testid': testID, 'data-termos': termosUrl, 'data-privacidade': privacidadeUrl }, '© 2026 Macuxi'),
}));

const sim = vi.hoisted(() => ({
  modo: 'real' as 'real' | 'demo',
  perfilBuild: 'development',
  teclado: false,
  variante: 'campo' as 'campo' | 'gestao',
  faixa: [] as string[],
  esqueci: [] as Record<string, unknown>[],
  crie: [] as Record<string, unknown>[],
  telaLogin: [] as Record<string, unknown>[],
  etapa: null as Record<string, unknown> | null,
  telaEntrada: [] as Record<string, unknown>[],
  semFilial: null as { email: string | null } | null,
  avisoLogin: null as string | null,
  login: (async () => undefined) as (c: unknown) => Promise<void>,
}));
vi.mock('@macuxi/core/app', () => ({
  AVISO_SENHA_CRIADA: 'Senha criada.',
  detalhesDaTroca: () => null,
  ehAparelhoBloqueado: () => false,
  TelaCrieSuaSenha: (props: Record<string, unknown>) => {
    sim.crie.push(props);
    return createElement('div', { 'data-testid': 'crie-sua-senha' });
  },
  TelaEsqueciSenha: (props: Record<string, unknown>) => {
    sim.esqueci.push(props);
    return createElement('div', { 'data-testid': 'esqueci' });
  },
  TelaLogin: (props: Record<string, unknown>) => {
    sim.telaLogin.push(props);
    return createElement('form', { 'data-testid': 'login.tela' });
  },
}));
vi.mock('@/components/area-segura', () => ({ useFaixaSuperior: () => 0 }));
vi.mock('@/components/faixa-login', () => ({
  FaixaDoLogin: ({ area }: { area: string }) => {
    sim.faixa.push(area);
    return createElement('header', { 'data-testid': 'login.faixa' }, area);
  },
}));
// a etapa em que o login abre (`null` = a de verdade, Entrar): o teste da faixa abre direto em Esqueci e em Crie sua senha
vi.mock('@/lib/etapa-login', async (original) => {
  const real = await original<typeof import('@/lib/etapa-login')>();
  return {
    ...real,
    get ETAPA_INICIAL() {
      return sim.etapa ?? real.ETAPA_INICIAL;
    },
  };
});
vi.mock('@/components/tela-entrada', () => ({
  TelaEntrada: (props: { barra?: { rotulo: string } | null }) => {
    sim.telaEntrada.push(props);
    return createElement('div', { 'data-testid': 'tela-entrada' }, props.barra?.rotulo ?? '');
  },
}));
vi.mock('@/lib/endereco-do-build', () => ({
  avisoDeServidorNoLogin: () => null,
  mensagemServidorFalhou: () => null,
}));
vi.mock('@/services/api', () => ({ ApiClient: class {}, errorMessage: () => '' }));
vi.mock('@/state/plataforma', () => ({
  usePlataforma: () => ({
    modo: sim.modo,
    variante: sim.variante,
    perfilBuild: sim.perfilBuild,
    avisoLogin: sim.avisoLogin,
    semFilial: sim.semFilial,
    apiUrl: 'http://api/v1',
    garantirServidorMacuxi: async () => 'http://api/v1',
    loginComSenha: (c: unknown) => sim.login(c),
    pedirSenha: async () => undefined,
    trocarSenha: async () => undefined,
    loginDemo: async () => undefined,
  }),
  usuarioDaFaseM: (u: unknown) => u,
}));

const { default: LoginScreen } = await import('../app/login');
const { servidorNaAbertura } = await import('@/lib/entrada');

const html = () => renderToStaticMarkup(createElement(LoginScreen));
/** Cor (token) de cada texto com o conteúdo dado. */
const corDoTexto = (markup: string, texto: string) => new RegExp(`<span data-cor="([^"]+)">${texto}</span>`).exec(markup)?.[1];

beforeEach(() => {
  // o servidor já foi conferido nesta abertura (o teste do servidor tem o próprio caso abaixo)
  servidorNaAbertura.conferido = true;
  sim.modo = 'real';
  sim.perfilBuild = 'development';
  sim.teclado = false;
  sim.variante = 'campo';
  sim.faixa = [];
  sim.esqueci = [];
  sim.crie = [];
  sim.telaLogin = [];
  sim.etapa = null;
  sim.telaEntrada = [];
  sim.semFilial = null;
  sim.avisoLogin = null;
  sim.login = async () => undefined;
});

describe('T-0172: faixa Azul noite com o logo no topo do login (quadro 3, entrada-sync)', () => {
  it.each(['campo', 'gestao'] as const)('%s mantém a faixa e cada etapa na mesma rolagem com e sem teclado', (variante) => {
    sim.variante = variante;
    for (const teclado of [false, true]) {
      sim.teclado = teclado;
      sim.etapa = null;
      const entrar = html();
      expect(entrar).toMatch(/<section data-testid="login.rolagem" data-toque="handled">.*login.faixa.*login.tela.*login.rodape.*<\/section>/);
      expect(entrar.includes('login.rodape-legal')).toBe(!teclado);
      expect(sim.telaLogin.at(-1)!.rolagemExterna).toBe(true);
      sim.etapa = { tipo: 'esqueci', email: '' };
      expect(html()).toMatch(/login.rolagem.*login.faixa.*data-testid="esqueci".*<\/section>/);
      expect(sim.esqueci.at(-1)!.rolagemExterna).toBe(true);
      sim.etapa = { tipo: 'trocar', email: 'teste@example.invalid', senha_atual: 'x', motivo: 'primeiro_acesso' };
      expect(html()).toMatch(/login.rolagem.*login.faixa.*data-testid="crie-sua-senha".*<\/section>/);
      expect(sim.crie.at(-1)!.rolagemExterna).toBe(true);
    }
  });

  it('Entrar: a faixa vem antes do formulário', () => {
    const m = html();
    expect(m).toContain('data-testid="login.tela"');
    expect(m.indexOf('login.faixa')).toBeGreaterThan(-1);
    expect(m.indexOf('login.faixa')).toBeLessThan(m.indexOf('login.tela'));
  });
  it('Esqueci a senha e Crie sua senha: a faixa vem antes da tela do Core', () => {
    sim.etapa = { tipo: 'esqueci', email: 'a@b.c' };
    const esqueci = html();
    expect(esqueci.indexOf('login.faixa')).toBeGreaterThan(-1);
    expect(esqueci.indexOf('login.faixa')).toBeLessThan(esqueci.indexOf('data-testid="esqueci"'));
    sim.etapa = { tipo: 'trocar', email: 'a@b.c', senha_atual: 'x', motivo: 'primeiro_acesso' };
    const troca = html();
    expect(troca.indexOf('login.faixa')).toBeGreaterThan(-1);
    expect(troca.indexOf('login.faixa')).toBeLessThan(troca.indexOf('data-testid="crie-sua-senha"'));
  });
  it('T-0209: a faixa leva o nome da área da variante ("Campo" ou "Gestão")', () => {
    html();
    expect(sim.faixa.at(-1)).toBe('Campo');
    sim.variante = 'gestao';
    html();
    expect(sim.faixa.at(-1)).toBe('Gestão');
  });
  it('a demonstração fica como está, sem a faixa', () => {
    sim.modo = 'demo';
    expect(html()).not.toContain('login.faixa');
  });
});

describe('T-0172: antes do login, a tela de entrada confere o servidor uma vez por abertura', () => {
  it('na abertura o logo fica no lugar do login enquanto confere; depois de conferido, abre o login', () => {
    servidorNaAbertura.conferido = false;
    const abertura = html();
    expect(abertura).toContain('data-testid="tela-entrada"');
    expect(abertura).not.toContain('login.tela');
    servidorNaAbertura.conferido = true;
    expect(html()).toContain('data-testid="login.tela"');
  });
  it('T-0181: conferindo o servidor (estado 2) e no login (estado 3), sem o aviso e sem o "Você sabia?" da carga', () => {
    servidorNaAbertura.conferido = false;
    const abertura = html();
    expect(sim.telaEntrada.length).toBeGreaterThan(0);
    for (const props of sim.telaEntrada) {
      expect(props.aviso ?? null).toBeNull();
      expect(props.frase ?? null).toBeNull();
    }
    servidorNaAbertura.conferido = true;
    for (const markup of [abertura, html()]) expect(markup).not.toMatch(/carga-aviso|carga-frase|Não desligue|Você sabia/);
  });
});

describe('T-0209: login real só com e-mail e senha (ADR 0078, RN-CORE-32)', () => {
  it('primeira abertura: nada da empresa, sem `rodape`, sem aviso e sem e-mail inicial', () => {
    expect(html()).toContain('data-testid="login.tela"');
    const props = sim.telaLogin.at(-1)!;
    expect(Object.keys(props).filter((k) => /codigo|empresa/i.test(k))).toEqual([]);
    expect('rodape' in props).toBe(false);
    expect(props.aviso).toBeNull();
    expect('emailInicial' in props).toBe(false);
  });
  it('Esqueci a senha e Crie sua senha recebem só o e-mail, sem o código da empresa', () => {
    sim.etapa = { tipo: 'esqueci', email: 'a@b.c' };
    html();
    expect(sim.esqueci.at(-1)!.inicial).toEqual({ email: 'a@b.c' });
    sim.etapa = { tipo: 'trocar', email: 'a@b.c', senha_atual: 'x', motivo: 'primeiro_acesso' };
    html();
    expect(Object.keys(sim.crie.at(-1)!).filter((k) => /codigo|empresa/i.test(k))).toEqual([]);
  });
  it.each(['campo', 'gestao'] as const)('%s usa só a API do build no login, sem seletor ou endereço exposto', (variante) => {
    sim.variante = variante;
    for (const perfil of ['desenvolvimento', 'homologacao', 'producao']) {
      sim.perfilBuild = perfil;
      for (const modo of ['real', 'demo'] as const) {
        sim.modo = modo;
        const m = html();
        expect(m).not.toMatch(/Avançado|Servidor|Alterar servidor|login\.avancado|login\.alterar-servidor|login\.servidor-|server-input|edit-server|http:\/\/api/);
        expect(m).not.toMatch(/[Cc]ódigo da empresa/);
      }
    }
  });
});

describe('RD-3814: um aviso por vez, no lugar do erro da TelaLogin (spec v1044-entrada-sem-empresa §3)', () => {
  it('aparelho bloqueado vai na prop `aviso` em perigo; o pé da tela fica só com o rodapé legal', () => {
    sim.avisoLogin = 'Este aparelho foi bloqueado.';
    sim.semFilial = { email: 'a@b.c' };
    const m = html();
    expect(sim.telaLogin.at(-1)!.aviso).toEqual({ tom: 'danger', texto: 'Este aparelho foi bloqueado.' });
    const pe = m.slice(m.indexOf('data-testid="login.rodape"'));
    expect(pe).not.toMatch(/<p|aparelho-bloqueado|perfil-fora-do-app|servidor-indisponivel/);
    expect(pe).toContain('login.rodape-legal');
  });
});

describe('T-0204: rodapé legal no pé do Entrar', () => {
  it('Entrar: o rodapé fica depois do formulário, dentro do pé da tela', () => {
    const m = html();
    expect(m).toContain('data-testid="login.rodape-legal"');
    expect(m.indexOf('login.rodape-legal')).toBeGreaterThan(m.indexOf('login.tela'));
    expect(m.indexOf('login.rodape-legal')).toBeGreaterThan(m.indexOf('data-testid="login.rodape"'));
  });
  it('T-0220: os links levam aos Termos e à Política no site', () => {
    const m = html();
    expect(m).toContain('data-termos="https://fdv.macuxifdv.com.br/termos"');
    expect(m).toContain('data-privacidade="https://fdv.macuxifdv.com.br/privacidade"');
  });
  it('Esqueci a senha e Crie sua senha: sem o rodapé', () => {
    sim.etapa = { tipo: 'esqueci', email: 'a@b.c' };
    expect(html()).not.toContain('login.rodape-legal');
    sim.etapa = { tipo: 'trocar', email: 'a@b.c', senha_atual: 'x', motivo: 'primeiro_acesso' };
    expect(html()).not.toContain('login.rodape-legal');
  });
  it('com o teclado aberto o rodapé some', () => {
    sim.teclado = true;
    const m = html();
    expect(m).toContain('data-testid="login.tela"');
    expect(m).not.toContain('login.rodape-legal');
  });
  it('a demonstração não tem o rodapé', () => {
    sim.modo = 'demo';
    expect(html()).not.toContain('login.rodape-legal');
  });
});

describe('contraste do laranja no shell (accentInk em texto)', () => {
  it('demonstração: a marca "MACUXI FDV" em accentInk; o spinner segue accent', () => {
    sim.modo = 'demo';
    const m = html();
    expect(corDoTexto(m, 'MACUXI FDV')).toBe('accentInk');
    expect(m).toContain('<progress data-cor="accent"></progress>');
  });
  it('nenhum texto do login usa o accent cru', () => {
    for (const modo of ['real', 'demo'] as const) {
      sim.modo = modo;
      expect(html()).not.toMatch(/<span data-cor="accent">/);
    }
  });
});

describe('T-0176: login sem filial de cadastro (tela 13, spec filial-cadastro-venda §4)', () => {
  const AVISO = MENSAGEM_USUARIO_SEM_FILIAL;

  it('sem filial: o aviso aprovado vai na prop `aviso` da TelaLogin (Banner danger, no lugar do erro)', () => {
    sim.semFilial = { email: null };
    html();
    expect(sim.telaLogin.at(-1)!.aviso).toBe(AVISO);
  });

  it('o "Entrar" com 403 USUARIO_SEM_FILIAL não lança: a TelaLogin não troca o aviso por erro nem limpa a senha', async () => {
    const { ErroHttp } = await import('@macuxi/platform-sdk');
    sim.login = async () => {
      throw new ErroHttp(403, 'USUARIO_SEM_FILIAL', AVISO);
    };
    html();
    const entrar = sim.telaLogin.at(-1)!.onEntrar as (c: unknown) => Promise<void>;
    await expect(entrar({ email: 'carla@distnorte.com.br', senha: '12345678' })).resolves.toBeUndefined();
  });

  it('outro erro continua subindo para a TelaLogin mostrar', async () => {
    sim.login = async () => {
      throw new Error('Senha incorreta.');
    };
    html();
    const entrar = sim.telaLogin.at(-1)!.onEntrar as (c: unknown) => Promise<void>;
    await expect(entrar({ email: 'a@b.c', senha: 'x' })).rejects.toThrow('Senha incorreta.');
  });

  it('saiu da sessão pelo 403: o login volta com o e-mail de quem saiu', () => {
    sim.semFilial = { email: 'carla@distnorte.com.br' };
    html();
    const props = sim.telaLogin.at(-1)!;
    expect(props.emailInicial).toBe('carla@distnorte.com.br');
  });

  it('com filial, nenhum aviso', () => {
    html();
    expect(sim.telaLogin.at(-1)!.aviso).toBeNull();
  });
});
