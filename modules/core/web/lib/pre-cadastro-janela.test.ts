import { describe, expect, it } from 'vitest';
import { PreCadastroClienteSchema } from '../../contracts';
import { COLUNAS_FORMULARIO } from '../../app/lib/pre-cadastro-formulario';
import {
  ABAS_DA_JANELA,
  abaDaColuna,
  abaDoPrimeiroErro,
  acoesDaLinhaDoPreCadastro,
  corpoDoNovoPreCadastro,
  janelaDaUrl,
  LIMPAR_JANELA,
  podeEditarOPreCadastro,
  TEXTO_PRE_CADASTRO_SALVO,
} from './pre-cadastro-janela';

const ID = '3f1c2a52-3c1e-4f0a-9d49-7c4a5c0e1a11';
const url = (qs: string) => new URLSearchParams(qs);
const TUDO = { podeNovo: true, podeEditar: true } as const;

describe('RN-CORE-78: janela do pré-cadastro do BKO (T-0213)', () => {
  it('RN-CORE-78 / T-0237 / ACH-3B-17: abas Dados cadastrais (7) e Endereço (6) cobrem as 13 colunas do formulário sem repetir', () => {
    expect(ABAS_DA_JANELA.map((a) => [a.id, a.rotulo, a.colunas.length])).toEqual([['dados', 'Dados cadastrais', 7], ['endereco', 'Endereço', 6]]);
    const todas = ABAS_DA_JANELA.flatMap((a) => a.colunas);
    expect([...todas].sort()).toEqual([...COLUNAS_FORMULARIO].sort());
  });

  it('RN-CORE-78: a coluna marcada leva à aba dela e o primeiro erro escolhe a aba a abrir', () => {
    expect(abaDaColuna('razao_social')).toBe('dados');
    expect(abaDaColuna('porte')).toBe('dados');
    expect(abaDaColuna('uf')).toBe('endereco');
    expect(abaDoPrimeiroErro({ cep: 'Obrigatório' })).toBe('endereco');
    // a primeira coluna marcada na ordem da grade manda: documento (Dados) vem antes do CEP
    expect(abaDoPrimeiroErro({ cep: 'Obrigatório', documento: 'Inválido' })).toBe('dados');
    expect(abaDoPrimeiroErro({})).toBeNull();
  });

  it('RN-CORE-78: ?novo=1 abre o pré-cadastro novo e ?editar=<id> abre a correção; id inválido não abre nada', () => {
    expect(janelaDaUrl(url('novo=1'), TUDO)).toEqual({ tipo: 'novo' });
    expect(janelaDaUrl(url(`editar=${ID}`), TUDO)).toEqual({ tipo: 'editar', id: ID });
    expect(janelaDaUrl(url('editar=abc'), TUDO)).toBeNull();
    expect(janelaDaUrl(url('novo=0'), TUDO)).toBeNull();
    expect(janelaDaUrl(url(''), TUDO)).toBeNull();
    // o Duplicar não existe em Clientes (CPF/CNPJ é único): `de` não muda nada
    expect(janelaDaUrl(url(`novo=1&de=${ID}`), TUDO)).toEqual({ tipo: 'novo' });
  });

  it('RN-CORE-78: sem a permissão, o link direto não abre a janela', () => {
    expect(janelaDaUrl(url('novo=1'), { podeNovo: false, podeEditar: true })).toBeNull();
    expect(janelaDaUrl(url(`editar=${ID}`), { podeNovo: true, podeEditar: false })).toBeNull();
  });

  it('RN-CORE-78: fechar a janela apaga as três chaves da URL', () => {
    expect(LIMPAR_JANELA).toEqual({ novo: null, editar: null, de: null });
  });

  it('RN-CORE-78: Editar só aparece no pré-cadastro recusado e com a permissão de corrigir; o histórico fica sempre', () => {
    expect(acoesDaLinhaDoPreCadastro('recusado', { podeEditar: true })).toEqual({ editar: true, historico: true });
    expect(acoesDaLinhaDoPreCadastro('recusado', { podeEditar: false })).toEqual({ editar: false, historico: true });
    expect(acoesDaLinhaDoPreCadastro('reenviado', { podeEditar: true })).toEqual({ editar: false, historico: true });
    expect(acoesDaLinhaDoPreCadastro('aceito', { podeEditar: true })).toEqual({ editar: false, historico: true });
  });

  it('RN-CORE-78: a correção só vale para o cadastro ainda recusado (a API devolve 409 nos outros)', () => {
    expect(podeEditarOPreCadastro('recusado')).toBe(true);
    expect(podeEditarOPreCadastro('pendente')).toBe(false);
    expect(podeEditarOPreCadastro('aprovado')).toBe(false);
  });

  it('RN-CORE-78 / T-0237: o corpo do novo vai com origem bko, IE ISENTO, porte e o documento só com dígitos, e passa pelo contrato', () => {
    const corpo = corpoDoNovoPreCadastro(ID, { razao_social: 'Mercado Bom Preço', documento: '11.222.333/0001-81', inscricao_estadual: 'ISENTO', porte: 'MEI', telefone: '(95) 99999-0000', cep: '69301-000', uf: 'rr' });
    expect(corpo).toMatchObject({ id: ID, origem: 'bko', razao_social: 'Mercado Bom Preço', documento: '11222333000181', inscricao_estadual: 'ISENTO', porte: 'MEI', telefone: '95999990000', cep: '69301000' });
    expect(corpo).not.toHaveProperty('revisao_base');
    expect(PreCadastroClienteSchema.safeParse(corpo).success).toBe(true);
  });

  it('RN-CORE-78: o aviso depois de salvar é "Pré-cadastro salvo"', () => {
    expect(TEXTO_PRE_CADASTRO_SALVO).toBe('Pré-cadastro salvo');
  });
});
