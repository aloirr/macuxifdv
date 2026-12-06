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
import { Badge, CLASSE_CAMPO_BASE, ErrorBlock, LoadingBlock, PageHeader, Panel, RodapeFixo, TableScroll, td, th } from '@macuxi/ui/web';

import { chamarPortal, mensagemDoErro } from '@/lib/portal-api';
import { ACOMPANHAR_ACAO_MS, rotuloDoStatus, TEXTOS_EMPRESA_ACOES, tomDoStatus, type EmpresaResumo } from '@/lib/portal-empresa-acoes';
import { codigoDaLicenca, mascararCnpj } from '@/lib/portal-formato';
import { usoDaConsulta } from '@/lib/vigia-sessao';
import { TEXTOS_NOVA_EMPRESA } from '@/lib/portal-nova-empresa';
import { TEXTOS_PLANO } from '@/lib/portal-planos';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import { CAMINHO_EMPRESA_DADOS, comEmpresa, filtrarEmpresas } from '@/lib/portal-plataforma';
import { CAMINHO_NOVA_EMPRESA, destinoDaSessao, ehTimeMacuxi } from '@/lib/portal-sessao';
import { LinkBotao, useSessaoPortal } from './base';
import { BotaoAtualizar } from './botao-atualizar';
import { MolduraPlataforma } from './moldura-plataforma';
import { CelulaBackup, MenuDaEmpresa, useAcoesDasEmpresas } from './empresas-acoes';
import { NovaEmpresa } from './passo-empresa';

export const CHAVE_EMPRESAS = ['portal', 'empresas'] as const;

/** Backup ou exclusão rodando no worker: a lista se atualiza em ACOMPANHAR_ACAO_MS até terminar (ADR 0052). */
const rodando = (e: EmpresaResumo) => e.status === 'encerrado' || e.acoes?.ultimo_backup?.situacao === 'em_andamento' || e.acoes?.exclusao?.situacao === 'em_andamento';

export function useEmpresas() {
  return useQuery({
    queryKey: CHAVE_EMPRESAS,
    // a repetição automática (ações rodando) não conta como uso (ADR 0079 D2)
    queryFn: (ctx) => chamarPortal(ROTAS_PORTAL.empresas, { schema: ListaEmpresasSchema, uso: usoDaConsulta(ctx) }).then((r) => r.itens),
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
  return (
    <MolduraPlataforma>
      {pode ? <ListaEmpresas /> : <AbrindoAEmpresa />}
    </MolduraPlataforma>
  );
}

export function ListaEmpresas() {
  const q = useEmpresas();
  const acoes = useAcoesDasEmpresas(CHAVE_EMPRESAS);
  const [busca, setBusca] = useState('');
  if (q.isPending) return <LoadingBlock label="Buscando as empresas…" />;
  if (q.isError) return <ErrorBlock message={mensagemDoErro(q.error)} onRetry={() => void q.refetch()} />;

  const visiveis = filtrarEmpresas(q.data, busca);
  const comAcoes = q.data.some((e) => e.acoes);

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
                  {visiveis.map((e) => (
                    <tr key={e.id} data-testid={`empresas.linha-${e.codigo}`} className="hover:bg-ground">
                      <td className={td}>
                        <Link href={comEmpresa(CAMINHO_EMPRESA_DADOS, e.id)} data-testid={`empresas.abrir-${e.codigo}`} className="font-semibold text-ink no-underline hover:text-accent-ink hover:underline">
                          {e.razao_social}
                        </Link>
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
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </Panel>
        )}
        {acoes.fundo}
      </div>
      <RodapeFixo>
        <LinkBotao href={CAMINHO_NOVA_EMPRESA} testId="empresas.nova" primario>
          + {TEXTOS_NOVA_EMPRESA.titulo}
        </LinkBotao>
        <BotaoAtualizar
          testId="empresas.atualizar"
          atualizando={q.isFetching}
          aoAtualizar={() => q.refetch()}
        />
      </RodapeFixo>
    </>
  );
}

export function TelaNovaEmpresa() {
  const qc = useQueryClient();
  const pode = useSoTimeMacuxi();
  return (
    <MolduraPlataforma
      titulo={pode ? <PageHeader title={TEXTOS_NOVA_EMPRESA.titulo} /> : undefined}
    >
      {/* A lista em cache ainda não tem a empresa nova: invalida antes de ir à página dela (sem o aviso "não encontrada"). */}
      {pode ? <NovaEmpresa aoGravar={() => void qc.invalidateQueries({ queryKey: CHAVE_EMPRESAS })} /> : <AbrindoAEmpresa />}
    </MolduraPlataforma>
  );
}
