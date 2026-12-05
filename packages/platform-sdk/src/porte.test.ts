import { describe, expect, it } from 'vitest';
import {
  ehInscricaoEstadualIsenta,
  normalizarPorteEmpresa,
  OPCOES_PORTE_EMPRESA,
  PORTES_EMPRESA,
  PorteEmpresaOpcional,
  rotuloPorteEmpresa,
} from './porte';

describe('porte da empresa (T-0237)', () => {
  it('opções padronizadas têm paridade exata com o Macuxi ERP', () => {
    expect(PORTES_EMPRESA).toEqual(['MEI', 'ME', 'EPP', 'DEMAIS']);
    expect(OPCOES_PORTE_EMPRESA).toEqual([
      { valor: '', rotulo: 'Selecione...' },
      { valor: 'MEI', rotulo: 'MEI — Microempreendedor Individual' },
      { valor: 'ME', rotulo: 'ME — Microempresa' },
      { valor: 'EPP', rotulo: 'EPP — Empresa de Pequeno Porte' },
      { valor: 'DEMAIS', rotulo: 'Demais (Médio / Grande porte)' },
    ]);
  });

  it('normalizarPorteEmpresa: MEI tem precedência via opcaoPeloMei ou texto', () => {
    expect(normalizarPorteEmpresa('MICRO EMPRESA', true)).toBe('MEI');
    expect(normalizarPorteEmpresa(null, true)).toBe('MEI');
    expect(normalizarPorteEmpresa('MEI')).toBe('MEI');
    expect(normalizarPorteEmpresa('Microempreendedor Individual')).toBe('MEI');
  });

  it('normalizarPorteEmpresa: mapeia ME, EPP, DEMAIS e códigos numéricos da Receita', () => {
    for (const v of ['ME', 'me', '01', '1', 1, 'MICRO EMPRESA', 'Microempresa']) {
      expect(normalizarPorteEmpresa(v), String(v)).toBe('ME');
    }
    for (const v of ['EPP', 'epp', '03', '3', 3, 'EMPRESA DE PEQUENO PORTE', 'Pequeno Porte']) {
      expect(normalizarPorteEmpresa(v), String(v)).toBe('EPP');
    }
    for (const v of ['DEMAIS', '05', '5', 5, 'Médio Porte', 'MEDIO', 'GRANDE PORTE']) {
      expect(normalizarPorteEmpresa(v), String(v)).toBe('DEMAIS');
    }
    for (const v of ['', '   ', null, undefined, 'NAO INFORMADO', '00', 0, 'OUTRO']) {
      expect(normalizarPorteEmpresa(v), String(v)).toBe('');
    }
  });

  it('PorteEmpresaOpcional: vazio vira null, válido normaliza em maiúsculas, inválido rejeita', () => {
    expect(PorteEmpresaOpcional.parse('')).toBeNull();
    expect(PorteEmpresaOpcional.parse('   ')).toBeNull();
    expect(PorteEmpresaOpcional.parse(null)).toBeNull();
    expect(PorteEmpresaOpcional.parse('mei')).toBe('MEI');
    expect(PorteEmpresaOpcional.parse(' Epp ')).toBe('EPP');
    expect(PorteEmpresaOpcional.safeParse('LTDA').success).toBe(false);
  });

  it('ehInscricaoEstadualIsenta e rotuloPorteEmpresa', () => {
    expect(ehInscricaoEstadualIsenta('ISENTO')).toBe(true);
    expect(ehInscricaoEstadualIsenta('  isento  ')).toBe(true);
    expect(ehInscricaoEstadualIsenta('041234567')).toBe(false);
    expect(ehInscricaoEstadualIsenta('')).toBe(false);
    expect(ehInscricaoEstadualIsenta(null)).toBe(false);

    expect(rotuloPorteEmpresa('MEI')).toBe('MEI — Microempreendedor Individual');
    expect(rotuloPorteEmpresa('demais')).toBe('Demais (Médio / Grande porte)');
    expect(rotuloPorteEmpresa('')).toBe('');
    expect(rotuloPorteEmpresa(null)).toBe('');
  });
});
