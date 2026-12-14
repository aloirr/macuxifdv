/**
 * Cabeçalho na faixa Azul noite (marca v1, T-0172; manual docs/marca/manual.md §4; guia docs/design/componentes.md §5.2).
 * Parte PURA: medidas e cores da faixa, testadas em Node. O componente é `CabecalhoTela` (ui.tsx), e o `Screen`
 * o monta com a prop `cabecalho`.
 *
 * A faixa começa na barra de status. Título e subtítulo usam cores claras quando estão nela.
 * A linha interativa recebe fundo claro e pode compartilhar espaço com o subtítulo.
 */
import { colors, layout } from './tokens';

export const CABECALHO = {
  /** respiro abaixo da barra de status */
  respiroTopo: 12,
  /** respiro abaixo do título (ou do subtítulo de baixo) */
  respiroBaixo: 16,
  /** Faixa compacta com uma linha de ações logo abaixo. */
  respiroBaixoCompacto: 10,
  lateral: layout.telaLateral,
  /** título: fonte do sistema 700, 22/28 (o h1Small) */
  tamanhoTitulo: 22,
  alturaLinhaTitulo: 28,
  /** subtítulo: fonte do sistema 400, 14 */
  tamanhoSubtitulo: 14,
  /** respiro entre a faixa e o primeiro bloco do corpo (no lugar dos 28 do `Screen` sem faixa) */
  respiroCorpo: 16,
  cores: {
    fundo: colors.faixa,
    titulo: colors.faixaTitulo,
    subtitulo: colors.faixaSub,
    /** "‹ Pedidos" dentro da faixa: o mesmo claro do subtítulo (8,07:1) */
    voltar: colors.faixaSub,
  },
} as const;

/** Altura única da faixa, sem a área segura (spec docs/design/componentes.md §5.2): 12 + foto 72 + 16 = 100 dp. */
export const ALTURA_CABECALHO = CABECALHO.respiroTopo + 72 + CABECALHO.respiroBaixo;

/** Altura mínima da faixa somando a área segura de cima (`useSafeAreaInsets().top`). */
export function alturaMinimaCabecalho(areaSeguraTopo: number): number {
  const topo = Number.isFinite(areaSeguraTopo) && areaSeguraTopo > 0 ? areaSeguraTopo : 0;
  return topo + ALTURA_CABECALHO;
}

/** Linhas da frase motivacional do Início (`type.fraseInicio`; componentes.md §5.5). */
export const LINHAS_FRASE_INICIO = 2;

/** Respiros da faixa para a área segura de cima do aparelho (`useSafeAreaInsets().top`). */
export function layoutCabecalho(areaSeguraTopo: number): { paddingTop: number; paddingBottom: number; paddingHorizontal: number; backgroundColor: string } {
  const topo = Number.isFinite(areaSeguraTopo) && areaSeguraTopo > 0 ? areaSeguraTopo : 0;
  return { paddingTop: topo + CABECALHO.respiroTopo, paddingBottom: CABECALHO.respiroBaixo, paddingHorizontal: CABECALHO.lateral, backgroundColor: CABECALHO.cores.fundo };
}

/**
 * Respiro de cima do conteúdo rolável. Sem faixa, o de hoje (`top`, somando a área segura); com a faixa, a área segura já ficou
 * nela e o corpo começa a `respiroCorpo` dela.
 */
export function respiroTopoDoConteudo(comCabecalho: boolean, top: number, areaSeguraTopo: number): number {
  if (comCabecalho) return CABECALHO.respiroCorpo;
  return Math.max(top, areaSeguraTopo + top - 12);
}

/** Ícones da barra de status: claros sobre a faixa Azul noite, escuros sobre o Pérola (o shell aplica; T-0172). */
export function estiloBarraDeStatus(comCabecalho: boolean): 'light' | 'dark' {
  return comCabecalho ? 'light' : 'dark';
}
