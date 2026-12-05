'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage } from '@macuxi/platform-sdk/web';
import {
  Badge,
  Button,
  CampoBusca,
  colunasDaListaCadastro,
  ConfirmarExclusao,
  ErrorBlock,
  EstadoVazio,
  FilterBar,
  JanelaCadastro,
  LoadingBlock,
  ordemInicialDaListaCadastro,
  Panel,
  RodapeCadastro,
  SelectField,
  TabelaDados,
  TextField,
  textoDeSalvo,
  tituloDoVazio,
  useToast,
  type AcaoDoMenu,
  type ColunaDaTabela,
} from '@macuxi/ui/web';
import { TIPOS_MAPEAMENTO, type Mapeamento, type MapeamentoItem, type TipoMapeamento } from '../../contracts';
import { ROTULO_TIPO_MAPEAMENTO, mostrarFiltrosDePara, podeExecutar } from '../lib/apresentacao';
import { alteradoDePara, avisoDeParaSalvo, filtrarMapeamentos, itemParaRascunho, parAtivoDoMacuxi, rascunhoDeDuplicar, rascunhoNovo, type RotaDePara } from '../lib/de-para-rota';
import { useApagarMapeamento, useCodigosMacuxi, useGravarMapeamento, useMapeamentos, useSessaoDoBko } from '../lib/queries';
import { useRotaDePara } from '../lib/use-rota-de-para';

const campo = 'h-[34px] max-sm:min-h-[44px] w-full rounded-md border border-field bg-surface px-3 text-[13px] text-ink';

/** ` · nome` depois do código (vazio sem nome): a mesma montagem no texto e na célula. */
const sufixoNome = (nome: string | null | undefined) => (nome ? ` · ${nome}` : '');
/** `código · nome` (o nome só quando existe). */
const rotuloMacuxi = (codigo: string, nome: string | null | undefined) => `${codigo}${sufixoNome(nome)}`;
/** O mesmo rótulo na tela, com o código em mono. */
const CodigoENome = ({ codigo, nome }: { codigo: string; nome: string | null | undefined }) => (
  <>
    <span className="font-mono tabular-nums">{codigo}</span>
    {sufixoNome(nome)}
  </>
);

/**
 * De-para de códigos em Parâmetros > Integração (T-0173, T-0213; RN-INT-08): lista com Entidade e Buscar; "Editar" e "Ações ▾"
 * (Duplicar, Inativar ou Reativar, Excluir) em cada linha; "+ Novo" no rodapé fixo; formulário na janela média, sobre a lista
 * (`?editar=<id>`, `?novo=1`, `?novo=1&de=<id>`). Alertas só com pedido retido (RN-VEN-42: nenhum aviso fora de "Alertas"). O código
 * do Macuxi vem da lista da entidade. Editar é de `mapeamento.editar` (admin ou analista); a API revalida.
 */
export function DeParaPage() {
  const sessao = useSessaoDoBko();
  const toast = useToast();
  const q = useMapeamentos();
  const gravar = useGravarMapeamento();
  const apagar = useApagarMapeamento();
  const { rota, abrir, fechar } = useRotaDePara();
  const [entidade, setEntidade] = useState('');
  const [busca, setBusca] = useState('');
  const [excluindo, setExcluindo] = useState<MapeamentoItem | null>(null);
  const pode = podeExecutar('mapeamento.editar', sessao.perfil);
  const todos = q.data?.itens ?? [];
  const retidos = q.data?.condicoes_sem_correspondente ?? [];
  const itens = useMemo(() => filtrarMapeamentos(todos, entidade, busca), [todos, entidade, busca]);
  const nomes = useCodigosMacuxi('condicao_pagamento', true);
  const nomeMacuxi = (m: MapeamentoItem) => (m.tipo === 'condicao_pagamento' ? nomes.data?.itens.find((i) => i.codigo === m.codigo_macuxi)?.nome : null) ?? m.descricao;

  // `?editar=` ou `?de=` de um de-para que não existe (mais): volta para a lista.
  const alvoNaRota = rota.modo === 'editar' ? rota.id : rota.de;
  const alvo = alvoNaRota ? todos.find((m) => m.id === alvoNaRota) : undefined;
  useEffect(() => {
    if (q.data && alvoNaRota && !alvo) fechar();
  }, [q.data, alvoNaRota, alvo, fechar]);

  const colunas: ReadonlyArray<ColunaDaTabela<MapeamentoItem>> = [
    {
      id: 'macuxi',
      titulo: 'No Macuxi',
      celula: (m) => <CodigoENome codigo={m.codigo_macuxi} nome={nomeMacuxi(m)} />,
      texto: (m) => rotuloMacuxi(m.codigo_macuxi, nomeMacuxi(m)),
    },
    { id: 'entidade', titulo: 'Entidade', celula: (m) => ROTULO_TIPO_MAPEAMENTO[m.tipo], texto: (m) => ROTULO_TIPO_MAPEAMENTO[m.tipo] },
    { id: 'erp', titulo: 'No ERP', naoQuebra: true, celula: (m) => <span className="font-mono tabular-nums">{m.codigo_erp}</span>, texto: (m) => m.codigo_erp },
    { id: 'situacao', titulo: 'Situação', celula: (m) => (m.ativo ? null : <Badge tone="neutral">Inativo</Badge>) },
  ];

  const alterarSituacao = (m: MapeamentoItem) =>
    gravar.mutate(
      { tipo: m.tipo, codigo_erp: m.codigo_erp, codigo_macuxi: m.codigo_macuxi, descricao: m.descricao, ativo: !m.ativo },
      { onSuccess: () => toast('success', m.ativo ? 'De-para inativado' : 'De-para reativado'), onError: (e) => toast('danger', errorMessage(e)) },
    );

  const editar = (m: MapeamentoItem): AcaoDoMenu => ({ id: 'editar', rotulo: 'Editar', aoEscolher: () => abrir({ modo: 'editar', id: m.id, de: '', macuxi: '' }) });
  const extras = (m: MapeamentoItem): AcaoDoMenu[] => [
    { id: 'duplicar', rotulo: 'Duplicar', aoEscolher: () => abrir({ modo: 'novo', id: '', de: m.id, macuxi: '' }) },
    { id: 'situacao', rotulo: m.ativo ? 'Inativar' : 'Reativar', desligada: gravar.isPending, aoEscolher: () => alterarSituacao(m) },
    { id: 'excluir', rotulo: 'Excluir', perigo: true, testId: `integracao.mapeamento.apagar.${m.id}`, aoEscolher: () => setExcluindo(m) },
  ];

  if (!podeExecutar('monitor.ver', sessao.perfil)) {
    return <ErrorBlock message="Seu perfil não acessa a Integração. Peça acesso ao administrador do Macuxi." />;
  }

  if (q.isError && !q.data) {
    return <ErrorBlock message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  }

  const comFiltros = mostrarFiltrosDePara(todos.length);
  const filtrado = entidade !== '' || busca.trim() !== '';
  const colunasOrdenadas = colunasDaListaCadastro<MapeamentoItem, ColunaDaTabela<MapeamentoItem>>(colunas);
  const janelaAberta = pode && !!q.data && rota.modo !== 'lista' && (rota.modo === 'novo' ? !rota.de || !!alvo : !!alvo);

  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col gap-5" data-testid="pagina-integracao-de-para">
        {retidos.length > 0 && (
          <Panel title="Alertas">
            <ul className="m-0 flex list-none flex-col gap-2 p-0" data-testid="integracao.mapeamento.faltando">
              {retidos.map((f) => (
                <li key={f.codigo_macuxi} className="flex items-center justify-between gap-3 text-[13px]">
                  <span>
                    {f.pedidos} {f.pedidos === 1 ? 'pedido retido' : 'pedidos retidos'}: condição <span className="font-mono">{f.codigo_macuxi}</span> sem código do ERP
                  </span>
                  {pode && (
                    <Button onClick={() => abrir({ modo: 'novo', id: '', de: '', macuxi: f.codigo_macuxi })} data-testid={`integracao.mapeamento.preencher.${f.codigo_macuxi}`}>
                      Cadastrar
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        )}
        <Panel title="De-para de códigos">
          <div className="flex flex-col gap-4">
            {comFiltros && (
              <FilterBar>
                <CampoBusca rotulo="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} data-testid="integracao.mapeamento.busca" />
                <SelectField label="Entidade" value={entidade} onChange={(e) => setEntidade(e.target.value)} data-testid="integracao.mapeamento.filtro-entidade">
                  <option value="">Todas</option>
                  {TIPOS_MAPEAMENTO.map((t) => (
                    <option key={t} value={t}>
                      {ROTULO_TIPO_MAPEAMENTO[t]}
                    </option>
                  ))}
                </SelectField>
              </FilterBar>
            )}
            {q.isPending ? (
              <LoadingBlock />
            ) : (
              <TabelaDados<MapeamentoItem>
                colunas={colunasOrdenadas}
                linhas={itens}
                chave={(m) => m.id}
                rotulo="De-para de códigos"
                testId="integracao.mapeamentos"
                linhaTestId={(m) => `integracao.mapeamento.${m.id}`}
                esmaecida={(m) => !m.ativo}
                acaoPrincipal={pode ? editar : undefined}
                acoesExtras={pode ? extras : undefined}
                ordemInicial={ordemInicialDaListaCadastro(colunasOrdenadas)}
                resumo={(m) => (
                  <>
                    <span>
                      {ROTULO_TIPO_MAPEAMENTO[m.tipo]} · ERP <span className="font-mono tabular-nums">{m.codigo_erp}</span>
                    </span>
                    {!m.ativo && <Badge tone="neutral">Inativo</Badge>}
                  </>
                )}
                vazio={<EstadoVazio titulo={tituloDoVazio(filtrado, 'Nenhum de-para ainda.', 'Nenhum de-para com esses filtros.')} testId="pagina-integracao-de-para.vazio" />}
              />
            )}
          </div>
        </Panel>
        {pode && (
          <RodapeCadastro
            novo={{ aoClicar: () => abrir({ modo: 'novo', id: '', de: '', macuxi: '' }), testId: 'integracao.mapeamento.novo' }}
            testId="pagina-integracao-de-para.rodape"
          />
        )}
      </div>

      {janelaAberta && (
        <JanelaDePara
          key={`${rota.modo}|${rota.id}|${rota.de}|${rota.macuxi}`}
          rota={rota}
          alvo={alvo}
          retidos={retidos}
          existentes={todos}
          salvando={gravar.isPending}
          onClose={fechar}
          onSalvar={(v, editando) =>
            gravar.mutate(
              { ...v, ativo: editando ? v.ativo : true, descricao: v.descricao?.trim() ? v.descricao.trim() : null },
              {
                onSuccess: (r) => {
                  toast('success', r.pedidos_liberados > 0 ? avisoDeParaSalvo(r.pedidos_liberados) : textoDeSalvo('De-para', 'm'));
                  fechar();
                },
                onError: (e) => toast('danger', errorMessage(e)),
              },
            )
          }
        />
      )}

      <ConfirmarExclusao
        open={excluindo !== null}
        acao="Excluir"
        objeto="o de-para"
        nome={excluindo ? `${ROTULO_TIPO_MAPEAMENTO[excluindo.tipo]} ${excluindo.codigo_macuxi} → ${excluindo.codigo_erp}` : ''}
        executando={apagar.isPending}
        onClose={() => setExcluindo(null)}
        aoConfirmar={() =>
          excluindo &&
          apagar.mutate(excluindo.id, {
            onSuccess: () => {
              toast('success', 'De-para excluído');
              setExcluindo(null);
            },
            onError: (e) => toast('danger', errorMessage(e)),
          })
        }
        testId="integracao.mapeamento.excluir"
      />
    </>
  );
}

type RetidosDoAlerta = ReadonlyArray<{ codigo_macuxi: string; pedidos: number }>;

/** A janela média do de-para: o rascunho nasce da rota (Novo, Novo com o código do alerta, Duplicar ou Editar). */
function JanelaDePara({
  rota,
  alvo,
  retidos,
  existentes,
  salvando,
  onClose,
  onSalvar,
}: {
  rota: RotaDePara;
  alvo: MapeamentoItem | undefined;
  retidos: RetidosDoAlerta;
  existentes: readonly MapeamentoItem[];
  salvando: boolean;
  onClose: () => void;
  onSalvar: (v: Mapeamento, editando: boolean) => void;
}) {
  const editando = rota.modo === 'editar';
  const [inicial] = useState<Mapeamento>(() => (editando && alvo ? itemParaRascunho(alvo) : alvo ? rascunhoDeDuplicar(alvo) : rascunhoNovo(rota.macuxi)));
  const [v, setV] = useState<Mapeamento>(inicial);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <JanelaCadastro
      open
      titulo={editando ? 'Editar de-para' : 'Novo de-para'}
      tamanho="media"
      alterado={alteradoDePara(inicial, v)}
      salvando={salvando}
      onClose={onClose}
      aoSalvar={() => formRef.current?.requestSubmit()}
      testId="integracao.mapeamento.janela"
    >
      <FormularioDePara formRef={formRef} editando={editando} inicial={inicial} v={v} setV={setV} retidos={retidos} existentes={existentes} onEnviar={() => onSalvar(v, editando)} />
    </JanelaCadastro>
  );
}

function FormularioDePara({
  formRef,
  editando,
  inicial,
  v,
  setV,
  retidos,
  existentes,
  onEnviar,
}: {
  formRef: React.RefObject<HTMLFormElement | null>;
  editando: boolean;
  inicial: Mapeamento;
  v: Mapeamento;
  setV: (v: Mapeamento) => void;
  retidos: RetidosDoAlerta;
  existentes: readonly MapeamentoItem[];
  onEnviar: () => void;
}) {
  const [busca, setBusca] = useState('');
  const macuxiRef = useRef<HTMLInputElement>(null);
  const codigos = useCodigosMacuxi(v.tipo, true);
  const lista = (codigos.data?.itens ?? []).filter((i) => i.ativo && rotuloMacuxi(i.codigo, i.nome).toLowerCase().includes(busca.trim().toLowerCase()));
  const jaTem = (codigo: string) => parAtivoDoMacuxi(existentes, v.tipo, codigo, inicial.codigo_erp);
  const livre = codigos.data ? !codigos.data.disponivel : false;
  const escolhendo = !livre && !editando;
  const repetido = jaTem(v.codigo_macuxi);
  const pendencia = escolhendo && !v.codigo_macuxi ? 'Escolha um código da lista.' : repetido ? `Este código já tem de-para ativo (ERP ${repetido.codigo_erp}).` : '';

  // O navegador barra o envio e avisa quando o código do Macuxi não foi escolhido da lista ou repete um par ativo (RN-INT-08).
  useEffect(() => {
    macuxiRef.current?.setCustomValidity(pendencia);
  }, [pendencia]);

  return (
    <form
      ref={formRef}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onEnviar();
      }}
      data-testid="integracao.mapeamento.form"
    >
      {editando ? (
        <dl className="m-0 grid grid-cols-1 gap-2 rounded-lg border border-line bg-neutral-soft px-3 py-2.5 sm:grid-cols-2">
          <div>
            <dt className="text-[12px] font-semibold text-ink-2">Entidade</dt>
            <dd className="m-0 text-[13px] font-medium text-ink">{ROTULO_TIPO_MAPEAMENTO[v.tipo]}</dd>
          </div>
          <div>
            <dt className="text-[12px] font-semibold text-ink-2">No ERP</dt>
            <dd className="m-0 font-mono text-[13px] tabular-nums text-ink" data-testid="integracao.mapeamento.codigo-erp">
              {v.codigo_erp}
            </dd>
          </div>
        </dl>
      ) : (
        <SelectField label="Entidade" value={v.tipo} onChange={(e) => setV({ ...v, tipo: e.target.value as TipoMapeamento, codigo_macuxi: '' })} className="w-full">
          {TIPOS_MAPEAMENTO.map((t) => (
            <option key={t} value={t}>
              {ROTULO_TIPO_MAPEAMENTO[t]}
            </option>
          ))}
        </SelectField>
      )}

      <div className="flex flex-col gap-1">
        <label htmlFor="integracao-depara-macuxi" className="text-[12px] font-semibold text-ink-2">
          No Macuxi
        </label>
        {!escolhendo ? (
          <input ref={macuxiRef} id="integracao-depara-macuxi" required className={campo} maxLength={60} value={v.codigo_macuxi} onChange={(e) => setV({ ...v, codigo_macuxi: e.target.value })} data-testid="integracao.mapeamento.codigo-macuxi" />
        ) : (
          <>
            <input
              ref={macuxiRef}
              id="integracao-depara-macuxi"
              required
              className={campo}
              placeholder="Buscar código ou nome"
              value={v.codigo_macuxi ? v.codigo_macuxi : busca}
              onChange={(e) => (v.codigo_macuxi ? setV({ ...v, codigo_macuxi: '' }) : setBusca(e.target.value))}
              data-testid="integracao.mapeamento.codigo-macuxi"
            />
            {!v.codigo_macuxi && (
              <ul className="m-0 max-h-56 list-none overflow-auto rounded-lg border border-field bg-surface p-1" role="listbox" aria-label="Códigos do Macuxi">
                {codigos.isPending && <li className="px-3 py-2 text-[13px] text-ink-2">Carregando…</li>}
                {lista.map((i) => {
                  const outro = jaTem(i.codigo);
                  const n = retidos.find((r) => r.codigo_macuxi === i.codigo)?.pedidos;
                  return (
                    <li key={i.codigo}>
                      <button type="button" role="option" aria-selected={false} disabled={!!outro} onClick={() => setV({ ...v, codigo_macuxi: i.codigo })} className="flex min-h-[34px] max-sm:min-h-[44px] w-full items-center justify-between gap-2 rounded-md px-3 text-left text-[13px] hover:bg-ground disabled:text-disabled disabled:hover:bg-transparent">
                        <span>
                          <CodigoENome codigo={i.codigo} nome={i.nome} />
                        </span>
                        {outro ? <span className="text-[12px]">{`já tem: ERP ${outro.codigo_erp}`}</span> : n ? <Badge tone="warning">{`${n} retidos`}</Badge> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>

      {!editando && (
        <TextField label="No ERP" required value={v.codigo_erp} maxLength={60} onChange={(e) => setV({ ...v, codigo_erp: e.target.value })} className="w-full" data-testid="integracao.mapeamento.codigo-erp" />
      )}
      <TextField label="Descrição (opcional)" value={v.descricao ?? ''} maxLength={200} onChange={(e) => setV({ ...v, descricao: e.target.value })} className="w-full" />
      <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
    </form>
  );
}
