/**
 * Monitor da Integração ERP, uma linha por entidade (RF-INT-04; RN-INT-15). Funções puras que agregam os lotes recentes do
 * `MonitorResumo`: a regra de "reprocessável", "em andamento" e "linhas integradas" vem do domain; aqui só se compõe a linha e o texto.
 */
import { formatDataHoraCurta, formatDateTime, formatInt, formatTime, type AcaoDoMenu } from '@macuxi/ui/web';
import type { Entidade, ErroPrincipal, LoteListagemItem, MonitorResumo } from '../../contracts';
import { acaoSugerida, integradasDoLote, textoFalha, podeCancelarLote, podeReprocessarLote } from '../../domain';

export interface LinhaEntidade {
  entidade: Entidade;
  /** Lotes da entidade, do mais recente para o mais antigo. */
  lotes: LoteListagemItem[];
  ultimaCargaEm: string;
  comFalha: boolean;
  /** Hora (UTC) em que falhou o lote mais recente, quando ele falhou; nulo nos outros casos. */
  falhaEm: string | null;
  /** Erro principal do lote com falha mais recente (decisão 6 da T-0224); nulo sem falha ou sem erro de linha. */
  erroPrincipal: ErroPrincipal | null;
  /** Ids dos lotes que a tela pode reprocessar (RN-INT-15), do mais antigo para o mais recente. */
  reprocessaveis: string[];
}

const maisRecente = (a: LoteListagemItem, b: LoteListagemItem) =>
  Date.parse(b.recebido_em) - Date.parse(a.recebido_em);

/** Quando o lote falhou (conclusão, ou recebimento se não houver); nulo se não falhou. */
export const falhouEm = (l: LoteListagemItem): string | null =>
  l.status === 'falhou' ? (l.concluido_em ?? l.recebido_em) : null;

export function agruparPorEntidade(lotes: readonly LoteListagemItem[]): LinhaEntidade[] {
  const porEntidade = new Map<Entidade, LoteListagemItem[]>();
  for (const l of lotes) porEntidade.set(l.entidade, [...(porEntidade.get(l.entidade) ?? []), l]);
  const linhas = [...porEntidade].map(([entidade, grupo]): LinhaEntidade => {
    const ordenados = [...grupo].sort(maisRecente);
    const falhos = ordenados.filter((l) => podeReprocessarLote(l.status));
    const recente = ordenados[0] as LoteListagemItem;
    return {
      entidade,
      lotes: ordenados,
      ultimaCargaEm: recente.recebido_em,
      comFalha: falhos.length > 0,
      falhaEm: falhouEm(recente),
      erroPrincipal: falhos[0]?.erro_principal ?? null,
      reprocessaveis: falhos.map((l) => l.lote_id).reverse(),
    };
  });
  return linhas.sort(
    (a, b) =>
      Number(b.comFalha) - Number(a.comFalha) || Date.parse(b.ultimaCargaEm) - Date.parse(a.ultimaCargaEm),
  );
}

/** "x de y" linhas integradas; em andamento e cancelado a célula fica vazia: o lote cancelado não aplicou linha nenhuma (RN-INT-15). */
export const textoLinhas = (
  estado: LoteListagemItem['status'],
  recebidas: number,
  comErro: number,
): string =>
  podeCancelarLote(estado) || estado === 'cancelado'
    ? ''
    : `${formatInt(integradasDoLote(estado, recebidas, comErro))} de ${formatInt(recebidas)}`;

/** Linhas do lote com erro (coluna "Com erro" do log); em andamento e cancelado a célula fica vazia, como em `textoLinhas`. */
export const textoComErro = (estado: LoteListagemItem['status'], comErro: number): string =>
  podeCancelarLote(estado) || estado === 'cancelado' ? '' : formatInt(comErro);

/** Hora da falha no fuso do tenant; se cair em outro dia que o do recebimento, leva a data. */
export function horaDaFalha(quando: string, recebidoEm: string, tz: string): string {
  const outroDia =
    formatDataHoraCurta(quando, tz).slice(0, 5) !== formatDataHoraCurta(recebidoEm, tz).slice(0, 5);
  return outroDia ? formatDataHoraCurta(quando, tz) : formatTime(quando, tz);
}

/** Coluna "Última carga": "15/11 às 01:02", só a data e a hora (a hora da falha fica no log). */
export const textoUltimaCarga = (linha: LinhaEntidade, tz: string): string => formatDateTime(linha.ultimaCargaEm, tz);

/** Coluna "Lotes": a quantidade de lotes recentes da entidade, em número (sem sufixo). */
export const textoLotes = (linha: LinhaEntidade): string => formatInt(linha.lotes.length);

/** Coluna "Falha" (RF-INT-04): "12 linhas sem campo obrigatório"; vazia sem falha. */
export const textoFalhaDaLinha = (linha: LinhaEntidade): string => (linha.comFalha ? textoFalha(linha.erroPrincipal) : '');

/** Coluna "Ação sugerida" (RF-INT-04): só o que fazer, sem repetir a Falha; vazia sem falha. */
export const textoAcaoDaLinha = (linha: LinhaEntidade): string =>
  linha.comFalha ? acaoSugerida(linha.erroPrincipal?.codigo ?? null) : '';

/** "‹conector› · v‹versão› · última carga recebida 15/11 às 01:02"; vazio se não há lote. O conector é o do lote mais recente. */
export function cabecalhoDoMonitor(
  lotes: readonly LoteListagemItem[],
  conectores: MonitorResumo['conectores'],
  tz: string,
): string {
  const recente = [...lotes].sort(maisRecente)[0];
  if (!recente) return '';
  const versao = conectores.find((c) => c.conector_id === recente.conector_id)?.versao_conector;
  return [
    recente.conector_id,
    versao ? `v${versao}` : null,
    `última carga recebida ${formatDateTime(recente.recebido_em, tz)}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Itens do menu "⋯" da linha da entidade (revisão v1.0.31, R2-3): "Reprocessar" só com falha reprocessável (RN-INT-15), desligado
 * enquanto um reprocesso corre, e "Visualizar log" sempre. Os `testId` são os dos botões de antes.
 */
export function menuDaEntidade(
  l: LinhaEntidade,
  o: { reprocessando: boolean; aoReprocessar: (ids: readonly string[]) => void; aoAbrirHistorico: () => void },
): AcaoDoMenu[] {
  const historico: AcaoDoMenu = {
    id: 'historico',
    rotulo: 'Visualizar log',
    aoEscolher: o.aoAbrirHistorico,
    testId: `integracao.entidade.historico.${l.entidade}`,
  };
  if (!l.comFalha) return [historico];
  return [
    {
      id: 'reprocessar',
      rotulo: 'Reprocessar',
      desligada: o.reprocessando,
      aoEscolher: () => o.aoReprocessar(l.reprocessaveis),
      testId: `integracao.entidade.reprocessar.${l.entidade}`,
    },
    historico,
  ];
}
