import { describe, expect, it } from 'vitest';
import {
  codificarCursorNotificacoes,
  ComunicadoAlteracaoSchema,
  ComunicadoEntradaSchema,
  decodificarCursorNotificacoes,
  ItemNotificacaoSchema,
  linkComunicadoValido,
  NotificacoesBkoQuerySchema,
  PaginaNotificacoesSchema,
} from './comunicado';

const ID = '0b5f3c1e-2a4d-4e8f-9a1b-3c5d7e9f1a2b';
const item = { id: ID, tipo: 'versao', titulo: 'ERP 2.4 disponível', resumo: null, link: '/bko/apps', publicado_em: '2026-11-30T19:00:00.000Z', lida: false };

describe('T-0217 contrato do sino do BKO', () => {
  it('aceita o item do painel e recusa campo a mais, tipo fora da lista e título acima de 80', () => {
    expect(ItemNotificacaoSchema.parse(item)).toEqual(item);
    expect(() => ItemNotificacaoSchema.parse({ ...item, corpo: 'x' })).toThrow();
    expect(() => ItemNotificacaoSchema.parse({ ...item, tipo: 'recado' })).toThrow();
    expect(() => ItemNotificacaoSchema.parse({ ...item, titulo: 'a'.repeat(81) })).toThrow();
    expect(() => ItemNotificacaoSchema.parse({ ...item, resumo: 'a'.repeat(161) })).toThrow();
    expect(() => ItemNotificacaoSchema.parse({ ...item, publicado_em: '2026-11-30T15:00:00-04:00' })).toThrow();
  });

  it('link: rota interna ou https, nunca outro esquema, // nem credenciais', () => {
    expect(linkComunicadoValido('/bko/apps')).toBe(true);
    expect(linkComunicadoValido('https://macuxifdv.com.br/novidades')).toBe(true);
    expect(linkComunicadoValido('//evil.example')).toBe(false);
    expect(linkComunicadoValido('http://macuxifdv.com.br')).toBe(false);
    expect(linkComunicadoValido('javascript:alert(1)')).toBe(false);
    expect(linkComunicadoValido('https://u:s@macuxifdv.com.br')).toBe(false);
    expect(linkComunicadoValido('/bko/' + 'a'.repeat(300))).toBe(false);
  });

  it('cursor ida e volta; cursor inválido é recusado na query', () => {
    const c = codificarCursorNotificacoes({ publicado_em: item.publicado_em, id: ID.toUpperCase() });
    expect(decodificarCursorNotificacoes(c)).toEqual({ publicado_em: item.publicado_em, id: ID });
    expect(decodificarCursorNotificacoes('x')).toBeNull();
    expect(NotificacoesBkoQuerySchema.parse({ cursor: c })).toEqual({ cursor: c, limite: 20 });
    expect(() => NotificacoesBkoQuerySchema.parse({ cursor: "'; drop" })).toThrow();
    expect(() => NotificacoesBkoQuerySchema.parse({ limite: '51' })).toThrow();
  });

  it('página: nao_lidas inteiro >= 0 e proximo_cursor nulo no fim', () => {
    expect(PaginaNotificacoesSchema.parse({ itens: [item], nao_lidas: 1, proximo_cursor: null }).itens).toHaveLength(1);
    expect(() => PaginaNotificacoesSchema.parse({ itens: [], nao_lidas: -1, proximo_cursor: null })).toThrow();
  });

  it('portal: entrada estrita com destino opcional; alteração pede pelo menos um campo', () => {
    expect(ComunicadoEntradaSchema.parse({ tipo: 'aviso', titulo: '  Manutenção às 22h  ' }).titulo).toBe('Manutenção às 22h');
    expect(() => ComunicadoEntradaSchema.parse({ tipo: 'aviso', titulo: 'x', publicado_em: item.publicado_em })).toThrow();
    expect(() => ComunicadoAlteracaoSchema.parse({})).toThrow();
    expect(ComunicadoAlteracaoSchema.parse({ link: null })).toEqual({ link: null });
  });
});
