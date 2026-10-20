import { INDUSTRIAL_BUFFER_M, URBAN_BUFFER_M } from "../config.ts";
import { pointInPolygon } from "../weather/grid.ts";

export type MaskKind = "residential" | "commercial" | "retail" | "industrial" | "plant" | "zone";

export interface MaskFeature {
  k: MaskKind | string;
  n?: string;
  /** Outer ring first, holes after. Each position is `[lon, lat]`. */
  rings?: number[][][];
  /** Node-only plant or works, `[lon, lat]`. */
  pt?: [number, number];
}

interface IndexedFeature {
  kind: string;
  name: string;
  reason: "urban" | "industrial";
  buffer: number;
  rings: number[][][];
  point: [number, number] | null;
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

export interface MaskIndex {
  features: IndexedFeature[];
  cells: Map<string, number[]>;
}

export interface MaskHit {
  reason: "urban" | "industrial";
  kind: string;
  name: string;
  metres: number;
}

const CELL = 0.05;

export function maskReason(kind: string): "urban" | "industrial" {
  if (kind === "residential" || kind === "commercial" || kind === "retail") return "urban";
  return "industrial";
}

export function maskBuffer(kind: string): number {
  return maskReason(kind) === "urban" ? URBAN_BUFFER_M : INDUSTRIAL_BUFFER_M;
}

export function buildMaskIndex(features: readonly MaskFeature[]): MaskIndex {
  const indexed: IndexedFeature[] = [];
  const cells = new Map<string, number[]>();
  for (const feature of features) {
    const kind = feature.k;
    if (!kind) continue;
    const reason = maskReason(kind);
    const buffer = maskBuffer(kind);
    const rings = (feature.rings ?? []).filter((ring) => ring.length >= 4);
    const point = feature.pt && feature.pt.length === 2 ? feature.pt : null;
    if (rings.length === 0 && !point) continue;
    const bounds = boundsOf(rings, point);
    if (!bounds) continue;
    const pad = buffer / 100_000;
    const stored: IndexedFeature = {
      kind,
      name: feature.n ?? "",
      reason,
      buffer,
      rings,
      point,
      minLon: bounds.minLon - pad,
      minLat: bounds.minLat - pad,
      maxLon: bounds.maxLon + pad,
      maxLat: bounds.maxLat + pad,
    };
    const index = indexed.length;
    indexed.push(stored);
    const lat0 = Math.floor(stored.minLat / CELL);
    const lat1 = Math.floor(stored.maxLat / CELL);
    const lon0 = Math.floor(stored.minLon / CELL);
    const lon1 = Math.floor(stored.maxLon / CELL);
    for (let lat = lat0; lat <= lat1; lat += 1) {
      for (let lon = lon0; lon <= lon1; lon += 1) {
        const key = `${lat}:${lon}`;
        const list = cells.get(key);
        if (list) list.push(index);
        else cells.set(key, [index]);
      }
    }
  }
  return { features: indexed, cells };
}

/** Closest feature, including ones outside the drop buffer. */
export function nearestMaskFeature(index: MaskIndex, lat: number, lon: number): MaskHit | null {
  let best: MaskHit | null = null;
  for (const feature of index.features) {
    const metres = featureMetres(feature, lat, lon);
    if (metres == null) continue;
    if (!best || metres < best.metres) {
      best = { reason: feature.reason, kind: feature.kind, name: feature.name, metres };
    }
  }
  return best;
}

/** Nearest urban or industrial feature whose buffer reaches this point. Industrial wins a tie. */
export function maskHit(index: MaskIndex, lat: number, lon: number): MaskHit | null {
  const list = index.cells.get(`${Math.floor(lat / CELL)}:${Math.floor(lon / CELL)}`);
  if (!list) return null;
  let best: MaskHit | null = null;
  for (const id of list) {
    const feature = index.features[id];
    if (!feature) continue;
    if (lon < feature.minLon || lon > feature.maxLon || lat < feature.minLat || lat > feature.maxLat) continue;
    const metres = featureMetres(feature, lat, lon);
    if (metres == null || metres > feature.buffer) continue;
    const hit: MaskHit = { reason: feature.reason, kind: feature.kind, name: feature.name, metres };
    if (!best || rank(hit) < rank(best) || (rank(hit) === rank(best) && hit.metres < best.metres)) best = hit;
  }
  return best;
}

function rank(hit: MaskHit): number {
  return hit.reason === "industrial" ? 0 : 1;
}

function featureMetres(feature: IndexedFeature, lat: number, lon: number): number | null {
    if (feature.rings.length > 0) {
    const outer = feature.rings[0];
    if (!outer) return null;
    const insideOuter = pointInPolygon(lon, lat, asRing(outer));
    if (insideOuter) {
      for (let hole = 1; hole < feature.rings.length; hole += 1) {
        const ring = feature.rings[hole];
        if (ring && pointInPolygon(lon, lat, asRing(ring))) {
          return Math.round(ringMetres(lat, lon, ring));
        }
      }
      return 0;
    }
    return Math.round(ringMetres(lat, lon, outer));
  }
  if (!feature.point) return null;
  return Math.round(metresBetween(lat, lon, feature.point[1], feature.point[0]));
}

function asRing(ring: number[][]): readonly (readonly [number, number])[] {
  return ring.map((position) => [position[0] ?? 0, position[1] ?? 0] as const);
}

function ringMetres(lat: number, lon: number, ring: number[][]): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const start = ring[i];
    const end = ring[i + 1];
    if (!start || !end) continue;
    const metres = segmentMetres(lat, lon, start[1]!, start[0]!, end[1]!, end[0]!);
    if (metres < best) best = metres;
  }
  return best;
}

function segmentMetres(lat: number, lon: number, lat1: number, lon1: number, lat2: number, lon2: number): number {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110_540;
  const x = lon * kx;
  const y = lat * ky;
  const x1 = lon1 * kx;
  const y1 = lat1 * ky;
  const x2 = lon2 * kx;
  const y2 = lat2 * ky;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

function metresBetween(lat: number, lon: number, lat2: number, lon2: number): number {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110_540;
  return Math.hypot((lon2 - lon) * kx, (lat2 - lat) * ky);
}

function boundsOf(
  rings: number[][][],
  point: [number, number] | null,
): { minLon: number; minLat: number; maxLon: number; maxLat: number } | null {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  const outer = rings[0];
  if (outer) {
    for (const position of outer) {
      const lon = position[0];
      const lat = position[1];
      if (lon == null || lat == null) continue;
      if (lon < minLon) minLon = lon;
      if (lat < minLat) minLat = lat;
      if (lon > maxLon) maxLon = lon;
      if (lat > maxLat) maxLat = lat;
    }
  }
  if (point) {
    if (point[0] < minLon) minLon = point[0];
    if (point[1] < minLat) minLat = point[1];
    if (point[0] > maxLon) maxLon = point[0];
    if (point[1] > maxLat) maxLat = point[1];
  }
  if (!Number.isFinite(minLon)) return null;
  return { minLon, minLat, maxLon, maxLat };
}
