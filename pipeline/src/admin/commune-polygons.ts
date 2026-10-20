import rows from "./commune-polygons.json" with { type: "json" };

/**
 * Post-July 2025 communes for ingest.
 * OpenStreetMap admin_level=6, Geofabrik Vietnam extract, replication
 * 2026-10-18T20:25:06Z, sequence 4943. ODbL 1.0.
 * © OpenStreetMap contributors. https://www.openstreetmap.org/copyright
 *
 * A relation named Xã, Phường, or Đặc khu is one unit. Rings are Douglas-Peucker
 * simplified to about 150 m. The first ring of a polygon is the outer ring.
 * `district` is the lowest-rank OSM place node inside that commune: huyện, then
 * a thành phố that is not one of the 34 provinces, then thị xã, then thị trấn.
 *
 * The file is about 3.5 MB and gzips to under 1 MB, inside the Worker script
 * limit, so a new detection is named and filtered before insert. A read-time
 * test would leave commune and urban_unit empty on the stored row.
 */

export type CommuneKind = "xa" | "phuong" | "dac_khu";
export type DistrictKind = "huyen" | "thanh_pho" | "thi_xa" | "thi_tran";

export interface CommuneLabel {
  vi: string;
  en: string;
  kind: CommuneKind;
  district: { vi: string; en: string; kind: DistrictKind } | null;
}

type Ring = number[];
type Polygon = Ring[];
type Row = [string, string, string, string, string, string, Polygon[]];

const DATA = rows as Row[];
const CELL = 0.1;

interface Box {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
  area: number;
}

const boxes: Box[] = new Array(DATA.length);
const cells = new Map<string, number[]>();

function ringBox(ring: Ring): { minLon: number; minLat: number; maxLon: number; maxLat: number } | null {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    const lon = ring[i];
    const lat = ring[i + 1];
    if (lon == null || lat == null) continue;
    if (lon < minLon) minLon = lon;
    if (lat < minLat) minLat = lat;
    if (lon > maxLon) maxLon = lon;
    if (lat > maxLat) maxLat = lat;
  }
  if (!Number.isFinite(minLon)) return null;
  return { minLon, minLat, maxLon, maxLat };
}

for (let index = 0; index < DATA.length; index += 1) {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const polygon of DATA[index]?.[6] ?? []) {
    const box = polygon[0] ? ringBox(polygon[0]) : null;
    if (!box) continue;
    if (box.minLon < minLon) minLon = box.minLon;
    if (box.minLat < minLat) minLat = box.minLat;
    if (box.maxLon > maxLon) maxLon = box.maxLon;
    if (box.maxLat > maxLat) maxLat = box.maxLat;
  }
  if (!Number.isFinite(minLon)) continue;
  const area = Math.max(0, maxLon - minLon) * Math.max(0, maxLat - minLat);
  boxes[index] = { minLon, minLat, maxLon, maxLat, area };
  const x0 = Math.floor(minLon / CELL);
  const x1 = Math.floor(maxLon / CELL);
  const y0 = Math.floor(minLat / CELL);
  const y1 = Math.floor(maxLat / CELL);
  for (let x = x0; x <= x1; x += 1) {
    for (let y = y0; y <= y1; y += 1) {
      const key = `${x}:${y}`;
      const list = cells.get(key);
      if (list) list.push(index);
      else cells.set(key, [index]);
    }
  }
}

function ringContains(lon: number, lat: number, ring: Ring): boolean {
  const n = Math.floor(ring.length / 2);
  if (n < 3) return false;
  let inside = false;
  let j = n - 1;
  for (let i = 0; i < n; i += 1) {
    const xi = ring[i * 2] ?? 0;
    const yi = ring[i * 2 + 1] ?? 0;
    const xj = ring[j * 2] ?? 0;
    const yj = ring[j * 2 + 1] ?? 0;
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    j = i;
  }
  return inside;
}

function polygonContains(lon: number, lat: number, polygon: Polygon): boolean {
  const outer = polygon[0];
  if (!outer || !ringContains(lon, lat, outer)) return false;
  for (let ringIndex = 1; ringIndex < polygon.length; ringIndex += 1) {
    const ring = polygon[ringIndex];
    if (ring && ringContains(lon, lat, ring)) return false;
  }
  return true;
}

const KINDS = new Set(["xa", "phuong", "dac_khu"]);
const DISTRICT_KINDS = new Set(["huyen", "thanh_pho", "thi_xa", "thi_tran"]);

/** Smallest containing commune, or null when the point is outside every polygon. */
export function communeAt(lat: number, lon: number): CommuneLabel | null {
  const list = cells.get(`${Math.floor(lon / CELL)}:${Math.floor(lat / CELL)}`);
  if (!list) return null;
  let best: { index: number; area: number } | null = null;
  for (const index of list) {
    const box = boxes[index];
    const row = DATA[index];
    if (!box || !row) continue;
    if (lon < box.minLon || lon > box.maxLon || lat < box.minLat || lat > box.maxLat) continue;
    if (best && box.area >= best.area) continue;
    const polygons = row[6];
    if (!polygons?.some((polygon) => polygonContains(lon, lat, polygon))) continue;
    best = { index, area: box.area };
  }
  if (!best) return null;
  const row = DATA[best.index];
  if (!row) return null;
  const kind = row[2];
  if (!KINDS.has(kind)) return null;
  const districtKind = row[5];
  const district =
    row[3] && row[4] && DISTRICT_KINDS.has(districtKind)
      ? { vi: row[3], en: row[4], kind: districtKind as DistrictKind }
      : null;
  return { vi: row[0], en: row[1], kind: kind as CommuneKind, district };
}
