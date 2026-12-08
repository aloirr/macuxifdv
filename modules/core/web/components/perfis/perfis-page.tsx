'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, ApiRequestError, errorMessage } from '@macuxi/platform-sdk/web';
import { ROTULO_CARGO } from '../../../contracts/cargos';
import {
  alternarMarcado,
  Badge,
  Button,
  contagemNaoSalva,
  Dialog,
  ErrorBlock,
  filtrarGruposPorBusca,
  formatDateTimeFull,
  JanelaCadastro,
  ListaCadastro,
  LoadingBlock,
  Notice,
  PainelAba,
  ROTULO_ALVO_TODOS,
  resumoDosAlvos,
  rotuloComContagem,
  rotuloDoPerfil,
  SeletorDePerfis,
  SeletorEscopo,
  TabelaPermissoes,
  useToast,
  type AcaoDoMenu,
  type ColunaDaTabela,
  type GrupoDaTabela,
} from '@macuxi/ui/web';
import {
  CatalogoRespostaSchema,
  CODIGO_REPETIDO,
  CODIGOS_ERRO_PERFIL_V2,
  MENSAGEM_NOME_OBRIGATORIO,
  MENSAGEM_PERFIL_REPETIDO,
  PerfilDetalheV2Schema,
  PerfilHistoricoRespostaV2Schema,
  UsuarioListaRespostaSchema,
  type PerfilDetalheV2,
  type PerfilHistoricoItemV2,
  type PerfilResumoV2,
} from '../../../contracts';
import { ALVO_TODOS_PERFIS, frasesDaRecusa } from '../../lib/perfis';
import {
  alternarLinha,
  aplicarMarcacoes,
  AVISO_AUTOGESTAO,
  contarMudancas,
  copiarDoPerfil,
  corpoDoPut,
  edicaoDoDetalhe,
  ehSemConexao,
  origemDoValor,
  SEM_CONEXAO,
  erroDeAlvos,
  escolherNivel,
  frasesDoHistorico,
  marcarAlvos,
  montarGrupos,
  type EdicaoTabela,
  type Identificacao,
  type LinhaModelo,
  type OrigemDaCopia,
} from '../../lib/perfis-tabela';
import { contagemPorPerfil, rotuloDaPermissao } from '../../lib/acesso';
import { NovoPerfil } from './novo-perfil';
import { novoPerfilAberto, perfilEmEdicao, urlDaJanelaDePerfil } from '../../lib/parametros-url';
import { IdentificacaoDoPerfil, SeletorDeOrigem } from './cabecalho-perfil';
import { useMe, useModelosDePerfil, usePerfisV2 } from '../../lib/queries';

const SEM_PERMISSAO = 'O seu perfil não gerencia perfis de acesso. Fale com o admin da sua empresa.';
const ABERTOS_AO_ENTRAR = ['acesso', 'dados'];

type AbaEdicaoPerfil = 'permissoes' | 'copiar' | 'historico';

const ehSemPermissao = (e: unknown) => e instanceof ApiRequestError && e.status === 403;

// ---------------------------------------------------------------- lista

function ListaDePerfis({ onAbrirNovo, onAbrirEdicao }: { onAbrirNovo: () => void; onAbrirEdicao: (codigo: string) => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [busca, setBusca] = useState('');
  const [acao, setAcao] = useState<{ tipo: 'desativar' | 'reativar'; perfil: PerfilResumoV2 } | null>(null);
  const lista = usePerfisV2();
  // a contagem sai da MESMA lista da tela Usuários (sem filtro); sem permissão de ver usuários, vale a da API
  const usuariosQ = useQuery({
    queryKey: ['core', 'usuarios', '', '', ''],
    queryFn: async () => UsuarioListaRespostaSchema.parse(await api('/core/usuarios')).itens,
    retry: false,
  });
  const itens = lista.data ?? [];
  const contagem = usuariosQ.data ? contagemPorPerfil(usuariosQ.data) : null;
  const usuariosDe = (p: PerfilResumoV2): number => (contagem ? (contagem[p.codigo] ?? 0) : p.usuarios);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return itens;
    return itens.filter((p) => {
      const nome = rotuloDoPerfil(p.codigo, { nome: p.nome }).toLowerCase();
      const cargo = ROTULO_CARGO[p.cargo].toLowerCase();
      return nome.includes(q) || p.codigo.toLowerCase().includes(q) || cargo.includes(q);
    });
  }, [itens, busca]);

  const mudarSituacao = useMutation({
    mutationFn: async ({ perfil, ativo }: { perfil: PerfilResumoV2; ativo: boolean }) => {
      const d = PerfilDetalheV2Schema.parse(await api(`/core/perfis/${perfil.codigo}`));
      return api(`/core/perfis/${perfil.codigo}`, {
        method: 'PUT',
        body: corpoDoPut(d, edicaoDoDetalhe(d), { nome: perfil.nome, descricao: perfil.descricao ?? '', cargo: perfil.cargo }, ativo),
      });
    },
    onSuccess: async () => {
      setAcao(null);
      await qc.invalidateQueries({ queryKey: ['core', 'perfis'] });
    },
  });

  if (lista.isError && ehSemPermissao(lista.error)) return <Notice tone="info">{SEM_PERMISSAO}</Notice>;

  const colunas: ColunaDaTabela<PerfilResumoV2>[] = [
    {
      id: 'nome',
      titulo: 'Perfil',
      texto: (p) => rotuloDoPerfil(p.codigo, { nome: p.nome }),
      celula: (p) => (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="min-h-[44px] text-left text-[15px] font-semibold text-ink hover:underline" onClick={() => onAbrirEdicao(p.codigo)}>
            {rotuloDoPerfil(p.codigo, { nome: p.nome })}
          </button>
          {!p.ativo && <Badge tone="neutral">Inativo</Badge>}
        </div>
      ),
    },
    {
      id: 'cargo',
      titulo: 'Cargo',
      texto: (p) => ROTULO_CARGO[p.cargo],
      celula: (p) => ROTULO_CARGO[p.cargo],
    },
    {
      id: 'usuarios',
      titulo: 'Usuários',
      numero: true,
      celula: (p) => {
        const qtd = usuariosDe(p);
        if (qtd === 0) return <span className="tabular-nums text-ink-2">0</span>;
        return (
          <button type="button" className="min-h-[44px] min-w-[44px] text-right font-semibold tabular-nums text-accent-ink hover:underline" onClick={() => router.push(`/usuarios?perfil=${encodeURIComponent(p.codigo)}`)}>
            {qtd}
          </button>
        );
      },
    },
  ];

  const acoesExtras = (p: PerfilResumoV2): AcaoDoMenu[] => [
    ...(p.ativo ? [{ id: 'desativar', rotulo: 'Inativar', perigo: true, aoEscolher: () => setAcao({ tipo: 'desativar', perfil: p }), testId: `perfis.desativar.${p.codigo}` }] : []),
    ...(!p.ativo ? [{ id: 'reativar', rotulo: 'Reativar', aoEscolher: () => setAcao({ tipo: 'reativar', perfil: p }), testId: `perfis.reativar.${p.codigo}` }] : []),
  ];

  return (
    <div className="w-full" data-testid="perfis.lista">
      <ListaCadastro<PerfilResumoV2>
        testId="perfis.cadastro"
        titulo={lista.data ? rotuloComContagem('Perfis de acesso', itens.length) : 'Perfis de acesso'}
        topo={lista.isError ? <ErrorBlock message={ehSemConexao(lista.error) ? SEM_CONEXAO : errorMessage(lista.error)} onRetry={() => void lista.refetch()} /> : undefined}
        busca={{ rotulo: 'Buscar perfil ou cargo', valor: busca, aoMudar: setBusca, testId: 'perfis.busca' }}
        carregando={lista.isPending}
        tabela={{
          rotulo: 'Perfis de acesso',
          colunas,
          linhas: filtrados,
          chave: (p) => p.codigo,
          testId: 'perfis.tabela',
          linhaTestId: (p) => `perfis.linha.${p.codigo}`,
          esmaecida: (p) => !p.ativo,
          acaoPrincipal: (p) => ({ id: 'editar', rotulo: 'Editar', aoEscolher: () => onAbrirEdicao(p.codigo), testId: `perfis.editar.${p.codigo}` }),
          acoesExtras,
          resumo: (p) => {
            const qtd = usuariosDe(p);
            return (
              <>
                <span>{ROTULO_CARGO[p.cargo]}</span>
                <span>
                  {qtd} {qtd === 1 ? 'usuário' : 'usuários'}
                </span>
              </>
            );
          },
        }}
        vazio="Nenhum perfil cadastrado"
        vazioComFiltro="Nenhum perfil com essa busca."
        filtrado={busca.trim() !== ''}
        rodape={{ novo: { aoClicar: onAbrirNovo, testId: 'perfis.novo' } }}
      />

      {acao && (
        <Dialog
          open
          title={acao.tipo === 'desativar' ? 'Inativar este perfil?' : 'Reativar este perfil?'}
          onClose={() => setAcao(null)}
          footer={
            acao.tipo === 'desativar' && usuariosDe(acao.perfil) > 0 ? (
              <>
                <Button variant="primary" onClick={() => router.push(`/usuarios?perfil=${encodeURIComponent(acao.perfil.codigo)}`)} data-testid="perfis.ver-usuarios">
                  Ver os usuários
                </Button>
                <Button onClick={() => setAcao(null)} data-testid="perfis.fechar-inativar">
                  Fechar
                </Button>
              </>
            ) : acao.tipo === 'desativar' ? (
              <>
                <Button
                  variant="danger"
                  disabled={mudarSituacao.isPending}
                  onClick={() => mudarSituacao.mutate({ perfil: acao.perfil, ativo: false })}
                  data-testid="perfis.confirmar-inativar"
                >
                  Inativar
                </Button>
                <Button onClick={() => setAcao(null)} data-testid="perfis.cancelar-inativar">
                  Cancelar
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  disabled={mudarSituacao.isPending}
                  onClick={() => mudarSituacao.mutate({ perfil: acao.perfil, ativo: true })}
                  data-testid="perfis.confirmar-reativar"
                >
                  Reativar
                </Button>
                <Button onClick={() => setAcao(null)} data-testid="perfis.cancelar-reativar">
                  Cancelar
                </Button>
              </>
            )
          }
        >
          <p className="m-0 text-[13px]">
            {acao.tipo === 'reativar'
              ? `${acao.perfil.nome} volta a aparecer no cadastro de usuários.`
              : usuariosDe(acao.perfil) > 0
                ? `${acao.perfil.nome} tem ${usuariosDe(acao.perfil)} ${usuariosDe(acao.perfil) === 1 ? 'usuário' : 'usuários'}. Troque o perfil deles em Usuários antes de inativar.`
                : `${acao.perfil.nome} deixa de aparecer no cadastro de usuários. Dá para reativar depois.`}
          </p>
          {mudarSituacao.isError && <Notice tone="danger">{ehSemConexao(mudarSituacao.error) ? SEM_CONEXAO : errorMessage(mudarSituacao.error)}</Notice>}
        </Dialog>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- edição em JanelaCadastro

function EdicaoDoPerfil({ codigo, onClose }: { codigo: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['core', 'perfis', codigo], queryFn: async () => PerfilDetalheV2Schema.parse(await api(`/core/perfis/${codigo}`)) });
  const cat = useQuery({ queryKey: ['core', 'permissoes', 'catalogo'], queryFn: async () => CatalogoRespostaSchema.parse(await api('/core/permissoes/catalogo')) });
  const lista = usePerfisV2();
  const d = q.data;
  const [aba, setAba] = useState<AbaEdicaoPerfil>('permissoes');
  const identDe = (x: PerfilDetalheV2): Identificacao => ({ nome: x.perfil.nome, descricao: x.perfil.descricao ?? '', cargo: x.perfil.cargo });
  const [edicaoRascunho, setEdicao] = useState<EdicaoTabela | null>(() => (d ? edicaoDoDetalhe(d) : null));
  const [identRascunho, setIdent] = useState<Identificacao | null>(() => (d ? identDe(d) : null));
  const [abertos, setAbertos] = useState<Set<string>>(new Set(ABERTOS_AO_ENTRAR));
  const [busca, setBusca] = useState('');
  const [recusa, setRecusa] = useState<string[] | null>(null);
  const [conflito, setConflito] = useState(false);
  const [erroNome, setErroNome] = useState<string | null>(null);
  const [alvosDe, setAlvosDe] = useState<string | null>(null);
  const [sem403, setSem403] = useState(false);

  // o rascunho nasce do servidor e é refeito depois de salvar
  useEffect(() => {
    if (d) {
      setEdicao(edicaoDoDetalhe(d));
      setIdent(identDe(d));
    }
  }, [d]);

  const edicao = edicaoRascunho ?? (d ? edicaoDoDetalhe(d) : null);
  const ident = identRascunho ?? (d ? identDe(d) : null);

  const autogestao = !!d?.perfil.autogestao;
  const grupos = useMemo(
    () => (d && cat.data && edicao ? montarGrupos({ catalogo: cat.data, detalhe: d, edicao, rotuloDoCargo: ROTULO_CARGO[d.perfil.cargo] }) : []),
    [d, cat.data, edicao],
  );
  const rotulos = useMemo(() => Object.fromEntries((d?.alvos_possiveis ?? []).map((p) => [p.codigo, rotuloDoPerfil(p.codigo, { nome: p.nome })])), [d]);
  const inicial = useMemo(() => (d ? edicaoDoDetalhe(d) : {}), [d]);
  const identInicial = d ? identDe(d) : null;
  const mudancas = d && edicao && ident && identInicial ? contarMudancas(inicial, edicao, identInicial, ident) : 0;
  const sujo = mudancas > 0;

  useEffect(() => {
    if (!sujo) return;
    const aviso = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', aviso);
    return () => window.removeEventListener('beforeunload', aviso);
  }, [sujo]);

  const salvar = useMutation({
    mutationFn: async () => {
      if (!d || !edicao || !ident) throw new Error('sem estado');
      return PerfilDetalheV2Schema.parse(await api(`/core/perfis/${codigo}`, { method: 'PUT', body: corpoDoPut(d, edicao, ident) }));
    },
    onSuccess: async (novo) => {
      qc.setQueryData(['core', 'perfis', codigo], novo);
      setEdicao(edicaoDoDetalhe(novo));
      setIdent(identDe(novo));
      setRecusa(null);
      setConflito(false);
      setErroNome(null);
      toast('success', 'Perfil salvo.');
      await qc.invalidateQueries({ queryKey: ['core', 'perfis'], exact: true });
      onClose();
    },
    onError: (e) => {
      if (ehSemPermissao(e)) setSem403(true);
      else if (e instanceof ApiRequestError && e.code === CODIGOS_ERRO_PERFIL_V2.alterado) setConflito(true);
      else if (e instanceof ApiRequestError && e.code === CODIGO_REPETIDO) {
        setAba('permissoes');
        setErroNome(MENSAGEM_PERFIL_REPETIDO);
      } else if (e instanceof ApiRequestError && e.status === 422) setRecusa(frasesDaRecusa(e.details, e.message));
      else setRecusa([ehSemConexao(e) ? SEM_CONEXAO : 'Não foi possível salvar agora. Tente de novo.']);
    },
  });

  const pronto = !sem403 && !q.isError && !cat.isError && !q.isPending && !cat.isPending && Boolean(d && edicao && ident);
  const todasAsLinhas = grupos.flatMap((g) => g.linhas);
  const semAlvo = edicao ? todasAsLinhas.some((l) => erroDeAlvos(l, edicao)) : false;
  const nomeVazio = ident ? ident.nome.trim() === '' : true;
  const erroDoNome = nomeVazio ? MENSAGEM_NOME_OBRIGATORIO : erroNome;
  const cargoTravado = Boolean(d && d.perfil.usuarios > 0);
  const modeloDe = (id: string) => todasAsLinhas.find((l) => l.id === id);

  const alteraEdicao = (fn: (e: EdicaoTabela) => EdicaoTabela) => {
    setRecusa(null);
    setEdicao((e) => fn(e ?? {}));
  };

  const direitaDa = (l: LinhaModelo) => {
    if (!edicao) return undefined;
    if (l.tipo === 'escopo' && l.niveis)
      return (
        <SeletorEscopo
          nome={`escopo-${l.id}`}
          rotulo={l.rotulo}
          niveis={l.niveis}
          valor={edicao[l.id]?.nivel ?? l.teto ?? 'carteira'}
          teto={l.teto}
          motivoTeto={l.motivoTeto}
          onChange={(n) => alteraEdicao((e) => escolherNivel(e, l.id, n))}
          testId={`permissao.${l.id}.nivel`}
        />
      );
    if (l.tipo === 'alcada' && l.niveis && l.marcada)
      return <SeletorEscopo nome={`nivel-${l.id}`} rotulo={l.rotulo} niveis={l.niveis} valor={edicao[l.id]?.nivel ?? 'ate_alcada'} desabilitado={!!l.trava} onChange={(n) => alteraEdicao((e) => escolherNivel(e, l.id, n))} testId={`permissao.${l.id}.nivel`} />;
    if (l.tipo === 'alvos' && l.marcada)
      return (
        <span className="inline-flex flex-wrap items-center gap-2 text-[13px] text-ink-2" data-testid={`permissao.${l.id}.alvos`}>
          De: {resumoDosAlvos(edicao[l.id]?.alvos, rotulos)}
          <button type="button" className="min-h-[44px] font-semibold text-accent-ink hover:underline" onClick={() => setAlvosDe(l.id)}>
            Mudar
          </button>
          {erroDeAlvos(l, edicao) && <span className="text-danger">{erroDeAlvos(l, edicao)}</span>}
        </span>
      );
    return undefined;
  };

  const doKit = (g: (typeof grupos)[number]): GrupoDaTabela => ({
    id: g.id,
    titulo: g.titulo,
    semLicenca: g.semLicenca,
    semCaixa: g.semCaixa,
    linhas: g.linhas.map((l) => ({
      id: l.id,
      rotulo: l.rotulo,
      marcada: l.marcada,
      trava: l.trava,
      semCaixa: l.tipo === 'escopo',
      descricao: l.motivoTeto,
      semEfeito: l.semEfeito,
      direita: direitaDa(l),
    })),
  });
  const visiveis = filtrarGruposPorBusca(grupos.map(doKit), busca);
  const abertosAgora = busca.trim() ? new Set(visiveis.map((g) => g.id)) : abertos;
  const alvoDaTela = alvosDe ? modeloDe(alvosDe) : undefined;
  const opcoesAlvo = (d?.alvos_possiveis ?? []).map((p) => ({ valor: p.codigo, rotulo: rotuloDoPerfil(p.codigo, { nome: p.nome }) }));
  const marcadosAlvo = (alvosDe && edicao?.[alvosDe]?.alvos) || [];

  const subtitulo = d ? (
    <span className="inline-flex items-center gap-2">
      <span>{d.perfil.nome}</span>
      {!d.perfil.ativo && <Badge tone="neutral">Inativo</Badge>}
      {mudancas > 0 && (
        <span role="status" aria-live="polite" data-testid="perfil.contagem">
          · {contagemNaoSalva(mudancas)}
        </span>
      )}
    </span>
  ) : undefined;

  const naoExiste = q.error instanceof ApiRequestError && q.error.status === 404;

  return (
    <>
      <JanelaCadastro<AbaEdicaoPerfil>
        open
        titulo="Editar perfil"
        subtitulo={subtitulo}
        tamanho="grande"
        abas={
          pronto
            ? {
                idBase: 'perfil-edicao',
                rotulo: 'Seções do perfil',
                valor: aba,
                onChange: setAba,
                itens: [
                  { id: 'permissoes', rotulo: 'Dados e permissões', testid: 'perfil.aba.permissoes' },
                  { id: 'copiar', rotulo: 'Copiar permissões', testid: 'perfil.aba.copiar' },
                  { id: 'historico', rotulo: 'Histórico', testid: 'perfil.aba.historico' },
                ],
              }
            : undefined
        }
        alterado={sujo}
        salvando={salvar.isPending}
        salvarDesligado={!pronto || !sujo || semAlvo || nomeVazio || ident?.cargo === ''}
        somenteLeitura={sem403 || q.isError || cat.isError}
        aoSalvar={() => {
          setRecusa(null);
          salvar.mutate();
        }}
        onClose={onClose}
        testId="perfil.edicao"
      >
        {sem403 || (q.isError && ehSemPermissao(q.error)) ? (
          <Notice tone="info">{SEM_PERMISSAO}</Notice>
        ) : q.isError || cat.isError ? (
          <ErrorBlock
            message={ehSemConexao(q.error ?? cat.error) ? SEM_CONEXAO : naoExiste ? 'Este perfil não existe mais.' : 'Não foi possível abrir o perfil. Tente de novo.'}
            onRetry={naoExiste ? undefined : () => void (q.isError ? q.refetch() : cat.refetch())}
          />
        ) : !pronto || !d || !edicao || !ident ? (
          <LoadingBlock label="Carregando o perfil…" />
        ) : (
          <>
            <PainelAba idBase="perfil-edicao" id="permissoes" ativo={aba === 'permissoes'} className="flex flex-col gap-4">
              <IdentificacaoDoPerfil
                nome={ident.nome}
                cargo={ident.cargo as never}
                cargoTravado={cargoTravado}
                erroNome={erroDoNome}
                onNome={(v) => {
                  setErroNome(null);
                  setIdent({ ...ident, nome: v });
                }}
                onCargo={(v) => setIdent({ ...ident, cargo: v })}
              />
              <TabelaPermissoes
                grupos={visiveis}
                abertos={abertosAgora}
                onAlternarAberto={(id) =>
                  setAbertos((a) => {
                    const n = new Set(a);
                    if (n.has(id)) n.delete(id);
                    else n.add(id);
                    return n;
                  })
                }
                onAlternarLinha={(id, marcada) => {
                  const l = modeloDe(id);
                  if (l) alteraEdicao((e) => alternarLinha(e, l, marcada));
                }}
                onMarcarVarias={(gid, m) => alteraEdicao((e) => aplicarMarcacoes(e, grupos.find((g) => g.id === gid)?.linhas ?? [], m))}
                aviso={autogestao ? AVISO_AUTOGESTAO : undefined}
                busca={busca}
                onBusca={setBusca}
              />
              {recusa && (
                <Notice tone="danger">
                  <span data-testid="perfil.erro">{recusa.join(' ')}</span>
                </Notice>
              )}
              {conflito && (
                <Notice tone="danger">
                  <span data-testid="perfil.conflito">Outra pessoa alterou este perfil enquanto você editava.</span>{' '}
                  <button
                    type="button"
                    className="min-h-[44px] font-semibold underline"
                    onClick={() => {
                      setConflito(false);
                      void q.refetch();
                    }}
                  >
                    Recarregar o perfil
                  </button>
                </Notice>
              )}
            </PainelAba>

            <PainelAba idBase="perfil-edicao" id="copiar" ativo={aba === 'copiar'} className="flex flex-col gap-4">
              <CopiarPermissoesSecao
                perfis={(lista.data ?? []).filter((p) => p.codigo !== codigo && p.ativo)}
                onCopiar={(origem) => {
                  alteraEdicao((e) => copiarDoPerfil(e, grupos, origem, d.teto_escopo));
                  setAba('permissoes');
                }}
              />
            </PainelAba>

            <PainelAba idBase="perfil-edicao" id="historico" ativo={aba === 'historico'} className="flex flex-col gap-4">
              {aba === 'historico' && <HistoricoDoPerfilSecao codigo={codigo} />}
            </PainelAba>
          </>
        )}
      </JanelaCadastro>

      {alvoDaTela && (
        <Dialog
          open
          title={alvoDaTela.rotulo}
          onClose={() => setAlvosDe(null)}
          footer={
            <Button variant="primary" onClick={() => setAlvosDe(null)}>
              Pronto
            </Button>
          }
        >
          <SeletorDePerfis
            nome={`alvos-${alvoDaTela.id}`}
            legenda="De quais perfis"
            opcoes={opcoesAlvo}
            marcados={marcadosAlvo}
            todos={{ rotulo: ROTULO_ALVO_TODOS }}
            onChange={(valor) => alteraEdicao((e) => marcarAlvos(e, alvoDaTela.id, alternarMarcado(marcadosAlvo, valor, [ALVO_TODOS_PERFIS, ...opcoesAlvo.map((o) => o.valor)])))}
          />
        </Dialog>
      )}
    </>
  );
}

// ---------------------------------------------------------------- copiar de outro perfil (seção na aba)

function CopiarPermissoesSecao({ perfis, onCopiar }: { perfis: PerfilResumoV2[]; onCopiar: (origem: OrigemDaCopia) => void }) {
  const [origem, setOrigem] = useState('');
  const modelos = useModelosDePerfil();
  const copiar = useMutation({
    mutationFn: async (): Promise<OrigemDaCopia> => {
      const de = origemDoValor(origem);
      const modelo = de && 'modelo' in de ? modelos.data?.find((m) => m.modelo === de.modelo) : undefined;
      return modelo ?? PerfilDetalheV2Schema.parse(await api(`/core/perfis/${de && 'perfil' in de ? de.perfil : ''}`));
    },
    onSuccess: (dados) => {
      onCopiar(dados);
      setOrigem('');
    },
  });
  return (
    <div className="flex flex-col gap-4" data-testid="perfil.copiar">
      <p className="m-0 text-[15px] text-ink">As caixas marcadas trocam pelas do perfil escolhido. Salve ao final para aplicar.</p>
      <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink">
        Perfil de origem
        <SeletorDeOrigem valor={origem} onChange={setOrigem} perfis={perfis} modelos={modelos.data ?? []} vazio="Escolha um perfil…" rotulo="Perfil de origem" testId="perfil.copiar.origem" />
      </label>
      {copiar.isError && <Notice tone="danger">{ehSemConexao(copiar.error) ? SEM_CONEXAO : errorMessage(copiar.error)}</Notice>}
      <div className="flex items-center gap-2">
        <Button variant="primary" disabled={!origem || copiar.isPending} onClick={() => copiar.mutate()} data-testid="perfil.copiar.confirmar">
          {copiar.isPending ? 'Copiando…' : 'Aplicar cópia'}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- histórico (seção na aba)

function HistoricoDoPerfilSecao({ codigo }: { codigo: string }) {
  const fuso = useMe().data.tenant.timezone;
  const [antes, setAntes] = useState<string | null>(null);
  const [itens, setItens] = useState<PerfilHistoricoItemV2[]>([]);
  const q = useQuery({
    queryKey: ['core', 'perfis', codigo, 'historico', antes],
    queryFn: async () => PerfilHistoricoRespostaV2Schema.parse(await api(`/core/perfis/${codigo}/historico${antes ? `?antes=${encodeURIComponent(antes)}` : ''}`)),
  });
  useEffect(() => {
    if (q.data) setItens((atual) => (antes ? [...atual, ...q.data.itens.filter((i) => !atual.some((a) => a.id === i.id))] : q.data.itens));
  }, [q.data, antes]);

  if (q.isPending && itens.length === 0) return <LoadingBlock />;
  if (q.isError) return <ErrorBlock message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  if (itens.length === 0) return <p className="text-[13px] text-ink-2" data-testid="perfil.historico.vazio">Nada mudou neste perfil desde que foi criado.</p>;
  return (
    <div className="flex flex-col gap-4" data-testid="perfil.historico">
      {itens.map((i) => {
        const frases = i.acao === 'perfil.criar' ? ['Perfil criado.'] : frasesDoHistorico(i, (c) => rotuloDaPermissao(c));
        return (
          <div key={i.id} className="flex flex-col gap-1 border-b border-line pb-3">
            <strong className="text-[13px]">
              {formatDateTimeFull(i.em, fuso)} · {i.usuario_nome ?? 'Sistema'}
            </strong>
            {frases.map((t) => (
              <span key={t} className="text-[13px]">
                {t}
              </span>
            ))}
          </div>
        );
      })}
      {q.data?.proximo && (
        <div>
          <Button onClick={() => setAntes(q.data.proximo)} disabled={q.isFetching}>
            Mostrar mais
          </Button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- página

function PerfisConteudo() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const podeGerir = usePode('perfil.gerir');
  const codigo = perfilEmEdicao(params);
  const novo = !codigo && novoPerfilAberto(params);
  if (!podeGerir) return <Notice tone="info">{SEM_PERMISSAO}</Notice>;

  const abrirNovo = () => router.replace(urlDaJanelaDePerfil(pathname, params, { tipo: 'novo' }), { scroll: false });
  const abrirEdicao = (alvo: string) => router.replace(urlDaJanelaDePerfil(pathname, params, { tipo: 'editar', codigo: alvo }), { scroll: false });
  const fechar = () => router.replace(urlDaJanelaDePerfil(pathname, params, { tipo: 'fechar' }), { scroll: false });

  return (
    <>
      <ListaDePerfis onAbrirNovo={abrirNovo} onAbrirEdicao={abrirEdicao} />
      {novo && <NovoPerfil onClose={fechar} onCriado={abrirEdicao} />}
      {codigo && <EdicaoDoPerfil key={codigo} codigo={codigo} onClose={fechar} />}
    </>
  );
}

export function PerfisPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Carregando perfis…" />}>
      <PerfisConteudo />
    </Suspense>
  );
}
