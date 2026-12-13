import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { acaoAoFechar, ALTURA_TOPO_JANELA_PX, CLASSE_VEU_JANELA, focoInicialDaJanela, larguraDaJanela, SELETORES_DO_FOCO_DA_JANELA, textoDeSalvo } from './janela-cadastro';
import { CabecalhoDoDialog, classesDoDialog, ConfirmarPerigo, JanelaCadastro, type CaixaDoFoco } from './overlay';

const lista = (c: string) => c.split(/\s+/);

// T-0213 (manual da marca §4.2 e §4.3; componentes.md §5.7): janela de cadastro do BKO.
describe('JanelaCadastro: tamanho', () => {
  it('média = 640 px; grande = 960 px', () => {
    expect(lista(classesDoDialog(larguraDaJanela('media')))).toContain('sm:max-w-[640px]');
    expect(lista(classesDoDialog(larguraDaJanela('grande')))).toContain('sm:max-w-[960px]');
  });
  it('até 640 px: tela cheia abaixo do topo de 64 px (h-16), sem cantos nem sombra; a partir de 641 px: cartão com a sombra do Dialog', () => {
    for (const t of ['media', 'grande'] as const) {
      const c = lista(classesDoDialog(larguraDaJanela(t)));
      expect(c).toEqual(expect.arrayContaining(['h-dvh', 'max-h-full', 'w-full', 'rounded-none', 'shadow-none', 'min-[641px]:h-auto', 'min-[641px]:max-h-[calc(100dvh-64px-4rem)]', 'min-[641px]:rounded-2xl', 'min-[641px]:shadow-xl']));
      expect(c).not.toContain('rounded-t-2xl');
    }
  });
  it('a janela não pega a largura das outras', () => {
    const c = lista(classesDoDialog('janela-media'));
    for (const outra of ['sm:max-w-[460px]', 'sm:max-w-[960px]']) expect(c).not.toContain(outra);
  });
});

describe('JanelaCadastro: fechar', () => {
  it('sem alteração, X, Esc e Cancelar fecham; com alteração, perguntam', () => {
    expect(acaoAoFechar(false)).toBe('fechar');
    expect(acaoAoFechar(true)).toBe('confirmar');
  });
  it('aviso de salvo com o registro e a concordância', () => {
    expect(textoDeSalvo('Transportadora', 'f')).toBe('Transportadora salva');
    expect(textoDeSalvo('Cliente', 'm')).toBe('Cliente salvo');
  });
});

describe('JanelaCadastro: foco inicial', () => {
  type Falso = CaixaDoFoco & { nome: string };
  const el = (nome: string): Falso => ({ nome, querySelector: () => null });
  const caixa = (achados: Partial<Record<(typeof SELETORES_DO_FOCO_DA_JANELA)[number], Falso>>): Falso => ({
    nome: 'janela',
    querySelector: (s: string) => achados[s as (typeof SELETORES_DO_FOCO_DA_JANELA)[number]] ?? null,
  });
  const [daAba, doCorpo, x] = SELETORES_DO_FOCO_DA_JANELA;
  it('primeiro campo da aba ativa', () => {
    expect(focoInicialDaJanela(caixa({ [daAba]: el('aba'), [doCorpo]: el('corpo'), [x]: el('x') })).nome).toBe('aba');
  });
  it('sem abas, primeiro campo do corpo', () => {
    expect(focoInicialDaJanela(caixa({ [doCorpo]: el('corpo'), [x]: el('x') })).nome).toBe('corpo');
  });
  it('sem campo, o X; sem nada, a própria janela', () => {
    expect(focoInicialDaJanela(caixa({ [x]: el('x') })).nome).toBe('x');
    expect(focoInicialDaJanela(caixa({})).nome).toBe('janela');
  });
  it('a aba ativa é a que não está escondida', () => expect(daAba).toContain('[role="tabpanel"]:not([hidden])'));
});

// Árvore do cabeçalho (sem react-dom: chamado como função).
type No = { type: unknown; props: Record<string, unknown> & { className?: string; children?: unknown } };
const filhos = (no: No) => (Array.isArray(no.props.children) ? (no.props.children as unknown[]) : [no.props.children]);

describe('CabecalhoDoDialog com o X', () => {
  const fechar = () => undefined;
  it('sem `fechar`, igual a antes (só o h2)', () => {
    const no = CabecalhoDoDialog({ id: 't', title: 'T', rola: false }) as unknown as No;
    expect(no.type).toBe('h2');
  });
  it('com `fechar`: título à esquerda e o X de 40 px (44 px abaixo de 640 px) à direita, com nome', () => {
    const no = CabecalhoDoDialog({ id: 't', title: 'Editar transportadora', subtitle: 'CNPJ 12.345.678/0001-90', rola: false, fechar: { aoFechar: fechar } }) as unknown as No;
    const [titulo, botao] = filhos(no) as No[];
    expect(String(no.props.className)).toContain('justify-between');
    expect((filhos(titulo as No)[0] as No).type).toBe('h2');
    expect(botao?.type).toBe('button');
    expect(botao?.props['aria-label']).toBe('Fechar');
    expect(botao?.props.onClick).toBe(fechar);
    expect(botao?.props['data-fechar']).toBe(true);
    expect(lista(String(botao?.props.className))).toEqual(expect.arrayContaining(['h-10', 'w-10', 'border-field', 'max-sm:h-11', 'max-sm:w-11']));
  });
  it('janela: branco no computador; Azul noite abaixo de 640 px, botão ← Voltar de 44 px, título branco e borda em #C9CED5', () => {
    const no = CabecalhoDoDialog({ id: 't', title: 'T', subtitle: 'S', rola: false, variante: 'janela', fechar: { aoFechar: fechar } }) as unknown as No;
    const c = lista(String(no.props.className));
    expect(c).toEqual(expect.arrayContaining(['bg-surface', 'max-[641px]:bg-faixa', 'max-[641px]:text-white']));
    const [voltar, titulo, botao] = filhos(no) as No[];
    const sub = filhos(titulo as No)[1] as No;
    expect(voltar?.props['data-fechar-voltar']).toBe(true);
    expect(lista(String(voltar?.props.className))).toEqual(expect.arrayContaining(['border-faixa-texto', 'text-white', 'max-[641px]:inline-flex', 'max-[641px]:min-h-[44px]', 'focus-visible:outline-accent-light']));
    expect(lista(String(sub.props.className))).toContain('max-[641px]:text-faixa-texto');
    expect(lista(String(botao?.props.className))).toContain('max-[641px]:hidden');
  });
  it('gaveta: divisa e fundo branco sempre, X "Fechar painel" (o Drawer usa o mesmo cabeçalho)', () => {
    const no = CabecalhoDoDialog({ id: 't', title: 'T', rola: false, variante: 'gaveta', fechar: { aoFechar: fechar, rotulo: 'Fechar painel' } }) as unknown as No;
    expect(lista(String(no.props.className))).toEqual(expect.arrayContaining(['border-b', 'border-line', 'bg-surface']));
    const [, botao] = filhos(no) as No[];
    expect(botao?.props['aria-label']).toBe('Fechar painel');
  });
});

describe('ConfirmarPerigo (Descartar e ConfirmarExclusao)', () => {
  it('a ação (perigo) e o Cancelar, os dois com 44 px abaixo de 640 px', () => {
    const no = ConfirmarPerigo({ open: true, titulo: 'T', rotulo: 'Descartar', aoConfirmar: () => undefined, onClose: () => undefined, testIds: { confirmar: 'c', cancelar: 'x' } }) as unknown as No;
    const [acao, cancelar] = filhos(no.props.footer as No) as No[];
    expect(acao?.props.variant).toBe('danger');
    expect(cancelar?.props.variant).toBeUndefined();
    for (const b of [acao, cancelar]) expect(lista(String(b?.props.className))).toContain('max-sm:h-11');
  });
});

// ACH-3B-05 e UX-3C-03 (Regra Fixa #8 e #9): véu abaixo do topo fixo do FDV (`CabecalhoBko`, `h-16` = 64 px) e rodapé à esquerda em <= 640 px.
describe('JanelaCadastro: posicionamento abaixo do topo de 64 px (h-16) e rodapé em <= 640 px (ACH-3B-05, UX-3C-03)', () => {
  it('CLASSE_VEU_JANELA inicia em top-16 (64 px do CabecalhoBko), jamais usa inset-0 nem top-[52px] e aplica véu escuro apenas a partir de 641 px', () => {
    expect(ALTURA_TOPO_JANELA_PX).toBe(64);
    const c = lista(CLASSE_VEU_JANELA);
    expect(c).toEqual(
      expect.arrayContaining([
        'fixed',
        'inset-x-0',
        'top-16',
        'bottom-0',
        'bg-surface',
        'min-[641px]:items-center',
        'min-[641px]:bg-ink/45',
        'min-[641px]:p-8',
      ]),
    );
    expect(c).not.toContain('inset-0');
    expect(c).not.toContain('top-[52px]');
    expect(c).not.toContain('bg-ink/45');
  });

  it('renderiza JanelaCadastro com top-16 (jamais inset-0 cobrindo o topo) preservando o CabecalhoBko de 64 px em média e grande', () => {
    for (const tamanho of ['media', 'grande'] as const) {
      const html = renderToStaticMarkup(
        createElement(JanelaCadastro, {
          open: true,
          titulo: 'Novo cliente',
          subtitulo: 'Cadastro comercial',
          tamanho,
          aoSalvar: () => undefined,
          onClose: () => undefined,
          testId: 'cliente.janela',
          children: createElement('input', { name: 'nome' }),
        }),
      );

      // O véu da janela começa abaixo dos 64 px (h-16) do CabecalhoBko (tanto em <= 640 px quanto no desktop >= 641 px)
      const veuMatch = html.match(/<div data-veu-janela="" class="([^"]+)"/);
      expect(veuMatch).not.toBeNull();
      const classesVeu = lista(veuMatch![1]!);
      expect(classesVeu).toEqual(expect.arrayContaining(['fixed', 'inset-x-0', 'top-16', 'bottom-0', 'bg-surface', 'min-[641px]:bg-ink/45']));
      expect(classesVeu).not.toContain('inset-0');
      expect(classesVeu).not.toContain('top-[52px]');

      // Caixa dialog respeita a altura abaixo do topo de 64 px e cabeçalho mantém Azul noite + ← Voltar (44 px) em <= 640 px
      expect(html).toContain('role="dialog"');
      expect(html).toContain('max-h-full');
      expect(html).toContain('min-[641px]:max-h-[calc(100dvh-64px-4rem)]');
      expect(html).toContain('data-fechar-voltar="true"');
      expect(html).toContain('← Voltar');
      expect(html).toContain('max-[641px]:bg-faixa');
      expect(html).toContain('max-[641px]:min-h-[44px]');
    }
  });

  it('UX-3C-03: rodapé mantém Salvar e Cancelar juntos à esquerda em <= 640 px (44 px de altura, sem flex-1 nem w-full 50/50)', () => {
    const html = renderToStaticMarkup(
      createElement(JanelaCadastro, {
        open: true,
        titulo: 'Editar cliente',
        tamanho: 'media',
        aoSalvar: () => undefined,
        onClose: () => undefined,
        testId: 'cliente.janela',
        children: createElement('input', { name: 'nome' }),
      }),
    );

    const rodape = html.slice(html.indexOf('data-rodape'));
    expect(rodape).toContain('justify-start');
    expect(rodape).toContain('data-testid="cliente.janela.salvar"');
    expect(rodape).toContain('data-testid="cliente.janela.cancelar"');
    expect(rodape.indexOf('cliente.janela.salvar')).toBeLessThan(rodape.indexOf('cliente.janela.cancelar'));
    expect(rodape).toContain('max-[641px]:h-11');
    expect(rodape).not.toContain('max-[641px]:flex-1');
    expect(rodape).not.toContain('max-[641px]:w-full');
  });

  it('quando open=false não renderiza nada', () => {
    const html = renderToStaticMarkup(
      createElement(JanelaCadastro, {
        open: false,
        titulo: 'Novo cliente',
        tamanho: 'media',
        aoSalvar: () => undefined,
        onClose: () => undefined,
        children: createElement('input', { name: 'nome' }),
      }),
    );
    expect(html).toBe('');
  });
});
