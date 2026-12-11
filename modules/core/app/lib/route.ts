/**
 * Rota do dia: aplica as visitas do aparelho (check-in aberto ou já com checkout, ainda na fila ou não)
 * sobre a rota sincronizada e projeta as paradas no "mapa" desenhado em SVG. Pura.
 */
import { DEFAULT_TZ } from '@macuxi/ui/mobile/puro';

import type { RouteDay, RouteStop, Visit } from '../../contracts';
import { isVisitOpen } from '../../domain';

export interface LocalVisit {
  id: string;
  seller_id: string;
  customer_id: string;
  /** nome do cliente (para a faixa "Em atendimento" funcionar sem buscar a carteira) */
  customer_name: string;
  route_stop_id: string | null;
  checkin_at: string;
  lat: number | null;
  lng: number | null;
  outcome: 'order' | 'no_order' | null;
  no_order_reason: string;
  /** pedido vinculado ao atendimento (o primeiro feito para o cliente durante a visita) */
  order_id: string | null;
  order_total_cents: number | null;
  /** null = atendimento aberto (em atendimento) */
  checkout_at: string | null;
  closed_by: 'seller' | 'auto' | null;
  /** Resultado do contrato novo (`pedido`, `sem_pedido`, `atendido`, `cliente_fechado`, `nao_finalizado`). */
  resultado?: string | null;
  motivo_id?: string | null;
  foto_fachada_id?: string | null;
  /** T-0039: etapas pendentes da visita (contagem do pull); ausente = 0. */
  etapas_pendentes?: number;
}

function toVisit(v: LocalVisit, stopId: string, server: Visit | null): Visit {
  return {
    id: v.id,
    seller_id: v.seller_id,
    customer_id: v.customer_id,
    route_stop_id: stopId,
    checkin_at: v.checkin_at,
    received_at: server?.received_at ?? v.checkin_at,
    lat: v.lat,
    lng: v.lng,
    outcome: v.outcome ?? server?.outcome ?? null,
    no_order_reason: v.no_order_reason || server?.no_order_reason || '',
    order_id: v.order_id ?? server?.order_id ?? null,
    checkout_at: v.checkout_at,
    closed_by: v.closed_by,
    ...(v.etapas_pendentes ? { etapas_pendentes: v.etapas_pendentes } : server?.etapas_pendentes ? { etapas_pendentes: server.etapas_pendentes } : {}),
  };
}

/**
 * Status efetivo de cada parada:
 * - check-in aberto (local ou do servidor, ainda dentro do dia) → `in_progress`;
 * - visita com checkout (ou fechada sozinha na virada do dia) → `done`;
 * - a primeira parada sem visita vira a `next`.
 * A visita do aparelho prevalece sobre a do servidor (o checkout pode estar na fila).
 */
export function effectiveRoute(route: RouteDay | null, visits: LocalVisit[], now: Date = new Date(), tz: string = DEFAULT_TZ): RouteDay | null {
  if (!route) return null;
  const byStop = new Map<string, LocalVisit>();
  const byCustomer = new Map<string, LocalVisit>();
  for (const v of [...visits].sort((a, b) => a.checkin_at.localeCompare(b.checkin_at))) {
    if (v.route_stop_id) byStop.set(v.route_stop_id, v);
    byCustomer.set(v.customer_id, v);
  }
  let nextAssigned = false;
  const stops: RouteStop[] = [...route.stops]
    .sort((a, b) => a.sequence - b.sequence)
    .map((s) => {
      const local = byStop.get(s.id) ?? byCustomer.get(s.customer.id);
      const visit = local ? toVisit(local, s.id, s.visit) : s.visit;
      let status: RouteStop['status'];
      if (visit) status = isVisitOpen(visit, now, tz) ? 'in_progress' : 'done';
      else if (s.status === 'done') status = 'done';
      else if (!nextAssigned) {
        status = 'next';
        nextAssigned = true;
      } else status = 'pending';
      return { ...s, status, visit, order_total_cents: s.order_total_cents ?? local?.order_total_cents ?? null };
    });
  return { ...route, stops, done_count: stops.filter((s) => s.status === 'done').length };
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Projeta lat/lng num retângulo (norte para cima). Por padrão normaliza cada eixo para ocupar
 * todo o "mapa" (é um esquema, não um mapa em escala) e afasta marcadores que se sobrepõem.
 * `keepAspect` mantém a proporção real (perto do equador 1° lat ≈ 1° lng).
 * Uma parada sem posição válida mantém seu índice com projeção nula.
 */
export function projectPoints(
  coords: Array<{ lat: number | null; lng: number | null }>,
  width: number,
  height: number,
  padding = 28,
  opts: { keepAspect?: boolean; minDist?: number } = {},
): Array<Point | null> {
  const positions = coords.map((c) => coordenadasDaParada(c.lat, c.lng));
  const valid = positions.filter((p) => p !== null);
  if (valid.length === 0) return positions.map(() => null);
  const minLat = Math.min(...valid.map((c) => c.lat));
  const maxLat = Math.max(...valid.map((c) => c.lat));
  const minLng = Math.min(...valid.map((c) => c.lng));
  const maxLng = Math.max(...valid.map((c) => c.lng));
  const spanLat = maxLat - minLat;
  const spanLng = maxLng - minLng;
  const innerW = Math.max(1, width - padding * 2);
  const innerH = Math.max(1, height - padding * 2);
  let sx: number;
  let sy: number;
  if (opts.keepAspect) {
    const s = spanLat === 0 && spanLng === 0 ? 0 : Math.min(spanLng > 0 ? innerW / spanLng : Infinity, spanLat > 0 ? innerH / spanLat : Infinity);
    sx = s;
    sy = s;
  } else {
    sx = spanLng > 0 ? innerW / spanLng : 0;
    sy = spanLat > 0 ? innerH / spanLat : 0;
  }
  const offX = padding + (innerW - spanLng * sx) / 2;
  const offY = padding + (innerH - spanLat * sy) / 2;
  const pts = positions.map((c) => {
    if (!c) return null;
    return { x: offX + (c.lng - minLng) * sx, y: offY + (maxLat - c.lat) * sy };
  });
  if (opts.minDist && opts.minDist > 0) separate(pts.filter((p) => p !== null), opts.minDist, width, height, padding / 2);
  return pts.map((p) => p && ({ x: round1(p.x), y: round1(p.y) }));
}

/** Empurra pares de pontos mais próximos que `minDist` (relaxação simples, determinística). */
function separate(pts: Point[], minDist: number, width: number, height: number, margin: number) {
  for (let iter = 0; iter < 40; iter++) {
    let moved = false;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i]!;
        const b = pts[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d >= minDist) continue;
        if (d < 0.01) {
          dx = 1;
          dy = 0.5;
          d = Math.hypot(dx, dy);
        }
        const push = (minDist - d) / 2;
        const ux = dx / d;
        const uy = dy / d;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
        moved = true;
      }
    }
    for (const p of pts) {
      p.x = Math.min(width - margin, Math.max(margin, p.x));
      p.y = Math.min(height - margin, Math.max(margin, p.y));
    }
    if (!moved) break;
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

type ValorCoordenada = number | string | null | undefined;

function graus(v: ValorCoordenada, limite: number): number | null {
  if (typeof v !== 'number' && (typeof v !== 'string' || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim()))) return null;
  const n = Number(v);
  return Number.isFinite(n) && Math.abs(n) <= limite ? n : null;
}

export function coordenadasDaParada(latitude: ValorCoordenada, longitude: ValorCoordenada) {
  const lat = graus(latitude, 90);
  const lng = graus(longitude, 180);
  return lat !== null && lng !== null ? { lat, lng } : null;
}

/** O navegador externo só recebe o par geográfico da parada. */
export function mapsUrl(lat: ValorCoordenada, lng: ValorCoordenada): string | null {
  const pos = coordenadasDaParada(lat, lng);
  return pos && `https://www.google.com/maps/dir/?api=1&destination=${pos.lat},${pos.lng}`;
}

/** WhatsApp a partir de "(92) 98237-3437" → https://wa.me/5592982373437 */
export function whatsappUrl(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (!digits.startsWith('55')) digits = `55${digits}`;
  return `https://wa.me/${digits}`;
}

export function telUrl(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}
