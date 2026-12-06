'use client';

import 'leaflet/dist/leaflet.css';
import { svgDaCasa } from '@macuxi/ui/web';
import L from 'leaflet';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AttributionControl, MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';
import type { GeoPoint } from '../../../domain';
import { CENTRO_PADRAO } from '../../lib/endereco';
import { boundsPoints, corResolvida, type MapRoute, type MapStop, STATUS_FILL, STATUS_LABEL, idleLabel, dayLabel, TRACEJADO } from '../../lib/routes';

/** Base de um vendedor no mapa (RN-CORE-75): o marcador de saída no lugar do antigo "CD"; sem base não há marcador. */
export interface BaseNoMapa {
  sellerId: string;
  point: GeoPoint;
  /** cor do vendedor quando há vários no mapa; sem ela, grafite */
  color: string | null;
  titulo: string;
  detalhe: string;
}

export interface RouteMapProps {
  bases: readonly BaseNoMapa[];
  routes: MapRoute[];
  sellerNames: Record<string, string>;
  /** só marcadores pequenos para as rotas não destacadas (muitos dados) */
  dense: boolean;
  /** rota destacada (fitBounds nela) */
  focusKey: string | null;
  onSelectRoute?: (key: string) => void;
}

/** Bolinha numerada: feita = verde, em atendimento = laranja, pendente = branca com contorno na cor da rota. */
function stopIcon(seq: number, status: MapStop['status'], color: string, dimmed: boolean): L.DivIcon {
  const filled = status === 'done' ? STATUS_FILL.done : status === 'in_progress' ? STATUS_FILL.in_progress : null;
  const bg = filled ?? 'var(--color-surface)';
  const fg = filled ? 'var(--color-surface)' : 'var(--color-ink)';
  const ring = filled ? 'var(--color-surface)' : color;
  const size = seq > 9 ? 26 : 24;
  return L.divIcon({
    className: 'fv-stop-icon',
    html: `<span class="fv-stop${dimmed ? ' fv-stop--dim' : ''}" style="width:${size}px;height:${size}px;background:${bg};color:${fg};border-color:${ring};box-shadow:0 0 0 2px ${filled ? color : 'var(--color-surface)'}">${seq}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

/** Casa em quadrado grafite com borda branca (`.fv-start`, o mesmo marcador da legenda e do cartão da base). */
const baseIcon = (color: string | null, sobreParada: boolean): L.DivIcon =>
  L.divIcon({
    className: 'fv-stop-icon',
    html: `<span class="fv-start"${color ? ` style="background:${color}"` : ''}>${svgDaCasa(18)}</span>`,
    iconSize: [34, 34],
    iconAnchor: sobreParada ? [-14, 17] : [17, 17],
    popupAnchor: sobreParada ? [31, -17] : [0, -17],
  });

function StopPopup({ stop, route, sellerName }: { stop: MapStop; route: MapRoute; sellerName: string }) {
  const c = stop.customer;
  return (
    <div className="flex min-w-[200px] flex-col gap-0.5 text-[13px] text-ink">
      <strong className="text-[15px]">
        {stop.seq}. {c.trade_name}
      </strong>
      <span className="text-ink-2">
        {c.district} · {c.city}
      </span>
      <span>
        Curva <strong>{c.abc_curve}</strong> · janela {stop.window_start}–{stop.window_end}
      </span>
      <span>
        Status: <strong>{STATUS_LABEL[stop.status]}</strong>
      </span>
      <span className="text-ink-2">
        Última compra: {c.last_purchase_at ? `${c.last_purchase_at.slice(8, 10)}/${c.last_purchase_at.slice(5, 7)}/${c.last_purchase_at.slice(0, 4)}` : '—'} ({idleLabel(c)})
      </span>
      <span className="mt-1 text-[12px] text-ink-2">
        {sellerName} · {dayLabel(route.date)}
      </span>
    </div>
  );
}

/** Enquadra os pontos quando o conjunto muda (não a cada atualização dos dados). */
function FitBounds({ points, signature }: { points: Array<[number, number]>; signature: string }) {
  const map = useMap();
  const last = useRef<string>('');
  useEffect(() => {
    if (signature === last.current || points.length === 0) return;
    last.current = signature;
    // sem animação: o Leaflet ignora um setView pedido durante outra animação de zoom (filtros trocados em sequência)
    if (points.length === 1) map.setView(points[0]!, 13, { animate: false });
    else map.fitBounds(L.latLngBounds(points), { padding: [36, 36], maxZoom: 15, animate: false });
  }, [map, points, signature]);
  return null;
}

/** O Leaflet mede o contêiner na montagem; refaz quando o quadro muda de tamanho. */
function ResizeWatcher() {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [map]);
  return null;
}

export default function RouteMap({ bases, routes, sellerNames, dense, focusKey, onSelectRoute }: RouteMapProps) {
  const points = useMemo(() => {
    const onlyFocus = focusKey && routes.some((r) => r.key === focusKey && r.stops.length > 0) ? focusKey : null;
    return boundsPoints(routes, bases.map((b) => b.point), onlyFocus);
  }, [routes, bases, focusKey]);
  // muda quando o conjunto de rotas ou o destaque muda (não quando o status de uma parada muda)
  // e quando entra ou sai parada da rota em foco (rota em edição)
  const signature = useMemo(() => {
    const focus = focusKey ? routes.find((r) => r.key === focusKey) : undefined;
    return `${focusKey ?? ''}:${focus?.stops.length ?? 0}#${routes.map((r) => r.key).join(',')}`;
  }, [routes, focusKey]);
  const baseComParada = useMemo(() => {
    const pontos = new Set<string>();
    if (bases.length) {
      for (const rota of routes) {
        for (const parada of rota.stops) pontos.add(`${parada.lat},${parada.lng}`);
      }
    }
    return new Set(bases.filter(({ point }) => pontos.has(`${point.lat},${point.lng}`)).map((b) => b.sellerId));
  }, [routes, bases]);
  const primeira = bases.find((b) => b.point.lat !== null && b.point.lng !== null)?.point;
  const center: [number, number] = primeira ? [primeira.lat!, primeira.lng!] : CENTRO_PADRAO;

  return (
    <MapContainer center={center} zoom={11} scrollWheelZoom className="fv-map h-full w-full" preferCanvas attributionControl={false}>
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution="© OpenStreetMap"
        maxZoom={19}
        referrerPolicy="strict-origin-when-cross-origin"
      />
      <AttributionControl prefix={false} position="bottomright" />
      <ResizeWatcher />
      <FitBounds points={points} signature={signature} />

      {routes.map((r) => {
        const dimmed = r.emphasis === 'dimmed';
        const highlight = r.emphasis === 'highlight';
        const sellerName = sellerNames[r.sellerId] ?? '';
        return (
          <FeatureRoute
            key={r.key}
            route={r}
            sellerName={sellerName}
            dimmed={dimmed}
            highlight={highlight}
            small={dense && !highlight}
            onSelect={onSelectRoute}
          />
        );
      })}

      {bases.map((b) =>
        b.point.lat !== null && b.point.lng !== null ? (
          <Marker key={b.sellerId} position={[b.point.lat, b.point.lng]} icon={baseIcon(b.color, baseComParada.has(b.sellerId))} zIndexOffset={1000}>
            <Popup>
              <div className="flex flex-col gap-0.5 text-[13px]">
                <strong>{b.titulo}</strong>
                <span className="text-ink-2">{b.detalhe}</span>
              </div>
            </Popup>
          </Marker>
        ) : null,
      )}
    </MapContainer>
  );
}

/** No mês, o Leaflet desenha os pontos no canvas comum. Só a parada aberta monta o conteúdo do balão. */
function PontosDensos({ route, sellerName, dimmed }: { route: MapRoute; sellerName: string; dimmed: boolean }) {
  const map = useMap();
  const [aberto, setAberto] = useState<{ stop: MapStop; alvo: HTMLDivElement } | null>(null);
  useEffect(() => {
    const grupo = L.layerGroup().addTo(map);
    for (const stop of route.stops) {
      const cor = stop.status === 'done' ? STATUS_FILL.done : stop.status === 'in_progress' ? STATUS_FILL.in_progress : route.color;
      const ponto = L.circleMarker([stop.lat, stop.lng], {
        radius: 5,
        color: corResolvida('var(--color-surface)'),
        weight: 1.5,
        fillColor: corResolvida(cor),
        fillOpacity: dimmed ? 0.3 : 0.9,
        opacity: dimmed ? 0.4 : 1,
      }).addTo(grupo);
      ponto.bindPopup(() => {
        const alvo = document.createElement('div');
        setAberto({ stop, alvo });
        return alvo;
      }).on('popupclose', () => setAberto(null));
    }
    return () => {
      grupo.remove();
    };
  }, [map, route.stops, route.color, dimmed]);
  return aberto ? createPortal(<StopPopup stop={aberto.stop} route={route} sellerName={sellerName} />, aberto.alvo) : null;
}

function FeatureRoute({
  route,
  sellerName,
  dimmed,
  highlight,
  small,
  onSelect,
}: {
  route: MapRoute;
  sellerName: string;
  dimmed: boolean;
  highlight: boolean;
  small: boolean;
  onSelect?: (key: string) => void;
}) {
  const icons = useMemo(
    () => (small ? [] : route.stops.map((s) => stopIcon(s.seq, s.status, route.color, dimmed))),
    [route.stops, route.color, dimmed, small],
  );
  const lineEvents = useMemo(() => ({ click: () => onSelect?.(route.key) }), [onSelect, route.key]);
  return (
    <>
      {route.showLine && route.positions.length > 1 && (
        <Polyline
          positions={route.positions}
          pathOptions={{
            color: route.color,
            weight: highlight ? 5 : 3,
            opacity: dimmed ? 0.18 : highlight ? 0.95 : 0.75,
            dashArray: route.dashed ? TRACEJADO : undefined,
            lineJoin: 'round',
          }}
          eventHandlers={lineEvents}
        >
          <Popup>
            <span className="text-[13px]">
              <strong>{sellerName}</strong> · {dayLabel(route.date)} · {route.stops.length} visitas
            </span>
          </Popup>
        </Polyline>
      )}
      {small ? (
        <PontosDensos route={route} sellerName={sellerName} dimmed={dimmed} />
      ) : (
        route.stops.map((s, i) => (
          <Marker key={s.id} position={[s.lat, s.lng]} icon={icons[i]!} zIndexOffset={highlight ? 500 : 0} title={`${s.seq}. ${s.customer.trade_name}`}>
            <Popup>
              <StopPopup stop={s} route={route} sellerName={sellerName} />
            </Popup>
          </Marker>
        ))
      )}
    </>
  );
}
