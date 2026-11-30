import { describe, expect, it } from 'vitest';
import {
  acoesDaCarteira,
  corpoDoVinculo,
  filtrarCarteira,
  linhaSemVendedor,
  TEXTO_VINCULO_SALVO,
} from './carteira-cadastro';

const U = '00000000-0000-4000-8000-0000000000aa';
const C = '00000000-0000-4000-8000-0000000000c1';

const item = (p: Record<string, unknown> = {}) => ({
  id: C,
  nome: 'Mercadinho Boa Vista',
  razao_social: 'Silva & Filhos Ltda',
  external_id: 'C5007',
  codigo_fdv: '00012',
  documento: '11222333000181',
  cidade: 'Boa Vista',
  bairro: 'Centro',
  lat: -2.8,
  lng: -60.6,
  ultima_compra_em: null,
  carteira_id: '00000000-0000-4000-8000-0000000000d1',
  papel: 'vendedor' as const,
  frequencia_semanas: null,
  dia_semana: null,
  ...p,
});

describe('RF-CORE-02 (F6, T-0213): ações da linha da Carteira', () => {
  it('F6: a linha não tem Editar; a única ação escrita é Retirar, para quem tem carteira.editar', () => {
    expect(acoesDaCarteira(item(), true)).toEqual({ retirar: true, editarNaLinha: true });
  });
  it('RN-CORE-04: sem carteira.editar não há Retirar e frequência e dia ficam só leitura (a API revalida)', () => {
    expect(acoesDaCarteira(item(), false)).toEqual({ retirar: false, editarNaLinha: false });
  });
  it('RF-CORE-02: sem vínculo (carteira_id ausente) não há o que retirar', () => {
    expect(acoesDaCarteira(item({ carteira_id: undefined }), true).retirar).toBe(false);
  });
});

describe('RN-CORE-04 (RF-CORE-02): corpo do vínculo', () => {
  it('RF-CORE-02: sem frequência o dia fica vazio; com frequência e sem dia, segunda', () => {
    expect(corpoDoVinculo({ cliente_id: C, usuario_id: U, papel: 'vendedor', frequencia: null, dia: 3 })).toEqual({ cliente_id: C, usuario_id: U, papel: 'vendedor', frequencia_semanas: null, dia_semana: null });
    expect(corpoDoVinculo({ cliente_id: C, usuario_id: U, papel: 'promotor', frequencia: 2, dia: null })).toEqual({ cliente_id: C, usuario_id: U, papel: 'promotor', frequencia_semanas: 2, dia_semana: 1 });
  });
  it('F7: aviso depois de salvar é "Vínculo salvo"', () => {
    expect(TEXTO_VINCULO_SALVO).toBe('Vínculo salvo');
  });
});

describe('F2 (T-0213): busca na carteira', () => {
  const itens = [item(), item({ id: 'b', nome: 'Padaria Central', razao_social: 'Pão Quente ME', external_id: 'C9', codigo_fdv: '00099', documento: null, cidade: 'Rorainópolis' })];
  it('acha por nome, razão social, código ERP ou FDV, sem distinguir caixa nem acento', () => {
    expect(filtrarCarteira(itens, 'padaria').map((c) => c.id)).toEqual(['b']);
    expect(filtrarCarteira(itens, 'silva filhos').map((c) => c.id)).toEqual([C]);
    expect(filtrarCarteira(itens, 'C5007').map((c) => c.id)).toEqual([C]);
    expect(filtrarCarteira(itens, '00099').map((c) => c.id)).toEqual(['b']);
  });
  it('acha pela cidade e pelo documento; busca vazia devolve tudo', () => {
    expect(filtrarCarteira(itens, 'roraino').map((c) => c.id)).toEqual(['b']);
    expect(filtrarCarteira(itens, '11.222.333/0001-81').map((c) => c.id)).toEqual([C]);
    expect(filtrarCarteira(itens, ' ')).toHaveLength(2);
  });
});

describe('RN-CORE-89 (T-0214, §6): filtro "Sem vendedor" da Carteira', () => {
  it('a linha usa o nome fantasia, ou a razão social quando não há', () => {
    const base = { id: C, documento: null, razao_social: 'Silva & Filhos Ltda', nome_fantasia: 'Padaria Boa Vista', segmento: null, cidade: 'Parintins', uf: 'AM', ativo: true, bloqueado: false, vencidos_qtd: 0 };
    expect(linhaSemVendedor(base).nome).toBe('Padaria Boa Vista');
    expect(linhaSemVendedor({ ...base, nome_fantasia: null }).nome).toBe('Silva & Filhos Ltda');
    expect(linhaSemVendedor(base).external_id).toBeNull();
  });
});
