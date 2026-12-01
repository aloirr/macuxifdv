import { describe, expect, it } from 'vitest';
import {
  acoesDaFilial,
  corpoDaFilial,
  errosDaFilial,
  errosVisiveisDaFilial,
  filtrarFiliais,
  filialAlterada,
  janelaDaFilialNaUrl,
  rascunhoDaFilial,
  rascunhoVazio,
  TEXTO_FILIAL_SALVA,
  type FilialRascunho,
} from './filial-cadastro';

const ID = '00000000-0000-4000-8000-000000000001';

const completo = (): FilialRascunho => ({
  ...rascunhoVazio(ID),
  codigo: 'BV01',
  nome: 'Boa Vista',
  cidade: 'Boa Vista',
  uf: 'RR',
  cnpj: '11.222.333/0001-81',
  logradouro: 'Av. Principal',
  numero: '100',
  bairro: 'Centro',
  cep: '69301-000',
});

const filial = (p: Partial<{ id: string; padrao: boolean; ativo: boolean; clientes_ativos: number; external_id: string | null }> = {}) => ({
  id: ID,
  codigo: 'RO02',
  nome: 'Rorainópolis',
  cidade: 'Rorainópolis',
  uf: 'RR',
  cnpj: '11222333000181',
  logradouro: 'Rua A',
  numero: '1',
  complemento: null,
  bairro: 'Centro',
  cep: '69373000',
  telefone: null,
  padrao: false,
  ativo: true,
  clientes_ativos: 0,
  external_id: null,
  incompleta: false,
  ...p,
});

describe('RN-CORE-39 (T-0213): ações da linha de Filiais', () => {
  it('RN-CORE-39: sem filial.editar não há Editar nem Ações (o botão some; a API revalida)', () => {
    expect(acoesDaFilial(filial(), false)).toEqual({ editar: false, extras: [] });
  });

  it('RN-CORE-39: a filial padrão só tem Editar (não se inativa nem se exclui)', () => {
    expect(acoesDaFilial(filial({ padrao: true, clientes_ativos: 12 }), true)).toEqual({ editar: true, extras: [] });
  });

  it('RN-CORE-39: filial ativa sem cliente: Tornar padrão e Excluir (a API só apaga sem cliente ativo)', () => {
    expect(acoesDaFilial(filial({ clientes_ativos: 0 }), true)).toEqual({ editar: true, extras: ['tornar_padrao', 'excluir'] });
  });

  it('F4: filial ativa com cliente (movimento): Excluir vira Inativar', () => {
    expect(acoesDaFilial(filial({ clientes_ativos: 3 }), true)).toEqual({ editar: true, extras: ['tornar_padrao', 'inativar'] });
  });

  it('F10: filial inativa: Editar e só Reativar (ação escrita, sem Tornar padrão: a padrão precisa estar ativa)', () => {
    expect(acoesDaFilial(filial({ ativo: false }), true)).toEqual({ editar: true, extras: ['reativar'] });
  });
});

describe('RN-CORE-39 (T-0159): formulário da filial', () => {
  it('RN-CORE-39: filial nova começa em branco e cadastro completo não tem erro', () => {
    expect(Object.keys(errosDaFilial(rascunhoVazio(ID))).sort()).toEqual(['bairro', 'cep', 'cidade', 'cnpj', 'codigo', 'logradouro', 'nome', 'numero', 'uf']);
    expect(errosDaFilial(completo())).toEqual({});
  });

  it('RN-CORE-39: CNPJ e CEP inválidos recusam com a ação seguinte; complemento e telefone são opcionais', () => {
    const e = errosDaFilial({ ...completo(), cnpj: '11.222.333/0001-80', cep: '123' });
    expect(e.cnpj).toBe('CNPJ inválido. Confira os 14 dígitos.');
    expect(e.cep).toBe('CEP inválido. Informe os 8 dígitos.');
    expect(e.complemento).toBeUndefined();
    expect(e.telefone).toBeUndefined();
  });

  it('RN-CORE-39: antes de tentar salvar só aparece o erro de CNPJ ou CEP já digitado; depois de tentar, todos', () => {
    const vazio = rascunhoVazio(ID);
    expect(errosVisiveisDaFilial(vazio, false)).toEqual({});
    expect(Object.keys(errosVisiveisDaFilial(vazio, true))).toHaveLength(9);
    expect(Object.keys(errosVisiveisDaFilial({ ...vazio, cnpj: '123' }, false))).toEqual(['cnpj']);
  });

  it('RN-CORE-39: criar manda o id do aparelho e os campos; editar manda a situação atual, sem padrao', () => {
    const novo = corpoDaFilial(completo());
    expect(novo).toMatchObject({ id: ID, codigo: 'BV01', cnpj: '11.222.333/0001-81' });
    expect('ativo' in novo).toBe(false);
    const edicao = corpoDaFilial({ ...rascunhoDaFilial(filial({ ativo: false })) });
    expect(edicao).toMatchObject({ codigo: 'RO02', ativo: false });
    expect('id' in edicao).toBe(false);
    expect('padrao' in edicao).toBe(false);
  });

  it('RN-CORE-39: o rascunho da filial existente traz nulos como texto vazio e marca a que veio do ERP', () => {
    const r = rascunhoDaFilial(filial({ external_id: 'F01' }));
    expect(r).toMatchObject({ existente: true, complemento: '', telefone: '', doErp: true });
    expect(rascunhoDaFilial(filial()).doErp).toBe(false);
  });

  it('F7: alterado só quando algum campo mudou (pede "Descartar as alterações?")', () => {
    const original = rascunhoDaFilial(filial());
    expect(filialAlterada(original, original)).toBe(false);
    expect(filialAlterada({ ...original, nome: 'Outro' }, original)).toBe(true);
  });

  it('F7: aviso depois de salvar é "Filial salva"', () => {
    expect(TEXTO_FILIAL_SALVA).toBe('Filial salva');
  });
});

describe('F11 (T-0213): ?editar e ?novo da URL de Filiais', () => {
  const lista = [filial()];
  it('?editar com id existente abre a janela de edição', () => {
    expect(janelaDaFilialNaUrl({ editar: ID, novo: null }, lista, true)).toEqual({ tipo: 'editar', id: ID });
  });
  it('?novo=1 abre a janela de nova filial; ?de é ignorado (Filiais não duplica)', () => {
    expect(janelaDaFilialNaUrl({ editar: null, novo: '1' }, lista, true)).toEqual({ tipo: 'novo' });
  });
  it('id inexistente: sem janela e aviso curto', () => {
    expect(janelaDaFilialNaUrl({ editar: 'x', novo: null }, lista, true)).toEqual({ tipo: 'aviso', texto: 'Filial não encontrada.' });
  });
  it('sem filial.editar: sem janela e aviso curto', () => {
    expect(janelaDaFilialNaUrl({ editar: ID, novo: null }, lista, false)).toEqual({ tipo: 'aviso', texto: 'Você não tem permissão para editar filiais.' });
    expect(janelaDaFilialNaUrl({ editar: null, novo: '1' }, lista, false).tipo).toBe('aviso');
  });
  it('sem parâmetro: nada a abrir', () => {
    expect(janelaDaFilialNaUrl({ editar: null, novo: null }, lista, true)).toEqual({ tipo: 'nenhuma' });
  });
});

describe('F2 (T-0213): busca da lista de Filiais', () => {
  const itens = [filial({ id: 'a' }), { ...filial({ id: 'b' }), codigo: 'BV01', nome: 'Boa Vista', cidade: 'Boa Vista', cnpj: '01234567000189' }];
  it('acha por código, nome ou cidade, sem distinguir caixa nem acento', () => {
    expect(filtrarFiliais(itens, 'roraino').map((f) => f.id)).toEqual(['a']);
    expect(filtrarFiliais(itens, 'bv01').map((f) => f.id)).toEqual(['b']);
  });
  it('acha pelo CNPJ com ou sem máscara; busca vazia devolve tudo', () => {
    expect(filtrarFiliais(itens, '01.234.567/0001-89').map((f) => f.id)).toEqual(['b']);
    expect(filtrarFiliais(itens, '  ')).toHaveLength(2);
  });
});
