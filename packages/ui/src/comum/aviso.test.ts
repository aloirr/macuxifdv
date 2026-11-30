/**
 * T-0209 (ADR 0078 D6): aviso sem prefixo no Banner (mobile) e no Notice (web).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MENSAGEM_ERRO_PADRAO } from '../web/erros';
import { acusarPrefixoDeAviso, emDesenvolvimento, PREFIXOS_DE_AVISO, temPrefixoDeAviso, textoInicialDoAviso } from './aviso';
import { TEXTOS_RODAPE_LEGAL } from './rodape-legal';

afterEach(() => vi.restoreAllMocks());

describe('temPrefixoDeAviso', () => {
  it.each(['Erro. E-mail ou senha inválidos.', 'Aviso: sem sinal.', 'Atenção. Empresa suspensa.', 'Atencao: x', 'Pronto. Salvo.', 'Sucesso! Enviado.', '  erro: falhou', 'SUCESSO. ok'])(
    'acusa "%s"',
    (texto) => expect(temPrefixoDeAviso(texto)).toBe(true),
  );

  it.each([
    'E-mail ou senha inválidos.',
    'Sua empresa está suspensa. Fale com o administrador da Macuxi.',
    'Se o e-mail estiver cadastrado, enviamos as instruções.',
    'Erros de importação: 3 linhas.',
    'Avisos novos',
    'Prontos para enviar: 2 pedidos.',
    'Não foi possível salvar. Erro de rede.',
    '',
  ])('não acusa "%s"', (texto) => expect(temPrefixoDeAviso(texto)).toBe(false));

  it('cobre os cinco prefixos da regra', () => {
    expect(PREFIXOS_DE_AVISO).toEqual(['Erro', 'Aviso', 'Atenção', 'Pronto', 'Sucesso']);
    for (const p of PREFIXOS_DE_AVISO) {
      expect(temPrefixoDeAviso(`${p}. x`)).toBe(true);
      expect(temPrefixoDeAviso(`${p}: x`)).toBe(true);
    }
  });
});

describe('textoInicialDoAviso', () => {
  it('junta o texto do começo e para no primeiro elemento', () => {
    expect(textoInicialDoAviso('Erro. x')).toBe('Erro. x');
    expect(textoInicialDoAviso(['Erro', '. ', 3, null, { tipo: 'el' }, 'resto'])).toBe('Erro. 3');
    expect(textoInicialDoAviso({ tipo: 'el' })).toBe('');
  });
});

describe('acusarPrefixoDeAviso', () => {
  it('em desenvolvimento acusa no console; em produção, não', () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(acusarPrefixoDeAviso('Erro. E-mail ou senha inválidos.', 'Banner', true)).toBe(true);
    expect(erro).toHaveBeenCalledTimes(1);
    expect(acusarPrefixoDeAviso('Erro. E-mail ou senha inválidos.', 'Notice', false)).toBe(false);
    expect(acusarPrefixoDeAviso('E-mail ou senha inválidos.', 'Notice', true)).toBe(false);
    expect(erro).toHaveBeenCalledTimes(1);
  });

  it('no Vitest conta como desenvolvimento', () => {
    expect(emDesenvolvimento()).toBe(true);
  });
});

describe('mensagens do próprio kit', () => {
  // packages/ui não importa modules/* (fronteira): as MENSAGEM_* dos contracts são percorridas pelos testes dos módulos.
  it('nenhuma mensagem do kit começa por prefixo', () => {
    const textos = [MENSAGEM_ERRO_PADRAO, ...Object.values(TEXTOS_RODAPE_LEGAL)];
    expect(textos.filter(temPrefixoDeAviso)).toEqual([]);
  });
});
