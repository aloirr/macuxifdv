import { describe, expect, it } from 'vitest';
import { rotuloDaConfirmacao, tituloDaConfirmacao } from './confirmar-exclusao';
import { tituloDoVazio } from './lista-cadastro';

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
