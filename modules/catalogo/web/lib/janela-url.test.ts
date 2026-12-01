import { describe, expect, it } from 'vitest';
import { buscaComJanela, chaveDaJanela, JANELA_FECHADA, lerJanelaDaUrl } from './janela-url';

const A = '3f2b8c1e-5d4a-4b7e-9c10-0a1b2c3d4e5f';
const B = '9a8b7c6d-1e2f-4a3b-8c5d-6e7f8091a2b3';

describe('janela de cadastro pela URL (T-0213)', () => {
  it('T-0213: ?editar=<id> abre a edição; id que não é UUID não abre', () => {
    expect(lerJanelaDaUrl(`?editar=${A}`)).toEqual({ tipo: 'editar', id: A });
    expect(lerJanelaDaUrl('?editar=abc')).toEqual(JANELA_FECHADA);
    expect(lerJanelaDaUrl('')).toEqual(JANELA_FECHADA);
  });
  it('T-0213: ?novo=1 abre o cadastro novo e ?novo=1&de=<id> abre o Duplicar; "de" sem "novo" não abre nada', () => {
    expect(lerJanelaDaUrl('?novo=1')).toEqual({ tipo: 'novo', de: null });
    expect(lerJanelaDaUrl(`?novo=1&de=${B}`)).toEqual({ tipo: 'novo', de: B });
    expect(lerJanelaDaUrl('?novo=1&de=xx')).toEqual({ tipo: 'novo', de: null });
    expect(lerJanelaDaUrl(`?de=${B}`)).toEqual(JANELA_FECHADA);
    expect(lerJanelaDaUrl('?novo=0')).toEqual(JANELA_FECHADA);
  });
  it('T-0213: editar vale mais que novo quando os dois vêm na URL', () => {
    expect(lerJanelaDaUrl(`?novo=1&editar=${A}`)).toEqual({ tipo: 'editar', id: A });
  });
  it('T-0213: abrir a janela preserva filtros e busca; fechar tira só os parâmetros da janela', () => {
    expect(buscaComJanela('?situacao=todas&q=freio', { tipo: 'editar', id: A })).toBe(`?situacao=todas&q=freio&editar=${A}`);
    expect(buscaComJanela(`?situacao=todas&q=freio&editar=${A}`, JANELA_FECHADA)).toBe('?situacao=todas&q=freio');
    expect(buscaComJanela(`?novo=1&de=${B}`, JANELA_FECHADA)).toBe('');
  });
  it('T-0213: trocar de janela não deixa parâmetro velho (novo + de não sobra em editar)', () => {
    expect(buscaComJanela(`?novo=1&de=${B}`, { tipo: 'editar', id: A })).toBe(`?editar=${A}`);
    expect(buscaComJanela(`?editar=${A}`, { tipo: 'novo', de: B })).toBe(`?novo=1&de=${B}`);
    expect(buscaComJanela('?q=x', { tipo: 'novo', de: null })).toBe('?q=x&novo=1');
  });
  it('T-0213: a chave da janela muda com o registro (outro formulário, outro estado)', () => {
    expect(chaveDaJanela(JANELA_FECHADA)).toBe('fechada');
    expect(chaveDaJanela({ tipo: 'novo', de: null })).toBe('novo');
    expect(chaveDaJanela({ tipo: 'novo', de: B })).toBe(`novo:${B}`);
    expect(chaveDaJanela({ tipo: 'editar', id: A })).toBe(`editar:${A}`);
  });
});
