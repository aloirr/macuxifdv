'use client';

/**
 * Moldura ampla do assistente "Nova empresa" (FDV-UI-04):
 * - Mesma estética, largura e comportamento da `JanelaCadastro tamanho="grande"` (960 px no desktop; tela cheia abaixo de
 *   640 px com cabeçalho Azul noite e `← Voltar` 44 px), usando diretamente os primitivos oficiais de `@macuxi/ui/web`
 *   (`classesDoDialog`, `larguraDaJanela('grande')`, `CabecalhoDoDialog`, `ConfirmarPerigo`, `acaoAoFechar`,
 *   `focoInicialDaJanela`, `alvoDoTab`).
 * - Rodapé fixo único com principal à esquerda (`Continuar` / `Criar empresa`) e secundários à direita (`Etapa anterior` e
 *   `Cancelar`), conforme Regra F12.
 * - Guarda `alterado`: tentar fechar (`X`, `Esc`, `Cancelar`) com dados digitados abre `"Descartar as alterações?"`.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  acaoAoFechar,
  alvoDoTab,
  CabecalhoDoDialog,
  classesDoDialog,
  ConfirmarPerigo,
  cx,
  focoInicialDaJanela,
  IconCheck,
  larguraDaJanela,
  TEXTOS_JANELA,
} from '@macuxi/ui/web';

import { ETAPAS_NOVA_EMPRESA, type EtapaNovaEmpresa } from '@/lib/portal-nova-empresa';

const SELETOR_FOCAVEIS =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface PropsMolduraPopupNovaEmpresa {
  open: boolean;
  titulo: string;
  subtitulo?: ReactNode;
  alterado: boolean;
  onClose: () => void;
  /** Conteúdo da barra única do rodapé (recebe `pedirFechar` para o botão Cancelar disparar a guarda `alterado`). */
  rodape: (pedirFechar: () => void) => ReactNode;
  children: ReactNode;
  testId?: string;
  /** Estado inicial do diálogo de descarte (apenas para testes determinísticos). */
  confirmandoDescarteInicial?: boolean;
}

export function MolduraPopupNovaEmpresa({
  open,
  titulo,
  subtitulo,
  alterado,
  onClose,
  rodape,
  children,
  testId = 'empresas.nova-janela',
  confirmandoDescarteInicial = false,
}: PropsMolduraPopupNovaEmpresa) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [confirmando, setConfirmando] = useState(confirmandoDescarteInicial);

  const pedirFechar = useCallback(() => {
    if (acaoAoFechar(alterado) === 'confirmar') setConfirmando(true);
    else onClose();
  }, [alterado, onClose]);

  const pedirFecharRef = useRef(pedirFechar);
  useEffect(() => {
    pedirFecharRef.current = pedirFechar;
  });

  useEffect(() => {
    if (!open) setConfirmando(false);
  }, [open]);

  // Captura foco do gatilho e trava rolagem do fundo enquanto o modal inteiro estiver aberto (preserva retorno mesmo após ConfirmarPerigo)
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      prev?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open || confirmando) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        pedirFecharRef.current();
        return;
      }
      if (e.key !== 'Tab' || !ref.current) return;
      const lista = Array.from(ref.current.querySelectorAll<HTMLElement>(SELETOR_FOCAVEIS)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (lista.length === 0) {
        e.preventDefault();
        ref.current.focus({ preventScroll: true });
        return;
      }
      const alvo = alvoDoTab(lista.length, lista.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      if (alvo === null) return;
      e.preventDefault();
      lista[alvo]?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [open, confirmando]);

  useEffect(() => {
    const caixa = ref.current;
    if (!open || confirmando || !caixa) return;
    focoInicialDaJanela<HTMLElement>(caixa).focus({ preventScroll: true });
  }, [open, confirmando]);

  if (!open) return null;

  return (
    <div className="fixed inset-x-0 top-16 bottom-0 z-[60] flex items-stretch justify-center bg-ink/45 min-[641px]:inset-0 min-[641px]:items-center min-[641px]:p-8">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        data-testid={testId}
        data-janela="grande"
        className={cx(classesDoDialog(larguraDaJanela('grande')), 'max-[641px]:h-full')}
      >
        <CabecalhoDoDialog
          id={id}
          title={titulo}
          subtitle={subtitulo}
          rola={false}
          variante="janela"
          fechar={{ aoFechar: pedirFechar, rotulo: TEXTOS_JANELA.fechar }}
        />
        <div
          data-corpo
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-line px-6 py-5 text-[15px] text-ink max-[641px]:p-4 max-[641px]:pb-6"
        >
          {children}
        </div>
        <div
          data-rodape
          className="relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line bg-surface px-6 py-3.5 max-[641px]:px-4 max-[641px]:pt-3 max-[641px]:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          {rodape(pedirFechar)}
        </div>
      </div>

      <ConfirmarPerigo
        open={confirmando}
        titulo={TEXTOS_JANELA.descartarTitulo}
        rotulo={TEXTOS_JANELA.descartar}
        aoConfirmar={() => {
          setConfirmando(false);
          onClose();
        }}
        onClose={() => setConfirmando(false)}
        testIds={{ confirmar: `${testId}.descartar`, cancelar: `${testId}.continuar` }}
      />
    </div>
  );
}

/**
 * Indicador horizontal de etapas no topo do corpo do assistente (grade de 3 colunas preenchendo 100% da largura útil —
 * MENOS É MAIS, paridade 1:1 com Macuxi ERP). Etapas já concluídas permitem voltar diretamente preservando os valores.
 */
export function IndicadorEtapasNovaEmpresa({
  etapaAtual,
  aoIrParaEtapa,
  desabilitado = false,
}: {
  etapaAtual: EtapaNovaEmpresa;
  aoIrParaEtapa?: (etapa: EtapaNovaEmpresa) => void;
  desabilitado?: boolean;
}) {
  return (
    <nav aria-label="Etapas do cadastro" data-testid="empresa.etapas" className="mb-4">
      <ol className="m-0 grid list-none grid-cols-1 gap-2 p-0 min-[641px]:grid-cols-3">
        {ETAPAS_NOVA_EMPRESA.map((item) => {
          const atual = item.numero === etapaAtual;
          const concluida = item.numero < etapaAtual;
          const podeVoltar = concluida && !!aoIrParaEtapa && !desabilitado;
          const conteudo = (
            <>
              <span
                aria-hidden="true"
                className={cx(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold tabular-nums',
                  atual && 'bg-accent text-white',
                  concluida && 'bg-success text-white',
                  !atual && !concluida && 'border border-field bg-surface text-ink-2',
                )}
              >
                {concluida ? <IconCheck size={14} /> : item.numero}
              </span>
              <span className="min-w-0 truncate text-[13px] leading-tight">{item.titulo}</span>
            </>
          );
          const classesItem = cx(
            'flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors max-[641px]:min-h-11',
            atual && 'border-accent bg-accent-soft/60 font-semibold text-ink',
            concluida && 'border-line bg-surface font-medium text-ink hover:bg-ground',
            !atual && !concluida && 'border-line bg-surface font-medium text-ink-2',
          );
          return (
            <li key={item.numero} className="min-w-0" data-testid={`empresa.etapa-${item.numero}`} data-estado={atual ? 'atual' : concluida ? 'concluida' : 'futura'}>
              {podeVoltar ? (
                <button
                  type="button"
                  onClick={() => aoIrParaEtapa(item.numero)}
                  className={cx(classesItem, 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent')}
                >
                  {conteudo}
                </button>
              ) : (
                <div aria-current={atual ? 'step' : undefined} className={classesItem}>
                  {conteudo}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
