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

/** Regime tributário (paridade exata com o Macuxi ERP: mei | simples | normal). */
export const REGIMES_TRIBUTARIOS = ['mei', 'simples', 'normal'] as const;
export type RegimeTributario = (typeof REGIMES_TRIBUTARIOS)[number];

export interface OpcaoRegimeTributario {
  readonly valor: '' | RegimeTributario;
  readonly rotulo: string;
}

export const OPCOES_REGIME_TRIBUTARIO: readonly OpcaoRegimeTributario[] = Object.freeze([
  { valor: '', rotulo: 'Selecione...' },
  { valor: 'mei', rotulo: 'Simples Nacional (SIMEI)' },
  { valor: 'simples', rotulo: 'Simples Nacional' },
  { valor: 'normal', rotulo: 'Regime Normal' },
]);

export const RegimeTributarioSchema = z.enum(REGIMES_TRIBUTARIOS);

export const RegimeTributarioOpcional = z
  .string()
  .max(40)
  .nullable()
  .transform((s, ctx) => {
    const t = (s ?? '').trim().toLowerCase();
    if (!t) return null;
    if ((REGIMES_TRIBUTARIOS as readonly string[]).includes(t)) return t as RegimeTributario;
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Regime tributário inválido.' });
    return z.NEVER;
  });

export function rotuloRegimeTributario(valor: string | null | undefined): string {
  const normalizado = (valor ?? '').trim().toLowerCase();
  if (!normalizado) return '';
  return OPCOES_REGIME_TRIBUTARIO.find((o) => o.valor === normalizado)?.rotulo ?? '';
}

/** Formata CNAE de 7 dígitos no padrão oficial `0000-0/00`; fora disso, devolve como veio. */
export function formatarCnae(valor: string | null | undefined): string {
  const d = (valor ?? '').replace(/\D/g, '');
  if (d.length !== 7) return (valor ?? '').trim();
  return `${d.slice(0, 4)}-${d[4]}/${d.slice(5)}`;
}

/** Formata data civil ISO (`AAAA-MM-DD`) em `DD/MM/AAAA`; fora do formato, devolve como veio. */
export function formatarDataCivil(valor: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((valor ?? '').trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (valor ?? '').trim();
}

