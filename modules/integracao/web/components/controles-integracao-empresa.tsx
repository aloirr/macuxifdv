'use client';

import './integracoes-rest.css';
import { useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MODO_INTEGRACAO_PADRAO, TRANSICOES_MODO_INTEGRACAO, type EscopoApiRestFdv } from '@macuxi/platform-sdk';
import {
  Dialog,
  ErrorBlock,
  LoadingBlock,
  Notice,
  useCopiarSegredo,
  useToast,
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
  CAMINHO_GUIA_PDF_FDV,
  CAMINHO_OPENAPI_FDV,
  URL_BASE_API_REST_FDV,
  URL_ERP_PRODUCAO,
  contarChavesFdvTexto,
  escoposEfetivosDaCredencial,
  filtrarChavesFdv,
  formatarInstanteFdv,
  mapearEscoposParaTopologiaHub,
  mascararChaveFdv,
  modoVisualDoSeletor,
  nomeSoftwareDaCredencial,
  resumirEscoposFdv,
  situacaoChaveFdv,
  type FiltroSituacaoFdv,
} from '../lib/api-rest-fdv';
import type { ClienteIntegracao } from '../lib/cliente';
import type { servicoIntegracaoDaEmpresa } from '../lib/empresa-integracao';
import { chaveDoCacheIntegracao } from '../lib/queries';
import { ModalChaveApiFdv, type ModoModalChaveApiFdv } from './modal-chave-api-fdv';
import { ModalChaveGeradaFdv, type DadosChaveUnicaFdv } from './modal-chave-gerada-fdv';
import { ModalConexaoErpFdv } from './modal-conexao-erp-fdv';
import { PainelConexaoErpFdv } from './painel-conexao-erp-fdv';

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
  baixarConector: ReactNode;
  /** Seção preservada do Monitor de sincronização (opcional; na T-0236 entidades ficam dentro do modal Endpoints via `conteudoEntidades`). */
  secaoMonitor?: ReactNode;
  /** T-0236: Entidades e cargas exibidas DENTRO do modal Endpoints de cada chave de API (paridade 1:1 com o Macuxi ERP). */
  conteudoEntidades?: ReactNode | ((conector: ConectorResumo) => ReactNode);
  /** T-0236: ação customizada para baixar o Guia do Conector (PDF com o link temporário real do instalador); fallback = link público. */
  acaoGuiaConector?: ReactNode;
  /** T-0236: handlers opcionais para download de Guia da API (PDF) e OpenAPI 3.1 (ex.: modo falso do portal). */
  aoBaixarGuiaApi?: () => void;
  aoBaixarOpenApi?: () => void;
}

const MODO_PADRAO_RESUMO: EmpresaModoResumo = {
  modo: MODO_INTEGRACAO_PADRAO,
  origem: 'padrao',
  alterado_em: null,
  alterado_por_usuario_id: null,
  motivo: null,
  virada_iniciada_em: null,
  virada_concluida_em: null,
  ultima_reconciliacao_em: null,
  reconciliacao_ok: false,
  transicoes_permitidas: [...TRANSICOES_MODO_INTEGRACAO[MODO_INTEGRACAO_PADRAO]],
};

function entidadesLivres(conectores: readonly ConectorResumo[], ignorarId?: string): Entidade[] {
  const ocupadas = new Set(conectores.filter((c) => c.ativo && c.id !== ignorarId).flatMap((c) => c.entidades));
  return ENTIDADES.filter((e) => !ocupadas.has(e));
}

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
  baixarConector,
  secaoMonitor,
  conteudoEntidades,
  acaoGuiaConector,
  aoBaixarGuiaApi,
  aoBaixarOpenApi,
}: ControlesIntegracaoEmpresaProps) {
  const qc = useQueryClient();
  const toast = useToast();

  const chaveConectores = chaveConsulta ?? (['integracao', escopo, 'conectores'] as const);
  const chaveModo = ['integracao', escopo, 'modo'] as const;
  const chaveConexaoErp = ['integracao', escopo, 'conexao-erp'] as const;

  const qConectores = useQuery({
    queryKey: chaveConectores,
    queryFn: ({ signal }) => operacoes.listar(signal),
  });
  const qModo = useQuery({
    queryKey: chaveModo,
    queryFn: ({ signal }) => operacoes.lerModo(signal),
  });
  const qConexaoErp = useQuery({
    queryKey: chaveConexaoErp,
    queryFn: ({ signal }) => operacoes.lerConexaoErp(signal),
  });

  const modoInfo = qModo.data ?? MODO_PADRAO_RESUMO;
  const modoServidorVisual = modoVisualDoSeletor(modoInfo.modo);
  const [modoSelecionadoManual, setModoSelecionadoManual] = useState<'api' | 'erp' | null>(null);
  const modoAtivoVisual = modoSelecionadoManual ?? modoServidorVisual;

  const [busca, setBusca] = useState('');
  const [situacaoFiltro, setSituacaoFiltro] = useState<FiltroSituacaoFdv>('todos');
  const [retornosCartao, setRetornosCartao] = useState<Record<string, { ok: boolean; texto: string }>>({});
  const [modalChave, setModalChave] = useState<{ modo: ModoModalChaveApiFdv; alvo: ConectorResumo | null } | null>(null);
  const [chaveUnica, setChaveUnica] = useState<DadosChaveUnicaFdv | null>(null);
  const [rotacionarAlvo, setRotacionarAlvo] = useState<ConectorResumo | null>(null);
  const [revogarAlvo, setRevogarAlvo] = useState<ConectorResumo | null>(null);
  const [modalConectorAberto, setModalConectorAberto] = useState(false);
  const [modalConexaoErpAberto, setModalConexaoErpAberto] = useState(false);
  const [resultadoTesteErp, setResultadoTesteErp] = useState<ConexaoErpRestTesteResultado | null>(null);
  const [agindo, setAgindo] = useState(false);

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
  const conexaoErp = qConexaoErp.data?.conexao ?? null;
  const webhookUrlCaminho = qConexaoErp.data?.webhook_url ?? conexaoErp?.webhook_url ?? null;

  const invalidarTudo = () => {
    void qc.invalidateQueries({ queryKey: chaveConectores });
    void qc.invalidateQueries({ queryKey: chaveModo });
    void qc.invalidateQueries({ queryKey: chaveConexaoErp });
    void qc.invalidateQueries({ queryKey: chaveDoCacheIntegracao(monitor.escopo) });
  };

  const abrirCopiaChave = (c: ConectorResumo) => {
    copiarAlvoRef.current = c;
    copiaSegredo.abrir();
  };

  const confirmarRotacao = async () => {
    if (!rotacionarAlvo || agindo) return;
    const alvo = rotacionarAlvo;
    setAgindo(true);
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
      setRetornosCartao((prev) => ({
        ...prev,
        [alvo.id]: { ok: false, texto: mensagemDoErro(erro) },
      }));
    } finally {
      setAgindo(false);
    }
  };

  const confirmarRevogacao = async () => {
    if (!revogarAlvo || agindo) return;
    const alvo = revogarAlvo;
    setAgindo(true);
    try {
      await operacoes.atualizar(alvo.id, { ativo: false });
      setRevogarAlvo(null);
      toast('success', 'Chave revogada.');
      invalidarTudo();
    } catch (erro) {
      setRevogarAlvo(null);
      setRetornosCartao((prev) => ({
        ...prev,
        [alvo.id]: { ok: false, texto: mensagemDoErro(erro) },
      }));
    } finally {
      setAgindo(false);
    }
  };

  const reativarChave = async (alvo: ConectorResumo) => {
    if (agindo) return;
    setAgindo(true);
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
      setRetornosCartao((prev) => ({
        ...prev,
        [alvo.id]: { ok: false, texto: mensagemDoErro(erro) },
      }));
    } finally {
      setAgindo(false);
    }
  };

  const salvarConexaoErp = async (entrada: ConexaoErpRestEntrada, opcoes: { testarAposSalvar: boolean }) => {
    const salvo = await operacoes.salvarConexaoErp(entrada);
    setModalConexaoErpAberto(false);
    invalidarTudo();

    if (salvo.webhook_segredo_gerado) {
      setChaveUnica({
        tipo: 'webhook_segredo',
        software: 'Macuxi ERP',
        codigo: salvo.conexao.conector_id,
        chave: salvo.webhook_segredo_gerado,
        urlWebhook: salvo.conexao.webhook_url ?? webhookUrlCaminho,
      });
    }

    if (opcoes.testarAposSalvar) {
      try {
        const teste = await operacoes.testarConexaoErp();
        setResultadoTesteErp(teste);
        invalidarTudo();
      } catch (erro) {
        toast('danger', mensagemDoErro(erro));
      }
    } else {
      toast('success', 'Conexão com o Macuxi ERP salva.');
    }
  };

  const testarConexaoErp = async () => {
    if (agindo) return;
    setAgindo(true);
    try {
      const resultado = await operacoes.testarConexaoErp();
      setResultadoTesteErp(resultado);
      invalidarTudo();
    } catch (erro) {
      toast('danger', mensagemDoErro(erro));
    } finally {
      setAgindo(false);
    }
  };

  const rotacionarWebhookErp = async () => {
    if (agindo) return;
    setAgindo(true);
    try {
      const resp = await operacoes.rotacionarWebhookErp();
      invalidarTudo();
      if (resp.webhook_segredo_gerado) {
        setChaveUnica({
          tipo: 'webhook_segredo',
          software: 'Macuxi ERP',
          codigo: resp.conexao.conector_id,
          chave: resp.webhook_segredo_gerado,
          urlWebhook: resp.conexao.webhook_url ?? webhookUrlCaminho,
          rotacaoExpiraEm: resp.rotacao_expira_em,
        });
      } else {
        toast('success', 'Segredo de webhook rotacionado.');
      }
    } catch (erro) {
      toast('danger', mensagemDoErro(erro));
    } finally {
      setAgindo(false);
    }
  };

  const desativarConexaoErp = async () => {
    if (agindo) return;
    setAgindo(true);
    try {
      await operacoes.desativarConexaoErp();
      setResultadoTesteErp(null);
      toast('success', 'Conexão com o Macuxi ERP desativada.');
      invalidarTudo();
    } catch (erro) {
      toast('danger', mensagemDoErro(erro));
    } finally {
      setAgindo(false);
    }
  };

  const alterarModoIntegracao = async (entrada: EmpresaModoAlterarEntrada) => {
    if (agindo) return;
    setAgindo(true);
    try {
      const atualizado = await operacoes.alterarModo(entrada);
      setModoSelecionadoManual(modoVisualDoSeletor(atualizado.modo));
      toast('success', 'Modo de integração atualizado.');
      invalidarTudo();
    } catch (erro) {
      toast('danger', mensagemDoErro(erro));
    } finally {
      setAgindo(false);
    }
  };

  const urlErpRodape = `${(conexaoErp?.url_base ?? URL_ERP_PRODUCAO).replace(/\/+$/, '')}/v1`;

  return (
    <div className="integracao-fdv-rest" data-testid="integracao.aba">
      {/* Seletor claro dos 2 modos de integração (paridade 1:1 com a simulação aprovada FDV-REST) */}
      <div className="seletor-modo-fdv" role="group" aria-label="Modo de integração da empresa" data-testid="integracao.seletor-modo">
        <button
          type="button"
          className="modo-opcao-fdv"
          data-testid="integracao.modo-api"
          aria-pressed={modoAtivoVisual === 'api'}
          onClick={() => setModoSelecionadoManual('api')}
        >
          <span className="modo-radio-fdv" aria-hidden="true" />
          <span className="modo-texto-fdv">
            <span className="modo-titulo-linha-fdv">
              <span className="modo-titulo-fdv">API REST do Macuxi FDV (FDV gera a chave)</span>
            </span>
            <span className="modo-subtitulo-fdv">Conector local, ERPs de terceiros e BI</span>
          </span>
        </button>

        <button
          type="button"
          className="modo-opcao-fdv"
          data-testid="integracao.modo-erp"
          aria-pressed={modoAtivoVisual === 'erp'}
          onClick={() => setModoSelecionadoManual('erp')}
        >
          <span className="modo-radio-fdv" aria-hidden="true" />
          <span className="modo-texto-fdv">
            <span className="modo-titulo-linha-fdv">
              <span className="modo-titulo-fdv">Conectar ao Macuxi ERP (usa chave gerada no ERP)</span>
              {modoInfo.modo === 'em_virada_validacao' && (
                <span className="selo-rest selo-aviso">Em virada</span>
              )}
            </span>
            <span className="modo-subtitulo-fdv">Sincronização nativa com o Macuxi ERP</span>
          </span>
        </button>
      </div>

      {/* MODO 1 — API REST DO MACUXI FDV (FDV GERA A CHAVE) */}
      {modoAtivoVisual === 'api' && (
        <section className="flex min-w-0 flex-col gap-4" aria-label="Chaves de API REST do Macuxi FDV" data-testid="integracao.painel-modo-api">
          {modoInfo.modo !== 'hub_proprio' && (
            <div className="faixa-protecao-fdv" role="status" data-testid="integracao.aviso-hub-bloqueado">
              <span>
                {modoInfo.modo === 'em_virada_validacao'
                  ? 'A empresa está em virada de validação para o Macuxi ERP: escritas pelo Hub legado retornam HTTP 409 até a conclusão ou cancelamento.'
                  : 'A empresa está conectada ao Macuxi ERP: escritas pelo Hub legado retornam HTTP 409 para evitar duplicidade.'}
              </span>
            </div>
          )}

          <div className="barra-filtros-rest" role="search">
            <input
              type="search"
              className="campo-inline-rest"
              data-testid="integracao.busca"
              value={busca}
              placeholder="Buscar por nome do software ou código..."
              aria-label="Buscar chave de API"
              onChange={(ev) => setBusca(ev.target.value)}
            />
            <select
              className="campo-inline-rest"
              data-testid="integracao.filtro-situacao"
              value={situacaoFiltro}
              aria-label="Filtrar por situação"
              onChange={(ev) => setSituacaoFiltro(ev.target.value as FiltroSituacaoFdv)}
            >
              <option value="todos">Todas as situações</option>
              <option value="ativa">Somente ativas</option>
              <option value="inativa">Somente inativas</option>
            </select>
            <span className="contador-lista-rest" data-testid="integracao.contador">
              {contarChavesFdvTexto(visiveis)}
            </span>
          </div>

          {qConectores.isPending ? (
            <LoadingBlock label="Buscando chaves de API…" />
          ) : qConectores.isError ? (
            <ErrorBlock message={mensagemDoErro(qConectores.error)} onRetry={() => void qConectores.refetch()} />
          ) : visiveis.length === 0 ? (
            <div className="vazio-integracoes-rest" data-testid="integracao.vazio">
              <p>
                {todos.length === 0
                  ? 'Nenhuma chave de API configurada ainda. Clique em "+ Nova chave de API" no rodapé para começar.'
                  : 'Nenhuma chave encontrada com este filtro.'}
              </p>
            </div>
          ) : (
            <div className="grade-integracoes-rest" data-testid="integracao.lista-chaves">
              {visiveis.map((c) => {
                const st = situacaoChaveFdv(c);
                const nomeSoftware = nomeSoftwareDaCredencial(c);
                const retorno = retornosCartao[c.id];
                return (
                  <article
                    key={c.id}
                    className="cartao-integracao-rest"
                    data-testid={`integracao.cartao.${c.conector_id}`}
                    data-codigo={c.conector_id}
                  >
                    <div className="cartao-integracao-cabeca">
                      <h2 className="cartao-integracao-titulo">{nomeSoftware}</h2>
                      {st.mostrarSelo && st.classeSelo && (
                        <span className={`selo-rest ${st.classeSelo}`}>{st.rotulo}</span>
                      )}
                    </div>

                    <dl className="ficha-integracao-rest">
                      <div>
                        <dt>Código</dt>
                        <dd className="mono-rest">{c.conector_id}</dd>
                      </div>
                      <div>
                        <dt>Último contato</dt>
                        <dd className="num-rest">{formatarInstanteFdv(c.ultimo_sinal_em, fuso)}</dd>
                      </div>
                      <div className="campo-largo-mob">
                        <dt>Chave</dt>
                        <dd className="mono-rest">{mascararChaveFdv(c.chave?.prefixo)}</dd>
                      </div>
                      <div className="campo-largo-mob">
                        <dt>Escopos</dt>
                        <dd>{resumirEscoposFdv(c.chave?.escopos ?? [], c)}</dd>
                      </div>
                    </dl>

                    {retorno && (
                      <p
                        className={retorno.ok ? 'retorno-inline-rest' : 'retorno-erro-rest'}
                        role={retorno.ok ? 'status' : 'alert'}
                      >
                        {retorno.texto}
                      </p>
                    )}

                    <div className="barra-bloco-rest">
                      {c.ativo ? (
                        <>
                          <button
                            type="button"
                            className="mx-botao"
                            data-testid={`integracao.endpoints.${c.conector_id}`}
                            onClick={() => setModalChave({ modo: 'endpoints', alvo: c })}
                          >
                            Endpoints
                          </button>
                          <button
                            type="button"
                            className="mx-botao-secundario"
                            data-testid={`integracao.editar.${c.conector_id}`}
                            disabled={agindo}
                            onClick={() => setModalChave({ modo: 'editar', alvo: c })}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            className="mx-botao-secundario"
                            data-testid={`integracao.trocar-chave.${c.conector_id}`}
                            disabled={agindo}
                            onClick={() => setRotacionarAlvo(c)}
                          >
                            Trocar chave
                          </button>
                          <button
                            type="button"
                            className="mx-botao-destrutivo botao-direita"
                            data-testid={`integracao.revogar.${c.conector_id}`}
                            disabled={agindo}
                            onClick={() => setRevogarAlvo(c)}
                          >
                            Revogar
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="mx-botao"
                            data-testid={`integracao.reativar.${c.conector_id}`}
                            disabled={agindo}
                            onClick={() => void reativarChave(c)}
                          >
                            Reativar
                          </button>
                          <button
                            type="button"
                            className="mx-botao-secundario"
                            data-testid={`integracao.endpoints.${c.conector_id}`}
                            onClick={() => setModalChave({ modo: 'endpoints', alvo: c })}
                          >
                            Endpoints
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* MODO 2 — CONECTAR AO MACUXI ERP (USA CHAVE GERADA NO ERP) */}
      {modoAtivoVisual === 'erp' && (
        qConexaoErp.isPending && !qConexaoErp.data ? (
          <LoadingBlock label="Carregando conexão com o Macuxi ERP…" />
        ) : qConexaoErp.isError && !qConexaoErp.data ? (
          <ErrorBlock message={mensagemDoErro(qConexaoErp.error)} onRetry={() => void qConexaoErp.refetch()} />
        ) : (
          <PainelConexaoErpFdv
            modoInfo={modoInfo}
            conexao={conexaoErp}
            webhookUrlCaminho={webhookUrlCaminho}
            fuso={fuso}
            resultadoTeste={resultadoTesteErp}
            agindo={agindo}
            aoAbrirConfigurar={() => setModalConexaoErpAberto(true)}
            aoTestar={testarConexaoErp}
            aoRotacionarWebhook={rotacionarWebhookErp}
            aoDesativar={desativarConexaoErp}
            aoAlterarModo={alterarModoIntegracao}
          />
        )
      )}

      {/* Seção preservada: Monitor de sincronização (R5) */}
      {secaoMonitor}

      {/* Barra de ações no rodapé da área útil (T-0228: sticky bottom-0, SEMPRE acima do rodapé azul escuro) */}
      <footer
        className="rodape-pagina-fdv"
        data-barra-fixa=""
        role="region"
        aria-label="Ações da página"
        data-testid="integracao.rodape-pagina"
      >
        {modoAtivoVisual === 'api' ? (
          <>
            <button
              type="button"
              className="mx-botao"
              data-testid="integracao.nova-chave"
              onClick={() => setModalChave({ modo: 'criar', alvo: null })}
            >
              + Nova chave de API
            </button>
            <button
              type="button"
              className="mx-botao-secundario"
              data-testid="integracao.abrir-baixar-conector"
              onClick={() => setModalConectorAberto(true)}
            >
              Baixar Conector
            </button>
            {aoBaixarGuiaApi ? (
              <button
                type="button"
                className="mx-botao-secundario"
                data-testid="integracao.guia"
                onClick={aoBaixarGuiaApi}
              >
                Baixar o guia (PDF)
              </button>
            ) : (
              <a
                href={CAMINHO_GUIA_PDF_FDV}
                target="_blank"
                rel="noopener noreferrer"
                className="mx-botao-secundario"
                data-testid="integracao.guia"
              >
                Baixar o guia (PDF)
              </a>
            )}
            {aoBaixarOpenApi ? (
              <button
                type="button"
                className="mx-botao-secundario"
                data-testid="integracao.openapi"
                onClick={aoBaixarOpenApi}
              >
                Documentação (OpenAPI 3.1)
              </button>
            ) : (
              <a
                href={CAMINHO_OPENAPI_FDV}
                target="_blank"
                rel="noopener noreferrer"
                className="mx-botao-secundario"
                data-testid="integracao.openapi"
              >
                Documentação (OpenAPI 3.1)
              </a>
            )}
            <span className="rodape-pagina-nota">
              Base REST: <code className="mono-rest">{URL_BASE_API_REST_FDV}</code>
            </span>
          </>
        ) : (
          <>
            {aoBaixarOpenApi ? (
              <button
                type="button"
                className="mx-botao-secundario"
                data-testid="integracao.openapi-erp"
                onClick={aoBaixarOpenApi}
              >
                Documentação (OpenAPI 3.1)
              </button>
            ) : (
              <a
                href={CAMINHO_OPENAPI_FDV}
                target="_blank"
                rel="noopener noreferrer"
                className="mx-botao-secundario"
                data-testid="integracao.openapi-erp"
              >
                Documentação (OpenAPI 3.1)
              </a>
            )}
            <span className="rodape-pagina-nota">
              ERP conectado: <code className="mono-rest">{urlErpRodape}</code>
            </span>
          </>
        )}
      </footer>

      {/* Modal Nova chave / Editar / Endpoints (Modo 1) */}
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
          mensagemDoErro={mensagemDoErro}
          aoCopiarChave={
            modalChave.modo === 'endpoints' &&
            modalChave.alvo &&
            podeCopiar &&
            modalChave.alvo.ativo &&
            modalChave.alvo.chave_copiavel &&
            Boolean(modalChave.alvo.chave)
              ? () => abrirCopiaChave(modalChave.alvo!)
              : null
          }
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
            toast('success', 'Chave atualizada.');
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

      {/* Modal Configurar / Editar conexão com o Macuxi ERP (Modo 2) */}
      {modalConexaoErpAberto && (
        <ModalConexaoErpFdv
          conexaoInicial={conexaoErp}
          webhookUrlCaminho={webhookUrlCaminho}
          mensagemDoErro={mensagemDoErro}
          aoSalvar={salvarConexaoErp}
          aoFechar={() => setModalConexaoErpAberto(false)}
        />
      )}

      {/* Confirmação de Trocar chave (Modo 1) */}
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
              className="mx-botao-secundario"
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

      {/* Confirmação de Revogar chave (Modo 1) */}
      <Dialog
        open={revogarAlvo !== null}
        title={revogarAlvo ? `Revogar chave · ${nomeSoftwareDaCredencial(revogarAlvo)}` : ''}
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

      {/* Modal Baixar Conector local (preserva fluxo de download + Guia do Conector em PDF com link real) */}
      <Dialog
        open={modalConectorAberto}
        title="Baixar o Conector local"
        largura="media"
        onClose={() => setModalConectorAberto(false)}
        footer={
          <div className="mx-rest-rodape">
            <button type="button" className="mx-botao-secundario" onClick={() => setModalConectorAberto(false)}>
              Fechar
            </button>
          </div>
        }
      >
        <div className="mx-rest-modal" data-testid="integracao.modal-baixar-conector">
          {baixarConector}
          <div className="flex flex-wrap items-center gap-2">
            {acaoGuiaConector ?? (
              <a
                href={CAMINHO_GUIA_CONECTOR_PDF_FDV}
                target="_blank"
                rel="noopener noreferrer"
                className="mx-botao-secundario"
                data-testid="integracao.guia-conector"
              >
                Baixar o guia do Conector (PDF)
              </a>
            )}
          </div>
          <ol className="m-0 list-decimal space-y-1 pl-5 text-[13px] text-ink-2">
            <li>Instale o Conector no servidor do ERP local.</li>
            <li>Crie uma chave de API com o preset Conector / ERP local.</li>
            <li>Cole o código identificador e a chave na configuração do Conector e inicie o serviço.</li>
          </ol>
        </div>
      </Dialog>

      {/* Diálogo oficial de reautenticação por senha para Copiar chave (RN-INT-23) */}
      {copiaSegredo.dialogo}
    </div>
  );
}
