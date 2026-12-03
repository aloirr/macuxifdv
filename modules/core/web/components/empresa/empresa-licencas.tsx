'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ModuloId } from '@macuxi/platform-sdk';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage, useSession } from '@macuxi/platform-sdk/web';
import {
  Badge,
  Button,
  ErrorBlock,
  LoadingBlock,
  Notice,
  Panel,
  RodapeFixo,
  TableScroll,
  td,
  th,
} from '@macuxi/ui/web';
import { LicencasDaEmpresaSchema, LicencasEstadoSchema } from '../../../contracts';
import { CAMINHO_APPS } from '../../lib/apps-macuxi';
import { efetivosDoUsuario, linhasListaveisDoNivel } from '../../lib/licencas';
import { rotuloDoModulo } from '../../lib/perfis';

interface Alteracao {
  usuario: string;
  modulo: ModuloId;
  ativo: boolean;
}

function ModulosPorUsuario({ usuario }: { usuario: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['core', 'licencas', usuario],
    queryFn: async () => LicencasEstadoSchema.parse(await api('/core/empresa/licencas/usuarios')),
  });
  const [pendentes, setPendentes] = useState<Alteracao[]>([]);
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
  if (q.isError) return <ErrorBlock message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingBlock label="Carregando os módulos…" />;
  const estado = q.data;
  const modulos = linhasListaveisDoNivel(estado, 'tenant')
    .filter((l) => l.ativo)
    .map((l) => l.modulo);
  return (
    <Panel title="Módulos por usuário">
      {gravar.isError && <Notice tone="danger">{errorMessage(gravar.error)}</Notice>}
      <TableScroll minWidth={500}>
        <table>
          <thead>
            <tr>
              <th className={th}>Usuário</th>
              {modulos.map((m) => (
                <th className={th} key={m}>
                  {rotuloDoModulo(m)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {estado.usuarios.map((u) => {
              const doPerfil = estado.perfis[u.perfil_codigo] ?? [];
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
              return (
                <tr key={u.id}>
                  <th scope="row" className={td}>
                    {u.nome}
                  </th>
                  {modulos.map((m) => {
                    const permite =
                      doPerfil.includes(m) &&
                      (estado.dependencias[m] ?? []).every((d) => d === m || efetivos.includes(d));
                    const original = !u.removidos.includes(m);
                    return (
                      <td key={m} className={td}>
                        <input
                          type="checkbox"
                          aria-label={rotuloDoModulo(m) + ' — ' + u.nome}
                          checked={efetivos.includes(m)}
                          disabled={!permite || gravar.isPending}
                          onChange={(e) => {
                            const ativo = e.target.checked;
                            setPendentes((atual) => {
                              const outras = atual.filter((a) => a.usuario !== u.id || a.modulo !== m);
                              return ativo === original
                                ? outras
                                : [...outras, { usuario: u.id, modulo: m, ativo }];
                            });
                          }}
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      {pendentes.length > 0 && (
        <RodapeFixo
          testId="empresa-licencas.rodape"
          inicio={<span className="text-warning">{pendentes.length === 1 ? '1 alteração não salva' : `${pendentes.length} alterações não salvas`}</span>}
        >
          <Button onClick={() => setPendentes([])} disabled={gravar.isPending}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={() => gravar.mutate([...pendentes])} disabled={gravar.isPending}>
            {gravar.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </RodapeFixo>
      )}
    </Panel>
  );
}

function LicencasDaSessao({ usuario }: { usuario: string }) {
  const gerir = usePode('modulo.gerir_licencas');
  const plano = useQuery({
    queryKey: ['core', 'empresa-licencas', usuario],
    queryFn: async () => LicencasDaEmpresaSchema.parse(await api('/core/empresa/licencas')),
  });
  if (plano.isError)
    return <ErrorBlock message={errorMessage(plano.error)} onRetry={() => void plano.refetch()} />;
  if (!plano.data) return <LoadingBlock label="Carregando as licenças…" />;
  const p = plano.data;
  return (
    <div className="grid gap-4">
      <Panel title={p.plano ? 'Plano ' + p.plano : 'Módulos licenciados'}>
        {p.em_uso !== null && (
          <p>
            Licenças em uso: {p.em_uso}
            {p.contratadas === null ? ' (sem limite)' : ' de ' + p.contratadas}
          </p>
        )}
        <ul aria-label="Módulos contratados" className="flex flex-wrap gap-2">
          {p.modulos.map((m) => (
            <li key={m}>
              <Badge tone="neutral">{rotuloDoModulo(m)}</Badge>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Apps">
        <a className="font-semibold text-accent-ink underline" href={CAMINHO_APPS}>
          Baixar os apps
        </a>
      </Panel>
      {gerir && <ModulosPorUsuario usuario={usuario} />}
    </div>
  );
}

export function EmpresaLicencasPage() {
  const { user } = useSession<{ id: string }>();
  const pode = usePode('acesso.portal');
  return user && pode ? <LicencasDaSessao key={user.id} usuario={user.id} /> : null;
}
