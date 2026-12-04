import { describe, expect, it } from 'vitest';
import {
  empresaAtivaParaSelecao,
  escolherEmpresaInicial,
  ordenarEmpresasPtBr,
  type EmpresaParaSelecao,
} from './empresa-inicial';

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';
const ID_C = '33333333-3333-4333-8333-333333333333';
const ID_INATIVA = '44444444-4444-4444-8444-444444444444';

const EMPRESAS: EmpresaParaSelecao[] = [
  { id: ID_C, codigo: 'C01', razao_social: 'Zebra Peças Ltda', status: 'ativo' },
  { id: ID_B, codigo: 'B01', razao_social: 'Águia Distribuidora', status: 'ativo' },
  { id: ID_A, codigo: 'A01', razao_social: 'Alpha Autopeças', status: 'ativo' },
  { id: ID_INATIVA, codigo: 'I01', razao_social: 'AA Suspensa', status: 'suspenso' },
];

describe('empresa-inicial (T-0226, RN-CORE-98)', () => {
  it('RN-CORE-98: ordena empresas em ordem alfabética pt-BR (acento e maiúsculas)', () => {
    const ord = ordenarEmpresasPtBr(EMPRESAS.filter(empresaAtivaParaSelecao));
    expect(ord.map((e) => e.id)).toEqual([ID_B, ID_A, ID_C]);
  });

  it('T-0226 / RN-CORE-98: super_admin usa ultimaEmpresaId quando ativa', () => {
    const r = escolherEmpresaInicial({ empresas: EMPRESAS, ultimaEmpresaId: ID_C });
    expect(r).toEqual({ id: ID_C, codigo: 'C01', nome: 'Zebra Peças Ltda' });
  });

  it('T-0226 / RN-CORE-98: super_admin cai na 1ª ativa em ordem pt-BR quando ultimaEmpresaId está ausente, inativa ou inválida', () => {
    expect(escolherEmpresaInicial({ empresas: EMPRESAS, ultimaEmpresaId: null })?.id).toBe(ID_B);
    expect(escolherEmpresaInicial({ empresas: EMPRESAS, ultimaEmpresaId: ID_INATIVA })?.id).toBe(ID_B);
    expect(escolherEmpresaInicial({ empresas: EMPRESAS, ultimaEmpresaId: 'nao-uuid' })?.id).toBe(ID_B);
  });

  it('T-0226: aceita lista já ordenada e devolve null sem empresas ativas', () => {
    const ativas = ordenarEmpresasPtBr(EMPRESAS.filter(empresaAtivaParaSelecao));
    expect(escolherEmpresaInicial({ empresas: ativas, ultimaEmpresaId: ID_A, jaOrdenadas: true })?.id).toBe(ID_A);
    expect(escolherEmpresaInicial({ empresas: [{ id: ID_INATIVA, codigo: 'I01', status: 'suspenso' }] })).toBeNull();
    expect(escolherEmpresaInicial({ empresas: [] })).toBeNull();
  });
});
