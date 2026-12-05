/**
 * Tipo de empresa (Porte) e utilitários de Inscrição estadual (T-0237 — paridade exata com o Macuxi ERP).
 * Fonte única compartilhada por SDK, API, BKO (modulo-core) e Superadmin (apps/web).
 */
import { z } from 'zod';

export const PORTES_EMPRESA = ['MEI', 'ME', 'EPP', 'DEMAIS'] as const;
export type PorteEmpresa = (typeof PORTES_EMPRESA)[number];

export interface OpcaoPorteEmpresa {
  readonly valor: '' | PorteEmpresa;
  readonly rotulo: string;
}

/** Opções padronizadas de porte (paridade exata com o Macuxi ERP). */
export const OPCOES_PORTE_EMPRESA: readonly OpcaoPorteEmpresa[] = Object.freeze([
  { valor: '', rotulo: 'Selecione...' },
  { valor: 'MEI', rotulo: 'MEI — Microempreendedor Individual' },
  { valor: 'ME', rotulo: 'ME — Microempresa' },
  { valor: 'EPP', rotulo: 'EPP — Empresa de Pequeno Porte' },
  { valor: 'DEMAIS', rotulo: 'Demais (Médio / Grande porte)' },
]);

export const PorteEmpresaSchema = z.enum(PORTES_EMPRESA);

/** Porte opcional para payloads de API: vazio/nulo vira `null`; valor válido normalizado em maiúsculas; outro rejeita. */
export const PorteEmpresaOpcional = z
  .string()
  .max(40)
  .nullable()
  .transform((s, ctx) => {
    const t = (s ?? '').trim().toUpperCase();
    if (!t) return null;
    if ((PORTES_EMPRESA as readonly string[]).includes(t)) return t as PorteEmpresa;
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Porte inválido: escolha MEI, ME, EPP ou Demais.' });
    return z.NEVER;
  });

function textoSemAcentosMaiusculo(v: unknown): string {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  return String(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Normaliza o porte vindo da Receita Federal (BrasilAPI, CNPJá ou texto livre) para o conjunto canônico
 * (`MEI`, `ME`, `EPP`, `DEMAIS`) ou `''` quando não reconhecido.
 *
 * Regras:
 * - `opcaoPeloMei === true` ou texto com `MEI` / `MICROEMPREENDEDOR` → `'MEI'`
 * - `MICRO EMPRESA` / `MICROEMPRESA` / `'ME'` / `'01'` / `'1'` → `'ME'`
 * - `PEQUENO PORTE` / `'EPP'` / `'03'` / `'3'` → `'EPP'`
 * - `DEMAIS` / `MEDIO` / `GRANDE` / `'05'` / `'5'` → `'DEMAIS'`
 * - Caso contrário → `''`
 */
export function normalizarPorteEmpresa(bruto: unknown, opcaoPeloMei?: boolean | null): PorteEmpresa | '' {
  if (opcaoPeloMei === true) return 'MEI';
  const t = textoSemAcentosMaiusculo(bruto);
  if (!t) return '';
  if (t === 'MEI' || /\bMEI\b/.test(t) || t.includes('MICROEMPREENDEDOR')) return 'MEI';
  if (t === 'ME' || t === '01' || t === '1' || t.includes('MICRO EMPRESA') || t.includes('MICROEMPRESA')) return 'ME';
  if (t === 'EPP' || t === '03' || t === '3' || t.includes('PEQUENO PORTE')) return 'EPP';
  if (t === 'DEMAIS' || t === '05' || t === '5' || t.includes('MEDIO') || t.includes('GRANDE')) return 'DEMAIS';
  return '';
}

/** Verdadeiro quando a inscrição estadual está marcada como `ISENTO` (case-insensitive). */
export function ehInscricaoEstadualIsenta(valor: string | null | undefined): boolean {
  return (valor ?? '').trim().toUpperCase() === 'ISENTO';
}

/** Rótulo amigável do porte (ex.: `MEI` → `MEI — Microempreendedor Individual`); vazio se nulo/desconhecido. */
export function rotuloPorteEmpresa(valor: string | null | undefined): string {
  const normalizado = (valor ?? '').trim().toUpperCase();
  if (!normalizado) return '';
  return OPCOES_PORTE_EMPRESA.find((o) => o.valor === normalizado)?.rotulo ?? '';
}
