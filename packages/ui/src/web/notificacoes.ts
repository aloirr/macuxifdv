/**
 * Sino de notificações do BKO (T-0217; docs/design/componentes.md §5.7): parte pura do `BotaoSino` e do `PainelNotificacoes`.
 * Sem DOM nem React: textos, data curta no fuso do tenant e o controle de foco, Esc e clique fora (`ligarPainel`).
 */
import { somarDiasCivis } from '@macuxi/comum/relogio';
import { alvoDoTab, FOCAVEIS } from './foco';
import { DEFAULT_TZ, localDateOf, formatTime } from './format';

export type TipoNotificacao = 'lancamento' | 'versao' | 'aviso';

/**
 * Item do painel. Mesma forma do `ItemNotificacaoSchema` (Zod) do contrato do core; o kit não importa módulos, então a
 * interface é estrutural (o tipo do contrato encaixa aqui sem conversão). O ERP (T-0153) usa a mesma forma.
 */
export interface ItemNotificacao {
  id: string;
  tipo: TipoNotificacao;
  titulo: string;
  /** 0..280 caracteres, nunca null; vazio = o painel não mostra a linha do texto. */
  texto: string;
  link: string | null;
  /** ISO em UTC */
  publicado_em: string;
  lida: boolean;
}

/** Rótulo do chip de cada tipo (referência aprovada: "Lançamento", "Nova versão", "Aviso"). */
export const ROTULO_DO_TIPO: Record<TipoNotificacao, string> = {
  lancamento: 'Lançamento',
  versao: 'Nova versão',
  aviso: 'Aviso',
};

/** Medidas do sino web, as mesmas do app (`SINO`, §5.4): 48 × 48, raio 12, ícone 22, ponto 12 com aro de 2. */
export const SINO_WEB = { botao: 48, raio: 12, icone: 22, ponto: 12, aroPonto: 2, recuoPonto: 10 } as const;

/**
 * Balão do sino (T-0222, pedido do dono do produto de 30/11/2026: "um popup em cima do sino", igual ao ERP). Em toda largura
 * o painel é um balão ancorado logo abaixo do sino, com a seta apontando para ele. Abaixo de 640 px: 92vw (margem de 4vw de
 * cada lado), altura máxima de 70dvh e rolagem interna; a partir de 640 px: 400 px alinhado à direita do sino.
 */
export const BALAO_SINO = { margemVw: 4, distancia: 8, alturaMaxDvh: 70, larguraDesktop: 400, seta: 12, recuoMinSeta: 20 } as const;

/** O mínimo do retângulo do sino (`getBoundingClientRect`). */
export interface RetanguloDoSino {
  left: number;
  bottom: number;
  width: number;
}

/**
 * Posição do balão abaixo de 640 px, em px da janela: `topo` = 8 px abaixo do sino; `seta` = distância do centro da seta à
 * borda direita do balão, para a seta cair no meio do sino (presa a 20 px das pontas do balão).
 */
export function posicaoDoBalao(sino: RetanguloDoSino, larguraJanela: number): { topo: number; seta: number } {
  const margem = (larguraJanela * BALAO_SINO.margemVw) / 100;
  const largura = larguraJanela - 2 * margem;
  const centro = sino.left + sino.width / 2;
  const seta = Math.min(Math.max(larguraJanela - margem - centro, BALAO_SINO.recuoMinSeta), largura - BALAO_SINO.recuoMinSeta);
  return { topo: Math.round(sino.bottom + BALAO_SINO.distancia), seta: Math.round(seta) };
}

/** Atributo que marca o botão do sino: o clique nele não conta como "clique fora" e o foco volta para ele. */
export const ATRIBUTO_SINO = 'data-sino-notificacoes';

/** Ponto aceso só com não lidas (sem número). */
export function temNaoLidas(naoLidas: number): boolean {
  return Number.isFinite(naoLidas) && naoLidas > 0;
}

/** Textos fixos do sino e do painel (RD-3897): o BKO do FDV e o ERP usam estes, sem repetir. */
export const TEXTOS_SINO = {
  titulo: 'Notificações',
  vazio: 'Nenhuma notificação.',
  verTodas: 'Ver todas',
  marcarTodas: 'Marcar todas como lidas',
  tentarDeNovo: 'Tentar de novo',
  naoLida: 'Não lida: ',
} as const;

/** `aria-label` do sino: "Notificações" ou "Notificações, 2 não lidas". */
export function rotuloDoSino(naoLidas: number): string {
  if (!temNaoLidas(naoLidas)) return TEXTOS_SINO.titulo;
  const n = Math.floor(naoLidas);
  return `${TEXTOS_SINO.titulo}, ${n} ${n === 1 ? 'não lida' : 'não lidas'}`;
}

/**
 * Data curta do item, no fuso do tenant: "hoje, 15:20" · "ontem, 17:40" · "28/11, 09:10" · "28/11/2025" (outro ano).
 */
export function dataDaNotificacao(iso: string, agora: Date, fuso: string = DEFAULT_TZ): string {
  const dia = localDateOf(iso, fuso);
  const hoje = localDateOf(agora.toISOString(), fuso);
  const hora = formatTime(iso, fuso);
  if (dia === hoje) return `hoje, ${hora}`;
  if (dia === somarDiasCivis(hoje, -1)) return `ontem, ${hora}`;
  const [ano, mes, d] = dia.split('-');
  if (ano !== hoje.slice(0, 4)) return `${d}/${mes}/${ano}`;
  return `${d}/${mes}, ${hora}`;
}

/* ---------- foco, Esc e clique fora (testável com objetos falsos) ---------- */

/** O mínimo de um elemento que o controle usa. */
export interface ElementoDoPainel {
  focus(opcoes?: { preventScroll?: boolean }): void;
  contains(outro: unknown): boolean;
  querySelector(seletor: string): ElementoDoPainel | null;
  querySelectorAll(seletor: string): ArrayLike<ElementoDoPainel>;
}

/** O mínimo do `document` que o controle usa. */
export interface DocumentoDoPainel {
  activeElement: unknown;
  querySelector(seletor: string): ElementoDoPainel | null;
  addEventListener(tipo: 'keydown' | 'mousedown', ouvinte: (e: Event) => void, captura?: boolean): void;
  removeEventListener(tipo: 'keydown' | 'mousedown', ouvinte: (e: Event) => void, captura?: boolean): void;
}

interface Tecla {
  key: string;
  shiftKey: boolean;
  preventDefault(): void;
}

function ehDoSino(alvo: unknown): boolean {
  const el = alvo as { closest?: (s: string) => unknown } | null;
  return !!el && typeof el.closest === 'function' && !!el.closest(`[${ATRIBUTO_SINO}]`);
}

/**
 * Liga o painel aberto: o foco entra no primeiro botão do painel; Esc e clique fora (fora do painel e do sino) chamam
 * `aoFechar`; o Tab fica dentro do painel. A função devolvida desliga tudo e devolve o foco ao sino.
 */
export function ligarPainel(documento: DocumentoDoPainel, painel: ElementoDoPainel, aoFechar: () => void): () => void {
  const anterior = documento.activeElement as ElementoDoPainel | null;
  const sino = ehDoSino(anterior) ? anterior : documento.querySelector(`[${ATRIBUTO_SINO}]`);
  (painel.querySelector(FOCAVEIS) ?? painel).focus({ preventScroll: true });

  const aoTeclar = (e: Tecla) => {
    if (e.key === 'Escape') {
      aoFechar();
      return;
    }
    if (e.key !== 'Tab') return;
    const lista = Array.from(painel.querySelectorAll(FOCAVEIS));
    if (lista.length === 0) {
      e.preventDefault();
      painel.focus({ preventScroll: true });
      return;
    }
    const alvo = alvoDoTab(lista.length, lista.indexOf(documento.activeElement as ElementoDoPainel), e.shiftKey);
    if (alvo === null) return;
    e.preventDefault();
    lista[alvo]?.focus();
  };
  const aoPressionar = (e: { target: unknown }) => {
    if (painel.contains(e.target) || ehDoSino(e.target)) return;
    aoFechar();
  };
  documento.addEventListener('keydown', aoTeclar as unknown as (e: Event) => void);
  documento.addEventListener('mousedown', aoPressionar as unknown as (e: Event) => void, true);
  return () => {
    documento.removeEventListener('keydown', aoTeclar as unknown as (e: Event) => void);
    documento.removeEventListener('mousedown', aoPressionar as unknown as (e: Event) => void, true);
    sino?.focus({ preventScroll: true });
  };
}
