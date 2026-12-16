/**
 * T-0209/T-0204 (v1.0.44), regra 12 (decisão do dono do produto, 30/11/2026; docs/design/v1044-entrada-sem-empresa.md §6):
 * nas telas Esqueci a senha e Crie sua senha os botões ficam juntos na `BarraDeAcoes` fixa no pé, principal à esquerda.
 * - Esqueci: [Enviar instruções | Voltar ao login]; enviado: [Voltar ao login].
 * - Crie sua senha: [Salvar e entrar | Voltar ao login].
 * Superfícies: app (modules/core/app, Campo e Gestão), BKO e portal (apps/web). O portal não tem Crie sua senha (o admin com
 * senha temporária é mandado ao backoffice, T-0094). Sem react-native no Vitest: o app é conferido pelo código-fonte; o web tem
 * render no próprio pacote (apps/web/components/campo-senha-telas.test.tsx) e aqui a mesma conferência pelo fonte, para as três
 * superfícies ficarem lado a lado. Os testIDs da T-0209 continuam os mesmos (roteiro manual em docs/testes/T-0209.md).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { TEXTOS_CRIE_SENHA, TEXTOS_ESQUECI } from '@macuxi/core/contracts';

const RAIZ = join(__dirname, '..', '..');
const ler = (p: string) => readFileSync(join(RAIZ, p), 'utf8');

/** Trecho da primeira `<BarraDeAcoes` depois de `desde` (até o fechamento `/>` da barra). */
function barraDepois(fonte: string, desde: number): string {
  const i = fonte.indexOf('<BarraDeAcoes', desde);
  expect(i).toBeGreaterThan(-1);
  const fim = fonte.indexOf(']}', i);
  return fonte.slice(i, fim);
}

/** Ações da barra na ordem do fonte: papel e testID (app: `testID`; web: `testId`). */
function acoes(barra: string): { papel: string; id: string }[] {
  return [...barra.matchAll(/papel: '(principal|secundaria|perigo)'[^}]*?test(?:ID|Id): '([^']+)'/g)].map((m) => ({ papel: m[1]!, id: m[2]! }));
}

describe('Textos da barra vêm do Core (fonte única)', () => {
  it('rótulos da regra 12', () => {
    expect(TEXTOS_ESQUECI.enviar).toBe('Enviar instruções');
    expect(TEXTOS_ESQUECI.voltar).toBe('Voltar ao login');
    expect(TEXTOS_CRIE_SENHA.salvar).toBe('Salvar e entrar');
    expect(TEXTOS_CRIE_SENHA.voltar).toBe('Voltar ao login');
  });
});

describe('App (Campo e Gestão): barra no rodapé da Screen, fora da rolagem', () => {
  const esqueci = ler('modules/core/app/components/tela-esqueci-senha.tsx');
  const crie = ler('modules/core/app/components/tela-crie-sua-senha.tsx');

  it('Esqueci enviado: [Voltar ao login] como única ação da barra', () => {
    const inicio = esqueci.indexOf('if (enviado)');
    const enviado = esqueci.slice(inicio, esqueci.indexOf('</Screen>', inicio));
    expect(enviado).toContain('rodape={');
    const b = barraDepois(enviado, 0);
    expect(acoes(b)).toEqual([{ papel: 'principal', id: 'esqueci.voltar' }]);
    expect(b).toContain('TEXTOS_ESQUECI.voltar');
  });

  it('Esqueci: [Enviar instruções | Voltar ao login], principal à esquerda', () => {
    const form = esqueci.slice(esqueci.lastIndexOf('<Screen'));
    expect(form).toContain('rodape={');
    const b = barraDepois(form, 0);
    expect(b.indexOf("testID: 'esqueci.enviar'")).toBeGreaterThan(-1);
    expect(b.indexOf("testID: 'esqueci.enviar'")).toBeLessThan(b.indexOf("testID: 'esqueci.voltar-login'"));
    expect(b).toMatch(/id: 'enviar', rotulo: enviando \? TEXTOS_ESQUECI\.enviando : TEXTOS_ESQUECI\.enviar, papel: 'principal'/);
    expect(b).toMatch(/rotulo: TEXTOS_ESQUECI\.voltar, papel: 'secundaria'/);
  });

  it('Crie sua senha: [Salvar e entrar | Voltar ao login], principal à esquerda', () => {
    const b = barraDepois(crie, crie.indexOf('rodape={'));
    expect(acoes(b)).toEqual([
      { papel: 'principal', id: 'crie-senha.salvar' },
      { papel: 'secundaria', id: 'crie-senha.voltar' },
    ]);
    expect(b).toContain("'Salvar e entrar'");
    expect(b).toContain("'Voltar ao login'");
  });

  it('nenhum botão solto fora da barra (sai o Button/Pressable do pé do conteúdo)', () => {
    for (const f of [esqueci, crie]) {
      expect(f).not.toMatch(/<Button\b/);
      expect(f).not.toMatch(/<Pressable\b/);
      expect(f).toContain('BarraDeAcoes');
    }
  });
});

describe('Web (BKO e portal): barra dentro do <form>, submit no principal', () => {
  const ciclo = ler('apps/web/components/ciclo-senha.tsx');
  const entrar = ler('apps/web/components/portal/tela-entrar.tsx');

  it('Esqueci: [Enviar instruções (submit) | Voltar ao login]; enviado: [Voltar ao login]', () => {
    const fn = ciclo.slice(ciclo.indexOf('export function EsqueciSenha('));
    const enviado = fn.slice(fn.indexOf("if (etapa === 'enviado')"));
    expect(acoes(barraDepois(enviado, 0))).toEqual([{ papel: 'principal', id: 'esqueci.voltar' }]);
    const form = fn.slice(fn.lastIndexOf('<form'));
    const b = barraDepois(form, 0);
    expect(acoes(b)).toEqual([
      { papel: 'principal', id: 'esqueci.enviar' },
      { papel: 'secundaria', id: 'esqueci.voltar' },
    ]);
    expect(b).toContain("tipo: 'submit'");
    expect(form.indexOf('<BarraDeAcoes')).toBeLessThan(form.indexOf('</form>'));
  });

  it('Crie sua senha: [Salvar e entrar (submit) | Voltar ao login] depois das regras', () => {
    const fn = ciclo.slice(ciclo.indexOf('export function CrieSuaSenha('), ciclo.indexOf('export interface PropsEsqueciSenha'));
    const b = barraDepois(fn, 0);
    expect(acoes(b)).toEqual([
      { papel: 'principal', id: 'crie-senha.salvar' },
      { papel: 'secundaria', id: 'crie-senha.voltar' },
    ]);
    expect(b).toContain("tipo: 'submit'");
    expect(fn.indexOf('testId="crie-senha.regras"')).toBeLessThan(fn.indexOf('<BarraDeAcoes'));
    expect(fn.indexOf('<BarraDeAcoes')).toBeLessThan(fn.indexOf('</form>'));
  });

  it('portal: o Esqueci e o CrieSuaSenha usam a coluna de 440 px e a moldura reserva o pé da barra', () => {
    const esq = entrar.slice(entrar.indexOf("etapa === 'esqueci'"));
    expect(esq).toMatch(/<MolduraEstreita testId="entrar\.tela" comBarraDeAcoes>/);
    expect(esq).toContain('larguraConteudo="max-w-[440px]"');
    expect(esq).toContain('reservaNoConteudo={false}');
    const troca = entrar.slice(entrar.indexOf('if (troca)'), entrar.indexOf("if (etapa === 'esqueci')"));
    expect(troca).toMatch(/<MolduraEstreita testId="entrar\.tela" comBarraDeAcoes>/);
    expect(troca).toContain('larguraConteudo="max-w-[440px]"');
    expect(troca).toContain('reservaNoConteudo={false}');
  });
});
