/**
 * Split Hoàng Sa and Trường Sa out of their parent provinces, clip every
 * other provincial polygon to land, then put that province's own islands back.
 *
 * The land mask is Natural Earth 1:10m land (public domain), buffered by
 * 0.03° so a coarser coastline does not eat the OSM shore. That clip removes
 * territorial sea. It also drops islets the land file does not draw, so the
 * second argument is those island outlines (Natural Earth minor islands, plus
 * the OSM ring for Cồn Cỏ). An island is added only when its centre lies in
 * the pre-clip province and the land clip did not already keep it. Added
 * rings are buffered by 0.02° because the outline sits inside the real shore.
 * Archipelago polygons stay the OSM parts and are not clipped.
 *
 * Usage: npx tsx scripts/clip-coasts.ts /path/to/ne_10m_land.json boundaries/offshore-islands.geojson
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { ARCHIPELAGOS, PROVINCE_BOUNDARY_SOURCE } from "../src/admin/provinces.ts";
import { clipMultiPolygon, repairMultiPolygon, validityOf } from "../src/admin/repair.ts";

const require = createRequire(import.meta.url);
const jsts = require("jsts") as {
  io: {
    GeoJSONReader: new () => { read: (geometry: unknown) => JstsGeom };
    GeoJSONWriter: new () => { write: (geometry: JstsGeom) => GeoJsonGeom };
  };
};

interface JstsGeom {
  buffer: (distance: number) => JstsGeom;
  intersection: (other: JstsGeom) => JstsGeom;
  union: (other: JstsGeom) => JstsGeom;
  contains: (other: JstsGeom) => boolean;
}

interface GeoJsonGeom {
  type: string;
  coordinates?: unknown;
  geometries?: GeoJsonGeom[];
}

const landPath = process.argv[2];
const islandsPath = process.argv[3];
if (!landPath || !islandsPath) {
  throw new Error("usage: npx tsx scripts/clip-coasts.ts <ne_10m_land.json> <offshore-islands.geojson>");
}

type Ring = [number, number][];
type Polygon = Ring[];
type Multi = Polygon[];

interface Feature {
  type: "Feature";
  id?: string;
  bbox?: number[];
  properties: Record<string, unknown>;
  geometry: { type: "MultiPolygon"; coordinates: Multi };
}

interface Collection {
  type: "FeatureCollection";
  features: Feature[];
  vn_wildfire?: Record<string, unknown>;
}

const WEST = 100;
const SOUTH = 5.5;
const EAST = 118.5;
const NORTH = 24;
const SHORE_BUFFER_DEG = 0.03;
/** Natural Earth outlines sit up to about 2 km inside the sampled shore. */
const ISLAND_BUFFER_DEG = 0.02;
/** Mainland rings are hundreds of km². Restored islets stay under this. */
const ISLAND_PART_KM2 = 300;
/** Re-clipping an already-land polygon only shaves slivers. Skip that, or each run adds mask vertices. */
const SEA_REMOVAL_KM2 = 20;

const ARCHIPELAGO_IDS = new Set<string>(ARCHIPELAGOS.map((entry) => entry.id));

const mask = landMask(landPath);
const provinces = JSON.parse(readFileSync("boundaries/vietnam_provinces_34.geojson", "utf8")) as Collection;
const fires = JSON.parse(readFileSync("boundaries/provinces_with_fires.geojson", "utf8")) as Collection;
const extras = loadIslands(islandsPath);

const keptIslands = new Map<string, Feature>();
const parents: Feature[] = [];
for (const feature of provinces.features) {
  const code = String(feature.properties.code);
  if (ARCHIPELAGO_IDS.has(code)) keptIslands.set(code, feature);
  else parents.push(feature);
}

const islands: Feature[] = [];
for (const feature of parents) {
  const code = String(feature.properties.code);
  const spec = ARCHIPELAGOS.find((entry) => entry.parent_id === code);
  const parts = feature.geometry.coordinates;
  const kept: Multi = [];
  const extracted: Multi = [];
  for (const polygon of parts) {
    if (spec && centroid(polygon)[0] >= spec.min_lon) extracted.push(polygon);
    else kept.push(polygon);
  }
  // A re-run already has island parts. Clip only the large rings, and keep
  // the small ones as they are so the island buffer is not applied twice.
  const { large, small } = splitBySize(kept);
  const sourceLarge = large.length > 0 ? large : kept;
  const clippedRaw = repairMultiPolygon(clipMultiPolygon(sourceLarge, mask));
  if (clippedRaw.length === 0) throw new Error(`land clip removed province ${code}`);
  const removedKm2 = areaOf(sourceLarge) - areaOf(clippedRaw);
  const clipped = removedKm2 >= SEA_REMOVAL_KM2 ? clippedRaw : sourceLarge;
  const owned = extras.filter((island) => {
    const [lon, lat] = centroid(island);
    if (contains(small, lon, lat)) return false;
    if (!contains(large.length > 0 ? large : kept, lon, lat)) return false;
    return !contains(clipped, lon, lat);
  });
  const withIslands = owned.length === 0 ? clipped : unionMulti(clipped, bufferMulti(owned, ISLAND_BUFFER_DEG));
  const restored = small.length === 0 ? withIslands : unionMulti(withIslands, small);
  if (restored.length === 0) throw new Error(`province ${code} empty after islands were added`);
  feature.geometry = { type: "MultiPolygon", coordinates: restored };
  feature.properties.archipelago = null;
  feature.properties.parent_id = null;
  feature.properties.id = code;
  feature.id = code;
  feature.bbox = bboxOf(restored);
  const check = validityOf(feature.geometry);
  if (!check.valid) throw new Error(`province ${code} invalid after clip: ${check.reason}`);
  if (!spec) continue;
  const source = extracted.length > 0 ? repairMultiPolygon(extracted) : keptIslands.get(spec.id)?.geometry.coordinates;
  if (!source || source.length === 0) throw new Error(`${spec.id} has no geometry`);
  const checkIsland = validityOf({ type: "MultiPolygon", coordinates: source });
  if (!checkIsland.valid) throw new Error(`${spec.id} invalid: ${checkIsland.reason}`);
  islands.push({
    type: "Feature",
    id: spec.id,
    bbox: bboxOf(source),
    properties: {
      id: spec.id,
      code: spec.id,
      parent_id: spec.parent_id,
      name_vi: spec.name_vi,
      name_en: spec.name_en,
      full_name_vi: spec.name_vi,
      full_name_en: spec.name_en,
      kind: "archipelago",
      archipelago: spec.name_vi,
      old_provinces: [],
    },
    geometry: { type: "MultiPolygon", coordinates: source },
  });
}

if (islands.length !== ARCHIPELAGOS.length) {
  throw new Error(`expected ${ARCHIPELAGOS.length} archipelagos, got ${islands.length}`);
}
provinces.features = [...parents, ...islands];
if (provinces.vn_wildfire) {
  provinces.vn_wildfire = {
    ...provinces.vn_wildfire,
    ...PROVINCE_BOUNDARY_SOURCE,
    archipelagos:
      "Hoàng Sa (hoang-sa, parent 48) and Trường Sa (truong-sa, parent 56) are separate features. They are not merged into Đà Nẵng or Khánh Hòa.",
    coastline:
      "Provincial polygons are clipped to Natural Earth 1:10m land, buffered by 0.03°, so territorial sea is removed. Each province then gets its own offshore islands back. Archipelago rings stay the OpenStreetMap parts.",
  };
}

const byCode = new Map(provinces.features.map((feature) => [String(feature.properties.code), feature]));
const fireParents = fires.features.filter((feature) => !ARCHIPELAGO_IDS.has(String(feature.properties.code)));
for (const feature of fireParents) {
  const source = byCode.get(String(feature.properties.code));
  if (!source) throw new Error(`fires feature ${feature.properties.code} has no province`);
  feature.geometry = source.geometry;
  feature.bbox = source.bbox;
  feature.properties.archipelago = null;
  feature.properties.parent_id = null;
  feature.properties.id = feature.properties.code;
}
const previousFires = new Map(
  fires.features
    .filter((feature) => ARCHIPELAGO_IDS.has(String(feature.properties.code)))
    .map((feature) => [String(feature.properties.code), feature]),
);
const fireIslands = islands.map((island) => {
  const previous = previousFires.get(String(island.properties.code));
  return {
    ...island,
    properties: {
      ...island.properties,
      detection_count: previous?.properties.detection_count ?? 0,
      event_count: previous?.properties.event_count ?? 0,
    },
  };
});
fires.features = [...fireParents, ...fireIslands];
if (fires.vn_wildfire) {
  fires.vn_wildfire = {
    ...fires.vn_wildfire,
    archipelagos:
      "Hoàng Sa and Trường Sa are separate features (ids hoang-sa and truong-sa), not merged into Đà Nẵng or Khánh Hòa.",
  };
}

writeFileSync("boundaries/vietnam_provinces_34.geojson", JSON.stringify(provinces));
writeFileSync("boundaries/provinces_with_fires.geojson", JSON.stringify(fires));
console.log(
  JSON.stringify({
    provinces: provinces.features.length,
    fires: fires.features.length,
    bytes: {
      provinces: Buffer.byteLength(JSON.stringify(provinces)),
      fires: Buffer.byteLength(JSON.stringify(fires)),
    },
  }),
);

function landMask(path: string): Multi {
  const collection = JSON.parse(readFileSync(path, "utf8")) as {
    features: { geometry: { type: string; coordinates: Multi } }[];
  };
  const reader = new jsts.io.GeoJSONReader();
  const writer = new jsts.io.GeoJSONWriter();
  const box = reader.read({
    type: "Polygon",
    coordinates: [[[WEST, SOUTH], [EAST, SOUTH], [EAST, NORTH], [WEST, NORTH], [WEST, SOUTH]]],
  });
  const pieces: Multi = [];
  for (const feature of collection.features) {
    const polygons =
      feature.geometry.type === "Polygon"
        ? [feature.geometry.coordinates as unknown as Polygon]
        : feature.geometry.coordinates;
    for (const polygon of polygons) {
      if (!overlaps(polygon)) continue;
      const clipped = reader.read({ type: "Polygon", coordinates: polygon }).intersection(box);
      pieces.push(...geometryToMulti(writer.write(clipped)));
    }
  }
  const buffered = reader.read({ type: "MultiPolygon", coordinates: pieces }).buffer(SHORE_BUFFER_DEG);
  return geometryToMulti(writer.write(buffered));
}

function loadIslands(path: string): Multi {
  const collection = JSON.parse(readFileSync(path, "utf8")) as {
    features: { geometry: { type: string; coordinates: unknown } }[];
  };
  const polygons: Multi = [];
  for (const feature of collection.features) {
    if (feature.geometry.type === "Polygon") polygons.push(feature.geometry.coordinates as Polygon);
    else if (feature.geometry.type === "MultiPolygon") polygons.push(...(feature.geometry.coordinates as Multi));
  }
  return polygons;
}

function unionMulti(base: Multi, extra: Multi): Multi {
  const reader = new jsts.io.GeoJSONReader();
  const writer = new jsts.io.GeoJSONWriter();
  const merged = reader
    .read({ type: "MultiPolygon", coordinates: base })
    .union(reader.read({ type: "MultiPolygon", coordinates: extra }));
  return repairMultiPolygon(geometryToMulti(writer.write(merged)));
}

function bufferMulti(polygons: Multi, distance: number): Multi {
  const reader = new jsts.io.GeoJSONReader();
  const writer = new jsts.io.GeoJSONWriter();
  const buffered = reader.read({ type: "MultiPolygon", coordinates: polygons }).buffer(distance);
  return geometryToMulti(writer.write(buffered));
}

function geometryToMulti(geometry: GeoJsonGeom): Multi {
  if (geometry.type === "Polygon") return [geometry.coordinates as Polygon];
  if (geometry.type === "MultiPolygon") return geometry.coordinates as Multi;
  if (geometry.type === "GeometryCollection") {
    const out: Multi = [];
    for (const child of geometry.geometries ?? []) out.push(...geometryToMulti(child));
    return out;
  }
  return [];
}

function contains(multi: Multi, lon: number, lat: number): boolean {
  return multi.some((polygon) => {
    if (!pointInRing(lon, lat, polygon[0] ?? [])) return false;
    return !polygon.slice(1).some((hole) => pointInRing(lon, lat, hole));
  });
}

function pointInRing(lon: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]?.[0] ?? 0;
    const yi = ring[i]?.[1] ?? 0;
    const xj = ring[j]?.[0] ?? 0;
    const yj = ring[j]?.[1] ?? 0;
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-15) + xi) inside = !inside;
  }
  return inside;
}

function overlaps(polygon: Polygon): boolean {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const ring of polygon) {
    for (const [lon, lat] of ring) {
      if (lon < west) west = lon;
      if (lat < south) south = lat;
      if (lon > east) east = lon;
      if (lat > north) north = lat;
    }
  }
  return east >= WEST && west <= EAST && north >= SOUTH && south <= NORTH;
}

function splitBySize(parts: Multi): { large: Multi; small: Multi } {
  const large: Multi = [];
  const small: Multi = [];
  for (const polygon of parts) {
    (areaKm2(polygon) >= ISLAND_PART_KM2 ? large : small).push(polygon);
  }
  return { large, small };
}

function areaOf(parts: Multi): number {
  return parts.reduce((sum, polygon) => sum + areaKm2(polygon), 0);
}

function areaKm2(polygon: Polygon): number {
  const ring = polygon[0] ?? [];
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  const lat = ring.reduce((sum, point) => sum + point[1], 0) / Math.max(1, ring.length);
  const deg2 = Math.abs(area) / 2;
  return deg2 * 111.32 * 111.32 * Math.cos((lat * Math.PI) / 180);
}

function centroid(polygon: Polygon): [number, number] {
  const ring = polygon[0] ?? [];
  let lon = 0;
  let lat = 0;
  const n = Math.max(1, ring.length - 1);
  for (let i = 0; i < n; i++) {
    lon += ring[i][0];
    lat += ring[i][1];
  }
  return [lon / n, lat / n];
}

function bboxOf(polygons: Multi): [number, number, number, number] {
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
  return [round(west), round(south), round(east), round(north)];
}

function round(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}
