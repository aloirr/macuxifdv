/**
 * Regra 12 (dono do produto, 30/11/2026 ~09h45, "P2 sim"): os botões da tela ficam embaixo e juntos, numa barra fixa no
 * rodapé da página; a ação principal à esquerda, as destrutivas à direita. Vale para tela nova ou mexida, inclusive as
 * entradas. Spec: docs/design/v1044-entrada-sem-empresa.md §6. Parte PURA da `BarraDeAcoes` (web e mobile): ordem, conferência
 * e medidas. Sem React: roda em Node (Vitest).
 */
import { emDesenvolvimento } from './aviso';

/** Papel da ação na barra: define a ordem e o nível do botão (a cor vem do nível, nunca da posição). */
export type PapelNaBarra = 'principal' | 'secundaria' | 'perigo';

const ORDEM: Record<PapelNaBarra, number> = { principal: 0, secundaria: 1, perigo: 2 };

/** Ordena para a tela: principal, depois as secundárias, depois as destrutivas; dentro do mesmo papel, a ordem de quem chama. */
export function ordenarAcoesDaBarra<T extends { papel: PapelNaBarra }>(acoes: ReadonlyArray<T>): T[] {
  return acoes
    .map((a, i) => ({ a, i }))
    .sort((x, y) => ORDEM[x.a.papel] - ORDEM[y.a.papel] || x.i - y.i)
    .map(({ a }) => a);
}

export const BARRA_DE_ACOES = {
  /** No máximo 3 botões na barra (no celular, até 2 por linha; o 3º desce para uma 2ª linha). */
  maxAcoes: 3,
  /** Celular: botões por linha, cada um com a mesma largura. */
  porLinhaNoCelular: 2,
  /** Celular: todos os botões da barra com 52 de altura (alinhados); o nível vem da cor. */
  alturaNoCelular: 52,
  /** Respiro da barra (topo e laterais) e entre os botões. */
  respiro: { topo: 12, lados: 20, baixoMinimo: 12, entre: 12 },
  /** Web: altura reservada no fim do conteúdo para a barra fixa não cobrir o último campo (42 do botão + 2 × 12 + 1 da linha). */
  reservaNoWeb: 72,
  /** Web: largura mínima de cada botão a partir de 640 px. */
  larguraMinimaNoWeb: 160,
} as const;

/**
 * Confere a barra; devolve os problemas (vazio = ok). Serve ao teste de cada tela e à revisão de UX:
 * uma só principal, nenhuma vazia, no máximo `maxAcoes`, rótulo preenchido.
 */
export function conferirBarraDeAcoes(acoes: ReadonlyArray<{ papel: PapelNaBarra; rotulo: string }>): string[] {
  const problemas: string[] = [];
  if (acoes.length === 0) problemas.push('barra sem ação');
  if (acoes.length > BARRA_DE_ACOES.maxAcoes) problemas.push(`mais de ${BARRA_DE_ACOES.maxAcoes} ações na barra`);
  if (acoes.filter((a) => a.papel === 'principal').length > 1) problemas.push('mais de uma ação principal');
  if (acoes.some((a) => a.rotulo.trim() === '')) problemas.push('ação sem rótulo');
  return problemas;
}

/** Em desenvolvimento, acusa no console o que `conferirBarraDeAcoes` achar; em produção, nada. */
export function acusarBarraDeAcoes(acoes: ReadonlyArray<{ papel: PapelNaBarra; rotulo: string }>, dev: boolean = emDesenvolvimento()): void {
  if (!dev) return;
  for (const p of conferirBarraDeAcoes(acoes)) console.error(`BarraDeAcoes: ${p} (regra 12, docs/design/v1044-entrada-sem-empresa.md §6).`);
}
