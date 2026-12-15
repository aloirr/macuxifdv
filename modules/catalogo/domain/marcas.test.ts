/** RN-CAT-09 (marca da referência vem de Marcas concorrentes) e RN-CAT-11 (oferece junto por código). */
import { describe, expect, it } from 'vitest';
import { marcasDesconhecidasDaLinha, nomeMarcaDaReferencia, resolverCodigosOfereceJunto, resolverReferenciasDoErp, validarMarcasDaReferencia } from './marcas';

const M1 = '00000000-0000-4000-8000-0000000000a1';
const M2 = '00000000-0000-4000-8000-0000000000a2';
const M3 = '00000000-0000-4000-8000-0000000000a3';
const marcas = new Map([
  [M1, { nome: 'Freiomax', ativo: true }],
  [M2, { nome: 'Velha', ativo: false }],
]);

describe('validarMarcasDaReferencia', () => {
  it('RN-CAT-09: o código sem marca vale mesmo com cadastro vazio, sem liberar marcas inválidas', () => {
    expect(validarMarcasDaReferencia([{ marca_id: null }], new Map())).toEqual([]);
    expect(validarMarcasDaReferencia([{ marca_id: null }, { marca_id: M2 }], marcas)).toMatchObject([{ regra: 'RN-CAT-09' }]);
  });
  it('RN-CAT-09: marca ativa do cadastro do Catálogo passa', () => {
    expect(validarMarcasDaReferencia([{ marca_id: M1 }], marcas)).toEqual([]);
  });
  it('RN-CAT-09: marca desconhecida e marca inativa são recusadas no campo referencias', () => {
    const e = validarMarcasDaReferencia([{ marca_id: M3 }, { marca_id: M2 }], marcas);
    expect(e.map((x) => [x.regra, x.campo])).toEqual([
      ['RN-CAT-09', 'referencias'],
      ['RN-CAT-09', 'referencias'],
    ]);
    expect(e[1]!.mensagem).toMatch(/inativa/);
  });
  it('RN-CAT-09: cadastro sem nenhuma marca ativa (RN-CAT-13) recusa com mensagem clara e a ação seguinte', () => {
    const e = validarMarcasDaReferencia([{ marca_id: M1 }], new Map());
    expect(e).toHaveLength(1);
    expect(e[0]!.mensagem).toMatch(/Marcas concorrentes/);
  });
  it('RN-CAT-09: sem referências nada é exigido, mesmo sem marcas', () => {
    expect(validarMarcasDaReferencia([], new Map())).toEqual([]);
  });
});

describe('resolverReferenciasDoErp', () => {
  const lista = [
    { id: M1, nome: 'Freiomax', ativo: true, external_id: 'FM' },
    { id: M2, nome: 'Velha', ativo: false, external_id: 'VE' },
  ];
  it('RN-CAT-09: resolve pelo external_id e pelo nome (sem caixa nem acento)', () => {
    const r = resolverReferenciasDoErp([{ marca_external_id: 'FM', codigo: 'CB 3401' }, { marca_nome: ' freiomáx ', codigo: 'X9' }], lista);
    expect(r.referencias).toEqual([
      { marca_id: M1, marca_nome: 'Freiomax', codigo: 'CB 3401' },
      { marca_id: M1, marca_nome: 'Freiomax', codigo: 'X9' },
    ]);
    expect(r.descartadas).toEqual([]);
  });
  it('RN-CAT-09: marca desconhecida ou inativa é descartada com o motivo', () => {
    const r = resolverReferenciasDoErp([{ marca_nome: 'Nenhuma', codigo: 'A1' }, { marca_external_id: 'VE', codigo: 'A2' }], lista);
    expect(r.referencias).toEqual([]);
    expect(r.descartadas.map((d) => d.motivo)).toEqual(['marca_desconhecida', 'marca_inativa']);
  });
  it('RN-CAT-09: o mesmo compacto pode ter marcas distintas ou nenhuma e o aviso aponta somente a desconhecida', () => {
    const entrada = [
      { codigo: 'A1', marca_nome: 'Freiomax' }, { codigo: 'a-1' }, { codigo: 'A.1', marca_external_id: 'MC' },
      { codigo: 'A1', marca_nome: 'Não cadastrada' }, { codigo: 'A 1' }, { codigo: 'A.1', marca_external_id: 'FM' },
    ];
    const r = resolverReferenciasDoErp(entrada, [...lista, { id: M3, nome: 'Marca C', external_id: 'MC', ativo: true }]);
    expect(r.referencias.map((x) => x.marca_id)).toEqual([M1, null, M3]);
    expect(r.descartadas.map((x) => x.motivo)).toEqual(['marca_desconhecida', 'repetida', 'repetida']);
    expect(marcasDesconhecidasDaLinha(entrada, r.descartadas)).toEqual({ marcas: ['Não cadastrada'] });
  });
  it('RN-CAT-09: código vazio ou acima de 30, repetido e o excedente de 32 são descartados', () => {
    const r = resolverReferenciasDoErp(
      [
        { marca_external_id: 'FM', codigo: '' },
        { marca_external_id: 'FM', codigo: 'x'.repeat(31) },
        { marca_external_id: 'FM', codigo: 'A-1' },
        { marca_external_id: 'FM', codigo: 'a 1' },
        { marca_external_id: 'FM', codigo: 'B' },
        { marca_external_id: 'FM', codigo: 'C' },
        ...Array.from({ length: 30 }, (_, i) => ({ marca_external_id: 'FM', codigo: `D${i}` })),
      ],
      lista,
    );
    expect(r.referencias.map((x) => x.codigo)).toEqual(['A-1', 'B', 'C', ...Array.from({ length: 29 }, (_, i) => `D${i}`)]);
    expect(r.descartadas.map((d) => d.motivo)).toEqual(['codigo_invalido', 'codigo_invalido', 'repetida', 'excede_limite']);
  });
  it('RN-CAT-09: aceita o código sozinho mesmo sem cadastro, sem converter marca desconhecida em ausente', () => {
    const entrada = [{ codigo: ' A-1 ' }, { codigo: 'A1' }, { codigo: '2', marca_nome: ' ', marca_external_id: null }, { codigo: '3', marca_nome: 'Outra' }, { codigo: '4', marca_external_id: 'xyz' }];
    for (const cadastro of [lista, []]) {
      const r = resolverReferenciasDoErp(entrada, cadastro);
      expect(r.referencias).toEqual([{ marca_id: null, marca_nome: null, codigo: 'A-1' }, { marca_id: null, marca_nome: null, codigo: '2' }]);
      expect(r.descartadas.map((d) => d.motivo)).toEqual(['repetida', 'marca_desconhecida', 'marca_desconhecida']);
      expect(marcasDesconhecidasDaLinha(entrada, r.descartadas)?.marcas).toEqual(['Outra', 'xyz']);
    }
  });
});

describe('resolverCodigosOfereceJunto', () => {
  const produtos = [
    { id: 'p1', sku: 'DIS-1', ativo: true },
    { id: 'p2', sku: 'Pas-2', ativo: true },
    { id: 'p3', sku: 'OFF', ativo: false },
  ];
  it('RN-CAT-09: resolve o código sem diferenciar maiúsculas nem espaços nas pontas', () => {
    expect(resolverCodigosOfereceJunto([' dis-1', 'PAS-2'], produtos)).toEqual({ ids: ['p1', 'p2'], naoEncontrados: [] });
  });
  it('RN-CAT-09: código inexistente ou de produto inativo volta em naoEncontrados', () => {
    expect(resolverCodigosOfereceJunto(['x', 'off'], produtos)).toEqual({ ids: [], naoEncontrados: ['x', 'off'] });
  });
});

describe('RN-CAT-09: nome da marca da referência (retrato marca_nome da 0034)', () => {
  it('mantém o código sem vínculo e não atribui a ele um nome de marca', () => {
    expect(nomeMarcaDaReferencia(null, null, marcas)).toBe('');
    expect(nomeMarcaDaReferencia(null, 'Freiomax', new Map())).toBe('');
  });
  it('RN-CAT-09: com o cadastro de marcas do Catálogo disponível, vale o nome atual da marca ativa (renomeou, mostra o novo)', () => {
    expect(nomeMarcaDaReferencia(M1, 'Nome antigo', marcas)).toBe('Freiomax');
  });
  it('RN-CAT-09: com o cadastro disponível, marca inativa ou ausente esconde a referência, mesmo com retrato', () => {
    expect(nomeMarcaDaReferencia(M2, 'Velha', marcas)).toBeNull();
    expect(nomeMarcaDaReferencia(M3, 'Fantasma', marcas)).toBeNull();
  });
  it('RN-CAT-09: sem o cadastro (mapa vazio, vendedor sem o Promotor), usa o retrato gravado', () => {
    expect(nomeMarcaDaReferencia(M1, 'Freiomax', new Map())).toBe('Freiomax');
  });
  it('RN-CAT-09: sem o cadastro e sem retrato (linha anterior à 0034), não mostra a marca daquela referência', () => {
    expect(nomeMarcaDaReferencia(M1, null, new Map())).toBeNull();
    expect(nomeMarcaDaReferencia(M1, undefined, new Map())).toBeNull();
    expect(nomeMarcaDaReferencia(M1, '   ', new Map())).toBeNull();
  });
});

describe('marcasDesconhecidasDaLinha (T-0103: aviso de marca concorrente desconhecida no monitor)', () => {
  it('RN-CAT-09: só as descartadas por marca_desconhecida entram, com o nome como veio, sem repetir e até 3', () => {
    const entrada = [
      { marca_nome: 'Nenhuma', codigo: 'A1' },
      { marca_external_id: 'ZZ', codigo: 'A2' },
      { marca_nome: 'nenhuma', codigo: 'A3' },
      { marca_nome: 'Velha', codigo: 'A4' },
      { marca_nome: 'Outra', codigo: 'A5' },
    ];
    const descartadas = [
      { codigo: 'A1', motivo: 'marca_desconhecida' as const },
      { codigo: 'A2', motivo: 'marca_desconhecida' as const },
      { codigo: 'A3', motivo: 'marca_desconhecida' as const },
      { codigo: 'A4', motivo: 'marca_inativa' as const },
      { codigo: 'A5', motivo: 'marca_desconhecida' as const },
    ];
    expect(marcasDesconhecidasDaLinha(entrada, descartadas)).toEqual({ marcas: ['Nenhuma', 'ZZ', 'Outra'], marca_external_id: 'ZZ' });
  });
  it('RN-CAT-09: sem descarte por marca desconhecida devolve nada', () => {
    expect(marcasDesconhecidasDaLinha([{ marca_nome: 'X', codigo: 'A1' }], [{ codigo: 'A1', motivo: 'repetida' }])).toBeNull();
  });
});
