import { completarCnpj } from '@macuxi/comum/documento';
import { describe, expect, it } from 'vitest';
import { recusarFiliaisEmConflito } from './filial-conflito';

const CNPJ_A = completarCnpj('123456780001');
const CNPJ_B = completarCnpj('123456780002');

const linha = (indice: number, external_id: string, registro: Record<string, unknown>) => ({ indice, external_id, registro });

describe('CICLO-02/03 / RN-CORE-39: recusa de filial conflitante na entrada do Hub (Monitor de Integração)', () => {
  it('RN-CORE-39: ignora outras entidades e permite reconciliação de filial sem external_id', () => {
    const core = [{ id: 'f-1', codigo: '0001', external_id: null, cnpj: null }];
    expect(recusarFiliaisEmConflito('cliente', [linha(0, 'C-1', { codigo: '0001' })], core).erros).toEqual([]);
    const r = recusarFiliaisEmConflito('filial', [linha(0, 'ERP-01', { codigo: '0001', nome: 'Matriz' })], core);
    expect(r.erros).toEqual([]);
    expect(r.aceitas).toHaveLength(1);
  });

  it('CICLO-02/03 / RN-CORE-39: código 0002 já ocupado por outro external_id vira erro formal regra_invalida reprocessável', () => {
    const core = [{ id: 'f-2', codigo: '0002', external_id: 'ERP-ANTIGO', cnpj: CNPJ_A }];
    const r = recusarFiliaisEmConflito('filial', [linha(0, 'ERP-NOVO', { codigo: '0002', nome: 'Filial 02' }), linha(1, 'ERP-03', { codigo: '0003', nome: 'Filial 03' })], core);
    expect(r.aceitas.map((l) => l.external_id)).toEqual(['ERP-03']);
    expect(r.erros).toEqual([
      expect.objectContaining({
        indice: 0,
        external_id: 'ERP-NOVO',
        codigo: 'regra_invalida',
        campo: 'codigo',
        reprocessavel: true,
      }),
    ]);
    expect(r.erros[0]!.mensagem).toContain('0002');
    expect(r.erros[0]!.mensagem).toContain('ERP-ANTIGO');
  });

  it('CICLO-02/03 / RN-CORE-39: conflito de CNPJ recusa a linha sem expor o CNPJ na mensagem', () => {
    const core = [{ id: 'f-2', codigo: '0002', external_id: 'ERP-02', cnpj: CNPJ_A }];
    const r = recusarFiliaisEmConflito('filial', [linha(0, 'ERP-03', { codigo: '0003', nome: 'Filial 03', cnpj: CNPJ_A })], core);
    expect(r.aceitas).toEqual([]);
    expect(r.erros).toHaveLength(1);
    expect(r.erros[0]).toMatchObject({ codigo: 'regra_invalida', campo: 'cnpj', reprocessavel: true });
    expect(r.erros[0]!.mensagem).not.toContain(CNPJ_A);
  });

  it('CICLO-02/03 / RN-CORE-39: duas filiais ativas com o mesmo código e external_id distinto no mesmo lote recusam a segunda', () => {
    const r = recusarFiliaisEmConflito(
      'filial',
      [linha(0, 'ERP-A', { codigo: '0002', nome: 'Filial A', cnpj: CNPJ_A }), linha(1, 'ERP-B', { codigo: '0002', nome: 'Filial B', cnpj: CNPJ_B })],
      [],
    );
    expect(r.aceitas.map((l) => l.external_id)).toEqual(['ERP-A']);
    expect(r.erros).toHaveLength(1);
    expect(r.erros[0]).toMatchObject({ indice: 1, external_id: 'ERP-B', codigo: 'regra_invalida', campo: 'codigo', reprocessavel: true });
  });

  it('RN-CORE-39: linha inativa e atualização da própria filial passam normalmente', () => {
    const core = [{ id: 'f-2', codigo: '0002', external_id: 'ERP-02', cnpj: CNPJ_A }];
    const r = recusarFiliaisEmConflito(
      'filial',
      [linha(0, 'ERP-02', { codigo: '0002', nome: 'Filial 02 Atualizada', cnpj: CNPJ_A }), linha(1, 'ERP-OUTRA', { codigo: '0002', nome: 'Inativa', ativo: false })],
      core,
    );
    expect(r.erros).toEqual([]);
    expect(r.aceitas).toHaveLength(2);
  });
});
