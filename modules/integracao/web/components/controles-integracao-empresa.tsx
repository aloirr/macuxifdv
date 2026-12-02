'use client';

import { createContext, useContext, useState, type ComponentType, type InputHTMLAttributes, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ConectorCriado, ConectorResumo, ENTIDADES, ORDEM_CARGA_ENTIDADES, type Entidade } from '../../contracts';
import { chaveDoCacheIntegracao, useMonitorDetalhes } from '../lib/queries';
import type { ClienteIntegracao } from '../lib/cliente';
import type { servicoIntegracaoDaEmpresa } from '../lib/empresa-integracao';
import { NOME_DA_BASE, SAUDE_DO_CONECTOR, textoFila } from '../lib/apresentacao-conectores';
import { AreaIntegracaoEmpresa } from './area-integracao-empresa';
import { PainelCredencialEmpresa } from './painel-credencial-empresa';
import { Badge, Button, cx, Dialog, ErrorBlock, formatDateTime, LoadingBlock, Notice, Panel, TabelaDados, useToast, type ResultadoDaCopia, type AcaoDoMenu, type ColunaDaTabela } from '@macuxi/ui/web';

export interface ControlesIntegracaoEmpresaProps {
  operacoes: ReturnType<typeof servicoIntegracaoDaEmpresa>;
  monitor: ClienteIntegracao;
  /** Chave pública da sessão composta pela origem, empresa e usuário; a mudança descarta segredos e edições da sessão anterior. */
  escopo: string;
  chaveConsulta?: readonly string[];
  fuso?: string;
  verDetalhesTecnicos: boolean;
  podeCopiar: boolean;
  aoCopiar: (id: string, senha: string) => Promise<ResultadoDaCopia>;
  mensagemDoErro: (erro: unknown) => string;
  baixarConector: ReactNode;
  guia: ReactNode;
  Campo: ComponentType<InputHTMLAttributes<HTMLInputElement> & { rotulo: string; testId: string }>;
}
const Contexto = createContext<ControlesIntegracaoEmpresaProps | null>(null);
export const ProvedorControlesIntegracaoEmpresa = Contexto.Provider;

function useAreaEmpresa() {
  const area = useContext(Contexto);
  if (!area) throw new Error('Controles da Integração fora da área da empresa.');
  return area;
}

type Criado = ReturnType<typeof ConectorCriado.parse>;
type ChaveNova = Criado['chave'];
type Conector = ReturnType<typeof ConectorResumo.parse>;
type Topologia = { ativo: boolean; entidades: readonly Entidade[]; conector_id: string };
export type AcaoConector = 'chave' | 'desativar';
/**
 * Bases que nenhum Conector ativo recebe, fora o `ignorar`: sem ele, as que a credencial nova pode levar; com ele, as que o diálogo
 * "Bases" daquele Conector lista (as dele mais as livres).
 */
export function entidadesLivres(conectores: readonly Topologia[], ignorar?: string): Entidade[] {
  const ocupadas = new Set(conectores.filter((c) => c.ativo && c.conector_id !== ignorar).flatMap((c) => c.entidades));
  return ENTIDADES.filter((e) => !ocupadas.has(e));
}

/** Outro Conector ou credencial ativa já envia os pedidos ao ERP (um só por empresa na v1, RN-INT-13; a API revalida). */
export function outroRecebePedidos(conectores: readonly { ativo: boolean; recebe_pedidos: boolean; conector_id: string }[], ignorar: string): boolean {
  return conectores.some((c) => c.ativo && c.recebe_pedidos && c.conector_id !== ignorar);
}

/**
 * Aviso quando não sobra base livre, só com a ação que libera: "Bases" ou "Desativar" no Conector ou na credencial de API (os dois
 * ocupam bases); o Conector de arquivo só tem "Desativar".
 */
export function mensagemSemBases(temArquivo: boolean): string {
  const inicio = 'Todas as bases já estão em outro Conector ou credencial.';
  return temArquivo ? `${inicio} Desative o Conector de arquivo.` : `${inicio} Tire bases dele em "Bases" ou desative-o.`;
}

/**
 * O texto do "Desativar", só o que muda para quem age: o Conector de arquivo (sem CSV no portal) solta as bases dele para outro
 * Conector ou credencial (RN-INT-13); a credencial de API passa a ser recusada; o do ERP para de enviar as bases e, só se recebe
 * pedidos, de buscá-los.
 */
export function corpoDesativar(c: { tipo: string; recebe_pedidos: boolean }): string {
  if (c.tipo === 'arquivo') return 'As bases dele ficam livres para outro Conector ou credencial.';
  if (c.tipo === 'nuvem') return 'As chamadas com esta chave passam a ser recusadas.';
  return c.recebe_pedidos ? 'Ele para de enviar as bases e de buscar os pedidos.' : 'Ele para de enviar as bases.';
}

type CorpoCredencial = { conector_id: string; nome: string; tipo: 'conector' | 'nuvem'; recebe_pedidos: boolean; entidades: Entidade[] };

/** Corpo do "Gerar credencial" (`ConectorCriar`), com identificador e nome aparados; `null` sem base (não envia). */
export function corpoDaCredencial(p: { identificador: string; nome: string; tipo: 'conector' | 'nuvem'; recebePedidos: boolean; entidades: readonly Entidade[] }): CorpoCredencial | null {
  if (p.entidades.length === 0) return null;
  return { conector_id: p.identificador.trim(), nome: p.nome.trim(), tipo: p.tipo, recebe_pedidos: p.recebePedidos, entidades: [...p.entidades] };
}

/** Como o diálogo chama a linha: Conector (esquerda, `conector`/`arquivo`) ou credencial de API (direita, `nuvem`). */
export const nomeDoAlvo = (c: { tipo: string; conector_id: string }) => (c.tipo === 'nuvem' ? `a credencial ${c.conector_id}` : `o Conector ${c.conector_id}`);

const TEXTO_ACAO: Record<AcaoConector, { titulo: (c: Conector) => string; corpo: (c: Conector) => string; botao: string }> = {
  chave: {
    titulo: (c) => `Gerar nova chave para ${nomeDoAlvo(c)}?`,
    corpo: (c) => `A chave atual ainda funciona por pouco tempo. Troque a chave ${c.tipo === 'nuvem' ? 'no sistema que chama a API' : 'na configuração do Conector'}.`,
    botao: 'Gerar nova chave',
  },
  desativar: { titulo: (c) => `Desativar ${nomeDoAlvo(c)}?`, corpo: corpoDesativar, botao: 'Desativar' },
};

export function DialogoConector({ alvo, acao, enviando, aoFechar, aoConfirmar }: { alvo: Conector | null; acao: AcaoConector; enviando: boolean; aoFechar: () => void; aoConfirmar: () => void }) {
  const t = TEXTO_ACAO[acao];
  return (
    <Dialog
      open={alvo !== null}
      title={alvo ? t.titulo(alvo) : ''}
      onClose={aoFechar}
      footer={
        <>
          <Button data-testid="integracao.acao-cancelar" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button variant="danger" data-testid={`integracao.acao-confirmar-${acao}`} disabled={enviando} onClick={aoConfirmar}>
            {t.botao}
          </Button>
        </>
      }
    >
      {alvo ? t.corpo(alvo) : null}
    </Dialog>
  );
}

/** Só a chave que o painel não copia depois (`chave_copiavel: false`, RN-INT-23) leva o aviso de copiar agora (RD-3827). */
export const AVISO_SEM_COPIA = 'Copie a chave agora: ela não aparece de novo.';

/**
 * A chave em claro, na resposta da geração, com "Copiar"; `testId` separa a do Conector (`integracao.`) da de API (`integracao.api-`).
 * `copiavel` vem do `chave_copiavel` da linha: copiável, sem aviso (o "Copiar chave" do painel traz de volta); sem cópia, `AVISO_SEM_COPIA`.
 */
export function Credencial({ c, copiavel, aoFechar, testId = 'integracao.' }: { c: ChaveNova; copiavel: boolean; aoFechar: () => void; testId?: string }) {
  const toast = useToast();
  const [copiou, setCopiou] = useState(false);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(c.chave);
      setCopiou(true);
    } catch {
      toast('warning', 'Não deu para copiar: selecione a chave e copie com Ctrl+C.');
    }
  };
  return (
    <div data-testid={`${testId}credencial`} className="flex flex-col items-start gap-2">
      <Notice tone="warning" className="w-full">
        <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {!copiavel && <span>{AVISO_SEM_COPIA}</span>}
          <code data-testid={`${testId}chave`} className="min-w-0 font-mono text-[13px] break-all text-ink select-all">
            {c.chave}
          </code>
          <Button data-testid={`${testId}copiar`} size="sm" onClick={() => void copiar()}>
            {copiou ? 'Copiada' : 'Copiar'}
          </Button>
        </span>
      </Notice>
      <Button size="sm" data-testid={`${testId}ja-copiei`} onClick={aoFechar}>
        Já copiei, esconder
      </Button>
    </div>
  );
}

/**
 * Seleção das bases (a mesma no formulário da API e no diálogo "Bases"): `null` = o padrão (`padrao`); depois do primeiro clique, o
 * conjunto marcado. Só conta o que está em `bases` (as livres para aquele lado), na ordem de carga.
 */
function useSelecaoDeBases(bases: readonly Entidade[], padrao: readonly Entidade[]) {
  const [escolha, setEscolha] = useState<ReadonlySet<Entidade> | null>(null);
  const atual = escolha ?? new Set(padrao);
  const marcadas = ORDEM_CARGA_ENTIDADES.filter((e) => bases.includes(e) && atual.has(e));
  const mudar = (e: Entidade, marcada: boolean) => setEscolha(new Set(marcada ? [...marcadas, e] : marcadas.filter((x) => x !== e)));
  return { marcadas, mudar, limpar: () => setEscolha(null) };
}

/**
 * "Bases": as caixas das `bases`, na ordem de carga, num `fieldset` com a legenda "Bases" (formulário da API e diálogo "Bases").
 * `legendaOculta`: a legenda fica só para o leitor de tela (`sr-only`), quando o título do diálogo já diz "Bases".
 */
export function ListaBases({ bases, marcadas, aoMudar, testId, legendaOculta = false }: { bases: readonly Entidade[]; marcadas: readonly Entidade[]; aoMudar: (e: Entidade, marcada: boolean) => void; testId: string; legendaOculta?: boolean }) {
  return (
    <fieldset data-testid={testId} className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      <legend className={legendaOculta ? 'sr-only' : 'mb-1.5 p-0 text-[13px] font-semibold text-ink'}>Bases</legend>
      <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
        {ORDEM_CARGA_ENTIDADES.filter((e) => bases.includes(e)).map((e) => (
          <label key={e} className="flex cursor-pointer items-center gap-2.5 text-[15px]">
            <input type="checkbox" data-testid={`${testId}.${e}`} className="h-4 w-4 shrink-0 accent-accent" checked={marcadas.includes(e)} onChange={(x) => aoMudar(e, x.target.checked)} />
            {NOME_DA_BASE[e]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** "Envia os pedidos aprovados ao ERP" (formulário e diálogo "Bases"); `bloqueada` quando outro ativo já envia. */
function CaixaPedidos({ testId, marcada, bloqueada = false, aoMudar }: { testId: string; marcada: boolean; bloqueada?: boolean; aoMudar: (v: boolean) => void }) {
  return (
    <label className={cx('flex items-center gap-2.5 text-[15px]', bloqueada ? 'text-ink-2' : 'cursor-pointer')}>
      <input type="checkbox" data-testid={testId} className="h-4 w-4 accent-accent" disabled={bloqueada} checked={marcada && !bloqueada} onChange={(e) => aoMudar(e.target.checked)} />
      Envia os pedidos aprovados ao ERP
    </label>
  );
}

interface InicialCredencial {
  identificador: string;
  nome: string;
  recebePedidos: boolean;
  exemplo?: { identificador: string; nome: string };
}

/**
 * "Gerar a credencial": Identificador · Nome · [bases livres, só no lado da API] · "Envia os pedidos aprovados ao ERP" · "Gerar
 * credencial". O Conector leva todas as bases livres; a API escolhe entre elas (todas marcadas no começo, ao menos uma).
 */
function GerarCredencial({
  tipo,
  todos,
  carregando,
  principal,
  escolheBases,
  inicial,
  testId,
  aoCriar,
}: {
  tipo: 'conector' | 'nuvem';
  todos: readonly Conector[];
  carregando: boolean;
  principal: boolean;
  escolheBases: boolean;
  inicial: InicialCredencial;
  testId: string;
  aoCriar: () => void;
}) {
  const { Campo, operacoes, mensagemDoErro } = useAreaEmpresa();
  const [identificador, setIdentificador] = useState(inicial.identificador);
  const [nome, setNome] = useState(inicial.nome);
  const [recebePedidos, setRecebePedidos] = useState(inicial.recebePedidos);
  const [criado, setCriado] = useState<Criado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const livres = entidadesLivres(todos);
  const selecao = useSelecaoDeBases(livres, livres);
  const escolhidas = escolheBases ? selecao.marcadas : livres;
  const semBases = mensagemSemBases(todos.some((c) => c.ativo && c.tipo === 'arquivo'));
  const semLivres = escolheBases && !carregando && livres.length === 0;

  const gerar = async () => {
    if (enviando) return;
    setErro(null);
    const corpo = corpoDaCredencial({ identificador, nome, tipo, recebePedidos, entidades: escolhidas });
    if (!corpo) return setErro(semBases);
    setEnviando(true);
    try {
      setCriado(await operacoes.criar(corpo));
      selecao.limpar();
      aoCriar();
    } catch (x) {
      setErro(mensagemDoErro(x));
    } finally {
      setEnviando(false);
    }
  };

  if (criado) return <Credencial c={criado.chave} copiavel={criado.conector.chave_copiavel} testId={testId} aoFechar={() => setCriado(null)} />;
  return (
    <form
      className="flex flex-col gap-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void gerar();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo rotulo="Identificador" testId={`${testId}identificador`} value={identificador} placeholder={inicial.exemplo?.identificador} spellCheck={false} onChange={(e) => setIdentificador(e.target.value.replace(/[^A-Za-z0-9._-]/g, ''))} />
        <Campo rotulo="Nome" testId={`${testId}nome`} value={nome} placeholder={inicial.exemplo?.nome} onChange={(e) => setNome(e.target.value)} />
      </div>
      {escolheBases &&
        !carregando &&
        (semLivres ? (
          <div data-testid={`${testId}sem-bases`}>
            <Notice tone="warning">{semBases}</Notice>
          </div>
        ) : (
          <ListaBases bases={livres} marcadas={escolhidas} testId={`${testId}bases`} aoMudar={selecao.mudar} />
        ))}
      <CaixaPedidos testId={`${testId}recebe-pedidos`} marcada={recebePedidos} aoMudar={setRecebePedidos} />
      {erro && (
        <div data-testid={`${testId}erro`}>
          <Notice tone="danger">{erro}</Notice>
        </div>
      )}
      <div>
        <Button
          data-testid={`${testId}gerar`}
          type="submit"
          variant={principal ? 'primary' : 'secondary'}
          disabled={enviando || !identificador.trim() || !nome.trim() || carregando || semLivres || (escolheBases && escolhidas.length === 0)}
        >
          {enviando ? 'Gerando…' : 'Gerar credencial'}
        </Button>
      </div>
    </form>
  );
}

export type ModoBases = 'bases' | 'reativar';

/**
 * Diálogo "Bases" (linha ativa) e "Reativar" (linha desativada): só as bases livres para ele (as dele mais as que nenhum outro ativo
 * recebe) e "Envia os pedidos aprovados ao ERP", bloqueada quando outro ativo já envia. "Bases" marca as dele; "Reativar" marca todas
 * as livres e devolve a chave nova. O botão pede ao menos uma base.
 */
export function DialogoBases({ alvo, modo = 'bases', todos, aoFechar, aoGravar }: { alvo: Conector | null; modo?: ModoBases; todos: readonly Conector[]; aoFechar: () => void; aoGravar: (chave: ChaveNova | null) => void }) {
  const { operacoes, mensagemDoErro } = useAreaEmpresa();
  const reativar = modo === 'reativar';
  const bases = alvo ? entidadesLivres(todos, alvo.conector_id) : [];
  const selecao = useSelecaoDeBases(bases, reativar ? bases : (alvo?.entidades ?? []));
  const bloqueada = alvo ? outroRecebePedidos(todos, alvo.conector_id) : false;
  const [pedidos, setPedidos] = useState<boolean | null>(null);
  const recebe = !bloqueada && (pedidos ?? alvo?.recebe_pedidos ?? false);
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const limpar = () => {
    selecao.limpar();
    setPedidos(null);
    setErro(null);
  };
  const fechar = () => {
    if (gravando) return;
    limpar();
    aoFechar();
  };
  const gravar = async () => {
    if (!alvo || gravando || selecao.marcadas.length === 0) return;
    setGravando(true);
    setErro(null);
    try {
      const corpo = { entidades: selecao.marcadas, recebe_pedidos: recebe };
      let chave: ChaveNova | null = null;
      if (reativar) chave = await operacoes.reativar(alvo.id, corpo);
      else await operacoes.atualizar(alvo.id, corpo);
      limpar();
      aoGravar(chave);
    } catch (x) {
      // 409 `topologia_conflitante`: a mensagem da API diz qual Conector já recebe cada base ou os pedidos
      setErro(mensagemDoErro(x));
    } finally {
      setGravando(false);
    }
  };
  const nome = alvo ? `${alvo.tipo === 'nuvem' ? 'da credencial' : 'do Conector'} ${alvo.conector_id}` : '';
  return (
    <Dialog
      open={alvo !== null}
      title={alvo ? (reativar ? `Reativar ${nomeDoAlvo(alvo)}?` : `Bases ${nome}`) : ''}
      largura="media"
      onClose={fechar}
      footer={
        <>
          <Button data-testid="integracao.bases-cancelar" disabled={gravando} onClick={fechar}>
            Cancelar
          </Button>
          <Button variant="primary" data-testid="integracao.bases-gravar" disabled={gravando || selecao.marcadas.length === 0} onClick={() => void gravar()}>
            {reativar ? (gravando ? 'Reativando…' : 'Reativar') : gravando ? 'Gravando…' : 'Gravar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {bases.length === 0 ? (
          <div data-testid="integracao.bases-sem-bases">
            <Notice tone="warning">{mensagemSemBases(todos.some((c) => c.ativo && c.tipo === 'arquivo'))}</Notice>
          </div>
        ) : (
          <ListaBases bases={bases} marcadas={selecao.marcadas} testId="integracao.bases" aoMudar={selecao.mudar} legendaOculta={!reativar} />
        )}
        <CaixaPedidos testId="integracao.bases-recebe-pedidos" marcada={recebe} bloqueada={bloqueada} aoMudar={setPedidos} />
        {erro && (
          <div data-testid="integracao.bases-erro">
            <Notice tone="danger">{erro}</Notice>
          </div>
        )}
      </div>
    </Dialog>
  );
}

type Consulta = { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };

/**
 * "⋯" das tabelas "Conectores" e "Credenciais", fora do de arquivo: "Bases" na linha ativa e "Reativar" na desativada. "Gerar nova
 * chave" e "Desativar" ficam só no painel da credencial (T-0212: uma ação, um lugar). Sem ação, a lista vazia esconde o menu.
 */
export function acoesDoConector(c: Conector, agindo: boolean, aoBases: (c: Conector, modo: ModoBases) => void): AcaoDoMenu[] {
  const id = c.conector_id;
  if (c.tipo === 'arquivo') return [];
  if (!c.ativo) return [{ id: 'reativar', rotulo: 'Reativar', desligada: agindo, aoEscolher: () => aoBases(c, 'reativar'), testId: `integracao.reativar-${id}` }];
  return [{ id: 'bases', rotulo: 'Bases', desligada: agindo, aoEscolher: () => aoBases(c, 'bases'), testId: `integracao.bases-${id}` }];
}

/**
 * `chave_copiavel` da chave nova (nova chave ou reativar): vale a linha da lista só depois que ela voltou do servidor com o prefixo da
 * chave nova; antes disso, nada a avisar (a linha ainda é da chave revogada).
 */
export function copiavelDaChaveNova(linha: Pick<Conector, 'chave' | 'chave_copiavel'>, nova: Pick<ChaveNova, 'prefixo'>): boolean {
  return linha.chave?.prefixo !== nova.prefixo || linha.chave_copiavel;
}

type AcoesDaLinha = { novaChave: { id: string; chave: ChaveNova } | null; agindo: boolean; aoBases: (c: Conector, modo: ModoBases) => void; aoAbrir: (c: Conector) => void; aoFecharChave: () => void };

/** Corpo das tabelas "Conectores" e "Credenciais": carregando, erro ou a `TabelaDados` com o "⋯"; a chave nova abaixo, uma vez. */
function CorpoDaTabela({ q, itens, colunas, rotulo, vazio, testId, linhaTestId, novaChave, agindo, aoBases, aoAbrir, aoFecharChave }: AcoesDaLinha & { q: Consulta; itens: readonly Conector[]; colunas: ColunaDaTabela<Conector>[]; rotulo: string; vazio: string; testId: string; linhaTestId: string }) {
  const { mensagemDoErro } = useAreaEmpresa();
  if (q.isPending) return <LoadingBlock label="Buscando…" />;
  if (q.isError) return <ErrorBlock message={mensagemDoErro(q.error)} onRetry={() => void q.refetch()} />;
  const comChave = novaChave && itens.find((c) => c.id === novaChave.id);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <TabelaDados
        colunas={colunas}
        linhas={itens}
        chave={(c) => c.conector_id}
        rotulo={rotulo}
        acoes={(c) => acoesDoConector(c, agindo, aoBases)}
        aoAbrir={aoAbrir}
        vazio={<span className="text-[13px] text-ink-2">{vazio}</span>}
        testId={testId}
        linhaTestId={(c) => `${linhaTestId}${c.conector_id}`}
        esmaecida={(c) => !c.ativo}
      />
      {comChave && novaChave && <Credencial c={novaChave.chave} copiavel={copiavelDaChaveNova(comChave, novaChave.chave)} testId={`integracao.nova-chave-${comChave.conector_id}.`} aoFechar={aoFecharChave} />}
    </div>
  );
}

const colunaIdentificador: ColunaDaTabela<Conector> = { id: 'conector', titulo: 'Identificador', celula: (c) => <span className="font-mono">{c.conector_id}</span>, texto: (c) => c.conector_id };
const colunaPedidos: ColunaDaTabela<Conector> = { id: 'pedidos', titulo: 'Pedidos', largura: '90px', celula: (c) => (c.recebe_pedidos ? 'Sim' : 'Não') };

/**
 * Tabela "Conectores" no topo da aba (R-20261124-090510, RD-3550), uma linha por Conector (`conector` e `arquivo`): Identificador ·
 * Situação (a saúde; desativado, "Desativado") · Versão · Último sinal · Fila (estas três só para o time da Macuxi; a fila vem do
 * detalhe do monitor) · Pedidos · "⋯".
 */
export function TabelaConectores({ q, itens, ...acoes }: AcoesDaLinha & { q: Consulta; itens: readonly Conector[] }) {
  const { monitor: cliente, verDetalhesTecnicos: timeMacuxi, fuso } = useAreaEmpresa();
  const detalhes = useMonitorDetalhes(cliente);
  const sinal = (c: Conector) => detalhes.data?.conectores.find((x) => x.conector_id === c.conector_id)?.sinal ?? null;
  const saude = (c: Conector) => SAUDE_DO_CONECTOR[c.ativo ? c.saude : 'desativado'];

  const colunas: ColunaDaTabela<Conector>[] = [colunaIdentificador, { id: 'saude', titulo: 'Situação', largura: '170px', celula: (c) => <Badge tone={saude(c).tom}>{saude(c).rotulo}</Badge> }];
  if (timeMacuxi)
    colunas.push(
      { id: 'versao', titulo: 'Versão', largura: '100px', prioridade: 3, celula: (c) => c.versao_conector ?? '—' },
      { id: 'sinal', titulo: 'Último sinal', largura: '150px', numero: true, prioridade: 2, celula: (c) => formatDateTime(c.ultimo_sinal_em, fuso) },
      { id: 'fila', titulo: 'Fila', largura: '170px', numero: true, prioridade: 3, celula: (c) => textoFila(sinal(c)) },
    );
  colunas.push({ ...colunaPedidos, prioridade: 2 });

  return (
    <Panel title="Conectores">
      <CorpoDaTabela q={q} itens={itens} colunas={colunas} rotulo="Conectores" vazio="Nenhum Conector." testId="integracao.conectores" linhaTestId="integracao.conector." {...acoes} />
    </Panel>
  );
}

/** Tabela "Credenciais" (lado da API, tipo `nuvem`), na ordem dos Conectores: Identificador · Situação (Ativo ou Desativado) · Pedidos · "⋯". */
export function TabelaCredenciais({ q, itens, ...acoes }: AcoesDaLinha & { q: Consulta; itens: readonly Conector[] }) {
  const colunas: ColunaDaTabela<Conector>[] = [
    colunaIdentificador,
    { id: 'situacao', titulo: 'Situação', largura: '120px', celula: (c) => <Badge tone={c.ativo ? 'success' : 'neutral'}>{c.ativo ? 'Ativo' : 'Desativado'}</Badge> },
    colunaPedidos,
  ];
  return (
    <Panel title="Credenciais">
      <CorpoDaTabela q={q} itens={itens} colunas={colunas} rotulo="Credenciais" vazio="Nenhuma credencial." testId="integracao.api-credenciais" linhaTestId="integracao.api-credencial." {...acoes} />
    </Panel>
  );
}

export function ControlesIntegracaoEmpresa(props: ControlesIntegracaoEmpresaProps) {
  return <Contexto.Provider value={props}><Conteudo key={props.escopo} /></Contexto.Provider>;
}

function Conteudo() {
  const { escopo, chaveConsulta, monitor, operacoes, mensagemDoErro, baixarConector, guia, podeCopiar, aoCopiar } = useAreaEmpresa();
  const qc = useQueryClient();
  const toast = useToast();
  const chave = chaveConsulta ?? ['integracao', escopo, 'conectores'];
  const q = useQuery({ queryKey: chave, queryFn: ({ signal }) => operacoes.listar(signal) });
  const [alvo, setAlvo] = useState<{ conector: Conector; acao: AcaoConector } | null>(null);
  const [novaChave, setNovaChave] = useState<{ id: string; chave: ChaveNova } | null>(null);
  const [agindo, setAgindo] = useState(false);
  const [bases, setBases] = useState<{ conector: Conector; modo: ModoBases } | null>(null);
  // o painel guarda só o id: a linha vem da lista, que volta do servidor depois de cada ação
  const [aberto, setAberto] = useState<string | null>(null);

  const todos = q.data ?? [];
  const aoMudar = () => {
    void qc.invalidateQueries({ queryKey: chave });
    void qc.invalidateQueries({ queryKey: chaveDoCacheIntegracao(monitor.escopo) });
  };

  const confirmarAcao = async () => {
    if (!alvo || agindo) return;
    setAgindo(true);
    try {
      const id = alvo.conector.id;
      if (alvo.acao === 'chave') setNovaChave({ id, chave: await operacoes.gerarChave(id) });
      else await operacoes.atualizar(id, { ativo: false });
      setAlvo(null);
      // fecha o painel: a chave nova aparece abaixo da tabela, uma vez
      setAberto(null);
      aoMudar();
    } catch (x) {
      setAlvo(null);
      toast('danger', mensagemDoErro(x));
    } finally {
      setAgindo(false);
    }
  };

  const acoes: AcoesDaLinha = {
    novaChave,
    agindo,
    aoBases: (conector, modo) => setBases({ conector, modo }),
    aoAbrir: (c) => setAberto(c.id),
    aoFecharChave: () => setNovaChave(null),
  };

  return (
    <AreaIntegracaoEmpresa
      conectores={<TabelaConectores q={q} itens={todos.filter((c) => c.tipo !== 'nuvem')} {...acoes} />}
      baixarConector={baixarConector}
      gerarCredencialConector={<GerarCredencial tipo="conector" todos={todos} carregando={q.isPending} principal escolheBases={false} inicial={{ identificador: 'erp', nome: 'Conector do ERP', recebePedidos: true }} testId="integracao." aoCriar={aoMudar} />}
      gerarCredencialApi={<GerarCredencial tipo="nuvem" todos={todos} carregando={q.isPending} principal={false} escolheBases inicial={{ identificador: '', nome: '', recebePedidos: false, exemplo: { identificador: 'ex.: erp-api', nome: 'ex.: ERP do cliente' } }} testId="integracao.api-" aoCriar={aoMudar} />}
      guia={guia}
      credenciais={<TabelaCredenciais q={q} itens={todos.filter((c) => c.tipo === 'nuvem')} {...acoes} />}
      dialogos={<>
      <PainelCredencialEmpresa
        alvo={todos.find((c) => c.id === aberto) ?? null}
        podeCopiar={podeCopiar}
        aoCopiar={aoCopiar}
        agindo={agindo}
        aoAgir={(c, acao) => setAlvo({ conector: c, acao })}
        aoFechar={() => setAberto(null)}
      />
      <DialogoConector alvo={alvo?.conector ?? null} acao={alvo?.acao ?? 'chave'} enviando={agindo} aoFechar={() => setAlvo(null)} aoConfirmar={() => void confirmarAcao()} />
      <DialogoBases
        alvo={bases?.conector ?? null}
        modo={bases?.modo}
        todos={todos}
        aoFechar={() => {
          // o "Reativar" pode ter reativado sem trazer a chave: a lista volta do servidor
          setBases(null);
          aoMudar();
        }}
        aoGravar={(nova) => {
          if (bases && nova) setNovaChave({ id: bases.conector.id, chave: nova });
          setBases(null);
          aoMudar();
        }}
      />
      </>}
    />
  );
}
