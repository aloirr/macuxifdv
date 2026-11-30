/** T-0211 (ADR 0079): AvisoDeSessao do web (docs/design/v1044-sessao-inatividade.md). Sem react-dom: chamado como função. */
import { describe, expect, it, vi } from 'vitest';

import { AvisoDeSessao, IDS_AVISO_DE_SESSAO } from './aviso-de-sessao';

type No = { type: unknown; props: Record<string, unknown> & { className?: string; children?: unknown } };
const filhos = (n: No): No[] => {
  const c = n.props.children;
  return (Array.isArray(c) ? c : [c]).filter((x): x is No => Boolean(x) && typeof x === 'object');
};
/** Acha o primeiro nó com o `data-testid`. */
function achar(n: No, id: string): No | null {
  if (n.props?.['data-testid'] === id) return n;
  for (const f of filhos(n)) {
    const r = achar(f, id);
    if (r) return r;
  }
  return null;
}

/** Texto que aparece na tela: junta as folhas de texto do nó, na ordem. */
function textoDe(n: unknown): string {
  if (n == null || typeof n === 'boolean') return '';
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  if (Array.isArray(n)) return n.map(textoDe).join('');
  return textoDe((n as No).props?.children);
}

const montar = (motivo: 'inatividade' | 'teto', extra: Partial<Parameters<typeof AvisoDeSessao>[0]> = {}) => {
  const aoContinuar = vi.fn();
  const aoFechar = vi.fn();
  const veu = AvisoDeSessao({ aviso: { motivo, continuar: motivo === 'inatividade', restanteMs: 119_000 }, aoContinuar, aoFechar, ...extra }) as unknown as No;
  const caixa = filhos(veu)[0] as No;
  return { veu, caixa, aoContinuar, aoFechar };
};

describe('AvisoDeSessao (web)', () => {
  it('diálogo de alerta modal, com título e a leitura por extenso', () => {
    const { veu, caixa } = montar('inatividade');
    expect(String(veu.props.className)).not.toContain('onMouseDown');
    expect(veu.props.onMouseDown).toBeUndefined();
    expect(caixa.props.role).toBe('alertdialog');
    expect(caixa.props['aria-modal']).toBe('true');
    expect(caixa.props['aria-labelledby']).toBe(IDS_AVISO_DE_SESSAO.titulo);
    expect(caixa.props['aria-describedby']).toBe(IDS_AVISO_DE_SESSAO.leitura);
  });

  it('inatividade: relógio em destaque e "Continuar" com o foco, à esquerda', () => {
    const { caixa, aoContinuar } = montar('inatividade');
    expect(achar(caixa, 'aviso-sessao.relogio')?.props.children).toBe('1:59');
    // MC-2101 (manual §5.2): a contagem é ênfase, 600; o 700 fica com o título
    expect(String(achar(caixa, 'aviso-sessao.relogio')?.props.className).split(/\s+/)).toEqual(expect.arrayContaining(['font-semibold', 'tabular-nums']));
    const b = achar(caixa, 'aviso-sessao.continuar') as No;
    expect(b.props.children).toBe('Continuar');
    expect(b.props.autoFocus).toBe(true);
    expect(b.props.variant).toBe('primary');
    expect(String(b.props.className).split(/\s+/)).toEqual(expect.arrayContaining(['w-full', 'max-sm:h-11', 'sm:w-auto', 'sm:min-w-[160px]']));
    (b.props.onClick as () => void)();
    expect(aoContinuar).toHaveBeenCalledTimes(1);
  });

  it('teto: "Entendi" fecha; não há "Continuar"', () => {
    const { caixa, aoFechar, aoContinuar } = montar('teto');
    expect(achar(caixa, 'aviso-sessao.continuar')).toBeNull();
    const b = achar(caixa, 'aviso-sessao.fechar') as No;
    expect(b.props.children).toBe('Entendi');
    (b.props.onClick as () => void)();
    expect(aoFechar).toHaveBeenCalledTimes(1);
    expect(aoContinuar).not.toHaveBeenCalled();
  });

  it('Esc faz o mesmo que o botão; Tab não sai do diálogo', () => {
    const { caixa, aoContinuar } = montar('inatividade');
    const tecla = (key: string) => {
      const e = { key, preventDefault: vi.fn() };
      (caixa.props.onKeyDown as (e: unknown) => void)(e);
      return e.preventDefault;
    };
    expect(tecla('Tab')).toHaveBeenCalled();
    tecla('Escape');
    expect(aoContinuar).toHaveBeenCalledTimes(1);
  });

  it('continuando: botão desabilitado com "Continuando…" e Esc não repete', () => {
    const { caixa, aoContinuar } = montar('inatividade', { continuando: true });
    const b = achar(caixa, 'aviso-sessao.continuar') as No;
    expect(b.props.disabled).toBe(true);
    expect(b.props.children).toBe('Continuando…');
    (caixa.props.onKeyDown as (e: unknown) => void)({ key: 'Escape', preventDefault: vi.fn() });
    expect(aoContinuar).not.toHaveBeenCalled();
  });

  it('texto na tela completo, com o relógio uma vez só (inatividade e teto)', () => {
    expect(textoDe(achar(montar('inatividade').caixa, 'aviso-sessao.texto'))).toBe('Ela termina em 1:59 por falta de uso.');
    expect(textoDe(achar(montar('teto').caixa, 'aviso-sessao.texto'))).toBe(
      'Ela termina em 1:59 pelo limite de tempo. Salve o que estiver fazendo.',
    );
  });
});
