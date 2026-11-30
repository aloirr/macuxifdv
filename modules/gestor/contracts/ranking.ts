/** Ranking da equipe por indicador e período (RF-GES-03). Desempate total e documentado em docs/modulos/gestor/regras.md. */
import { z } from 'zod';
import { BaseApuracaoSchema, type BaseApuracao } from '@macuxi/core/contracts';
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
    /** Compatível com o app antigo (enum fechado): omitido quando a base é `misto`. Telas novas leem `base_vendas ?? base_apuracao`. */
    base_apuracao: BaseApuracaoSchema.exclude(['misto']).optional(),
    /** RN-CORE-21: base das vendas pelo tipo da meta (inclui `misto`); só nos indicadores em dinheiro (Vendas e Ticket médio). */
    base_vendas: BaseApuracaoSchema.optional(),
    calculado_em: InstanteUtc,
  })
  .strict();
export type RankingEquipe = z.infer<typeof RankingEquipe>;

/** Base de apuração que o ranking mostra: `base_vendas` (Gestão novo) ou, na resposta antiga, `base_apuracao`; `undefined` quando não há base (indicador sem vendas). */
export function baseDoRanking(r: { base_vendas?: BaseApuracao | undefined; base_apuracao?: BaseApuracao | undefined }): BaseApuracao | undefined {
  return r.base_vendas ?? r.base_apuracao;
}
