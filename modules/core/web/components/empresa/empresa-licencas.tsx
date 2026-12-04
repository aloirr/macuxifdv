'use client';

/**
 * Empresa › Licenças (simulação aprovada 01_fdv_licencas_rodape_azul_1366.png e 02_fdv_modal_usuarios_1366.png):
 * tabela limpa por módulo com selo do plano no topo, "Regular" sem selo (selo só na exceção), menu "Ações ▾"
 * para gerenciar os usuários do módulo no modal "Usuários · <módulo>", sem o painel redundante "Apps" (agora no rodapé azul).
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ModuloId } from '@macuxi/platform-sdk';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage, useSession } from '@macuxi/platform-sdk/web';
import {
  Badge,
  Button,
  Dialog,
  ErrorBlock,
  LoadingBlock,
  MenuAcoes,
  Notice,
  RodapeFixo,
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

function ModalUsuariosModulo({
  modulo,
  estado,
  pendentes,
  gravando,
  erro,
  onAlternar,
  onSalvar,
  onFechar,
}: {
  modulo: ModuloId;
  estado: LicencasEstado;
  pendentes: readonly Alteracao[];
  gravando: boolean;
  erro: string | null;
  onAlternar: (usuarioId: string, ativo: boolean, original: boolean) => void;
  onSalvar: () => void;
  onFechar: () => void;
}) {
  const titulo = `Usuários · ${rotuloDoModulo(modulo)}`;
  const pendentesDoModulo = pendentes.filter((a) => a.modulo === modulo);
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
          <TableScroll minWidth={420}>
            <table>
              <thead>
                <tr>
                  <th className={th}>Nome</th>
                  <th className={th}>Perfil</th>
                  <th className={th}>Acesso</th>
                </tr>
              </thead>
              <tbody>
                {usuariosElegiveis.map((u) => {
                  const removidos = new Set(u.removidos);
                  for (const a of pendentes) {
                    if (a.usuario !== u.id) continue;
                    if (a.ativo) removidos.delete(a.modulo);
                    else removidos.add(a.modulo);
                  }
                  const efetivos = efetivosDoUsuario(
                    { ...estado, usuarios: estado.usuarios.map((x) => (x.id === u.id ? { ...x, removidos: [...removidos] } : x)) },
                    u.id,
                  );
                  const dependeOk = (estado.dependencias[modulo] ?? []).every((d) => d === modulo || efetivos.includes(d));
                  const original = !u.removidos.includes(modulo);
                  const ativo = efetivos.includes(modulo);
                  return (
                    <tr key={u.id}>
                      <th scope="row" className={td}>{u.nome}</th>
                      <td className={td}>{u.perfil_codigo}</td>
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

function LicencasDaSessao({ usuario }: { usuario: string }) {
  const qc = useQueryClient();
  const gerir = usePode('modulo.gerir_licencas');
  const [pendentes, setPendentes] = useState<Alteracao[]>([]);
  const [moduloModal, setModuloModal] = useState<ModuloId | null>(null);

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
      for (const troca of trocas) {
        await api(`/core/licencas/usuarios/${troca.usuario}/${troca.modulo}`, {
          method: 'PUT',
          body: { ativo: troca.ativo },
        });
      }
    },
    onSuccess: async () => {
      setPendentes([]);
      await qc.invalidateQueries({ queryKey: ['core', 'licencas'] });
      await qc.invalidateQueries({ queryKey: ['core', 'empresa-licencas', usuario] });
    },
  });

  if (plano.isError) return <ErrorBlock message={errorMessage(plano.error)} onRetry={() => void plano.refetch()} />;
  if (!plano.data) return <LoadingBlock label="Carregando as licenças…" />;

  const p = plano.data;
  const estado = usuariosQ.data;
  const modulosDaTabela: readonly ModuloId[] = estado
    ? linhasListaveisDoNivel(estado, 'tenant').map((l) => l.modulo)
    : p.modulos;

  const contarUsuariosModulo = (m: ModuloId): number | null => {
    if (!estado) return null;
    let n = 0;
    for (const u of estado.usuarios) {
      const removidos = new Set(u.removidos);
      for (const a of pendentes) {
        if (a.usuario !== u.id) continue;
        if (a.ativo) removidos.delete(a.modulo);
        else removidos.add(a.modulo);
      }
      const efetivos = efetivosDoUsuario(
        { ...estado, usuarios: estado.usuarios.map((x) => (x.id === u.id ? { ...x, removidos: [...removidos] } : x)) },
        u.id,
      );
      if (efetivos.includes(m)) n += 1;
    }
    return n;
  };

  const alternar = (usuarioId: string, modulo: ModuloId, ativo: boolean, original: boolean) => {
    setPendentes((atual) => {
      const outras = atual.filter((a) => a.usuario !== usuarioId || a.modulo !== modulo);
      return ativo === original ? outras : [...outras, { usuario: usuarioId, modulo, ativo }];
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {p.plano && <Badge tone="neutral">{`Plano ${p.plano}`}</Badge>}
          {p.em_uso !== null && (
            <span className="text-[13px] text-ink-2 tabular-nums">
              {`Licenças em uso: ${p.em_uso}${p.contratadas === null ? ' (sem limite)' : ` de ${p.contratadas}`}`}
            </span>
          )}
        </div>
      </div>

      {gravar.isError && <Notice tone="danger">{errorMessage(gravar.error)}</Notice>}
      {gerir && usuariosQ.isError && (
        <ErrorBlock message={errorMessage(usuariosQ.error)} onRetry={() => void usuariosQ.refetch()} />
      )}

      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <TableScroll minWidth={520}>
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>Módulo</th>
                {gerir && <th className={th}>Usuários</th>}
                <th className={th}>Situação</th>
                {gerir && <th className={th}><span className="sr-only">Ações</span></th>}
              </tr>
            </thead>
            <tbody>
              {modulosDaTabela.map((m) => {
                const ativoNoTenant = estado ? Boolean(estado.tenant[m]) : p.modulos.includes(m);
                const qtd = contarUsuariosModulo(m);
                return (
                  <tr key={m}>
                    <th scope="row" className={td}>{rotuloDoModulo(m)}</th>
                    {gerir && (
                      <td className={td}>
                        {qtd === null ? '—' : textoUsuarios(qtd)}
                      </td>
                    )}
                    <td className={td}>
                      {ativoNoTenant ? (
                        <span className="text-ink-2">Regular</span>
                      ) : (
                        <Badge tone="neutral">Inativa</Badge>
                      )}
                    </td>
                    {gerir && (
                      <td className={`${td} text-right`}>
                        {estado && ativoNoTenant && (
                          <MenuAcoes
                            variante="acoes"
                            rotulo={`Ações de ${rotuloDoModulo(m)}`}
                            testId={`empresa-licencas.acoes.${m}`}
                            acoes={[
                              {
                                id: 'usuarios',
                                rotulo: 'Ver usuários',
                                aoEscolher: () => setModuloModal(m),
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
          pendentes={pendentes}
          gravando={gravar.isPending}
          erro={gravar.isError ? errorMessage(gravar.error) : null}
          onAlternar={(uId, ativo, original) => alternar(uId, moduloModal, ativo, original)}
          onSalvar={() => gravar.mutate([...pendentes])}
          onFechar={() => setModuloModal(null)}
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
          <Button onClick={() => setPendentes([])} disabled={gravar.isPending}>
            Cancelar
          </Button>
        </RodapeFixo>
      )}
    </div>
  );
}

export function EmpresaLicencasPage() {
  const { user } = useSession<{ id: string }>();
  const pode = usePode('acesso.portal');
  return user && pode ? <LicencasDaSessao key={user.id} usuario={user.id} /> : null;
}
