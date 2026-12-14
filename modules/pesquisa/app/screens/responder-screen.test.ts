import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// O Node cobre a integração declarada no componente. As medições da rolagem são simuladas em foco-pergunta.test.ts.
const tela = readFileSync(join(__dirname, 'responder-screen.tsx'), 'utf8');
const campo = readFileSync(join(__dirname, '../components/campo-pergunta.tsx'), 'utf8');

describe('RF-PES-01: formulário compartilhado pelo Campo e pelo Gestão', () => {
  it('reserva a altura do teclado e volta a medir o campo quando muda a área útil ou o foco', () => {
    expect(tela).toMatch(/<KeyboardAvoidingView\s+style=\{\{ flex: 1 \}\}\s+behavior="padding"/);
    expect(tela).toContain("keyboardVerticalOffset={Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0}");
    expect(tela).toContain('acompanharResposta(rolagem)');
    expect(tela).toContain('teclado.observar()');
    expect(tela).toContain('onFocus={teclado.revelar}');
    expect(tela).toContain('onLayout={teclado.revelar}');
    expect(tela).toMatch(/<Screen\s+testID="pesquisa.responder"\s+compacta\s+adaptarAltura\s+rolagemRef=\{rolagem\}/);
    expect(campo).toContain("keyboardType={teclado === 'numeric' ? 'decimal-pad' : 'default'}");
  });

  it('mantém o aviso acessível uma vez e o enunciado como alvo de foco', () => {
    const titulo = campo.match(/<Text ref=\{tituloRef\}[^>]*>/)?.[0];
    expect(titulo).toContain('accessible accessibilityRole="header"');
    expect(titulo).not.toContain('erro');
    expect(campo).toMatch(/<Text accessible accessibilityRole="alert"[^>]+testID=\{tid\('erro'\)\}>\s*\{erro\}/);
  });

  it('uma alteração revalida o campo sem disparar a rolagem de nova tentativa', () => {
    const alterar = tela.slice(tela.indexOf('const alterar ='), tela.indexOf('const exibirErros ='));
    expect(alterar).toContain('revalidarCampo(');
    expect(alterar).not.toMatch(/setTentativa|focarPergunta|Keyboard.dismiss/);
    expect(tela).toMatch(/useLayoutEffect\(\(\) => focarPergunta\([^)]+\), \[tentativa\]\)/);
    expect(tela).toContain('rolagemRef={rolagem}');
  });

  it('preserva os identificadores das duas ações na barra fixa e o espaço do aviso de foto', () => {
    const barra = tela.slice(tela.indexOf('rodape={'), tela.indexOf('<View ref={formulario}'));
    expect(barra).toContain('<BarraDeAcoes');
    expect(barra).toContain("testID: 'pesquisa.enviar', papel: 'principal'");
    expect(barra).toContain("testID: 'pesquisa.descartar', papel: 'perigo'");
    expect(tela.match(/pesquisa\.(enviar|descartar)['"]/g)).toHaveLength(2);
    expect(tela).toContain('respiroInferior={alturaRodape}');
  });
});
