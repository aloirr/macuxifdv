/**
 * Navegação do Treinamento dentro do shell: toda tela de módulo abre em `/m/<caminho>` (ADR 0003).
 * Os caminhos precisam bater com `moduloApp.paginas` (index.ts).
 */
import { router } from 'expo-router';

export const CAMINHO_TREINAR = 'treinar';
export const CAMINHO_TRILHA = 'treinar-trilha';
export const CAMINHO_LICAO = 'treinar-licao';
export const CAMINHO_QUIZ = 'treinar-quiz';
export const CAMINHO_RANKING = 'treinar-ranking';

const rota = (caminho: string, params: Record<string, string | undefined> = {}) => {
  const qs = Object.entries(params)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`)
    .join('&');
  return `/m/${caminho}${qs ? `?${qs}` : ''}`;
};

export const hrefTreinar = () => rota(CAMINHO_TREINAR);
export const hrefTrilha = (id: string) => rota(CAMINHO_TRILHA, { id });

type OrigemEtapa = typeof CAMINHO_TREINAR;
// Começar e Continuar pulam o mapa. Preserve a origem ao substituir uma etapa pela próxima.
export function contextoDaEtapa(trilha: { id: string; titulo: string }, origem: unknown) {
  const peloAtalho = origem === CAMINHO_TREINAR;
  return {
    origem: peloAtalho ? CAMINHO_TREINAR : undefined,
    voltar: peloAtalho
      ? { label: 'Treinar', fallback: hrefTreinar() }
      : { label: trilha.titulo, fallback: hrefTrilha(trilha.id) },
  } as const;
}

export const hrefLicao = (id: string, origem?: OrigemEtapa) => rota(CAMINHO_LICAO, { id, origem });
export const hrefQuiz = (licaoId: string, tempoSeg: number, origem?: OrigemEtapa) =>
  rota(CAMINHO_QUIZ, { licao: licaoId, tempo: String(Math.max(0, Math.floor(tempoSeg))), origem });
export const hrefRanking = () => rota(CAMINHO_RANKING);

export const irParaTreinar = () => router.navigate(hrefTreinar() as never);
export const irParaTrilha = (id: string) => router.push(hrefTrilha(id) as never);
export const irParaLicao = (id: string, origem?: OrigemEtapa) => router.push(hrefLicao(id, origem) as never);
// No atalho de Treinar a trilha pode não ter sido aberta. O replace retira a etapa atual
// e o histórico do shell volta ao mapa já existente quando o id coincide.
export const voltarParaTrilha = (id: string) => router.replace(hrefTrilha(id) as never);
// Ao continuar, não deixe uma lição ou um quiz concluído atrás da próxima etapa.
export const avancarParaLicao = (id: string, origem?: OrigemEtapa) => router.replace(hrefLicao(id, origem) as never);
export const irParaQuiz = (licaoId: string, tempoSeg: number, origem?: OrigemEtapa) =>
  router.replace(hrefQuiz(licaoId, tempoSeg, origem) as never);
export const irParaRanking = () => router.push(hrefRanking() as never);
