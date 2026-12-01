import { describe, expect, it } from 'vitest';
import type { Transportadora } from '../../contracts';
import {
  buscaDaTelaTransportadoras,
  buscaDosFiltrosTransportadoras,
  corpoDoForm,
  formAlterado,
  FORM_VAZIO,
  lerFiltrosTransportadoras,
  lerJanelaTransportadoras,
  queryDosFiltrosTransportadoras,
  rascunhoDeDuplicar,
  subtituloDaJanela,
  transportadorasToCsv,
  validarForm,
} from './transportadoras';

describe('T-0061 / RN-VEN-16: formulário de transportadora', () => {
  it('RN-VEN-16: nome (2+) e CNPJ válido são obrigatórios; mensagens em português', () => {
    const e = validarForm(FORM_VAZIO);
    expect(e.nome).toMatch(/Informe o nome/);
    expect(e.documento).toMatch(/14 dígitos/);
    expect(validarForm({ ...FORM_VAZIO, nome: 'Rápido Norte', documento: '11.222.333/0001-82' }).documento).toMatch(/inválido/);
    expect(validarForm({ ...FORM_VAZIO, nome: 'Rápido Norte', documento: '11.222.333/0001-81' })).toEqual({});
  });
  it('o corpo da API sai com CNPJ só em dígitos e opcionais nulos', () => {
    expect(corpoDoForm({ nome: ' Rápido Norte ', documento: '11.222.333/0001-81', inscricao_estadual: '', telefone: ' 92 3000-0000 ' })).toEqual({ nome: 'Rápido Norte', documento: '11222333000181', inscricao_estadual: null, telefone: '92 3000-0000' });
  });
});

describe('filtros na URL e CSV das transportadoras', () => {
  it('lê e grava os filtros ignorando o que não faz sentido', () => {
    expect(lerFiltrosTransportadoras('?q=rapido&ativas=1')).toEqual({ q: 'rapido', ativas: '1' });
    expect(lerFiltrosTransportadoras('?ativas=2')).toEqual({ q: '', ativas: '' });
    expect(buscaDosFiltrosTransportadoras({ q: 'rapido', ativas: '1' })).toBe('?q=rapido&ativas=1');
    expect(buscaDosFiltrosTransportadoras({ q: '', ativas: '' })).toBe('');
    expect(queryDosFiltrosTransportadoras({ q: '', ativas: '1' })).toEqual({ ativas: '1' });
  });
  it('exporta CSV com CNPJ formatado e origem', () => {
    const t: Transportadora = { id: '11111111-1111-4111-8111-111111111111', nome: 'Rápido Norte', documento: '11222333000181', inscricao_estadual: null, telefone: '92 3000-0000', ativo: true, external_id: null, updated_at: '2026-11-02T10:00:00.000000Z' };
    const csv = transportadorasToCsv([t, { ...t, nome: 'Parada', ativo: false, external_id: 'ERP-9' }]);
    expect(csv).toContain('"Nome";"CNPJ";"Inscrição estadual";"Telefone";"Situação";"Origem"');
    expect(csv).toContain('"Rápido Norte";"11.222.333/0001-81";"";"92 3000-0000";"Ativa";"BKO"');
    expect(csv).toContain('"Parada";"11.222.333/0001-81";"";"92 3000-0000";"Inativa";"ERP"');
  });
});

const ID = '11111111-1111-4111-8111-111111111111';
const OUTRO = '22222222-2222-4222-8222-222222222222';
const BASE: Transportadora = { id: ID, nome: 'Rodoviária Norte Cargas', documento: '11222333000181', inscricao_estadual: '123456', telefone: '92 3000-0000', ativo: true, external_id: 'ERP-1', updated_at: '2026-11-02T10:00:00.000000Z' };

describe('T-0213 / RN-VEN-16: janela do cadastro na URL', () => {
  it('lê ?editar=<id>, ?novo=1 e ?novo=1&de=<id>; id que não é UUID é ignorado', () => {
    expect(lerJanelaTransportadoras(`?editar=${ID}`)).toEqual({ tipo: 'editar', id: ID });
    expect(lerJanelaTransportadoras('?novo=1')).toEqual({ tipo: 'novo', de: '' });
    expect(lerJanelaTransportadoras(`?novo=1&de=${OUTRO}`)).toEqual({ tipo: 'novo', de: OUTRO });
    expect(lerJanelaTransportadoras('?novo=1&de=abc')).toEqual({ tipo: 'novo', de: '' });
    expect(lerJanelaTransportadoras('?editar=abc')).toBeNull();
    expect(lerJanelaTransportadoras('?novo=0')).toBeNull();
    expect(lerJanelaTransportadoras('')).toBeNull();
  });
  it('editar vale mais que novo quando os dois vêm na URL', () => {
    expect(lerJanelaTransportadoras(`?novo=1&editar=${ID}`)).toEqual({ tipo: 'editar', id: ID });
  });
  it('grava filtros e janela juntos, sem perder um ao mudar o outro', () => {
    const f = { q: 'norte', ativas: '1' as const };
    expect(buscaDaTelaTransportadoras(f, null)).toBe('?q=norte&ativas=1');
    expect(buscaDaTelaTransportadoras(f, { tipo: 'editar', id: ID })).toBe(`?q=norte&ativas=1&editar=${ID}`);
    expect(buscaDaTelaTransportadoras({ q: '', ativas: '' }, { tipo: 'novo', de: '' })).toBe('?novo=1');
    expect(buscaDaTelaTransportadoras({ q: '', ativas: '' }, { tipo: 'novo', de: OUTRO })).toBe(`?novo=1&de=${OUTRO}`);
    expect(lerJanelaTransportadoras(buscaDaTelaTransportadoras(f, { tipo: 'editar', id: ID }))).toEqual({ tipo: 'editar', id: ID });
    expect(lerFiltrosTransportadoras(buscaDaTelaTransportadoras(f, { tipo: 'editar', id: ID }))).toEqual(f);
  });
});

describe('T-0213 / RN-VEN-16: rascunho de Duplicar e alteração do formulário', () => {
  it('RN-VEN-16: duplicar copia nome, inscrição e telefone e zera o CNPJ (único no tenant)', () => {
    expect(rascunhoDeDuplicar(BASE)).toEqual({ nome: 'Rodoviária Norte Cargas', documento: '', inscricao_estadual: '123456', telefone: '92 3000-0000' });
    // o rascunho não carrega o código do ERP: o formulário nem tem esse campo
    expect(Object.keys(rascunhoDeDuplicar(BASE))).not.toContain('external_id');
    expect(validarForm(rascunhoDeDuplicar(BASE)).documento).toMatch(/14 dígitos/);
  });
  it('formAlterado ignora espaços nas pontas e diz se há o que descartar', () => {
    const f = { nome: 'Rápido', documento: '11.222.333/0001-81', inscricao_estadual: '', telefone: '' };
    expect(formAlterado(f, { ...f })).toBe(false);
    expect(formAlterado(f, { ...f, nome: ' Rápido ' })).toBe(false);
    expect(formAlterado(f, { ...f, telefone: '92' })).toBe(true);
  });
  it('subtítulo da janela: só a identificação (CNPJ), vazia em registro novo', () => {
    expect(subtituloDaJanela(null, FORM_VAZIO)).toBeUndefined();
    expect(subtituloDaJanela(BASE.id, { ...FORM_VAZIO, documento: '11222333000181' })).toBe('CNPJ 11.222.333/0001-81');
    expect(subtituloDaJanela(BASE.id, FORM_VAZIO)).toBeUndefined();
  });
});
