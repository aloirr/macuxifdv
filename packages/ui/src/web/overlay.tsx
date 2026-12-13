'use client';

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode, type SyntheticEvent } from 'react';
import { Abas, type ItemAba } from './abas';
import { IconAlert, IconX } from './icons';
import { acaoAoFechar, CAMPO_HABILITADO, CLASSE_VEU_JANELA, focoInicialDaJanela, larguraDaJanela, TEXTOS_JANELA, type TamanhoDaJanela } from './janela-cadastro';
import { campoVazio, ESPERA_VALIDACAO_MS, lerCamposDaGaveta, mostraAvisoObrigatorio, TEXTO_AVISO_OBRIGATORIO, validacaoMudou } from './obrigatorios';
import { bordaDoAviso, classesDaPilhaDeAvisos, RESPIRO_ACIMA_DO_RODAPE } from './rodape-fixo';
import { Button, cx, FOCO_VISIVEL, Notice, type NoticeTone } from './ui';

import { FOCAVEIS, alvoDoTab } from './foco';

export { alvoDoTab };

/** Campos e botões habilitados, na ordem do documento: o primeiro recebe o foco quando o popup abre. */
const CAMPOS_DO_FOCO_INICIAL = `${CAMPO_HABILITADO}, button:not([disabled])`;

/** O mínimo do elemento que o foco inicial usa (testável sem DOM). */
export interface CaixaDoFoco {
  querySelector(seletor: string): CaixaDoFoco | null;
}

/**
 * Quem recebe o foco quando o Dialog abre (RD-2616): o primeiro campo ou botão habilitado; sem nenhum, outro focável
 * (link, `tabindex`); sem nada, a própria caixa (`tabIndex={-1}`), para o foco nunca ficar atrás do popup.
 */
export function focoInicialDoDialog<T extends CaixaDoFoco>(caixa: T): T {
  return (caixa.querySelector(CAMPOS_DO_FOCO_INICIAL) ?? caixa.querySelector(FOCAVEIS) ?? caixa) as T;
}

/**
 * Fecha com Esc, prende o Tab dentro do popup e devolve o foco ao elemento que abriu.
 * O efeito depende só de `open`: se dependesse de `onClose` (função nova a cada render),
 * cada tecla digitada rodaria a limpeza e jogaria o foco para fora do campo.
 */
function useEscape(open: boolean, onClose: () => void, caixa: { current: HTMLElement | null }) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !caixa.current) return;
      const lista = Array.from(caixa.current.querySelectorAll<HTMLElement>(FOCAVEIS)).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (lista.length === 0) {
        // Sem nada focável dentro, o Tab não sai do popup: o foco fica na própria caixa.
        e.preventDefault();
        caixa.current.focus({ preventScroll: true });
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
      prev?.focus?.();
    };
  }, [open, caixa]);
}

/**
 * Mostra a divisa do cabeçalho e do rodapé só quando o corpo do popup rola (conteúdo maior que a tela).
 */
function useCorpoRola(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [rola, setRola] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const medir = () => setRola(el.scrollHeight > el.clientHeight + 1);
    medir();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    for (const filho of Array.from(el.children)) obs.observe(filho);
    return () => obs.disconnect();
  }, [open]);
  return { ref, rola };
}

/**
 * Largura do popup a partir de 640 px: `padrao` = 460 px (confirmação, formulário curto); `media` = 540 px
 * (formulário com opções em cartão, ex.: Criar rota); `media-larga` = 560 px (formulário com endereço,
 * ex.: Endereço base; T-0191, rotas-criar §3 e §5); `larga` = 720 px (tabela curta dentro do popup);
 * `extra-larga` = 880 px (cartões lado a lado, ex.: "Trocar de plano" do portal; RD-2616).
 * `janela-media` = 640 px e `janela-grande` = 960 px: a `JanelaCadastro` (T-0213); até 640 px, tela cheia, não folha.
 */
export type LarguraDoDialog = 'padrao' | 'media' | 'media-larga' | 'larga' | 'extra-larga' | 'janela-media' | 'janela-grande';

/** Classes literais (o Tailwind só gera o que aparece escrito por inteiro). */
const MAX_LARGURA: Record<LarguraDoDialog, string> = {
  padrao: 'sm:max-w-[460px]',
  media: 'sm:max-w-[540px]',
  'media-larga': 'sm:max-w-[560px]',
  larga: 'sm:max-w-[720px]',
  'extra-larga': 'sm:max-w-[880px]',
  'janela-media': 'sm:max-w-[640px]',
  'janela-grande': 'sm:max-w-[960px]',
};

/**
 * Classes da caixa do popup; até 640 px é folha na largura toda. A janela de cadastro, até 640 px, é tela
 * cheia abaixo do topo fixo do FDV (`CabecalhoBko`, `h-16` = `64 px`, preservando 100% do cabeçalho Azul noite,
 * dos botões de `44 px` e da área de proteção da logo; sem cantos nem sombra; `h-dvh max-h-full` mantém o rodapé
 * à vista com o teclado do celular aberto sem ultrapassar o véu que inicia em `top-16`).
 */
export function classesDoDialog(largura: LarguraDoDialog = 'padrao'): string {
  if (largura === 'janela-media' || largura === 'janela-grande')
    return `flex h-dvh max-h-full w-full flex-col overflow-hidden rounded-none bg-surface shadow-none outline-none ${MAX_LARGURA[largura]} min-[641px]:h-auto min-[641px]:max-h-[calc(100dvh-64px-4rem)] min-[641px]:rounded-2xl min-[641px]:shadow-xl`;
  return `flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-surface shadow-xl outline-none ${MAX_LARGURA[largura]} sm:rounded-2xl`;
}

/**
 * Onde o cabeçalho está: `dialog` (Dialog; divisa só quando o corpo rola), `gaveta` (Drawer; divisa e fundo branco
 * sempre), `navegacao` (menu móvel; marca na faixa Azul noite) ou `janela` (JanelaCadastro; branco no computador e Azul noite na tela cheia até 640 px, F13).
 */
export type VarianteDoCabecalho = 'dialog' | 'gaveta' | 'janela' | 'navegacao';

const CAIXA_DO_CABECALHO: Record<VarianteDoCabecalho, string> = {
  dialog: 'px-5 pt-5 pb-3',
  gaveta: 'border-b border-line bg-surface px-5 py-4',
  navegacao: 'h-16 bg-faixa pr-2.5 pl-4 text-white',
  janela: 'bg-surface px-6 pt-5 pb-3 max-[641px]:bg-faixa max-[641px]:px-4 max-[641px]:pt-4 max-[641px]:pb-3.5 max-[641px]:text-white',
};

/**
 * Cabeçalho do popup: título e, se houver, a linha de identificação embaixo (13 px, `ink-2`). Sem hooks.
 * `fechar` (T-0213): o X à direita, 40 px (44 px abaixo de 640 px), borda `field`; na janela a 390 px, borda `#C9CED5`
 * no Azul noite e anel Sol claro.
 */
export function CabecalhoDoDialog({
  id,
  title,
  subtitle,
  rola,
  fechar,
  variante = 'dialog',
  marca,
}: {
  id: string;
  title: ReactNode;
  subtitle?: ReactNode;
  rola: boolean;
  fechar?: { aoFechar: () => void; rotulo?: string; rotuloVoltar?: string };
  variante?: VarianteDoCabecalho;
  marca?: ReactNode;
}) {
  const divisa = variante === 'dialog' && rola ? 'border-b border-line' : '';
  const caixa = cx(CAIXA_DO_CABECALHO[variante], divisa);
  const janela = variante === 'janela';
  if (!subtitle && !fechar) {
    return (
      <h2 id={id} className={cx('m-0 shrink-0 text-[20px] font-bold', caixa)}>
        {title}
      </h2>
    );
  }
  const h2 = (
    <h2 id={id} className={variante === 'navegacao' ? 'sr-only' : 'm-0 text-[20px] font-bold'}>
      {title}
    </h2>
  );
  const sub = subtitle ? <div className={cx('text-[13px] text-ink-2', janela && 'max-[641px]:text-faixa-texto')}>{subtitle}</div> : null;
  if (!fechar)
    return (
      <div className={cx('flex shrink-0 flex-col gap-0.5', caixa)}>
        {h2}
        {sub}
      </div>
    );
  const titulo = (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      {h2}
      {variante === 'navegacao' ? marca : sub}
    </div>
  );
  const botaoX = (
    <button
      type="button"
      data-fechar
      data-salvar="false"
      onClick={fechar.aoFechar}
      aria-label={fechar.rotulo ?? 'Fechar'}
      className={cx(
        'flex shrink-0 items-center justify-center rounded-[10px] border',
        variante === 'navegacao'
          ? 'h-11 w-11 border-faixa-texto bg-transparent text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-light'
          : `h-10 w-10 border-field bg-surface text-ink hover:bg-ground ${FOCO_VISIVEL} max-sm:h-11 max-sm:w-11`,
        janela && 'max-[641px]:hidden',
      )}
    >
      <IconX size={18} />
    </button>
  );
  if (janela) {
    return (
      <div className={cx('flex shrink-0 items-start justify-between gap-3 max-[641px]:items-center', caixa)}>
        <button
          type="button"
          data-fechar-voltar
          data-salvar="false"
          onClick={fechar.aoFechar}
          className="hidden shrink-0 items-center justify-center rounded-[10px] border border-faixa-texto bg-transparent px-3 text-[13px] font-semibold text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-light max-[641px]:inline-flex max-[641px]:min-h-[44px]"
        >
          {fechar.rotuloVoltar ?? '← Voltar'}
        </button>
        {titulo}
        {botaoX}
      </div>
    );
  }
  return (
    <div className={cx('flex shrink-0 justify-between gap-3', variante === 'navegacao' ? 'items-center' : 'items-start', caixa)}>
      {titulo}
      {botaoX}
    </div>
  );
}

/**
 * Popup do BKO (R-20261114-141500): nunca passa da área visível. Título e botões ficam sempre à vista;
 * só o corpo rola. A partir de 640 px é um cartão centrado (ver `LarguraDoDialog`);
 * abaixo disso vira folha que sobe de baixo, na largura toda, com os cantos arredondados só em cima e
 * respeitando a área segura. `subtitle`: só linha de identificação ou estado (ex.: "erp-matriz · 4 lotes"),
 * nunca frase de explicação.
 */
export function Dialog({
  open,
  title,
  subtitle,
  largura = 'padrao',
  children,
  footer,
  onClose,
}: {
  open: boolean;
  title: string;
  subtitle?: ReactNode;
  largura?: LarguraDoDialog;
  children?: ReactNode;
  footer: ReactNode;
  onClose: () => void;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEscape(open, onClose, ref);
  const corpo = useCorpoRola(open);
  useEffect(() => {
    if (!open) return;
    const caixa = ref.current;
    if (!caixa) return;
    const alvo = focoInicialDoDialog<HTMLElement>(caixa);
    // Sem rolar a página nem centralizar o corpo: só o mínimo para o campo aparecer.
    alvo.focus({ preventScroll: true });
    alvo.scrollIntoView?.({ block: 'nearest' });
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 pt-8 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        className={classesDoDialog(largura)}
      >
        <CabecalhoDoDialog id={id} title={title} subtitle={subtitle} rola={corpo.rola} />
        <div ref={corpo.ref} className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 text-[15px] text-ink ${corpo.rola ? 'py-3' : 'py-0.5'}`}>
          {children}
        </div>
        <div className={`flex shrink-0 flex-wrap justify-end gap-2 px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5 ${corpo.rola ? 'border-t border-line' : ''}`}>{footer}</div>
      </div>
    </div>
  );
}

/** Regra: docs/design/componentes.md §5.6 (R-20261124-092046) */
function AvisoObrigatorio({ className }: { className?: string }) {
  return (
    <p role="alert" data-testid="gaveta.aviso-obrigatorio" className={cx('m-0 flex basis-full items-start gap-1.5 text-[15px] font-semibold text-danger sm:min-w-[14rem] sm:flex-1 sm:basis-0', className)}>
      <IconAlert size={16} className="mt-[2px] shrink-0" />
      {TEXTO_AVISO_OBRIGATORIO}
    </p>
  );
}

/** Regra: docs/design/componentes.md §5.6 (R-20261124-092046) */
function useAvisoObrigatorio(open: boolean, caixa: { current: HTMLElement | null }) {
  const [visivel, setVisivel] = useState(false);
  const pendente = useRef<number | null>(null);
  const espera = useRef<{ obs: MutationObserver; fim: number } | null>(null);
  const parar = useCallback(() => {
    if (pendente.current !== null) window.clearTimeout(pendente.current);
    pendente.current = null;
    if (espera.current) {
      espera.current.obs.disconnect();
      window.clearTimeout(espera.current.fim);
      espera.current = null;
    }
  }, []);
  useEffect(() => {
    setVisivel(false);
    return parar;
  }, [open, parar]);
  const conferir = useCallback(() => {
    parar();
    const avaliar = () => {
      const el = caixa.current;
      if (el?.isConnected) setVisivel(mostraAvisoObrigatorio(lerCamposDaGaveta(el)));
    };
    // setTimeout 0: o React já aplicou a validação síncrona do clique (evento discreto, commit síncrono).
    pendente.current = window.setTimeout(() => {
      pendente.current = null;
      avaliar();
    }, 0);
    // Validação assíncrona do módulo (marca o erro depois de um await): reavalia por um tempo curto.
    const el = caixa.current;
    if (!el || typeof MutationObserver === 'undefined') return;
    const obs = new MutationObserver((mudancas) => validacaoMudou(mudancas) && avaliar());
    obs.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-invalid'] });
    espera.current = { obs, fim: window.setTimeout(parar, ESPERA_VALIDACAO_MS) };
  }, [caixa, parar]);
  const aoClicar = useCallback(
    (e: ReactMouseEvent<HTMLElement>) => {
      const botao = (e.target as HTMLElement).closest?.('button');
      if (!botao || botao.disabled || !e.currentTarget.contains(botao)) return;
      const marcador = botao.getAttribute('data-salvar');
      if (marcador === 'false') return;
      const rodape = botao.closest('[data-rodape]');
      const ehSubmit = botao.type === 'submit' && !!botao.form;
      // Captura: lê o DOM antes do clique mudar a tela. Sem campo editável, o botão abre algo, não salva.
      const haviaCampo = () => lerCamposDaGaveta(e.currentTarget).some((c) => !c.ignorado && c.tipo !== 'hidden');
      const ehSalvarDoRodape = !!rodape && Array.from(rodape.querySelectorAll('button')).pop() === botao && haviaCampo();
      if (marcador !== null || ehSubmit || ehSalvarDoRodape) conferir();
    },
    [conferir],
  );
  const aoInvalido = useCallback((e: SyntheticEvent<HTMLElement>) => {
    const alvo = e.target as HTMLInputElement;
    if (typeof alvo.value === 'string' && campoVazio({ valor: alvo.value })) setVisivel(true);
  }, []);
  const aoAlterar = useCallback(() => {
    parar();
    setVisivel(false);
  }, [parar]);
  /** As ligações da caixa (gaveta e janela): `{...obrigatorio.props}`. */
  const props = { onClickCapture: aoClicar, onSubmitCapture: conferir, onInvalidCapture: aoInvalido, onInputCapture: aoAlterar, onChangeCapture: aoAlterar };
  return { visivel, props };
}

/**
 * Diálogo pequeno de perigo (`Dialog` padrão): título, a ação (perigo) e o Cancelar, na ordem do F12; 44 px abaixo de
 * 640 px. Usado pelo `ConfirmarExclusao` e pelo "Descartar as alterações?" da janela.
 */
export function ConfirmarPerigo({
  open,
  titulo,
  rotulo,
  aoConfirmar,
  onClose,
  executando = false,
  testIds,
  children,
}: {
  open: boolean;
  titulo: string;
  rotulo: string;
  aoConfirmar: () => void;
  onClose: () => void;
  executando?: boolean;
  testIds: { confirmar: string; cancelar: string };
  children?: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      title={titulo}
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" onClick={aoConfirmar} disabled={executando} data-testid={testIds.confirmar} className="max-sm:h-11">
            {rotulo}
          </Button>
          <Button onClick={onClose} data-testid={testIds.cancelar} className="max-sm:h-11">
            {TEXTOS_JANELA.cancelar}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

/**
 * Gaveta da direita. `rodape` (revisão do BKO §P8): a barra de botões do formulário (Salvar à direita, Cancelar ao lado),
 * fixa embaixo, sempre à vista; o corpo rola sozinho. `rodapeInicio` (regra 12, T-0212): a ação principal à esquerda da mesma barra
 * (ex.: "Copiar chave"), com os destrutivos no `rodape`, à direita.
 */
export function Drawer({
  open,
  title,
  navegacao,
  subtitle,
  children,
  onClose,
  rodape,
  rodapeInicio,
}: {
  open: boolean;
  title: ReactNode;
  /** Menu móvel à esquerda. A marca ocupa a faixa superior, e o título nomeia a janela. */
  navegacao?: { id: string; marca: ReactNode };
  subtitle?: ReactNode;
  children: ReactNode;
  onClose: () => void;
  rodape?: ReactNode;
  rodapeInicio?: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLElement>(null);
  useEscape(open, onClose, ref);
  const obrigatorio = useAvisoObrigatorio(open, ref);
  useEffect(() => {
    const caixa = ref.current;
    if (open && caixa) focoInicialDaJanela<HTMLElement>(caixa).focus({ preventScroll: true });
  }, [open]);
  if (!open) return null;
  return (
    <div className={cx('fixed inset-0 flex bg-ink/35', navegacao ? 'z-50 justify-start' : 'z-40 justify-end')} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside
        id={navegacao?.id}
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        className={cx('flex h-full flex-col overflow-hidden shadow-2xl outline-none', navegacao ? 'w-[min(320px,calc(100%_-_56px))] bg-ink text-white motion-safe:transition-transform motion-safe:duration-[280ms] motion-safe:ease-out motion-safe:starting:-translate-x-full' : 'w-full max-w-[560px] bg-ground')}
        {...obrigatorio.props}
      >
        <CabecalhoDoDialog id={id} title={title} subtitle={subtitle} rola={false} variante={navegacao ? 'navegacao' : 'gaveta'} marca={navegacao?.marca} fechar={{ aoFechar: onClose, rotulo: navegacao ? 'Fechar menu' : 'Fechar painel' }} />
        <div data-corpo className={cx('min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]', !navegacao && 'px-5 pt-4')}>{children}</div>
        {(rodape || rodapeInicio) && (
          <div data-rodape data-barra-fixa className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-surface px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {obrigatorio.visivel && <AvisoObrigatorio />}
            {rodapeInicio && (
              <div data-inicio-rodape className="mr-auto flex shrink-0 items-center gap-2">
                {rodapeInicio}
              </div>
            )}
            {/* Cancelar e Salvar num grupo que não se separa, sempre à direita (tela estreita incluída). */}
            <div data-botoes-rodape className="ml-auto flex shrink-0 items-center justify-end gap-2">
              {rodape}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

/* ---------- janela de cadastro (T-0213) ---------- */

/** Abas dentro da janela: as mesmas `Abas`; cada painel é um `PainelAba` com o mesmo `idBase`, nos `children`. */
export interface AbasDaJanela<T extends string = string> {
  itens: ReadonlyArray<ItemAba<T>>;
  valor: T;
  onChange: (id: T) => void;
  /** Nome da lista para leitor de tela, ex.: "Partes do cadastro do cliente". */
  rotulo: string;
  idBase: string;
}

export interface PropsJanelaCadastro<T extends string = string> {
  open: boolean;
  /** "Nova transportadora", "Editar transportadora". */
  titulo: string;
  /** Só a linha de identificação (ex.: "CNPJ 12.345.678/0001-90"), nunca frase de explicação. */
  subtitulo?: ReactNode;
  /** `media` = 640 px; `grande` = 960 px (abas ou lista dentro, campos em 2 colunas). */
  tamanho: TamanhoDaJanela;
  abas?: AbasDaJanela<T>;
  children: ReactNode;
  aoSalvar: () => void;
  /** Cancelar, X, Esc e "Descartar": a tela fecha a janela. */
  onClose: () => void;
  /** Há alteração não salva: fechar pede "Descartar as alterações?". */
  alterado?: boolean;
  salvando?: boolean;
  salvarDesligado?: boolean;
  /** Ação com efeito específico, como enviar um recado. */
  acaoSalvar?: { rotulo: string; executando: string; testId?: string };
  /** Ações complementares do cadastro ficam junto à principal. */
  complementoRodape?: ReactNode;
  /** Sem `aoSalvar` útil (só leitura): esconde o Salvar e o Cancelar vira "Fechar". */
  somenteLeitura?: boolean;
  testId?: string;
}

/**
 * Janela de cadastro do BKO (T-0213; regra no manual da marca §4.2 e §4.3, técnica em docs/design/componentes.md §5.7):
 * abre sobre a lista no "Editar" e no "+ Novo"; 640 ou 960 px; tela cheia até 640 px com o cabeçalho Azul noite;
 * abas dentro; rodapé com Salvar à esquerda e Cancelar ao lado, sempre à vista (só o corpo rola); X e Esc fecham como o
 * Cancelar e, com alteração, perguntam "Descartar as alterações?"; Tab preso; clique no véu não fecha. Faltando campo
 * obrigatório, o aviso da §5.6 aparece no rodapé e a janela fica aberta. Salvo, a tela fecha e mostra o aviso no
 * `useToast` ("Transportadora salva", `textoDeSalvo`).
 */
export function JanelaCadastro<T extends string = string>({
  open,
  titulo,
  subtitulo,
  tamanho,
  abas,
  children,
  aoSalvar,
  onClose,
  alterado = false,
  salvando = false,
  salvarDesligado = false,
  acaoSalvar,
  complementoRodape,
  somenteLeitura = false,
  testId = 'janela',
}: PropsJanelaCadastro<T>) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [confirmando, setConfirmando] = useState(false);
  const pedirFechar = useCallback(() => {
    if (salvando) return;
    if (acaoAoFechar(alterado && !somenteLeitura) === 'confirmar') setConfirmando(true);
    else onClose();
  }, [alterado, somenteLeitura, onClose, salvando]);
  useEscape(open && !confirmando, pedirFechar, ref);
  const obrigatorio = useAvisoObrigatorio(open, ref);
  useEffect(() => {
    if (!open) setConfirmando(false);
  }, [open]);
  useEffect(() => {
    // Ao abrir e ao voltar do "Descartar as alterações?": o primeiro campo da aba ativa.
    const caixa = ref.current;
    if (!open || confirmando || !caixa) return;
    focoInicialDaJanela<HTMLElement>(caixa).focus({ preventScroll: true });
  }, [open, confirmando]);
  if (!open) return null;
  return (
    <div data-veu-janela="" className={CLASSE_VEU_JANELA}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        data-testid={testId}
        className={classesDoDialog(larguraDaJanela(tamanho))}
        {...obrigatorio.props}
      >
        <CabecalhoDoDialog id={id} title={titulo} subtitle={subtitulo} rola={false} variante="janela" fechar={{ aoFechar: pedirFechar, rotulo: TEXTOS_JANELA.fechar }} />
        {abas && (
          <Abas
            abas={abas.itens}
            valor={abas.valor}
            onChange={abas.onChange}
            rotulo={abas.rotulo}
            idBase={abas.idBase}
            testid={`${testId}.abas`}
            className="shrink-0 px-6 max-[641px]:px-2"
          />
        )}
        <div data-corpo className={cx('min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5 text-[15px] text-ink max-[641px]:p-4', !abas && 'border-t border-line')}>
          {children}
        </div>
        <div
          data-rodape
          className="flex shrink-0 flex-wrap items-center justify-start gap-x-3 gap-y-2 border-t border-line bg-surface px-6 py-3.5 max-[641px]:px-4 max-[641px]:pt-3 max-[641px]:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          {/* Salvar à esquerda e Cancelar logo ao lado (F12; paridade 1:1 com o ERP — sem esticar 50/50 em <= 640 px). */}
          <div data-botoes-rodape className="flex min-w-0 flex-wrap items-center justify-start gap-2">
            {!somenteLeitura && (
              <Button variant="primary" data-salvar disabled={salvando || salvarDesligado} onClick={aoSalvar} data-testid={acaoSalvar?.testId ?? `${testId}.salvar`} className="min-w-[112px] max-[641px]:h-11">
                {salvando ? (acaoSalvar?.executando ?? TEXTOS_JANELA.salvando) : (acaoSalvar?.rotulo ?? TEXTOS_JANELA.salvar)}
              </Button>
            )}
            {complementoRodape}
            <Button data-salvar="false" disabled={salvando} onClick={pedirFechar} data-testid={`${testId}.cancelar`} className="min-w-[112px] max-[641px]:h-11">
              {somenteLeitura ? TEXTOS_JANELA.fechar : TEXTOS_JANELA.cancelar}
            </Button>
          </div>
          {obrigatorio.visivel && <AvisoObrigatorio className="max-sm:order-first" />}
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

/* ---------- toasts ---------- */

interface Toast {
  id: number;
  tone: NoticeTone;
  message: string;
}

const ToastCtx = createContext<(tone: NoticeTone, message: string) => void>(() => {});

/** A altura das ações inclui a faixa legal e as linhas que quebram no celular. */
const RodapeFixoCtx = createContext<(barra: HTMLElement, altura: number) => void>(() => {});

export function useToast() {
  return useContext(ToastCtx);
}

/**
 * Onde os toasts ficam (MC-2005, T-0212): no canto de baixo à direita (em tela estreita, na largura toda). Com uma barra fixa
 * no rodapé à vista (`data-barra-fixa`: rodapé do Drawer e `BarraDeAcoes`), sobem para cima dela e não cobrem os botões:
 * 96 px a partir de 640 px (barra de uma linha) e 144 px abaixo (a barra do Drawer pode quebrar em duas linhas).
 */
export const POSICAO_DOS_TOASTS =
  'fixed right-4 bottom-4 left-4 z-[60] sm:left-auto sm:w-[420px] [body:has([data-barra-fixa])_&]:bottom-36 sm:[body:has([data-barra-fixa])_&]:bottom-24';

/** Usado pelo `RodapeFixo` no modo fixo: enquanto ele está na tela, o aviso de salvo fica acima dele. */
export function useAvisoAcimaDoRodape(ativo: boolean) {
  const registrar = useContext(RodapeFixoCtx);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const barra = ref.current;
    if (!ativo || !barra) return;
    const medir = () => registrar(barra, barra.offsetHeight + (parseFloat(getComputedStyle(barra).bottom) || 0));
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(barra);
    window.addEventListener('resize', medir);
    return () => {
      observador.disconnect();
      window.removeEventListener('resize', medir);
      registrar(barra, 0);
    };
  }, [ativo, registrar]);
  return ref;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const rodapes = useRef(new Map<HTMLElement, number>());
  const [altura, setAltura] = useState(0);
  const seq = useRef(0);
  const push = useCallback((tone: NoticeTone, message: string) => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-2), { id, tone, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'success' ? 6000 : 10000);
  }, []);
  const registrarRodape = useCallback((barra: HTMLElement, px: number) => {
    if (px) rodapes.current.set(barra, px);
    else rodapes.current.delete(barra);
    setAltura(Math.max(0, ...rodapes.current.values()));
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      <RodapeFixoCtx.Provider value={registrarRodape}>{children}</RodapeFixoCtx.Provider>
      {/* Com RodapeFixo (T-0213) a pilha sobe a altura dele; sem ele, vale a posição do MC-2005 (sobe acima de data-barra-fixa). */}
      <div
        aria-live="polite"
        style={altura ? { bottom: altura + RESPIRO_ACIMA_DO_RODAPE } : undefined}
        className={altura > 0 ? classesDaPilhaDeAvisos(true) : `pointer-events-none flex flex-col items-end gap-2 ${POSICAO_DOS_TOASTS}`}
      >
        {toasts.map((t) => (
          <div key={t.id} className={cx('pointer-events-auto w-full overflow-hidden', bordaDoAviso(t.tone))}>
            <Notice tone={t.tone} onClose={() => setToasts((all) => all.filter((x) => x.id !== t.id))}>
              {t.message}
            </Notice>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
