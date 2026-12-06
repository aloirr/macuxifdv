'use client';

import './integracoes-rest.css';
import { useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { EscopoApiRestFdv } from '@macuxi/platform-sdk';
import {
  Dialog,
  ErrorBlock,
  LoadingBlock,
  MenuAcoes,
  Notice,
  useCopiarSegredo,
  useToast,
  type AcaoDoMenu,
  type ResultadoDaCopia,
} from '@macuxi/ui/web';
import { ENTIDADES, type ConectorResumo, type Entidade } from '../../contracts';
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
import { PainelCompatMaxPedido } from './painel-compat-maxpedido';

export type AbaModoIntegracaoEmpresa = 'api' | 'conector' | 'compat_maxpedido';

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
  /** Nome da empresa exibido abaixo do título (paridade 1:1 com o Macuxi ERP). */
  empresaNome?: string | null;
  /** Código da empresa exibido ao lado do nome (`Nome · CÓDIGO`). */
  empresaCodigo?: string | null;
  /** @deprecated O link temporário do instalador vai dentro do próprio Guia do Conector (PDF). Mantido opcional para compatibilidade entre PRs. */
  baixarConector?: ReactNode;
  /** Seção preservada do Monitor de sincronização (opcional; entidades ficam dentro do modal Endpoints via `conteudoEntidades`). */
  secaoMonitor?: ReactNode;
  /** Entidades e cargas exibidas dentro do modal Endpoints de cada integração (paridade 1:1 com o Macuxi ERP). */
  conteudoEntidades?: ReactNode | ((conector: ConectorResumo) => ReactNode);
  /** Ação customizada para baixar o Guia do Conector (PDF com o link temporário real do instalador); fallback = link público. */
  acaoGuiaConector?: ReactNode;
  /** Handler opcional para download do Guia da API (PDF) dentro do modal Endpoints. */
  aoBaixarGuiaApi?: () => void;
  /** Handler opcional para download do pacote pronto `views-winthor.sql` (ADR 0092). */
  aoBaixarViewsWinthor?: () => void;
  /** Aba inicial selecionada (padrão: `'api'`). */
  abaInicial?: AbaModoIntegracaoEmpresa;
  /** @deprecated Removido da interface (Simulação Enxuta v4 — cliente usa apenas o Guia da API em PDF dentro do modal Endpoints). */
  aoBaixarOpenApi?: () => void;
}

function entidadesLivres(conectores: readonly ConectorResumo[], ignorarId?: string): Entidade[] {
  const ocupadas = new Set(conectores.filter((c) => c.ativo && c.id !== ignorarId).flatMap((c) => c.entidades));
  return ENTIDADES.filter((e) => !ocupadas.has(e));
}

/**
 * Tela `Empresa › Integração` enxuta e agnóstica (Simulação Enxuta v4 + ADR 0092 Modo 3):
 * - Abas com sublinhado Azul Noite `#1E3350`: `API REST` · `Conector local` · `Compatibilidade maxPedido (Plug-and-Play)`;
 * - Tabela Padrão Modelo 1 (Corporativo Denso) no desktop e cartões limpos no mobile (`390 px`);
 * - Zero badge verde decorativo, zero presets, zero texto de bastidores, barra única no rodapé.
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
  abaInicial = 'api',
}: ControlesIntegracaoEmpresaProps) {
  const qc = useQueryClient();
  const toast = useToast();

  const chaveConectores = chaveConsulta ?? (['integracao', escopo, 'conectores'] as const);

  const qConectores = useQuery({
    queryKey: chaveConectores,
    queryFn: ({ signal }) => operacoes.listar(signal),
  });

  const [abaAtiva, setAbaAtiva] = useState<AbaModoIntegracaoEmpresa>(abaInicial);
  const [busca, setBusca] = useState('');
  const [situacaoFiltro, setSituacaoFiltro] = useState<FiltroSituacaoFdv>('todos');
  const [erroInline, setErroInline] = useState<string | null>(null);
  const [modalChave, setModalChave] = useState<{ modo: ModoModalChaveApiFdv; alvo: ConectorResumo | null } | null>(null);
  const [chaveUnica, setChaveUnica] = useState<DadosChaveUnicaFdv | null>(null);
  const [rotacionarAlvo, setRotacionarAlvo] = useState<ConectorResumo | null>(null);
  const [revogarAlvo, setRevogarAlvo] = useState<ConectorResumo | null>(null);
  const [modalConectorAberto, setModalConectorAberto] = useState(false);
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

  const invalidarTudo = () => {
    void qc.invalidateQueries({ queryKey: chaveConectores });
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

  /** Paridade 1:1 com o Macuxi ERP: botão secundário `Endpoints` à vista + `<MenuAcoes>` (`Ações ▾`) sem `Editar` redundante. */
  const acoesDaLinha = (c: ConectorResumo): AcaoDoMenu[] => {
    if (!c.ativo) {
      return [
        {
          id: 'reativar',
          rotulo: 'Reativar',
          desligada: agindo,
          testId: `integracao.reativar.${c.conector_id}`,
          aoEscolher: () => void reativarChave(c),
        },
      ];
    }
    return [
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
    ];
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
          API REST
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
          Compatibilidade maxPedido (Plug-and-Play)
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
                {contarIntegracoesFdvTexto(visiveis)}
              </span>
            </div>

            {qConectores.isPending ? (
              <LoadingBlock label="Buscando integrações…" />
            ) : qConectores.isError ? (
              <ErrorBlock message={mensagemDoErro(qConectores.error)} onRetry={() => void qConectores.refetch()} />
            ) : visiveis.length === 0 ? (
              <div className="vazio-integracoes-rest" data-testid="integracao.vazio">
                <p>
                  {todos.length === 0
                    ? 'Nenhuma integração configurada ainda. Clique em "+ Nova integração" no rodapé para começar.'
                    : 'Nenhuma integração encontrada com este filtro.'}
                </p>
              </div>
            ) : (
              <div data-testid="integracao.lista-chaves" className="min-w-0">
                {/* Tabela Padrão Modelo 1 — Corporativo Denso em todas as larguras (desktop e mobile, igual ao Macuxi ERP) */}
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
                          <th scope="col">Situação</th>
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
                              <td className="sem-quebra">{tipoIntegracaoFdv(c)}</td>
                              <td className="mono-rest sem-quebra">{c.conector_id}</td>
                              <td className="mono-rest sem-quebra">{mascararChaveFdv(c.chave?.prefixo)}</td>
                              <td className="num-rest sem-quebra">{formatarInstanteFdv(c.ultimo_sinal_em, fuso)}</td>
                              <td className="sem-quebra">{renderSituacao(c)}</td>
                              <td>
                                <div className="acoes-linha-rest">
                                  <button
                                    type="button"
                                    className="mx-botao-secundario botao-linha-rest"
                                    data-testid={`integracao.endpoints.${c.conector_id}`}
                                    disabled={agindo}
                                    onClick={() => setModalChave({ modo: 'endpoints', alvo: c })}
                                  >
                                    Endpoints
                                  </button>
                                  <MenuAcoes
                                    variante="linha"
                                    rotulo={`Ações de ${nomeSoftware}`}
                                    nome={nomeSoftware}
                                    testId={`integracao.acoes.${c.conector_id}`}
                                    acoes={acoesDaLinha(c)}
                                  />
                                </div>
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

          {/* Barra única no rodapé da área útil (sticky no desktop, estática <= 640 px) */}
          <footer
            className="rodape-pagina-fdv"
            data-barra-fixa=""
            role="region"
            aria-label="Ações da página"
            data-testid="integracao.rodape-pagina"
          >
            <button
              type="button"
              className="mx-botao"
              data-testid="integracao.nova-chave"
              onClick={() => setModalChave({ modo: 'criar', alvo: null })}
            >
              + Nova integração
            </button>
            <button
              type="button"
              className="mx-botao-secundario"
              data-testid="integracao.abrir-baixar-conector"
              onClick={() => setModalConectorAberto(true)}
            >
              Baixar Conector
            </button>
          </footer>
        </>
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
