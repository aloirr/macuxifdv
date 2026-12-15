import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Relato do dono do produto (08/11): "Novo pedido" na ficha de qualquer cliente mostrava "Cliente não encontrado" e o app
 * fechava. O editor tem a própria instância do `useVendedor` (começa vazia) e chamava hooks depois dos `return` antecipados:
 * o 1º render saía cedo, o 2º chamava mais hooks e o React lançava (sem tela de erro no build, o Android fecha o app).
 * A regra dos hooks agora é do lint (`react-hooks/rules-of-hooks`, packages/config/eslint.mjs); aqui fica a espera da carga.
 * As telas importam react-native e não rodam no Node: confere no fonte (mesmo padrão de telas-t0101.test.ts).
 */
const fonte = readFileSync(join(__dirname, 'new-order-screen.tsx'), 'utf8');
const editor = fonte.slice(fonte.indexOf('function OrderEditor('));

describe('Novo pedido: abertura pela ficha do cliente', () => {
  it('espera a carga do aparelho antes de decidir "Cliente não encontrado"', () => {
    const espera = editor.indexOf('if (!app.carregado) return <Loading />;');
    const naoEncontrado = editor.indexOf("titulo=\"Cliente não encontrado\"");
    expect(espera).toBeGreaterThan(0);
    expect(naoEncontrado).toBeGreaterThan(espera);
  });
  it('nenhum hook depois do primeiro return antecipado do editor', () => {
    const primeiroReturn = editor.indexOf('if (!app.carregado) return');
    const fimDoEditor = editor.indexOf('\nfunction ', 1);
    const depois = editor.slice(primeiroReturn, fimDoEditor > 0 ? fimDoEditor : undefined);
    expect(depois).not.toMatch(/\buse(State|Ref|Effect|Memo|Callback|FocusEffect|LayoutEffect|Pode)\(/);
  });
  it('aba Itens oferece Gerar sugestão com IA (estrelas brilhando, timeout 35s, mescla sem duplicar SKU e alertas na AreaAlertas)', () => {
    expect(editor).toContain('testID="itens-gerar-sugestao-ia"');
    expect(editor).toContain("rotulo={sugerindoIa ? 'Gerando sugestão…' : 'Gerar sugestão com IA'}");
    expect(editor).toMatch(/\/vendedor\/orcamentos\/sugerir-itens-ia[\s\S]{0,600}timeoutMs:\s*35_000/);
    expect(editor).toContain('mesclarItensSugeridosNoRascunho(draft.lines, res.itens)');
    expect(editor).toContain('testID="area-alertas-ia"');
  });
  it('mostra o aviso inteiro quando a sugestão não tem outra tela para exibir os detalhes', () => {
    const area = readFileSync(join(__dirname, '../components/area-alertas.tsx'), 'utf8');
    expect(editor).toContain('<AreaAlertas alertas={alertasIa} testID="area-alertas-ia" />');
    expect(area).toContain('const toca = a.vai_para !== undefined && aoTocar !== undefined');
    expect(area).toContain('numberOfLines={toca ? 2 : undefined}');
  });
});
