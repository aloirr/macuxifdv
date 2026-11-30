'use client';

/**
 * T-0212 (RN-INT-23, ADR 0080 §9): `CampoSegredoCopiavel`, a chave de API no portal `config.` (credencial "via API" e Conector).
 * Spec: docs/design/v1044-copiar-chave.md.
 *
 * - Mostra só o prefixo e a máscara (`mxc_1234••••••••`), nunca o valor; não há "mostrar".
 * - "Copiar chave" abre a confirmação da senha (`DialogoConfirmarSenha`); com a senha certa, `aoCopiar` devolve a chave, o campo
 *   grava na área de transferência e descarta o valor (variável local, sem estado). Aviso "Chave copiada." (toast, some sozinho).
 * - Chave sem cifra (anterior à v1.0.44, revogada ou gerada sem o segredo): "Esta chave não pode ser copiada. Gere uma vez…"
 * - Sem `podeCopiar` (quem não é administrador): só o prefixo e a máscara.
 * - Na barra fixa do rodapé (regra 12: principal à esquerda, destrutivos à direita): `useCopiarSegredo` + `VistaCampoSegredo`
 *   com `botaoNoCampo={false}` + `BotaoCopiarSegredo` no `rodapeInicio` do `Drawer`; "Gerar nova chave" e "Desativar" no `rodape`.
 * - `acoes`: o que fica à direita do campo, na mesma linha, quando não há barra no rodapé.
 * - A regra (quem copia, senha, tentativas) é da API; o kit só mostra o resultado (`ResultadoDaCopia`).
 *
 * Conferir o nome e o comportamento com o "campo de segredo copiável" do ERP (outro repositório, não lido daqui).
 */
import { useId, useState, type FormEvent, type ReactNode } from 'react';

import { CampoSenha } from './campo-senha';
import { Dialog, useToast } from './overlay';
import { Button, cx, Notice } from './ui';

/**
 * Textos da tela (português, sem o prefixo nem o valor da chave). As recusas (`senhaIncorreta`, `bloqueado`, `indisponivel`,
 * `naoCopiavel`) são cópias literais das mensagens da API em modules/integracao/domain (MSG_SENHA_INCORRETA,
 * MSG_MUITAS_TENTATIVAS, MSG_COPIA_INDISPONIVEL, MSG_CHAVE_NAO_COPIAVEL): o kit não importa modules/*. `naoCopiavel` é o
 * mesmo texto no estado do campo e na recusa 409 (uma redação para a mesma situação).
 */
export const TEXTOS_SEGREDO = {
  rotulo: 'Chave',
  copiar: 'Copiar chave',
  naoCopiavel: 'Esta chave não pode ser copiada. Gere uma vez para poder copiar depois.',
  semChave: 'Sem chave',
  carregando: 'Carregando…',
  tituloSenha: 'Confirme sua senha',
  rotuloSenha: 'Senha',
  confirmar: 'Copiar',
  confirmando: 'Copiando…',
  cancelar: 'Cancelar',
  copiada: 'Chave copiada.',
  senhaIncorreta: 'Senha incorreta.',
  bloqueado: 'Muitas tentativas. Tente de novo em alguns minutos.',
  indisponivel: 'Não deu para copiar a chave agora. Tente de novo em instantes ou avise o suporte do Macuxi.',
  areaDeTransferencia: 'Não deu para copiar. Tente de novo.',
} as const;

/** Pontos da máscara depois do prefixo (quantidade fixa: não revela o tamanho da chave). */
export const MASCARA_SEGREDO = '••••••••';

/** Recusas da cópia que a tela traduz das respostas da API (422, 429, 409, 503). */
export type RecusaDaCopia = 'senha_incorreta' | 'bloqueado' | 'nao_copiavel' | 'indisponivel';

/** O que `aoCopiar` devolve: a chave (só para gravar na área de transferência) ou a recusa. */
export type ResultadoDaCopia = { chave: string } | { recusa: RecusaDaCopia };

/** Estado do campo, sem hooks: decide o que aparece à direita do valor. */
export type EstadoDoSegredo = 'carregando' | 'sem-chave' | 'copiavel' | 'nao-copiavel' | 'so-leitura';

export function estadoDoSegredo(p: { prefixo: string | null; copiavel: boolean; podeCopiar: boolean; carregando?: boolean }): EstadoDoSegredo {
  if (p.carregando) return 'carregando';
  if (!p.prefixo) return 'sem-chave';
  if (!p.podeCopiar) return 'so-leitura';
  return p.copiavel ? 'copiavel' : 'nao-copiavel';
}

/** Prefixo e máscara, o único texto da chave que aparece na tela. */
export function textoDaMascara(prefixo: string): string {
  return `${prefixo}${MASCARA_SEGREDO}`;
}

/**
 * Onde a recusa aparece: senha errada no campo; bloqueio e indisponível num aviso dentro do diálogo (bloqueio trava o campo
 * e o "Copiar"); sem cifra fecha o diálogo e avisa no toast. `limpaSenha`: a senha digitada sai (senha errada e bloqueio).
 */
export function destinoDaRecusa(r: RecusaDaCopia): { campo?: string; aviso?: string; trava?: boolean; fecha?: string; limpaSenha?: boolean } {
  switch (r) {
    case 'senha_incorreta':
      return { campo: TEXTOS_SEGREDO.senhaIncorreta, limpaSenha: true };
    case 'bloqueado':
      return { aviso: TEXTOS_SEGREDO.bloqueado, trava: true, limpaSenha: true };
    case 'nao_copiavel':
      return { fecha: TEXTOS_SEGREDO.naoCopiavel };
    case 'indisponivel':
      return { aviso: TEXTOS_SEGREDO.indisponivel };
  }
}

export interface VistaCampoSegredoProps {
  rotulo?: string;
  prefixo: string | null;
  estado: EstadoDoSegredo;
  /** Clique em "Copiar chave" (abre a confirmação da senha). */
  aoAbrir: () => void;
  /**
   * `true` (padrão): "Copiar chave" ao lado do valor. `false`: a tela põe o `BotaoCopiarSegredo` na barra fixa do rodapé
   * (regra 12: principal à esquerda, destrutivos à direita).
   */
  botaoNoCampo?: boolean;
  /** À direita, na mesma linha (ex.: "Gerar nova chave" fora da barra do rodapé). */
  acoes?: ReactNode;
  /** Prefixo dos testIDs: `<testId>.valor`, `<testId>.copiar`, `<testId>.nao-copiavel`. */
  testId: string;
  className?: string;
}

/** "Copiar chave" (44 px abaixo de 640 px, 42 px acima, como a barra do kit): habilitado só no estado `copiavel`; some sem chave, sem cifra ou sem permissão. Sem hooks. */
export function BotaoCopiarSegredo({ estado, aoAbrir, testId, variante = 'secondary' }: { estado: EstadoDoSegredo; aoAbrir: () => void; testId: string; variante?: 'primary' | 'secondary' }) {
  if (estado !== 'copiavel' && estado !== 'carregando') return null;
  return (
    <Button variant={variante} data-testid={`${testId}.copiar`} className="max-sm:h-11" disabled={estado === 'carregando'} onClick={aoAbrir}>
      {TEXTOS_SEGREDO.copiar}
    </Button>
  );
}

/** O campo na tela, sem hooks (o teste chama como função): rótulo, prefixo e máscara, "Copiar chave" e as ações à direita. */
export function VistaCampoSegredo({ rotulo = TEXTOS_SEGREDO.rotulo, prefixo, estado, aoAbrir, botaoNoCampo = true, acoes, testId, className }: VistaCampoSegredoProps) {
  const idRotulo = `${testId}.rotulo`;
  const valor =
    estado === 'carregando' ? (
      <span className="text-ink-2">{TEXTOS_SEGREDO.carregando}</span>
    ) : prefixo ? (
      // o leitor de tela lê o prefixo e "oculta", nunca os pontos
      <span aria-label={`${prefixo}, oculta`} className="truncate font-mono">
        {textoDaMascara(prefixo)}
      </span>
    ) : (
      <span className="text-ink-2">{TEXTOS_SEGREDO.semChave}</span>
    );
  return (
    <div data-testid={testId} className={cx('flex min-w-0 flex-col gap-1', className)}>
      <span id={idRotulo} className="text-[13px] font-semibold text-ink">
        {rotulo}
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div
          role="textbox"
          aria-readonly="true"
          aria-labelledby={idRotulo}
          data-testid={`${testId}.valor`}
          className="flex h-11 min-w-0 flex-[1_1_12rem] items-center rounded-xl border border-line bg-ground px-3 text-[15px] text-ink select-none"
        >
          {valor}
        </div>
        {botaoNoCampo && BotaoCopiarSegredo({ estado, aoAbrir, testId })}
        {acoes && <div className="ml-auto flex shrink-0 items-center gap-2">{acoes}</div>}
      </div>
      {estado === 'nao-copiavel' && (
        <span data-testid={`${testId}.nao-copiavel`} className="text-[13px] text-texto-apoio">
          {TEXTOS_SEGREDO.naoCopiavel}
        </span>
      )}
    </div>
  );
}

export interface DialogoConfirmarSenhaProps {
  aberto: boolean;
  /** Id do formulário (o "Copiar" do rodapé envia por ele, e o Enter no campo também). */
  idFormulario: string;
  senha: string;
  visivel: boolean;
  erro?: string | null;
  aviso?: string | null;
  travado?: boolean;
  enviando?: boolean;
  aoMudar: (senha: string) => void;
  aoAlternar: () => void;
  aoConfirmar: () => void;
  aoFechar: () => void;
  testId: string;
}

/**
 * Confirmação da senha antes de copiar (sem hooks): título "Confirme sua senha", campo "Senha" e o rodapé com "Copiar"
 * (principal, à esquerda) e "Cancelar", juntos. Abaixo de 640 px é a folha de baixo, com o rodapé sempre à vista.
 */
export function DialogoConfirmarSenha({ aberto, idFormulario, senha, visivel, erro, aviso, travado = false, enviando = false, aoMudar, aoAlternar, aoConfirmar, aoFechar, testId }: DialogoConfirmarSenhaProps) {
  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!travado && !enviando && senha) aoConfirmar();
  };
  return (
    <Dialog
      open={aberto}
      title={TEXTOS_SEGREDO.tituloSenha}
      onClose={aoFechar}
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          <Button variant="primary" type="submit" form={idFormulario} data-testid={`${testId}.confirmar`} disabled={travado || enviando || !senha}>
            {enviando ? TEXTOS_SEGREDO.confirmando : TEXTOS_SEGREDO.confirmar}
          </Button>
          <Button data-testid={`${testId}.cancelar`} disabled={enviando} onClick={aoFechar}>
            {TEXTOS_SEGREDO.cancelar}
          </Button>
        </div>
      }
    >
      <form id={idFormulario} noValidate onSubmit={enviar} className="flex flex-col gap-3 pb-1">
        {aviso && <Notice tone="danger">{aviso}</Notice>}
        <CampoSenha
          id={`${idFormulario}-senha`}
          rotulo={TEXTOS_SEGREDO.rotuloSenha}
          visivel={visivel}
          onAlternar={aoAlternar}
          value={senha}
          onChange={(e) => aoMudar(e.target.value)}
          erro={erro}
          disabled={travado || enviando}
          testId={`${testId}.senha`}
        />
      </form>
    </Dialog>
  );
}

/** Grava o texto na área de transferência do navegador. */
async function gravarNaAreaDeTransferencia(texto: string): Promise<void> {
  await navigator.clipboard.writeText(texto);
}

/** Fluxo da cópia (`useCopiarSegredo`): a chave nunca vai para o estado, sai do `aoCopiar` direto para a área de transferência. */
export interface OpcoesDaCopia {
  /** Envia a senha (só no corpo do POST) e devolve a chave ou a recusa. */
  aoCopiar: (senha: string) => Promise<ResultadoDaCopia>;
  /** Prefixo dos testIDs do diálogo (`<testId>.dialogo.*`). */
  testId: string;
  /** Injetável nos testes; padrão `navigator.clipboard.writeText`. */
  gravar?: (texto: string) => Promise<void>;
}

/**
 * Estado da confirmação da senha e a cópia. `abrir` vai no "Copiar chave" (do campo ou da barra do rodapé); `dialogo` entra
 * uma vez na árvore. Toast de sucesso "Chave copiada." (some sozinho em 6 s, `ToastProvider`).
 */
export function useCopiarSegredo({ aoCopiar, testId, gravar = gravarNaAreaDeTransferencia }: OpcoesDaCopia): { abrir: () => void; dialogo: ReactNode } {
  const idFormulario = useId();
  const toast = useToast();
  const [aberto, setAberto] = useState(false);
  const [senha, setSenha] = useState('');
  const [visivel, setVisivel] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [travado, setTravado] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const limpar = () => {
    setSenha('');
    setVisivel(false);
    setErro(null);
    setAviso(null);
    setTravado(false);
    setEnviando(false);
  };
  const fechar = () => {
    if (enviando) return;
    setAberto(false);
    limpar();
  };
  const confirmar = async () => {
    setEnviando(true);
    setErro(null);
    setAviso(null);
    let r: ResultadoDaCopia;
    try {
      r = await aoCopiar(senha);
    } catch {
      r = { recusa: 'indisponivel' };
    }
    setEnviando(false);
    if ('recusa' in r) {
      const d = destinoDaRecusa(r.recusa);
      if (d.fecha) {
        setAberto(false);
        limpar();
        toast('warning', d.fecha);
        return;
      }
      if (d.limpaSenha) setSenha('');
      if (d.campo) setErro(d.campo);
      if (d.aviso) setAviso(d.aviso);
      if (d.trava) setTravado(true);
      return;
    }
    setAberto(false);
    limpar();
    try {
      await gravar(r.chave);
      toast('success', TEXTOS_SEGREDO.copiada);
    } catch {
      toast('warning', TEXTOS_SEGREDO.areaDeTransferencia);
    }
  };

  const dialogo = (
    <DialogoConfirmarSenha
      aberto={aberto}
      idFormulario={idFormulario}
      senha={senha}
      visivel={visivel}
      erro={erro}
      aviso={aviso}
      travado={travado}
      enviando={enviando}
      aoMudar={(s) => {
        setSenha(s);
        if (erro) setErro(null);
      }}
      aoAlternar={() => setVisivel((v) => !v)}
      aoConfirmar={() => void confirmar()}
      aoFechar={fechar}
      testId={`${testId}.dialogo`}
    />
  );
  return { abrir: () => setAberto(true), dialogo };
}

export interface CampoSegredoCopiavelProps {
  rotulo?: string;
  /** Prefixo da chave atual; `null` = sem chave. */
  prefixo: string | null;
  /** A chave atual tem cifra (`chave_copiavel` do `ConectorResumo`). */
  copiavel: boolean;
  /** Quem vê pode copiar (administrador, `conector.gerenciar`). */
  podeCopiar: boolean;
  /** Envia a senha (só no corpo do POST) e devolve a chave ou a recusa. */
  aoCopiar: (senha: string) => Promise<ResultadoDaCopia>;
  carregando?: boolean;
  acoes?: ReactNode;
  testId: string;
  className?: string;
  /** Injetável nos testes; padrão `navigator.clipboard.writeText`. */
  gravar?: (texto: string) => Promise<void>;
}

/** O campo completo, com "Copiar chave" ao lado do valor. Para o botão na barra do rodapé, use `useCopiarSegredo` + `VistaCampoSegredo` + `BotaoCopiarSegredo`. */
export function CampoSegredoCopiavel({ rotulo, prefixo, copiavel, podeCopiar, aoCopiar, carregando, acoes, testId, className, gravar }: CampoSegredoCopiavelProps) {
  const copia = useCopiarSegredo({ aoCopiar, testId, gravar });
  return (
    <>
      <VistaCampoSegredo
        rotulo={rotulo}
        prefixo={prefixo}
        estado={estadoDoSegredo({ prefixo, copiavel, podeCopiar, carregando })}
        aoAbrir={copia.abrir}
        acoes={acoes}
        testId={testId}
        className={className}
      />
      {copia.dialogo}
    </>
  );
}
