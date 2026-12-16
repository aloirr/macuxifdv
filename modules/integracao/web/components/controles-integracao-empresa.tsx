'use client';

import './integracoes-rest.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { EscopoApiRestFdv } from '@macuxi/platform-sdk';
import {
  Button,
  Dialog,
  ErrorBlock,
  LoadingBlock,
  MenuAcoes,
  Notice,
  RodapeFixo,
  useCopiarSegredo,
  useToast,
  type AcaoDoMenu,
  type ResultadoDaCopia,
} from '@macuxi/ui/web';
import {
  ENTIDADES,
  type ConectorResumo,
  type ConexaoErpRestEntrada,
  type ConexaoErpRestTesteResultado,
  type EmpresaModoAlterarEntrada,
  type EmpresaModoResumo,
  type Entidade,
} from '../../contracts';
import {
  CAMINHO_GUIA_CONECTOR_PDF_FDV,
  contarIntegracoesFdvTexto,
  escoposEfetivosDaCredencial,
  filtrarChavesFdv,
  formatarInstanteFdv,
  mapearEscoposParaTopologiaHub,
  mascararChaveFdv,
  nomeSoftwareDaCredencial,
  situacaoChaveFdv,
  tipoIntegracaoFdv,
  type FiltroSituacaoFdv,
} from '../lib/api-rest-fdv';
import type { ClienteIntegracao } from '../lib/cliente';
import type { servicoIntegracaoDaEmpresa } from '../lib/empresa-integracao';
import { chaveDoCacheIntegracao } from '../lib/queries';
import { ModalChaveApiFdv, type ModoModalChaveApiFdv } from './modal-chave-api-fdv';
import { ModalChaveGeradaFdv, type DadosChaveUnicaFdv } from './modal-chave-gerada-fdv';
import { ModalConexaoErpFdv } from './modal-conexao-erp-fdv';
import { PainelCompatMaxPedido } from './painel-compat-maxpedido';
import { PainelConexaoErpFdv } from './painel-conexao-erp-fdv';

export type AbaModoIntegracaoEmpresa = 'api' | 'api_erp' | 'conector' | 'compat_maxpedido';

export interface ControlesIntegracaoEmpresaProps {
  operacoes: ReturnType<typeof servicoIntegracaoDaEmpresa>;
  monitor: ClienteIntegracao;
  /** Chave pública da sessão composta pela origem, empresa e usuário; a mudança descarta segredos e edições da sessão anterior. */
  escopo: string;
  chaveConsulta?: readonly string[];
  fuso?: string;
  podeCopiar: boolean;
  aoCopiar: (id: string, senha: string) => Promise<ResultadoDaCopia>;
  mensagemDoErro: (erro: unknown) => string;
  /** Nome da empresa exibido abaixo do título. */
  empresaNome?: string | null;
  /** Código da empresa exibido ao lado do nome (`Nome · CÓDIGO`). */
  empresaCodigo?: string | null;
  /** @deprecated O link temporário do instalador vai dentro do próprio Guia do Conector (PDF). Mantido opcional para compatibilidade entre PRs. */
  baixarConector?: ReactNode;
  /** Seção preservada do Monitor de sincronização (opcional; entidades ficam dentro do modal Endpoints via `conteudoEntidades`). */
  secaoMonitor?: ReactNode;
  /** Entidades e cargas exibidas dentro do modal Endpoints de cada integração. */
  conteudoEntidades?: ReactNode | ((conector: ConectorResumo) => ReactNode);
  /** Ação customizada para baixar o Guia do Conector (PDF com o link temporário real do instalador); fallback = link público. */
  acaoGuiaConector?: ReactNode;
  /** Handler opcional para download do Guia da API (PDF) dentro do modal Endpoints. */
  aoBaixarGuiaApi?: () => void;
  /** Handler opcional para download do pacote pronto `views-winthor.sql` (ADR 0092). */
  aoBaixarViewsWinthor?: () => void;
  /** Ações exclusivas de plataforma (ex.: Zerar dados) posicionadas no rodapé único da página (somente super_admin). */
  slotAcoesPlataforma?: ReactNode;
  /** Aba inicial selecionada (padrão: `'api'`). */
  abaInicial?: AbaModoIntegracaoEmpresa;
  /** @deprecated Removido da interface (cliente usa apenas o Guia da API em PDF dentro do modal Endpoints). */
  aoBaixarOpenApi?: () => void;
}

const MODO_PADRAO_FALLBACK: EmpresaModoResumo = {
  modo: 'hub_proprio',
  origem: 'padrao',
  alterado_em: null,
  alterado_por_usuario_id: null,
  motivo: null,
  virada_iniciada_em: null,
  virada_concluida_em: null,
  ultima_reconciliacao_em: null,
  reconciliacao_ok: false,
  transicoes_permitidas: ['em_virada_validacao'],
};

function entidadesLivres(conectores: readonly ConectorResumo[], ignorarId?: string): Entidade[] {
  const ocupadas = new Set(conectores.filter((c) => c.ativo && c.id !== ignorarId).flatMap((c) => c.entidades));
  return ENTIDADES.filter((e) => !ocupadas.has(e));
}

/**
 * Tela `Empresa › Integração` padrão e 100% agnóstica:
 * - 4 abas padrão com sublinhado Azul Noite `#1E3350`:
 *   `API do FDV` · `API do ERP` · `Conector local` · `Compatibilidade ERP legado`;
 * - Tabela Padrão Modelo 1 (Corporativo Denso) em `API do FDV`;
 * - Conexão agnóstica em `API do ERP` (URL HTTPS + chave/token de qualquer ERP via REST, sem botão `+ Novo` no rodapé);
 * - Zero badge verde decorativo, zero presets, zero vínculo com ERP específico.
 */
export function ControlesIntegracaoEmpresa(props: ControlesIntegracaoEmpresaProps) {
  return <ConteudoIntegracaoEmpresa key={props.escopo} {...props} />;
}

function ConteudoIntegracaoEmpresa({
  operacoes,
  monitor,
  escopo,
  chaveConsulta,
  fuso = 'America/Manaus',
  podeCopiar,
  aoCopiar,
  mensagemDoErro,
  empresaNome,
  empresaCodigo,
  secaoMonitor,
  conteudoEntidades,
  acaoGuiaConector,
  aoBaixarGuiaApi,
  aoBaixarViewsWinthor,
  slotAcoesPlataforma,
  abaInicial = 'api',
}: ControlesIntegracaoEmpresaProps) {
  const qc = useQueryClient();
  const toast = useToast();

  const chaveConectores = chaveConsulta ?? (['integracao', escopo, 'conectores'] as const);
  const chaveModo = ['integracao', escopo, 'modo'] as const;
  const chaveConexaoErp = ['integracao', escopo, 'conexao-erp'] as const;

  const [abaAtiva, setAbaAtiva] = useState<AbaModoIntegracaoEmpresa>(abaInicial);
  const [busca, setBusca] = useState('');
  const [situacaoFiltro, setSituacaoFiltro] = useState<FiltroSituacaoFdv>('todos');
  const [consulta, setConsulta] = useState<string | null>(null);
  const avisoConsulta = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (consulta && window.matchMedia('(max-width: 800px)').matches) {
      avisoConsulta.current?.scrollIntoView({ block: 'center' });
    }
  }, [consulta]);
  const [erroInline, setErroInline] = useState<string | null>(null);
  const [modalChave, setModalChave] = useState<{ modo: ModoModalChaveApiFdv; alvo: ConectorResumo | null } | null>(null);
  const [chaveUnica, setChaveUnica] = useState<DadosChaveUnicaFdv | null>(null);
  const [rotacionarAlvo, setRotacionarAlvo] = useState<ConectorResumo | null>(null);
  const [revogarAlvo, setRevogarAlvo] = useState<ConectorResumo | null>(null);
  const [modalConectorAberto, setModalConectorAberto] = useState(false);
  const [modalConexaoErpAberto, setModalConexaoErpAberto] = useState(false);
  const [resultadoTesteErp, setResultadoTesteErp] = useState<ConexaoErpRestTesteResultado | null>(null);
  const [agindo, setAgindo] = useState(false);

  const qConectores = useQuery({
    queryKey: chaveConectores,
    queryFn: ({ signal }) => operacoes.listar(signal),
  });

  const qModo = useQuery({
    queryKey: chaveModo,
    queryFn: ({ signal }) => operacoes.lerModo(signal),
    enabled: abaAtiva === 'api_erp',
  });

  const qConexaoErp = useQuery({
    queryKey: chaveConexaoErp,
    queryFn: ({ signal }) => operacoes.lerConexaoErp(signal),
    enabled: abaAtiva === 'api_erp',
  });

  const copiarAlvoRef = useRef<ConectorResumo | null>(null);
  const copiaSegredo = useCopiarSegredo({
    aoCopiar: (senha) => {
      const alvo = copiarAlvoRef.current;
      return alvo ? aoCopiar(alvo.id, senha) : Promise.resolve({ recusa: 'indisponivel' });
    },
    testId: 'integracao.chave-copiavel',
  });

  const todos = qConectores.data ?? [];
  const visiveis = filtrarChavesFdv(todos, busca, situacaoFiltro);

  const invalidarTudo = () => {
    setConsulta(null);
    void qc.invalidateQueries({ queryKey: chaveConectores });
    void qc.invalidateQueries({ queryKey: chaveModo });
    void qc.invalidateQueries({ queryKey: chaveConexaoErp });
    void qc.invalidateQueries({ queryKey: chaveDoCacheIntegracao(monitor.escopo) });
  };

  const acaoCopiarChave = (c: ConectorResumo) => {
    if (!podeCopiar || !c.ativo || !c.chave_copiavel || !c.chave) return null;
    return () => {
      copiarAlvoRef.current = c;
      copiaSegredo.abrir();
    };
  };

  const consultarSituacao = async (c: ConectorResumo) => {
    setConsulta(null);
    const resultado = await qConectores.refetch();
    if (resultado.isError) return; // O ErrorBlock já oferece a repetição da consulta.
    const atual = resultado.data?.find((item) => item.id === c.id);
    if (!atual) {
      setConsulta('Integração não encontrada.');
      return;
    }
    const contato = atual.ultimo_sinal_em
      ? `Último contato em ${formatarInstanteFdv(atual.ultimo_sinal_em, fuso)}.`
      : 'Nenhum contato registrado.';
    const situacao = situacaoChaveFdv(atual);
    const chave = situacao.codigo === 'sem_chave' ? situacao.rotulo : `Chave ${situacao.rotulo.toLowerCase()}`;
    setConsulta(`${nomeSoftwareDaCredencial(atual)} · ${chave}. ${contato} A conexão atual não foi testada.`);
  };

  const confirmarRotacao = async () => {
    if (!rotacionarAlvo || agindo) return;
    const alvo = rotacionarAlvo;
    setAgindo(true);
    setErroInline(null);
    try {
      const nova = await operacoes.gerarChave(alvo.id);
      setRotacionarAlvo(null);
      setChaveUnica({
        tipo: 'chave_rotacionada',
        software: nomeSoftwareDaCredencial(alvo),
        codigo: nova.conector_id,
        chave: nova.chave,
        escopos: nova.escopos ?? escoposEfetivosDaCredencial(alvo),
      });
      invalidarTudo();
    } catch (erro) {
      setRotacionarAlvo(null);
      setErroInline(`${nomeSoftwareDaCredencial(alvo)}: ${mensagemDoErro(erro)}`);
    } finally {
      setAgindo(false);
    }
  };

  const confirmarRevogacao = async () => {
    if (!revogarAlvo || agindo) return;
    const alvo = revogarAlvo;
    setAgindo(true);
    setErroInline(null);
    try {
      await operacoes.atualizar(alvo.id, { ativo: false });
      setRevogarAlvo(null);
      toast('success', 'Integração revogada.');
      invalidarTudo();
    } catch (erro) {
      setRevogarAlvo(null);
      setErroInline(`${nomeSoftwareDaCredencial(alvo)}: ${mensagemDoErro(erro)}`);
    } finally {
      setAgindo(false);
    }
  };

  const reativarChave = async (alvo: ConectorResumo) => {
    if (agindo) return;
    setAgindo(true);
    setErroInline(null);
    try {
      const escopos = escoposEfetivosDaCredencial(alvo);
      const nome = nomeSoftwareDaCredencial(alvo);
      const livres = entidadesLivres(todos, alvo.id);
      const topologia = mapearEscoposParaTopologiaHub(escopos, livres);
      const nova = await operacoes.reativar(alvo.id, {
        entidades: topologia.entidades,
        recebe_pedidos: topologia.recebe_pedidos,
        escopos,
        nome,
      });
      setChaveUnica({
        tipo: 'chave_rotacionada',
        software: nome,
        codigo: nova.conector_id,
        chave: nova.chave,
        escopos: nova.escopos ?? escopos,
      });
      invalidarTudo();
    } catch (erro) {
      setErroInline(`${nomeSoftwareDaCredencial(alvo)}: ${mensagemDoErro(erro)}`);
    } finally {
      setAgindo(false);
    }
  };

  const salvarConexaoErp = async (
    entrada: ConexaoErpRestEntrada,
    opcoes: { testarAposSalvar: boolean },
  ) => {
    setErroInline(null);
    const salvo = await operacoes.salvarConexaoErp(entrada);
    setModalConexaoErpAberto(false);
    invalidarTudo();

    if (salvo.webhook_segredo_gerado) {
      setChaveUnica({
        tipo: 'webhook_segredo',
        software: 'API do ERP',
        codigo: salvo.conexao.conector_id,
        chave: salvo.webhook_segredo_gerado,
        urlWebhook: salvo.conexao.webhook_url ?? qConexaoErp.data?.webhook_url ?? null,
      });
    } else {
      toast('success', 'Conexão com API do ERP salva.');
    }

    if (opcoes.testarAposSalvar) {
      setAgindo(true);
      try {
        const diag = await operacoes.testarConexaoErp();
        setResultadoTesteErp(diag);
        invalidarTudo();
      } catch (erro) {
        setErroInline(mensagemDoErro(erro));
      } finally {
        setAgindo(false);
      }
    }
  };

  const testarConexaoErp = async () => {
    if (agindo) return;
    setAgindo(true);
    setErroInline(null);
    try {
      const diag = await operacoes.testarConexaoErp();
      setResultadoTesteErp(diag);
      invalidarTudo();
    } catch (erro) {
      setErroInline(mensagemDoErro(erro));
    } finally {
      setAgindo(false);
    }
  };

  const rotacionarWebhookErp = async () => {
    if (agindo) return;
    setAgindo(true);
    setErroInline(null);
    try {
      const rot = await operacoes.rotacionarWebhookErp();
      invalidarTudo();
      if (rot.webhook_segredo_gerado) {
        setChaveUnica({
          tipo: 'webhook_segredo',
          software: 'API do ERP',
          codigo: rot.conexao.conector_id,
          chave: rot.webhook_segredo_gerado,
          urlWebhook: rot.conexao.webhook_url ?? qConexaoErp.data?.webhook_url ?? null,
          rotacaoExpiraEm: rot.rotacao_expira_em ?? rot.conexao.webhook_rotacao_expira_em ?? null,
        });
      } else {
        toast('success', 'Segredo de webhook rotacionado.');
      }
    } catch (erro) {
      setErroInline(mensagemDoErro(erro));
    } finally {
      setAgindo(false);
    }
  };

  const desativarConexaoErp = async () => {
    if (agindo) return;
    setAgindo(true);
    setErroInline(null);
    try {
      await operacoes.desativarConexaoErp();
      setResultadoTesteErp(null);
      toast('success', 'Conexão com API do ERP desativada.');
      invalidarTudo();
    } catch (erro) {
      setErroInline(mensagemDoErro(erro));
    } finally {
      setAgindo(false);
    }
  };

  const alterarModoEmpresa = async (entrada: EmpresaModoAlterarEntrada) => {
    if (agindo) return;
    setAgindo(true);
    setErroInline(null);
    try {
      await operacoes.alterarModo(entrada);
      toast('success', 'Modo de integração atualizado.');
      invalidarTudo();
    } catch (erro) {
      setErroInline(mensagemDoErro(erro));
    } finally {
      setAgindo(false);
    }
  };

  const acoesDaLinha = (c: ConectorResumo): AcaoDoMenu[] => {
    const itens: AcaoDoMenu[] = [{
      id: 'endpoints',
      rotulo: 'Endpoints',
      desligada: agindo,
      testId: `integracao.endpoints.${c.conector_id}`,
      aoEscolher: () => setModalChave({ modo: 'endpoints', alvo: c }),
    }];
    if (!c.ativo) {
      itens.push({
        id: 'reativar',
        rotulo: 'Reativar',
        desligada: agindo,
        testId: `integracao.reativar.${c.conector_id}`,
        aoEscolher: () => void reativarChave(c),
      });
      return itens;
    }
    const copiar = acaoCopiarChave(c);
    if (copiar) {
      itens.push({
        id: 'copiar-chave',
        rotulo: 'Copiar chave',
        desligada: agindo,
        testId: `integracao.copiar-chave-linha.${c.conector_id}`,
        aoEscolher: copiar,
      });
    }
    itens.push(
      {
        id: 'consultar-situacao',
        rotulo: 'Consultar situação',
        desligada: agindo || qConectores.isFetching,
        aoEscolher: () => void consultarSituacao(c),
      },
      {
        id: 'trocar-chave',
        rotulo: 'Trocar chave',
        desligada: agindo,
        testId: `integracao.trocar-chave.${c.conector_id}`,
        aoEscolher: () => setRotacionarAlvo(c),
      },
      {
        id: 'revogar',
        rotulo: 'Revogar',
        perigo: true,
        desligada: agindo,
        testId: `integracao.revogar.${c.conector_id}`,
        aoEscolher: () => setRevogarAlvo(c),
      },
    );
    return itens;
  };

  const renderSituacao = (c: ConectorResumo) => {
    const st = situacaoChaveFdv(c);
    return st.mostrarSelo && st.classeSelo ? (
      <span className={`selo-rest ${st.classeSelo}`}>{st.rotulo}</span>
    ) : (
      <span className="situacao-ativa-texto">{st.rotulo}</span>
    );
  };

  return (
    <div className="integracao-fdv-rest" data-testid="integracao.aba">
      {empresaNome && (
        <p className="contexto-empresa-rest" data-testid="integracao.contexto-empresa">
          {empresaNome}
          {empresaCodigo ? (
            <>
              {' · '}
              <span className="mono-rest">{empresaCodigo}</span>
            </>
          ) : null}
        </p>
      )}

      <nav
        className="mx-abas-modo-integracao"
        role="tablist"
        aria-label="Modo de integração da empresa"
        data-testid="integracao.abas-modo"
      >
        <button
          type="button"
          role="tab"
          aria-selected={abaAtiva === 'api' && !modalConectorAberto}
          className="mx-aba-modo-btn"
          data-testid="integracao.aba-api"
          onClick={() => setAbaAtiva('api')}
        >
          API do FDV
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={abaAtiva === 'api_erp' && !modalConectorAberto}
          className="mx-aba-modo-btn"
          data-testid="integracao.aba-api-erp"
          onClick={() => setAbaAtiva('api_erp')}
        >
          API do ERP
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={modalConectorAberto}
          className="mx-aba-modo-btn"
          data-testid="integracao.aba-conector"
          onClick={() => setModalConectorAberto(true)}
        >
          Conector local
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={abaAtiva === 'compat_maxpedido' && !modalConectorAberto}
          className="mx-aba-modo-btn"
          data-testid="integracao.aba-compat-maxpedido"
          onClick={() => setAbaAtiva('compat_maxpedido')}
        >
          Compatibilidade ERP legado
        </button>
      </nav>

      {abaAtiva === 'compat_maxpedido' ? (
        <PainelCompatMaxPedido
          escopo={escopo}
          operacoes={operacoes}
          fuso={fuso}
          mensagemDoErro={mensagemDoErro}
          aoBaixarViewsWinthor={aoBaixarViewsWinthor}
        />
      ) : abaAtiva === 'api_erp' ? (
        <div className="flex min-w-0 flex-col gap-4" data-testid="integracao.aba-conteudo-api-erp">
          {erroInline && (
            <Notice tone="danger" onClose={() => setErroInline(null)}>
              {erroInline}
            </Notice>
          )}
          {qModo.isPending || qConexaoErp.isPending ? (
            <LoadingBlock label="Carregando conexão com API do ERP…" />
          ) : qModo.isError ? (
            <ErrorBlock message={mensagemDoErro(qModo.error)} onRetry={() => void qModo.refetch()} />
          ) : qConexaoErp.isError ? (
            <ErrorBlock message={mensagemDoErro(qConexaoErp.error)} onRetry={() => void qConexaoErp.refetch()} />
          ) : (
            <PainelConexaoErpFdv
              modoInfo={qModo.data ?? MODO_PADRAO_FALLBACK}
              conexao={qConexaoErp.data?.conexao ?? null}
              webhookUrlCaminho={qConexaoErp.data?.webhook_url ?? null}
              fuso={fuso}
              resultadoTeste={resultadoTesteErp}
              agindo={agindo}
              aoAbrirConfigurar={() => setModalConexaoErpAberto(true)}
              aoTestar={testarConexaoErp}
              aoRotacionarWebhook={rotacionarWebhookErp}
              aoDesativar={desativarConexaoErp}
              aoAlterarModo={alterarModoEmpresa}
            />
          )}
          <RodapeFixo testId="empresa-integracao.rodape" rotulo="Ações da integração">
            <Button
              variant="secondary"
              data-testid="empresa-integracao.atualizar"
              disabled={qModo.isFetching || qConexaoErp.isFetching}
              onClick={() => {
                void Promise.all([qModo.refetch(), qConexaoErp.refetch()]);
              }}
            >
              {qModo.isFetching || qConexaoErp.isFetching ? 'Atualizando…' : 'Atualizar'}
            </Button>
            {slotAcoesPlataforma}
          </RodapeFixo>
        </div>
      ) : (
        <>
          <section className="flex min-w-0 flex-col gap-4" aria-label="Integrações configuradas" data-testid="integracao.painel-modo-api">
            {erroInline && (
              <Notice tone="danger" onClose={() => setErroInline(null)}>
                {erroInline}
              </Notice>
            )}

            <div className="barra-filtros-rest" role="search">
              <input
                type="search"
                className="campo-inline-rest"
                data-testid="integracao.busca"
                value={busca}
                placeholder="Buscar por nome do software ou código..."
                aria-label="Buscar integração"
                onChange={(ev) => {
                  setConsulta(null);
                  setBusca(ev.target.value);
                }}
              />
              <select
                className="campo-inline-rest"
                data-testid="integracao.filtro-situacao"
                value={situacaoFiltro}
                aria-label="Filtrar por situação"
                onChange={(ev) => {
                  setConsulta(null);
                  setSituacaoFiltro(ev.target.value as FiltroSituacaoFdv);
                }}
              >
                <option value="todos">Todas as situações</option>
                <option value="ativa">Somente ativas</option>
                <option value="inativa">Somente inativas</option>
              </select>
              <span className="contador-lista-rest" data-testid="integracao.contador">
                {contarIntegracoesFdvTexto(visiveis)}
              </span>
            </div>

            {consulta && !qConectores.isError && (
              <div ref={avisoConsulta}>
                <Notice tone="warning" onClose={() => setConsulta(null)}>
                  {consulta}
                </Notice>
              </div>
            )}

            {qConectores.isPending ? (
              <LoadingBlock label="Buscando integrações…" />
            ) : qConectores.isError ? (
              <ErrorBlock message={mensagemDoErro(qConectores.error)} onRetry={() => void qConectores.refetch()} />
            ) : visiveis.length === 0 ? (
              <div className="vazio-integracoes-rest" data-testid="integracao.vazio">
                <p>
                  {todos.length === 0
                    ? 'Nenhuma integração configurada ainda. Clique em "+ Novo" no rodapé para começar.'
                    : 'Nenhuma integração encontrada com este filtro.'}
                </p>
              </div>
            ) : (
              <div data-testid="integracao.lista-chaves" className="min-w-0">
                {/* Tabela Padrão Modelo 1 — Corporativo Denso em todas as larguras */}
                <div className="cartao-tabela-fdv">
                  <div className="tabela-rolavel-fdv">
                    <table className="tabela-integracoes-fdv" data-testid="integracao.tabela">
                      <caption className="sr-only">Integrações configuradas</caption>
                      <thead>
                        <tr>
                          <th scope="col">Sistema</th>
                          <th scope="col">Tipo</th>
                          <th scope="col">Código</th>
                          <th scope="col">Chave</th>
                          <th scope="col">Último contato</th>
                          <th scope="col">Situação da chave</th>
                          <th scope="col">Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visiveis.map((c) => {
                          const nomeSoftware = nomeSoftwareDaCredencial(c);
                          return (
                            <tr
                              key={c.id}
                              data-testid={`integracao.linha.${c.conector_id}`}
                              data-codigo={c.conector_id}
                            >
                              <td>
                                <span className="sistema-nome-rest">{nomeSoftware}</span>
                              </td>
                              <td><span className="tipo-integracao-rest">{tipoIntegracaoFdv(c)}</span></td>
                              <td className="mono-rest sem-quebra">{c.conector_id}</td>
                              <td className="mono-rest sem-quebra">{mascararChaveFdv(c.chave?.prefixo)}</td>
                              <td className="num-rest sem-quebra">{formatarInstanteFdv(c.ultimo_sinal_em, fuso)}</td>
                              <td className="sem-quebra">{renderSituacao(c)}</td>
                              <td>
                                <MenuAcoes
                                  variante="linha"
                                  rotulo={`Ações de ${nomeSoftware}`}
                                  nome={nomeSoftware}
                                  testId={`integracao.acoes.${c.conector_id}`}
                                  acoes={acoesDaLinha(c)}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Seção preservada: Monitor de sincronização (R5) */}
          {secaoMonitor}

          {/* Barra única no rodapé da área útil (somente na aba API do FDV) */}
          <RodapeFixo testId="integracao.rodape-pagina" rotulo="Ações da página">
            <Button
              variant="primary"
              data-testid="integracao.nova-chave"
              onClick={() => setModalChave({ modo: 'criar', alvo: null })}
            >
              + Novo
            </Button>
            <Button
              variant="secondary"
              data-testid="integracao.abrir-baixar-conector"
              onClick={() => setModalConectorAberto(true)}
            >
              Baixar Conector
            </Button>
            <Button
              variant="secondary"
              data-testid="empresa-integracao.atualizar"
              disabled={qConectores.isFetching}
              onClick={() => {
                setConsulta(null);
                void qConectores.refetch();
                void qc.refetchQueries({ queryKey: chaveDoCacheIntegracao(monitor.escopo), type: 'active' });
              }}
            >
              {qConectores.isFetching ? 'Atualizando…' : 'Atualizar'}
            </Button>
            {slotAcoesPlataforma}
          </RodapeFixo>
        </>
      )}

      {/* Modal Configurar / Editar conexão com API do ERP */}
      {modalConexaoErpAberto && (
        <ModalConexaoErpFdv
          key={qConexaoErp.data?.conexao?.id ?? 'nova-conexao-erp'}
          conexaoInicial={qConexaoErp.data?.conexao ?? null}
          webhookUrlCaminho={qConexaoErp.data?.webhook_url ?? null}
          mensagemDoErro={mensagemDoErro}
          aoSalvar={salvarConexaoErp}
          aoFechar={() => setModalConexaoErpAberto(false)}
        />
      )}

      {/* Modal Nova integração / Editar / Endpoints */}
      {modalChave && (
        <ModalChaveApiFdv
          key={`${modalChave.modo}:${modalChave.alvo?.id ?? 'novo'}`}
          modo={modalChave.modo}
          conectorInicial={modalChave.alvo}
          entidadesLivres={entidadesLivres(todos, modalChave.alvo?.id)}
          conteudoEntidades={
            modalChave.modo === 'endpoints' && modalChave.alvo
              ? typeof conteudoEntidades === 'function'
                ? conteudoEntidades(modalChave.alvo)
                : conteudoEntidades
              : undefined
          }
          aoBaixarGuiaApi={aoBaixarGuiaApi}
          mensagemDoErro={mensagemDoErro}
          aoCopiarChave={modalChave.modo === 'endpoints' && modalChave.alvo ? acaoCopiarChave(modalChave.alvo) : null}
          aoCriar={async (entrada) => {
            const criado = await operacoes.criar(entrada);
            setModalChave(null);
            setChaveUnica({
              tipo: 'chave_criada',
              software: entrada.nome,
              codigo: criado.chave.conector_id,
              chave: criado.chave.chave,
              escopos: criado.chave.escopos ?? entrada.escopos,
            });
            invalidarTudo();
            return criado;
          }}
          aoEditar={async (
            id,
            entrada: {
              nome: string;
              nome_credencial: string;
              escopos: EscopoApiRestFdv[];
              entidades: Entidade[];
              recebe_pedidos: boolean;
            },
          ) => {
            const atualizado = await operacoes.atualizar(id, entrada);
            setModalChave(null);
            toast('success', 'Integração atualizada.');
            invalidarTudo();
            return atualizado;
          }}
          aoFechar={() => setModalChave(null)}
        />
      )}

      {/* Modal Chave gerada — exibida uma única vez */}
      {chaveUnica && (
        <ModalChaveGeradaFdv key={chaveUnica.chave} dados={chaveUnica} fuso={fuso} aoFechar={() => setChaveUnica(null)} />
      )}

      {/* Confirmação de Trocar chave */}
      <Dialog
        open={rotacionarAlvo !== null}
        title={rotacionarAlvo ? `Trocar chave · ${nomeSoftwareDaCredencial(rotacionarAlvo)}` : ''}
        largura="padrao"
        onClose={() => !agindo && setRotacionarAlvo(null)}
        footer={
          <div className="mx-rest-rodape">
            <button
              type="button"
              className="mx-botao"
              data-testid="integracao.confirmar-trocar-chave"
              disabled={agindo}
              onClick={() => void confirmarRotacao()}
            >
              Trocar chave
            </button>
            <button
              type="button"
              className="mx-botao-secundario botao-direita"
              disabled={agindo}
              onClick={() => setRotacionarAlvo(null)}
            >
              Cancelar
            </button>
          </div>
        }
      >
        <div className="mx-rest-modal">
          <p className="m-0 text-[13px] text-ink-2">
            Uma nova chave será gerada imediatamente e exibida uma única vez. A chave anterior segue aceita durante a
            janela de convivência para você atualizar o software integrado sem interrupção.
          </p>
        </div>
      </Dialog>

      {/* Confirmação de Revogar integração */}
      <Dialog
        open={revogarAlvo !== null}
        title={revogarAlvo ? `Revogar integração · ${nomeSoftwareDaCredencial(revogarAlvo)}` : ''}
        largura="padrao"
        onClose={() => !agindo && setRevogarAlvo(null)}
        footer={
          <div className="mx-rest-rodape">
            <button
              type="button"
              className="mx-botao-secundario"
              disabled={agindo}
              onClick={() => setRevogarAlvo(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="mx-botao-destrutivo botao-direita"
              data-testid="integracao.confirmar-revogar"
              disabled={agindo}
              onClick={() => void confirmarRevogacao()}
            >
              Revogar
            </button>
          </div>
        }
      >
        <div className="mx-rest-modal">
          <Notice tone="warning">
            As chamadas autenticadas com esta chave passarão a ser recusadas imediatamente e as bases liberadas ficam
            disponíveis para outra integração.
          </Notice>
        </div>
      </Dialog>

      {/* Modal Conector local — link temporário do instalador vai dentro do próprio PDF */}
      <Dialog
        open={modalConectorAberto}
        title="Conector local"
        largura="media"
        onClose={() => setModalConectorAberto(false)}
        footer={
          <div className="mx-rest-rodape">
            {acaoGuiaConector ?? (
              <a
                href={CAMINHO_GUIA_CONECTOR_PDF_FDV}
                target="_blank"
                rel="noopener noreferrer"
                className="mx-botao"
                data-testid="integracao.guia-conector"
              >
                Baixar Guia do Conector (PDF)
              </a>
            )}
            <button
              type="button"
              className="mx-botao-secundario botao-direita"
              onClick={() => setModalConectorAberto(false)}
            >
              Fechar
            </button>
          </div>
        }
      >
        <div className="mx-rest-modal" data-testid="integracao.modal-baixar-conector">
          <ol className="m-0 list-decimal space-y-2 pl-5 text-[13px] text-ink-2">
            <li>Baixe o Guia do Conector (PDF) abaixo — o link temporário do instalador já vai dentro do próprio PDF.</li>
            <li>Instale o Conector no servidor local e crie uma integração marcando as permissões necessárias.</li>
            <li>Informe o código identificador e a chave na configuração do Conector e inicie o serviço.</li>
          </ol>
        </div>
      </Dialog>

      {/* Diálogo oficial de reautenticação por senha para Copiar chave (RN-INT-23) */}
      {copiaSegredo.dialogo}
    </div>
  );
}
