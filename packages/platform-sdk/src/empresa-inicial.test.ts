import { describe, expect, it } from 'vitest';
import {
  empresaAtivaParaSelecao,
  empresaAutorizadaNoAcesso,
  escolherEmpresaInicial,
  ordenarEmpresasPtBr,
  validarEmpresaPadraoParaUsuario,
  type EmpresaParaSelecao,
} from './empresa-inicial';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const ID_3 = '33333333-3333-4333-8333-333333333333';
const ID_OUTRO = '99999999-9999-4999-8999-999999999999';

const EMPRESAS: EmpresaParaSelecao[] = [
  { id: ID_1, codigo: 'AM0002', razao_social: 'Zebra Comércio Ltda', status: 'ativo' },
  { id: ID_2, codigo: 'AM0001', razao_social: 'Águia Distribuidora', status: 'ativo' },
  { id: ID_3, codigo: 'AM0003', razao_social: 'Abaeté Suspensa', status: 'suspenso' },
];

describe('empresa-inicial (pt-BR e autorização explícita)', () => {
  it('ordena em ordem alfabética pt-BR ignorando acento e caixa', () => {
    const ordenadas = ordenarEmpresasPtBr([
      { id: ID_1, codigo: 'C3', nome: 'Óleo Norte' },
      { id: ID_2, codigo: 'C1', nome: 'agua Boa' },
      { id: ID_3, codigo: 'C2', nome: 'Beta' },
    ]);
    expect(ordenadas.map((e) => e.nome)).toEqual(['agua Boa', 'Beta', 'Óleo Norte']);
  });

  it('filtra empresas inativas/suspensas para seleção automática', () => {
    expect(empresaAtivaParaSelecao({ status: 'ativo' })).toBe(true);
    expect(empresaAtivaParaSelecao({ status: undefined })).toBe(true);
    expect(empresaAtivaParaSelecao({ status: 'suspenso' })).toBe(false);
    expect(empresaAtivaParaSelecao({ status: 'encerrado' })).toBe(false);
  });

  it('super_admin: usa ultimaEmpresaId quando ativa; senão faz fallback para 1ª empresa ativa pt-BR', () => {
    expect(escolherEmpresaInicial({ tipo: 'super_admin', empresas: EMPRESAS, ultimaEmpresaId: ID_1 })).toEqual({
      id: ID_1,
      codigo: 'AM0002',
      nome: 'Zebra Comércio Ltda',
    });
    // Águia Distribuidora (ID_2) vence Zebra (ID_1); Abaeté Suspensa (ID_3) fica de fora
    expect(escolherEmpresaInicial({ tipo: 'super_admin', empresas: EMPRESAS, ultimaEmpresaId: ID_3 })).toEqual({
      id: ID_2,
      codigo: 'AM0001',
      nome: 'Águia Distribuidora',
    });
    expect(escolherEmpresaInicial({ tipo: 'super_admin', empresas: EMPRESAS, ultimaEmpresaId: ID_OUTRO })).toEqual({
      id: ID_2,
      codigo: 'AM0001',
      nome: 'Águia Distribuidora',
    });
    expect(escolherEmpresaInicial({ tipo: 'super_admin', empresas: [EMPRESAS[2]!], ultimaEmpresaId: ID_3 })).toBeNull();
  });

  it('usuário/admin_cliente: nunca usa empresa_padrao_id de outro tenant não autorizado e cai para 1ª autorizada pt-BR', () => {
    const autorizadas = [EMPRESAS[0]!, EMPRESAS[1]!];
    expect(escolherEmpresaInicial({ tipo: 'admin_cliente', empresas: autorizadas, empresaPadraoId: ID_1 })).toEqual({
      id: ID_1,
      codigo: 'AM0002',
      nome: 'Zebra Comércio Ltda',
    });
    // Tentativa de apontar para ID_OUTRO (tenant alheio) ou ID_3 (suspensa) é ignorada -> fallback seguro pt-BR
    expect(escolherEmpresaInicial({ tipo: 'usuario', empresas: autorizadas, empresaPadraoId: ID_OUTRO })).toEqual({
      id: ID_2,
      codigo: 'AM0001',
      nome: 'Águia Distribuidora',
    });
    expect(escolherEmpresaInicial({ tipo: 'admin_cliente', empresas: autorizadas, empresaPadraoId: ID_3 })).toEqual({
      id: ID_2,
      codigo: 'AM0001',
      nome: 'Águia Distribuidora',
    });
    expect(escolherEmpresaInicial({ tipo: 'admin_cliente', empresas: [], empresaPadraoId: ID_1 })).toBeNull();
  });

  it('validarEmpresaPadraoParaUsuario exige autorização explícita ao gravar empresa_padrao_id', () => {
    const autorizadas = [EMPRESAS[0]!, EMPRESAS[2]!];
    expect(empresaAutorizadaNoAcesso(ID_1, autorizadas)).toBe(true);
    expect(empresaAutorizadaNoAcesso(ID_1.toUpperCase(), autorizadas)).toBe(true);
    expect(empresaAutorizadaNoAcesso('nao-eh-uuid', autorizadas)).toBe(false);
    expect(empresaAutorizadaNoAcesso(ID_3, autorizadas)).toBe(false);
    expect(empresaAutorizadaNoAcesso(ID_OUTRO, autorizadas)).toBe(false);
    expect(validarEmpresaPadraoParaUsuario(null, autorizadas)).toEqual({ ok: true, empresaPadraoId: null });
    expect(validarEmpresaPadraoParaUsuario(ID_1, autorizadas)).toEqual({ ok: true, empresaPadraoId: ID_1 });
    expect(validarEmpresaPadraoParaUsuario(ID_1.toUpperCase(), autorizadas)).toEqual({ ok: true, empresaPadraoId: ID_1 });
    expect(validarEmpresaPadraoParaUsuario('invalido', autorizadas)).toMatchObject({ ok: false, codigo: 'EMPRESA_NAO_PERMITIDA' });
    expect(validarEmpresaPadraoParaUsuario(ID_OUTRO, autorizadas)).toMatchObject({ ok: false, codigo: 'EMPRESA_NAO_PERMITIDA' });
    expect(validarEmpresaPadraoParaUsuario(ID_3, autorizadas)).toMatchObject({ ok: false, codigo: 'EMPRESA_NAO_PERMITIDA' });
  });
});
