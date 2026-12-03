'use client';

/**
 * Menu de ações (revisão do BKO, docs/design/telas/bko-revisao.md §P3): as ações de uma linha da tabela (ou as
 * secundárias da página) ficam atrás de um botão só, com o rótulo inteiro, nunca cortado ("Desativa", "Redefini senha").
 * Abre em posição `fixed` (nenhum quadro corta), fecha com Esc, clique fora, rolagem ou ao escolher; setas, Home e End
 * andam entre os itens. Ação de perigo (Inativar, Excluir) vai por último, em vermelho, depois de um traço.
 *
 * `variante` (T-0213; componentes.md §5.7): `icone` (padrão) é o "⋯" de antes; `linha` e `rodape` são o "Ações ▾" do
 * cadastro, com a forma dada por `formaDoMenu`.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { classesDaAcaoEscrita, classesDoBotaoAcoes, classesDoItemDoMenu, formaDoMenu, ROTULO_ACOES, type VarianteDoMenu } from './acoes-cadastro';
import { IconChevronDown, IconMais } from './icons';
import { indiceNoMenu, posicaoDoMenu } from './tabela-dados';
import { cx, FOCO_VISIVEL } from './ui';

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

/**
 * Uma ação escrita como link (linha) ou botão secundário (rodapé): a principal da linha ("Editar") e a única extra.
 * `nome` (o registro da linha) entra no nome para o leitor de tela: "Excluir Rodoviária Norte".
 */
export function AcaoEscrita({ acao, variante, nome, testId }: { acao: AcaoDoMenu; variante: Exclude<VarianteDoMenu, 'icone'>; nome?: string; testId?: string }) {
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

export function MenuAcoes({
  acoes,
  rotulo = 'Mais ações',
  testId,
  variante = 'icone',
  sempreMenu = false,
  nome,
}: {
  acoes: readonly AcaoDoMenu[];
  /** Nome do botão e do menu para o leitor de tela (ex.: "Ações de Rodoviária Norte"). No `icone`, também o `title`. */
  rotulo?: string;
  testId?: string;
  variante?: VarianteDoMenu;
  /** Quando `true`, garante sempre o botão explícito "Ações ▾" mesmo com 1 ação (T-0224 item 14). */
  sempreMenu?: boolean;
  /** O registro da linha, para o nome da ação escrita (`AcaoEscrita`). */
  nome?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [estilo, setEstilo] = useState<CSSProperties>({});
  const botao = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const itens = ordenarAcoes(acoes);
  const id = useId();

  const fechar = useCallback((voltarFoco: boolean) => {
    setAberto(false);
    if (voltarFoco) botao.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!aberto || !botao.current) return;
    const r = botao.current.getBoundingClientRect();
    setEstilo(posicaoDoMenu(r, { largura: window.innerWidth, altura: window.innerHeight }, itens.length * ALTURA_ITEM + 10));
    const primeiro = lista.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])');
    primeiro?.focus();
  }, [aberto, itens.length]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      const alvo = e.target as Node;
      if (!lista.current?.contains(alvo) && !botao.current?.contains(alvo)) fechar(false);
    };
    const sair = () => fechar(false);
    document.addEventListener('mousedown', fora);
    window.addEventListener('scroll', sair, true);
    window.addEventListener('resize', sair);
    return () => {
      document.removeEventListener('mousedown', fora);
      window.removeEventListener('scroll', sair, true);
      window.removeEventListener('resize', sair);
    };
  }, [aberto, fechar]);

  const varianteEfetiva: VarianteDoMenu = sempreMenu && variante === 'linha' ? 'acoes' : variante;
  const forma = formaDoMenu(itens.length, varianteEfetiva);
  if (forma === 'nada') return null;
  const unica = itens[0];
  if (forma === 'escrita' && unica && varianteEfetiva !== 'icone' && varianteEfetiva !== 'acoes') {
    return <AcaoEscrita acao={unica} variante={varianteEfetiva} nome={nome} testId={testId} />;
  }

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
      <button
        ref={botao}
        type="button"
        aria-label={rotulo}
        title={varianteEfetiva === 'icone' ? rotulo : undefined}
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={aberto ? id : undefined}
        data-testid={testId}
        onClick={(e) => {
          e.stopPropagation();
          setAberto((v) => !v);
        }}
        className={
          varianteEfetiva === 'icone'
            ? cx(
                `inline-flex h-9 w-9 items-center justify-center rounded-[10px] text-ink-2 transition-colors hover:bg-ground hover:text-ink ${FOCO_VISIVEL}`,
                aberto && 'bg-ground text-ink',
              )
            : classesDoBotaoAcoes(varianteEfetiva, aberto)
        }
      >
        {varianteEfetiva === 'icone' ? (
          <IconMais />
        ) : (
          <>
            <span aria-hidden="true">{ROTULO_ACOES}</span>
            <IconChevronDown size={14} />
          </>
        )}
      </button>
      {aberto && (
        <div
          ref={lista}
          id={id}
          role="menu"
          aria-label={rotulo}
          onKeyDown={teclas}
          onClick={(e) => e.stopPropagation()}
          style={{ position: 'fixed', ...estilo }}
          // `shadow-lg`: a sombra do menu flutuante na simulação aprovada (T-0213); o manual §4.3 vai citá-la.
          className="z-[55] flex min-w-[200px] flex-col rounded-xl border border-line bg-surface py-1 shadow-lg"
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
