import { useState } from 'react';
import { LoadingBlock, MenuAcoes, SelectField } from '@macuxi/ui/web';
import type { RouteDay } from '../../../contracts';
import { routeDistanceKm, type GeoPoint } from '../../../domain';
import { dayLabel, formatKm } from '../../lib/routes';

export interface LinhaDeRota {
  key: string;
  sellerId: string;
  date: string;
  route: RouteDay | null;
  holiday?: boolean;
}

function situacao(r: LinhaDeRota) {
  const stops = r.route?.stops ?? [];
  if (r.holiday) return 'Feriado';
  if (!stops.length) return 'Sem rota';
  if (stops.every((s) => s.status === 'done')) return 'Concluída';
  if (stops.some((s) => s.status === 'in_progress' || s.status === 'done')) return 'Em andamento';
  return 'Planejada';
}

export function distanciaDaLinha(rota: RouteDay | null, base: GeoPoint) {
  if (!rota?.stops.length) return '—';
  const pontos = rota.stops.map(({ customer }) => ({ lat: customer.lat, lng: customer.lng }));
  const localizados = pontos.filter((p) => p.lat !== null && p.lng !== null).length;
  if (!localizados || (localizados === 1 && (base.lat === null || base.lng === null))) return 'Indisponível';
  const km = formatKm(routeDistanceKm(base, pontos));
  return localizados < pontos.length ? `Parcial · ${km}` : km;
}

function badgeSituacao(estado: string): { tom: 'success' | 'warning' | 'neutral'; texto: string } {
  if (estado === 'Planejada' || estado === 'Concluída') return { tom: 'success', texto: estado };
  if (estado === 'Em andamento') return { tom: 'warning', texto: estado };
  return { tom: 'neutral', texto: estado };
}

interface Props {
  rows: LinhaDeRota[];
  vendedores: Record<string, string>;
  equipes: Record<string, string>;
  base: (vendedor: string) => GeoPoint;
  carregando: boolean;
  podeEditar: boolean;
  podeCriarDia: (data: string) => boolean;
  onEditar: (chave: string) => void;
  onCriar: (linha: LinhaDeRota) => void;
  onCopiar: (linha: LinhaDeRota) => void;
  onSemana: (linha: LinhaDeRota) => void;
  onMapa: (chave: string) => void;
}

const TH_BASE = 'px-3 py-2.5 text-left text-[11px] font-bold tracking-[0.04em] text-white uppercase whitespace-nowrap max-md:px-2 max-md:py-2 max-md:text-[10.5px]';
const TD_BASE = 'px-3 py-2 align-middle text-[13px] text-ink max-md:px-2 max-md:py-1.5 max-md:text-[12px]';

export function ListaDeRotas({
  rows,
  vendedores,
  equipes,
  base,
  carregando,
  podeEditar,
  podeCriarDia,
  onEditar,
  onCriar,
  onMapa,
  onCopiar,
  onSemana,
}: Props) {
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('');
  const termo = busca.trim().toLocaleLowerCase('pt-BR');
  const linhas = rows.filter(
    (r) =>
      (!filtro || situacao(r) === filtro) &&
      [vendedores[r.sellerId], equipes[r.sellerId], dayLabel(r.date)].some((s) =>
        s?.toLocaleLowerCase('pt-BR').includes(termo),
      ),
  );
  return (
    <section aria-label="Lista de rotas" className="min-w-0 rounded-xl border border-line bg-surface p-3 max-sm:p-2.5">
      <div className="mb-3 grid grid-cols-12 items-end gap-2.5">
        <label className="col-span-6 flex min-w-0 flex-col gap-1 text-[12px] font-semibold text-ink-2 sm:col-span-8">
          Buscar
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Vendedor, equipe ou data"
            className="h-[34px] min-w-0 rounded-md border border-field bg-surface px-2.5 text-[13px] font-normal text-ink max-sm:min-h-[44px]"
          />
        </label>
        <div className="col-span-6 min-w-0 sm:col-span-4">
          <SelectField label="Situação" value={filtro} onChange={(e) => setFiltro(e.target.value)} className="w-full min-w-0">
            <option value="">Todas</option>
            {['Planejada', 'Em andamento', 'Concluída', 'Sem rota', 'Feriado'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </SelectField>
        </div>
      </div>
      {carregando ? (
        <LoadingBlock />
      ) : !linhas.length ? (
        <p role="status" className="p-2 text-ink-2">
          Nenhuma rota com esses filtros.
        </p>
      ) : (
        <div className="w-full overflow-x-auto rounded-lg border border-line" data-testid="rotas.tabela-wrap">
          <table className="w-full border-collapse text-left text-[13px]" data-testid="rotas.tabela">
            <thead className="bg-accent text-white">
              <tr>
                <th scope="col" className={`${TH_BASE} hidden lg:table-cell`}>
                  Data
                </th>
                <th scope="col" className={TH_BASE}>
                  Vendedor
                </th>
                <th scope="col" className={`${TH_BASE} hidden lg:table-cell`}>
                  Equipe
                </th>
                <th scope="col" className={`${TH_BASE} hidden text-right lg:table-cell`}>
                  Visitas
                </th>
                <th scope="col" className={TH_BASE}>
                  Situação
                </th>
                <th scope="col" className={`${TH_BASE} hidden text-right lg:table-cell`}>
                  Distância estimada
                </th>
                <th scope="col" className={`${TH_BASE} w-[1%] text-right`}>
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((r) => {
                const nome = vendedores[r.sellerId] ?? 'Vendedor';
                const data = dayLabel(r.date);
                const visitas = r.route?.stops.length ?? 0;
                const acao = podeEditar ? 'Editar' : 'Consultar';
                const estado = situacao(r);
                const selo = badgeSituacao(estado);
                const dist = distanciaDaLinha(r.route, base(r.sellerId));
                return (
                  <tr
                    key={r.key}
                    className="border-b border-line-2 last:border-b-0 even:bg-ground/60 hover:bg-accent/5"
                    data-testid={r.holiday ? 'route-feriado' : 'route-row'}
                  >
                    <td className={`${TD_BASE} hidden whitespace-nowrap tabular-nums lg:table-cell`}>{data}</td>
                    <td className={`${TD_BASE} min-w-0`}>
                      <span className="block font-semibold text-ink">{nome}</span>
                      <span className="block text-[11px] text-ink-2 lg:hidden">
                        {data}
                        {visitas > 0 ? ` · ${visitas} vis.` : ''}
                      </span>
                    </td>
                    <td className={`${TD_BASE} hidden lg:table-cell`}>{equipes[r.sellerId] ?? '—'}</td>
                    <td className={`${TD_BASE} hidden text-right tabular-nums lg:table-cell`}>{visitas || '—'}</td>
                    <td className={`${TD_BASE} whitespace-nowrap`}>
                      <span
                        className={
                          selo.tom === 'success'
                            ? 'inline-flex items-center rounded-full bg-success-soft px-2 py-0.5 text-[11.5px] font-semibold text-success'
                            : selo.tom === 'warning'
                              ? 'inline-flex items-center rounded-full bg-warning-soft px-2 py-0.5 text-[11.5px] font-semibold text-warning'
                              : 'text-[12px] font-medium text-ink-2'
                        }
                      >
                        {selo.texto}
                      </span>
                    </td>
                    <td className={`${TD_BASE} hidden text-right whitespace-nowrap tabular-nums lg:table-cell`}>{dist}</td>
                    <td className="w-[1%] px-2 py-2 text-right align-middle whitespace-nowrap sm:px-3">
                      <div className="inline-flex justify-end">
                        {visitas ? (
                          <MenuAcoes
                            variante="acoes"
                            nome={nome}
                            rotulo={`Ações da rota de ${nome} em ${data}`}
                            acoes={[
                              {
                                id: 'editar',
                                rotulo: acao,
                                aoEscolher: () => onEditar(r.key),
                              },
                              {
                                id: 'mapa',
                                rotulo: `Ver rota de ${nome} em ${data}`,
                                aoEscolher: () => onMapa(r.key),
                              },
                              podeEditar
                                ? {
                                    id: 'copiar',
                                    rotulo: 'Copiar este dia para…',
                                    aoEscolher: () => onCopiar(r),
                                  }
                                : {
                                    id: 'semana',
                                    rotulo: 'Ver semana do vendedor',
                                    aoEscolher: () => onSemana(r),
                                  },
                            ]}
                          />
                        ) : (
                          podeEditar &&
                          !r.holiday &&
                          podeCriarDia(r.date) && (
                            <MenuAcoes
                              variante="acoes"
                              nome={nome}
                              rotulo={`Ações da rota de ${nome} em ${data}`}
                              acoes={[
                                {
                                  id: 'criar',
                                  rotulo: 'Criar rota',
                                  aoEscolher: () => onCriar(r),
                                },
                              ]}
                            />
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
