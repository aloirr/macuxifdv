'use client';

/**
 * Empresas do portal (T-0087; spec docs/design/telas/portal-config-enxuto.md §3, §4 e §11.5): lista (`GET /v1/plataforma/empresas`,
 * Empresa · Código · CNPJ · Plano · Situação · Criada em; o código da licença em maiúsculas) e "Nova empresa". testIDs: empresas.*.
 * ADR 0052 (spec portal-config-enxuto §15): com o bloco `acoes` na resposta, a lista ganha a coluna Backup e o menu "⋯" com
 * Backup, Inativar/Reativar e Excluir (`empresas-acoes.tsx`). Sem o bloco (servidor sem `MACUXI_EMPRESA_ACOES`), fica como era.
 * T-0093 (RN-CORE-33): as duas páginas são só do time da Macuxi; o admin do cliente vai para a página da empresa dele (ou para a
 * escolha, com 2+ sem escolher).
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ListaEmpresasSchema } from '@macuxi/platform-sdk';
import { Badge, Button, CLASSE_CAMPO_BASE, cx, ErrorBlock, LoadingBlock, Notice, PageHeader, Panel, RodapeFixo, TableScroll, td, th } from '@macuxi/ui/web';

import { chamarPortal, mensagemDoErro, sessaoAtivaPortal } from '@/lib/portal-api';
import { ACOMPANHAR_ACAO_MS, rotuloDoStatus, TEXTOS_EMPRESA_ACOES, tomDoStatus, type EmpresaResumo } from '@/lib/portal-empresa-acoes';
import { codigoDaLicenca, mascararCnpj } from '@/lib/portal-formato';
import { usoDaConsulta } from '@/lib/vigia-sessao';
import {
  TEXTOS_ASSISTENTE_EMPRESA,
  TEXTOS_NOVA_EMPRESA,
  type EmpresaCriadaNoPortal,
  type EstadoAssistenteNovaEmpresa,
} from '@/lib/portal-nova-empresa';
import { TEXTOS_PLANO } from '@/lib/portal-planos';
import { ehMasterNaSessao } from '@/lib/portal-perfis';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import { BKO_EMPRESA_DADOS, comEmpresa, filtrarEmpresas } from '@/lib/portal-plataforma';
import {
  CAMINHO_EMPRESAS,
  CAMINHO_NOVA_EMPRESA_POPUP,
  destinoDaSessao,
  ehTimeMacuxi,
  urlPedeNovaEmpresa,
} from '@/lib/portal-sessao';
import { useSessaoPortal } from './base';
import { BotaoAtualizar } from './botao-atualizar';
import { CelulaBackup, MenuDaEmpresa, useAcoesDasEmpresas } from './empresas-acoes';
import { JanelaNovaEmpresa } from './passo-empresa';

export const CHAVE_EMPRESAS = ['portal', 'empresas'] as const;

/** Backup ou exclusão rodando no worker: a lista se atualiza em ACOMPANHAR_ACAO_MS até terminar (ADR 0052). */
const rodando = (e: EmpresaResumo) => e.status === 'encerrado' || e.acoes?.ultimo_backup?.situacao === 'em_andamento' || e.acoes?.exclusao?.situacao === 'em_andamento';

export function useEmpresas(habilitado = true) {
  return useQuery({
    queryKey: CHAVE_EMPRESAS,
    // a repetição automática (ações rodando) não conta como uso (ADR 0079 D2)
    queryFn: (ctx) => chamarPortal(ROTAS_PORTAL.empresas, { schema: ListaEmpresasSchema, uso: usoDaConsulta(ctx) }).then((r) => r.itens),
    enabled: habilitado,
    // timer-permitido: ver ACOMPANHAR_ACAO_MS
    refetchInterval: (q) => (q.state.data?.some(rodando) ? ACOMPANHAR_ACAO_MS : false),
  });
}

const data = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/** Coluna Plano (§11.5): nome do plano ou "—" sem plano (`null` ou banco sem a 0071); `teste` = mostrar o selo "teste". */
export function celulaDoPlano(e: Pick<EmpresaResumo, 'plano' | 'em_teste'>): { nome: string; teste: boolean } {
  const nome = e.plano?.trim();
  return nome ? { nome, teste: e.em_teste === true } : { nome: '—', teste: false };
}

/** Confere se a linha corresponde à empresa recém-criada para aplicar o realce pós-criação na lista. */
export function ehEmpresaRecemCriada(e: Pick<EmpresaResumo, 'id' | 'codigo'>, recemCriada: EmpresaCriadaNoPortal | null): boolean {
  if (!recemCriada) return false;
  return e.id === recemCriada.tenant_id || e.codigo.toLowerCase() === recemCriada.codigo.toLowerCase();
}

function CelulaPlano({ empresa }: { empresa: EmpresaResumo }) {
  const { nome, teste } = celulaDoPlano(empresa);
  return (
    <span className="inline-flex items-center gap-1.5">
      {nome}
      {teste && <Badge tone="neutral">{TEXTOS_PLANO.teste}</Badge>}
    </span>
  );
}

/** Página só do time da Macuxi: o admin do cliente é levado à página inicial dele. `true` = pode mostrar. */
function useSoTimeMacuxi(): boolean {
  const sessao = useSessaoPortal();
  const router = useRouter();
  const cliente = sessao?.tipo === 'admin_cliente';
  useEffect(() => {
    if (sessao && cliente) router.replace(destinoDaSessao(sessao));
  }, [sessao, cliente, router]);
  return ehTimeMacuxi(sessao);
}

function AbrindoAEmpresa() {
  return <LoadingBlock label="Abrindo a sua empresa…" />;
}

export function TelaEmpresas() {
  const pode = useSoTimeMacuxi();
  return pode ? <ListaEmpresas /> : <AbrindoAEmpresa />;
}

function sincronizarUrlLista(abrirPopup: boolean) {
  if (typeof window === 'undefined' || typeof window.history?.replaceState !== 'function') return;
  try {
    const params = new URLSearchParams(window.location.search);
    if (abrirPopup) params.set('novo', '1');
    else params.delete('novo');
    const qs = params.toString();
    const destino = qs ? `${CAMINHO_EMPRESAS}?${qs}` : abrirPopup ? CAMINHO_NOVA_EMPRESA_POPUP : CAMINHO_EMPRESAS;
    window.history.replaceState(null, '', destino);
  } catch {
    // ambiente sem history mutável (ex.: testes)
  }
}

export interface PropsListaEmpresas {
  /** Abre o assistente "Nova empresa" em popup já na montagem (usado por `/config/empresas/nova`, `?novo=1` e testes). */
  abrirNovoInicial?: boolean;
  /** Termo inicial da busca (usado em testes para verificar preservação do filtro ao fundo). */
  buscaInicial?: string;
  /** Empresa recém-criada em destaque (usado em testes). */
  recemCriadaInicial?: EmpresaCriadaNoPortal | null;
  /** Estado inicial opcional do assistente em popup (usado em testes). */
  estadoAssistenteInicial?: Partial<EstadoAssistenteNovaEmpresa>;
  /** Estado inicial do diálogo de descarte do assistente (usado em testes). */
  confirmandoDescarteInicial?: boolean;
  /** Estado inicial de envio do assistente (usado em testes). */
  enviandoInicial?: boolean;
}

export function ListaEmpresas({
  abrirNovoInicial = false,
  buscaInicial = '',
  recemCriadaInicial = null,
  estadoAssistenteInicial,
  confirmandoDescarteInicial = false,
  enviandoInicial = false,
}: PropsListaEmpresas = {}) {
  const qc = useQueryClient();
  const sessao = useSessaoPortal();
  const sessaoAtiva = useQuery({
    queryKey: ['portal', 'sessao-ativa', sessao?.tipo ?? '', sessao?.usuario?.nome ?? ''],
    queryFn: sessaoAtivaPortal,
    enabled: ehTimeMacuxi(sessao),
    retry: false,
    staleTime: 60_000,
  });
  const podeUsarPiloto = ehMasterNaSessao(sessaoAtiva.data);
  const q = useEmpresas();
  const acoes = useAcoesDasEmpresas(CHAVE_EMPRESAS);
  const [busca, setBusca] = useState(buscaInicial);
  const [novoAberto, setNovoAberto] = useState(abrirNovoInicial);
  const [recemCriada, setRecemCriada] = useState<EmpresaCriadaNoPortal | null>(recemCriadaInicial);

  useEffect(() => {
    if (typeof window !== 'undefined' && urlPedeNovaEmpresa(window.location.search)) {
      setNovoAberto(true);
    }
  }, []);

  if (q.isPending) return <LoadingBlock label="Buscando as empresas…" />;
  if (q.isError) return <ErrorBlock message={mensagemDoErro(q.error)} onRetry={() => void q.refetch()} />;

  const visiveis = filtrarEmpresas(q.data, busca);
  const comAcoes = q.data.some((e) => e.acoes);

  const abrirNovo = () => {
    setNovoAberto(true);
    sincronizarUrlLista(true);
  };

  const fecharNovo = () => {
    setNovoAberto(false);
    sincronizarUrlLista(false);
  };

  const aoCriarEmpresa = (criada: EmpresaCriadaNoPortal) => {
    setNovoAberto(false);
    sincronizarUrlLista(false);
    setRecemCriada(criada);
    void qc.invalidateQueries({ queryKey: CHAVE_EMPRESAS });
  };

  return (
    <>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PageHeader
            title={
              <>
                Empresas <span className="text-[18px] font-medium text-ink-2">· {visiveis.length}</span>
              </>
            }
          />
          <input
            type="search"
            value={busca}
            onChange={(ev) => setBusca(ev.target.value)}
            placeholder="Buscar por código ou nome"
            aria-label="Buscar por código ou nome"
            data-testid="empresas.busca"
            className={`${CLASSE_CAMPO_BASE} w-full sm:w-80`}
          />
        </div>
        {recemCriada && (
          <div data-testid="empresas.criada-aviso">
            <Notice tone="success" onClose={() => setRecemCriada(null)}>
              {TEXTOS_ASSISTENTE_EMPRESA.criadaNaLista(recemCriada.razao_social, recemCriada.codigo)}
            </Notice>
          </div>
        )}
        {acoes.topo}
        {visiveis.length === 0 ? (
          <Panel>
            <span data-testid="empresas.vazio" className="py-4 text-[15px] text-ink-2">
              {q.data.length === 0 ? 'Nenhuma empresa ainda.' : 'Nenhuma empresa encontrada para a busca.'}
            </span>
          </Panel>
        ) : (
          <Panel>
            <TableScroll minWidth={comAcoes ? 920 : 680}>
              <table data-testid="empresas.lista" className="w-full table-auto border-collapse text-[14px]">
                <thead>
                  <tr>
                    <th className={th}>Empresa</th>
                    <th className={`${th} w-[1%] whitespace-nowrap`}>Código</th>
                    <th className={`${th} w-[1%] whitespace-nowrap`}>CNPJ</th>
                    <th className={`${th} w-[1%] whitespace-nowrap`}>Plano</th>
                    <th className={`${th} w-[1%] whitespace-nowrap`}>Situação</th>
                    <th className={`${th} w-[1%] whitespace-nowrap`}>Criada em</th>
                    {comAcoes && <th className={`${th} w-[1%] whitespace-nowrap`}>{TEXTOS_EMPRESA_ACOES.colunaBackup}</th>}
                    {comAcoes && <th className={`${th} w-[1%] text-right whitespace-nowrap`}>{TEXTOS_EMPRESA_ACOES.colunaAcoes}</th>}
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((e) => {
                    const destacada = ehEmpresaRecemCriada(e, recemCriada);
                    return (
                      <tr
                        key={e.id}
                        data-testid={`empresas.linha-${e.codigo}`}
                        data-destaque={destacada ? 'recem-criada' : undefined}
                        className={destacada ? 'bg-[var(--mx-cor-nevoa)]' : 'hover:bg-ground'}
                      >
                        <td className={cx(td, destacada && 'border-l-4 border-l-accent')}>
                          <span className="inline-flex flex-wrap items-center gap-2">
                            <Link
                              href={comEmpresa(BKO_EMPRESA_DADOS, e.id)}
                              data-testid={`empresas.abrir-${e.codigo}`}
                              className="font-semibold text-ink no-underline hover:text-accent-ink hover:underline"
                            >
                              {e.razao_social}
                            </Link>
                            {destacada && (
                              <span data-testid={`empresas.nova-selo-${e.codigo}`}>
                                <Badge tone="success">{TEXTOS_ASSISTENTE_EMPRESA.seloNova}</Badge>
                              </span>
                            )}
                          </span>
                        </td>
                        <td className={`${td} w-[1%] font-mono whitespace-nowrap`}>{codigoDaLicenca(e.codigo)}</td>
                        <td className={`${td} w-[1%] whitespace-nowrap tabular-nums`}>{e.cnpj ? mascararCnpj(e.cnpj) : '—'}</td>
                        <td className={`${td} w-[1%] whitespace-nowrap`}>
                          <CelulaPlano empresa={e} />
                        </td>
                        <td className={`${td} w-[1%] whitespace-nowrap`} data-testid={`empresas.situacao-${e.codigo}`}>
                          <Badge tone={tomDoStatus(e.status)}>{rotuloDoStatus(e.status)}</Badge>
                        </td>
                        <td className={`${td} w-[1%] whitespace-nowrap tabular-nums`}>{data(e.criada_em)}</td>
                        {comAcoes && <td className={`${td} w-[1%] whitespace-nowrap`}>{e.acoes ? <CelulaBackup empresa={{ ...e, acoes: e.acoes }} pedindo={acoes.pedindoBackup.has(e.id)} /> : '—'}</td>}
                        {comAcoes && (
                          <td className={`${td} w-[1%] text-right whitespace-nowrap`}>
                            {e.acoes && <MenuDaEmpresa empresa={{ ...e, acoes: e.acoes }} acoes={acoes.menu({ ...e, acoes: e.acoes })} />}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          </Panel>
        )}
        {acoes.fundo}
      </div>
      <RodapeFixo>
        <Button type="button" variant="primary" data-testid="empresas.nova" onClick={abrirNovo}>
          + {TEXTOS_NOVA_EMPRESA.titulo}
        </Button>
        <BotaoAtualizar
          testId="empresas.atualizar"
          atualizando={q.isFetching}
          aoAtualizar={() => q.refetch()}
        />
      </RodapeFixo>
      {novoAberto && (
        <JanelaNovaEmpresa
          open={novoAberto}
          onClose={fecharNovo}
          aoCriar={aoCriarEmpresa}
          podeUsarPiloto={podeUsarPiloto}
          estadoInicial={estadoAssistenteInicial}
          confirmandoDescarteInicial={confirmandoDescarteInicial}
          enviandoInicial={enviandoInicial}
        />
      )}
    </>
  );
}

/**
 * Rota direta `/config/empresas/nova`: preserva favoritos e links diretos montando a `ListaEmpresas` com o assistente em
 * popup amplo já aberto sobre a lista (FDV-UI-04).
 */
export function TelaNovaEmpresa() {
  const pode = useSoTimeMacuxi();
  return pode ? <ListaEmpresas abrirNovoInicial /> : <AbrindoAEmpresa />;
}
