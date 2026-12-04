'use client';

/**
 * P1-3 (P1P2-SIM aprovado 03/12/2026; prints 01..03 e 07): Plataforma › Perfis, exclusivo do Master.
 * - Lista os 3 perfis fixos da plataforma: Master (Somente leitura), Administrador e Analista (Ações ▾ → Editar).
 * - Desktop: tabela com PERFIL, RESUMO, USUÁRIOS (à direita) e ações. Mobile (<640 px): 3 cartões empilhados.
 * - Sem botão "+ Novo": os 3 perfis são fixos.
 * - Modal Editar perfil: matriz de 7 assuntos × 4 verbos com "—" onde o verbo não se aplica, selos "Só o Master"
 *   (Perfis) e "Fixo" (Usuários da plataforma no Analista, trava D3), e barra única no rodapé (Salvar + Cancelar).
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

export function TelaPerfis() {
  const pode = useTimeMacuxi();
  return (
    <MolduraPlataforma
      titulo={
        pode ? (
          <div className="flex flex-col gap-1">
            <nav aria-label="Trilha" className="text-[13px] text-muted">
              <span>{T.trilhaGrupo}</span>
              <span aria-hidden="true" className="mx-1.5">›</span>
              <span aria-current="page" className="text-ink">{T.trilhaPagina}</span>
            </nav>
            <PageHeader
              title={T.titulo}
              actions={<span className="text-[14px] text-muted">{T.contagemFixa}</span>}
            />
          </div>
        ) : undefined
      }
    >
      {pode === null ? (
        <LoadingBlock label={T.carregando} />
      ) : pode ? (
        <ConteudoPerfis />
      ) : (
        <SemAcessoTimeMacuxi testId="perfis.sem-acesso" />
      )}
    </MolduraPlataforma>
  );
}

function ConteudoPerfis() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: CHAVE_PERFIS,
    queryFn: () => chamarPortal(ROTAS_PORTAL.perfis, { schema: ListaPerfisPlataformaSchema }),
    retry: false,
  });
  const [editando, setEditando] = useState<PerfilPlataformaEditavelItem | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);

  if (q.isPending) return <LoadingBlock label={T.carregando} />;
  if (q.isError) {
    if (q.error instanceof ErroPortal && q.error.status === 403) {
      return (
        <Panel>
          <div data-testid="perfis.so-master" className="py-4 text-[15px] font-semibold text-ink">
            {T.semAcesso}
          </div>
        </Panel>
      );
    }
    return <ErrorBlock message={mensagemDoErro(q.error)} onRetry={() => void q.refetch()} />;
  }

  const dados = q.data;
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

      {/* Desktop (>= 640 px): tabela padrão com Master em Somente leitura e Ações ▾ nos editáveis */}
      <div className="hidden sm:block">
        <Panel>
          <div className={CLASSE_MOLDURA_TABELA}>
            <TableScroll minWidth={640}>
              <table data-testid="perfis.tabela" className="w-full border-collapse text-[15px]">
                <caption className="sr-only">{T.titulo}</caption>
                <thead>
                  <tr>
                    <th scope="col" className={th}>Perfil</th>
                    <th scope="col" className={th}>Resumo</th>
                    <th scope="col" className={cx(th, 'text-right')}>Usuários</th>
                    <th scope="col" className={cx(th, 'text-right')}><span className="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody>
                  <tr data-testid="perfis.linha.superadmin" className="border-t border-line">
                    <td className={cx(td, 'font-semibold text-ink')}>{ROTULO_PERFIL_PLATAFORMA.superadmin}</td>
                    <td className={td}>{RESUMO_PERFIL_PLATAFORMA.superadmin}</td>
                    <td className={cx(td, 'text-right tabular-nums')}>{dados.contagens.superadmin}</td>
                    <td className={cx(td, 'text-right whitespace-nowrap text-muted')}>{T.somenteLeitura}</td>
                  </tr>
                  {dados.perfis.map((item) => {
                    const rotulo = ROTULO_PERFIL_PLATAFORMA[item.perfil];
                    return (
                      <tr key={item.perfil} data-testid={`perfis.linha.${item.perfil}`} className="border-t border-line">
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
        </Panel>
      </div>

      {/* Mobile (< 640 px): 3 cartões empilhados sem rolagem lateral (print 03) */}
      <div data-testid="perfis.cartoes" className="flex flex-col gap-3 sm:hidden">
        <Panel>
          <div className="flex flex-col gap-1.5">
            <strong className="text-[15px] font-semibold text-ink">{ROTULO_PERFIL_PLATAFORMA.superadmin}</strong>
            <span className="text-[14px] text-muted">{RESUMO_PERFIL_PLATAFORMA.superadmin}</span>
            <span className="text-[13px] text-muted">{rotuloUsuariosPerfil(dados.contagens.superadmin)}</span>
            <span className="pt-1.5 text-[14px] text-muted">{T.somenteLeitura}</span>
          </div>
        </Panel>
        {dados.perfis.map((item) => {
          const rotulo = ROTULO_PERFIL_PLATAFORMA[item.perfil];
          return (
            <Panel key={item.perfil}>
              <div className="flex flex-col gap-1.5">
                <strong className="text-[15px] font-semibold text-ink">{rotulo}</strong>
                <span className="text-[14px] text-muted">{RESUMO_PERFIL_PLATAFORMA[item.perfil]}</span>
                <span className="text-[13px] text-muted">{rotuloUsuariosPerfil(dados.contagens[item.perfil])}</span>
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
            </Panel>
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
        <div className="flex flex-wrap items-center gap-2">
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
        <div className={CLASSE_MOLDURA_TABELA}>
          <div className="overflow-x-auto">
            <table data-testid="perfis.modal.matriz" className="w-full border-collapse text-[14px]">
              <caption className="sr-only">Matriz de permissões de {ROTULO_PERFIL_PLATAFORMA[item.perfil]}</caption>
              <thead>
                <tr>
                  <th scope="col" className={cx(th, 'px-2 sm:px-3')}>Assunto</th>
                  {VERBOS_PLATAFORMA.map((v) => (
                    <th key={v} scope="col" className={cx(th, 'px-1.5 text-center sm:px-3')}>
                      {ROTULO_VERBO_PLATAFORMA[v]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {LINHAS_MATRIZ_PLATAFORMA.map((linha) => {
                  const fixoLinha = linha.tipo === 'assunto' && assuntoComFixoPlataforma(item, linha.assunto);
                  return (
                    <tr key={linha.rotulo} className="border-t border-line">
                      <th scope="row" className={cx(td, 'px-2 text-left font-semibold text-ink sm:px-3')}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{linha.rotulo}</span>
                          {linha.tipo === 'perfis' && <Badge tone="neutral">{T.seloMaster}</Badge>}
                          {fixoLinha && <Badge tone="neutral">{T.seloFixo}</Badge>}
                        </div>
                      </th>
                      {VERBOS_PLATAFORMA.map((v) => {
                        if (linha.tipo === 'perfis') {
                          return (
                            <td key={v} className={cx(td, 'px-1.5 text-center sm:px-3')}>
                              <input
                                type="checkbox"
                                checked={false}
                                disabled
                                readOnly
                                aria-label={`${linha.rotulo}: ${ROTULO_VERBO_PLATAFORMA[v]}, só o Master`}
                                className="h-5 w-5 cursor-not-allowed accent-accent opacity-45"
                              />
                            </td>
                          );
                        }
                        if (!verboPlataformaSeAplica(linha.assunto, v)) {
                          return (
                            <td key={v} className={cx(td, 'px-1.5 text-center text-muted sm:px-3')}>
                              <span aria-label="Não se aplica">—</span>
                            </td>
                          );
                        }
                        const travado = parTravadoPlataforma(item, linha.assunto, v);
                        const marcado = matriz[linha.assunto][v];
                        return (
                          <td key={v} className={cx(td, 'px-1.5 text-center sm:px-3')}>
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
