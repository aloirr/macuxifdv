import { describe, expect, it } from 'vitest';

import { CampoSenha } from './campo-senha';
import {
  BotaoCopiarSegredo,
  DialogoConfirmarSenha,
  destinoDaRecusa,
  estadoDoSegredo,
  MASCARA_SEGREDO,
  TEXTOS_SEGREDO,
  textoDaMascara,
  VistaCampoSegredo,
  type DialogoConfirmarSenhaProps,
  type VistaCampoSegredoProps,
} from './campo-segredo-copiavel';
import { Dialog } from './overlay';
import { Button, Notice } from './ui';

// sem react-dom: as partes sem hooks são chamadas como função e a árvore é percorrida (como no campo-senha.test.ts)
type No = { type: unknown; props: Record<string, unknown> & { children?: unknown } };

function nos(x: unknown): No[] {
  if (Array.isArray(x)) return x.flatMap(nos);
  if (!x || typeof x !== 'object' || !('props' in x)) return [];
  const n = x as No;
  return [n, ...[n.props.children, n.props.footer].flatMap(nos)];
}

function textos(a: No[]): string[] {
  return a.flatMap((n) => [n.props.children].flat().filter((c): c is string => typeof c === 'string'));
}

const vista = (p: Partial<VistaCampoSegredoProps> = {}) => nos(VistaCampoSegredo({ prefixo: 'mxc_1234', estado: 'copiavel', aoAbrir: () => {}, testId: 'integracao.api-chave', ...p }));
const porTestId = (a: No[], id: string) => a.find((n) => n.props['data-testid'] === id);

const dialogo = (p: Partial<DialogoConfirmarSenhaProps> = {}) =>
  DialogoConfirmarSenha({ aberto: true, idFormulario: 'f1', senha: '', visivel: false, aoMudar: () => {}, aoAlternar: () => {}, aoConfirmar: () => {}, aoFechar: () => {}, testId: 'chave.dialogo', ...p });
const botoesDo = (p: Partial<DialogoConfirmarSenhaProps>) => nos(dialogo(p)).filter((n) => n.type === Button);

describe('CampoSegredoCopiavel (T-0212, RN-INT-23, ADR 0080; docs/design/v1044-copiar-chave.md)', () => {
  it('estado: carregando, sem chave, só leitura (não é admin), copiável e não copiável', () => {
    expect(estadoDoSegredo({ prefixo: 'mxc_1234', copiavel: true, podeCopiar: true, carregando: true })).toBe('carregando');
    expect(estadoDoSegredo({ prefixo: null, copiavel: false, podeCopiar: true })).toBe('sem-chave');
    expect(estadoDoSegredo({ prefixo: 'mxc_1234', copiavel: true, podeCopiar: false })).toBe('so-leitura');
    expect(estadoDoSegredo({ prefixo: 'mxc_1234', copiavel: true, podeCopiar: true })).toBe('copiavel');
    expect(estadoDoSegredo({ prefixo: 'mxc_1234', copiavel: false, podeCopiar: true })).toBe('nao-copiavel');
  });

  it('mostra só o prefixo e a máscara de tamanho fixo; sem "Mostrar"', () => {
    const a = vista();
    const valor = porTestId(a, 'integracao.api-chave.valor')!;
    expect(textos(nos(valor.props.children))).toEqual([`mxc_1234${MASCARA_SEGREDO}`]);
    expect(textoDaMascara('mxc_1234')).toBe('mxc_1234••••••••');
    expect(textos(a).some((t) => /mostrar/i.test(t))).toBe(false);
  });

  it('copiável: botão "Copiar chave" (44 px abaixo de 640 px, 42 acima, como o kit) que abre a confirmação', () => {
    let abriu = 0;
    const b = porTestId(vista({ aoAbrir: () => (abriu += 1) }), 'integracao.api-chave.copiar')!;
    expect(b.type).toBe(Button);
    expect(b.props.children).toBe('Copiar chave');
    expect(String(b.props.className).split(/\s+/)).toEqual(['max-sm:h-11']);
    (b.props.onClick as () => void)();
    expect(abriu).toBe(1);
  });

  it('não copiável: sem botão e o texto da recusa 409 da API', () => {
    const a = vista({ estado: 'nao-copiavel' });
    expect(porTestId(a, 'integracao.api-chave.copiar')).toBeUndefined();
    expect(porTestId(a, 'integracao.api-chave.nao-copiavel')?.props.children).toBe(TEXTOS_SEGREDO.naoCopiavel);
  });

  it('só leitura e sem chave: sem botão e sem a frase de gerar', () => {
    for (const estado of ['so-leitura', 'sem-chave'] as const) {
      const a = vista({ estado, prefixo: estado === 'sem-chave' ? null : 'mxc_1234' });
      expect(porTestId(a, 'integracao.api-chave.copiar')).toBeUndefined();
      expect(porTestId(a, 'integracao.api-chave.nao-copiavel')).toBeUndefined();
    }
    expect(textos(vista({ estado: 'sem-chave', prefixo: null }))).toContain('Sem chave');
  });

  it('carregando: "Copiar chave" desabilitado', () => {
    expect(porTestId(vista({ estado: 'carregando' }), 'integracao.api-chave.copiar')?.props.disabled).toBe(true);
  });

  it('as ações (ex.: "Gerar nova chave") ficam à direita, depois do "Copiar chave"', () => {
    const gerar = { type: Button, props: { variant: 'danger', children: 'Gerar nova chave', 'data-testid': 'gerar' }, key: null };
    const ids = vista({ acoes: gerar as never })
      .map((n) => n.props['data-testid'])
      .filter(Boolean);
    expect(ids.indexOf('integracao.api-chave.copiar')).toBeGreaterThan(-1);
    expect(ids.indexOf('integracao.api-chave.copiar')).toBeLessThan(ids.indexOf('gerar'));
  });

  it('barra do rodapé: sem botão no campo; o BotaoCopiarSegredo principal só no estado copiável', () => {
    expect(porTestId(vista({ botaoNoCampo: false }), 'integracao.api-chave.copiar')).toBeUndefined();
    const b = BotaoCopiarSegredo({ estado: 'copiavel', aoAbrir: () => {}, testId: 'x', variante: 'primary' })!;
    expect([b.props.variant, b.props.children, b.props.disabled]).toEqual(['primary', 'Copiar chave', false]);
    for (const estado of ['nao-copiavel', 'so-leitura', 'sem-chave'] as const) expect(BotaoCopiarSegredo({ estado, aoAbrir: () => {}, testId: 'x' })).toBeNull();
  });

  it('diálogo: "Confirme sua senha", campo "Senha" e o rodapé [Copiar (principal) | Cancelar]', () => {
    const d = dialogo({ senha: 'x' });
    expect(d.type).toBe(Dialog);
    expect(d.props.title).toBe('Confirme sua senha');
    expect(nos(d).find((n) => n.type === CampoSenha)?.props.rotulo).toBe('Senha');
    const botoes = botoesDo({ senha: 'x' });
    expect(botoes.map((b) => b.props.children)).toEqual(['Copiar', 'Cancelar']);
    expect(botoes[0]!.props.variant).toBe('primary');
    expect(botoes[0]!.props.type).toBe('submit');
    expect(botoes[0]!.props.form).toBe('f1');
    expect(botoes[0]!.props.disabled).toBe(false);
  });

  it('diálogo: "Copiar" desabilitado com a senha vazia, enviando ("Copiando…") ou bloqueado', () => {
    expect(botoesDo({ senha: '' })[0]!.props.disabled).toBe(true);
    expect(botoesDo({ senha: 'x', enviando: true })[0]!.props.children).toBe('Copiando…');
    expect(botoesDo({ senha: 'x', travado: true })[0]!.props.disabled).toBe(true);
  });

  it('senha errada: erro no campo; bloqueio: aviso no diálogo e campo travado', () => {
    expect(destinoDaRecusa('senha_incorreta')).toEqual({ campo: 'Senha incorreta.', limpaSenha: true });
    expect(destinoDaRecusa('bloqueado')).toEqual({ aviso: TEXTOS_SEGREDO.bloqueado, trava: true, limpaSenha: true });
    expect(destinoDaRecusa('nao_copiavel')).toEqual({ fecha: TEXTOS_SEGREDO.naoCopiavel });
    expect(destinoDaRecusa('indisponivel')).toEqual({ aviso: TEXTOS_SEGREDO.indisponivel });
    const a = nos(dialogo({ aviso: TEXTOS_SEGREDO.bloqueado, travado: true, erro: 'Senha incorreta.' }));
    const campo = a.find((n) => n.type === CampoSenha)!;
    expect(campo.props.erro).toBe('Senha incorreta.');
    expect(campo.props.disabled).toBe(true);
    expect(a.find((n) => n.type === Notice)?.props.children).toBe(TEXTOS_SEGREDO.bloqueado);
  });

  it('Enter no campo envia só com senha e sem trava', () => {
    let vezes = 0;
    const enviar = (p: Partial<DialogoConfirmarSenhaProps>) => {
      const form = nos(dialogo({ aoConfirmar: () => (vezes += 1), ...p })).find((n) => n.type === 'form')!;
      (form.props.onSubmit as (e: unknown) => void)({ preventDefault: () => {} });
    };
    enviar({ senha: 'x' });
    enviar({ senha: '' });
    enviar({ senha: 'x', travado: true });
    expect(vezes).toBe(1);
  });

  it('nenhum texto leva prefixo, valor ou explicação do que o sistema faz', () => {
    for (const t of Object.values(TEXTOS_SEGREDO)) expect(t).not.toMatch(/mxc_|auditoria|criptograf|guardad/i);
    expect(TEXTOS_SEGREDO.copiada).toBe('Chave copiada.');
  });

  it('RD-3829: recusas iguais, letra a letra, às mensagens da API (modules/integracao/domain; o engenheiro-apps confere com as constantes)', () => {
    // 422 MSG_SENHA_INCORRETA, 429 MSG_MUITAS_TENTATIVAS, 503 MSG_COPIA_INDISPONIVEL, 409 MSG_CHAVE_NAO_COPIAVEL
    expect(TEXTOS_SEGREDO.senhaIncorreta).toBe('Senha incorreta.');
    expect(TEXTOS_SEGREDO.bloqueado).toBe('Muitas tentativas. Tente de novo em alguns minutos.');
    expect(TEXTOS_SEGREDO.indisponivel).toBe('Não deu para copiar a chave agora. Tente de novo em instantes ou avise o suporte do Macuxi.');
    expect(TEXTOS_SEGREDO.naoCopiavel).toBe('Esta chave não pode ser copiada. Gere uma vez para poder copiar depois.');
  });
});
