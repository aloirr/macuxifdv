'use client';

import { ordenarPorRotulo } from '@macuxi/comum/ordem';
import { usePode } from '@macuxi/platform-sdk/react';
import { errorMessage } from '@macuxi/platform-sdk/web';
import { Button, CampoFormulario, CLASSE_CAMPO, CLASSE_CAMPO_BASE, cx, ErrorBlock, IconPlus, IconTrash, JanelaCadastro, LoadingBlock, Notice, PainelAba, Panel, textoDeSalvo, useToast } from '@macuxi/ui/web';
import { useEffect, useMemo, useState } from 'react';
import type { BkoTrilhaDetalhe } from '../../contracts';
import { duplicarTrilha } from '../lib/duplicar';
import {
  adicionarQuestao,
  alterarLicao,
  alterarModulo,
  alterarQuestao,
  alternarQuiz,
  deTrilha,
  editavel,
  errosDoFormulario,
  type ErrosDoFormulario,
  marcarCorreta,
  mover,
  novaAlternativa,
  novaLicao,
  novaTrilha,
  novoModulo,
  paraEdicao,
  PERFIS_DO_PUBLICO,
  remover,
  removerQuestao,
  TIPOS_DE_LICAO,
  type EditorTrilha,
  type LicaoForm,
} from '../lib/editor';
import { useSalvarTrilha, useTrilhaBko } from '../lib/queries';
import { ROTULO_STATUS } from '../lib/csv';

const gerarId = (): string => crypto.randomUUID();
const AREA_TEXTO = cx(CLASSE_CAMPO_BASE, 'w-full px-3 py-2 aria-[invalid=true]:border-danger');
const SEM_ERROS: ErrosDoFormulario = { campos: {}, outros: [] };
const ID_BASE_ABAS = 'trilha-janela';

type AbaDaJanela = 'dados' | 'conteudo';

/** Onde a janela abre: trilha nova, a trilha existente (rascunho edita; publicada e inativa só leitura) ou a cópia dela (F5). */
export type AlvoDaJanela = { tipo: 'novo' } | { tipo: 'editar'; id: string } | { tipo: 'duplicar'; id: string };

/** A aba onde está o primeiro erro: o conteúdo (módulos e lições) tem caminho "modulos..."; o resto é dos dados. */
const abaDoErro = (e: ErrosDoFormulario): AbaDaJanela => {
  const chaves = Object.keys(e.campos);
  if (chaves.some((k) => !k.startsWith('modulos.'))) return 'dados';
  return chaves.length > 0 || e.outros.length > 0 ? 'conteudo' : 'dados';
};

/**
 * Janela grande de trilha do BKO (T-0213; RF-TRE-01; ação `trilha.editar`, analista e admin), com as abas "Dados e público" e
 * "Conteúdo" (módulos e lições; o corpo rola). Trilha nova (e a cópia, F5) ganha o UUID no navegador e é criada com POST
 * (idempotente); a existente salva com PUT. Só rascunho é editável: publicada e inativa abrem só para leitura (a API também
 * recusa: TRILHA_NAO_EDITAVEL). O que ainda impede publicar vem da API (`problemas_para_publicar`); publicar e inativar ficam na
 * lista (auditados, RN-AUD-01). Salvo, a janela fecha e a lista mostra o aviso.
 */
export function TrilhaJanela({ alvo, onClose }: { alvo: AlvoDaJanela; onClose: () => void }) {
  const idDoDetalhe = alvo.tipo === 'novo' ? null : alvo.id;
  const detalhe = useTrilhaBko(idDoDetalhe);
  const salvar = useSalvarTrilha();
  const toast = useToast();
  const [estado, setEstado] = useState<EditorTrilha | null>(() => (alvo.tipo === 'novo' ? novaTrilha(gerarId) : null));
  const [inicial, setInicial] = useState<EditorTrilha | null>(estado);
  const [base, setBase] = useState<BkoTrilhaDetalhe | null>(null);
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const [aba, setAba] = useState<AbaDaJanela>('dados');
  const podeEditar = usePode('trilha.editar');

  // carrega o que veio da API; na edição recarrega se mudou lá e a pessoa ainda não mexeu; a cópia nasce uma vez só (ids novos)
  useEffect(() => {
    const d = detalhe.data;
    if (!d) return;
    if (alvo.tipo === 'duplicar') {
      if (estado) return;
      const copia = duplicarTrilha(deTrilha(d), gerarId);
      setEstado(copia);
      setInicial(copia);
      return;
    }
    if (base && base.id === d.id && base.updated_at === d.updated_at && base.status === d.status) return;
    if (estado && inicial && JSON.stringify(paraEdicao(estado)) !== JSON.stringify(paraEdicao(inicial))) return;
    setBase(d);
    setEstado(deTrilha(d));
    setInicial(deTrilha(d));
  }, [detalhe.data, alvo.tipo, base, estado, inicial]);

  const somenteLeitura = !podeEditar || !editavel(base?.status);
  const alterado = useMemo(() => !!estado && !!inicial && JSON.stringify(paraEdicao(estado)) !== JSON.stringify(paraEdicao(inicial)), [estado, inicial]);
  const titulo = alvo.tipo === 'novo' || alvo.tipo === 'duplicar' ? 'Nova trilha' : somenteLeitura ? 'Trilha' : 'Editar trilha';
  const subtitulo = base && base.status !== 'rascunho' ? (ROTULO_STATUS[base.status] ?? base.status) : undefined;

  // erros embaixo dos campos só depois da 1ª tentativa de salvar; recalculados a cada mudança (somem ao corrigir)
  const erros = estado && tentouSalvar ? errosDoFormulario(estado) : SEM_ERROS;
  const mudar = (fn: (e: EditorTrilha) => EditorTrilha) => setEstado((e) => (e ? fn(e) : e));

  const aoSalvar = () => {
    if (!estado) return;
    setTentouSalvar(true);
    const e = errosDoFormulario(estado);
    if (Object.keys(e.campos).length > 0 || e.outros.length > 0) {
      setAba(abaDoErro(e));
      return;
    }
    salvar.mutate(
      { corpo: paraEdicao(estado), nova: !base },
      {
        onSuccess: () => {
          toast('success', textoDeSalvo('Trilha', 'f'));
          onClose();
        },
      },
    );
  };

  const problemasApi = base?.status === 'rascunho' ? base.problemas_para_publicar : [];
  return (
    <JanelaCadastro<AbaDaJanela>
      open
      tamanho="grande"
      titulo={titulo}
      subtitulo={subtitulo}
      testId="treinamento.janela"
      abas={{
        itens: [
          { id: 'dados', rotulo: 'Dados e público', testid: 'treinamento.aba-dados' },
          { id: 'conteudo', rotulo: 'Conteúdo', testid: 'treinamento.aba-conteudo' },
        ],
        valor: aba,
        onChange: setAba,
        rotulo: 'Partes do cadastro da trilha',
        idBase: ID_BASE_ABAS,
      }}
      aoSalvar={aoSalvar}
      onClose={onClose}
      alterado={alterado}
      salvando={salvar.isPending}
      salvarDesligado={!estado || (!!base && !alterado)}
      somenteLeitura={somenteLeitura}
    >
      <div className="flex flex-col gap-4" data-testid="treinamento.editor">
        {idDoDetalhe && detalhe.isError && <ErrorBlock message={errorMessage(detalhe.error)} onRetry={() => void detalhe.refetch()} />}
        {!estado && !detalhe.isError && <LoadingBlock label="Carregando a trilha…" />}
        {salvar.error && <Notice tone="danger">{errorMessage(salvar.error)}</Notice>}
        {erros.outros.length > 0 && (
          <Notice tone="warning">
            Corrija antes de salvar:
            <ul className="mt-1 list-disc pl-5">
              {erros.outros.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Notice>
        )}
        {problemasApi.length > 0 && (
          <Notice tone="warning">
            Para publicar, falta:
            <ul className="mt-1 list-disc pl-5" data-testid="treinamento.problemas-publicar">
              {problemasApi.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Notice>
        )}
        {estado && (
          <fieldset disabled={somenteLeitura} className="m-0 min-w-0 border-0 p-0">
            <PainelAba idBase={ID_BASE_ABAS} id="dados" ativo={aba === 'dados'}>
              <DadosEPublico estado={estado} erros={erros.campos} mudar={mudar} />
            </PainelAba>
            <PainelAba idBase={ID_BASE_ABAS} id="conteudo" ativo={aba === 'conteudo'}>
              <Conteudo estado={estado} erros={erros.campos} mudar={mudar} somenteLeitura={somenteLeitura} />
            </PainelAba>
          </fieldset>
        )}
      </div>
    </JanelaCadastro>
  );
}

type Mudar = (fn: (e: EditorTrilha) => EditorTrilha) => void;

/** Aba "Dados e público": título, descrição, prazo, obrigatória, sequencial e perfis (sem perfil, vale para toda a empresa). */
function DadosEPublico({ estado, erros, mudar }: { estado: EditorTrilha; erros: Readonly<Record<string, string>>; mudar: Mudar }) {
  return (
    <div className="grid grid-cols-1 gap-x-5 gap-y-3 md:grid-cols-2">
      <CampoFormulario rotulo="Título" erro={erros['titulo']} className="md:col-span-2">
        <input className={CLASSE_CAMPO} aria-invalid={!!erros['titulo']} value={estado.titulo} maxLength={200} onChange={(e) => mudar((x) => ({ ...x, titulo: e.target.value }))} data-testid="treinamento.titulo" />
      </CampoFormulario>
      <CampoFormulario rotulo="Descrição" opcional erro={erros['descricao']}>
        <textarea className={AREA_TEXTO} aria-invalid={!!erros['descricao']} rows={3} maxLength={2000} value={estado.descricao} onChange={(e) => mudar((x) => ({ ...x, descricao: e.target.value }))} />
      </CampoFormulario>
      <CampoFormulario rotulo="Prazo para concluir" opcional erro={erros['prazo']}>
        <input type="date" className={CLASSE_CAMPO} aria-invalid={!!erros['prazo']} value={estado.prazo} onChange={(e) => mudar((x) => ({ ...x, prazo: e.target.value }))} />
      </CampoFormulario>
      <div className="flex flex-col gap-1 text-[15px]">
        <label className="flex min-h-[44px] items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={estado.obrigatoria} onChange={(e) => mudar((x) => ({ ...x, obrigatoria: e.target.checked }))} data-testid="treinamento.obrigatoria" />
          Obrigatória
        </label>
        <label className="flex min-h-[44px] items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={estado.sequencial} onChange={(e) => mudar((x) => ({ ...x, sequencial: e.target.checked }))} data-testid="treinamento.sequencial" />
          Sequencial (cada lição libera a próxima)
        </label>
      </div>
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="mb-1 p-0 text-[13px] font-semibold text-ink">
          Perfis <span className="font-normal text-ink-2">(sem perfil marcado, vale para toda a empresa)</span>
        </legend>
        <div className="flex flex-wrap gap-x-4 text-[15px]">
          {PERFIS_DO_PUBLICO.map((p) => (
            <label key={p.id} className="flex min-h-[44px] items-center gap-2">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={estado.perfis.includes(p.id)}
                onChange={(e) => mudar((x) => ({ ...x, perfis: e.target.checked ? [...x.perfis, p.id] : x.perfis.filter((v) => v !== p.id) }))}
                data-testid={`treinamento.perfil-${p.id}`}
              />
              {p.rotulo}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

/** Aba "Conteúdo": os módulos com as lições (e o quiz de cada uma); a ordem é a da tela. */
function Conteudo({ estado, erros, mudar, somenteLeitura }: { estado: EditorTrilha; erros: Readonly<Record<string, string>>; mudar: Mudar; somenteLeitura: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      {estado.modulos.map((m, mi) => (
        <Panel
          key={m.id}
          label={`Módulo ${mi + 1}`}
          title={`Módulo ${mi + 1}`}
          aside={
            somenteLeitura ? null : (
              <div className="flex gap-1">
                <Button size="sm" onClick={() => mudar((x) => ({ ...x, modulos: mover(x.modulos, mi, -1) }))} disabled={mi === 0} aria-label={`Subir módulo ${mi + 1}`}>
                  ↑
                </Button>
                <Button size="sm" onClick={() => mudar((x) => ({ ...x, modulos: mover(x.modulos, mi, 1) }))} disabled={mi === estado.modulos.length - 1} aria-label={`Descer módulo ${mi + 1}`}>
                  ↓
                </Button>
                <Button size="sm" onClick={() => mudar((x) => ({ ...x, modulos: remover(x.modulos, mi) }))} aria-label={`Remover módulo ${mi + 1}`}>
                  <IconTrash size={14} />
                </Button>
              </div>
            )
          }>
          <CampoFormulario rotulo="Título do módulo" erro={erros[`modulos.${mi}.titulo`]}>
            <input className={CLASSE_CAMPO} aria-invalid={!!erros[`modulos.${mi}.titulo`]} value={m.titulo} maxLength={200} onChange={(e) => mudar((x) => alterarModulo(x, mi, (mm) => ({ ...mm, titulo: e.target.value })))} data-testid={`treinamento.modulo-${mi}-titulo`} />
          </CampoFormulario>
          <div className="mt-3 flex flex-col gap-3">
            {m.licoes.map((l, li) => (
              <EditorLicao key={l.id} licao={l} mi={mi} li={li} total={m.licoes.length} somenteLeitura={somenteLeitura} mudar={mudar} erros={erros} />
            ))}
          </div>
          {!somenteLeitura && (
            <Button size="sm" className="mt-3" onClick={() => mudar((x) => alterarModulo(x, mi, (mm) => ({ ...mm, licoes: [...mm.licoes, novaLicao(gerarId)] })))} data-testid={`treinamento.modulo-${mi}-nova-licao`}>
              <IconPlus size={14} /> Lição
            </Button>
          )}
        </Panel>
      ))}
      {!somenteLeitura && (
        <Button onClick={() => mudar((x) => ({ ...x, modulos: [...x.modulos, novoModulo(gerarId)] }))} data-testid="treinamento.novo-modulo" className="self-start">
          <IconPlus size={15} /> Módulo
        </Button>
      )}
    </div>
  );
}

function EditorLicao({
  licao: l,
  mi,
  li,
  total,
  somenteLeitura,
  mudar,
  erros,
}: {
  licao: LicaoForm;
  mi: number;
  li: number;
  total: number;
  somenteLeitura: boolean;
  mudar: (fn: (e: EditorTrilha) => EditorTrilha) => void;
  erros: Readonly<Record<string, string>>;
}) {
  const caminho = `modulos.${mi}.licoes.${li}`;
  const alterar = (fn: (x: LicaoForm) => LicaoForm) => mudar((e) => alterarLicao(e, mi, li, fn));
  const prefixo = `treinamento.licao-${mi}-${li}`;
  return (
    <div className="rounded-xl border border-line p-3" data-testid={prefixo}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-ink-2">Lição {li + 1}</span>
        {!somenteLeitura && (
          <div className="flex gap-1">
            <Button size="sm" onClick={() => mudar((e) => alterarModulo(e, mi, (m) => ({ ...m, licoes: mover(m.licoes, li, -1) })))} disabled={li === 0} aria-label={`Subir lição ${li + 1}`}>
              ↑
            </Button>
            <Button size="sm" onClick={() => mudar((e) => alterarModulo(e, mi, (m) => ({ ...m, licoes: mover(m.licoes, li, 1) })))} disabled={li === total - 1} aria-label={`Descer lição ${li + 1}`}>
              ↓
            </Button>
            <Button size="sm" onClick={() => mudar((e) => alterarModulo(e, mi, (m) => ({ ...m, licoes: remover(m.licoes, li) })))} aria-label={`Remover lição ${li + 1}`}>
              <IconTrash size={14} />
            </Button>
          </div>
        )}
      </div>
      <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-[1fr_160px_160px]">
        <CampoFormulario rotulo="Título" erro={erros[`${caminho}.titulo`]}>
          <input className={CLASSE_CAMPO} aria-invalid={!!erros[`${caminho}.titulo`]} value={l.titulo} maxLength={200} onChange={(e) => alterar((x) => ({ ...x, titulo: e.target.value }))} data-testid={`${prefixo}-titulo`} />
        </CampoFormulario>
        <CampoFormulario rotulo="Tipo">
          <select className={CLASSE_CAMPO} value={l.tipo} onChange={(e) => alterar((x) => ({ ...x, tipo: e.target.value as LicaoForm['tipo'] }))}>
            {ordenarPorRotulo(TIPOS_DE_LICAO, (t) => t.rotulo).map((t) => (
              <option key={t.id} value={t.id}>
                {t.rotulo}
              </option>
            ))}
          </select>
        </CampoFormulario>
        <CampoFormulario rotulo="Duração (min)" opcional erro={erros[`${caminho}.duracao_estimada_seg`]}>
          <input className={CLASSE_CAMPO} aria-invalid={!!erros[`${caminho}.duracao_estimada_seg`]} inputMode="decimal" value={l.duracao_min} onChange={(e) => alterar((x) => ({ ...x, duracao_min: e.target.value }))} />
        </CampoFormulario>
      </div>
      {l.tipo !== 'texto' && (
        <CampoFormulario rotulo={l.tipo === 'video' ? 'Endereço do vídeo curto' : l.tipo === 'pdf' ? 'Endereço do PDF' : 'Endereço do link'} erro={erros[`${caminho}.midia_url`]} className="mt-3">
          <input className={CLASSE_CAMPO} aria-invalid={!!erros[`${caminho}.midia_url`]} type="url" placeholder="https://" value={l.midia_url} onChange={(e) => alterar((x) => ({ ...x, midia_url: e.target.value }))} />
        </CampoFormulario>
      )}
      <CampoFormulario rotulo={l.tipo === 'texto' ? 'Texto da lição' : 'Resumo'} opcional={l.tipo !== 'texto'} erro={erros[`${caminho}.texto`]} className="mt-3">
        <textarea className={AREA_TEXTO} aria-invalid={!!erros[`${caminho}.texto`]} rows={l.tipo === 'texto' ? 5 : 2} value={l.texto} onChange={(e) => alterar((x) => ({ ...x, texto: e.target.value }))} data-testid={`${prefixo}-texto`} />
      </CampoFormulario>
      <label className="mt-2 flex min-h-[44px] items-center gap-2 text-[15px]">
        <input type="checkbox" className="h-5 w-5" checked={l.quiz !== null} onChange={() => mudar((e) => alternarQuiz(e, mi, li, gerarId))} data-testid={`${prefixo}-quiz`} />
        Quiz no fim da lição
      </label>
      {l.quiz && (
        <div className="mt-2 flex flex-col gap-3 border-l-2 border-accent-soft pl-3">
          {l.quiz.questoes.map((q, qi) => (
            <div key={q.id} className="flex flex-col gap-2">
              <div className="flex items-end gap-2">
                <CampoFormulario rotulo={`Questão ${qi + 1}`} erro={erros[`${caminho}.quiz.questoes.${qi}.enunciado`]} className="flex-1">
                  <input className={CLASSE_CAMPO} aria-invalid={!!erros[`${caminho}.quiz.questoes.${qi}.enunciado`]} value={q.enunciado} maxLength={1000} onChange={(e) => mudar((x) => alterarQuestao(x, mi, li, qi, (qq) => ({ ...qq, enunciado: e.target.value })))} />
                </CampoFormulario>
                {!somenteLeitura && (
                  <Button size="sm" onClick={() => mudar((x) => removerQuestao(x, mi, li, qi))} aria-label={`Remover questão ${qi + 1}`}>
                    <IconTrash size={14} />
                  </Button>
                )}
              </div>
              {q.alternativas.map((a, ai) => (
                <div key={a.id} className="flex items-center gap-2 pl-3">
                  <label className="flex min-h-[44px] items-center gap-1 text-[12px] font-semibold text-ink-2" title="Marque as corretas (pode mais de uma)">
                    <input type="checkbox" className="h-5 w-5" checked={a.correta} onChange={() => mudar((x) => marcarCorreta(x, mi, li, qi, ai))} aria-label={`Alternativa ${ai + 1} correta`} />
                    correta
                  </label>
                  <input
                    className={CLASSE_CAMPO}
                    aria-invalid={!!erros[`${caminho}.quiz.questoes.${qi}.alternativas.${ai}.texto`]}
                    title={erros[`${caminho}.quiz.questoes.${qi}.alternativas.${ai}.texto`]}
                    value={a.texto}
                    maxLength={500}
                    placeholder={`Alternativa ${ai + 1}`}
                    onChange={(e) => mudar((x) => alterarQuestao(x, mi, li, qi, (qq) => ({ ...qq, alternativas: qq.alternativas.map((aa, k) => (k === ai ? { ...aa, texto: e.target.value } : aa)) })))}
                  />
                  {!somenteLeitura && (
                    <Button size="sm" onClick={() => mudar((x) => alterarQuestao(x, mi, li, qi, (qq) => ({ ...qq, alternativas: remover(qq.alternativas, ai) })))} aria-label={`Remover alternativa ${ai + 1}`}>
                      <IconTrash size={14} />
                    </Button>
                  )}
                </div>
              ))}
              {!somenteLeitura && (
                <Button size="sm" variant="link" className="self-start pl-3" onClick={() => mudar((x) => alterarQuestao(x, mi, li, qi, (qq) => ({ ...qq, alternativas: [...qq.alternativas, novaAlternativa(gerarId)] })))}>
                  + alternativa
                </Button>
              )}
            </div>
          ))}
          {!somenteLeitura && (
            <Button size="sm" className="self-start" onClick={() => mudar((x) => adicionarQuestao(x, mi, li, gerarId))}>
              <IconPlus size={14} /> Questão
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
