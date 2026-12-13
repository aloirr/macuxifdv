/**
 * T-0213 (docs/design/componentes.md §5.7, `RodapeFixo` do kit): o que o shell do BKO garante para o rodapé fixo da página.
 * - `--menu-lateral-largura`: 0 fora do shell (portal, login) e 240 px a partir de 768 px dentro dele; o menu lateral usa a
 *   mesma variável, e o rodapé fixo começa onde o menu acaba (largura útil).
 * - `--rodape-fixo-altura` e `--rodape-fixo-reserva`: as medidas do kit (divisória 1 + 12 + botão 42/44 + 12; respiro 16),
 *   com a área segura do aparelho somada pela mesma regra do kit (`max(12px, env(safe-area-inset-bottom))`).
 * - Página com rodapé fixo: o `main` tira o próprio respiro de baixo; a reserva do kit no fim do conteúdo fica sendo o único.
 * - Teclado do celular: `interactive-widget=resizes-content`, para o `dvh` da janela de cadastro encolher com o teclado e o
 *   Salvar e o Cancelar ficarem à vista.
 * Varredura estática, como `contraste-shell.test.ts`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RAIZ = fileURLToPath(new URL('../', import.meta.url));
const de = (caminho: string) => readFileSync(`${RAIZ}${caminho}`, 'utf8');

/** Declarações `--nome: valor;` de um bloco CSS (o primeiro que casa com `seletor`). */
function variaveis(css: string, seletor: RegExp): Record<string, string> {
  const bloco = seletor.exec(css)?.[1] ?? '';
  return Object.fromEntries([...bloco.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

describe('rodapé fixo da página no shell do BKO (T-0213)', () => {
  const css = de('app/globals.css');
  const estreito = variaveis(css, /\/\* rodapé fixo \*\/\s*:root\s*\{([^}]*)\}/);
  const largo = variaveis(css, /@media \(min-width: 48rem\)\s*\{\s*:root\s*\{([^}]*)\}/);

  it('altura e reserva com as medidas do kit (69/85 px abaixo de 768 px; 67/83 px a partir dele)', () => {
    expect(estreito['--rodape-fixo-altura']).toBe('calc(57px + max(12px, env(safe-area-inset-bottom)))');
    expect(largo['--rodape-fixo-altura']).toBe('calc(55px + max(12px, env(safe-area-inset-bottom)))');
    expect(estreito['--rodape-fixo-reserva']).toBe('calc(var(--rodape-fixo-altura) + 16px)');
  });

  it('a casca herda a altura real da faixa legal, inclusive quando o texto ocupa várias linhas', () => {
    const rodapeLegal = de('components/legal/rodape-legal-paginas.tsx');
    expect(rodapeLegal).toContain("document.documentElement.style.setProperty('--faixa-rodape-altura'");
    expect(rodapeLegal).toContain("document.documentElement.style.setProperty('--mx-altura-rodape-legal'");
    expect(rodapeLegal).toContain('ResizeObserver');
    expect(rodapeLegal).toContain("window.addEventListener('resize', atualizar)");
    expect(de('components/casca-bko.tsx')).not.toMatch(/--faixa-rodape-altura\s*:/);
    expect(de('components/suporte/tela-suporte.tsx')).toContain('sticky bottom-[var(--faixa-rodape-altura,0px)]');
  });

  it('ACH-3B-08: tokens responsivos do rodapé legal em <= 640 px sem !important e reserva em /config/contas e /config/empresas/nova', () => {
    expect(estreito['--faixa-rodape-altura']).toBe('44px');
    expect(estreito['--mx-altura-rodape-legal']).toBe('44px');
    expect(estreito['--mx-altura-rodape-legal-celular']).toBe('120px');

    const mediaMobile = css.match(/@media \(max-width: 640px\)\s*\{[\s\S]*?\n\}/)?.[0] ?? '';
    expect(mediaMobile).toContain('--faixa-rodape-altura: var(--mx-altura-rodape-legal-celular);');
    expect(mediaMobile).toContain('--mx-altura-rodape-legal: var(--mx-altura-rodape-legal-celular);');
    expect(mediaMobile).not.toContain('!important');

    expect(css).toContain('scroll-padding-bottom: calc(var(--mx-altura-rodape-legal');
    expect(css).toContain("[data-testid='casca-bko'] main:not(:has(footer))");

    const contas = de('components/portal/tela-contas-unificadas.tsx');
    expect(contas).not.toContain('pb-[calc(var(--mx-altura-rodape-legal');
    expect(contas).toContain('fixed inset-x-0 top-16 bottom-0 z-[60]');

    const janelaEmpresa = de('components/portal/janela-nova-empresa.tsx');
    expect(janelaEmpresa).toContain('fixed inset-x-0 top-16 bottom-0 z-[60]');
    expect(janelaEmpresa).toContain('max-[641px]:h-full');
    expect(janelaEmpresa).toContain('relative z-10');
    const passoEmpresa = de('components/portal/passo-empresa.tsx');
    expect(passoEmpresa).not.toContain('pb-[calc(var(--mx-altura-rodape-legal');
    expect(passoEmpresa).not.toContain('max-[641px]:flex-1');
  });

  it('ACH-3B-04 / ACH-REV-01 / ACH-REV-02: proteção global anti-overflow do shell BKO/Plataforma em 390, 640 e 641 px sem cortar footer', () => {
    const shell = de('components/casca-bko.tsx');
    expect(shell).toContain('data-testid="casca-bko"');
    expect(shell).toContain('overflow-x-clip');
    expect(css).toContain("[data-testid='casca-bko'] main > :not(footer),");
    expect(css).not.toContain("[data-testid='casca-bko'] main > *,");
    expect(css).toContain("[data-testid='casca-bko'] main :has(> table):not(table)");
    expect(css).toContain('overflow-x: auto;');

    const cab = de('components/cabecalho-bko.tsx');
    expect(cab).toContain('min-[641px]:inline-flex');
    expect(cab).toContain('min-[641px]:flex min-[641px]:min-h-5 min-[641px]:text-[15px] min-[641px]:leading-5');
    expect(cab).not.toContain('max-[640px]:hidden');

    const menuUsuario = de('components/menu-usuario.tsx');
    expect(menuUsuario).toContain('min-[641px]:flex');
    expect(menuUsuario).toContain('min-[641px]:block');
  });

  it('largura do menu lateral: 0 fora do shell; 240 px a partir de 768 px no shell, no menu e no início do rodapé', () => {
    expect(estreito['--menu-lateral-largura']).toBe('0px');
    const shell = de('components/casca-bko.tsx');
    expect(shell).toMatch(/md:\[--menu-lateral-largura:240px\]/);
    expect(shell).toMatch(/w-\(--menu-lateral-largura\)/);
    expect(shell).not.toMatch(/w-\[240px\]/);
  });

  it('T-0228: barra de ações fica dentro do main acima do rodapé azul (main zera pb-10 quando tem footer e nunca reserva abaixo do rodapé azul)', () => {
    const shell = de('components/casca-bko.tsx');
    expect(shell).toMatch(/<main className="[^"]*\bpb-10\b[^"]*\bhas-\[footer\]:pb-0\b/);
    expect(shell).not.toMatch(/has-\[footer\.fixed\]:pb-\(--rodape-fixo-altura\)/);
  });

  it('teclado do celular encolhe a área da página (interactive-widget=resizes-content)', () => {
    expect(de('app/layout.tsx')).toMatch(/interactiveWidget: 'resizes-content'/);
  });
});

describe('abas do portal (MC-2105)', () => {
  // T-0214: as abas da página da empresa viraram as telas do grupo Empresa do portal Plataforma; nenhuma barra feita à mão volta
  it('nenhuma tela do portal monta barra de abas à mão (o kit tem `Abas` e `PainelAba`)', () => {
    const telas = readdirSync(`${RAIZ}components/portal`).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));
    for (const f of telas) {
      const tela = de(`components/portal/${f}`);
      expect(tela, f).not.toMatch(/role="tablist"/);
      expect(tela, f).not.toMatch(/role="tabpanel"/);
    }
  });
});
