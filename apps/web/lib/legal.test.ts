/**
 * T-0220: leitura do markdown das páginas legais (`lib/legal.ts`) e os textos de verdade de `docs/legal/` (`lib/legal-fonte.ts`).
 */
import { describe, expect, it } from 'vitest';

import { ancora, lerMarkdownLegal, textoPuro, trechos, type Bloco } from './legal';
import { documentoLegal } from './legal-fonte';

const EXEMPLO = [
  '# Política de Privacidade — Macuxi FDV',
  '',
  '**Versão 1.0** · Vigente desde **[PREENCHER: data de publicação]**',
  '',
  '> Modelo de mercado (SaaS B2B, Brasil, LGPD). Só vale depois da revisão jurídica.',
  '',
  '## 1. Quem somos',
  '',
  'Fornecido por **[PREENCHER: razão social]**, CNPJ **[PREENCHER]**,',
  'com sede em **Manaus**. Veja a [Política](/privacidade).',
  '',
  '### 1.1 Detalhe',
  '',
  '- **Operadora.** dados da empresa cliente;',
  '  - hospedagem — **Magalu Cloud**;',
  '  - rede — **Cloudflare**;',
  '- **Controladora.** dados da conta.',
  '',
  '| Categoria | Exemplos |',
  '|---|---|',
  '| **Localização** | GPS no check-in |',
  '| Câmera | fotos |',
  '',
  '## 2. Nosso papel',
  '',
  'Texto.',
].join('\n');

const tipos = (bs: Bloco[]) => bs.map((b) => b.tipo);

describe('lerMarkdownLegal', () => {
  const doc = lerMarkdownLegal(EXEMPLO);
  it('título sem o sufixo do produto; vigência fora dos blocos; sem a citação de modelo', () => {
    expect(doc.titulo).toBe('Política de Privacidade');
    expect(textoPuro(doc.vigencia ?? [])).toBe('Versão 1.0 · Vigente desde [PREENCHER: data de publicação]');
    expect(JSON.stringify(doc.blocos)).not.toContain('Modelo de mercado');
  });
  it('blocos na ordem; índice só com os ##', () => {
    expect(tipos(doc.blocos)).toEqual(['h2', 'p', 'h3', 'lista', 'tabela', 'h2', 'p']);
    expect(doc.indice).toEqual([
      { id: '1-quem-somos', texto: '1. Quem somos' },
      { id: '2-nosso-papel', texto: '2. Nosso papel' },
    ]);
  });
  it('parágrafo de várias linhas vira um só; negrito, link e [PREENCHER] destacado', () => {
    const p = doc.blocos[1];
    expect(p?.tipo).toBe('p');
    if (p?.tipo !== 'p') return;
    expect(textoPuro(p.trechos)).toBe('Fornecido por [PREENCHER: razão social], CNPJ [PREENCHER], com sede em Manaus. Veja a Política.');
    expect(p.trechos.filter((t) => t.tipo === 'preencher').map((t) => (t.tipo === 'preencher' ? t.texto : ''))).toEqual(['[PREENCHER: razão social]', '[PREENCHER]']);
    expect(p.trechos).toContainEqual({ tipo: 'negrito', filhos: [{ tipo: 'texto', texto: 'Manaus' }] });
    expect(p.trechos).toContainEqual({ tipo: 'link', texto: 'Política', url: '/privacidade' });
  });
  it('lista com um nível de sublista', () => {
    const l = doc.blocos[3];
    if (l?.tipo !== 'lista') throw new Error('esperava lista');
    expect(l.itens).toHaveLength(2);
    expect(l.itens[0]?.sub.map(textoPuro)).toEqual(['hospedagem — Magalu Cloud;', 'rede — Cloudflare;']);
    expect(l.itens[1]?.sub).toEqual([]);
  });
  it('tabela: cabeçalho e linhas, sem a linha de separação', () => {
    const t = doc.blocos[4];
    if (t?.tipo !== 'tabela') throw new Error('esperava tabela');
    expect(t.cabecalho.map(textoPuro)).toEqual(['Categoria', 'Exemplos']);
    expect(t.linhas.map((r) => r.map(textoPuro))).toEqual([
      ['Localização', 'GPS no check-in'],
      ['Câmera', 'fotos'],
    ]);
  });
});

describe('trechos e âncoras', () => {
  it('[PREENCHER] sem negrito também fica destacado', () => {
    expect(trechos('prazo [PREENCHER: dias].')).toEqual([
      { tipo: 'texto', texto: 'prazo ' },
      { tipo: 'preencher', texto: '[PREENCHER: dias]' },
      { tipo: 'texto', texto: '.' },
    ]);
  });
  it('link com endereço fora do site e sem https fica só o texto', () => {
    expect(trechos('[aqui](javascript:void)')).toEqual([{ tipo: 'texto', texto: 'aqui' }]);
    expect(trechos('[aqui](//outro.com)')).toEqual([{ tipo: 'texto', texto: 'aqui' }]);
  });
  it('âncora sem acento nem pontuação', () => {
    expect(ancora('4. Para que usamos os dados e com que base legal')).toBe('4-para-que-usamos-os-dados-e-com-que-base-legal');
    expect(ancora('13. Crianças e adolescentes')).toBe('13-criancas-e-adolescentes');
  });
});

describe('textos de docs/legal/ (fonte única)', () => {
  it('Política de privacidade: título, vigência, 15 seções com âncoras únicas', () => {
    const d = documentoLegal('privacidade');
    expect(d.titulo).toBe('Política de Privacidade');
    expect(textoPuro(d.vigencia ?? [])).toMatch(/^Versão \d+\.\d+ · Vigente desde /);
    expect(d.indice).toHaveLength(15);
    expect(d.indice[0]?.texto).toBe('1. Quem somos');
    expect(d.indice[14]?.texto).toBe('15. Contato');
    expect(new Set(d.indice.map((s) => s.id)).size).toBe(15);
  });
  it('Termos de uso: título sem o sufixo e seções no índice', () => {
    const d = documentoLegal('termos');
    expect(d.titulo).toBe('Termos de uso');
    expect(d.indice[0]?.texto).toBe('1. Partes e aceite');
    expect(d.indice.length).toBeGreaterThan(10);
  });
  it('nenhum markdown sobra no texto (asterisco, colchete de link, cerquilha ou citação)', () => {
    for (const p of ['termos', 'privacidade'] as const) {
      const texto = JSON.stringify(documentoLegal(p).blocos);
      expect(texto, p).not.toMatch(/\*\*|\]\(|"#{1,3} |"> /);
      expect(texto, p).not.toContain('Modelo de mercado');
    }
  });
});
