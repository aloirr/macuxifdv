'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { ModuloId } from '@macuxi/platform-sdk';
import { usePode } from '@macuxi/platform-sdk/react';
import { api, errorMessage, useSession } from '@macuxi/platform-sdk/web';
import {
  Badge,
  BarraDeAcoes,
  ErrorBlock,
  LoadingBlock,
  Panel,
  RESERVA_DA_BARRA_WEB,
  TableScroll,
  td,
  th,
} from '@macuxi/ui/web';
import { LicencasDaEmpresaSchema, LicencasEstadoSchema } from '../../../contracts';
import { efetivosPelasDependencias } from '../../../domain/licencas';
import { CAMINHO_APPS } from '../../lib/apps-macuxi';
import { LicencasPage } from '../licencas/licencas-page';
import { perfilDosModulos } from '../../lib/parametros-url';
import { rotuloDoModulo } from '../../lib/perfis';

interface Alteracao {
  usuario: string;
  modulo: ModuloId;
  ativo: boolean;
}

function ModulosPorUsuario({ usuario }: { usuario: string }) {
  const q = useQuery({
    queryKey: ['core', 'empresa-licencas-usuarios', usuario],
    queryFn: async () => LicencasEstadoSchema.parse(await api('/core/empresa/licencas/usuarios')),
  });
  const [pendentes, setPendentes] = useState<Alteracao[]>([]);
  const gravar = useMutation({
    mutationFn: async () => {
      for (const troca of pendentes) {
        await api(`/core/licencas/usuarios/${troca.usuario}/${troca.modulo}`, {
          method: 'PUT',
          body: { ativo: troca.ativo },
        });
        setPendentes((restantes) => restantes.filter((a) => a !== troca));
      }
    },
    onSettled: () => q.refetch(),
  });
  if (q.isError) return <ErrorBlock message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  if (!q.data) return <LoadingBlock label="Carregando os módulos…" />;
  const estado = q.data;
  const modulos = estado.modulos.filter((m) => m !== 'core' && estado.tenant[m]);
  return (
    <Panel title="Módulos por usuário">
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
              for (const a of pendentes.filter((a) => a.usuario === u.id)) {
                if (a.ativo) removidos.delete(a.modulo);
                else removidos.add(a.modulo);
              }
              const efetivos = efetivosPelasDependencias({
                modulos: estado.modulos,
                dependencias: estado.dependencias,
                ativosNoTenant: modulos,
                doPerfil,
                removidosDoUsuario: [...removidos],
              });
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
      {gravar.isError && <p role="alert">{errorMessage(gravar.error)}</p>}
      {pendentes.length > 0 && (
        <BarraDeAcoes
          acoes={[
            {
              id: 'salvar',
              rotulo: 'Salvar',
              papel: 'principal',
              desabilitada: gravar.isPending,
              aoAcionar: () => gravar.mutate(),
            },
          ]}
        />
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
  const busca = useSearchParams();
  const filtroAnterior = !!(perfilDosModulos(busca) || busca.get('nivel') || busca.get('usuario'));
  if (plano.isError)
    return <ErrorBlock message={errorMessage(plano.error)} onRetry={() => void plano.refetch()} />;
  if (!plano.data) return <LoadingBlock label="Carregando as licenças…" />;
  const p = plano.data;
  return (
    <div className={'grid gap-4 ' + RESERVA_DA_BARRA_WEB}>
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
      {gerir &&
        (filtroAnterior ? (
          <LicencasPage usuarioDaSessao={usuario} />
        ) : (
          <ModulosPorUsuario usuario={usuario} />
        ))}
    </div>
  );
}

export function EmpresaLicencasPage() {
  const { user } = useSession<{ id: string }>();
  const pode = usePode('acesso.portal');
  return user && pode ? (
    <Suspense fallback={<LoadingBlock label="Carregando as licenças…" />}>
      <LicencasDaSessao key={user.id} usuario={user.id} />
    </Suspense>
  ) : null;
}
