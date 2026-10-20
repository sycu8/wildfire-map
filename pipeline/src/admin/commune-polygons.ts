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
 *
 * Each polygon has its own bounding box in a 0.1° grid. A unit such as Đặc khu
 * Vân Đồn is hundreds of islands; the ring test runs only on the islands whose
 * box contains the point, then the smallest containing unit wins.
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

interface Piece {
  unit: number;
  poly: number;
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

/** Unit bbox area. The smallest containing unit wins, matching the old union-box rule. */
const unitArea: number[] = new Array(DATA.length);
const pieces: Piece[] = [];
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

function addToCell(key: string, pieceIndex: number): void {
  const list = cells.get(key);
  if (list) list.push(pieceIndex);
  else cells.set(key, [pieceIndex]);
}

for (let unit = 0; unit < DATA.length; unit += 1) {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  const polygons = DATA[unit]?.[6] ?? [];
  for (let poly = 0; poly < polygons.length; poly += 1) {
    const outer = polygons[poly]?.[0];
    const box = outer ? ringBox(outer) : null;
    if (!box) continue;
    if (box.minLon < minLon) minLon = box.minLon;
    if (box.minLat < minLat) minLat = box.minLat;
    if (box.maxLon > maxLon) maxLon = box.maxLon;
    if (box.maxLat > maxLat) maxLat = box.maxLat;
    const pieceIndex = pieces.length;
    pieces.push({ unit, poly, minLon: box.minLon, minLat: box.minLat, maxLon: box.maxLon, maxLat: box.maxLat });
    const x0 = Math.floor(box.minLon / CELL);
    const x1 = Math.floor(box.maxLon / CELL);
    const y0 = Math.floor(box.minLat / CELL);
    const y1 = Math.floor(box.maxLat / CELL);
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) addToCell(`${x}:${y}`, pieceIndex);
    }
  }
  if (!Number.isFinite(minLon)) continue;
  unitArea[unit] = Math.max(0, maxLon - minLon) * Math.max(0, maxLat - minLat);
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

function piecesAt(lat: number, lon: number): number[] | undefined {
  return cells.get(`${Math.floor(lon / CELL)}:${Math.floor(lat / CELL)}`);
}

/** Polygons whose own box contains the point. The ring test does not run on the rest of the unit. */
export function communeCandidateCount(lat: number, lon: number): number {
  const list = piecesAt(lat, lon);
  if (!list) return 0;
  let count = 0;
  for (const index of list) {
    const piece = pieces[index];
    if (!piece) continue;
    if (lon < piece.minLon || lon > piece.maxLon || lat < piece.minLat || lat > piece.maxLat) continue;
    count += 1;
  }
  return count;
}

/** Smallest containing commune, or null when the point is outside every polygon. */
export function communeAt(lat: number, lon: number): CommuneLabel | null {
  const list = piecesAt(lat, lon);
  if (!list) return null;
  let bestUnit = -1;
  let bestArea = Infinity;
  for (const index of list) {
    const piece = pieces[index];
    if (!piece) continue;
    const area = unitArea[piece.unit] ?? Infinity;
    if (area >= bestArea) continue;
    if (lon < piece.minLon || lon > piece.maxLon || lat < piece.minLat || lat > piece.maxLat) continue;
    const polygon = DATA[piece.unit]?.[6]?.[piece.poly];
    if (!polygon || !polygonContains(lon, lat, polygon)) continue;
    bestUnit = piece.unit;
    bestArea = area;
  }
  if (bestUnit < 0) return null;
  const row = DATA[bestUnit];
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
