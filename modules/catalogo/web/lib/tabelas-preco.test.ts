import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buscaDosFiltrosTabelas, centavosDoTexto, filtrosTabelasLigados, seloDaFaixa, textoVigencia, faixaDoForm, FORM_FAIXA_VAZIO, formDaFaixa, faixasParaCsv, lerFiltrosTabelas, textoDosCentavos, precosParaCsv } from './tabelas-preco';

const P1 = '0b000000-0000-4000-8000-000000000001';
const faixa = {
  id: '0c000000-0000-4000-8000-000000000001',
  produto_id: P1,
  sku: 'P-1',
  nome: 'Pastilha; "dianteira"',
  medida: 'FD',
  quantidade_minima: 10,
  preco_unidade_cents: 1590,
  vigencia_inicio: '2026-11-01',
  vigencia_fim: null,
  tabela_preco_id: null,
  tabela_preco_nome: null,
  ativo: true,
  origem: 'manual' as const,
  mais_cara_que_a_tabela: false,
  vigente: true,
};

describe('BKO Tabelas de preço: preço da UN e aba Escalonada (RN-VEN-23, RN-VEN-15)', () => {
  it('filtros na URL: aba, tabela, busca e só vigentes ida e volta; padrão = aba Preço da UN', () => {
    expect(lerFiltrosTabelas('')).toEqual({ aba: 'precos', tabela: '', filial: '', q: '', vigente: false, editar: '', novo: false, de: '' });
    const f = { aba: 'escalonada' as const, tabela: 'abc', filial: 'f1', q: 'pastilha', vigente: true, editar: '', novo: false, de: '' };
    expect(buscaDosFiltrosTabelas(f)).toBe('?aba=escalonada&tabela=abc&filial=f1&q=pastilha&vigente=1');
    expect(lerFiltrosTabelas(buscaDosFiltrosTabelas(f))).toEqual(f);
    expect(buscaDosFiltrosTabelas({ aba: 'precos', tabela: '', filial: '', q: '', vigente: false, editar: '', novo: false, de: '' })).toBe('');
    expect(lerFiltrosTabelas('?aba=outra').aba).toBe('precos');
  });

  it('RN-VEN-23: o preço da faixa digitado em reais com vírgula vira centavos, sem erro de ponto flutuante', () => {
    expect(centavosDoTexto('15,90')).toBe(1590);
    expect(centavosDoTexto('1.234,5')).toBe(123450);
    expect(centavosDoTexto('0,07')).toBe(7);
    expect(centavosDoTexto('19,999')).toBeNull();
    expect(centavosDoTexto('abc')).toBeNull();
    expect(centavosDoTexto('')).toBeNull();
    expect(textoDosCentavos(1590)).toBe('15,90');
  });

  it('RN-VEN-23: formulário válido vira o corpo do PUT (medida em maiúsculas, fim vazio = aberta, "todas as tabelas" = nulo)', () => {
    const r = faixaDoForm({ ...FORM_FAIXA_VAZIO, produto_id: P1, medida: 'fd', quantidade_minima: '10', preco: '15,90', vigencia_inicio: '2026-11-01' });
    expect(r).toEqual({ ok: true, valor: { produto_id: P1, medida: 'FD', quantidade_minima: 10, preco_unidade_cents: 1590, vigencia_inicio: '2026-11-01', vigencia_fim: null, tabela_preco_id: null, ativo: true } });
  });

  it('RN-VEN-23: erros dizem o campo e a ação seguinte, em português', () => {
    const base = { ...FORM_FAIXA_VAZIO, produto_id: P1, quantidade_minima: '10', preco: '15,90', vigencia_inicio: '2026-11-01' };
    expect(faixaDoForm({ ...base, produto_id: '' })).toEqual({ ok: false, erro: 'Escolha o produto da faixa.' });
    expect(faixaDoForm({ ...base, preco: '0' })).toMatchObject({ ok: false, erro: expect.stringContaining('preço') });
    expect(faixaDoForm({ ...base, preco: 'x' })).toMatchObject({ ok: false, erro: expect.stringContaining('preço') });
    expect(faixaDoForm({ ...base, quantidade_minima: '2,5' })).toMatchObject({ ok: false, erro: expect.stringContaining('quantidade') });
    expect(faixaDoForm({ ...base, vigencia_fim: '2026-10-01' })).toMatchObject({ ok: false, erro: expect.stringContaining('fim da vigência') });
  });

  it('o formulário de edição reflete a faixa (ida e volta)', () => {
    const f = formDaFaixa(faixa);
    expect(f).toMatchObject({ produto_id: P1, medida: 'FD', quantidade_minima: '10', preco: '15,90', vigencia_inicio: '2026-11-01', vigencia_fim: '', tabela_preco_id: '', ativo: true });
    expect(faixaDoForm(f)).toMatchObject({ ok: true, valor: { preco_unidade_cents: 1590, medida: 'FD' } });
  });

  it('CSV da escalonada: BOM, ponto e vírgula, aspas dobradas, preço em reais e origem em português', () => {
    const csv = faixasParaCsv([faixa, { ...faixa, id: 'x', origem: 'erp', medida: null, tabela_preco_nome: 'Atacado', vigencia_fim: '2026-12-31', ativo: false }]);
    const linhas = csv.replace(/^\uFEFF/, '').split('\r\n');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(linhas[0]).toBe('Código;Produto;Medida;Quantidade mínima;Preço da unidade (R$);Tabela;Início;Fim;Situação;Origem');
    expect(linhas[1]).toBe('P-1;"Pastilha; ""dianteira""";FD;10;15,90;Todas;2026-11-01;;Ativa;Cadastrada aqui');
    expect(linhas[2]).toBe('P-1;"Pastilha; ""dianteira""";Unidade;10;15,90;Atacado;2026-11-01;2026-12-31;Inativa;ERP');
  });

  it('CSV dos preços por unidade: uma linha por Produto + Unidade, sem coluna Origem do preço', () => {
    const csv = precosParaCsv([
      {
        produto_id: P1,
        sku: 'P-1',
        nome: 'Pastilha',
        unidade: 'UN',
        quantidade_embalagem: 1,
        preco_cents: 1890,
        eh_caixa_master: false,
        tem_preco_proprio: true,
        vigencia_inicio: null,
        vigencia_fim: '2026-12-31T00:00:00.000000Z',
      },
      {
        produto_id: P1,
        sku: 'P-1',
        nome: 'Pastilha',
        unidade: 'CX',
        quantidade_embalagem: 12,
        preco_cents: 22680,
        eh_caixa_master: true,
        tem_preco_proprio: false,
        vigencia_inicio: null,
        vigencia_fim: null,
      },
    ]);
    expect(csv.replace(/^\uFEFF/, '').split('\r\n').slice(0, 3)).toEqual([
      'Código;Produto;Unidade;Qtd. na Emb.;Preço unitário (R$)',
      'P-1;Pastilha;UN;1;18,90',
      'P-1;Pastilha;CX;12;226,80',
    ]);
    expect(csv).not.toContain('Origem do preço');
    const formula = precosParaCsv([
      {
        produto_id: P1,
        sku: '=P-1',
        nome: 'Pastilha',
        unidade: 'UN',
        quantidade_embalagem: 1,
        preco_cents: 1890,
        eh_caixa_master: false,
        tem_preco_proprio: true,
        vigencia_inicio: null,
        vigencia_fim: null,
      },
    ]);
    expect(formula.split('\r\n')[1]).toBe("'=P-1;Pastilha;UN;1;18,90");
  });

  it('RN-VEN-23: a vigência cabe numa célula (com fim, sem fim, sem início) e aceita instante ISO', () => {
    expect(textoVigencia('2026-11-01', '2026-12-31')).toBe('01/11 a 31/12/2026');
    expect(textoVigencia('2025-11-01', '2026-12-31')).toBe('01/11/2025 a 31/12/2026');
    expect(textoVigencia(null, '2026-12-31')).toBe('Até 31/12/2026');
    expect(textoVigencia('2026-11-01T00:00:00.000Z', null)).toBe('Desde 01/11/2026');
    expect(textoVigencia(null, null)).toBe('—');
  });

  it('RN-VEN-23: a Situação mostra um selo só, na exceção: acima da tabela > inativa > fora da vigência; a vigente fica sem selo', () => {
    const base = { mais_cara_que_a_tabela: false, ativo: true, vigente: true };
    expect(seloDaFaixa(base)).toBeNull();
    expect(seloDaFaixa({ ...base, vigente: false })).toEqual({ tom: 'neutral', texto: 'Fora da vigência' });
    expect(seloDaFaixa({ ...base, ativo: false, vigente: false })).toEqual({ tom: 'neutral', texto: 'Inativa' });
    expect(seloDaFaixa({ mais_cara_que_a_tabela: true, ativo: false, vigente: false })).toEqual({ tom: 'warning', texto: 'Acima da tabela' });
  });

  it('RN-VEN-23: "Limpar filtros" aparece com busca e, na Escalonada, com tabela ou vigência; a escolha de tabela do Preço da UN não é filtro', () => {
    const f = { aba: 'precos' as const, tabela: '', filial: '', q: '', vigente: false, editar: '', novo: false, de: '' };
    expect(filtrosTabelasLigados(f)).toBe(false);
    expect(filtrosTabelasLigados({ ...f, tabela: 't1', filial: 'f1' })).toBe(false);
    expect(filtrosTabelasLigados({ ...f, q: 'pastilha' })).toBe(true);
    expect(filtrosTabelasLigados({ ...f, aba: 'escalonada' })).toBe(false);
    expect(filtrosTabelasLigados({ ...f, aba: 'escalonada', tabela: 't1' })).toBe(true);
    expect(filtrosTabelasLigados({ ...f, aba: 'escalonada', vigente: true })).toBe(true);
  });

  it('RN-CAT-20: tela de Tabela de Preços usa Modelo 1 com Código | Produto | Unidade | Qtd. na Emb. | Preço unitário | Ações, Definir preço próprio e SEM Origem do preço', () => {
    const fonte = readFileSync(new URL('../pages/tabelas-preco-page.tsx', import.meta.url), 'utf8');
    const blocoPrecos = fonte.slice(fonte.indexOf('function PrecosUnidade'), fonte.indexOf('function Escalonada'));
    for (const titulo of ["titulo: 'Código'", "titulo: 'Produto'", "titulo: 'Unidade'", "titulo: 'Qtd. na Emb.'", "titulo: 'Preço unitário'"]) {
      expect(blocoPrecos).toContain(titulo);
    }
    expect(blocoPrecos).toContain('Definir preço próprio');
    expect(blocoPrecos).toContain('acoes: acoesDaLinha');
    expect(blocoPrecos).not.toMatch(/Origem do pre/i);
    expect(blocoPrecos).not.toMatch(/#[0-9a-fA-F]{3,6}/);
  });
});
