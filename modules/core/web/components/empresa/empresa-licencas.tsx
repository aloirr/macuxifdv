'use client';

/**
 * Empresa › Licenças (paridade visual v2.2 com prints 01, 02 e 05 sobre o contrato atual /core/empresa/licencas*):
 * PageHeader com <h1>Licenças</h1> e selo do plano, tabela desktop (CLASSE_MOLDURA_TABELA) e cartões empilhados em
 * 390 px, "Regular" sem selo (selo só na exceção), menu "Ações ▾" abrindo modal "Usuários · <módulo>" com Nome,
 * E-mail, Perfil (rótulo amigável) e Acesso, e sem painel redundante "Apps" (movido para o rodapé azul).
 * Obs.: controles de contratação por módulo (stepper Contratadas, No limite/Excedida, + Adicionar módulo) dependem
 * de evolução futura de contrato/API e não fazem parte deste PR de UI.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ModuloId } from '@macuxi/platform-sdk';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage, useSession } from '@macuxi/platform-sdk/web';
import {
  Badge,
  Button,
  CLASSE_MOLDURA_TABELA,
  Dialog,
  ErrorBlock,
  LoadingBlock,
  MenuAcoes,
  Notice,
  PageHeader,
  RodapeFixo,
  rotuloDoPerfil,
  TableScroll,
  td,
  th,
} from '@macuxi/ui/web';
import { LicencasDaEmpresaSchema, LicencasEstadoSchema, type LicencasEstado } from '../../../contracts';
import { efetivosDoUsuario, linhasListaveisDoNivel } from '../../lib/licencas';
import { rotuloDoModulo } from '../../lib/perfis';

interface Alteracao {
  usuario: string;
  modulo: ModuloId;
  ativo: boolean;
}

function textoUsuarios(n: number): string {
  return n === 1 ? '1 usuário' : `${n} usuários`;
}

/** Calcula os módulos efetivos de cada usuário considerando as alterações pendentes, uma única vez por render. */
function calcularEfetivosPorUsuario(
  estado: LicencasEstado,
  pendentes: readonly Alteracao[],
): Map<string, readonly ModuloId[]> {
  const porUsuario = new Map<string, readonly ModuloId[]>();
  const pendentesPorUsuario = new Map<string, Alteracao[]>();
  for (const a of pendentes) {
    const lista = pendentesPorUsuario.get(a.usuario);
    if (lista) lista.push(a);
    else pendentesPorUsuario.set(a.usuario, [a]);
  }
  const usuariosAjustados = estado.usuarios.map((u) => {
    const trocas = pendentesPorUsuario.get(u.id);
    if (!trocas || trocas.length === 0) return u;
    const removidos = new Set(u.removidos);
    for (const a of trocas) {
      if (a.ativo) removidos.delete(a.modulo);
      else removidos.add(a.modulo);
    }
    return { ...u, removidos: [...removidos] };
  });
  const estadoAjustado: LicencasEstado = { ...estado, usuarios: usuariosAjustados };
  for (const u of usuariosAjustados) {
    porUsuario.set(u.id, efetivosDoUsuario(estadoAjustado, u.id));
  }
  return porUsuario;
}

function ModalUsuariosModulo({
  modulo,
  estado,
  efetivosPorUsuario,
  pendentesDoModulo,
  gravando,
  erro,
  onAlternar,
  onSalvar,
  onFechar,
}: {
  modulo: ModuloId;
  estado: LicencasEstado;
  efetivosPorUsuario: ReadonlyMap<string, readonly ModuloId[]>;
  pendentesDoModulo: readonly Alteracao[];
  gravando: boolean;
  erro: string | null;
  onAlternar: (usuarioId: string, ativo: boolean, original: boolean) => void;
  onSalvar: () => void;
  onFechar: () => void;
}) {
  const titulo = `Usuários · ${rotuloDoModulo(modulo)}`;
  const usuariosElegiveis = estado.usuarios.filter((u) => (estado.perfis[u.perfil_codigo] ?? []).includes(modulo));

  return (
    <Dialog
      open
      title={titulo}
      largura="larga"
      onClose={onFechar}
      footer={
        <div className="flex w-full items-center gap-2">
          {pendentesDoModulo.length > 0 && (
            <Button variant="primary" disabled={gravando} onClick={onSalvar}>
              {gravando ? 'Salvando…' : 'Salvar'}
            </Button>
          )}
          <Button type="button" disabled={gravando} onClick={onFechar}>
            Fechar
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {erro && <Notice tone="danger">{erro}</Notice>}
        {usuariosElegiveis.length === 0 ? (
          <p className="m-0 text-[14px] text-ink-2">Nenhum usuário com perfil elegível para este módulo.</p>
        ) : (
          <TableScroll minWidth={520}>
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Nome</th>
                  <th className={th}>E-mail</th>
                  <th className={th}>Perfil</th>
                  <th className={th}>Acesso</th>
                </tr>
              </thead>
              <tbody>
                {usuariosElegiveis.map((u) => {
                  const efetivos = efetivosPorUsuario.get(u.id) ?? [];
                  const dependeOk = (estado.dependencias[modulo] ?? []).every((d) => d === modulo || efetivos.includes(d));
                  const original = !u.removidos.includes(modulo);
                  const ativo = efetivos.includes(modulo);
                  return (
                    <tr key={u.id}>
                      <th scope="row" className={`${td} text-left font-semibold`}>{u.nome}</th>
                      <td className={`${td} break-all text-ink-2`}>{u.email || '—'}</td>
                      <td className={td}>{rotuloDoPerfil(u.perfil_codigo)}</td>
                      <td className={td}>
                        <input
                          type="checkbox"
                          aria-label={`${rotuloDoModulo(modulo)} — ${u.nome}`}
                          checked={ativo}
                          disabled={!dependeOk || gravando}
                          onChange={(e) => onAlternar(u.id, e.target.checked, original)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </div>
    </Dialog>
  );
}

function LicencasDaSessao({
  usuario,
  moduloModalInicial = null,
}: {
  usuario: string;
  moduloModalInicial?: ModuloId | null;
}) {
  const qc = useQueryClient();
  const gerir = usePode('modulo.gerir_licencas');
  const [pendentes, setPendentes] = useState<Alteracao[]>([]);
  const [moduloModal, setModuloModal] = useState<ModuloId | null>(moduloModalInicial);

  const plano = useQuery({
    queryKey: ['core', 'empresa-licencas', usuario],
    queryFn: async () => LicencasDaEmpresaSchema.parse(await api('/core/empresa/licencas')),
  });
  const usuariosQ = useQuery({
    queryKey: ['core', 'licencas', usuario],
    queryFn: async () => LicencasEstadoSchema.parse(await api('/core/empresa/licencas/usuarios')),
    enabled: gerir,
  });

  const gravar = useMutation({
    mutationFn: async (trocas: readonly Alteracao[]) => {
      const concluidas: Alteracao[] = [];
      try {
        for (const troca of trocas) {
          await api(`/core/licencas/usuarios/${troca.usuario}/${troca.modulo}`, {
            method: 'PUT',
            body: { ativo: troca.ativo },
          });
          concluidas.push(troca);
        }
        return concluidas;
      } catch (err) {
        if (concluidas.length > 0) {
          setPendentes((atual) =>
            atual.filter((a) => !concluidas.some((c) => c.usuario === a.usuario && c.modulo === a.modulo)),
          );
          void qc.invalidateQueries({ queryKey: ['core', 'licencas'] });
          void qc.invalidateQueries({ queryKey: ['core', 'empresa-licencas', usuario] });
        }
        throw err;
      }
    },
    onSuccess: async (concluidas) => {
      setPendentes((atual) =>
        atual.filter((a) => !concluidas.some((c) => c.usuario === a.usuario && c.modulo === a.modulo)),
      );
      await qc.invalidateQueries({ queryKey: ['core', 'licencas'] });
      await qc.invalidateQueries({ queryKey: ['core', 'empresa-licencas', usuario] });
    },
  });

  const estado = usuariosQ.data;
  const efetivosPorUsuario = useMemo(
    () => (estado ? calcularEfetivosPorUsuario(estado, pendentes) : new Map<string, readonly ModuloId[]>()),
    [estado, pendentes],
  );
  const contagemPorModulo = useMemo(() => {
    const mapa = new Map<ModuloId, number>();
    if (!estado) return mapa;
    for (const efetivos of efetivosPorUsuario.values()) {
      for (const m of efetivos) {
        mapa.set(m, (mapa.get(m) ?? 0) + 1);
      }
    }
    return mapa;
  }, [estado, efetivosPorUsuario]);

  if (plano.isError) return <ErrorBlock message={errorMessage(plano.error)} onRetry={() => void plano.refetch()} />;
  if (!plano.data) return <LoadingBlock label="Carregando as licenças…" />;

  const p = plano.data;
  const modulosDaTabela: readonly ModuloId[] = estado
    ? linhasListaveisDoNivel(estado, 'tenant').map((l) => l.modulo)
    : p.modulos;

  const alternar = (usuarioId: string, modulo: ModuloId, ativo: boolean, original: boolean) => {
    setPendentes((atual) => {
      const outras = atual.filter((a) => a.usuario !== usuarioId || a.modulo !== modulo);
      return ativo === original ? outras : [...outras, { usuario: usuarioId, modulo, ativo }];
    });
  };

  const abrirModal = (m: ModuloId) => {
    gravar.reset();
    setModuloModal(m);
  };
  const fecharModal = () => {
    gravar.reset();
    setModuloModal(null);
  };
  const cancelarPendentes = () => {
    gravar.reset();
    setPendentes([]);
  };

  const pendentesDoModal = moduloModal ? pendentes.filter((a) => a.modulo === moduloModal) : [];

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      <PageHeader
        title="Licenças"
        badge={p.plano ? <Badge tone="neutral">{`Plano ${p.plano}`}</Badge> : undefined}
        subtitle={
          p.em_uso !== null
            ? `Licenças em uso: ${p.em_uso}${p.contratadas === null ? ' (sem limite)' : ` de ${p.contratadas}`}`
            : undefined
        }
      />

      {!moduloModal && gravar.isError && <Notice tone="danger">{errorMessage(gravar.error)}</Notice>}
      {gerir && usuariosQ.isError && (
        <ErrorBlock message={errorMessage(usuariosQ.error)} onRetry={() => void usuariosQ.refetch()} />
      )}

      {/* Celular (<640 px): cartões empilhados em largura cheia sem scroll horizontal (print 05) */}
      <div className="flex flex-col gap-3 sm:hidden">
        {modulosDaTabela.map((m) => {
          const ativoNoTenant = estado ? Boolean(estado.tenant[m]) : p.modulos.includes(m);
          const qtd = estado ? (contagemPorModulo.get(m) ?? 0) : null;
          return (
            <div key={m} className={`${CLASSE_MOLDURA_TABELA} flex flex-col gap-2 p-3.5`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-ink">{rotuloDoModulo(m)}</div>
                  <div className="mt-0.5 text-[13px] text-ink-2 tabular-nums">
                    {gerir && qtd !== null ? `${textoUsuarios(qtd)} · ` : ''}
                    {ativoNoTenant ? 'Regular' : <Badge tone="neutral">Inativa</Badge>}
                  </div>
                </div>
                {gerir && estado && ativoNoTenant && (
                  <MenuAcoes
                    variante="acoes"
                    rotulo={`Ações de ${rotuloDoModulo(m)}`}
                    testId={`empresa-licencas.acoes-mobile.${m}`}
                    acoes={[
                      {
                        id: 'usuarios',
                        rotulo: 'Ver usuários',
                        aoEscolher: () => abrirModal(m),
                        testId: `empresa-licencas.usuarios-mobile.${m}`,
                      },
                    ]}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop (>=640 px): tabela limpa por módulo com moldura oficial e colunas proporcionais (T-0232) */}
      <div className={`${CLASSE_MOLDURA_TABELA} hidden sm:block`}>
        <TableScroll minWidth={520}>
          <table className="w-full table-auto border-collapse">
            <thead>
              <tr>
                <th className={th}>Módulo</th>
                {gerir && <th className={`${th} w-[1%] whitespace-nowrap`}>Usuários</th>}
                <th className={`${th} w-[1%] whitespace-nowrap`}>Situação</th>
                {gerir && <th className={`${th} w-[1%] text-right whitespace-nowrap`}><span className="sr-only">Ações</span></th>}
              </tr>
            </thead>
            <tbody>
              {modulosDaTabela.map((m) => {
                const ativoNoTenant = estado ? Boolean(estado.tenant[m]) : p.modulos.includes(m);
                const qtd = estado ? (contagemPorModulo.get(m) ?? 0) : null;
                return (
                  <tr key={m}>
                    <th scope="row" className={`${td} text-left font-semibold`}>{rotuloDoModulo(m)}</th>
                    {gerir && (
                      <td className={`${td} w-[1%] whitespace-nowrap tabular-nums`}>
                        {qtd === null ? '—' : textoUsuarios(qtd)}
                      </td>
                    )}
                    <td className={`${td} w-[1%] whitespace-nowrap`}>
                      {ativoNoTenant ? (
                        <span className="text-ink-2">Regular</span>
                      ) : (
                        <Badge tone="neutral">Inativa</Badge>
                      )}
                    </td>
                    {gerir && (
                      <td className={`${td} w-[1%] text-right whitespace-nowrap`}>
                        {estado && ativoNoTenant && (
                          <MenuAcoes
                            variante="acoes"
                            rotulo={`Ações de ${rotuloDoModulo(m)}`}
                            testId={`empresa-licencas.acoes.${m}`}
                            acoes={[
                              {
                                id: 'usuarios',
                                rotulo: 'Ver usuários',
                                aoEscolher: () => abrirModal(m),
                                testId: `empresa-licencas.usuarios.${m}`,
                              },
                            ]}
                          />
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      </div>

      {moduloModal && estado && (
        <ModalUsuariosModulo
          modulo={moduloModal}
          estado={estado}
          efetivosPorUsuario={efetivosPorUsuario}
          pendentesDoModulo={pendentesDoModal}
          gravando={gravar.isPending}
          erro={gravar.isError ? errorMessage(gravar.error) : null}
          onAlternar={(uId, ativo, original) => alternar(uId, moduloModal, ativo, original)}
          onSalvar={() => gravar.mutate([...pendentesDoModal])}
          onFechar={fecharModal}
        />
      )}

      {pendentes.length > 0 && (
        <RodapeFixo
          testId="empresa-licencas.rodape"
          inicio={
            <span className="text-warning">
              {pendentes.length === 1 ? '1 alteração não salva' : `${pendentes.length} alterações não salvas`}
            </span>
          }
        >
          <Button variant="primary" onClick={() => gravar.mutate([...pendentes])} disabled={gravar.isPending}>
            {gravar.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
          <Button onClick={cancelarPendentes} disabled={gravar.isPending}>
            Cancelar
          </Button>
        </RodapeFixo>
      )}
    </div>
  );
}

export function EmpresaLicencasPage({ moduloModalInicial = null }: { moduloModalInicial?: ModuloId | null } = {}) {
  const { user } = useSession<{ id: string }>();
  const pode = usePode('acesso.portal');
  return user && pode ? (
    <LicencasDaSessao key={user.id} usuario={user.id} moduloModalInicial={moduloModalInicial} />
  ) : null;
}
