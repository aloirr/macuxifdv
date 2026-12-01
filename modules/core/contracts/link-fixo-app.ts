import { z } from 'zod';

/** T-0219 (ADR 0086, RN-CORE-67): destino do link fixo do app. `apk` = APK assinado da versão vigente; `loja` = página canônica do app na Play Store. */
export const DestinoLinkFixoSchema = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('apk') }).strict(),
  z.object({ tipo: z.literal('loja'), url: z.string().url().max(300) }).strict(),
]);
export type DestinoLinkFixo = z.infer<typeof DestinoLinkFixoSchema>;

/** 404 quando nenhum APK da variante foi publicado (link fixo e `app/apk`). */
export const CODIGO_APP_SEM_PACOTE = 'APP_SEM_PACOTE';
/** 404 quando a variante do link fixo não é um app (`campo` ou `gestao`). */
export const CODIGO_APP_NAO_ENCONTRADO = 'APP_NAO_ENCONTRADO';
