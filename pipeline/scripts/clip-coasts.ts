/**
 * Split Hoàng Sa and Trường Sa out of their parent provinces, then clip every
 * provincial polygon to land so OSM territorial-sea outlines are not drawn.
 *
 * The land mask is Natural Earth 1:10m land (public domain), buffered by
 * 0.03° so a coarser coastline does not eat the OSM shore. Archipelago
 * polygons are the OSM parts and are not clipped.
 *
 * Usage: npx tsx scripts/clip-coasts.ts /path/to/ne_10m_land.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { ARCHIPELAGOS, PROVINCE_BOUNDARY_SOURCE } from "../src/admin/provinces.ts";
import { clipMultiPolygon, repairMultiPolygon, validityOf } from "../src/admin/repair.ts";

const require = createRequire(import.meta.url);
const jsts = require("jsts") as {
  io: {
    GeoJSONReader: new () => { read: (geometry: unknown) => { buffer: (n: number) => unknown; intersection: (g: unknown) => unknown } };
    GeoJSONWriter: new () => { write: (geometry: unknown) => { type: string; coordinates?: unknown; geometries?: { type: string; coordinates?: unknown }[] } };
  };
};

const landPath = process.argv[2];
if (!landPath) throw new Error("pass the Natural Earth land GeoJSON path");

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

const mask = landMask(landPath);
const provinces = JSON.parse(readFileSync("boundaries/vietnam_provinces_34.geojson", "utf8")) as Collection;
const fires = JSON.parse(readFileSync("boundaries/provinces_with_fires.geojson", "utf8")) as Collection;
const islands: Feature[] = [];

for (const feature of provinces.features) {
  const code = String(feature.properties.code);
  const spec = ARCHIPELAGOS.find((entry) => entry.parent_id === code);
  const parts = feature.geometry.coordinates;
  const kept: Multi = [];
  const extracted: Multi = [];
  for (const polygon of parts) {
    if (spec && centroid(polygon)[0] >= spec.min_lon) extracted.push(polygon);
    else kept.push(polygon);
  }
  const clipped = repairMultiPolygon(clipMultiPolygon(kept, mask));
  if (clipped.length === 0) throw new Error(`land clip removed province ${code}`);
  feature.geometry = { type: "MultiPolygon", coordinates: clipped };
  feature.properties.archipelago = null;
  feature.properties.parent_id = null;
  feature.properties.id = code;
  feature.id = code;
  feature.bbox = bboxOf(clipped);
  const check = validityOf(feature.geometry);
  if (!check.valid) throw new Error(`province ${code} invalid after clip: ${check.reason}`);
  if (spec && extracted.length > 0) {
    const repaired = repairMultiPolygon(extracted);
    const checkIsland = validityOf({ type: "MultiPolygon", coordinates: repaired });
    if (!checkIsland.valid) throw new Error(`${spec.id} invalid: ${checkIsland.reason}`);
    islands.push({
      type: "Feature",
      id: spec.id,
      bbox: bboxOf(repaired),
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
      geometry: { type: "MultiPolygon", coordinates: repaired },
    });
  }
}

if (islands.length !== ARCHIPELAGOS.length) {
  throw new Error(`expected ${ARCHIPELAGOS.length} archipelagos, got ${islands.length}`);
}
provinces.features.push(...islands);
if (provinces.vn_wildfire) {
  provinces.vn_wildfire = {
    ...provinces.vn_wildfire,
    ...PROVINCE_BOUNDARY_SOURCE,
    archipelagos: "Hoàng Sa (hoang-sa, parent 48) and Trường Sa (truong-sa, parent 56) are separate features. They are not merged into Đà Nẵng or Khánh Hòa.",
    coastline:
      "Provincial polygons are clipped to Natural Earth 1:10m land, buffered by 0.03°, so territorial-sea outlines are removed. Archipelago rings stay the OpenStreetMap parts.",
  };
}

const byCode = new Map(provinces.features.map((feature) => [String(feature.properties.code), feature]));
for (const feature of fires.features) {
  const source = byCode.get(String(feature.properties.code));
  if (!source) throw new Error(`fires feature ${feature.properties.code} has no province`);
  feature.geometry = source.geometry;
  feature.bbox = source.bbox;
  feature.properties.archipelago = null;
}
for (const island of islands) {
  fires.features.push({
    ...island,
    properties: { ...island.properties, detection_count: 0, event_count: 0 },
  });
}
if (fires.vn_wildfire) {
  fires.vn_wildfire = {
    ...fires.vn_wildfire,
    archipelagos:
      "Hoàng Sa and Trường Sa are separate features (ids hoang-sa and truong-sa), not merged into Đà Nẵng or Khánh Hòa.",
  };
}

writeFileSync("boundaries/vietnam_provinces_34.geojson", JSON.stringify(provinces));
writeFileSync("boundaries/provinces_with_fires.geojson", JSON.stringify(fires));
console.log(JSON.stringify({ provinces: provinces.features.length, fires: fires.features.length, bytes: {
  provinces: Buffer.byteLength(JSON.stringify(provinces)),
  fires: Buffer.byteLength(JSON.stringify(fires)),
} }));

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
    const polygons = feature.geometry.type === "Polygon"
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

function geometryToMulti(geometry: { type: string; coordinates?: unknown; geometries?: { type: string; coordinates?: unknown }[] }): Multi {
  if (geometry.type === "Polygon") return [geometry.coordinates as Polygon];
  if (geometry.type === "MultiPolygon") return geometry.coordinates as Multi;
  if (geometry.type === "GeometryCollection") {
    const out: Multi = [];
    for (const child of geometry.geometries ?? []) out.push(...geometryToMulti(child));
    return out;
  }
  return [];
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
