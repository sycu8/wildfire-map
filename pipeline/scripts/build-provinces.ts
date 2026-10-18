import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import {
  OSM_HOANG_SA_RELATION,
  OSM_PROVINCE_RELATIONS,
  PROVINCE_BOUNDARY_SOURCE,
  PROVINCE_CATALOG,
  provinceCodeAt,
  provinceIndexFromGeoJson,
} from "../src/admin/provinces.ts";

/**
 * Builds boundaries/vietnam_provinces_34.geojson from OpenStreetMap.
 *
 * Each of the 34 July 2025 units is the OSM admin_level=4 relation in
 * OSM_PROVINCE_RELATIONS (GeoJSON from polygons.openstreetmap.fr, which
 * extracts the OSM relation). Relation 2417005 (Quần đảo Hoàng Sa) is not
 * inside the Đà Nẵng relation, so its multipolygon is unioned into code 48.
 * Khánh Hòa's relation already contains Trường Sa, east to about 114.86°E.
 *
 * The result is a Derivative Database under ODbL 1.0. Share-alike applies to
 * this GeoJSON, not to the rest of the application. Names and old_provinces
 * are the July 2025 catalog (Resolution 202/2025/QH15), not the OSM name tag.
 *
 * Mainland rings (centroid west of 110.5°) are Douglas-Peucker simplified.
 * Rings east of 110.5° (Hoàng Sa, Trường Sa) are rounded to 5 decimals and kept.
 */

const { values } = parseArgs({
  options: {
    out: { type: "string", default: "boundaries/vietnam_provinces_34.geojson" },
    cache: { type: "string", default: "data/province-source" },
  },
});

const epsilon = PROVINCE_BOUNDARY_SOURCE.simplify_epsilon_deg;
const userAgent = "vn-wildfire-pipeline/0.1 (boundary-build; +https://github.com/sycu8/wildfire-map)";
const features: Record<string, unknown>[] = [];

for (const entry of PROVINCE_CATALOG) {
  const relation = OSM_PROVINCE_RELATIONS[entry.code];
  if (!relation) throw new Error(`no OSM relation for ${entry.code}`);
  const geometry = await loadProvinceGeometry(relation);
  let coordinates = geometry.coordinates;
  if (entry.code === "48") {
    const hoangSa = await loadHoangSa();
    coordinates = coordinates.concat(hoangSa);
  }
  const simplified = simplifyCoordinates(coordinates, epsilon);
  const bbox = bboxOf(simplified);
  features.push({
    type: "Feature",
    id: entry.code,
    bbox,
    properties: {
      code: entry.code,
      name_vi: entry.name_vi,
      name_en: entry.name_en,
      full_name_vi: entry.full_name_vi,
      full_name_en: entry.full_name_en,
      kind: entry.kind,
      old_provinces: [...entry.old_provinces],
      archipelago: entry.archipelago ?? null,
      osm_relation: relation,
    },
    geometry: { type: "MultiPolygon", coordinates: simplified },
  });
}

const collection = {
  type: "FeatureCollection",
  vn_wildfire: {
    ...PROVINCE_BOUNDARY_SOURCE,
    names_as_of: "2025-07-01",
    osm_relations: OSM_PROVINCE_RELATIONS,
    hoang_sa_relation: OSM_HOANG_SA_RELATION,
    later_status:
      "Resolution 36/2026/QH16 made Quảng Ninh a centrally-run city and Resolution 39/2026/QH16 made Bắc Ninh a centrally-run city. Polygons are unchanged. Names in this file are the 1 July 2025 names. OSM already tags some of those units as Thành phố; the name properties here do not copy that tag.",
    share_alike:
      "This GeoJSON is a Derivative Database of OpenStreetMap. Public use must keep it available under the Open Database License 1.0. Share-alike does not extend to the application, the fire detections, or other layers kept as a separate database. A rendered map can be licensed separately; the underlying boundary file is this one.",
    processing: `Province rings are OSM admin_level=4 relations fetched as GeoJSON. Hoàng Sa is OSM relation ${OSM_HOANG_SA_RELATION} (Quần đảo Hoàng Sa), unioned into Đà Nẵng because that province relation stops near 109°E. Trường Sa is already inside the Khánh Hòa relation (east to about 114.86°E). Douglas-Peucker at ${epsilon}° on rings whose centroid is west of 110.5°. Rings east of 110.5° are rounded to 5 decimals and kept. old_provinces comes from Resolution 202/2025/QH15 Article 1.`,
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
  { lon: 114.655, lat: 8.857, code: "56", label: "Truong Sa east" },
  { lon: 106.698, lat: 10.776, code: "79", label: "Ho Chi Minh" },
  { lon: 112.0, lat: 16.5, code: null, label: "open water between Hoang Sa islets" },
  { lon: 113.0, lat: 10.0, code: null, label: "open water in the Truong Sa box" },
];
const failures = checks.flatMap((check) => {
  const got = provinceCodeAt(index, check.lon, check.lat);
  return got === check.code ? [] : [{ ...check, got }];
});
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
      licence: PROVINCE_BOUNDARY_SOURCE.licence,
    }),
  );
}

interface Geometry {
  type: "MultiPolygon";
  coordinates: [number, number][][][];
}

async function loadProvinceGeometry(relation: number): Promise<Geometry> {
  const cached = join(values.cache, `osm-rel-${relation}.geojson`);
  let text: string;
  try {
    text = await readFile(cached, "utf8");
  } catch {
    const url = `https://polygons.openstreetmap.fr/get_geojson.py?id=${relation}&params=0`;
    const response = await fetch(url, { headers: { "user-agent": userAgent, accept: "application/json" } });
    if (!response.ok) throw new Error(`OSM polygon download failed ${relation} ${response.status}`);
    text = await response.text();
    await mkdir(dirname(cached), { recursive: true });
    await writeFile(cached, text);
  }
  const geometry = JSON.parse(text) as { type?: string; coordinates?: unknown };
  if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") {
    throw new Error(`OSM relation ${relation} is not a polygon`);
  }
  return toMulti(geometry.type, geometry.coordinates);
}

async function loadHoangSa(): Promise<[number, number][][][]> {
  const cached = join(values.cache, `osm-rel-${OSM_HOANG_SA_RELATION}.osm.json`);
  let text: string;
  try {
    text = await readFile(cached, "utf8");
  } catch {
    const query = `[out:json][timeout:180];rel(${OSM_HOANG_SA_RELATION});out geom;`;
    const response = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: { "user-agent": userAgent, "content-type": "application/x-www-form-urlencoded" },
      body: `data=${encodeURIComponent(query)}`,
    });
    if (!response.ok) throw new Error(`Overpass Hoàng Sa failed ${response.status}`);
    text = await response.text();
    await mkdir(dirname(cached), { recursive: true });
    await writeFile(cached, text);
  }
  const body = JSON.parse(text) as {
    elements?: { members?: { role?: string; geometry?: { lon: number; lat: number }[] }[] }[];
  };
  const members = body.elements?.[0]?.members ?? [];
  const outers: [number, number][][] = [];
  const inners: [number, number][][] = [];
  for (const member of members) {
    const ring = (member.geometry ?? [])
      .map((point) => [point.lon, point.lat] as [number, number])
      .filter((point) => Number.isFinite(point[0]) && Number.isFinite(point[1]));
    if (ring.length < 2) continue;
    if (member.role === "inner") inners.push(ring);
    else if (member.role === "outer") outers.push(ring);
  }
  const closed = assembleRings(outers);
  const holes = assembleRings(inners);
  const polygons: [number, number][][][] = closed.map((ring) => [ring]);
  for (const hole of holes) {
    const [lon, lat] = ringCentroid(hole);
    const parent = polygons.find((polygon) => ringContains(lon, lat, polygon[0]));
    if (parent) parent.push(hole);
  }
  if (polygons.length === 0) throw new Error("Hoàng Sa relation produced no rings");
  return polygons;
}

function toMulti(type: string, coordinates: unknown): Geometry {
  const polygons = type === "Polygon" ? [coordinates] : (coordinates as unknown[]);
  const normalized: [number, number][][][] = [];
  for (const polygon of polygons) {
    if (!Array.isArray(polygon)) continue;
    const rings: [number, number][][] = [];
    for (const ring of polygon) {
      if (!Array.isArray(ring)) continue;
      const positions = positionsOf(ring);
      if (positions.length >= 4) rings.push(positions);
    }
    if (rings.length > 0) normalized.push(rings);
  }
  return { type: "MultiPolygon", coordinates: normalized };
}

function positionsOf(ring: unknown[]): [number, number][] {
  return ring
    .filter((point): point is number[] => Array.isArray(point) && point.length >= 2)
    .map((point) => [Number(point[0]), Number(point[1])] as [number, number])
    .filter((point) => Number.isFinite(point[0]) && Number.isFinite(point[1]));
}

function assembleRings(lines: [number, number][][]): [number, number][][] {
  const pending: [number, number][][] = [];
  const closed: [number, number][][] = [];
  for (const line of lines) {
    if (line.length >= 4 && samePoint(line[0], line[line.length - 1])) closed.push(line);
    else pending.push(line.slice());
  }
  let guard = pending.length * pending.length + 5;
  while (pending.length > 0 && guard > 0) {
    guard -= 1;
    const line = pending.shift();
    if (!line) break;
    let joined = false;
    for (let i = 0; i < pending.length; i++) {
      const other = pending[i];
      let next: [number, number][] | null = null;
      if (samePoint(line[line.length - 1], other[0])) next = line.concat(other.slice(1));
      else if (samePoint(line[line.length - 1], other[other.length - 1])) next = line.concat(other.slice(0, -1).reverse());
      else if (samePoint(line[0], other[other.length - 1])) next = other.concat(line.slice(1));
      else if (samePoint(line[0], other[0])) next = other.slice().reverse().concat(line.slice(1));
      if (next) {
        pending.splice(i, 1);
        pending.unshift(next);
        joined = true;
        break;
      }
    }
    if (!joined) {
      if (line.length >= 4 && Math.hypot(line[0][0] - line[line.length - 1][0], line[0][1] - line[line.length - 1][1]) < 0.02) {
        closed.push([...line, line[0]]);
      }
    }
  }
  return closed.filter((ring) => ring.length >= 4);
}

function simplifyCoordinates(polygons: [number, number][][][], epsilonDeg: number): [number, number][][][] {
  return simplifyGeometry({ type: "MultiPolygon", coordinates: polygons }, epsilonDeg).coordinates;
}

function simplifyGeometry(geometry: { type: string; coordinates: unknown }, epsilonDeg: number): Geometry {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : (geometry.coordinates as unknown[]);
  const coordinates: [number, number][][][] = [];
  for (const polygon of polygons) {
    if (!Array.isArray(polygon)) continue;
    const rings: [number, number][][] = [];
    for (const ring of polygon) {
      if (!Array.isArray(ring)) continue;
      const positions = positionsOf(ring as unknown[]);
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

function ringContains(x: number, y: number, ring: readonly [number, number][]): boolean {
  let inside = false;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const x1 = ring[i][0];
    const y1 = ring[i][1];
    const x2 = ring[(i + 1) % n][0];
    const y2 = ring[(i + 1) % n][1];
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

function bboxOf(polygons: [number, number][][][]): [number, number, number, number] {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (const [lon, lat] of ring) {
        if (lon < west) west = lon;
        if (lat < south) south = lat;
        if (lon > east) east = lon;
        if (lat > north) north = lat;
      }
    }
  }
  return [west, south, east, north];
}

function samePoint(a: [number, number], b: [number, number]): boolean {
  return Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
}

function round5(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}
