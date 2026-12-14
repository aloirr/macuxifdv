import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TEXTOS_CRIE_SENHA, TEXTOS_TROCAR_SENHA } from '../../contracts';
import { trocarSenhaPeloApp } from '../lib/senha';
import { trocarMinhaSenha } from '../lib/trocar-senha';
import { TelaCrieSuaSenha } from './tela-crie-sua-senha';
import { TelaEsqueciSenha } from './tela-esqueci-senha';
import { TelaLogin } from './tela-login';
import { FolhaTrocarSenha, TelaTrocarSenha } from './tela-trocar-senha';

type Bloco = { children?: ReactNode; testID?: string; style?: { maxWidth?: number; alignSelf?: string }; onPress?: () => void };
type Campo = { obrigatorio?: boolean; testID: string; valor: string; autoFocus?: boolean; erro?: string | boolean; submitBehavior?: string };
type Acao = { testID: string; rotulo: string; aoAcionar: () => void };
const toques = vi.hoisted(() => new Map<string, () => void>());
const janela = vi.hoisted(() => ({ width: 320, fontScale: 1 }));
const botoes = vi.hoisted(() => new Map<string, { quebrarLinha?: boolean; style?: object }>());
const fecharTeclado = vi.hoisted(() => vi.fn());

beforeEach(() => {
  toques.clear();
  botoes.clear();
  janela.width = 320;
  janela.fontScale = 1;
  fecharTeclado.mockClear();
});

vi.mock('react-native', () => {
  const bloco = ({ children, testID, style, onPress }: Bloco) => {
    if (testID && onPress) toques.set(testID, onPress);
    return createElement('div', {
      'data-id': testID, 'data-largura': style?.maxWidth, 'data-alinhamento': style?.alignSelf,
    }, children);
  };
  return { useWindowDimensions: () => janela, View: bloco, Text: bloco, Pressable: bloco, Keyboard: { dismiss: fecharTeclado }, StyleSheet: { create: (s: object) => s } };
});

vi.mock('@macuxi/ui/mobile', () => {
  const botao = ({ testID, rotulo, label, onPress, quebrarLinha, style }: Bloco & { rotulo?: string; label?: string; quebrarLinha?: boolean }) => {
    if (testID) botoes.set(testID, { quebrarLinha, style });
    if (testID && onPress) toques.set(testID, onPress);
    return createElement('button', { id: testID }, rotulo ?? label);
  };
  const campo = ({ testID, obrigatorio, valor, autoFocus, erro, submitBehavior }: Campo) => createElement('input', {
    id: testID, required: obrigatorio, defaultValue: valor, autoFocus, 'aria-invalid': Boolean(erro), 'data-envio': submitBehavior,
  });
  return {
    Screen: ({ children, compacta, adaptarAltura, contentStyle, rodape, cabecalho, rolagemExterna }: Bloco & {
      compacta?: boolean; adaptarAltura?: boolean; contentStyle?: Bloco['style']; rodape?: ReactNode; cabecalho?: { titulo: string }; rolagemExterna?: boolean;
    }) => createElement('section', { 'data-compacta': compacta, 'data-adaptar': adaptarAltura, 'data-rolagem-externa': rolagemExterna },
      cabecalho?.titulo,
      createElement('main', { 'data-largura': contentStyle?.maxWidth, 'data-alinhamento': contentStyle?.alignSelf }, children),
      createElement('footer', null, rodape)),
    Button: botao,
    Botao: botao,
    Folha: ({ children, rodapeFixo }: Bloco & { rodapeFixo: ReactNode }) => createElement('article', null, children, rodapeFixo),
    CAMPO_SENHA_NOVA: 'Senha nova',
    CAMPO_REPITA_A_SENHA: 'Repita a senha',
    RegrasDaSenha: ({ testID, resumo }: Bloco & { resumo?: string }) => createElement('p', { id: testID }, resumo),
    CampoTexto: campo, CampoSenha: campo, Icon: () => null,
    RotuloCampo: ({ children }: Bloco) => children, Banner: ({ children }: Bloco) => children,
    BarraDeAcoes: ({ acoes }: { acoes: Acao[] }) =>
      acoes.map((a) => {
        toques.set(a.testID, a.aoAcionar);
        return createElement('button', { key: a.testID, id: a.testID }, a.rotulo);
      }),
    BARRA_DE_ACOES: { respiro: { lados: 20, entre: 12 }, alturaNoCelular: 52 },
    colors: {}, type: {}, fonte: {}, radius: {},
  };
});

describe('RN-CORE-32 e 34 · criação e troca de senha compartilhadas pelo Campo e Gestão', () => {
  // A variante só chega ao Core na chamada do shell, depois da validação dos campos.
  it.each(['campo', 'gestao'] as const)('%s preserva a variante na criação e na troca, sem enviar a repetição', async (app) => {
    const email = 'teste@example.invalid';
    const senhas = { senha_atual: 'Inicial#123', senha_nova: 'Segunda#456' };
    const semRede = new Error('Sem rede');
    const post = vi.fn().mockRejectedValue(semRede);
    await expect(trocarSenhaPeloApp(post, { email, ...senhas }, app)).rejects.toBe(semRede);
    await expect(trocarMinhaSenha(post, { email }, senhas, app)).rejects.toBe(semRede);
    expect(post).toHaveBeenCalledTimes(2);
    for (const [, corpo] of post.mock.calls) expect(corpo).toEqual({ email, ...senhas, app });
  });

  it.each([
    ['primeiro_acesso', TEXTOS_CRIE_SENHA.primeiroAcesso],
    ['senha_temporaria', TEXTOS_CRIE_SENHA.senhaTemporaria],
  ] as const)('indica os dois campos antes de salvar e preserva a orientação de %s', (motivo, instrucao) => {
    const onSalvar = vi.fn();
    const html = renderToStaticMarkup(createElement(TelaCrieSuaSenha, {
      email: 'teste@example.invalid', motivo, onSalvar, onVoltar: vi.fn(), rolagemExterna: true,
    }));
    expect(html).toContain(instrucao);
    expect(html).toContain('data-rolagem-externa="true"');
    expect(html).toMatch(/id="crie-senha.nova"[^>]*required=""/);
    expect(html).toMatch(/id="crie-senha.repita"[^>]*required=""/);
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).toMatch(/id="crie-senha.regras">[^<]+/);
    toques.get('crie-senha.salvar')!();
    expect(onSalvar).not.toHaveBeenCalled();
  });

  it('Trocar senha usa a mesma coluna da recuperação e mantém a ação logo após os campos', () => {
    const html = renderToStaticMarkup(createElement(TelaTrocarSenha, {
      online: true, trocar: vi.fn(), aoConcluir: vi.fn(), aoEsqueci: vi.fn(),
    }));
    conferirColuna(html);
    expect(html).toContain('data-adaptar="true"');
    expect(html).toMatch(/<main[^>]*>.*trocar-senha\.repita.*<\/main><footer>.*trocar-senha\.salvar.*<\/footer>/);
    expect(html.match(/id="trocar-senha\.salvar"/g)).toHaveLength(1);
    expect(html).toMatch(/id="trocar-senha\.atual"[^>]*autofocus/i);
  });

  it.each([
    [320, 1, 136], [320, 1.5, 188], [320, 2, 240], [260, 2.5, 220], [768, 1.25, 162],
  ])('a folha acomoda as duas ações com %i dp e fonte %f', (width, fontScale, minWidth) => {
    Object.assign(janela, { width, fontScale });
    const onFechar = vi.fn();
    const trocar = vi.fn();
    const html = renderToStaticMarkup(createElement(FolhaTrocarSenha, {
      visivel: true, online: true, trocar, aoConcluir: vi.fn(), aoEsqueci: vi.fn(), onFechar,
    }));
    expect(html).toMatch(/trocar-senha\.salvar.*trocar-senha\.cancelar/);
    for (const id of ['trocar-senha.salvar', 'trocar-senha.cancelar']) {
      expect(botoes.get(id)).toMatchObject({ quebrarLinha: true, style: { flexBasis: '40%', flexGrow: 1, minWidth } });
    }
    toques.get('trocar-senha.cancelar')!();
    expect(onFechar).toHaveBeenCalledOnce();
    expect(trocar).not.toHaveBeenCalled();
  });

  it.each(['tela', 'folha'])('indica os três campos da %s, mantém as regras e bloqueia a troca vazia', (modo) => {
    const props = { online: false, trocar: vi.fn(), aoConcluir: vi.fn(), aoEsqueci: vi.fn() };
    const html = renderToStaticMarkup(modo === 'tela'
      ? createElement(TelaTrocarSenha, props)
      : createElement(FolhaTrocarSenha, { ...props, visivel: true, onFechar: vi.fn() }));
    expect(html).toContain(TEXTOS_TROCAR_SENHA.semInternet);
    expect(html).toMatch(/id="trocar-senha.atual"[^>]*required=""/);
    expect(html).toMatch(/id="trocar-senha.nova"[^>]*required=""/);
    expect(html).toMatch(/id="trocar-senha.repita"[^>]*required=""/);
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).toMatch(/id="trocar-senha.regras">[^<]+/);
    toques.get('trocar-senha.salvar')!();
    expect(props.trocar).not.toHaveBeenCalled();
  });
});

function conferirColuna(html: string) {
  expect(html).toContain('data-compacta="true"');
  expect(html).toContain('<main data-largura="480" data-alinhamento="center">');
  expect(html).toContain('<footer><div data-largura="480" data-alinhamento="center">');
}

describe('RF-CORE-01 e RN-CORE-34 · entrada comum do Campo e do Gestão', () => {
  it('abre com os dois campos obrigatórios, sem erros e com as ações depois da rolagem', () => {
    const html = renderToStaticMarkup(createElement(TelaLogin, { onEntrar: vi.fn(), onEsqueci: vi.fn(), rolagemExterna: true }));
    conferirColuna(html);
    expect(html).toContain('data-rolagem-externa="true"');
    expect(html).toMatch(/id="login.email"[^>]*required=""/);
    expect(html).toMatch(/id="login.senha"[^>]*required=""/);
    expect(html.match(/data-envio="submit"/g)).toHaveLength(2);
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).toMatch(/<footer>.*login\.entrar.*login\.esqueci.*<\/footer>/);
  });

  it.each(['', 'teste@example.invalid'])('recuperação mantém o e-mail e só dá foco ao campo vazio (%s)', (email) => {
    const html = renderToStaticMarkup(createElement(TelaEsqueciSenha, { inicial: { email }, onPedir: vi.fn(), onVoltar: vi.fn(), rolagemExterna: true }));
    conferirColuna(html);
    expect(html).toContain('data-rolagem-externa="true"');
    expect(html).toMatch(/id="esqueci.email"[^>]*required=""/);
    expect(html).toContain('data-envio="submit"');
    expect(html).toContain(`value="${email}"`);
    expect(/autofocus/i.test(html)).toBe(!email);
    expect(html).toMatch(/<footer>.*esqueci\.enviar.*esqueci\.voltar-login.*<\/footer>/);
  });

  it('leva só o e-mail à recuperação e fecha o teclado ao voltar sem pedir instruções', () => {
    const email = 'teste@example.invalid';
    const onEsqueci = vi.fn();
    const onVoltar = vi.fn();
    const onPedir = vi.fn();
    const html = renderToStaticMarkup(createElement(TelaLogin, {
      emailInicial: email, aviso: 'Entre de novo.', onEntrar: vi.fn(), onEsqueci,
    }));
    expect(html).toMatch(/login\.senha.*Entre de novo\..*login\.entrar/);
    toques.get('login.esqueci')!();
    expect(onEsqueci).toHaveBeenCalledWith({ email });
    renderToStaticMarkup(createElement(TelaEsqueciSenha, { inicial: { email }, onPedir, onVoltar }));
    toques.get('esqueci.voltar-login')!();
    expect(fecharTeclado).toHaveBeenCalledOnce();
    expect(onVoltar).toHaveBeenCalledWith({ email });
    expect(onPedir).not.toHaveBeenCalled();
  });

  it('mantém o teclado na tentativa vazia e o dispensa ao enviar com e-mail válido', () => {
    const onPedir = vi.fn().mockResolvedValue(undefined);
    renderToStaticMarkup(createElement(TelaEsqueciSenha, { onPedir }));
    toques.get('esqueci.enviar')!();
    expect(onPedir).not.toHaveBeenCalled();
    expect(fecharTeclado).not.toHaveBeenCalled();
    const email = 'teste@example.invalid';
    renderToStaticMarkup(createElement(TelaEsqueciSenha, { inicial: { email }, onPedir }));
    toques.get('esqueci.enviar')!();
    expect(fecharTeclado).toHaveBeenCalledOnce();
    expect(onPedir).toHaveBeenCalledWith({ email });
  });

  it('dentro do app preserva o e-mail da sessão e dispensa a ação de voltar ao login', () => {
    const html = renderToStaticMarkup(createElement(TelaEsqueciSenha, {
      dentroDoApp: { email: 'teste@example.invalid' }, onPedir: vi.fn(), onVoltar: vi.fn(),
    }));
    conferirColuna(html);
    expect(html).toContain('teste@example.invalid');
    expect(html).not.toContain('data-rolagem-externa="true"');
    expect(html).toContain('data-adaptar="true"');
    expect(html).not.toContain('<input');
    expect(html).not.toContain('esqueci.voltar-login');
    expect(html).toContain('esqueci.enviar');
  });
});
