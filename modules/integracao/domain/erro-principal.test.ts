import { describe, expect, it } from 'vitest';
import { CODIGOS_ERRO_LINHA } from '../contracts';
import { acaoSugerida, ehReprocessavel, erroPrincipalDoLote, textoFalha } from './index';

describe('RF-INT-04, RN-INT-03: erro principal do lote e catálogo de Falha e Ação sugerida', () => {
  it('RN-INT-03: o erro principal é o código com mais linhas; no empate, o reprocessável primeiro e depois a ordem do catálogo', () => {
    expect(erroPrincipalDoLote([{ codigo: 'campo_obrigatorio', linhas: 3 }, { codigo: 'tipo_invalido', linhas: 9 }])).toEqual({ codigo: 'tipo_invalido', linhas: 9 });
    expect(erroPrincipalDoLote([{ codigo: 'tipo_invalido', linhas: 2 }, { codigo: 'referencia_ausente', linhas: 2 }])?.codigo).toBe('referencia_ausente');
    expect(erroPrincipalDoLote([{ codigo: 'tipo_invalido', linhas: 2 }, { codigo: 'campo_obrigatorio', linhas: 2 }])?.codigo).toBe('campo_obrigatorio');
  });

  it('RN-INT-03: sem erro de linha, não há erro principal', () => {
    expect(erroPrincipalDoLote([])).toBeNull();
    expect(erroPrincipalDoLote([{ codigo: 'tipo_invalido', linhas: 0 }])).toBeNull();
  });

  it('RF-INT-04: todo código do contrato tem Falha e Ação sugerida em português, e a Ação não repete a Falha', () => {
    for (const codigo of CODIGOS_ERRO_LINHA) {
      const falha = textoFalha({ codigo, linhas: 2 });
      const acao = acaoSugerida(codigo);
      expect(falha, codigo).toMatch(/^2 linhas/);
      expect(acao.length, codigo).toBeGreaterThan(10);
      expect(acao, codigo).not.toBe(falha);
      expect(falha.toLowerCase(), codigo).not.toContain(acao.toLowerCase());
    }
  });

  it('RF-INT-04: a Falha concorda com o número de linhas', () => {
    expect(textoFalha({ codigo: 'campo_obrigatorio', linhas: 1 })).toBe('1 linha sem campo obrigatório');
    expect(textoFalha({ codigo: 'campo_obrigatorio', linhas: 1200 })).toBe('1.200 linhas sem campo obrigatório');
  });

  it('RN-INT-15: a Ação sugerida de erro reprocessável manda reprocessar; a dos outros manda corrigir no ERP e reenviar', () => {
    for (const codigo of CODIGOS_ERRO_LINHA) {
      expect(/reprocess/i.test(acaoSugerida(codigo)), codigo).toBe(ehReprocessavel(codigo));
    }
  });

  it('RF-INT-04: lote que falhou sem erro de linha tem texto próprio, e sem falha a célula fica vazia', () => {
    expect(textoFalha(null)).toBe('Lote não concluído');
    expect(acaoSugerida(null)).toMatch(/log/i);
  });
});
