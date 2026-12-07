'use client';

import { useState, type ReactNode } from 'react';
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { EmpresaDadosSchema } from '@macuxi/core/contracts';
import { usePode } from '@macuxi/platform-sdk/react';
import {
  api,
  apiFetch,
  ApiRequestError,
  downloadBlob,
  filenameFromDisposition,
  getToken,
  useSession,
} from '@macuxi/platform-sdk/web';
import { Button, ErrorBlock, LoadingBlock, PageHeader, RodapeFixo, useToast, type ResultadoDaCopia } from '@macuxi/ui/web';
import { CODIGO_CONECTOR_SEM_PACOTE, Uuid, type ConectorResumo, type LinkDownloadConector } from '../../contracts';
import { gerarPdfGuiaConector, NOME_ARQUIVO_GUIA_CONECTOR } from '../../domain/guia-conector-pdf';
import { useClienteDoBko, type ClienteIntegracao } from '../lib/cliente';
import { servicoIntegracaoDaEmpresa } from '../lib/empresa-integracao';
import { escopoDaEmpresa } from '../lib/escopo-empresa';
import { qk, useSessaoDoBko } from '../lib/queries';
import { ControlesIntegracaoEmpresa, type AbaModoIntegracaoEmpresa } from './controles-integracao-empresa';
import { mensagemDaIntegracao } from './downloads-empresa';
import { MonitorPainel } from './monitor-painel';

export interface EmpresaIntegracaoPageProps {
  /** Ativa o modo plataforma (`super_admin`), permitindo operar na empresa selecionada sem sessão JWT comum do BKO. */
  superAdmin?: boolean;
  /** UUID da empresa ativa no contexto de plataforma (`super_admin`) para isolar cache e estado por tenant. */
  tenantId?: string | null;
  /** Escopo explícito de cache/estado (opcional; padrão: `bko:<tid>:<uid>` no BKO ou `portal:<tenantId>` no super_admin). */
  escopo?: string | null;
  /** Nome da empresa exibido abaixo do título (fallback: sessão do BKO ou `GET /v1/core/empresa/dados` no modo super_admin). */
  empresaNome?: string | null;
  /** Código da empresa exibido ao lado do nome (fallback: sessão do BKO ou `GET /v1/core/empresa/dados` no modo super_admin). */
  empresaCodigo?: string | null;
  /** Fuso horário IANA da empresa ativa (fallback: sessão do BKO, `GET /v1/core/empresa/dados` ou `America/Manaus`). */
  fuso?: string;
  /**
   * Conteúdo exclusivo de plataforma para a seção "Entidades e cargas" dentro do modal Endpoints (ex.: tabela de entidades
   * com Visualizar log, Reprocessar e Zerar dados). Renderizado somente no modo `super_admin`; ignorado para usuário comum do BKO.
   */
  slotAbaDadosPlataforma?: ReactNode | ((conector: ConectorResumo) => ReactNode);
  /**
   * Ações exclusivas de plataforma na barra inferior única da página (ex.: Zerar dados / atalhos de plataforma).
   * Renderizado somente no modo `super_admin`; ignorado para usuário comum do BKO.
   */
  slotAcoesPlataforma?: ReactNode;
  /** Ação customizada do botão/link Guia do Conector (PDF) no modal Conector local; fallback funciona em BKO e super_admin. */
  acaoGuiaConector?: ReactNode;
  /** Handler opcional para download do Guia da API (PDF) dentro do modal Endpoints. */
  aoBaixarGuiaApi?: () => void;
  /** Handler opcional para download do pacote pronto `views-winthor.sql` (ADR 0092). */
  aoBaixarViewsWinthor?: () => void;
  /** Permite copiar chave com reautenticação (padrão: `true`). */
  podeCopiar?: boolean;
  /** Serviço customizado de operações de integração (padrão: `servicoIntegracaoDaEmpresa(api, ...)`). */
  operacoes?: ReturnType<typeof servicoIntegracaoDaEmpresa>;
  /** Cliente customizado do monitor de sincronização (padrão: `api` do SDK com o escopo ativo). */
  monitor?: ClienteIntegracao;
  /** Handler customizado de cópia de chave (padrão: reautenticação via `operacoes.copiarChave`). */
  aoCopiar?: (id: string, senha: string) => Promise<ResultadoDaCopia>;
  /** Tradutor customizado de mensagens de erro (padrão: `mensagemDaIntegracao`). */
  mensagemDoErro?: (erro: unknown) => string;
  /** Aba inicial selecionada (padrão: `'api'`). */
  abaInicial?: AbaModoIntegracaoEmpresa;
}

type UsuarioSessaoIntegracao = {
  id: string;
  tenant_id?: string;
  perfil?: string | null;
  fuso?: string;
  empresa_nome?: string | null;
  empresa_codigo?: string | null;
  tenant_nome?: string | null;
  tenant_codigo?: string | null;
};

async function copiar(operacoes: ReturnType<typeof servicoIntegracaoDaEmpresa>, id: string, senha: string): Promise<ResultadoDaCopia> {
  try {
    const { chave } = await operacoes.copiarChave(id, senha);
    return { chave };
  } catch (erro) {
    if (erro instanceof ApiRequestError) {
      if (erro.status === 422) return { recusa: 'senha_incorreta' };
      if (erro.status === 429) return { recusa: 'bloqueado' };
      if (erro.status === 409) return { recusa: 'nao_copiavel' };
    }
    return { recusa: 'indisponivel' };
  }
}

/** Resolve o escopo de cache/isolamento da integração para BKO comum (`bko:<tid>:<uid>`) ou `super_admin` (`portal:<tenantId>`). */
export function resolverEscopoIntegracaoEmpresa({
  ehSuperAdmin,
  escopoProp,
  tenantId,
  statusSessao,
  usuario,
  token,
}: {
  ehSuperAdmin: boolean;
  escopoProp?: string | null;
  tenantId?: string | null;
  statusSessao: string;
  usuario: UsuarioSessaoIntegracao | null;
  token: string | null;
}): string | null {
  const explicito = escopoProp?.trim();
  if (explicito) return explicito;

  const escopoBko = statusSessao === 'authenticated' && token ? escopoDaEmpresa(usuario, token) : null;
  if (!ehSuperAdmin) return escopoBko;

  if (tenantId && Uuid.safeParse(tenantId).success) return `portal:${tenantId}`;
  if (escopoBko) return escopoBko;
  if (usuario?.tenant_id && Uuid.safeParse(usuario.tenant_id).success) return `portal:${usuario.tenant_id}`;
  return null;
}

/** Conteúdo de "Entidades e cargas" no modal Endpoints: usa o slot de plataforma somente para `super_admin`. */
export function resolverConteudoEntidadesIntegracao({
  ehSuperAdmin,
  slotAbaDadosPlataforma,
  secaoMonitor,
}: {
  ehSuperAdmin: boolean;
  slotAbaDadosPlataforma?: ReactNode | ((conector: ConectorResumo) => ReactNode);
  secaoMonitor: ReactNode;
}): ReactNode | ((conector: ConectorResumo) => ReactNode) {
  if (ehSuperAdmin && slotAbaDadosPlataforma !== undefined) return slotAbaDadosPlataforma;
  return secaoMonitor;
}

/** Ações de plataforma no rodapé fixo: exibidas somente para `super_admin`, nunca para usuário comum do BKO. */
export function resolverAcoesPlataformaIntegracao({
  ehSuperAdmin,
  slotAcoesPlataforma,
}: {
  ehSuperAdmin: boolean;
  slotAcoesPlataforma?: ReactNode;
}): ReactNode | undefined {
  return ehSuperAdmin ? slotAcoesPlataforma : undefined;
}

/**
 * Gera e baixa o Guia do Conector em PDF tanto no BKO quanto para `super_admin`:
 * tenta obter o link temporário real via `operacoes.baixarConector()` (`POST /v1/integracao/conector/download`);
 * se o pacote não estiver publicado neste servidor (404/501/503), entrega o PDF do guia sem o link presign.
 */
export async function baixarGuiaConectorEmpresa(
  operacoes: Pick<ReturnType<typeof servicoIntegracaoDaEmpresa>, 'baixarConector'>,
  fuso?: string,
  aoBaixar: (blob: Blob, nomeArquivo: string) => void = downloadBlob,
): Promise<{ comLink: boolean }> {
  let link: LinkDownloadConector | null = null;
  try {
    link = await operacoes.baixarConector();
  } catch (erro) {
    const semPacote =
      erro instanceof ApiRequestError &&
      ((erro.status === 404 && [CODIGO_CONECTOR_SEM_PACOTE, 'NAO_ENCONTRADO', 'http_404'].includes(erro.code)) ||
        erro.status === 501 ||
        erro.status === 503);
    if (!semPacote) throw erro;
  }
  const bytes = gerarPdfGuiaConector({ link, fuso });
  const copia = new Uint8Array(bytes.byteLength);
  copia.set(bytes);
  aoBaixar(new Blob([copia.buffer], { type: 'application/pdf' }), NOME_ARQUIVO_GUIA_CONECTOR);
  return { comLink: link !== null };
}

/** Botão padrão de Guia do Conector (PDF) que funciona tanto no BKO quanto no modo `super_admin` (via SDK `api`). */
export function BotaoGuiaConectorEmpresa({
  operacoes,
  fuso,
  mensagemDoErro,
}: {
  operacoes: Pick<ReturnType<typeof servicoIntegracaoDaEmpresa>, 'baixarConector'>;
  fuso?: string;
  mensagemDoErro: (erro: unknown) => string;
}) {
  const toast = useToast();
  const [baixando, setBaixando] = useState(false);

  const baixar = async () => {
    if (baixando) return;
    setBaixando(true);
    try {
      await baixarGuiaConectorEmpresa(operacoes, fuso);
    } catch (erro) {
      if (erro instanceof ApiRequestError && erro.status === 429) {
        toast('warning', 'Muitos links seguidos. Espere um minuto e tente de novo.');
      } else {
        toast('danger', mensagemDoErro(erro));
      }
    } finally {
      setBaixando(false);
    }
  };

  return (
    <Button
      type="button"
      variant="primary"
      data-testid="integracao.guia-conector"
      disabled={baixando}
      onClick={() => void baixar()}
    >
      {baixando ? 'Gerando o guia…' : 'Baixar Guia do Conector (PDF)'}
    </Button>
  );
}

/**
 * Área Empresa › Integração unificada no BKO e no modo `super_admin` (R5, T-0226, T-0236, Fase FDV-2C):
 * - quem tem `conector.gerenciar` (admin, concessão explícita ou `super_admin`) vê a tela limpa e agnóstica em Tabela Modelo 1;
 *   o Monitor de sincronização / entidades (ou `slotAbaDadosPlataforma` no `super_admin`) vai dentro do modal Endpoints
 *   (`conteudoEntidades`), sem ficar solto embaixo;
 * - ações exclusivas de plataforma (`slotAcoesPlataforma`) entram no rodapé único somente para `super_admin`;
 * - quem tem `monitor.ver` sem `conector.gerenciar` (analista) preserva o acesso somente leitura ao Monitor de sincronização
 *   com o botão padrão "Atualizar" consolidado no `RodapeFixo`.
 */
export function EmpresaIntegracaoPage({
  superAdmin,
  tenantId,
  escopo: escopoProp,
  empresaNome: empresaNomeProp,
  empresaCodigo: empresaCodigoProp,
  fuso: fusoProp,
  slotAbaDadosPlataforma,
  slotAcoesPlataforma,
  acaoGuiaConector,
  aoBaixarGuiaApi,
  aoBaixarViewsWinthor,
  podeCopiar = true,
  operacoes: operacoesProp,
  monitor: monitorProp,
  aoCopiar: aoCopiarProp,
  mensagemDoErro: mensagemDoErroProp,
  abaInicial,
}: EmpresaIntegracaoPageProps = {}) {
  const s = useSession<UsuarioSessaoIntegracao>();
  const sessao = useSessaoDoBko();
  const cliente = useClienteDoBko();
  const qc = useQueryClient();
  const toast = useToast();
  const podeGerenciarSessao = usePode('conector.gerenciar');
  const podeMonitorSessao = usePode('monitor.ver');

  const ehSuperAdmin = superAdmin === true || (superAdmin === undefined && s.user?.perfil === 'super_admin');
  const podeGerenciar = ehSuperAdmin || podeGerenciarSessao;
  const podeMonitor = ehSuperAdmin || podeMonitorSessao;

  const escopo = resolverEscopoIntegracaoEmpresa({
    ehSuperAdmin,
    escopoProp,
    tenantId,
    statusSessao: s.status,
    usuario: s.user,
    token: s.token,
  });

  const [atualizandoMonitor, setAtualizandoMonitor] = useState(false);
  const buscandoMonitor = useIsFetching({ queryKey: qk.monitor(escopo || '') }) > 0;

  const empresaNomeDireto = empresaNomeProp ?? s.user?.empresa_nome ?? s.user?.tenant_nome ?? null;
  const empresaCodigoDireto = empresaCodigoProp ?? s.user?.empresa_codigo ?? s.user?.tenant_codigo ?? null;
  const precisaBuscarEmpresa = ehSuperAdmin && Boolean(escopo) && (!empresaNomeDireto || !empresaCodigoDireto);

  const qEmpresaDados = useQuery({
    queryKey: ['integracao', escopo ?? '', 'empresa-dados'] as const,
    enabled: precisaBuscarEmpresa,
    staleTime: 60_000,
    queryFn: async ({ signal }) => EmpresaDadosSchema.parse(await api<unknown>('/core/empresa/dados', { signal })),
  });

  if (!ehSuperAdmin && s.status === 'loading') return <LoadingBlock />;
  if (!escopo || (!podeGerenciar && !podeMonitor)) {
    return <ErrorBlock message="A integração da empresa requer acesso à integração na sessão da empresa." />;
  }

  const operacoes =
    operacoesProp ??
    (ehSuperAdmin
      ? servicoIntegracaoDaEmpresa(api)
      : servicoIntegracaoDaEmpresa(api, () => escopoDaEmpresa(s.user, getToken() ?? '') === escopo));

  const traduzirErro = mensagemDoErroProp ?? mensagemDaIntegracao;
  const empresaNome = empresaNomeDireto ?? qEmpresaDados.data?.razao_social ?? null;
  const empresaCodigo = empresaCodigoDireto ?? qEmpresaDados.data?.codigo ?? null;
  const fusoEfetivo = fusoProp ?? s.user?.fuso ?? qEmpresaDados.data?.fuso ?? sessao.fuso;
  const monitorCarregando = atualizandoMonitor || buscandoMonitor;

  const monitorInativo: ClienteIntegracao = monitorProp
    ? { ...monitorProp, ativo: false }
    : ehSuperAdmin
      ? { chamar: api, escopo, ativo: false }
      : { ...cliente, ativo: false, escopo };

  const monitorAtivo: ClienteIntegracao = monitorProp
    ? { ...monitorProp, ativo: true }
    : ehSuperAdmin
      ? { chamar: api, escopo, ativo: true }
      : { ...cliente, ativo: true, escopo };

  const atualizarMonitor = () => {
    setAtualizandoMonitor(true);
    void qc.refetchQueries({ queryKey: qk.monitor(escopo), type: 'active' }).finally(() => setAtualizandoMonitor(false));
  };

  const baixarViewsWinthorPadrao = async () => {
    try {
      const res = await apiFetch('/integracao/compat/views-winthor.sql');
      downloadBlob(
        await res.blob(),
        filenameFromDisposition(res.headers.get('content-disposition'), 'views-winthor.sql'),
      );
    } catch (erro) {
      if (erro instanceof ApiRequestError && erro.status === 404 && ['NAO_ENCONTRADO', 'http_404'].includes(erro.code)) {
        toast('warning', 'Arquivo views-winthor.sql ainda não disponível neste servidor.');
      } else {
        toast('danger', traduzirErro(erro));
      }
    }
  };

  const secaoMonitor = podeMonitor ? (
    <section
      aria-labelledby="integracao-monitor"
      className="secao-monitor-fdv"
      data-testid="empresa-integracao.monitor"
    >
      <div className="secao-monitor-cab-fdv">
        <h2 id="integracao-monitor" className="secao-monitor-titulo-fdv">
          Monitor de sincronização
        </h2>
      </div>
      <MonitorPainel cliente={monitorAtivo} tz={fusoEfetivo} perfil={ehSuperAdmin ? 'admin' : sessao.perfil} />
    </section>
  ) : null;

  const conteudoEntidades = resolverConteudoEntidadesIntegracao({
    ehSuperAdmin,
    slotAbaDadosPlataforma,
    secaoMonitor,
  });

  const acoesPlataforma = resolverAcoesPlataformaIntegracao({
    ehSuperAdmin,
    slotAcoesPlataforma,
  });

  const guiaConector = acaoGuiaConector ?? (
    <BotaoGuiaConectorEmpresa operacoes={operacoes} fuso={fusoEfetivo} mensagemDoErro={traduzirErro} />
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <PageHeader title="Integração" />
      {podeGerenciar ? (
        <ControlesIntegracaoEmpresa
          escopo={escopo}
          operacoes={operacoes}
          monitor={monitorInativo}
          fuso={fusoEfetivo}
          empresaNome={empresaNome}
          empresaCodigo={empresaCodigo}
          podeCopiar={podeCopiar}
          aoCopiar={aoCopiarProp ?? ((id, senha) => copiar(operacoes, id, senha))}
          mensagemDoErro={traduzirErro}
          acaoGuiaConector={guiaConector}
          aoBaixarGuiaApi={aoBaixarGuiaApi}
          aoBaixarViewsWinthor={aoBaixarViewsWinthor ?? (() => void baixarViewsWinthorPadrao())}
          conteudoEntidades={conteudoEntidades}
          slotAcoesPlataforma={acoesPlataforma}
          abaInicial={abaInicial}
        />
      ) : (
        <>
          {secaoMonitor}
          <RodapeFixo testId="empresa-integracao.rodape" rotulo="Ações da integração">
            <Button
              variant="secondary"
              disabled={monitorCarregando}
              data-testid="empresa-integracao.atualizar"
              onClick={atualizarMonitor}
            >
              {monitorCarregando ? 'Atualizando…' : 'Atualizar'}
            </Button>
          </RodapeFixo>
        </>
      )}
    </div>
  );
}

