import { describe, expect, it } from 'vitest';
import { completarCnpj } from '@macuxi/comum/documento';
import { dadosFiscaisDoErp, decidirApagarFilial, decidirReconciliacaoFilialErp, faltasNoCadastroDaFilial, filialDoClienteDoErp, filialEfetiva, podeEditarFilialDoCliente, rotuloDaFilial, validarFilial, type FilialLike } from './filial';

const CNPJ = completarCnpj('123456780001');
const ENDERECO = { cnpj: CNPJ, logradouro: 'Av. Djalma Batista', numero: '1000', bairro: 'Chapada', cep: '69050-010' };
const F = (id: string, codigo: string, extra: Partial<FilialLike> = {}): FilialLike => ({ id, codigo, nome: `Filial ${codigo}`, cidade: 'Manaus', uf: 'AM', padrao: false, ativo: true, ...ENDERECO, ...extra });
const MANAUS = F('a', '0001', { padrao: true });
const BV = F('b', '0002', { cidade: 'Boa Vista', uf: 'RR' });
const INATIVA = F('c', '0003', { ativo: false });

describe('RN-CORE-39: filial efetiva do cliente', () => {
  it('RN-CORE-39: filial do cliente viva e ativa vale; senão a padrão', () => {
    expect(filialEfetiva('b', [MANAUS, BV]).id).toBe('b');
    expect(filialEfetiva(null, [MANAUS, BV]).id).toBe('a');
    expect(filialEfetiva(undefined, [MANAUS, BV]).id).toBe('a');
  });
  it('RN-CORE-39: filial apagada (fora da lista) ou inativa cai na padrão', () => {
    expect(filialEfetiva('zzz', [MANAUS, BV]).id).toBe('a');
    expect(filialEfetiva('c', [MANAUS, INATIVA]).id).toBe('a');
  });
  it('RN-CORE-39: sem filial padrão na lista é erro de dado (nunca devolve vazio)', () => {
    expect(() => filialEfetiva(null, [BV])).toThrow(/padrão/);
  });
});

describe('RN-CORE-39: cadastro da filial', () => {
  const nova = { id: 'n', codigo: '0004', nome: 'Santarém', cidade: 'Santarém', uf: 'pa', ...ENDERECO };
  it('RN-CORE-39: código, nome, cidade e UF obrigatórios; UF vira maiúscula', () => {
    const r = validarFilial(nova, [MANAUS, BV]);
    expect(r).toMatchObject({ ok: true, filial: { codigo: '0004', uf: 'PA' } });
    for (const campo of ['codigo', 'nome', 'cidade'] as const) {
      expect(validarFilial({ ...nova, [campo]: '  ' }, [MANAUS]), campo).toMatchObject({ ok: false, codigo: 'FILIAL_INVALIDA' });
    }
    expect(validarFilial({ ...nova, uf: 'XX' }, [MANAUS])).toMatchObject({ ok: false, codigo: 'FILIAL_INVALIDA' });
    expect(validarFilial({ ...nova, uf: '' }, [MANAUS])).toMatchObject({ ok: false, codigo: 'FILIAL_INVALIDA' });
  });
  it('RN-CORE-39: limites de tamanho (código 20, nome 80, cidade 80)', () => {
    expect(validarFilial({ ...nova, codigo: 'x'.repeat(21) }, [MANAUS])).toMatchObject({ ok: false });
    expect(validarFilial({ ...nova, nome: 'x'.repeat(81) }, [MANAUS])).toMatchObject({ ok: false });
    expect(validarFilial({ ...nova, cidade: 'x'.repeat(81) }, [MANAUS])).toMatchObject({ ok: false });
    expect(validarFilial({ ...nova, codigo: 'x'.repeat(20) }, [MANAUS]).ok).toBe(true);
  });
  it('RN-CORE-39: código único entre as vivas (sem diferenciar maiúscula); editar a si mesma não conta', () => {
    expect(validarFilial({ ...nova, codigo: '0002' }, [MANAUS, BV])).toMatchObject({ ok: false, codigo: 'FILIAL_DUPLICADA' });
    expect(validarFilial({ ...nova, id: 'b', codigo: '0002' }, [MANAUS, BV]).ok).toBe(true);
    expect(validarFilial({ ...nova, codigo: 'ab' }, [MANAUS, F('x', 'AB')])).toMatchObject({ ok: false, codigo: 'FILIAL_DUPLICADA' });
  });
});

describe('RN-CORE-39 (T-0159): CNPJ e endereço da filial', () => {
  const nova = { id: 'n', codigo: '0004', nome: 'Santarém', cidade: 'Santarém', uf: 'PA', ...ENDERECO, telefone: ' (93) 3000-0000 ' };
  it('RN-CORE-39: CNPJ e endereço completos passam; CNPJ e CEP viram só dígitos; telefone e complemento são opcionais', () => {
    expect(validarFilial(nova, [MANAUS])).toMatchObject({ ok: true, filial: { cnpj: CNPJ, cep: '69050010', telefone: '(93) 3000-0000', complemento: null } });
    const mascarado = `${CNPJ.slice(0, 2)}.${CNPJ.slice(2, 5)}.${CNPJ.slice(5, 8)}/${CNPJ.slice(8, 12)}-${CNPJ.slice(12)}`;
    expect(validarFilial({ ...nova, cnpj: mascarado }, [MANAUS])).toMatchObject({ ok: true, filial: { cnpj: CNPJ } });
  });
  it('RN-CORE-39: sem CNPJ ou sem endereço a filial não é cadastrada, e a mensagem diz o que falta', () => {
    for (const campo of ['cnpj', 'logradouro', 'numero', 'bairro', 'cep'] as const) {
      expect(validarFilial({ ...nova, [campo]: ' ' }, [MANAUS]), campo).toMatchObject({ ok: false, codigo: 'FILIAL_INVALIDA' });
    }
    expect(validarFilial({ ...nova, cnpj: '', bairro: '' }, [MANAUS])).toMatchObject({ ok: false, mensagem: expect.stringContaining('o CNPJ, o bairro') });
  });
  it('RN-CORE-39: CNPJ com dígito verificador errado ou repetido, e CEP curto, são recusados', () => {
    const errado = CNPJ.slice(0, 13) + (CNPJ.endsWith('0') ? '1' : '0');
    expect(validarFilial({ ...nova, cnpj: errado }, [MANAUS])).toMatchObject({ ok: false, mensagem: expect.stringContaining('CNPJ') });
    expect(validarFilial({ ...nova, cnpj: '11111111111111' }, [MANAUS]).ok).toBe(false);
    expect(validarFilial({ ...nova, cep: '123' }, [MANAUS])).toMatchObject({ ok: false, mensagem: expect.stringContaining('CEP') });
  });
  it('RN-CORE-39: mudar só situação (exigirCadastro: false) não exige o cadastro de filial antiga', () => {
    const antiga = F('z', '0009', { cnpj: null, logradouro: null, numero: null, bairro: null, cep: null });
    expect(validarFilial({ ...antiga, ativo: false }, [MANAUS, antiga], { exigirCadastro: false }).ok).toBe(true);
    expect(validarFilial({ ...antiga, ativo: false }, [MANAUS, antiga]).ok).toBe(false);
  });
  it('RN-CORE-39: carga do ERP só traz valor; CNPJ/CEP inválidos ficam de fora e são relatados; em branco não apaga', () => {
    expect(dadosFiscaisDoErp({ cnpj: CNPJ, cep: '69050-010', logradouro: ' Rua A ', numero: '', telefone: null })).toEqual({ dados: { cnpj: CNPJ, cep: '69050010', logradouro: 'Rua A' }, invalidos: [] });
    expect(dadosFiscaisDoErp({ cnpj: '123', cep: '1' })).toEqual({ dados: {}, invalidos: ['cnpj', 'cep'] });
  });
});

describe('RN-CORE-39: inativar e apagar a filial', () => {
  const edit = (id: string, ativo: boolean, clientesAtivos = 0) => validarFilial({ ...(id === 'a' ? MANAUS : BV), ativo }, [MANAUS, BV], { clientesAtivos });
  it('RN-CORE-39: a padrão não é inativada', () => {
    expect(edit('a', false)).toMatchObject({ ok: false, codigo: 'FILIAL_PADRAO' });
  });
  it('RN-CORE-39: filial com cliente ativo não é inativada ("Mude os clientes de filial antes de inativar.")', () => {
    expect(edit('b', false, 3)).toMatchObject({ ok: false, codigo: 'FILIAL_EM_USO', mensagem: 'Mude os clientes de filial antes de inativar.' });
    expect(edit('b', false, 0).ok).toBe(true);
    expect(edit('b', true, 3).ok).toBe(true);
  });
  it('RN-CORE-39: a padrão não se apaga; filial com cliente também não', () => {
    expect(decidirApagarFilial({ padrao: true }, 0)).toMatchObject({ ok: false, codigo: 'FILIAL_PADRAO' });
    expect(decidirApagarFilial({ padrao: false }, 2)).toMatchObject({ ok: false, codigo: 'FILIAL_EM_USO' });
    expect(decidirApagarFilial({ padrao: false }, 0)).toEqual({ ok: true });
  });
});

describe('RN-CORE-39: filial do cliente', () => {
  it('RN-CORE-39: cliente que veio do ERP (com external_id) não troca a filial no BKO; sem external_id troca', () => {
    expect(podeEditarFilialDoCliente({ external_id: 'C-1' })).toBe(false);
    expect(podeEditarFilialDoCliente({ external_id: null })).toBe(true);
    expect(podeEditarFilialDoCliente({ external_id: '' })).toBe(true);
  });
  it('RN-CORE-39: rótulo "0002 · Boa Vista/RR"; sem cidade, o código e o nome', () => {
    expect(rotuloDaFilial(BV)).toBe('0002 · Boa Vista/RR');
    expect(rotuloDaFilial(F('d', '0001', { cidade: null, uf: null, nome: 'Filial padrão' }))).toBe('0001 · Filial padrão');
  });
});

describe('RN-CORE-39: filial do cliente vinda do ERP', () => {
  it('RN-CORE-39: filial_external_id ausente não altera; nulo ou em branco = padrão; texto = a filial do ERP', () => {
    expect(filialDoClienteDoErp({})).toEqual({});
    expect(filialDoClienteDoErp({ filial_external_id: undefined })).toEqual({});
    expect(filialDoClienteDoErp({ filial_external_id: null })).toEqual({ filial_external_id: null });
    expect(filialDoClienteDoErp({ filial_external_id: '  ' })).toEqual({ filial_external_id: null });
    expect(filialDoClienteDoErp({ filial_external_id: ' F-02 ' })).toEqual({ filial_external_id: 'F-02' });
  });
});

describe('RN-CORE-39: filial completa (faltasNoCadastroDaFilial)', () => {
  it('RN-CORE-39: cadastro completo não tem falta; complemento e telefone são opcionais', () => {
    expect(faltasNoCadastroDaFilial(MANAUS)).toEqual([]);
  });
  it('RN-CORE-39: lista o que falta, com rótulo, na ordem do contrato (CNPJ, endereço, cidade, UF)', () => {
    expect(faltasNoCadastroDaFilial({ numero: '  ', cep: null, cidade: '', uf: null, cnpj: CNPJ, logradouro: 'Rua A', bairro: 'Centro' })).toEqual(['o número', 'o CEP', 'a cidade', 'a UF']);
  });
  it('RN-CORE-39: filial sem nenhum dado fiscal falta tudo', () => {
    expect(faltasNoCadastroDaFilial({ cidade: null, uf: null })).toHaveLength(7);
  });
});

describe('CICLO-02/03 / RN-CORE-39: reconciliação e conflito de filial vinda do ERP', () => {
  const f1 = { id: 'f-1', codigo: '0001', external_id: null };
  const f2 = { id: 'f-2', codigo: '0002', external_id: 'ERP-0002' };
  const f3 = { id: 'f-3', codigo: '0003', external_id: 'ERP-0003' };

  it('RN-CORE-39: sem correspondência insere; mesma própria sem conflito atualiza', () => {
    expect(decidirReconciliacaoFilialErp({})).toEqual({ acao: 'inserir' });
    expect(decidirReconciliacaoFilialErp({ propria: f2, doCodigo: f2, doCnpj: f2 })).toEqual({ acao: 'atualizar', id: 'f-2' });
  });

  it('CICLO-02/03 / RN-CORE-39: reconcilia deterministicamente filial sem external_id por código ou CNPJ', () => {
    expect(decidirReconciliacaoFilialErp({ doCodigo: f1 })).toEqual({ acao: 'reconciliar', id: 'f-1', por: 'codigo_sem_external_id' });
    expect(decidirReconciliacaoFilialErp({ doCodigo: { ...f1, external_id: '   ' } })).toEqual({ acao: 'reconciliar', id: 'f-1', por: 'codigo_sem_external_id' });
    expect(decidirReconciliacaoFilialErp({ doCnpj: f1 })).toEqual({ acao: 'reconciliar', id: 'f-1', por: 'cnpj_sem_external_id' });
  });

  it('CICLO-02/03 / RN-CORE-39: código já pertencente a outro external_id ou troca para código ocupado retorna conflito explícito', () => {
    expect(decidirReconciliacaoFilialErp({ doCodigo: f2 })).toEqual({
      acao: 'conflito',
      motivo: 'codigo_ja_em_uso',
      conflito_id: 'f-2',
      conflito_codigo: '0002',
      conflito_external_id: 'ERP-0002',
    });
    expect(decidirReconciliacaoFilialErp({ propria: f3, doCodigo: f1 })).toEqual({
      acao: 'conflito',
      motivo: 'codigo_ja_em_uso',
      conflito_id: 'f-1',
      conflito_codigo: '0001',
      conflito_external_id: null,
    });
  });

  it('CICLO-02/03 / RN-CORE-39: conflito de CNPJ com outra filial viva retorna conflito explícito', () => {
    expect(decidirReconciliacaoFilialErp({ doCnpj: f2 })).toEqual({
      acao: 'conflito',
      motivo: 'cnpj_ja_em_uso',
      conflito_id: 'f-2',
      conflito_codigo: '0002',
      conflito_external_id: 'ERP-0002',
    });
    expect(decidirReconciliacaoFilialErp({ doCodigo: f1, doCnpj: f2 })).toEqual({
      acao: 'conflito',
      motivo: 'cnpj_ja_em_uso',
      conflito_id: 'f-2',
      conflito_codigo: '0002',
      conflito_external_id: 'ERP-0002',
    });
    expect(decidirReconciliacaoFilialErp({ propria: f3, doCnpj: f2 })).toEqual({
      acao: 'conflito',
      motivo: 'cnpj_ja_em_uso',
      conflito_id: 'f-2',
      conflito_codigo: '0002',
      conflito_external_id: 'ERP-0002',
    });
  });

  it('CICLO-02/03 / RN-CORE-39: reconcilia deterministicamente outro external_id legado quando codigo e CNPJ normalizado válido (14 dígitos) coincidem', () => {
    const bvLegada = { id: 'f-bv', codigo: '0002', external_id: 'FIL-BV', cnpj: '11222333000181' };
    expect(
      decidirReconciliacaoFilialErp({
        doCodigo: bvLegada,
        doCnpj: bvLegada,
        cnpj: '11.222.333/0001-81',
      }),
    ).toEqual({ acao: 'reconciliar', id: 'f-bv', por: 'codigo_e_cnpj' });
    // Mesmo que doCodigo tenha CNPJ formatado no banco legado, normaliza ambos para 14 dígitos
    expect(
      decidirReconciliacaoFilialErp({
        doCodigo: { ...bvLegada, cnpj: '11.222.333/0001-81' },
        cnpj: '11222333000181',
      }),
    ).toEqual({ acao: 'reconciliar', id: 'f-bv', por: 'codigo_e_cnpj' });
  });

  it('CICLO-02/03 / RN-CORE-39: mantém conflito formal quando outro external_id tem mesmo código mas CNPJ diferente, ausente ou inválido', () => {
    const outroCnpj = completarCnpj('998887770001');
    const bvLegada = { id: 'f-bv', codigo: '0002', external_id: 'FIL-BV', cnpj: '11222333000181' };
    expect(decidirReconciliacaoFilialErp({ doCodigo: bvLegada, cnpj: outroCnpj })).toEqual({
      acao: 'conflito',
      motivo: 'codigo_ja_em_uso',
      conflito_id: 'f-bv',
      conflito_codigo: '0002',
      conflito_external_id: 'FIL-BV',
    });
    expect(decidirReconciliacaoFilialErp({ doCodigo: { ...bvLegada, cnpj: null }, cnpj: '11222333000181' })).toMatchObject({
      acao: 'conflito',
      motivo: 'codigo_ja_em_uso',
      conflito_id: 'f-bv',
    });
    expect(decidirReconciliacaoFilialErp({ doCodigo: bvLegada, cnpj: null })).toMatchObject({
      acao: 'conflito',
      motivo: 'codigo_ja_em_uso',
      conflito_id: 'f-bv',
    });
    expect(
      decidirReconciliacaoFilialErp({
        doCodigo: { ...bvLegada, cnpj: '11111111111111' },
        cnpj: '11111111111111',
      }),
    ).toMatchObject({
      acao: 'conflito',
      motivo: 'codigo_ja_em_uso',
      conflito_id: 'f-bv',
    });
    // Se o CNPJ também existir numa terceira filial viva, recusa por conflito de CNPJ
    expect(
      decidirReconciliacaoFilialErp({
        doCodigo: bvLegada,
        doCnpj: f3,
        cnpj: '11222333000181',
      }),
    ).toEqual({
      acao: 'conflito',
      motivo: 'cnpj_ja_em_uso',
      conflito_id: 'f-3',
      conflito_codigo: '0003',
      conflito_external_id: 'ERP-0003',
    });
  });
});

