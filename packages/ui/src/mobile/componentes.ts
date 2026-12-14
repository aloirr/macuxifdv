/**
 * Parte PURA dos componentes genéricos de formulário e resumo (T-0071, fatia 4): contador da aba, limites do passo,
 * leitura da quantidade digitada e folga de toque. Sem react-native: roda em Node (Vitest) e é reexportada por
 * `@macuxi/ui/mobile/puro`. Nenhum texto de tela mora aqui: rótulos chegam por props.
 */

import { CASAS_QUANTIDADE, truncarCasas } from '@macuxi/comum/quantidade';

import { radius } from './tokens';

/** Alvo de toque mínimo dos componentes (48 dp, Material). */
export const ALVO_TOQUE = 48;

/** Preserve dois alvos para campo e rótulo. As alturas já incluem as áreas seguras e o teclado. */
export function rolarFormularioInteiro(altura: number, topo: number, acoes: number, escala: number): boolean {
  return altura - topo - acoes < 2 * ALVO_TOQUE * Math.max(1, escala);
}

/**
 * Na barra inferior cada nome recebe espaço proporcional ao texto. Quando a média
 * cai abaixo de 56 dp (48 de texto + 4 de cada lado) na escala pedida, ocupar
 * duas linhas sem remontar os botões. O flexGrow distribui a sobra em cada linha.
 */
export function baseDasAbas(quantidade: number, largura: number, escala: number): `${number}%` | undefined {
  const larguraPorAba = Math.max(ALVO_TOQUE, 56 * escala);
  if (quantidade < 2 || largura >= larguraPorAba * quantidade) return undefined;
  return `${Math.floor(100 / Math.ceil(quantidade / 2))}%`;
}

/** "Itens" + 3 → "Itens (3)". Sem contador (undefined/null) devolve só o rótulo. */
export function rotuloComContador(rotulo: string, contador?: number | null): string {
  if (contador === undefined || contador === null || !Number.isFinite(contador)) return rotulo;
  return `${rotulo} (${Math.trunc(contador)})`;
}

/** Casas que o passo decimal aceita no máximo (quantidade em KG e M, ADR 0076): as mesmas da quantidade no `@macuxi/comum`. */
export const CASAS_MAX_PASSO = CASAS_QUANTIDADE;

/** Limita o valor do passo (stepper) entre `min` e `max` (sem `max`, sem teto), cortado em `casas` casas (0 = inteiro). */
export function limitarPasso(valor: number, min = 0, max?: number, casas = 0): number {
  if (!Number.isFinite(valor)) return min;
  const n = truncarCasas(valor, casas);
  const comTeto = max === undefined ? n : Math.min(max, n);
  return Math.max(min, comTeto);
}

/**
 * Próximo valor do passo ao tocar − (`-1`) ou + (`+1`), já limitado. No passo decimal (`casas` informado, inclusive 0 com a
 * trava fechada) a conta é em inteiros na escala (1,25 + 1 = 2,25 exato) e o − que passaria do mínimo deixa o valor como
 * está (0,5 kg não vira o mínimo). Sem `casas` (passo inteiro) o − encosta no mínimo.
 */
export function proximoPasso(valor: number, direcao: -1 | 1, passo = 1, min = 0, max?: number, casas?: number): number {
  if (casas === undefined) return limitarPasso(valor + direcao * passo, min, max);
  casas = Math.max(0, Math.trunc(casas));
  const e = 10 ** casas;
  const novo = (Math.round(valor * e) + direcao * Math.round(passo * e)) / e;
  if (novo < min) return limitarPasso(valor, min, max, casas);
  return limitarPasso(novo, min, max, casas);
}

/**
 * Lê a quantidade digitada no passo decimal ("1,25", "1.25", "3"): vírgula ou ponto separa as casas; casas além de `casas` são
 * cortadas. Com `casas` 0 vale só o inteiro e `fracaoRecusada` avisa que a pessoa digitou a vírgula (a tela mostra o aviso).
 * Sem dígito → valor null (a tela mantém o valor anterior).
 */
export function lerQuantidadeComCasas(texto: string, casas: number): { valor: number | null; fracaoRecusada: boolean } {
  const limpo = texto.replace(/[^\d.,]/g, '');
  const sep = limpo.search(/[.,]/);
  const inteiro = (sep < 0 ? limpo : limpo.slice(0, sep)).replace(/\D/g, '');
  const fracao = sep < 0 ? '' : limpo.slice(sep + 1).replace(/\D/g, '').slice(0, Math.max(0, casas));
  const fracaoRecusada = casas <= 0 && sep >= 0;
  if (inteiro === '' && fracao === '') return { valor: null, fracaoRecusada };
  const valor = Number(`${inteiro || '0'}${fracao ? `.${fracao}` : ''}`);
  return { valor, fracaoRecusada };
}

/** Teclado do passo (ADR 0076 E4): decimal com casas > 0 abre o teclado com vírgula; sem decimal ou com a trava
 * fechada (casas 0) abre o numérico inteiro. */
export function tecladoDoPasso(casas?: number): 'number-pad' | 'decimal-pad' {
  return passoLargo(casas) ? 'decimal-pad' : 'number-pad';
}

/** Largura de 88 dp do campo do passo (ADR 0076): só com casas > 0, quando "1,25" precisa de espaço; com a trava fechada
 * (casas 0, CX/UN) o campo fica na largura do inteiro, e quem copia a largura dele (seletor de embalagem) também. */
export function passoLargo(casas?: number): boolean {
  return casas !== undefined && Math.trunc(casas) > 0;
}

/** Texto do passo: com casas, vírgula e sem zeros à direita (1,25 · 3); sem casas, o inteiro. */
export function textoDoPasso(valor: number, casas = 0): string {
  return String(truncarCasas(valor, casas)).replace('.', ',');
}

/** Lê a quantidade digitada ("12", " 3 ", "1.000"). Texto sem dígito → null (a tela mantém o valor anterior). */
export function lerQuantidade(texto: string): number | null {
  const digitos = texto.replace(/\D/g, '');
  if (digitos === '') return null;
  return Number.parseInt(digitos, 10);
}

/** Folga de toque (hitSlop) de cada lado para um elemento visual de `visual` dp alcançar o alvo de 48 dp. */
export function folgaDeToque(visual: number, alvo = ALVO_TOQUE): number {
  return Math.max(0, Math.ceil((alvo - visual) / 2));
}

/** Altura mínima do carregando dentro de cartão (ranking, lista de trilhas): o cartão não colapsa enquanto busca. */
export const ALTURA_CARREGANDO_EMBUTIDO = 96;

/** Layout do carregando (sem cor). Tela cheia ocupa o espaço que sobra; embutido (dentro de cartão) não estica:
 * altura mínima fixa, centralizado, e o fundo fica com o cartão (sem faixa cinza). */
export function layoutCarregando(embutido: boolean): {
  flex?: number;
  minHeight?: number;
  alignSelf?: 'stretch';
  alignItems: 'center';
  justifyContent: 'center';
} {
  if (embutido) return { minHeight: ALTURA_CARREGANDO_EMBUTIDO, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' };
  return { flex: 1, alignItems: 'center', justifyContent: 'center' };
}

// ---------- voltar (T-0072, R-20261105-132419) ----------

/** O que o shell informa ao `BackLink` pelo `ProvedorVoltar`: o rótulo de para onde o voltar leva ("Início", "Mais"). */
export interface VoltarDaTela {
  readonly rotulo: string;
}

/**
 * Rótulo visível e lido do `BackLink`. Com o valor do shell (raiz de uma pilha aberta de fora), vale o rótulo do shell; sem ele
 * (null, undefined ou rótulo em branco), vale o `label` do módulo, como antes.
 */
export function rotuloDoVoltar(label: string, voltar: VoltarDaTela | null | undefined): { visivel: string; acessivel: string } {
  const doShell = voltar?.rotulo?.trim();
  const visivel = doShell ? doShell : label;
  return { visivel, acessivel: visivel === 'Voltar' ? visivel : `Voltar para ${visivel}` };
}

/** T-0128: o bloqueio de saída do shell, visto pelo `BackLink` (`ProvedorSaidaDaTela`). Mesmo formato do `bloqueioDoShell`. */
export interface SaidaDaTela {
  /** Segura a saída se houver formulário alterado (`seguir` roda depois, se a pessoa confirmar) e devolve `true`; senão chama `seguir` na hora. */
  tentarSair(seguir: () => void): boolean;
}

/**
 * Toque no `BackLink` (T-0128, RN-VEN-38): a tela que passa `aoVoltar` decide sozinha; sem ela, o toque passa pelo bloqueio do
 * shell (`saida.tentarSair(seguir)`), que pergunta "Sair…?" com o formulário alterado; sem provedor, volta direto (`seguir`).
 */
export function tocarNoVoltar(op: { aoVoltar?: (() => void) | undefined; saida: SaidaDaTela | null | undefined; seguir: () => void }): void {
  if (op.aoVoltar) op.aoVoltar();
  else if (op.saida) op.saida.tentarSair(op.seguir);
  else op.seguir();
}

// ---------- folha com altura máxima e teclado (T-0072) ----------

/** Faixa do fundo escurecido que fica sempre à vista acima da folha alta (dá para tocar fora e fechar). */
export const FOLGA_TOPO_FOLHA = 24;

/** Distância entre o campo com foco e a borda de baixo da área visível da folha. */
export const FOLGA_CAMPO_FOLHA = 8;

export const TOPO_DA_FOLHA = 8;
export const INTERVALO_DA_FOLHA = 9;

/** Se o título e o rodapé medidos não deixam espaço para o rótulo e o controle, role o conjunto. */
export function rolarFolhaInteira(maxima: number | undefined, respiro: number, topo: number, rodape: number): boolean {
  if (maxima === undefined) return false;
  const intervalos = rodape > 0 ? 2 : 1;
  const corpo = maxima - TOPO_DA_FOLHA - respiro - topo - rodape - intervalos * INTERVALO_DA_FOLHA;
  return corpo < 2 * ALVO_TOQUE;
}

/**
 * Altura máxima da folha `rolavel`: a altura da camada da folha menos a área segura do topo, a faixa de fundo
 * (`FOLGA_TOPO_FOLHA`) e o que o teclado cobre. Nunca menos que 0.
 */
export function alturaMaximaDaFolha({ alturaCamada, topoSeguro = 0, teclado = 0 }: { alturaCamada: number; topoSeguro?: number; teclado?: number }): number {
  if (!Number.isFinite(alturaCamada) || alturaCamada <= 0) return 0;
  const t = Number.isFinite(teclado) ? Math.max(0, teclado) : 0;
  const topo = Number.isFinite(topoSeguro) ? Math.max(0, topoSeguro) : 0;
  return Math.max(0, Math.round(alturaCamada - topo - FOLGA_TOPO_FOLHA - t));
}

/** Altura mínima segura da barra de navegação de 3 botões do Android (`||| O <`) quando o Modal não reporta inset inferior. */
export const INSET_NAV_ANDROID_MINIMO = 48;

/**
 * Respiro inferior da `Folha`:
 * - com o teclado aberto, o próprio teclado já cobre a barra de navegação → volta ao mínimo (`12`);
 * - com o teclado fechado, soma `22` ao `insetBaixo` real e aplica piso de `48 dp` no Android para nunca ficar atrás
 *   da barra de 3 botões (`||| O <`) caso o `<Modal>` não reporte o inset da navigation bar.
 */
export function respiroInferiorDaFolha({
  insetBaixo,
  tecladoCobertura,
  ehAndroid,
}: {
  insetBaixo: number;
  tecladoCobertura: number;
  ehAndroid: boolean;
}): number {
  if (Number.isFinite(tecladoCobertura) && tecladoCobertura > 0) return 12;
  const inset = Number.isFinite(insetBaixo) ? Math.max(0, Math.round(insetBaixo)) : 0;
  return 22 + Math.max(inset, ehAndroid ? INSET_NAV_ANDROID_MINIMO : 0);
}

/**
 * Quanto o teclado cobre da camada da folha, medido em coordenadas da janela: base da camada (y + altura) menos o topo
 * do teclado (`endCoordinates.screenY`). Teclado fechado ou abaixo da camada → 0.
 */
export function coberturaDoTeclado(baseDaCamada: number, topoDoTeclado: number | null | undefined): number {
  if (topoDoTeclado === null || topoDoTeclado === undefined || !Number.isFinite(topoDoTeclado) || !Number.isFinite(baseDaCamada)) return 0;
  return Math.max(0, Math.round(baseDaCamada - topoDoTeclado));
}

/**
 * Cobertura do teclado compatível com Android edge-to-edge + `<Modal navigationBarTranslucent>`:
 * usa `baseDaCamada - topoDoTeclado` e, se no Android a janela do Modal já retornar `0` apesar de `alturaTeclado > 0`,
 * usa `alturaTeclado` (`e.endCoordinates.height`) para garantir que a folha sempre suba acima do Gboard.
 */
export function coberturaDoTecladoNoAndroid({
  baseDaCamada,
  topoDoTeclado,
  alturaTeclado,
  ehAndroid,
}: {
  baseDaCamada: number;
  topoDoTeclado: number | null | undefined;
  alturaTeclado: number | null | undefined;
  ehAndroid: boolean;
}): number {
  const porScreenY = coberturaDoTeclado(baseDaCamada, topoDoTeclado);
  const alt = alturaTeclado !== null && alturaTeclado !== undefined && Number.isFinite(alturaTeclado) ? Math.max(0, Math.round(alturaTeclado)) : 0;
  if (!ehAndroid) return porScreenY;
  // Alguns teclados enviam screenY zero durante a troca de orientação.
  // Nesse caso a subtração usaria a altura inteira da tela.
  if (porScreenY > 0 && (topoDoTeclado ?? 0) > 0) return porScreenY;
  return alt;
}

/**
 * Quanto rolar a área da folha para o campo com foco ficar inteiro à vista (com `FOLGA_CAMPO_FOLHA` embaixo). Positivo
 * rola para baixo; negativo, para cima (campo escondido em cima); 0 quando já está à vista.
 */
export function rolagemAteCampo({ campoTopo, campoBaixo, areaTopo, areaBaixo, folga = FOLGA_CAMPO_FOLHA }: { campoTopo: number; campoBaixo: number; areaTopo: number; areaBaixo: number; folga?: number }): number {
  if (![campoTopo, campoBaixo, areaTopo, areaBaixo].every(Number.isFinite)) return 0;
  const abaixo = campoBaixo + folga - areaBaixo;
  if (abaixo > 0) return Math.ceil(abaixo);
  const acima = campoTopo - folga - areaTopo;
  if (acima < 0) return Math.floor(acima);
  return 0;
}

/**
 * Leitura do `LinhaAtalho` no leitor de tela: "Rascunhos (2)" + "Somem 24 h após a última alteração" →
 * "Rascunhos (2). Somem 24 h após a última alteração". O "›" do apoio vira vírgula (o TalkBack lê o sinal como "maior que"
 * ou o pula).
 */
export function leituraDoAtalho(rotulo: string, apoio?: string | null): string {
  const r = rotulo.trim();
  const a = (apoio ?? '').replace(/\s*›\s*/g, ', ').trim();
  return a ? `${r}. ${a}` : r;
}

/**
 * Dica do `CampoBusca` (catalogo-campo-v2/spec.md §5; filtro-veiculo/spec.md §3): aparece só com o campo em foco e vazio
 * e some ao digitar. Sem dica (ausente ou em branco), nunca aparece.
 */
export function mostrarDicaDaBusca({ dica, emFoco, valor }: { dica?: string | null; emFoco: boolean; valor: string }): boolean {
  return Boolean((dica ?? '').trim()) && emFoco && valor.trim() === '';
}

/** Valor sem dado na `TabelaRotuloValor` (T-0141, crédito do cliente; RD-2370): travessão, nunca um "R$ 0,00" falso. */
export const VALOR_SEM_DADO = '—';

/** Vazio ou travessão: a `TabelaRotuloValor` desenha em `ink3` e o leitor de tela lê "sem dado". */
export function ehSemDado(valor: string | null | undefined): boolean {
  const v = (valor ?? '').trim();
  return v === '' || v === VALOR_SEM_DADO;
}

/** Leitura de uma linha da `TabelaRotuloValor`: "Limite: R$ 20.000,00"; sem dado: "Limite: sem dado". */
export function leituraDaLinhaDeValor(rotulo: string, valor: string | null | undefined): string {
  return `${rotulo.trim()}: ${ehSemDado(valor) ? 'sem dado' : (valor ?? '').trim()}`;
}

/** Contagem da `ListaNiveis` (T-0142): inteiro com ponto no milhar ("1.240"); negativo ou inválido vira "0". */
export function textoDaContagem(n: number): string {
  const v = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Leitura de uma linha da `ListaNiveis`: "Alimentos, 16 produtos" / "Freios, 1 produto". */
export function leituraDoNivel(nome: string, contagem: number, singular = 'produto', plural = 'produtos'): string {
  const n = Number.isFinite(contagem) && contagem > 0 ? Math.floor(contagem) : 0;
  return `${nome.trim()}, ${textoDaContagem(n)} ${n === 1 ? singular : plural}`;
}

/** Unidade lida na contagem do `Chip` (folha Filtrar do Catálogo, spec filtro-veiculo §6). */
export const UNIDADE_CONTAGEM_CHIP = { singular: 'peça', plural: 'peças' } as const;

/** Leitura do `Chip`: sem contagem, o rótulo; com contagem, "Suspensão, 3 peças" / "Freio, 1 peça". */
export function leituraDoChip(rotulo: string, contagem?: number | null): string {
  if (contagem === undefined || contagem === null) return rotulo;
  return leituraDoNivel(rotulo, contagem, UNIDADE_CONTAGEM_CHIP.singular, UNIDADE_CONTAGEM_CHIP.plural);
}

/** Respiro lateral de cada aba no modo `rolavel` das `Abas` e folga mínima ao rolar até a ativa (dp). */
export const RESPIRO_ABA_ROLAVEL = 16;

/**
 * Destino da rolagem horizontal para a aba ativa ficar à vista (`Abas rolavel`). Já visível: mantém;
 * cortada à esquerda: volta até o início dela; cortada à direita: rola o mínimo; aba maior que a faixa: alinha o início.
 */
export function rolagemAteAba(
  aba: { x: number; largura: number },
  rolagemAtual: number,
  larguraVisivel: number,
  margem = RESPIRO_ABA_ROLAVEL,
): number {
  if (larguraVisivel <= 0) return Math.max(0, rolagemAtual);
  const inicio = aba.x - margem;
  const fim = aba.x + aba.largura + margem;
  if (inicio < rolagemAtual) return Math.max(0, inicio);
  if (fim > rolagemAtual + larguraVisivel) return Math.max(0, Math.min(inicio, fim - larguraVisivel));
  return rolagemAtual;
}

/** Linhas que o `Badge` aceita: 1 (padrão, pílula) ou 2 (coluna estreita de tabela; MC-1790, T-0186). */
export type LinhasBadge = 1 | 2;

/**
 * Forma do `Badge` pelo número de linhas (MC-1790, T-0186). Com 1 linha nada muda (pílula, texto cortado com "…").
 * Com 2 linhas o texto quebra centralizado e o raio vira `radius.sm` (8): pílula em 2 linhas vira um ovo.
 */
export function formaDoBadge(linhas: LinhasBadge = 1): {
  numberOfLines: LinhasBadge;
  borderRadius: number;
  paddingVertical?: number;
  lineHeight?: number;
  textAlign?: 'center';
} {
  if (linhas === 2) return { numberOfLines: 2, borderRadius: radius.sm, paddingVertical: 3, lineHeight: 16, textAlign: 'center' };
  return { numberOfLines: 1, borderRadius: radius.pilula };
}
