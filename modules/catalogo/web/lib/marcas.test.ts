import { describe, expect, it } from 'vitest';
import { acoesDaMarca, buscaDosFiltrosMarcas, FILTROS_MARCAS_PADRAO, filtrosMarcasLigados, formDaMarca, formMarcaAlterado, lerFiltrosMarcas, marcasParaCsv, nomeDaCopiaMarca, rascunhoDeDuplicarMarca } from './marcas';
import { LIMITE_NOME_MARCA, validarNomeMarca } from '../../domain/marcas-cadastro';

describe('BKO Marcas concorrentes (RN-CAT-13)', () => {
  it('RN-CAT-13: os filtros vão e voltam pela URL; o padrão (ativas, sem busca) não suja o endereço', () => {
    expect(lerFiltrosMarcas('')).toEqual({ situacao: 'ativas', q: '' });
    expect(lerFiltrosMarcas('?situacao=todas&q=freio')).toEqual({ situacao: 'todas', q: 'freio' });
    expect(lerFiltrosMarcas('?situacao=xpto')).toEqual({ situacao: 'ativas', q: '' });
    expect(buscaDosFiltrosMarcas({ situacao: 'ativas', q: '' })).toBe('');
    expect(buscaDosFiltrosMarcas({ situacao: 'inativas', q: ' freio ' })).toBe('?situacao=inativas&q=freio');
  });
  it('RN-CAT-13: o CSV usa ; e CRLF, protege fórmula e mostra situação e referências', () => {
    const csv = marcasParaCsv([
      { id: 'a', nome: '=Freio', ativo: false, external_id: null, referencias: 3 },
      { id: 'b', nome: 'Pneu; Max', ativo: true, external_id: 'X1', referencias: 0 },
    ]);
    expect(csv.startsWith('﻿Marca;Situação;Referências;Código no ERP\r\n')).toBe(true);
    expect(csv).toContain("'=Freio;Inativa;3;");
    expect(csv).toContain('"Pneu; Max";Ativa;0;X1');
  });
  it('RN-CAT-13: "Limpar filtros" só aparece com situação diferente de ativas ou busca com texto', () => {
    expect(filtrosMarcasLigados(FILTROS_MARCAS_PADRAO)).toBe(false);
    expect(filtrosMarcasLigados({ situacao: 'ativas', q: '   ' })).toBe(false);
    expect(filtrosMarcasLigados({ situacao: 'ativas', q: 'freio' })).toBe(true);
    expect(filtrosMarcasLigados({ situacao: 'todas', q: '' })).toBe(true);
    expect(filtrosMarcasLigados({ situacao: 'inativas', q: '' })).toBe(true);
  });

  it('RN-CAT-13: Duplicar copia o nome com "(cópia)", zera o código do ERP e o id; o nome da cópia cabe nos 120 caracteres', () => {
    expect(rascunhoDeDuplicarMarca({ nome: 'Anauá' })).toEqual({ id: null, nome: 'Anauá (cópia)', external_id: '' });
    const longo = nomeDaCopiaMarca('A'.repeat(LIMITE_NOME_MARCA));
    expect(longo.length).toBeLessThanOrEqual(LIMITE_NOME_MARCA);
    expect(validarNomeMarca(longo).ok).toBe(true);
  });
  it('RN-CAT-13: editar leva o código do ERP para o formulário (vazio quando não há)', () => {
    expect(formDaMarca({ id: 'a', nome: 'Surumu', external_id: 'SU-03' })).toEqual({ id: 'a', nome: 'Surumu', external_id: 'SU-03' });
    expect(formDaMarca({ id: 'a', nome: 'Surumu', external_id: null }).external_id).toBe('');
  });
  it('T-0213: só nome ou código do ERP diferentes contam como alteração não salva', () => {
    const f = { id: null, nome: 'A', external_id: '' };
    expect(formMarcaAlterado(f, { ...f })).toBe(false);
    expect(formMarcaAlterado(f, { ...f, nome: 'B' })).toBe(true);
    expect(formMarcaAlterado(f, { ...f, external_id: 'X' })).toBe(true);
  });
  it('RN-CAT-13: ações da linha — Editar, Duplicar e Inativar (Reativar na inativa); marca não tem Excluir; sem permissão, nenhuma', () => {
    expect(acoesDaMarca({ ativo: true }, true)).toEqual({ principal: 'editar', extras: ['duplicar', 'inativar'] });
    expect(acoesDaMarca({ ativo: false }, true)).toEqual({ principal: 'editar', extras: ['duplicar', 'reativar'] });
    expect(acoesDaMarca({ ativo: true }, false)).toEqual({ principal: null, extras: [] });
  });
});
