'use client';

/**
 * P1-3 (P1P2-SIM aprovado 03/12/2026; prints 01..03 e 07): Plataforma › Perfis, exclusivo do Master.
 * - Lista os 3 perfis fixos da plataforma: Master (Somente leitura), Administrador e Analista (Ações ▾ → Editar).
 * - Desktop: tabela em moldura única com PERFIL, RESUMO, USUÁRIOS (à direita) e ações.
 * - Mobile (<640 px): único cartão com os 3 perfis separados por divisórias horizontais.
 * - Sem botão "+ Novo": os 3 perfis são fixos.
 * - Modal Editar perfil: matriz de 7 assuntos × 4 verbos com "—" onde o verbo não se aplica, selos "Só o Master"
 *   (Perfis) e "Fixo" (Usuários da plataforma no Analista, trava D3), e barra única à esquerda no rodapé (Salvar + Cancelar).
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  EditarPerfilPlataformaRespostaSchema,
  ListaPerfisPlataformaSchema,
  RESUMO_PERFIL_PLATAFORMA,
  ROTULO_PERFIL_PLATAFORMA,
  ROTULO_VERBO_PLATAFORMA,
  VERBOS_PLATAFORMA,
  verboPlataformaSeAplica,
  type ListaPerfisPlataforma,
  type MatrizPerfisPlataforma,
  type PerfilPlataformaEditavelItem,
} from '@macuxi/platform-sdk';
import {
  Badge,
  Button,
  CLASSE_MOLDURA_TABELA,
  cx,
  Dialog,
  ErrorBlock,
  LoadingBlock,
  MenuAcoes,
  Notice,
  PageHeader,
  Panel,
  TableScroll,
  td,
  th,
} from '@macuxi/ui/web';

import { chamarPortal, ErroPortal, mensagemDoErro } from '@/lib/portal-api';
import {
  alternarPermissaoPlataforma,
  assuntoComFixoPlataforma,
  clonarMatrizPlataforma,
  diferencaMatrizPlataforma,
  LINHAS_MATRIZ_PLATAFORMA,
  parTravadoPlataforma,
  rotuloUsuariosPerfil,
  TEXTOS_PORTAL_PERFIS as T,
  tituloDialogoPerfil,
} from '@/lib/portal-perfis';
import { ROTAS_PORTAL } from '@/lib/portal-rotas';
import { SemAcessoTimeMacuxi, useTimeMacuxi } from './base';
import { MolduraPlataforma } from './moldura-plataforma';

export const CHAVE_PERFIS = ['portal', 'perfis'] as const;

/** Classes dedicadas à matriz do modal sem `px-3`/`text-left` conflitantes (evita cascata sobre `px-1.5` e `text-center` em 390 px). */
const TH_MATRIZ_BASE = 'border-b-2 border-accent bg-neutral-soft py-2.5 text-[12px] font-semibold uppercase tracking-[0.04em] text-ink-2';
const TH_MATRIZ_ASSUNTO = cx(TH_MATRIZ_BASE, 'px-2 text-left sm:px-3');
const TH_MATRIZ_VERBO = cx(TH_MATRIZ_BASE, 'px-1.5 text-center sm:px-3');
const TD_MATRIZ_ASSUNTO = 'border-b border-line px-2 py-2.5 text-left text-[15px] font-semibold text-ink sm:px-3';
const TD_MATRIZ_CELULA = 'border-b border-line px-1.5 py-2 text-center align-middle text-[15px] text-ink sm:px-3';

export function TelaPerfis() {
  const pode = useTimeMacuxi();
  const q = useQuery({
    queryKey: CHAVE_PERFIS,
    queryFn: () => chamarPortal(ROTAS_PORTAL.perfis, { schema: ListaPerfisPlataformaSchema }),
    enabled: pode === true,
    retry: false,
  });

  return (
    <MolduraPlataforma
      titulo={
        pode ? (
          <div className="flex flex-col gap-1">
            <nav aria-label="Trilha" className="text-[13px] text-ink-2">
              <span>{T.trilhaGrupo}</span>
              <span aria-hidden="true" className="mx-1.5">›</span>
              <span aria-current="page" className="text-ink">{T.trilhaPagina}</span>
            </nav>
            <PageHeader
              title={T.titulo}
              actions={q.data ? <span className="text-[13px] text-ink-2">{T.contagemFixa}</span> : undefined}
            />
          </div>
        ) : undefined
      }
    >
      {pode === null ? (
        <LoadingBlock label={T.carregando} />
      ) : pode ? (
        <ConteudoPerfis consulta={q} />
      ) : (
        <SemAcessoTimeMacuxi testId="perfis.sem-acesso" />
      )}
    </MolduraPlataforma>
  );
}

export function ConteudoPerfis({
  consulta,
}: {
  consulta: {
    data: ListaPerfisPlataforma | undefined;
    isPending: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => Promise<unknown>;
  };
}) {
  const qc = useQueryClient();
  const [editando, setEditando] = useState<PerfilPlataformaEditavelItem | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);

  if (consulta.isPending) return <LoadingBlock label={T.carregando} />;
  if (consulta.isError) {
    if (consulta.error instanceof ErroPortal && consulta.error.status === 403) {
      return (
        <Panel>
          <div data-testid="perfis.so-master" className="py-4 text-[15px] font-semibold text-ink">
            {T.semAcesso}
          </div>
        </Panel>
      );
    }
    return <ErrorBlock message={mensagemDoErro(consulta.error)} onRetry={() => void consulta.refetch()} />;
  }

  const dados = consulta.data;
  if (!dados) return null;

  const aoAbrirEditar = (item: PerfilPlataformaEditavelItem) => {
    setSucesso(null);
    setEditando(item);
  };

  return (
    <div className="flex flex-col gap-3">
      <div aria-live="polite">
        {sucesso && (
          <div data-testid="perfis.sucesso">
            <Notice tone="success" onClose={() => setSucesso(null)}>
              {sucesso}
            </Notice>
          </div>
        )}
      </div>

      {/* Desktop (>= 640 px): moldura única rente ao cabeçalho (PNG 01) */}
      <div className={cx(CLASSE_MOLDURA_TABELA, 'hidden overflow-hidden sm:block')}>
        <TableScroll minWidth={640}>
          <table data-testid="perfis.tabela" className="w-full border-collapse text-[15px]">
            <caption className="sr-only">{T.titulo}</caption>
            <thead>
              <tr>
                <th scope="col" className={th}>Perfil</th>
                <th scope="col" className={th}>Resumo</th>
                <th scope="col" className={cx(th, '!text-right')}>Usuários</th>
                <th scope="col" className={cx(th, '!text-right')}><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              <tr data-testid="perfis.linha.superadmin">
                <td className={cx(td, 'font-semibold text-ink')}>{ROTULO_PERFIL_PLATAFORMA.superadmin}</td>
                <td className={td}>{RESUMO_PERFIL_PLATAFORMA.superadmin}</td>
                <td className={cx(td, 'text-right tabular-nums')}>{dados.contagens.superadmin}</td>
                <td className={cx(td, 'text-right whitespace-nowrap text-ink-2')}>{T.somenteLeitura}</td>
              </tr>
              {dados.perfis.map((item) => {
                const rotulo = ROTULO_PERFIL_PLATAFORMA[item.perfil];
                return (
                  <tr key={item.perfil} data-testid={`perfis.linha.${item.perfil}`}>
                    <td className={cx(td, 'font-semibold text-ink')}>{rotulo}</td>
                    <td className={td}>{RESUMO_PERFIL_PLATAFORMA[item.perfil]}</td>
                    <td className={cx(td, 'text-right tabular-nums')}>{dados.contagens[item.perfil]}</td>
                    <td className={cx(td, 'text-right')}>
                      <div className="inline-flex justify-end">
                        <MenuAcoes
                          variante="acoes"
                          nome={rotulo}
                          rotulo={`Ações de ${rotulo}`}
                          testId={`perfis.acoes.${item.perfil}`}
                          acoes={[
                            {
                              id: 'editar',
                              rotulo: 'Editar',
                              testId: `perfis.editar.${item.perfil}`,
                              aoEscolher: () => aoAbrirEditar(item),
                            },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      </div>

      {/* Mobile (< 640 px): único cartão arredondado com divisórias entre os 3 perfis (PNG 03) */}
      <div
        data-testid="perfis.cartoes"
        className={cx(CLASSE_MOLDURA_TABELA, 'divide-y divide-line overflow-hidden sm:hidden')}
      >
        <div className="flex flex-col gap-1 p-4">
          <strong className="text-[15px] font-semibold text-ink">{ROTULO_PERFIL_PLATAFORMA.superadmin}</strong>
          <span className="text-[15px] text-ink-2">{RESUMO_PERFIL_PLATAFORMA.superadmin}</span>
          <span className="text-[13px] text-ink-2">{rotuloUsuariosPerfil(dados.contagens.superadmin)}</span>
          <span className="pt-2 text-[15px] text-ink-2">{T.somenteLeitura}</span>
        </div>
        {dados.perfis.map((item) => {
          const rotulo = ROTULO_PERFIL_PLATAFORMA[item.perfil];
          return (
            <div key={item.perfil} className="flex flex-col gap-1 p-4">
              <strong className="text-[15px] font-semibold text-ink">{rotulo}</strong>
              <span className="text-[15px] text-ink-2">{RESUMO_PERFIL_PLATAFORMA[item.perfil]}</span>
              <span className="text-[13px] text-ink-2">{rotuloUsuariosPerfil(dados.contagens[item.perfil])}</span>
              <div className="pt-2">
                <MenuAcoes
                  variante="acoes"
                  nome={rotulo}
                  rotulo={`Ações de ${rotulo}`}
                  testId={`perfis.acoes-mobile.${item.perfil}`}
                  acoes={[
                    {
                      id: 'editar',
                      rotulo: 'Editar',
                      aoEscolher: () => aoAbrirEditar(item),
                    },
                  ]}
                />
              </div>
            </div>
          );
        })}
      </div>

      {editando && (
        <ModalEditarPerfil
          item={editando}
          onClose={() => setEditando(null)}
          onSalvo={(novaMatriz) => {
            qc.setQueryData<ListaPerfisPlataforma>(CHAVE_PERFIS, (atual) =>
              atual
                ? {
                    ...atual,
                    perfis: atual.perfis.map((p) =>
                      p.perfil === editando.perfil ? { ...p, permissoes: novaMatriz } : p,
                    ),
                  }
                : atual,
            );
            setEditando(null);
            setSucesso(T.salvo);
          }}
        />
      )}
    </div>
  );
}

export function ModalEditarPerfil({
  item,
  onClose,
  onSalvo,
}: {
  item: PerfilPlataformaEditavelItem;
  onClose: () => void;
  onSalvo: (permissoes: MatrizPerfisPlataforma) => void;
}) {
  const [matriz, setMatriz] = useState<MatrizPerfisPlataforma>(() => clonarMatrizPlataforma(item.permissoes));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async () => {
    setErro(null);
    const diff = diferencaMatrizPlataforma(item.permissoes, matriz);
    if (!diff) {
      setErro(T.nadaAlterado);
      return;
    }
    setSalvando(true);
    try {
      const resp = await chamarPortal(ROTAS_PORTAL.perfil(item.perfil), {
        metodo: 'PUT',
        corpo: { permissoes: diff },
        schema: EditarPerfilPlataformaRespostaSchema,
      });
      onSalvo(resp.permissoes);
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog
      open
      largura="larga"
      title={tituloDialogoPerfil(item.perfil)}
      onClose={() => {
        if (!salvando) onClose();
      }}
      footer={
        <div className="flex w-full flex-wrap items-center justify-start gap-2">
          <Button
            variant="primary"
            data-testid="perfis.modal.salvar"
            disabled={salvando}
            onClick={() => void salvar()}
          >
            {salvando ? T.salvando : T.salvar}
          </Button>
          <Button
            variant="secondary"
            data-testid="perfis.modal.cancelar"
            disabled={salvando}
            onClick={onClose}
          >
            {T.cancelar}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {erro && (
          <div data-testid="perfis.modal.erro">
            <Notice tone="danger" onClose={() => setErro(null)}>
              {erro}
            </Notice>
          </div>
        )}
        <div className={cx(CLASSE_MOLDURA_TABELA, 'overflow-hidden')}>
          <div className="overflow-x-auto">
            <table data-testid="perfis.modal.matriz" className="w-full border-collapse text-[15px]">
              <caption className="sr-only">Matriz de permissões de {ROTULO_PERFIL_PLATAFORMA[item.perfil]}</caption>
              <thead>
                <tr>
                  <th scope="col" className={TH_MATRIZ_ASSUNTO}>Assunto</th>
                  {VERBOS_PLATAFORMA.map((v) => (
                    <th key={v} scope="col" className={TH_MATRIZ_VERBO}>
                      {ROTULO_VERBO_PLATAFORMA[v]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {LINHAS_MATRIZ_PLATAFORMA.map((linha) => {
                  const fixoLinha = linha.tipo === 'assunto' && assuntoComFixoPlataforma(item, linha.assunto);
                  return (
                    <tr key={linha.rotulo}>
                      <th scope="row" className={TD_MATRIZ_ASSUNTO}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{linha.rotulo}</span>
                          {linha.tipo === 'perfis' && <Badge tone="neutral">{T.seloMaster}</Badge>}
                          {fixoLinha && <Badge tone="neutral">{T.seloFixo}</Badge>}
                        </div>
                      </th>
                      {VERBOS_PLATAFORMA.map((v) => {
                        if (linha.tipo === 'perfis') {
                          return (
                            <td key={v} className={TD_MATRIZ_CELULA}>
                              <span className="inline-flex h-10 w-10 items-center justify-center">
                                <input
                                  type="checkbox"
                                  checked={false}
                                  disabled
                                  readOnly
                                  aria-label={`${linha.rotulo}: ${ROTULO_VERBO_PLATAFORMA[v]}, só o Master`}
                                  className="h-5 w-5 cursor-not-allowed accent-accent opacity-45"
                                />
                              </span>
                            </td>
                          );
                        }
                        if (!verboPlataformaSeAplica(linha.assunto, v)) {
                          return (
                            <td key={v} className={cx(TD_MATRIZ_CELULA, 'text-ink-2')}>
                              <span aria-label="Não se aplica">—</span>
                            </td>
                          );
                        }
                        const travado = parTravadoPlataforma(item, linha.assunto, v);
                        const marcado = matriz[linha.assunto][v];
                        return (
                          <td key={v} className={TD_MATRIZ_CELULA}>
                            <label className="inline-flex h-10 w-10 items-center justify-center">
                              <input
                                type="checkbox"
                                checked={marcado}
                                disabled={travado || salvando}
                                aria-label={`${linha.rotulo}: ${ROTULO_VERBO_PLATAFORMA[v]}${travado ? ', fixo' : ''}`}
                                data-testid={`perfis.check.${linha.assunto}.${v}`}
                                onChange={(e) =>
                                  setMatriz((atual) =>
                                    alternarPermissaoPlataforma(atual, item, linha.assunto, v, e.target.checked),
                                  )
                                }
                                className={cx(
                                  'h-5 w-5 accent-accent',
                                  travado ? 'cursor-not-allowed opacity-55' : 'cursor-pointer',
                                )}
                              />
                            </label>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
