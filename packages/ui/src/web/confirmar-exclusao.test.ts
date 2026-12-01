import { describe, expect, it } from 'vitest';
import { rotuloDaConfirmacao, tituloDaConfirmacao } from './confirmar-exclusao';
import { tituloDoVazio } from './lista-cadastro';
import { CLASSE_RESUMO_DA_LINHA, classeDaColunaCadastro } from './tabela-dados';

// T-0213 (componentes.md §5.7; manual da marca §4.3, F4 e F12).
describe('ConfirmarExclusao', () => {
  it('título com a ação e o nome', () => {
    expect(tituloDaConfirmacao('Inativar', 'a transportadora', 'Rodoviária Norte Cargas')).toBe('Inativar a transportadora Rodoviária Norte Cargas?');
    expect(tituloDaConfirmacao('Excluir', 'o sinônimo ', ' arroz agulhinha')).toBe('Excluir o sinônimo arroz agulhinha?');
  });
  it('botão com a ação; enquanto espera, o andamento', () => {
    expect(rotuloDaConfirmacao('Excluir')).toBe('Excluir');
    expect(rotuloDaConfirmacao('Inativar')).toBe('Inativar');
    expect(rotuloDaConfirmacao('Excluir', true)).toBe('Excluindo…');
    expect(rotuloDaConfirmacao('Inativar', true)).toBe('Inativando…');
  });
});

describe('ListaCadastro: vazio só com o título', () => {
  it('sem registro, o vazio; com busca ou filtro, o do filtro', () => {
    expect(tituloDoVazio(false, 'Nenhuma transportadora cadastrada', 'Nenhuma transportadora com esses filtros.')).toBe('Nenhuma transportadora cadastrada');
    expect(tituloDoVazio(true, 'Nenhuma transportadora cadastrada', 'Nenhuma transportadora com esses filtros.')).toBe('Nenhuma transportadora com esses filtros.');
    expect(tituloDoVazio(true, 'Nenhuma transportadora cadastrada')).toBe('Nenhuma transportadora cadastrada');
  });
});

describe('TabelaDados de cadastro: colunas', () => {
  const lista = (c: string) => c.split(/\s+/);
  it('texto quebra por palavra; documento e telefone não quebram', () => {
    expect(lista(classeDaColunaCadastro(0))).toEqual(expect.arrayContaining(['whitespace-normal', 'break-words']));
    expect(lista(classeDaColunaCadastro(2, 1, true))).toContain('whitespace-nowrap');
    expect(lista(classeDaColunaCadastro(2, 1, true))).not.toContain('break-words');
  });
  it('a primeira coluna (principal) aparece sempre; as outras somem no quadro estreito', () => {
    expect(classeDaColunaCadastro(0, 3)).not.toMatch(/hidden/);
    expect(lista(classeDaColunaCadastro(1))).toEqual(expect.arrayContaining(['hidden', '@lg/tabela:table-cell']));
    expect(lista(classeDaColunaCadastro(1, 2))).toContain('@2xl/tabela:table-cell');
    expect(lista(classeDaColunaCadastro(1, 3))).toContain('@5xl/tabela:table-cell');
  });
  it('o resumo embaixo do nome só aparece no quadro estreito, em 13 px ink-2', () => {
    expect(lista(CLASSE_RESUMO_DA_LINHA)).toEqual(expect.arrayContaining(['@lg/tabela:hidden', 'text-[13px]', 'text-ink-2']));
  });
});
