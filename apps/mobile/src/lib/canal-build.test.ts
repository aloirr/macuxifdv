/**
 * T-0221 (Play Store): canal do build no app.config.ts (`EXPO_PUBLIC_CANAL` → `extra.canal`) e nenhuma variante declarando
 * REQUEST_INSTALL_PACKAGES (política da Play: app da loja não instala APK).
 */
import { afterEach, describe, expect, it } from 'vitest';

import configDoApp, { canalDoBuild, PERMISSOES_BLOQUEADAS } from '../../app.config';
import PACOTES_ANDROID from './pacotes-android.json';

const contexto = { projectRoot: '/caminho/que/nao/existe', staticConfigPath: null, packageJsonPath: null, config: {} };
const ANTES = { variante: process.env.APP_VARIANT, canal: process.env.EXPO_PUBLIC_CANAL };

afterEach(() => {
  if (ANTES.variante === undefined) delete process.env.APP_VARIANT;
  else process.env.APP_VARIANT = ANTES.variante;
  if (ANTES.canal === undefined) delete process.env.EXPO_PUBLIC_CANAL;
  else process.env.EXPO_PUBLIC_CANAL = ANTES.canal;
});

describe('canalDoBuild', () => {
  it('sem a variável ou vazia = apk; apk e loja valem', () => {
    expect(canalDoBuild({})).toBe('apk');
    expect(canalDoBuild({ EXPO_PUBLIC_CANAL: '  ' })).toBe('apk');
    expect(canalDoBuild({ EXPO_PUBLIC_CANAL: 'apk' })).toBe('apk');
    expect(canalDoBuild({ EXPO_PUBLIC_CANAL: 'loja' })).toBe('loja');
  });
  it('valor inválido falha o build', () => {
    expect(() => canalDoBuild({ EXPO_PUBLIC_CANAL: 'play' })).toThrow(/EXPO_PUBLIC_CANAL inválido: play/);
  });
});

describe.each(['campo', 'gestao'] as const)('app.config.ts na variante %s', (variante) => {
  it('android.package vem de pacotes-android.json (RD-4013)', () => {
    process.env.APP_VARIANT = variante;
    delete process.env.EXPO_PUBLIC_CANAL;
    expect(configDoApp(contexto).android?.package).toBe(PACOTES_ANDROID[variante]);
  });
  it('extra.canal segue EXPO_PUBLIC_CANAL (padrão apk) e o app.config falha com canal inválido', () => {
    process.env.APP_VARIANT = variante;
    delete process.env.EXPO_PUBLIC_CANAL;
    expect(configDoApp(contexto).extra).toMatchObject({ variante, canal: 'apk' });
    process.env.EXPO_PUBLIC_CANAL = 'loja';
    expect(configDoApp(contexto).extra).toMatchObject({ variante, canal: 'loja' });
    process.env.EXPO_PUBLIC_CANAL = 'aab';
    expect(() => configDoApp(contexto)).toThrow(/EXPO_PUBLIC_CANAL inválido/);
  });
  it('REQUEST_INSTALL_PACKAGES bloqueada (nem plugin a traz) e nunca declarada', () => {
    process.env.APP_VARIANT = variante;
    delete process.env.EXPO_PUBLIC_CANAL;
    const android = configDoApp(contexto).android;
    expect(PERMISSOES_BLOQUEADAS).toContain('android.permission.REQUEST_INSTALL_PACKAGES');
    expect(android?.blockedPermissions).toEqual(expect.arrayContaining(['android.permission.REQUEST_INSTALL_PACKAGES', 'android.permission.RECORD_AUDIO']));
    expect(android?.permissions?.some((p) => p.includes('REQUEST_INSTALL_PACKAGES'))).toBe(false);
  });
});
