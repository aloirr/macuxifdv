/**
 * Sino do shell (T-0170; desenho `docs/desenho/tarefas-consultor.md` §7.2): parte pura, roda em Node nos testes.
 * Aqui ficam só os destinos do balão; o botão, a bolinha, as cores e a leitura são do `SinoNotificacoes` do kit (RD-2450).
 * O total vem do `sino.total` do Core
 * (`useInicioCampo()`, `contarSino`: recados não lidos + tarefas novas, RN-CORE-TAR-07), contado uma vez no layout.
 */
export const ROTA_RECADOS_E_TAREFAS = 'recados-e-tarefas';
/** Central antiga, enquanto o Core não registra a página de Recados e tarefas. */
export const ROTA_NOTIFICACOES = 'notificacoes';

/** "Ver todos": a tela Recados e tarefas quando existe para o usuário; senão a central de notificações. */
export function destinoVerTodos(telaExiste: (caminho: string) => boolean): string {
  return telaExiste(ROTA_RECADOS_E_TAREFAS) ? `/m/${ROTA_RECADOS_E_TAREFAS}` : `/m/${ROTA_NOTIFICACOES}`;
}

/** Detalhe da tarefa aberto pelo balão (página `tarefa` do Core, parâmetro `id`). */
export function destinoDaTarefa(tarefaId: string): string {
  return `/m/tarefa?id=${encodeURIComponent(tarefaId)}`;
}

/** Altura mínima segura da barra de 3 botões do Android (`||| O <`) dentro do `<Modal>` do sino. */
export const PISO_NAV_ANDROID_SINO = 48;
/** Folga visual entre o balão do sino e a barra de navegação ou borda inferior da tela (dp). */
export const FOLGA_INFERIOR_SINO = 16;
/** Distância entre a área segura do topo e o início do balão do sino (dp). */
export const DESLOCAMENTO_TOPO_SINO = 72;

/**
 * Respiro inferior seguro do Modal do sino:
 * - Android: `Math.max(insets.bottom, 48) + 16`, garantindo espaço acima da barra de 3 botões mesmo se o Modal reportar inset 0;
 * - iOS / demais: `insets.bottom + 16`.
 */
export function respiroInferiorDoSino(insetBaixo: number, ehAndroid: boolean): number {
  const inset = Number.isFinite(insetBaixo) ? Math.max(0, Math.round(insetBaixo)) : 0;
  return (ehAndroid ? Math.max(inset, PISO_NAV_ANDROID_SINO) : inset) + FOLGA_INFERIOR_SINO;
}

/** Altura máxima segura do balão rolável dentro da janela, descontando topo seguro e respiro inferior. */
export function alturaMaximaDoBalao(alturaJanela: number, topoSeguro: number, respiroInferior: number): number | undefined {
  if (!Number.isFinite(alturaJanela) || alturaJanela <= 0) return undefined;
  const topo = (Number.isFinite(topoSeguro) ? Math.max(0, Math.round(topoSeguro)) : 0) + DESLOCAMENTO_TOPO_SINO;
  const baixo = Number.isFinite(respiroInferior) ? Math.max(0, Math.round(respiroInferior)) : 0;
  return Math.max(200, Math.round(alturaJanela - topo - baixo));
}
