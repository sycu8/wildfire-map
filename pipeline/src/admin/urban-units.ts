import units from "./urban-units.json" with { type: "json" };

/**
 * Phường polygons, plus communes that contain an old thành phố, thị xã, or thị trấn.
 * OpenStreetMap admin_level=6, Geofabrik Vietnam 2026-10-18, ODbL 1.0.
 * Rings are simplified to about 150 m. The first ring of each polygon is the outer ring.
 */

const CELL = 0.1;
type Ring = number[];
type Polygon = Ring[];
type Unit = Polygon[];

const DATA = units as Unit[];

interface Box {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

const boxes: Box[] = new Array(DATA.length);
const cells = new Map<string, number[]>();

function ringBox(ring: Ring): Box | null {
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
  for (const polygon of DATA[index] ?? []) {
    const box = polygon[0] ? ringBox(polygon[0]) : null;
    if (!box) continue;
    if (box.minLon < minLon) minLon = box.minLon;
    if (box.minLat < minLat) minLat = box.minLat;
    if (box.maxLon > maxLon) maxLon = box.maxLon;
    if (box.maxLat > maxLat) maxLat = box.maxLat;
  }
  if (!Number.isFinite(minLon)) continue;
  boxes[index] = { minLon, minLat, maxLon, maxLat };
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

/** True when the point sits in a phường or an old urban district unit. */
export function urbanUnitAt(lat: number, lon: number): boolean {
  const list = cells.get(`${Math.floor(lon / CELL)}:${Math.floor(lat / CELL)}`);
  if (!list) return false;
  for (const index of list) {
    const box = boxes[index];
    const unit = DATA[index];
    if (!box || !unit) continue;
    if (lon < box.minLon || lon > box.maxLon || lat < box.minLat || lat > box.maxLat) continue;
    for (const polygon of unit) {
      const outer = polygon[0];
      if (!outer || !ringContains(lon, lat, outer)) continue;
      let hole = false;
      for (let ringIndex = 1; ringIndex < polygon.length; ringIndex += 1) {
        const ring = polygon[ringIndex];
        if (ring && ringContains(lon, lat, ring)) {
          hole = true;
          break;
        }
      }
      if (!hole) return true;
    }
  }
  return false;
}
