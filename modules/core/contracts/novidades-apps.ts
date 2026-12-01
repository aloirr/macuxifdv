/**
 * `GET /v1/core/apps/novidades` (T-0218, RN-CORE-67): o que mudou em cada versão dos apps (Macuxi Campo e Macuxi Gestão) e se o
 * usuário pode baixar cada um. Fonte do texto: `modules/core/api/novidades-apps.json`, validado por `NovidadesAppsArquivoSchema`.
 */
import { VARIANTES_APP, versaoAppValida } from '@macuxi/platform-sdk';
import { z } from 'zod';

const Variante = z.enum(VARIANTES_APP);
const Versao = z.string().refine(versaoAppValida, 'Use o formato X.Y.Z.');
const Itens = z.array(z.string().min(1).max(160)).max(12).default([]);

export const DestaqueNovidadeSchema = z.object({ titulo: z.string().min(1).max(60), texto: z.string().min(1).max(140) }).strict();

export const EntradaNovidadeAppSchema = z
  .object({
    versao: Versao,
    /** Data de calendário da liberação (`AAAA-MM-DD`), sem fuso. */
    data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    apps: z.array(Variante).min(1),
    destaque: DestaqueNovidadeSchema.optional(),
    novidades: Itens,
    correcoes: Itens,
  })
  .strict();
export type EntradaNovidadeApp = z.infer<typeof EntradaNovidadeAppSchema>;

/** Negativo se `a` < `b`, positivo se `a` > `b` (comparação numérica X, Y, Z). */
export function comparaVersaoApp(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/** O arquivo versionado: versões em ordem decrescente, sem repetição. */
export const NovidadesAppsArquivoSchema = z
  .object({ versoes: z.array(EntradaNovidadeAppSchema) })
  .strict()
  .superRefine((arq, ctx) => {
    for (let i = 1; i < arq.versoes.length; i++) {
      const c = comparaVersaoApp(arq.versoes[i - 1]!.versao, arq.versoes[i]!.versao);
      if (c === 0) ctx.addIssue({ code: 'custom', path: ['versoes', i, 'versao'], message: 'Versão repetida.' });
      else if (c < 0) ctx.addIssue({ code: 'custom', path: ['versoes', i, 'versao'], message: 'Ordem decrescente: a mais nova primeiro.' });
    }
  });
export type NovidadesAppsArquivo = z.infer<typeof NovidadesAppsArquivoSchema>;

export const MOTIVOS_APP_NAO_BAIXAVEL = ['SEM_PERMISSAO', 'APP_SEM_LICENCA', 'APP_SEM_PACOTE'] as const;
export type MotivoAppNaoBaixavel = (typeof MOTIVOS_APP_NAO_BAIXAVEL)[number];

export const NovidadeDoAppSchema = z
  .object({
    variante: Variante,
    versao: z.string().nullable(),
    publicada_em: z.string().nullable(),
    motivo: z.enum(MOTIVOS_APP_NAO_BAIXAVEL).nullable(),
    /** T-0219: o link fixo do app; só com `motivo === null` (quem tem `app.baixar`, app licenciado e publicado). */
    link: z.string().url().nullable(),
  })
  .strict();
export type NovidadeDoApp = z.infer<typeof NovidadeDoAppSchema>;

export const VersaoComVigenciaSchema = EntradaNovidadeAppSchema.extend({ vigente_em: z.array(Variante) }).strict();
export type VersaoComVigencia = z.infer<typeof VersaoComVigenciaSchema>;

export const NovidadesAppsRespostaSchema = z.object({ apps: z.array(NovidadeDoAppSchema), versoes: z.array(VersaoComVigenciaSchema) }).strict();
export type NovidadesAppsResposta = z.infer<typeof NovidadesAppsRespostaSchema>;
