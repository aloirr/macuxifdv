import { describe, expect, it } from 'vitest';
import { destinoDoLinkFixo, LIMITE_LINK_FIXO_APP, linkDoAppNaPagina, urlDaLojaDoApp, varianteDoLinkFixo } from './link-fixo-app';

const LOJA_CAMPO = 'https://play.google.com/store/apps/details?id=br.com.macuxi.campo';
const LOJA_GESTAO = 'https://play.google.com/store/apps/details?id=br.com.macuxi.gestao';

describe('RN-CORE-67: varianteDoLinkFixo', () => {
  it('RN-CORE-67: campo e gestao viram a variante', () => {
    expect(varianteDoLinkFixo('campo')).toBe('campo');
    expect(varianteDoLinkFixo('gestao')).toBe('gestao');
  });
  it('RN-CORE-67: qualquer outro valor é null (404)', () => {
    for (const v of ['conector', 'web', 'Campo', 'campo ', '']) expect(varianteDoLinkFixo(v)).toBeNull();
  });
});

describe('RN-CORE-67: linkDoAppNaPagina', () => {
  const base = 'https://api.macuxifdv.com.br';
  it('RN-CORE-67: motivo null devolve o link fixo', () => {
    expect(linkDoAppNaPagina({ variante: 'campo', motivo: null, urlApiPublica: base })).toBe('https://api.macuxifdv.com.br/v1/apps/baixar/campo');
  });
  it('RN-CORE-67: qualquer motivo esconde o link', () => {
    for (const motivo of ['SEM_PERMISSAO', 'APP_SEM_LICENCA', 'APP_SEM_PACOTE'] as const)
      expect(linkDoAppNaPagina({ variante: 'gestao', motivo, urlApiPublica: base })).toBeNull();
  });
  it('RN-CORE-67: bases diferentes mudam só a base, sem tenant', () => {
    const a = linkDoAppNaPagina({ variante: 'campo', motivo: null, urlApiPublica: 'https://a.exemplo.com' });
    const b = linkDoAppNaPagina({ variante: 'campo', motivo: null, urlApiPublica: 'https://b.exemplo.com' });
    expect(a).toBe('https://a.exemplo.com/v1/apps/baixar/campo');
    expect(b).toBe('https://b.exemplo.com/v1/apps/baixar/campo');
  });
});

describe('RN-CORE-67: LIMITE_LINK_FIXO_APP', () => {
  it('RN-CORE-67: 60 cliques por IP e app em 5 minutos', () => {
    expect(LIMITE_LINK_FIXO_APP).toEqual({ max: 60, janelaMs: 300_000 });
    expect(Object.isFrozen(LIMITE_LINK_FIXO_APP)).toBe(true);
  });
});

describe('RN-CORE-67: urlDaLojaDoApp', () => {
  it('RN-CORE-67: aceita a URL da loja de cada variante e devolve a canônica', () => {
    expect(urlDaLojaDoApp(LOJA_CAMPO, 'campo')).toBe(LOJA_CAMPO);
    expect(urlDaLojaDoApp(LOJA_GESTAO, 'gestao')).toBe(LOJA_GESTAO);
  });
  it.each([
    ['http em vez de https', 'http://play.google.com/store/apps/details?id=br.com.macuxi.campo'],
    ['host com sufixo', 'https://play.google.com.evil.com/store/apps/details?id=br.com.macuxi.campo'],
    ['outro host', 'https://evil.com/store/apps/details?id=br.com.macuxi.campo'],
    ['subdomínio www', 'https://www.play.google.com/store/apps/details?id=br.com.macuxi.campo'],
    ['esquema market', 'market://details?id=br.com.macuxi.campo'],
    ['porta 443', 'https://play.google.com:443/store/apps/details?id=br.com.macuxi.campo'],
    ['outra porta', 'https://play.google.com:8443/store/apps/details?id=br.com.macuxi.campo'],
    ['usuário', 'https://x@play.google.com/store/apps/details?id=br.com.macuxi.campo'],
    ['usuário e senha', 'https://x:y@play.google.com/store/apps/details?id=br.com.macuxi.campo'],
    ['fragmento', `${LOJA_CAMPO}#x`],
    ['outro caminho', 'https://play.google.com/store/apps/dev?id=br.com.macuxi.campo'],
    ['barra final no caminho', 'https://play.google.com/store/apps/details/?id=br.com.macuxi.campo'],
    ['id ausente', 'https://play.google.com/store/apps/details'],
    ['id vazio', 'https://play.google.com/store/apps/details?id='],
    ['id repetido', `${LOJA_CAMPO}&id=br.com.macuxi.campo`],
    ['pacote da outra variante', LOJA_GESTAO],
    ['id com sufixo', `${LOJA_CAMPO}.x`],
    ['parâmetro hl', `${LOJA_CAMPO}&hl=pt_BR`],
    ['parâmetro utm', `${LOJA_CAMPO}&utm_source=x`],
    ['mais de 300 caracteres', `${LOJA_CAMPO}&${'a'.repeat(300)}=1`],
    ['espaço nas pontas', ` ${LOJA_CAMPO}`],
    ['espaço no fim', `${LOJA_CAMPO} `],
    ['não é URL', 'loja'],
  ])('RN-CORE-67: recusa %s', (_n, url) => {
    expect(urlDaLojaDoApp(url, 'campo')).toBeNull();
  });
  it('RN-CORE-67: o id da outra variante vale na outra variante', () => {
    expect(urlDaLojaDoApp(LOJA_CAMPO, 'gestao')).toBeNull();
  });
});

describe('RN-CORE-67: destinoDoLinkFixo', () => {
  it('RN-CORE-67: ausente, vazio e apk são o APK (padrão)', () => {
    for (const v of [undefined, '', 'apk']) expect(destinoDoLinkFixo('campo', v)).toEqual({ tipo: 'apk' });
  });
  it('RN-CORE-67: valor fora do formato é configuração inválida (null)', () => {
    for (const v of ['APK', 'loja', ' apk']) expect(destinoDoLinkFixo('campo', v)).toBeNull();
  });
  it('RN-CORE-67: URL da loja aceita vira destino loja canônico; recusada é null', () => {
    expect(destinoDoLinkFixo('gestao', LOJA_GESTAO)).toEqual({ tipo: 'loja', url: LOJA_GESTAO });
    expect(destinoDoLinkFixo('campo', LOJA_GESTAO)).toBeNull();
  });
});
