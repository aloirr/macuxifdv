import { describe, expect, it, vi } from 'vitest';
import { ATRIBUTO_SINO, BALAO_SINO, dataDaNotificacao, ligarPainel, posicaoDoBalao, rotuloDoSino, temNaoLidas, TEXTOS_SINO, type DocumentoDoPainel, type ElementoDoPainel, type ItemNotificacao } from './notificacoes';
import { atingeContraste, CLASSES_VIDRO, fundoDoVidro, MARCA, PARES_DO_VIDRO, razaoTexto, sobrepor, VIDRO } from './cores';
import { BotaoSino, CLASSES_PAINEL_NOTIFICACOES, CLASSES_SETA_BALAO, CLASSES_VEU_BALAO, ConteudoPainelNotificacoes } from './sino';

// T-0217: sino de notificações do BKO (docs/design/componentes.md §5.7). Sem react-dom: os componentes sem hooks são chamados
// como função e a árvore é percorrida; o foco, o Esc e o clique fora são testados no `ligarPainel` com objetos falsos.
type No = { type: unknown; props: Record<string, unknown> & { children?: unknown; className?: string } };

/** Expande componentes-função (sem hooks) e devolve todos os nós de elemento. */
function nos(arvore: unknown, saida: No[] = []): No[] {
  if (Array.isArray(arvore)) {
    for (const f of arvore) nos(f, saida);
    return saida;
  }
  if (!arvore || typeof arvore !== 'object' || !('props' in arvore)) return saida;
  const n = arvore as No;
  if (typeof n.type === 'function') return nos((n.type as (p: unknown) => unknown)(n.props), saida);
  saida.push(n);
  nos(n.props.children, saida);
  return saida;
}

function textos(arvore: unknown): string {
  const partes: string[] = [];
  const andar = (x: unknown) => {
    if (typeof x === 'string' || typeof x === 'number') partes.push(String(x));
    else if (Array.isArray(x)) x.forEach(andar);
    else if (x && typeof x === 'object' && 'props' in x) {
      const n = x as No;
      if (typeof n.type === 'function') andar((n.type as (p: unknown) => unknown)(n.props));
      else andar(n.props.children);
    }
  };
  andar(arvore);
  return partes.join(' ');
}

const agora = new Date('2026-11-30T19:40:00Z'); // 15:40 em Manaus
const itens: ItemNotificacao[] = [
  { id: 'a', tipo: 'lancamento', titulo: 'Macuxi Campo 1.0.44 disponível', texto: 'Login só com e-mail.', link: '/apps', publicado_em: '2026-11-30T19:20:00Z', lida: false },
  { id: 'b', tipo: 'versao', titulo: 'Macuxi ERP 0.3.37 no ar', texto: '', link: null, publicado_em: '2026-11-30T18:05:00Z', lida: false },
  { id: 'c', tipo: 'aviso', titulo: 'Manutenção programada', texto: 'Terça, 02/12, das 22h às 23h.', link: null, publicado_em: '2026-11-29T21:40:00Z', lida: true },
];
const noop = () => {};
const conteudo = (extra: Partial<Parameters<typeof ConteudoPainelNotificacoes>[0]> = {}) =>
  ConteudoPainelNotificacoes({ itens, naoLidas: 2, aoAbrirItem: noop, aoMarcarTodas: noop, aoVerTodas: noop, idTitulo: 't', agora, ...extra });

describe('rótulo e ponto do sino', () => {
  it('aria-label traz a contagem', () => {
    expect(rotuloDoSino(2)).toBe('Notificações, 2 não lidas');
    expect(rotuloDoSino(1)).toBe('Notificações, 1 não lida');
    expect(rotuloDoSino(0)).toBe('Notificações');
    expect(rotuloDoSino(Number.NaN)).toBe('Notificações');
  });
  it('ponto só com não lidas', () => {
    expect(temNaoLidas(3)).toBe(true);
    expect(temNaoLidas(0)).toBe(false);
  });
});

describe('BotaoSino', () => {
  const botao = (naoLidas: number, aberto = false) => BotaoSino({ naoLidas, aberto, aoClicar: noop, idDoPainel: 'p' }) as unknown as No;
  it('48 × 48, raio 12, abre diálogo e diz se está aberto', () => {
    const b = botao(2, true);
    expect(b.type).toBe('button');
    expect(b.props['aria-label']).toBe('Notificações, 2 não lidas');
    expect(b.props['aria-haspopup']).toBe('dialog');
    expect(b.props['aria-expanded']).toBe(true);
    expect(b.props['aria-controls']).toBe('p');
    expect(ATRIBUTO_SINO in b.props).toBe(true);
    expect(String(b.props.className).split(/\s+/)).toEqual(expect.arrayContaining(['h-12', 'w-12', 'rounded-xl']));
    expect(botao(2, false).props['aria-expanded']).toBe(false);
  });
  it('ponto (sem número) só com não lidas', () => {
    const ponto = (n: number) => nos(botao(n)).filter((x) => 'data-ponto-sino' in x.props);
    expect(ponto(2)).toHaveLength(1);
    expect(ponto(2)[0]?.props.children).toBeUndefined();
    expect(String(ponto(2)[0]?.props.className).split(/\s+/)).toEqual(expect.arrayContaining(['h-3', 'w-3', 'border-2']));
    expect(ponto(0)).toHaveLength(0);
    expect(botao(0).props['aria-label']).toBe('Notificações');
  });
});

describe('ConteudoPainelNotificacoes', () => {
  it('não lida = ponto + título em negrito; lida sem ponto e sem negrito', () => {
    const todos = nos(conteudo());
    expect(todos.filter((x) => 'data-ponto-item' in x.props)).toHaveLength(2);
    const titulos = todos.filter((x) => String(x.props.className).includes('text-[15px] leading-snug'));
    expect(titulos.map((t) => String(t.props.className).includes('font-bold'))).toEqual([true, true, false]);
  });
  it('rodapé com "Ver todas" e "Marcar todas como lidas" juntos; sem abas', () => {
    const todos = nos(conteudo());
    const botoes = todos.filter((x) => x.type === 'button' && !('data-notificacao' in x.props)).map((b) => textos(b.props.children));
    expect(botoes).toEqual(['Ver todas', 'Marcar todas como lidas']);
    expect(todos.some((x) => x.props.role === 'tab' || x.props.role === 'tablist')).toBe(false);
  });
  it('rodapé (S5): "Ver todas" e "Marcar todas como lidas" lado a lado em toda largura, sem quebrar o texto', () => {
    const todos = nos(conteudo());
    const botoes = todos.filter((x) => x.type === 'button' && !('data-notificacao' in x.props));
    const [ver, marcar] = botoes.map((b) => String(b.props.className).split(/\s+/));
    expect(ver).toEqual(expect.arrayContaining(['shrink-0', 'whitespace-nowrap', 'px-3']));
    expect(marcar).toEqual(expect.arrayContaining(['flex-1', 'min-w-0', 'whitespace-nowrap', 'px-3']));
    for (const c of [ver, marcar]) expect(c).not.toContain('w-full');
    const rodape = todos.find((x) => 'data-rodape-sino' in x.props);
    const classes = String(rodape?.props.className).split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(['flex', 'flex-row', 'gap-2']));
    expect(classes).not.toContain('flex-col');
  });
  it('textos fixos vêm de TEXTOS_SINO', () => {
    expect(TEXTOS_SINO).toMatchObject({ titulo: 'Notificações', vazio: 'Nenhuma notificação.', verTodas: 'Ver todas', marcarTodas: 'Marcar todas como lidas' });
  });
  it('sem não lidas: só "Ver todas"', () => {
    const botoes = nos(conteudo({ naoLidas: 0 })).filter((x) => x.type === 'button' && !('data-notificacao' in x.props));
    expect(botoes.map((b) => textos(b.props.children))).toEqual(['Ver todas']);
  });
  it('vazio: texto curto e sem rodapé', () => {
    const arvore = conteudo({ itens: [], naoLidas: 0 });
    expect(textos(arvore)).toContain('Nenhuma notificação.');
    expect(nos(arvore).filter((x) => x.type === 'button')).toHaveLength(0);
  });
  it('erro: falha curta no lugar da lista, "Tentar de novo" e sem rodapé', () => {
    const tentar = vi.fn();
    const arvore = conteudo({ erro: 'Não foi possível carregar as notificações.', aoTentarDeNovo: tentar });
    const todos = nos(arvore);
    expect(textos(arvore)).toContain('Não foi possível carregar as notificações.');
    expect(todos.some((x) => x.props.role === 'alert')).toBe(true);
    expect(todos.some((x) => 'data-notificacao' in x.props)).toBe(false);
    const botoes = todos.filter((x) => x.type === 'button');
    expect(botoes.map((b) => textos(b.props.children))).toEqual(['Tentar de novo']);
    expect(String(botoes[0]?.props.className).split(/\s+/)).toContain('min-h-11');
    (botoes[0]?.props.onClick as () => void)();
    expect(tentar).toHaveBeenCalledOnce();
    expect(nos(conteudo({ erro: 'Falhou.', aoTentarDeNovo: tentar, carregando: true })).find((x) => x.type === 'button')?.props.disabled).toBe(true);
  });
  it('erro sem aoTentarDeNovo: só o texto; erro null ou vazio mostra a lista', () => {
    expect(nos(conteudo({ erro: 'Falhou.' })).filter((x) => x.type === 'button')).toHaveLength(0);
    for (const erro of [null, '']) expect(nos(conteudo({ erro })).some((x) => 'data-notificacao' in x.props)).toBe(true);
  });
  it('chip do tipo, data curta e nenhum emoji', () => {
    const t = textos(conteudo());
    for (const s of ['Lançamento', 'Nova versão', 'Aviso', 'hoje, 15:20', 'hoje, 14:05', 'ontem, 17:40']) expect(t).toContain(s);
    expect(t).not.toMatch(/\p{Extended_Pictographic}/u);
  });
  it('texto vazio não mostra a linha; texto cortado em 2 linhas com reticências', () => {
    const linhas = nos(conteudo()).filter((x) => 'data-texto-notificacao' in x.props);
    expect(linhas.map((x) => textos(x.props.children))).toEqual(['Login só com e-mail.', 'Terça, 02/12, das 22h às 23h.']);
    for (const l of linhas) expect(String(l.props.className).split(/\s+/)).toContain('line-clamp-2');
  });
  it('tocar no item chama aoAbrirItem com o item', () => {
    const aoAbrirItem = vi.fn();
    const linha = nos(conteudo({ aoAbrirItem })).find((x) => x.props['data-notificacao'] === 'b');
    (linha?.props.onClick as () => void)();
    expect(aoAbrirItem).toHaveBeenCalledWith(itens[1]);
  });
  it('balão ancorado abaixo do sino em toda largura (T-0222): 92vw e 70dvh no celular, 400 px a partir de 640 px; nenhuma folha', () => {
    const c = CLASSES_PAINEL_NOTIFICACOES.split(/\s+/);
    expect(c).toEqual(
      expect.arrayContaining(['fixed', 'inset-x-[4vw]', 'top-[var(--sino-topo,72px)]', 'max-h-[min(70dvh,calc(100dvh-var(--sino-topo,72px)-12px))]', 'rounded-[14px]', 'border']),
    );
    expect(c).toEqual(expect.arrayContaining(['sm:absolute', 'sm:right-0', 'sm:top-[calc(100%+8px)]', 'sm:w-[400px]']));
    for (const folha of ['bottom-0', 'inset-x-0', 'rounded-t-2xl', 'max-h-[80vh]']) expect(c).not.toContain(folha);
    expect(BALAO_SINO).toMatchObject({ margemVw: 4, alturaMaxDvh: 70, larguraDesktop: 400 });
    expect(CLASSES_SETA_BALAO.split(/\s+/)).toEqual(
      expect.arrayContaining(['fixed', 'top-[calc(var(--sino-topo,72px)-5px)]', 'rotate-45', 'sm:absolute', 'sm:top-[calc(100%+3px)]', 'sm:right-[18px]']),
    );
    expect(CLASSES_VEU_BALAO.split(/\s+/)).toEqual(expect.arrayContaining(['fixed', 'inset-0', 'sm:hidden']));
  });
  it('balão sem margem do rodapé do aparelho (safe-area) e alvos de 44 px', () => {
    const todos = nos(conteudo());
    expect(todos.some((x) => String(x.props.className).includes('safe-area'))).toBe(false);
    const botoes = todos.filter((x) => x.type === 'button' && !('data-notificacao' in x.props));
    for (const b of botoes) expect(String(b.props.className).split(/\s+/)).toContain('min-h-11');
    // linha do item: py-3 + ícone de 36 px = 60 px de alvo
    for (const l of todos.filter((x) => 'data-notificacao' in x.props)) expect(String(l.props.className).split(/\s+/)).toEqual(expect.arrayContaining(['w-full', 'py-3']));
  });
});

describe('vidro fosco do balão (T-0222, S5)', () => {
  it('caixa e seta no mesmo vidro: branco opaco sem backdrop-filter; com ele, branco a 80%, desfoque 16 e saturação 1,5', () => {
    expect(VIDRO).toMatchObject({ fundo: MARCA.branco, opacidade: 0.8, desfoque: 16, saturacao: 1.5, piorFundo: MARCA.grafite });
    for (const classes of [CLASSES_PAINEL_NOTIFICACOES, CLASSES_SETA_BALAO]) {
      const c = classes.split(/\s+/);
      expect(c).toEqual(
        expect.arrayContaining([
          'bg-surface',
          `supports-[backdrop-filter]:bg-surface/${VIDRO.opacidade * 100}`,
          `supports-[backdrop-filter]:backdrop-blur-[${VIDRO.desfoque}px]`,
          `supports-[backdrop-filter]:backdrop-saturate-${VIDRO.saturacao * 100}`,
          'border-line/70',
        ]),
      );
      // o vidro só existe dentro do @supports: nenhum fundo translúcido nem desfoque fora dele
      expect(c.filter((x) => /^(bg-surface\/|backdrop-)/.test(x))).toEqual([]);
      expect(c).not.toContain('border-line');
    }
    expect(CLASSES_SETA_BALAO).toContain('[clip-path:polygon(0_0,100%_0,0_100%)]');
    expect(CLASSES_PAINEL_NOTIFICACOES.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-[14px]', 'shadow-xl']));
  });
  it('"reduzir transparência" e "mais contraste" voltam ao branco opaco', () => {
    const c = CLASSES_VIDRO.caixa.split(/\s+/);
    expect(c).toEqual(expect.arrayContaining(['[@media(prefers-reduced-transparency:reduce)]:bg-surface!', 'contrast-more:bg-surface!', 'contrast-more:border-line!']));
    expect(CLASSES_VIDRO.seta).toBe(CLASSES_VIDRO.caixa);
  });
  it('linha sob o mouse: 5% de grafite por cima do vidro, nunca o Pérola opaco', () => {
    const linha = nos(conteudo()).find((x) => 'data-notificacao' in x.props);
    const c = String(linha?.props.className).split(/\s+/);
    expect(c).toContain('hover:bg-ink/5');
    expect(c).not.toContain('hover:bg-ground');
  });
  it('contraste no pior fundo (vidro sobre o grafite, #D0D2D4): texto ≥ 4,5:1 e ponto ≥ 3:1', () => {
    expect(fundoDoVidro()).toBe('#D0D2D4');
    expect(sobrepor(MARCA.grafite, 0.05, fundoDoVidro())).toBe('#C7C9CB');
    for (const par of PARES_DO_VIDRO) expect(atingeContraste(par), par.uso).toBe(true);
    expect(PARES_DO_VIDRO.map((p) => razaoTexto(p.fg, p.bg))).toEqual(['10,87:1', '5,01:1', '4,57:1', '8,42:1', '3,03:1']);
  });
});

describe('posicaoDoBalao (celular, T-0222)', () => {
  it('390 px: topo 8 px abaixo do sino e a seta no meio do sino (borda direita a 20 px)', () => {
    // sino de 48 px a 20 px da borda direita: left 322, centro 346; balão de 15,6 a 374,4
    expect(posicaoDoBalao({ left: 322, bottom: 64, width: 48 }, 390)).toEqual({ topo: 72, seta: 28 });
  });
  it('a seta fica presa a 20 px das pontas do balão', () => {
    expect(posicaoDoBalao({ left: 376, bottom: 60, width: 14 }, 390).seta).toBe(20);
    expect(posicaoDoBalao({ left: 0, bottom: 60, width: 10 }, 390).seta).toBe(Math.round(390 * 0.92 - 20));
  });
});

describe('dataDaNotificacao (fuso do tenant)', () => {
  it('hoje, ontem, dia do ano e outro ano', () => {
    expect(dataDaNotificacao('2026-11-30T19:20:00Z', agora)).toBe('hoje, 15:20');
    expect(dataDaNotificacao('2026-11-29T21:40:00Z', agora)).toBe('ontem, 17:40');
    expect(dataDaNotificacao('2026-11-28T13:10:00Z', agora)).toBe('28/11, 09:10');
    expect(dataDaNotificacao('2025-11-28T13:10:00Z', agora)).toBe('28/11/2025');
  });
  it('o dia é o do fuso, não o UTC', () => {
    // 01/12 02:00 UTC = 30/11 22:00 em Manaus
    expect(dataDaNotificacao('2026-12-01T02:00:00Z', new Date('2026-12-01T03:00:00Z'), 'America/Manaus')).toBe('hoje, 22:00');
    expect(dataDaNotificacao('2026-12-01T02:00:00Z', new Date('2026-12-01T03:00:00Z'), 'UTC')).toBe('hoje, 02:00');
  });
});

describe('ligarPainel: foco, Esc e clique fora', () => {
  function cenario() {
    const ouvintes: Record<string, (e: unknown) => void> = {};
    const el = (nome: string, dentro: unknown[] = []) => {
      const e: ElementoDoPainel & { nome: string } = {
        nome,
        focus: vi.fn(() => {
          doc.activeElement = e;
        }),
        contains: (o: unknown) => o === e || dentro.includes(o),
        querySelector: () => null,
        querySelectorAll: () => [],
      };
      return e;
    };
    const sino = Object.assign(el('sino'), { closest: (s: string) => (s === `[${ATRIBUTO_SINO}]` ? sino : null) });
    const item = el('item');
    const fora = { nome: 'fora', closest: () => null };
    const painel = el('painel', [item]);
    painel.querySelector = () => item;
    painel.querySelectorAll = () => [item];
    const doc: DocumentoDoPainel = {
      activeElement: null as unknown,
      querySelector: () => sino,
      addEventListener: (t: string, f: (e: Event) => void) => {
        ouvintes[t] = f as (e: unknown) => void;
      },
      removeEventListener: (t: string) => {
        delete ouvintes[t];
      },
    };
    doc.activeElement = sino;
    return { doc, painel, item, sino, fora, ouvintes };
  }

  it('o foco entra no primeiro botão do painel e volta ao sino ao fechar', () => {
    const c = cenario();
    const desligar = ligarPainel(c.doc, c.painel, noop);
    expect(c.item.focus).toHaveBeenCalled();
    desligar();
    expect(c.sino.focus).toHaveBeenCalled();
    expect(Object.keys(c.ouvintes)).toHaveLength(0);
  });
  it('Esc fecha', () => {
    const c = cenario();
    const aoFechar = vi.fn();
    ligarPainel(c.doc, c.painel, aoFechar);
    c.ouvintes.keydown?.({ key: 'Escape', shiftKey: false, preventDefault: noop });
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });
  it('clique fora fecha; clique no painel ou no sino não', () => {
    const c = cenario();
    const aoFechar = vi.fn();
    ligarPainel(c.doc, c.painel, aoFechar);
    c.ouvintes.mousedown?.({ target: c.item });
    c.ouvintes.mousedown?.({ target: c.sino });
    expect(aoFechar).not.toHaveBeenCalled();
    c.ouvintes.mousedown?.({ target: c.fora });
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });
  it('o Tab não sai do painel', () => {
    const c = cenario();
    ligarPainel(c.doc, c.painel, noop);
    c.doc.activeElement = c.item;
    const preventDefault = vi.fn();
    c.ouvintes.keydown?.({ key: 'Tab', shiftKey: false, preventDefault });
    expect(preventDefault).toHaveBeenCalled();
  });
});
