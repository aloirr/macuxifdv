/**
 * T-0072 (PR #92, visual do Treinamento) — quiz com questão em branco pede confirmação (decisão do Alexandre,
 * R-20261104-231218; testIDs no R-20261104-233840). A tela importa React Native (não roda no Node), então o roteiro de
 * toques é conferido NO FONTE de modules/treinamento/app/screens/quiz-screen.tsx, como em promotor-sem-pedido.test.ts:
 * - incompleto: `treinar-quiz-enviar` só abre a folha; o envio passa por `treinar-quiz-enviar-assim`;
 *   `treinar-quiz-revisar` fecha a folha sem enviar (volta ao quiz com as marcações);
 * - completo: `treinar-quiz-enviar` envia direto (sem folha);
 * - nenhuma resposta: botão desligado;
 * - a volta à trilha fica disponível antes do envio e depois do resultado (aprovado ou reprovado).
 * O teste de interação em quiz-trilha.test.ts também aciona os controles da barra em cada estado.
 * Roteiro manual do aparelho: docs/testes/T-0072.md.
 *
 * Para conferir o fonte de outra revisão local antes da integração, use
 *   MACUXI_T0072_QUIZ=<arquivo> pnpm vitest run --config tests/vitest.config.ts tests/modulos/treinamento-quiz-t0072.test.ts
 */
import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const RAIZ = join(__dirname, '..', '..');
const CAMINHO = process.env.MACUXI_T0072_QUIZ ?? 'modules/treinamento/app/screens/quiz-screen.tsx';
const TELA = readFileSync(isAbsolute(CAMINHO) ? CAMINHO : join(RAIZ, CAMINHO), 'utf8');
const COM_BARRA = TELA.includes('<BarraDeAcoes acoes={acoes} />');

/** Do `<Componente` que contém o testID até o fechamento do elemento (`/>` ou `</Componente>`). */
function elementoComTestId(fonte: string, testId: string): string {
  const i = fonte.indexOf(`testID="${testId}"`);
  if (i < 0) throw new Error(`testID ${testId} não está na tela`);
  const inicio = fonte.lastIndexOf('<', i);
  const fim = fonte.indexOf('/>', i);
  return fonte.slice(inicio, fim + 2);
}

/** Ações registradas uma vez na barra. Isole cada uma para não aceitar um callback da vizinha. */
function acaoDaBarra(testId: string): string {
  const acoes = TELA.match(/acoes\.push\(\{[\s\S]*?\n +\}\);/g) ?? [];
  const alvos = acoes.filter((acao) => acao.includes("testID: '" + testId + "'"));
  expect(alvos).toHaveLength(1);
  return alvos[0]!;
}

/** Bloco da folha de confirmação (`<Folha` … `</Folha>`). */
function folha(fonte: string): string {
  const inicio = fonte.indexOf('<Folha');
  const fim = fonte.indexOf('</Folha>', inicio);
  if (inicio < 0 || fim < 0) throw new Error('a tela não tem a folha de confirmação');
  return fonte.slice(inicio, fim + '</Folha>'.length);
}

describe('T-0072 — quiz incompleto pede confirmação (treinar-quiz-enviar-assim / treinar-quiz-revisar)', () => {
  it('Q-1 incompleto: "Enviar" só abre a folha; completo: envia direto; sem resposta: desligado', () => {
    expect(TELA.includes('const acoes: AcaoDaBarra[] = [];')).toBe(COM_BARRA);
    expect(TELA.match(/testID(?:="|: ')treinar-quiz-enviar["']/g)).toHaveLength(1);
    const enviar = COM_BARRA ? acaoDaBarra('treinar-quiz-enviar') : elementoComTestId(TELA, 'treinar-quiz-enviar');
    if (COM_BARRA) {
      expect(enviar).toContain('aoAcionar: () => (respondidas < questoes.length ? setConfirmando(true) : void enviar()),');
      expect(enviar).toContain('desabilitada: respondidas === 0,');
      expect(enviar).toContain('carregando: enviando,');
    } else {
      expect(enviar).toContain('onPress={() => (respondidas < questoes.length ? setConfirmando(true) : void enviar())}');
      expect(enviar).toContain('desligado={respondidas === 0}');
      expect(enviar).toContain('ocupado={enviando}');
    }
    expect(enviar).toMatch(/`Enviar \(\$\{respondidas\} de \$\{questoes\.length\}\)`/);
  });

  it('Q-2 a folha abre com o estado `confirmando` e o envio dela é treinar-quiz-enviar-assim (chama o mesmo enviar)', () => {
    const f = folha(TELA);
    expect(f).toMatch(/visivel=\{confirmando\}/);
    const assim = elementoComTestId(f, 'treinar-quiz-enviar-assim');
    expect(assim).toMatch(/onPress=\{\(\) => void enviar\(\)\}/);
    expect(assim).toMatch(/rotulo="Enviar assim"/);
    expect(assim).toMatch(/ocupado=\{enviando\}/);
    // o envio fecha a folha antes de ir para a fila (não fica aberta por cima do resultado)
    expect(TELA).toMatch(/const enviar = async \(\) => \{\s*setConfirmando\(false\);/);
  });

  it('Q-3 treinar-quiz-revisar e o fechar da folha só voltam ao quiz (não enviam, não limpam as marcações)', () => {
    const f = folha(TELA);
    expect(f.match(/treinar-quiz-revisar/g)).toHaveLength(1);
    if (COM_BARRA) {
      const revisar = elementoComTestId(f, 'treinar-quiz-revisar');
      expect(f).toMatch(/rodapeFixo=\{[\s\S]+testID="treinar-quiz-revisar"/);
      expect(revisar).toContain('rotulo="Voltar ao quiz"');
      expect(revisar).toContain('onPress={() => setConfirmando(false)}');
      expect(revisar).not.toMatch(/enviar|setMarcadas/);
    } else {
      const rodape = /rodape=\{\{[^}]*\}\}/.exec(f)?.[0];
      expect(rodape).toBe("rodape={{ rotulo: 'Voltar ao quiz', onPress: () => setConfirmando(false), testID: 'treinar-quiz-revisar' }}");
    }
    expect(f).toMatch(/onFechar=\{\(\) => setConfirmando\(false\)\}/);
  });

  it('Q-4 o texto da folha diz quantas ficaram em branco e que contam como erradas (singular e plural)', () => {
    const f = folha(TELA);
    expect(f).toMatch(/questoes\.length - respondidas === 1/);
    expect(f).toContain("'1 em branco conta como errada'");
    expect(f).toContain('em branco contam como erradas');
  });

  it('Q-5 treinar-voltar-trilha aparece antes do envio e depois do resultado; tentar de novo limpa as marcações', () => {
    expect(TELA.match(/testID(?:="|: ')treinar-voltar-trilha["']/g)).toHaveLength(COM_BARRA ? 1 : 2);
    expect(TELA.match(/testID(?:="|: ')treinar-quiz-de-novo["']/g)).toHaveLength(1);
    if (COM_BARRA) {
      const voltar = acaoDaBarra('treinar-voltar-trilha');
      expect(TELA).toContain('\n  }\n  ' + voltar + '\n\n  return (');
      expect(voltar).toContain('aoAcionar: () => voltarParaTrilha(trilha.id),');
    } else {
      const voltas = TELA.split('testID="treinar-voltar-trilha"').slice(1);
      expect(voltas).toHaveLength(2);
      for (const bloco of voltas) {
        expect(bloco.slice(0, bloco.indexOf('/>'))).toContain('onPress={() => irParaTrilha(trilha.id)}');
      }
    }
    const repetir = COM_BARRA ? acaoDaBarra('treinar-quiz-de-novo') : elementoComTestId(TELA, 'treinar-quiz-de-novo');
    expect(repetir).toMatch(/setRetorno\(null\);\s*setMarcadas\(\{\}\);/);
  });
});
