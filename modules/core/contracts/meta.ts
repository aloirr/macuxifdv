/** Metas e indicadores básicos (desenho T-0016 §6.2; RN-CORE-20 a 22). */
import { z } from 'zod';
import { INDICADORES_META, TIPOS_META } from './sync';

export type TipoMeta = (typeof TIPOS_META)[number];

const AnoMes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const PutMetaSchema = z.object({ indicador: z.enum(INDICADORES_META), valor: z.number().int().min(0), tipo: z.enum(TIPOS_META).optional() }).strict();
export type PutMeta = z.infer<typeof PutMetaSchema>;

export const IndicadoresSchema = z.object({
  periodo: AnoMes,
  usuario_id: z.string().uuid(),
  planejados: z.number().int(),
  visitados: z.number().int(),
  /** Pontos-base (8500 = 85,00%). */
  cobertura_pct: z.number().int(),
  positivados: z.number().int().nullable().optional(),
  realizado_cents: z.number().int().nullable().optional(),
  meta_cents: z.number().int().nullable().optional(),
  dias_uteis_restantes: z.number().int(),
  necessidade_diaria_cents: z.number().int().nullable().optional(),
});
export type Indicadores = z.infer<typeof IndicadoresSchema>;

export const MetasQuerySchema = z.object({ periodo: AnoMes.optional(), usuario_id: z.string().uuid().optional() }).strict();
export type MetasQuery = z.infer<typeof MetasQuerySchema>;
export const MetaParamsSchema = z.object({ usuarioId: z.string().uuid(), periodo: AnoMes });
export const MetasListaSchema = z.object({
  periodo: AnoMes,
  itens: z.array(z.object({ usuario_id: z.string().uuid(), indicador: z.enum(INDICADORES_META), valor: z.number().int(), tipo: z.enum(TIPOS_META) })),
});
export type MetasLista = z.infer<typeof MetasListaSchema>;

export const LinhaPainelSchema = z.object({
  indicador: z.enum(INDICADORES_META),
  meta: z.number().int(),
  realizado: z.number().int().nullable(),
  /** Pontos-base (10000 = 100,00%). */
  atingimento_pct: z.number().int().nullable(),
});
export const PainelMetasSchema = z.object({
  usuario_id: z.string().uuid(),
  usuario_nome: z.string(),
  indicadores: IndicadoresSchema,
  metas: z.array(LinhaPainelSchema),
});
export type PainelMetas = z.infer<typeof PainelMetasSchema>;
/** RN-CORE-21: base das vendas do painel, pelo tipo das metas mostradas; `misto` = há metas de pedido e de faturamento. */
export const BaseApuracaoSchema = z.enum(['aprovado', 'faturado', 'misto']);
export type BaseApuracao = z.infer<typeof BaseApuracaoSchema>;
/** RN-CORE-21: texto curto da base das vendas, mostrado uma vez por tela (BKO e gestão). */
export const BASE_APURACAO_ROTULO: Readonly<Record<BaseApuracao, string>> = {
  aprovado: 'base: pedidos aprovados',
  faturado: 'base: notas faturadas',
  misto: 'base: pela meta de cada pessoa',
};

/** RN-CORE-21: base de uma meta de venda pelo tipo (pedido = aprovados; faturamento = notas). Fonte única do Core e do Gestor. */
export function baseDoTipoDaMeta(tipo: TipoMeta): Exclude<BaseApuracao, 'misto'> {
  return tipo === 'faturamento' ? 'faturado' : 'aprovado';
}

/**
 * RN-CORE-21: base do painel/ranking pelos tipos das metas de venda (`venda_cents`) de QUEM TEM meta de venda;
 * quem não tem meta fica fora da conta. Duas bases = `misto`; ninguém com meta = pedidos aprovados.
 */
export function baseDoPainel(tiposDeQuemTemMetaDeVenda: Iterable<TipoMeta>): BaseApuracao {
  const bases = new Set([...tiposDeQuemTemMetaDeVenda].map(baseDoTipoDaMeta));
  if (bases.size > 1) return 'misto';
  return bases.has('faturado') ? 'faturado' : 'aprovado';
}

/** RN-CORE-21: linha de faturamento do ERP (uma nota/retorno, ou devolução avulsa com `valor_cents` 0 e `devolvido_cents`). */
export interface LinhaFaturada {
  valor_cents: number;
  cancelado_cents?: number | null;
  devolvido_cents?: number | null;
}

/**
 * RN-CORE-21: faturado líquido = max(0, Σ(valor − cancelado − devolvido)). O corte em zero é só no TOTAL, nunca por nota,
 * para a devolução avulsa de outra competência debitar. Quem chama filtra o período antes.
 */
export function liquidoFaturado(linhas: readonly LinhaFaturada[]): number {
  return Math.max(0, linhas.reduce((s, f) => s + f.valor_cents - (f.cancelado_cents ?? 0) - (f.devolvido_cents ?? 0), 0));
}

export const IndicadoresListaSchema = z.object({
  periodo: AnoMes,
  /** RN-CORE-21 (T-0210): base pelo tipo das metas de venda das pessoas listadas (só quem tem meta de venda; ninguém com meta = pedido), nunca por parâmetro do tenant. */
  base_apuracao: BaseApuracaoSchema,
  /** RN-CORE-21: `parcial` até o 2º dia útil do mês seguinte (`fechamento_em`), depois `fechado`. */
  situacao: z.enum(['parcial', 'fechado']).optional(),
  fechamento_em: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  itens: z.array(PainelMetasSchema),
});
export type IndicadoresLista = z.infer<typeof IndicadoresListaSchema>;

// ---------- BKO de metas (T-0068; RN-CORE-20, RN-CORE-21) ----------
export const PainelMetasBkoQuerySchema = z
  .object({ periodo: AnoMes.optional(), equipe_id: z.string().uuid().optional(), usuario_id: z.string().uuid().optional() })
  .strict();
export type PainelMetasBkoQuery = z.infer<typeof PainelMetasBkoQuerySchema>;

/** Uma linha por usuário de campo e indicador. `meta` 0 = sem meta definida (atingimento nulo). */
export const LinhaMetaBkoSchema = z.object({
  usuario_id: z.string().uuid(),
  usuario_nome: z.string(),
  equipe_id: z.string().uuid().nullable(),
  indicador: z.enum(INDICADORES_META),
  tipo: z.enum(TIPOS_META),
  /** Centavos (`venda_cents`), contagem ou pontos-base (`cobertura_pct`). */
  meta: z.number().int(),
  realizado: z.number().int().nullable(),
  /** Pontos-base (10000 = 100,00%). */
  atingimento_pct: z.number().int().nullable(),
  /** O usuário logado pode editar esta meta (RN-CORE-20, domínio `podeEditarMetaDe`). */
  editavel: z.boolean(),
});
export type LinhaMetaBko = z.infer<typeof LinhaMetaBkoSchema>;

export const PainelMetasBkoSchema = z.object({
  periodo: AnoMes,
  base_apuracao: BaseApuracaoSchema,
  situacao: z.enum(['parcial', 'fechado']).optional(),
  fechamento_em: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  linhas: z.array(LinhaMetaBkoSchema),
});
export type PainelMetasBko = z.infer<typeof PainelMetasBkoSchema>;

/** Meta por equipe: o mesmo corpo da meta individual, aplicado a cada vendedor/promotor ativo da equipe. */
export const MetaEquipeSchema = PutMetaSchema;
export const MetaEquipeParamsSchema = z.object({ equipeId: z.string().uuid(), periodo: AnoMes });
export const MetaEquipeRespostaSchema = z.object({
  equipe_id: z.string().uuid(),
  periodo: AnoMes,
  indicador: z.enum(INDICADORES_META),
  valor: z.number().int(),
  tipo: z.enum(TIPOS_META),
  usuarios: z.array(z.string().uuid()),
  alterados: z.number().int(),
});
export type MetaEquipeResposta = z.infer<typeof MetaEquipeRespostaSchema>;

/** Copiar do mês anterior (T-0068): não sobrescreve meta já definida no mês de destino. */
export const CopiarMetasSchema = z.object({ de: AnoMes, para: AnoMes, equipe_id: z.string().uuid().optional() }).strict();
export type CopiarMetas = z.infer<typeof CopiarMetasSchema>;
export const CopiarMetasRespostaSchema = z.object({ de: AnoMes, para: AnoMes, copiadas: z.number().int(), ignoradas: z.number().int() });
export type CopiarMetasResposta = z.infer<typeof CopiarMetasRespostaSchema>;
