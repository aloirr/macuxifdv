/**
 * Regra 12 (30/11/2026): BarraDeAcoes do app e a prop `rodape` da Screen (docs/design/v1044-entrada-sem-empresa.md §6).
 * Sem react-native no Vitest: confere o código-fonte do componente.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const aqui = dirname(fileURLToPath(import.meta.url));
const barra = readFileSync(join(aqui, 'barra-de-acoes-rn.tsx'), 'utf8');
const ui = readFileSync(join(aqui, 'ui.tsx'), 'utf8');

describe('BarraDeAcoes (app)', () => {
  it('deixa o rótulo da ação quebrar e a linha crescer sem reduzir o alvo de toque', () => {
    const botao = ui.slice(ui.indexOf('export function Button('), ui.indexOf('const PESO_SECUNDARIO'));
    expect(barra).toMatch(/<Button\s[\s\S]*?\squebrarLinha\s/);
    expect(botao).toContain('quebrarLinha ? { minHeight: height } : { height }');
    expect(botao).toContain('numberOfLines={quebrarLinha ? undefined : 1}');
    expect(barra).toContain('minWidth: Math.min(');
    expect(barra).toContain('fontScale');
  });
  it('aplica a altura mínima da barra e as cores accent, outlineDark e danger a cada nível', () => {
    expect(barra).toContain("principal: 'accent', secundaria: 'outlineDark', perigo: 'danger'");
    expect(barra).toContain('height={BARRA_DE_ACOES.alturaNoCelular}');
  });
  it('ordena (principal à esquerda) e confere em desenvolvimento', () => {
    expect(barra).toContain('ordenarAcoesDaBarra(acoes).map');
    expect(barra).toContain('acusarBarraDeAcoes(acoes)');
  });
  it('linha com quebra, 2 por linha, linha de cima e área segura embaixo', () => {
    expect(barra).toMatch(/flexDirection: 'row', flexWrap: 'wrap'/);
    expect(barra).toContain("flexBasis: '40%', flexGrow: 1");
    expect(barra).toContain('borderTopWidth: 1');
    expect(barra).toContain('Math.max(r.baixoMinimo, insets.bottom)');
  });
});

describe('Screen com rodape', () => {
  const corpo = ui.slice(ui.indexOf('export function Screen('), ui.indexOf('export function BackLink('));

  it('permite encolher o corpo e a moldura em conjunto, sem mudar as demais telas', () => {
    expect(corpo).toContain('compacta = false');
    expect(corpo).toContain('compacta ? { flexGrow: 0, flexShrink: 1 } : { flex: 1 }');
    expect(corpo.match(/style=\{estiloTela\}/g)).toHaveLength(2);
    expect(corpo).toContain('keyboardShouldPersistTaps="handled"');
  });

  it('expõe a rolagem do conteúdo para levar o usuário à pergunta inválida sem mover as ações', () => {
    expect(corpo).toMatch(/<ScrollView\s+ref=\{rolagemRef\}/);
  });

  it('a barra fica depois da rolagem (presa ao pé, fora do ScrollView)', () => {
    expect(corpo).toContain('rodape?: ReactNode;');
    expect(corpo).toMatch(/\{rolavel\}\s*\{rodape\}/);
    expect(corpo).toContain('if (!cabecalho && !rodape) return rolavel;');
  });

  it('no formulário compacto a barra só entra na rolagem quando falta altura', () => {
    const compacto = ui.slice(ui.indexOf('function FormularioCompacto('), ui.indexOf('export function Screen('));
    expect(corpo).toMatch(/<FormularioCompacto\b[^>]*rodape=\{rodape\}/);
    expect(compacto).toMatch(/\{children\}\s*\{integral \? barra : null\}\s*<\/ScrollView>\s*\{integral \? null : barra\}/);
  });
});
