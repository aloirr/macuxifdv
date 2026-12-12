'use client';

/**
 * Janela grande (960 px, paridade 1:1 com `JanelaCadastro`) do construtor de questionários no BKO (FDV-UI-03;
 * RF-PES-01/02/03/05, RN-PES-01).
 *
 * Ciclo de rascunho seguro:
 * - No modo `novo` ou `duplicar`, o formulário nasce em memória local com `idIdempotente` estável — ZERO `POST` ao
 *   abrir. Só cria no servidor quando o usuário clica explicitamente em "Salvar rascunho" ou "Publicar".
 * - Após salvo pela primeira vez (ou ao abrir um existente em `editar`), exibe o estado do rascunho gravado de forma
 *   explícita, atualiza a URL sem remontar e exige confirmação "Descartar as alterações?" ao fechar com edições não
 *   salvas, preservando o que já estava gravado no servidor.
 * - Barra única fixa no rodapé (Regra F12): Publicar (principal à esquerda) · Salvar rascunho · Cancelar · Inativar
 *   (destrutivo à direita quando editando existente).
 */
import { ROTULO_PERFIL } from '@macuxi/platform-sdk';
import { usePode } from '@macuxi/platform-sdk/react';
import { errorMessage } from '@macuxi/platform-sdk/web';
import {
  alvoDoTab,
  Badge,
  Button,
  CabecalhoDoDialog,
  CampoFormulario,
  CLASSE_CAMPO,
  classesDoBotao,
  classesDoDialog,
  ConfirmarExclusao,
  ConfirmarPerigo,
  cx,
  ErrorBlock,
  EstadoVazio,
  focoInicialDaJanela,
  formatDateTime,
  larguraDaJanela,
  LoadingBlock,
  Notice,
  Panel,
  rotuloComContagem,
  TEXTOS_JANELA,
  useToast,
} from '@macuxi/ui/web';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  FREQUENCIAS,
  PERFIS_QUE_RESPONDEM,
  TIPOS_PERGUNTA,
  type QuestionarioDetalhe,
  type QuestionarioVersao,
  type TipoPergunta,
  type ValidacaoConstrutor,
} from '../../contracts';
import { versaoVigente } from '../../domain';
import { criarControladorRascunho } from '../lib/ciclo-rascunho';
import {
  formDaCopia,
  formDaVersao,
  formNovoRascunho,
  moverPergunta,
  novaPergunta,
  removerPergunta,
  ROTULO_TIPO,
  type FormRascunho,
} from '../lib/construtor';
import type { AlvoJanelaPesquisa } from '../lib/filtros-url';
import { useAcoesDoQuestionario, useFusoDoTenant, useQuestionario } from '../lib/queries';
import { EditorPergunta } from './editor-pergunta';
import { SeletorPublico } from './seletor-publico';

const FOCAVEIS =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const ROTULO_FREQUENCIA: Record<(typeof FREQUENCIAS)[number], string> = {
  uma_vez_por_cliente: 'Uma vez por cliente',
  a_cada_visita: 'A cada visita',
  semanal: 'Semanal (segunda a domingo)',
  mensal: 'Mensal',
};

const campo = cx(CLASSE_CAMPO, 'disabled:bg-ground');
const novoId = () => crypto.randomUUID();

export interface PropsConstrutorJanela {
  alvo: AlvoJanelaPesquisa;
  onClose: () => void;
  /** Chamado quando um questionário novo/duplicado é gravado no servidor pela 1ª vez (atualiza a URL sem remontar). */
  aoSalvarNovo?: (id: string) => void;
}

/** Prende o foco com Tab/Shift+Tab, trata Esc e devolve o foco ao elemento que abriu a janela. */
function useFocoETecladoJanela(ativo: boolean, aoEsc: () => void, caixa: { current: HTMLElement | null }) {
  const aoEscRef = useRef(aoEsc);
  useEffect(() => {
    aoEscRef.current = aoEsc;
  });
  useEffect(() => {
    if (!ativo) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        aoEscRef.current();
        return;
      }
      if (e.key !== 'Tab' || !caixa.current) return;
      const lista = Array.from(caixa.current.querySelectorAll<HTMLElement>(FOCAVEIS)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (lista.length === 0) {
        e.preventDefault();
        caixa.current.focus({ preventScroll: true });
        return;
      }
      const proximo = alvoDoTab(lista.length, lista.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      if (proximo === null) return;
      e.preventDefault();
      lista[proximo]?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [ativo, caixa]);
}

export function ConstrutorJanela({ alvo, onClose, aoSalvarNovo }: PropsConstrutorJanela) {
  const tituloId = useId();
  const caixaRef = useRef<HTMLDivElement>(null);
  const fuso = useFusoDoTenant();
  const podeCriar = usePode('questionario.criar');
  const podeEditar = usePode('questionario.editar');
  const podePublicar = usePode('questionario.publicar');
  const podeArquivar = usePode('questionario.arquivar');
  const podeResultados = usePode('resultado.ver');
  const toast = useToast();

  // Controlador estável desta abertura: chave de idempotência fixa + trava síncrona de duplo clique.
  const [controlador] = useState(() => criarControladorRascunho(novoId(), alvo.tipo === 'editar' ? alvo.id : null));
  const [idSalvo, setIdSalvo] = useState<string | null>(() => controlador.idSalvo());
  const [detalheLocal, setDetalheLocal] = useState<QuestionarioDetalhe | null>(null);
  const [formEstado, setForm] = useState<FormRascunho | null>(() => (alvo.tipo === 'novo' ? formNovoRascunho(fuso) : null));
  const [sujo, setSujo] = useState(false);
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const [validacaoLocal, setValidacaoLocal] = useState<ValidacaoConstrutor | null>(null);
  const [confirmaDescarte, setConfirmaDescarte] = useState(false);
  const [confirmaInativar, setConfirmaInativar] = useState(false);
  const [aviso, setAviso] = useState<{ tom: 'success' | 'danger' | 'warning'; texto: string } | null>(null);
  const copiaInicializadaRef = useRef(false);

  // No modo `novo` antes de salvar, `idConsulta` é `undefined` → ZERO requisição ao abrir.
  const idConsulta = alvo.tipo === 'novo' ? (idSalvo ?? undefined) : alvo.tipo === 'duplicar' ? (idSalvo ?? alvo.id) : alvo.id;
  const d = useQuestionario(idConsulta);
  const idAtivo = idSalvo ?? controlador.idIdempotente;
  const acoes = useAcoesDoQuestionario(idAtivo);

  const detalheEfetivo: QuestionarioDetalhe | null = idSalvo
    ? d.data?.questionario.id === idSalvo
      ? d.data
      : detalheLocal
    : null;

  const versoes = detalheEfetivo?.versoes ?? [];
  const rascunho = versoes.find((v) => v.status === 'rascunho') ?? null;
  const vigente = detalheEfetivo ? versaoVigente(detalheEfetivo.questionario, versoes) : null;
  const arquivado = detalheEfetivo?.questionario.arquivado_em != null;
  const emMemoria = idSalvo === null;
  const exibida: QuestionarioVersao | null = rascunho ?? vigente ?? versoes[versoes.length - 1] ?? null;
  const editavel = emMemoria ? podeCriar && podeEditar : Boolean(rascunho) && !arquivado && podeEditar;
  const ro = !editavel;

  // Popula a cópia em memória uma única vez quando o original chegar (modo `duplicar`).
  useEffect(() => {
    if (alvo.tipo !== 'duplicar' || idSalvo !== null || copiaInicializadaRef.current) return;
    if (!d.data) return;
    copiaInicializadaRef.current = true;
    setForm(formDaCopia(d.data, fuso));
  }, [alvo.tipo, idSalvo, d.data, fuso]);

  // Recarrega o formulário quando chega outra versão/rascunho do servidor (sem atropelar edição em andamento).
  const chaveVersao = exibida ? `${exibida.id}:${exibida.status}` : '';
  useEffect(() => {
    if (!idSalvo || !exibida || sujo) return;
    setForm(formDaVersao(exibida, fuso));
  }, [idSalvo, chaveVersao, fuso, d.dataUpdatedAt]);

  // Quando o dado já está no cache no 1º render, mostra imediatamente sem piscar `LoadingBlock`.
  const form: FormRascunho | null =
    formEstado ?? (alvo.tipo === 'duplicar' && idSalvo === null && d.data ? formDaCopia(d.data, fuso) : exibida ? formDaVersao(exibida, fuso) : null);

  const pedirFechar = useCallback(() => {
    if (controlador.pedirFechar(sujo, ro) === 'confirmar') setConfirmaDescarte(true);
    else onClose();
  }, [controlador, sujo, ro, onClose]);

  const dialogoFilhoAberto = confirmaDescarte || confirmaInativar;
  useFocoETecladoJanela(!dialogoFilhoAberto, pedirFechar, caixaRef);

  useEffect(() => {
    const caixa = caixaRef.current;
    if (dialogoFilhoAberto || !caixa) return;
    focoInicialDaJanela<HTMLElement>(caixa).focus({ preventScroll: true });
  }, [dialogoFilhoAberto, Boolean(form)]);

  const mudar = (patch: Partial<FormRascunho>) => {
    setForm((f) => {
      const base = f ?? form;
      return base ? { ...base, ...patch } : base;
    });
    setSujo(true);
    setAviso(null);
    setValidacaoLocal(null);
  };

  const validacaoAtiva: ValidacaoConstrutor | null = validacaoLocal ?? detalheEfetivo?.validacao_rascunho ?? null;
  const problemasPorPergunta = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const e of validacaoAtiva?.erros ?? []) {
      if (e.pergunta_id) m.set(e.pergunta_id, [...(m.get(e.pergunta_id) ?? []), e.mensagem]);
    }
    return m;
  }, [validacaoAtiva]);

  const ocupado = acoes.criarESalvar.isPending || acoes.salvar.isPending || acoes.publicar.isPending || acoes.arquivar.isPending;

  const ops = {
    criarESalvar: acoes.criarESalvar.mutateAsync,
    salvar: acoes.salvar.mutateAsync,
    publicar: acoes.publicar.mutateAsync,
  };

  const salvarRascunho = async () => {
    if (!form || ocupado) return;
    try {
      const r = await controlador.salvarRascunho(form, fuso, ops);
      if (!r.ok) {
        if (r.motivo === 'invalido') {
          setTentouSalvar(true);
          setAviso({ tom: 'danger', texto: r.mensagem });
        }
        return;
      }
      if (r.criadoAgora) {
        setIdSalvo(r.detalhe.questionario.id);
        aoSalvarNovo?.(r.detalhe.questionario.id);
      }
      setDetalheLocal(r.detalhe);
      setSujo(false);
      setValidacaoLocal(null);
      setAviso({ tom: 'success', texto: 'Rascunho salvo.' });
      toast('success', 'Rascunho salvo.');
    } catch (e) {
      setAviso({ tom: 'danger', texto: errorMessage(e) });
    }
  };

  const publicar = async () => {
    if (!form || ocupado) return;
    try {
      setTentouSalvar(true);
      const r = await controlador.publicar(form, sujo, fuso, ops);
      if (!r.ok) {
        if (r.motivo === 'invalido') {
          setValidacaoLocal(r.validacao);
          setAviso({ tom: 'danger', texto: r.mensagem });
        }
        return;
      }
      if (r.detalheSalvo) {
        setDetalheLocal(r.detalheSalvo);
        if (r.criadoAgora) {
          setIdSalvo(r.detalheSalvo.questionario.id);
          aoSalvarNovo?.(r.detalheSalvo.questionario.id);
        }
      }
      setSujo(false);
      setValidacaoLocal(null);
      const mensagem = `Versão ${r.resposta.versao.numero} publicada.${r.resposta.avisos.length ? ` Atenção: ${r.resposta.avisos.map((a) => a.mensagem).join(' ')}` : ''}`;
      toast(r.resposta.avisos.length ? 'warning' : 'success', mensagem);
      onClose();
    } catch (e) {
      // Se o rascunho já chegou a ser criado antes do /publicar falhar, sincroniza o idSalvo para não duplicar.
      const salvoAgora = controlador.idSalvo();
      if (salvoAgora && !idSalvo) {
        setIdSalvo(salvoAgora);
        aoSalvarNovo?.(salvoAgora);
      }
      setAviso({ tom: 'danger', texto: errorMessage(e) });
    }
  };

  const abrirEdicao = async () => {
    if (!idSalvo || controlador.emVoo() || ocupado) return;
    try {
      const salvo = await acoes.salvar.mutateAsync({});
      setDetalheLocal(salvo);
      setSujo(false);
      const numero = salvo.versoes.find((v) => v.status === 'rascunho')?.numero ?? Math.max(...versoes.map((v) => v.numero), 0) + 1;
      setAviso({ tom: 'success', texto: `Versão ${numero} aberta em rascunho.` });
    } catch (e) {
      setAviso({ tom: 'danger', texto: errorMessage(e) });
    }
  };

  const inativar = async () => {
    if (!idSalvo || controlador.emVoo() || ocupado) return;
    setConfirmaInativar(false);
    try {
      await acoes.arquivar.mutateAsync();
      toast('success', 'Questionário inativado.');
      onClose();
    } catch (e) {
      setAviso({ tom: 'danger', texto: errorMessage(e) });
    }
  };

  const adicionar = (tipo: TipoPergunta) => {
    if (!form) return;
    mudar({ perguntas: [...form.perguntas, novaPergunta(tipo, novoId)] });
  };

  const carregando = !form && !d.isError;
  const tituloJanela = emMemoria
    ? alvo.tipo === 'duplicar'
      ? 'Duplicar questionário'
      : 'Novo questionário'
    : form?.titulo.trim() || 'Questionário';

  const seloEstado = emMemoria ? (
    <Badge tone="pending">{alvo.tipo === 'duplicar' ? 'Cópia em rascunho (não salva)' : 'Rascunho (não salvo)'}</Badge>
  ) : arquivado ? (
    <Badge tone="neutral">Inativo</Badge>
  ) : rascunho ? (
    <Badge tone="pending">{sujo ? `Rascunho v${rascunho.numero} · alterações não salvas` : `Rascunho v${rascunho.numero} · salvo`}</Badge>
  ) : exibida ? (
    <Badge tone="neutral">Publicada v{exibida.numero}</Badge>
  ) : null;

  const erroTitulo = !ro && (tentouSalvar || sujo) && form && !form.titulo.trim() ? 'Informe o título.' : undefined;
  const erroInicio = !ro && (tentouSalvar || sujo) && form && !form.inicio ? 'Informe a data de início.' : undefined;

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-ink/45 min-[641px]:items-center min-[641px]:p-8" data-testid="construtor.veu">
      <div
        ref={caixaRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        data-testid="construtor.janela"
        className={classesDoDialog(larguraDaJanela('grande'))}
      >
        <CabecalhoDoDialog
          id={tituloId}
          title={tituloJanela}
          subtitle={
            seloEstado ? (
              <span className="inline-flex items-center gap-2" data-testid="construtor.estado-rascunho">
                {seloEstado}
              </span>
            ) : undefined
          }
          rola={false}
          variante="janela"
          fechar={{ aoFechar: pedirFechar, rotulo: TEXTOS_JANELA.fechar }}
        />

        <div
          data-corpo
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-line px-6 py-5 text-[15px] text-ink max-[641px]:p-4"
        >
          <div className="flex w-full flex-col gap-5" data-testid="construtor.tela">
            {d.isError && !form ? (
              <ErrorBlock message={errorMessage(d.error)} onRetry={() => void d.refetch()} />
            ) : carregando ? (
              <LoadingBlock label="Carregando o questionário…" />
            ) : form ? (
              <>
                {aviso ? (
                  <Notice tone={aviso.tom} onClose={() => setAviso(null)}>
                    {aviso.texto}
                  </Notice>
                ) : null}

                {validacaoAtiva && (validacaoAtiva.erros.length > 0 || validacaoAtiva.avisos.length > 0) ? (
                  <Panel label="Validação" title="Antes de publicar">
                    <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px]" data-testid="construtor.validacao">
                      {validacaoAtiva.erros.map((e, i) => (
                        <li key={`e${i}`} className="text-danger">
                          {e.mensagem}
                        </li>
                      ))}
                      {validacaoAtiva.avisos.map((a, i) => (
                        <li key={`a${i}`} className="text-warning">
                          {a.mensagem}
                        </li>
                      ))}
                    </ul>
                  </Panel>
                ) : null}

                <Panel label="Configuração" title="Configuração">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                    <CampoFormulario rotulo="Título" erro={erroTitulo} className="md:col-span-6">
                      <input
                        className={campo}
                        disabled={ro}
                        value={form.titulo}
                        maxLength={200}
                        aria-invalid={erroTitulo ? true : undefined}
                        onChange={(e) => mudar({ titulo: e.target.value })}
                        data-testid="construtor.titulo"
                      />
                    </CampoFormulario>
                    <CampoFormulario rotulo="Descrição no app" opcional className="md:col-span-6">
                      <input
                        className={campo}
                        disabled={ro}
                        value={form.descricao}
                        maxLength={1000}
                        onChange={(e) => mudar({ descricao: e.target.value })}
                      />
                    </CampoFormulario>
                    <CampoFormulario rotulo="Modo" className="md:col-span-3">
                      <select
                        className={campo}
                        disabled={ro}
                        value={form.modo}
                        onChange={(e) => mudar({ modo: e.target.value as FormRascunho['modo'] })}
                        data-testid="construtor.modo"
                      >
                        <option value="avulsa">Avulsa (aba Pesquisas)</option>
                        <option value="checkout_obrigatoria">Obrigatória no checkout da visita</option>
                      </select>
                    </CampoFormulario>
                    <CampoFormulario rotulo="Frequência" className="md:col-span-3">
                      <select
                        className={campo}
                        disabled={ro}
                        value={form.frequencia}
                        onChange={(e) => mudar({ frequencia: e.target.value as FormRascunho['frequencia'] })}
                      >
                        {FREQUENCIAS.map((f) => (
                          <option key={f} value={f}>
                            {ROTULO_FREQUENCIA[f]}
                          </option>
                        ))}
                      </select>
                    </CampoFormulario>
                    <CampoFormulario rotulo="Vale a partir de" erro={erroInicio} className="md:col-span-3">
                      <input
                        className={campo}
                        disabled={ro}
                        type="date"
                        value={form.inicio}
                        aria-invalid={erroInicio ? true : undefined}
                        onChange={(e) => mudar({ inicio: e.target.value })}
                        data-testid="construtor.inicio"
                      />
                    </CampoFormulario>
                    <CampoFormulario rotulo="Vale até" opcional className="md:col-span-3">
                      <input
                        className={campo}
                        disabled={ro}
                        type="date"
                        value={form.fim}
                        min={form.inicio}
                        onChange={(e) => mudar({ fim: e.target.value })}
                        data-testid="construtor.fim"
                      />
                    </CampoFormulario>
                  </div>
                </Panel>

                <Panel label="Público" title="Público-alvo">
                  <div className="flex flex-col gap-3">
                    <fieldset className="flex flex-wrap gap-4" disabled={ro}>
                      <legend className="mb-1 text-[12px] font-semibold text-ink-2">Perfis (nenhum marcado: todos)</legend>
                      {PERFIS_QUE_RESPONDEM.map((p) => (
                        <label key={p} className="flex items-center gap-2 text-[15px]">
                          <input
                            type="checkbox"
                            checked={form.perfis.includes(p)}
                            onChange={(e) =>
                              mudar({ perfis: e.target.checked ? [...form.perfis, p] : form.perfis.filter((x) => x !== p) })
                            }
                          />
                          {ROTULO_PERFIL[p]}
                        </label>
                      ))}
                    </fieldset>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                      <CampoFormulario rotulo="Segmentos" opcional className="md:col-span-4">
                        <input
                          className={campo}
                          disabled={ro}
                          value={form.segmentos}
                          placeholder="Separados por vírgula"
                          onChange={(e) => mudar({ segmentos: e.target.value })}
                        />
                      </CampoFormulario>
                      <CampoFormulario rotulo="Regiões" opcional className="md:col-span-4">
                        <input
                          className={campo}
                          disabled={ro}
                          value={form.regioes}
                          placeholder="Separadas por vírgula"
                          onChange={(e) => mudar({ regioes: e.target.value })}
                        />
                      </CampoFormulario>
                      <CampoFormulario rotulo="Canais do cliente" opcional className="md:col-span-4">
                        <input
                          className={campo}
                          disabled={ro}
                          value={form.canais}
                          onChange={(e) => mudar({ canais: e.target.value })}
                          placeholder="Ex.: Tradicional, Auto Serviço"
                          data-testid="construtor.canais"
                        />
                      </CampoFormulario>
                      <CampoFormulario rotulo="Equipes" opcional className="md:col-span-6">
                        <SeletorPublico tipo="equipes" desabilitado={ro} valor={form.equipes} onChange={(t) => mudar({ equipes: t })} />
                      </CampoFormulario>
                      <CampoFormulario rotulo="Clientes específicos" opcional className="md:col-span-6">
                        <SeletorPublico tipo="clientes" desabilitado={ro} valor={form.clientes} onChange={(t) => mudar({ clientes: t })} />
                      </CampoFormulario>
                    </div>
                  </div>
                </Panel>

                <Panel label="Perguntas" title={rotuloComContagem('Perguntas', form.perguntas.length)}>
                  <div className="flex flex-col gap-3">
                    {form.perguntas.length === 0 ? <EstadoVazio titulo="Nenhuma pergunta ainda." testId="construtor.sem-perguntas" /> : null}
                    {form.perguntas.map((p, i) => (
                      <EditorPergunta
                        key={p.id}
                        pergunta={p}
                        indice={i}
                        perguntas={form.perguntas}
                        regras={form.regras}
                        somenteLeitura={ro}
                        problemas={problemasPorPergunta.get(p.id) ?? []}
                        novoId={novoId}
                        onChange={(nova, regras) =>
                          mudar({
                            perguntas: form.perguntas.map((x) => (x.id === p.id ? nova : x)),
                            ...(regras ? { regras } : {}),
                          })
                        }
                        onRegras={(regras) => mudar({ regras })}
                        onMover={(delta) => mudar({ perguntas: moverPergunta(form.perguntas, p.id, delta) })}
                        onRemover={() => mudar(removerPergunta(form.perguntas, form.regras, p.id))}
                      />
                    ))}
                    {!ro ? (
                      <div className="flex flex-wrap items-center gap-2" data-testid="construtor.adicionar">
                        <span className="text-[13px] font-semibold text-ink-2">Adicionar:</span>
                        {TIPOS_PERGUNTA.map((t) => (
                          <Button key={t} size="sm" onClick={() => adicionar(t)} data-testid={`construtor.adicionar-${t}`}>
                            {ROTULO_TIPO[t]}
                          </Button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </Panel>

                {versoes.length > 0 ? (
                  <Panel label="Versões" title="Histórico de versões">
                    <ul className="flex flex-col gap-1 text-[13px]">
                      {[...versoes].reverse().map((v) => (
                        <li key={v.id}>
                          Versão {v.numero} · {v.status === 'publicada' ? `publicada em ${formatDateTime(v.publicada_em, fuso)}` : 'rascunho'} ·{' '}
                          {v.perguntas.length} pergunta(s)
                          {vigente?.id === v.id ? ' · vigente' : ''}
                        </li>
                      ))}
                    </ul>
                  </Panel>
                ) : null}
              </>
            ) : null}
          </div>
        </div>

        {/* Barra única fixa no rodapé (Regra F12): ação principal à esquerda, secundárias/Cancelar ao lado, destrutivo à direita. */}
        <div
          data-rodape
          data-testid="construtor.barra"
          className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-line bg-surface px-6 py-3.5 max-[641px]:px-4 max-[641px]:pt-3 max-[641px]:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <div data-botoes-rodape className="flex flex-1 flex-wrap items-center gap-2 max-[641px]:w-full max-[641px]:flex-col max-[641px]:items-stretch">
            {form && podePublicar && editavel && !arquivado ? (
              <Button
                variant="primary"
                data-salvar
                onClick={() => void publicar()}
                disabled={ocupado}
                data-testid="construtor.publicar"
                className="min-w-[112px] max-[641px]:h-11 max-[641px]:w-full"
              >
                {acoes.publicar.isPending ? 'Publicando…' : 'Publicar'}
              </Button>
            ) : null}

            {form && podeEditar && !editavel && !arquivado && idSalvo ? (
              <Button
                variant="primary"
                onClick={() => void abrirEdicao()}
                disabled={ocupado}
                data-testid="construtor.editar"
                className="min-w-[112px] max-[641px]:h-11 max-[641px]:w-full"
              >
                Editar
              </Button>
            ) : null}

            {form && editavel ? (
              <Button
                variant={podePublicar ? 'secondary' : 'primary'}
                data-salvar
                onClick={() => void salvarRascunho()}
                disabled={ocupado}
                data-testid="construtor.salvar"
                className="min-w-[112px] max-[641px]:h-11 max-[641px]:w-full"
              >
                {acoes.criarESalvar.isPending || acoes.salvar.isPending ? TEXTOS_JANELA.salvando : 'Salvar rascunho'}
              </Button>
            ) : null}

            {podeResultados && vigente && idSalvo ? (
              <a
                href={`/pesquisa-resultados?id=${idSalvo}`}
                className={cx(classesDoBotao('secondary'), 'max-[641px]:h-11 max-[641px]:w-full')}
                data-testid="construtor.resultados"
              >
                Resultados
              </a>
            ) : null}

            <Button
              data-salvar="false"
              onClick={pedirFechar}
              disabled={ocupado}
              data-testid="construtor.cancelar"
              className="min-w-[112px] max-[641px]:h-11 max-[641px]:w-full"
            >
              {ro ? TEXTOS_JANELA.fechar : TEXTOS_JANELA.cancelar}
            </Button>

            {podeArquivar && !arquivado && idSalvo ? (
              <Button
                variant="danger"
                data-salvar="false"
                onClick={() => setConfirmaInativar(true)}
                disabled={ocupado}
                data-testid="construtor.inativar"
                className="min-w-[112px] min-[641px]:ml-auto max-[641px]:h-11 max-[641px]:w-full"
              >
                Inativar
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <ConfirmarPerigo
        open={confirmaDescarte}
        titulo={TEXTOS_JANELA.descartarTitulo}
        rotulo={TEXTOS_JANELA.descartar}
        aoConfirmar={() => {
          setConfirmaDescarte(false);
          onClose();
        }}
        onClose={() => setConfirmaDescarte(false)}
        testIds={{ confirmar: 'construtor.janela.descartar', cancelar: 'construtor.janela.continuar' }}
      />

      <ConfirmarExclusao
        open={confirmaInativar}
        acao="Inativar"
        objeto="o questionário"
        nome={form?.titulo ?? ''}
        aoConfirmar={() => void inativar()}
        onClose={() => setConfirmaInativar(false)}
        executando={acoes.arquivar.isPending}
        testId="construtor.confirmar-inativar"
      />
    </div>
  );
}
