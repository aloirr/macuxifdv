import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button, LoadingBlock, MenuAcoes, SelectField } from '@macuxi/ui/web';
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

function Celula({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <td className="min-w-0 px-2 py-2 align-middle sm:px-3">
      <span aria-hidden="true" className="block text-[12px] text-ink-2 sm:hidden">
        {titulo}
      </span>
      {children}
    </td>
  );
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
  const colunas = ['Data', 'Vendedor', 'Equipe', 'Visitas', 'Situação', 'Distância estimada', 'Ações'];
  return (
    <section aria-label="Lista de rotas" className="min-w-0 rounded-xl border border-line bg-surface p-3">
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-[13px] font-semibold text-ink-2">
          Buscar
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Vendedor, equipe ou data"
            className="h-11 min-w-0 rounded-lg border border-field bg-surface px-3 text-[15px] text-ink"
          />
        </label>
        <SelectField label="Situação" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="">Todas</option>
          {['Planejada', 'Em andamento', 'Concluída', 'Sem rota', 'Feriado'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </SelectField>
      </div>
      {carregando ? (
        <LoadingBlock />
      ) : !linhas.length ? (
        <p role="status" className="p-2 text-ink-2">
          Nenhuma rota com esses filtros.
        </p>
      ) : (
        <div className="sm:overflow-x-auto">
          <table className="block w-full border-collapse text-left text-[14px] sm:table">
            <thead className="sr-only bg-ground text-ink-2 sm:not-sr-only sm:table-header-group">
              <tr>
                {colunas.map((c) => (
                  <th key={c} scope="col" className="px-3 py-2">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="block sm:table-row-group">
              {linhas.map((r) => {
                const nome = vendedores[r.sellerId] ?? 'Vendedor';
                const data = dayLabel(r.date);
                const visitas = r.route?.stops.length ?? 0;
                const acao = podeEditar ? 'Editar' : 'Consultar';
                return (
                  <tr
                    key={r.key}
                    className="grid grid-cols-2 border-b border-line-2 last:border-b-0 sm:table-row"
                    data-testid={r.holiday ? 'route-feriado' : 'route-row'}
                  >
                    <Celula titulo="Data">{data}</Celula>
                    <Celula titulo="Vendedor">{nome}</Celula>
                    <Celula titulo="Equipe">{equipes[r.sellerId] ?? '—'}</Celula>
                    <Celula titulo="Visitas">{visitas || '—'}</Celula>
                    <Celula titulo="Situação">{situacao(r)}</Celula>
                    <Celula titulo="Distância estimada">{distanciaDaLinha(r.route, base(r.sellerId))}</Celula>
                    <td className="col-span-2 px-2 py-2 sm:px-3">
                      <div className="flex flex-wrap justify-end gap-2 sm:justify-start">
                        {visitas ? (
                          <>
                            <Button
                              className="min-h-11"
                              size="sm"
                              aria-label={`${acao} rota de ${nome} em ${data}`}
                              onClick={() => onEditar(r.key)}
                            >
                              {acao}
                            </Button>
                            <MenuAcoes
                              variante="linha"
                              nome={nome}
                              rotulo={`Ações da rota de ${nome} em ${data}`}
                              acoes={[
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
                          </>
                        ) : (
                          podeEditar &&
                          !r.holiday &&
                          podeCriarDia(r.date) && (
                            <Button
                              className="min-h-11"
                              size="sm"
                              aria-label={`Criar rota de ${nome} em ${data}`}
                              onClick={() => onCriar(r)}
                            >
                              Criar rota
                            </Button>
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
