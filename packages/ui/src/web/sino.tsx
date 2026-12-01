'use client';

/**
 * Sino de notificações do BKO (T-0217; docs/design/componentes.md §5.7; referência aprovada em
 * docs/design/simulacoes/sino-rodape-download-cabecalho/). Componentes puros: props e callbacks, sem fetch, para o BKO do FDV e
 * o ERP (T-0153). Uso: `<div className="relative"><BotaoSino …/><PainelNotificacoes …/></div>` (o painel é um balão ancorado no sino, T-0222).
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { CLASSES_DESTAQUE, CLASSES_VIDRO, FAIXA } from './cores';
import { IconChave, IconFoguete, IconInfo, IconSino } from './icons';
import {
  ATRIBUTO_SINO,
  ROTULO_DO_TIPO,
  SINO_WEB,
  TEXTOS_SINO,
  dataDaNotificacao,
  ligarPainel,
  posicaoDoBalao,
  rotuloDoSino,
  temNaoLidas,
  type ItemNotificacao,
  type TipoNotificacao,
} from './notificacoes';
import { DEFAULT_TZ } from './format';
import { LoadingBlock, classesDoBotao, cx } from './ui';

export interface PropsBotaoSino {
  naoLidas: number;
  aberto: boolean;
  aoClicar: () => void;
  /** Na faixa Azul noite do cabeçalho (padrão); `false` = fundo claro. */
  sobreFaixa?: boolean;
  /** `id` do `PainelNotificacoes` (vai em `aria-controls`). */
  idDoPainel?: string;
}

/** Botão do sino: 48 × 48, raio 12, `bell` 22, ponto de 12 px sem número só com não lidas. Sem hooks. */
export function BotaoSino({ naoLidas, aberto, aoClicar, sobreFaixa = true, idDoPainel }: PropsBotaoSino) {
  const aceso = temNaoLidas(naoLidas);
  return (
    <button
      type="button"
      {...{ [ATRIBUTO_SINO]: '' }}
      aria-label={rotuloDoSino(naoLidas)}
      aria-haspopup="dialog"
      aria-expanded={aberto}
      aria-controls={aberto ? idDoPainel : undefined}
      onClick={aoClicar}
      style={sobreFaixa ? { borderColor: FAIXA.trilho } : undefined}
      className={cx(
        'relative inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border transition-colors',
        sobreFaixa
          ? 'bg-transparent text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
          : `border-line bg-surface text-ink hover:bg-ground ${CLASSES_DESTAQUE.foco}`,
      )}
    >
      <IconSino size={SINO_WEB.icone} />
      {aceso && (
        <span
          data-ponto-sino
          aria-hidden="true"
          className={cx(
            'absolute top-[10px] right-[10px] h-3 w-3 rounded-full border-2',
            sobreFaixa ? 'border-faixa bg-grafico-escuro' : 'border-surface bg-grafico',
          )}
        />
      )}
    </button>
  );
}

const ICONE_DO_TIPO: Record<TipoNotificacao, (p: { size?: number }) => ReactNode> = {
  lancamento: IconFoguete,
  versao: IconInfo,
  aviso: IconChave,
};

/** Uma linha do painel: ícone do tipo, título (negrito se não lida), chip do tipo, texto (até 2 linhas, com reticências), data e o ponto. Sem hooks. */
export function LinhaNotificacao({ item, agora, fuso, aoAbrir }: { item: ItemNotificacao; agora: Date; fuso: string; aoAbrir: (item: ItemNotificacao) => void }) {
  const Icone = ICONE_DO_TIPO[item.tipo];
  return (
    <li className="border-t border-line-2 first:border-t-0">
      <button
        type="button"
        data-notificacao={item.id}
        onClick={() => aoAbrir(item)}
        className={`flex w-full items-start gap-3 px-4 py-3 text-left ${CLASSES_VIDRO.linhaSobMouse} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent`}
      >
        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-soft text-accent-ink">
          <Icone size={18} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cx('text-[15px] leading-snug text-ink', item.lida ? 'font-normal' : 'font-bold')}>
            {!item.lida && <span className="sr-only">{TEXTOS_SINO.naoLida}</span>}
            {item.titulo}
            <span className="ml-1.5 inline-block rounded-full bg-neutral-soft px-2 py-px align-[1px] text-[12px] font-bold text-accent-ink">{ROTULO_DO_TIPO[item.tipo]}</span>
          </span>
          {item.texto !== '' && <span data-texto-notificacao className="mt-0.5 line-clamp-2 text-[13px] text-ink-2">{item.texto}</span>}
          <span className="mt-1 text-[12px] text-ink-2">{dataDaNotificacao(item.publicado_em, agora, fuso)}</span>
        </span>
        {!item.lida && <span data-ponto-item aria-hidden="true" className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-grafico" />}
      </button>
    </li>
  );
}

export interface PropsPainelNotificacoes {
  itens: ItemNotificacao[];
  naoLidas: number;
  aberto: boolean;
  aoFechar: () => void;
  aoAbrirItem: (item: ItemNotificacao) => void;
  aoMarcarTodas: () => void;
  aoVerTodas: () => void;
  carregando?: boolean;
  /** Falha da leitura (texto curto, ex.: "Não foi possível carregar as notificações."): ocupa o lugar da lista, sem rodapé. */
  erro?: string | null;
  /** "Tentar de novo" da falha (some sem esta prop); fica desabilitado enquanto `carregando`. */
  aoTentarDeNovo?: () => void;
  /** Fuso do tenant (padrão America/Manaus). */
  fusoHorario?: string;
  /** `id` do painel (o mesmo do `idDoPainel` do sino). */
  id?: string;
}

/** Conteúdo do painel aberto (sem hooks; `agora` e `idTitulo` vêm do `PainelNotificacoes`). */
export function ConteudoPainelNotificacoes({
  itens,
  naoLidas,
  aoAbrirItem,
  aoMarcarTodas,
  aoVerTodas,
  carregando = false,
  erro = null,
  aoTentarDeNovo,
  fusoHorario = DEFAULT_TZ,
  idTitulo,
  agora,
}: Omit<PropsPainelNotificacoes, 'aberto' | 'aoFechar' | 'id'> & { idTitulo: string; agora: Date }) {
  const falhou = typeof erro === 'string' && erro !== '';
  const vazio = falhou || itens.length === 0;
  const comMarcar = temNaoLidas(naoLidas) && !vazio;
  // Lado a lado em toda largura (S5): "Ver todas" do tamanho do texto e "Marcar todas como lidas" com o resto da linha, sem
  // quebrar; a 390 px (balão de 92vw) os dois cabem com recuo de 12 px.
  return (
    <>
      <h2 id={idTitulo} className="m-0 shrink-0 border-b border-line-2 px-4 py-3.5 text-[17px] font-bold text-ink">
        {TEXTOS_SINO.titulo}
      </h2>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {falhou ? (
          <div data-falha-notificacoes className="flex flex-col items-start gap-3 p-4">
            <p role="alert" className="m-0 text-[15px] text-ink-2">
              {erro}
            </p>
            {aoTentarDeNovo && (
              <button type="button" onClick={aoTentarDeNovo} disabled={carregando} className={cx(classesDoBotao('secondary'), 'min-h-11')}>
                {TEXTOS_SINO.tentarDeNovo}
              </button>
            )}
          </div>
        ) : carregando && vazio ? (
          <div className="px-4">
            <LoadingBlock />
          </div>
        ) : vazio ? (
          <p className="m-0 px-4 py-6 text-[15px] text-ink-2">{TEXTOS_SINO.vazio}</p>
        ) : (
          <ul className="m-0 list-none p-0">
            {itens.map((item) => (
              <LinhaNotificacao key={item.id} item={item} agora={agora} fuso={fusoHorario} aoAbrir={aoAbrirItem} />
            ))}
          </ul>
        )}
      </div>
      {!vazio && (
        <div data-rodape-sino className="flex shrink-0 flex-row gap-2 border-t border-line-2 px-4 py-2.5">
          <button type="button" onClick={aoVerTodas} className={cx(classesDoBotao('primary'), 'min-h-11 shrink-0 whitespace-nowrap px-3')}>
            {TEXTOS_SINO.verTodas}
          </button>
          {comMarcar && (
            <button type="button" onClick={aoMarcarTodas} className={cx(classesDoBotao('secondary'), 'min-h-11 min-w-0 flex-1 whitespace-nowrap px-3')}>
              {TEXTOS_SINO.marcarTodas}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/**
 * Classes da caixa (T-0222): balão ancorado logo abaixo do sino em toda largura, nunca folha no rodapé. Abaixo de 640 px,
 * `fixed` com 4vw de margem de cada lado (92vw), topo em `--sino-topo` (8 px abaixo do sino, `posicaoDoBalao`), altura
 * máxima de 70dvh (e nunca além do fim da tela) com rolagem interna; a partir de 640 px, 400 px ancorado à direita do sino.
 * Fundo de vidro fosco (`CLASSES_VIDRO`, S5 aprovada em 30/11/2026), raio 14 e a sombra do que flutua (`shadow-xl`).
 */
export const CLASSES_PAINEL_NOTIFICACOES = `fixed inset-x-[4vw] top-[var(--sino-topo,72px)] z-50 flex max-h-[min(70dvh,calc(100dvh-var(--sino-topo,72px)-12px))] flex-col rounded-[14px] border ${CLASSES_VIDRO.caixa} text-ink shadow-xl outline-none sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+8px)] sm:max-h-[min(560px,calc(100vh-96px))] sm:w-[400px]`;

/**
 * Seta do balão: quadrado de 12 px girado e recortado no triângulo de cima, com o centro sob o meio do sino (`--sino-seta`
 * abaixo de 640 px; 24 px, o meio do sino de 48, acima). Fica fora da caixa (irmã dela, não filha), para o desfoque dela pegar
 * a tela atrás, como o da caixa; a base encosta 1 px na borda de cima da caixa e a esconde.
 */
export const CLASSES_SETA_BALAO = `pointer-events-none fixed top-[calc(var(--sino-topo,72px)-5px)] right-[calc(4vw+var(--sino-seta,24px)-6px)] z-50 h-3 w-3 rotate-45 border-t border-l ${CLASSES_VIDRO.seta} [clip-path:polygon(0_0,100%_0,0_100%)] sm:absolute sm:top-[calc(100%+3px)] sm:right-[18px]`;

/** Véu abaixo de 640 px: o toque fora só fecha o balão (não aciona o que está atrás). Leve, para o balão ler como popup do sino. */
export const CLASSES_VEU_BALAO = 'fixed inset-0 z-40 bg-ink/20 sm:hidden';

/** Mede o sino ligado ao painel (o do mesmo `relative`, ou o primeiro da página). */
function retanguloDoSino(painel: HTMLElement): DOMRect | null {
  const seletor = `[${ATRIBUTO_SINO}]`;
  const sino = painel.parentElement?.querySelector(seletor) ?? painel.ownerDocument.querySelector(seletor);
  return sino ? sino.getBoundingClientRect() : null;
}

/**
 * Painel do sino (`role="dialog"`), um balão sobre o sino: o foco entra no primeiro botão e volta ao sino ao fechar; Esc e
 * clique ou toque fora fecham. Sem abas; rodapé com "Ver todas" e "Marcar todas como lidas" (esse só com não lidas). Com
 * `erro`, a falha curta e "Tentar de novo" (`aoTentarDeNovo`) no lugar da lista, sem rodapé.
 */
export function PainelNotificacoes({ aberto, aoFechar, id, ...resto }: PropsPainelNotificacoes) {
  const idTitulo = useId();
  const ref = useRef<HTMLDivElement>(null);
  const aoFecharRef = useRef(aoFechar);
  const [agora, setAgora] = useState(() => new Date());
  const [posicao, setPosicao] = useState<{ topo: number; seta: number } | null>(null);
  useEffect(() => {
    aoFecharRef.current = aoFechar;
  });
  useLayoutEffect(() => {
    const painel = ref.current;
    if (!aberto || !painel) return;
    const janela = painel.ownerDocument.defaultView;
    const medir = () => {
      const r = retanguloDoSino(painel);
      if (r && janela) setPosicao(posicaoDoBalao(r, janela.innerWidth));
    };
    medir();
    janela?.addEventListener('resize', medir);
    return () => janela?.removeEventListener('resize', medir);
  }, [aberto]);
  useEffect(() => {
    const painel = ref.current;
    if (!aberto || !painel) return;
    setAgora(new Date());
    return ligarPainel(document, painel, () => aoFecharRef.current());
  }, [aberto]);
  if (!aberto) return null;
  const variaveis = posicao ? ({ '--sino-topo': `${posicao.topo}px`, '--sino-seta': `${posicao.seta}px` } as CSSProperties) : undefined;
  return (
    <>
      <div aria-hidden="true" className={CLASSES_VEU_BALAO} />
      <div ref={ref} id={id} role="dialog" aria-modal="true" aria-labelledby={idTitulo} tabIndex={-1} data-balao-sino style={variaveis} className={CLASSES_PAINEL_NOTIFICACOES}>
        <ConteudoPainelNotificacoes {...resto} idTitulo={idTitulo} agora={agora} />
      </div>
      {/* depois da caixa: a base da seta cobre a borda de cima dela */}
      <span aria-hidden="true" data-seta-balao style={variaveis} className={CLASSES_SETA_BALAO} />
    </>
  );
}
