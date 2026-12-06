'use client';

/**
 * Painel da aba `Compatibilidade maxPedido (Plug-and-Play)` em `Empresa › Integração` (ADR 0092 §9).
 * Fiel 100% à simulação aprovada (1366 px, 1920 px e 390 px):
 * - Faixa de conexão em 1 linha limpa (URL única Entrada/Saída + Copiar, Login, Último login);
 * - 4 KPIs compactos ocupando 100% da largura (Última carga, Endpoints ativos, Endpoints passivos, Pedidos retornados hoje);
 * - Tabela Modelo 1 — Monitor de Compatibilidade com filtro segmentado (Todos | Ativos | Passivos), zero badge verde;
 * - Barra única no rodapé da área útil (Gerar / trocar senha · Baixar Views WinThor (SQL) · Desativar modo à direita);
 * - Modal `Credenciais geradas` exibindo URL única, Login e Senha uma única vez com Copiar e Copiar tudo.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Dialog, ErrorBlock, LoadingBlock, Notice, RodapeFixo, useToast } from '@macuxi/ui/web';
import type { CompatCredencialGeradaResposta, CompatEndpointMetricaResumo } from '../../contracts';
import { CAMINHO_VIEWS_WINTHOR_SQL, type servicoIntegracaoDaEmpresa } from '../lib/empresa-integracao';

export type FiltroEndpointsCompat = 'todos' | 'ativo' | 'passivo';

export interface PainelCompatMaxPedidoProps {
  escopo: string;
  operacoes: ReturnType<typeof servicoIntegracaoDaEmpresa>;
  fuso?: string;
  mensagemDoErro: (erro: unknown) => string;
  aoBaixarViewsWinthor?: () => void;
}

function formatarDataHoraCurta(iso: string | null, fuso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  try {
    const dtf = new Intl.DateTimeFormat('pt-BR', {
      timeZone: fuso,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    return dtf.format(d).replace(',', '');
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

function formatarUltimoLogin(iso: string | null, fuso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  try {
    const data = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, day: '2-digit', month: '2-digit' }).format(d);
    const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' }).format(d);
    return `${data} às ${hora}`;
  } catch {
    return iso.slice(0, 16);
  }
}

function formatarRelativoCurto(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  const diffMin = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60_000));
  if (diffMin < 1) return 'agora';
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH} h`;
  return `há ${Math.floor(diffH / 24)} d`;
}

function formatarInteiro(n: number): string {
  return new Intl.NumberFormat('pt-BR').format(n);
}

export function PainelCompatMaxPedido({
  escopo,
  operacoes,
  fuso = 'America/Manaus',
  mensagemDoErro,
  aoBaixarViewsWinthor,
}: PainelCompatMaxPedidoProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const chaveStatus = ['integracao', escopo, 'compat-status'] as const;

  const qStatus = useQuery({
    queryKey: chaveStatus,
    queryFn: ({ signal }) => operacoes.lerCompatStatus(signal),
  });

  const [filtro, setFiltro] = useState<FiltroEndpointsCompat>('todos');
  const [erroInline, setErroInline] = useState<string | null>(null);
  const [agindo, setAgindo] = useState(false);
  const [credencialGerada, setCredencialGerada] = useState<CompatCredencialGeradaResposta | null>(null);
  const [confirmarDesativar, setConfirmarDesativar] = useState(false);

  const copiarTexto = async (valor: string, rotulo: string) => {
    try {
      await navigator.clipboard.writeText(valor);
      toast('success', `${rotulo} copiado.`);
    } catch {
      toast('warning', 'Não foi possível copiar automaticamente.');
    }
  };

  const invalidar = () => {
    void qc.invalidateQueries({ queryKey: chaveStatus });
    void qc.invalidateQueries({ queryKey: ['integracao', escopo, 'modo'] });
  };

  const acionarGerarOuTrocar = async () => {
    if (agindo) return;
    setAgindo(true);
    setErroInline(null);
    try {
      const res = qStatus.data?.ativo
        ? await operacoes.rotacionarSenhaCompat()
        : await operacoes.ativarCompat();
      setCredencialGerada(res);
      invalidar();
    } catch (erro) {
      setErroInline(mensagemDoErro(erro));
    } finally {
      setAgindo(false);
    }
  };

  const acionarDesativar = async () => {
    if (agindo) return;
    setAgindo(true);
    setErroInline(null);
    try {
      await operacoes.desativarCompat();
      setConfirmarDesativar(false);
      toast('success', 'Modo de compatibilidade desativado.');
      invalidar();
    } catch (erro) {
      setErroInline(mensagemDoErro(erro));
    } finally {
      setAgindo(false);
    }
  };

  const baixarViews = () => {
    if (aoBaixarViewsWinthor) {
      aoBaixarViewsWinthor();
      return;
    }
    const a = document.createElement('a');
    a.href = CAMINHO_VIEWS_WINTHOR_SQL;
    a.download = 'views-winthor.sql';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  if (qStatus.isPending) {
    return <LoadingBlock label="Carregando compatibilidade maxPedido…" />;
  }

  if (qStatus.isError) {
    return <ErrorBlock message={mensagemDoErro(qStatus.error)} onRetry={() => void qStatus.refetch()} />;
  }

  const status = qStatus.data;
  const todosEndpoints = status.endpoints;
  const totalAtivos = todosEndpoints.filter((e) => e.modo_tratamento === 'ativo').length;
  const totalPassivos = todosEndpoints.filter((e) => e.modo_tratamento === 'passivo').length;
  const visiveis: CompatEndpointMetricaResumo[] =
    filtro === 'todos'
      ? todosEndpoints
      : todosEndpoints.filter((e) => e.modo_tratamento === filtro);

  return (
    <div className="mx-compat-container" data-testid="integracao.compat.painel">
      {erroInline && (
        <Notice tone="danger" onClose={() => setErroInline(null)}>
          {erroInline}
        </Notice>
      )}

      {/* Faixa de conexão em 1 linha limpa */}
      <section className="mx-compat-faixa" aria-label="Dados de conexão" data-testid="integracao.compat.faixa">
        <div className="mx-compat-conexao-item mx-compat-col-full">
          <span className="mx-compat-rotulo-micro">URL única (Entrada e Saída)</span>
          <div className="mx-compat-url-linha">
            <span className="mx-compat-url" data-testid="integracao.compat.url">
              {status.url_unica}
            </span>
            <button
              type="button"
              className="mx-compat-link-copiar"
              data-testid="integracao.compat.copiar-url"
              onClick={() => void copiarTexto(status.url_unica, 'URL')}
            >
              Copiar
            </button>
          </div>
        </div>
        <div className="mx-compat-conexao-item">
          <span className="mx-compat-rotulo-micro">Login</span>
          <span className="mx-compat-valor mono-rest" data-testid="integracao.compat.login">
            {status.login ?? '—'}
          </span>
        </div>
        <div className="mx-compat-conexao-item">
          <span className="mx-compat-rotulo-micro">Último login</span>
          <span className="mx-compat-valor mx-compat-num" data-testid="integracao.compat.ultimo-login">
            {formatarUltimoLogin(status.ultimo_login_em, fuso)}
          </span>
        </div>
      </section>

      {/* 4 KPIs compactos 100% largura */}
      <section className="mx-compat-grade-kpis" aria-label="Resumo da sincronização" data-testid="integracao.compat.kpis">
        <div className="mx-compat-kpi-card">
          <span className="mx-compat-rotulo-micro">Última carga</span>
          <span className="mx-compat-kpi-valor">{formatarRelativoCurto(status.ultima_carga_em)}</span>
        </div>
        <div className="mx-compat-kpi-card">
          <span className="mx-compat-rotulo-micro">Endpoints ativos</span>
          <span className="mx-compat-kpi-valor">{formatarInteiro(status.endpoints_ativos)}</span>
        </div>
        <div className="mx-compat-kpi-card">
          <span className="mx-compat-rotulo-micro">Endpoints passivos</span>
          <span className="mx-compat-kpi-valor">{formatarInteiro(status.endpoints_passivos)}</span>
        </div>
        <div className="mx-compat-kpi-card">
          <span className="mx-compat-rotulo-micro">Pedidos retornados hoje</span>
          <span className="mx-compat-kpi-valor">{formatarInteiro(status.pedidos_retornados_hoje)}</span>
        </div>
      </section>

      {/* Tabela Modelo 1 — Monitor de Compatibilidade */}
      <section className="mx-compat-painel-tabela" aria-labelledby="titulo-monitor-compat">
        <div className="mx-compat-painel-topo">
          <h2 id="titulo-monitor-compat" className="mx-compat-painel-titulo">
            Monitor de Compatibilidade
          </h2>
          <div className="mx-compat-filtro-seg" role="tablist" aria-label="Filtrar endpoints">
            <button
              type="button"
              role="tab"
              aria-selected={filtro === 'todos'}
              className={`mx-compat-filtro-op${filtro === 'todos' ? ' ativo' : ''}`}
              data-testid="integracao.compat.filtro.todos"
              onClick={() => setFiltro('todos')}
            >
              Todos ({todosEndpoints.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filtro === 'ativo'}
              className={`mx-compat-filtro-op${filtro === 'ativo' ? ' ativo' : ''}`}
              data-testid="integracao.compat.filtro.ativos"
              onClick={() => setFiltro('ativo')}
            >
              Ativos ({totalAtivos})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filtro === 'passivo'}
              className={`mx-compat-filtro-op${filtro === 'passivo' ? ' ativo' : ''}`}
              data-testid="integracao.compat.filtro.passivos"
              onClick={() => setFiltro('passivo')}
            >
              Passivos ({totalPassivos})
            </button>
          </div>
        </div>

        <div className="mx-compat-tabela-wrap">
          <table className="mx-compat-modelo1" data-testid="integracao.compat.tabela">
            <thead>
              <tr>
                <th scope="col">Endpoint</th>
                <th scope="col">Modo</th>
                <th scope="col">Última chamada</th>
                <th scope="col" className="col-num">Registros</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.length === 0 ? (
                <tr>
                  <td colSpan={5} className="mx-compat-vazio">
                    Nenhum endpoint registrado ainda.
                  </td>
                </tr>
              ) : (
                visiveis.map((ep) => (
                  <tr key={ep.endpoint} data-testid={`integracao.compat.linha.${ep.endpoint}`}>
                    <td className="mx-compat-endpoint-nome">{ep.endpoint}</td>
                    <td>{ep.direcao === 'saida_retorno' ? 'Saída / Retorno' : 'Entrada'}</td>
                    <td className="mx-compat-num">{formatarDataHoraCurta(ep.ultima_chamada_em, fuso)}</td>
                    <td className="col-num">{formatarInteiro(ep.total_registros)}</td>
                    <td>
                      {ep.modo_tratamento === 'ativo' ? (
                        <span className="mx-compat-situacao-ativo">Ativo</span>
                      ) : (
                        <span className="mx-compat-situacao-passivo">Passivo (200 OK)</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Barra única de ações no rodapé */}
      <RodapeFixo testId="integracao.compat.rodape" rotulo="Ações da integração">
        <Button
          variant="primary"
          data-testid="integracao.compat.gerar-senha"
          disabled={agindo}
          onClick={() => void acionarGerarOuTrocar()}
        >
          {status.ativo ? 'Gerar / trocar senha' : 'Ativar e gerar senha'}
        </Button>
        <Button
          variant="secondary"
          data-testid="integracao.compat.baixar-views"
          onClick={baixarViews}
        >
          Baixar Views WinThor (SQL)
        </Button>
        <Button
          variant="secondary"
          data-testid="integracao.compat.atualizar"
          disabled={qStatus.isFetching}
          onClick={() => void qStatus.refetch()}
        >
          {qStatus.isFetching ? 'Atualizando…' : 'Atualizar'}
        </Button>
        {status.ativo && (
          <Button
            variant="danger"
            className="ml-auto max-sm:ml-0"
            data-testid="integracao.compat.desativar"
            disabled={agindo}
            onClick={() => setConfirmarDesativar(true)}
          >
            Desativar modo
          </Button>
        )}
      </RodapeFixo>

      {/* Modal Credenciais geradas (exibição única) */}
      <Dialog
        open={credencialGerada !== null}
        title="Credenciais geradas"
        largura="media"
        onClose={() => setCredencialGerada(null)}
        footer={
          <div className="mx-rest-rodape">
            <button
              type="button"
              className="mx-botao"
              data-testid="integracao.compat.modal.copiar-tudo"
              onClick={() => {
                if (!credencialGerada) return;
                const bloco = `URL única: ${credencialGerada.url_unica}\nLogin: ${credencialGerada.login}\nSenha: ${credencialGerada.senha}`;
                void copiarTexto(bloco, 'Credenciais');
              }}
            >
              Copiar tudo
            </button>
            <button
              type="button"
              className="mx-botao-secundario botao-direita"
              data-testid="integracao.compat.modal.fechar"
              onClick={() => setCredencialGerada(null)}
            >
              Fechar
            </button>
          </div>
        }
      >
        {credencialGerada && (
          <div className="mx-compat-modal-corpo" data-testid="integracao.compat.modal-credenciais">
            <p className="mx-compat-aviso-unica">Copie a senha agora. Ela é exibida uma única vez.</p>

            <div className="mx-compat-cred-bloco">
              <span className="mx-compat-rotulo-micro">URL única (Entrada e Saída)</span>
              <div className="mx-compat-cred-linha">
                <code className="mx-compat-cred-codigo">{credencialGerada.url_unica}</code>
                <button
                  type="button"
                  className="mx-compat-link-copiar"
                  onClick={() => void copiarTexto(credencialGerada.url_unica, 'URL')}
                >
                  Copiar
                </button>
              </div>
            </div>

            <div className="mx-compat-cred-bloco">
              <span className="mx-compat-rotulo-micro">Login</span>
              <div className="mx-compat-cred-linha">
                <code className="mx-compat-cred-codigo" data-testid="integracao.compat.modal.login">
                  {credencialGerada.login}
                </code>
                <button
                  type="button"
                  className="mx-compat-link-copiar"
                  onClick={() => void copiarTexto(credencialGerada.login, 'Login')}
                >
                  Copiar
                </button>
              </div>
            </div>

            <div className="mx-compat-cred-bloco">
              <span className="mx-compat-rotulo-micro">Senha</span>
              <div className="mx-compat-cred-linha destaque">
                <code className="mx-compat-cred-codigo" data-testid="integracao.compat.modal.senha">
                  {credencialGerada.senha}
                </code>
                <button
                  type="button"
                  className="mx-compat-link-copiar"
                  onClick={() => void copiarTexto(credencialGerada.senha, 'Senha')}
                >
                  Copiar
                </button>
              </div>
            </div>
          </div>
        )}
      </Dialog>

      {/* Confirmação de Desativar modo */}
      <Dialog
        open={confirmarDesativar}
        title="Desativar modo de compatibilidade"
        largura="padrao"
        onClose={() => !agindo && setConfirmarDesativar(false)}
        footer={
          <div className="mx-rest-rodape">
            <button
              type="button"
              className="mx-botao-secundario"
              disabled={agindo}
              onClick={() => setConfirmarDesativar(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="mx-botao-destrutivo botao-direita"
              data-testid="integracao.compat.confirmar-desativar"
              disabled={agindo}
              onClick={() => void acionarDesativar()}
            >
              Desativar modo
            </button>
          </div>
        }
      >
        <div className="mx-rest-modal">
          <Notice tone="warning">
            As credenciais de compatibilidade serão revogadas imediatamente e a empresa retornará ao modo padrão.
          </Notice>
        </div>
      </Dialog>
    </div>
  );
}
