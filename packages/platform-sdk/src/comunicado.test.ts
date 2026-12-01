import { describe, expect, it } from 'vitest';
import {
  codificarCursorNotificacoes,
  ComunicadoAlteracaoSchema,
  ComunicadoEntradaSchema,
  ComunicadoPortalSchema,
  decodificarCursorNotificacoes,
  ItemNotificacaoSchema,
  LIMITES_COMUNICADO,
  linkComunicadoValido,
  MENSAGEM_LINK_COMUNICADO,
  NotificacoesBkoQuerySchema,
  PaginaNotificacoesSchema,
  tamanhoComunicado,
} from './comunicado';

const ID = '0b5f3c1e-2a4d-4e8f-9a1b-3c5d7e9f1a2b';
const item = { id: ID, tipo: 'versao', titulo: 'ERP 2.4 disponível', texto: '', link: '/bko/apps', publicado_em: '2026-11-30T19:00:00.000Z', lida: false };

describe('T-0217 contrato do sino do BKO', () => {
  it('aceita o item do painel e recusa campo a mais, tipo fora da lista e título acima de 80', () => {
    expect(ItemNotificacaoSchema.parse(item)).toEqual(item);
    expect(() => ItemNotificacaoSchema.parse({ ...item, corpo: 'x' })).toThrow();
    expect(() => ItemNotificacaoSchema.parse({ ...item, tipo: 'recado' })).toThrow();
    expect(() => ItemNotificacaoSchema.parse({ ...item, titulo: 'a'.repeat(81) })).toThrow();
    expect(() => ItemNotificacaoSchema.parse({ ...item, titulo: '   ' })).toThrow();
    expect(ItemNotificacaoSchema.parse({ ...item, texto: 'a'.repeat(280) }).texto).toHaveLength(280);
    expect(() => ItemNotificacaoSchema.parse({ ...item, texto: 'a'.repeat(281) })).toThrow();
    expect(() => ItemNotificacaoSchema.parse({ ...item, texto: null })).toThrow();
    const { texto: _t, ...semTexto } = item;
    expect(() => ItemNotificacaoSchema.parse(semTexto)).toThrow();
    expect(() => ItemNotificacaoSchema.parse({ ...item, resumo: 'x' })).toThrow();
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

  it('portal: entrada estrita com destino opcional e texto vazio por padrão; alteração pede pelo menos um campo', () => {
    const entrada = ComunicadoEntradaSchema.parse({ tipo: 'aviso', titulo: '  Manutenção às 22h  ' });
    expect(entrada.titulo).toBe('Manutenção às 22h');
    expect(entrada.texto).toBe('');
    expect(() => ComunicadoEntradaSchema.parse({ tipo: 'aviso', titulo: 'x', texto: null })).toThrow();
    expect(() => ComunicadoEntradaSchema.parse({ tipo: 'aviso', titulo: 'x', publicado_em: item.publicado_em })).toThrow();
    expect(() => ComunicadoAlteracaoSchema.parse({})).toThrow();
    expect(ComunicadoAlteracaoSchema.parse({ link: null })).toEqual({ link: null });
    expect(ComunicadoAlteracaoSchema.parse({ texto: '' })).toEqual({ texto: '' });
    expect(() => ComunicadoAlteracaoSchema.parse({ texto: null })).toThrow();
    const publicacao = { id: ID, tipo: 'lancamento', titulo: 'Macuxi Gestão', texto: '', link: null, tenant_alvo_id: null, empresas: 12, publicado_em: item.publicado_em };
    expect(ComunicadoPortalSchema.parse(publicacao)).toEqual(publicacao);
    expect(() => ComunicadoPortalSchema.parse({ ...publicacao, empresas: -1 })).toThrow();
  });

  it('tamanhoComunicado conta ponto de código (emoji = 1) e é a contagem dos limites do schema', () => {
    expect(LIMITES_COMUNICADO).toEqual({ titulo: 80, texto: 280 });
    expect(tamanhoComunicado('🚀')).toBe(1);
    expect(tamanhoComunicado('ação')).toBe(4);
    const tituloNoLimite = '🚀'.repeat(LIMITES_COMUNICADO.titulo);
    expect(tituloNoLimite.length).toBe(160);
    expect(ItemNotificacaoSchema.parse({ ...item, titulo: tituloNoLimite }).titulo).toBe(tituloNoLimite);
    expect(() => ItemNotificacaoSchema.parse({ ...item, titulo: tituloNoLimite + '🚀' })).toThrow();
    expect(ItemNotificacaoSchema.parse({ ...item, texto: '🚀'.repeat(LIMITES_COMUNICADO.texto) }).texto).toBeTruthy();
    expect(() => ItemNotificacaoSchema.parse({ ...item, texto: '🚀'.repeat(LIMITES_COMUNICADO.texto + 1) })).toThrow();
  });

  it('link inválido traz a mensagem única exportada', () => {
    const r = ItemNotificacaoSchema.safeParse({ ...item, link: 'http://x.com' });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.message)).toEqual([MENSAGEM_LINK_COMUNICADO]);
  });
});
