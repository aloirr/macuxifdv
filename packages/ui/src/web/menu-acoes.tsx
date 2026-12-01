'use client';

/**
 * Menu de ações "Ações ▾" (regra: `docs/design/componentes.md` §5.7 e §5.7.1): as ações de uma linha da tabela (ou as da
 * página, no rodapé) atrás de um botão só, com o rótulo inteiro. Setas, Home e End andam entre os itens; Esc, Tab, clique
 * fora ou escolher fecham. Perigo (Inativar, Excluir) por último, em vermelho, depois de um traço.
 *
 * O menu aberto sobe para a camada do topo do navegador (`popover="manual"`): fica por cima das células presas
 * (`sticky`) das outras linhas, que criam contexto de empilhamento, sem sair do lugar no DOM (Tab e clique seguem a linha).
 * Ao rolar a página ou a tabela, ele acompanha o botão (um cálculo por quadro de animação) e fecha quando o botão sai da
 * área visível.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent as CliqueDoReact, type Ref } from 'react';
import { classesDaAcaoEscrita, classesDoBotaoAcoes, classesDoItemDoMenu, formaDoMenu, ROTULO_ACOES, type VarianteDoMenu } from './acoes-cadastro';
import { IconChevronDown } from './icons';
import { botaoNaArea, indiceNoMenu, intersecao, posicaoDoMenu, type PosicaoDoMenu } from './tabela-dados';

export interface AcaoDoMenu {
  id: string;
  rotulo: string;
  aoEscolher: () => void;
  /** Desativar, excluir, cancelar: vermelho e por último. */
  perigo?: boolean;
  desligada?: boolean;
  testId?: string;
}

/** Perigo por último: a ordem dentro de cada grupo é a da tela. */
export function ordenarAcoes(acoes: readonly AcaoDoMenu[]): AcaoDoMenu[] {
  return [...acoes.filter((a) => !a.perigo), ...acoes.filter((a) => a.perigo)];
}

const ALTURA_ITEM = 44;

/** Põe o menu no lugar (posição `fixed`, sem passar pelo React: roda a cada quadro de rolagem). */
function aplicarPosicao(menu: HTMLElement, p: PosicaoDoMenu): void {
  menu.style.top = p.top === undefined ? 'auto' : `${p.top}px`;
  menu.style.bottom = p.bottom === undefined ? 'auto' : `${p.bottom}px`;
  menu.style.right = `${p.right}px`;
}

/** A área onde o botão aparece: a janela, cortada pelo quadro da tabela que rola de lado (quando há). */
function areaVisivel(botao: HTMLElement) {
  const janela = { top: 0, left: 0, bottom: window.innerHeight, right: window.innerWidth };
  const quadro = botao.closest('[data-rolagem]');
  return quadro ? intersecao(janela, quadro.getBoundingClientRect()) : janela;
}

/**
 * Uma ação escrita como link (linha) ou botão secundário (rodapé): a principal da linha ("Editar") e a única extra.
 * `nome` (o registro da linha) entra no nome para o leitor de tela: "Excluir Rodoviária Norte".
 */
export function AcaoEscrita({ acao, variante, nome, testId }: { acao: AcaoDoMenu; variante: VarianteDoMenu; nome?: string; testId?: string }) {
  return (
    <button
      type="button"
      disabled={acao.desligada}
      data-testid={acao.testId ?? testId}
      aria-label={nome ? `${acao.rotulo} ${nome}` : undefined}
      onClick={(e) => {
        e.stopPropagation();
        acao.aoEscolher();
      }}
      className={classesDaAcaoEscrita(variante, acao.perigo)}
    >
      {acao.rotulo}
    </button>
  );
}

/**
 * O botão "Ações ▾" (sem estado: o `MenuAcoes` guarda o aberto). Texto "Ações" visível e o nome para o leitor de tela no
 * `aria-label` ("Ações de Rodoviária Norte"), que começa pelo texto visível; nunca só ícone.
 */
export function BotaoAcoes({
  variante = 'linha',
  rotulo = ROTULO_ACOES,
  aberto = false,
  controla,
  testId,
  aoClicar,
  ref,
}: {
  variante?: VarianteDoMenu;
  rotulo?: string;
  aberto?: boolean;
  /** `id` do menu aberto (`aria-controls`). */
  controla?: string;
  testId?: string;
  aoClicar?: (e: CliqueDoReact<HTMLButtonElement>) => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={rotulo}
      aria-haspopup="menu"
      aria-expanded={aberto}
      aria-controls={controla}
      data-testid={testId}
      onClick={aoClicar}
      className={classesDoBotaoAcoes(variante, aberto)}
    >
      <span aria-hidden="true">{ROTULO_ACOES}</span>
      <IconChevronDown size={14} />
    </button>
  );
}

export function MenuAcoes({
  acoes,
  rotulo = ROTULO_ACOES,
  testId,
  variante = 'linha',
  nome,
}: {
  acoes: readonly AcaoDoMenu[];
  /** Nome do botão e do menu para o leitor de tela; começa por "Ações" (ex.: "Ações de Rodoviária Norte"). */
  rotulo?: string;
  testId?: string;
  /** `linha` (padrão) ou `rodape`. */
  variante?: VarianteDoMenu;
  /** O registro da linha, para o nome da ação escrita (`AcaoEscrita`). */
  nome?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const itens = ordenarAcoes(acoes);
  const id = useId();

  const fechar = useCallback((voltarFoco: boolean) => {
    setAberto(false);
    if (voltarFoco) botao.current?.focus();
  }, []);

  useLayoutEffect(() => {
    const menu = lista.current;
    if (!aberto || !botao.current || !menu) return;
    // camada do topo: por cima das células presas; sem suporte (navegador antigo), fica o `fixed` com z-index
    if (typeof menu.showPopover === 'function' && !menu.matches(':popover-open')) menu.showPopover();
    const janela = { largura: window.innerWidth, altura: window.innerHeight };
    aplicarPosicao(menu, posicaoDoMenu(botao.current.getBoundingClientRect(), janela, itens.length * ALTURA_ITEM + 10));
    menu.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])')?.focus();
  }, [aberto, itens.length]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      const alvo = e.target as Node;
      if (!lista.current?.contains(alvo) && !botao.current?.contains(alvo)) fechar(false);
    };
    // rolagem e mudança de tamanho: o menu segue o botão (uma conta por quadro) e fecha quando o botão sai da área visível
    let pedido = 0;
    const seguir = () => {
      if (pedido) return;
      pedido = requestAnimationFrame(() => {
        pedido = 0;
        const b = botao.current;
        const menu = lista.current;
        if (!b || !menu) return;
        const r = b.getBoundingClientRect();
        if (!botaoNaArea(r, areaVisivel(b))) return fechar(false);
        aplicarPosicao(menu, posicaoDoMenu(r, { largura: window.innerWidth, altura: window.innerHeight }, menu.offsetHeight));
      });
    };
    document.addEventListener('mousedown', fora);
    window.addEventListener('scroll', seguir, { capture: true, passive: true });
    window.addEventListener('resize', seguir);
    return () => {
      if (pedido) cancelAnimationFrame(pedido);
      document.removeEventListener('mousedown', fora);
      window.removeEventListener('scroll', seguir, { capture: true });
      window.removeEventListener('resize', seguir);
    };
  }, [aberto, fechar]);

  const forma = formaDoMenu(itens.length, variante);
  if (forma === 'nada') return null;
  const unica = itens[0];
  if (forma === 'escrita' && unica) return <AcaoEscrita acao={unica} variante={variante} nome={nome} testId={testId} />;

  const teclas = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      fechar(true);
      return;
    }
    const botoes = [...(lista.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const atual = botoes.findIndex((b) => b === document.activeElement);
    const prox = indiceNoMenu(e.key, atual, itens.map((a) => !!a.desligada));
    if (prox !== null) {
      e.preventDefault();
      botoes[prox]?.focus();
    }
  };

  return (
    <>
      <BotaoAcoes
        ref={botao}
        variante={variante}
        rotulo={rotulo}
        aberto={aberto}
        controla={aberto ? id : undefined}
        testId={testId}
        aoClicar={(e) => {
          e.stopPropagation();
          setAberto((v) => !v);
        }}
      />
      {aberto && (
        <div
          ref={lista}
          id={id}
          role="menu"
          aria-label={rotulo}
          onKeyDown={teclas}
          onClick={(e) => e.stopPropagation()}
          popover="manual"
          // `inset` e `margin` zerados: o `[popover]` do navegador centraliza; a posição vem de `aplicarPosicao`
          style={{ position: 'fixed', inset: 'auto', margin: 0 }}
          // `shadow-lg`: a sombra do menu flutuante na simulação aprovada (T-0213); o manual §4.3 vai citá-la.
          className="z-[55] flex min-w-[200px] flex-col overflow-visible rounded-xl border border-line bg-surface px-0 py-1 text-ink shadow-lg"
        >
          {itens.map((a, i) => (
            <button
              key={a.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={a.desligada}
              data-testid={a.testId}
              onClick={() => {
                fechar(true);
                a.aoEscolher();
              }}
              className={classesDoItemDoMenu(!!a.perigo, !!a.perigo && i > 0 && !itens[i - 1]?.perigo)}
            >
              {a.rotulo}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
