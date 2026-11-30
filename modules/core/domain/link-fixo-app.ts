/**
 * T-0219 (ADR 0086, RN-CORE-67): link fixo e permanente do app. Funções puras: variante do parâmetro, link mostrado na página,
 * limite de cliques e destino configurado (APK ou loja).
 */
import { linkFixoDoApp, PACOTE_ANDROID_APP, VARIANTES_APP, type VarianteApp } from '@macuxi/platform-sdk';
import type { DestinoLinkFixo } from '../contracts/link-fixo-app';

/** Motivos em que a página não mostra o link (mesmo conjunto do `motivoDoApp` da T-0218, que só os lê; não é reexportado). */
type MotivoSemLink = 'SEM_PERMISSAO' | 'APP_SEM_LICENCA' | 'APP_SEM_PACOTE';

/** RN-CORE-67: parâmetro do link fixo → variante; fora de VARIANTES_APP (inclui maiúsculas e espaços) = null (404). */
export function varianteDoLinkFixo(valor: string): VarianteApp | null {
  return (VARIANTES_APP as readonly string[]).includes(valor) ? (valor as VarianteApp) : null;
}

/** RN-CORE-67: o link fixo só aparece a quem pode compartilhar: motivo null → link fixo; senão null. */
export function linkDoAppNaPagina(e: { variante: VarianteApp; motivo: MotivoSemLink | null; urlApiPublica: string }): string | null {
  return e.motivo === null ? linkFixoDoApp(e.urlApiPublica, e.variante) : null;
}

/** RN-CORE-67: limite de cliques no link fixo, por IP e app. */
export const LIMITE_LINK_FIXO_APP: Readonly<{ max: 60; janelaMs: 300_000 }> = Object.freeze({ max: 60, janelaMs: 300_000 });

const URL_LOJA_MAX = 300;

/** RN-CORE-67 (PS3): URL da loja aceita para a variante → a forma canônica montada do pacote; qualquer outra coisa = null. */
export function urlDaLojaDoApp(valor: string, variante: VarianteApp): string | null {
  if (typeof valor !== 'string' || valor.length === 0 || valor.length > URL_LOJA_MAX || valor !== valor.trim()) return null;
  let u: URL;
  try {
    u = new URL(valor);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.hostname !== 'play.google.com' || u.port !== '' || u.username !== '' || u.password !== '' || u.hash !== '') return null;
  if (u.pathname !== '/store/apps/details') return null;
  const chaves = [...u.searchParams.keys()];
  const ids = u.searchParams.getAll('id');
  if (chaves.length !== 1 || ids.length !== 1 || ids[0] !== PACOTE_ANDROID_APP[variante]) return null;
  if (valor.includes('#') || !valor.startsWith('https://play.google.com/store/apps/details?id=')) return null; // porta explícita (:443) e usuário somem na normalização da URL
  return `https://play.google.com/store/apps/details?id=${PACOTE_ANDROID_APP[variante]}`;
}

/** RN-CORE-67 (PS3): `undefined`, '' ou 'apk' → apk (padrão); URL da loja aceita → loja canônica; qualquer outro valor → null. */
export function destinoDoLinkFixo(variante: VarianteApp, configurado: string | undefined): DestinoLinkFixo | null {
  if (configurado === undefined || configurado === '' || configurado === 'apk') return { tipo: 'apk' };
  const url = urlDaLojaDoApp(configurado, variante);
  return url === null ? null : { tipo: 'loja', url };
}
