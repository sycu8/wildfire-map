import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import {
  PROVINCE_BOUNDARY_SOURCE,
  PROVINCE_CATALOG,
  provinceCodeAt,
  provinceIndexFromGeoJson,
} from "../src/admin/provinces.ts";

/**
 * Downloads province GeoJSON from the pinned MIT dataset, simplifies it, and
 * writes boundaries/vietnam_provinces_34.geojson. Archipelago rings (centroid
 * east of 110.5°) are rounded but not simplified, so Hoàng Sa and Trường Sa
 * islets stay inside Đà Nẵng and Khánh Hòa.
 *
 * Upstream: thanglequoc/vietnamese-provinces-database @ the commit in
 * PROVINCE_BOUNDARY_SOURCE. MIT. The author's GIS readme says the boundaries
 * were derived from the Vietnam Administrative Units Reference Map and
 * sapnhap.bando.com.vn, then patched so ward 20333 (Hoàng Sa) is inside
 * province 48 and ward 22736 (Trường Sa) is inside province 56.
 */

const { values } = parseArgs({
  options: {
    out: { type: "string", default: "boundaries/vietnam_provinces_34.geojson" },
    cache: { type: "string", default: "data/province-source" },
  },
});

const epsilon = PROVINCE_BOUNDARY_SOURCE.simplify_epsilon_deg;
const commit = PROVINCE_BOUNDARY_SOURCE.commit;
const features: Record<string, unknown>[] = [];

for (const entry of PROVINCE_CATALOG) {
  const filename = `${entry.source_dir}.geojson`;
  const cached = join(values.cache, filename);
  let text: string;
  try {
    text = await readFile(cached, "utf8");
  } catch {
    const url = `https://raw.githubusercontent.com/thanglequoc/vietnamese-provinces-database/${commit}/json/geojson/${entry.source_dir}/${filename}`;
    const response = await fetch(url, { headers: { "user-agent": "vn-wildfire-pipeline" } });
    if (!response.ok) throw new Error(`download failed ${entry.code} ${response.status}`);
    text = await response.text();
    await mkdir(dirname(cached), { recursive: true });
    await writeFile(cached, text);
  }
  const collection = JSON.parse(text) as { features?: { geometry?: { type: string; coordinates: unknown } }[] };
  const geometry = collection.features?.[0]?.geometry;
  if (!geometry) throw new Error(`no geometry for ${entry.code}`);
  const simplified = simplifyGeometry(geometry, epsilon);
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const polygon of simplified.coordinates) {
    for (const ring of polygon) {
      for (const [lon, lat] of ring) {
        if (lon < west) west = lon;
        if (lat < south) south = lat;
        if (lon > east) east = lon;
        if (lat > north) north = lat;
      }
    }
  }
  features.push({
    type: "Feature",
    id: entry.code,
    bbox: [west, south, east, north],
    properties: {
      code: entry.code,
      name_vi: entry.name_vi,
      name_en: entry.name_en,
      full_name_vi: entry.full_name_vi,
      full_name_en: entry.full_name_en,
      kind: entry.kind,
      old_provinces: [...entry.old_provinces],
      archipelago: entry.archipelago ?? null,
    },
    geometry: simplified,
  });
}

const collection = {
  type: "FeatureCollection",
  vn_wildfire: {
    ...PROVINCE_BOUNDARY_SOURCE,
    names_as_of: "2025-07-01",
    later_status:
      "Resolution 36/2026/QH16 made Quảng Ninh a centrally-run city and Resolution 39/2026/QH16 made Bắc Ninh a centrally-run city. Polygons are unchanged. Names in this file are the 1 July 2025 names.",
    processing: `Douglas-Peucker at ${epsilon}° on rings whose centroid is west of 110.5°. Rings east of 110.5° (Hoàng Sa, Trường Sa) are rounded to 5 decimals and kept. old_provinces comes from Resolution 202/2025/QH15 Article 1, not from the source properties.`,
  },
  features,
};

const index = provinceIndexFromGeoJson(collection);
const checks: { lon: number; lat: number; code: string | null; label: string }[] = [
  { lon: 105.854, lat: 21.028, code: "01", label: "Ha Noi" },
  { lon: 108.202, lat: 16.067, code: "48", label: "Da Nang city" },
  { lon: 112.3086, lat: 16.8352, code: "48", label: "Hoang Sa" },
  { lon: 111.6116, lat: 16.4729, code: "48", label: "Hoang Sa west" },
  { lon: 111.92, lat: 8.646, code: "56", label: "Truong Sa" },
  { lon: 117.34, lat: 10.71, code: "56", label: "Truong Sa east" },
  { lon: 106.698, lat: 10.776, code: "79", label: "Ho Chi Minh" },
  { lon: 112.0, lat: 16.5, code: null, label: "open water between Hoang Sa islets" },
];
const failures = checks.filter((check) => provinceCodeAt(index, check.lon, check.lat) !== check.code);
if (failures.length > 0) {
  console.error(JSON.stringify({ level: "error", event: "province_build_check_failed", failures }));
  process.exitCode = 1;
} else {
  await mkdir(dirname(values.out), { recursive: true });
  const body = `${JSON.stringify(collection)}\n`;
  await writeFile(values.out, body);
  console.log(
    JSON.stringify({
      level: "info",
      event: "province_boundaries_wrote",
      out: values.out,
      features: features.length,
      bytes: Buffer.byteLength(body),
      commit,
    }),
  );
}

interface Geometry {
  type: "MultiPolygon";
  coordinates: [number, number][][][];
}

function simplifyGeometry(geometry: { type: string; coordinates: unknown }, epsilonDeg: number): Geometry {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : (geometry.coordinates as unknown[]);
  const coordinates: [number, number][][][] = [];
  for (const polygon of polygons) {
    if (!Array.isArray(polygon)) continue;
    const rings: [number, number][][] = [];
    for (const ring of polygon) {
      if (!Array.isArray(ring)) continue;
      const positions = ring
        .filter((point): point is number[] => Array.isArray(point) && point.length >= 2)
        .map((point) => [Number(point[0]), Number(point[1])] as [number, number])
        .filter((point) => Number.isFinite(point[0]) && Number.isFinite(point[1]));
      const simplified = simplifyRing(positions, epsilonDeg);
      if (simplified) rings.push(simplified);
    }
    if (rings.length > 0) coordinates.push(rings);
  }
  return { type: "MultiPolygon", coordinates };
}

function simplifyRing(ring: [number, number][], epsilonDeg: number): [number, number][] | null {
  if (ring.length < 4) return null;
  const closed = samePoint(ring[0], ring[ring.length - 1]) ? ring : [...ring, ring[0]];
  const centroid = ringCentroid(closed);
  const detailed = centroid[0] >= 110.5;
  const open = closed.slice(0, -1);
  const simplified = detailed ? open : douglasPeucker(open.concat([open[0]]), epsilonDeg).slice(0, -1);
  const rounded: [number, number][] = [];
  for (const point of simplified) {
    const next: [number, number] = [round5(point[0]), round5(point[1])];
    const prev = rounded[rounded.length - 1];
    if (!prev || !samePoint(prev, next)) rounded.push(next);
  }
  if (rounded.length >= 3) {
    rounded.push(rounded[0]);
    return rounded;
  }
  return bboxRing(closed);
}

function bboxRing(ring: readonly [number, number][]): [number, number][] | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lon, lat] of ring) {
    if (lon < west) west = lon;
    if (lat < south) south = lat;
    if (lon > east) east = lon;
    if (lat > north) north = lat;
  }
  if (!(east > west) || !(north > south)) return null;
  const w = round5(west);
  const s = round5(south);
  const e = round5(east);
  const n = round5(north);
  return [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
    [w, s],
  ];
}

function douglasPeucker(points: [number, number][], epsilon: number): [number, number][] {
  const n = points.length;
  if (n <= 2) return points.slice();
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length > 0) {
    const next = stack.pop();
    if (!next) break;
    const [i, j] = next;
    let max = 0;
    let index = -1;
    for (let k = i + 1; k < j; k++) {
      const distance = perpendicularDistance(points[k], points[i], points[j]);
      if (distance > max) {
        max = distance;
        index = k;
      }
    }
    if (index >= 0 && max > epsilon) {
      keep[index] = 1;
      stack.push([i, index], [index, j]);
    }
  }
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(points[i]);
  return out;
}

function perpendicularDistance(point: [number, number], start: [number, number], end: [number, number]): number {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(point[0] - start[0], point[1] - start[1]);
  const t = ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / len2;
  return Math.hypot(point[0] - (start[0] + t * dx), point[1] - (start[1] + t * dy));
}

function ringCentroid(ring: readonly [number, number][]): [number, number] {
  let lon = 0;
  let lat = 0;
  const n = ring.length > 1 && samePoint(ring[0], ring[ring.length - 1]) ? ring.length - 1 : ring.length;
  for (let i = 0; i < n; i++) {
    lon += ring[i][0];
    lat += ring[i][1];
  }
  return [lon / n, lat / n];
}

function samePoint(a: [number, number], b: [number, number]): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function round5(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}
