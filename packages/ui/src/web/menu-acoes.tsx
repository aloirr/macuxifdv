'use client';

/**
 * Menu de ações (revisão do BKO, docs/design/telas/bko-revisao.md §P3): as ações de uma linha da tabela (ou as
 * secundárias da página) ficam atrás de um botão só, com o rótulo inteiro, nunca cortado ("Desativa", "Redefini senha").
 * Abre em posição `fixed` (nenhum quadro corta), fecha com Esc, clique fora, rolagem ou ao escolher; setas, Home e End
 * andam entre os itens. Ação de perigo (Inativar, Excluir) vai por último, em vermelho, depois de um traço.
 *
 * `variante` (T-0213; componentes.md §5.7 e §5.7.1): `linha` (padrão) e `rodape`, o "Ações ▾" escrito, com a forma dada por
 * `formaDoMenu`. Item 14 da T-0224: o "⋯" saiu; `variante="icone"` ainda compila e vira `linha` (alias para a migração).
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent as CliqueDoReact, type Ref } from 'react';
import { classesDaAcaoEscrita, classesDoBotaoAcoes, classesDoItemDoMenu, formaDoMenu, ROTULO_ACOES, varianteDoMenu, type VarianteAceitaDoMenu, type VarianteDoMenu } from './acoes-cadastro';
import { IconChevronDown } from './icons';
import { indiceNoMenu, posicaoDoMenu } from './tabela-dados';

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
  variante: varianteAceita = 'linha',
  nome,
}: {
  acoes: readonly AcaoDoMenu[];
  /** Nome do botão e do menu para o leitor de tela; começa por "Ações" (ex.: "Ações de Rodoviária Norte"). */
  rotulo?: string;
  testId?: string;
  /** `linha` (padrão) ou `rodape`. @deprecated `icone`: o "⋯" saiu (item 14 da T-0224); vira `linha`. */
  variante?: VarianteAceitaDoMenu;
  /** O registro da linha, para o nome da ação escrita (`AcaoEscrita`). */
  nome?: string;
}) {
  const variante = varianteDoMenu(varianteAceita);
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
    // a rolagem logo depois do toque é a do próprio botão entrando inteiro na tela (tabela que rola de lado): não fecha
    const abertoEm = Date.now();
    const sair = () => {
      if (Date.now() - abertoEm > 400) fechar(false);
    };
    document.addEventListener('mousedown', fora);
    window.addEventListener('scroll', sair, true);
    window.addEventListener('resize', sair);
    return () => {
      document.removeEventListener('mousedown', fora);
      window.removeEventListener('scroll', sair, true);
      window.removeEventListener('resize', sair);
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
