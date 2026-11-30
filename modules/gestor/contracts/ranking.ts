/** Ranking da equipe por indicador e período (RF-GES-03). Desempate total e documentado em docs/modulos/gestor/regras.md. */
import { z } from 'zod';
import { BASES_APURACAO } from './parametros';

/** RN-CORE-21: base das vendas pelo tipo da meta; `misto` = a lista mistura pessoas de pedido e de faturamento. */
export const BaseDasVendas = z.enum([...BASES_APURACAO, 'misto']);
export type BaseDasVendas = z.infer<typeof BaseDasVendas>;
export const BASE_DAS_VENDAS_ROTULO: Readonly<Record<BaseDasVendas, string>> = {
  aprovado: 'base: pedidos aprovados',
  faturado: 'base: notas faturadas',
  misto: 'base: pela meta de cada pessoa',
};
import { InstanteUtc, IsoDate, PerfilContrato, PeriodoRanking, Uuid } from './base';

export const INDICADORES_RANKING = [
  'vendas_cents',
  'pedidos',
  'positivados',
  'ticket_medio_cents',
  'atingimento_meta_pct',
  'cobertura_pct',
  'conformidade_pct',
  'ruptura_pct',
] as const;
export const IndicadorRanking = z.enum(INDICADORES_RANKING);
export type IndicadorRanking = z.infer<typeof IndicadorRanking>;

export const LinhaRanking = z
  .object({
    /** 1, 2, 3… sem repetir (o desempate é total); `null` = sem dado no período (listado no fim). */
    posicao: z.number().int().positive().nullable(),
    usuario_id: Uuid,
    nome: z.string().min(1).max(200),
    perfil: PerfilContrato,
    valor: z.number().nullable(),
    vendas_cents: z.number().int().nonnegative(),
    pedidos: z.number().int().nonnegative(),
  })
  .strict();
export type LinhaRanking = z.infer<typeof LinhaRanking>;

export const RankingEquipe = z
  .object({
    indicador: IndicadorRanking,
    periodo: PeriodoRanking,
    /** Primeiro e último dia (datas civis no fuso do tenant). */
    inicio: IsoDate,
    fim: IsoDate,
    /** `maior` = quanto maior, melhor; `menor` = quanto menor, melhor (ex.: ruptura). */
    sentido: z.enum(['maior', 'menor']),
    linhas: z.array(LinhaRanking),
    /** RN-CORE-21: base das vendas pelo tipo da meta; só nos indicadores em dinheiro (Vendas e Ticket médio). */
    base_apuracao: BaseDasVendas.optional(),
    calculado_em: InstanteUtc,
  })
  .strict();
export type RankingEquipe = z.infer<typeof RankingEquipe>;
