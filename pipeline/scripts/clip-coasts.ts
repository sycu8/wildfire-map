/**
 * Split Hoàng Sa and Trường Sa out of their parent provinces.
 *
 * Parent rings stay the OpenStreetMap polygons, including offshore islands.
 * A land-mask clip (Natural Earth) ate islands that sit more than a few
 * kilometres offshore, so this script does not intersect a coastline mask.
 *
 * Input is the 34-unit file (islands still inside the parent). Re-running on
 * the split file keeps the archipelago features and does not drop islands.
 *
 * Usage: npx tsx scripts/clip-coasts.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { ARCHIPELAGOS, PROVINCE_BOUNDARY_SOURCE } from "../src/admin/provinces.ts";
import { repairMultiPolygon, validityOf } from "../src/admin/repair.ts";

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

const ARCHIPELAGO_IDS = new Set<string>(ARCHIPELAGOS.map((entry) => entry.id));

const provinces = JSON.parse(readFileSync("boundaries/vietnam_provinces_34.geojson", "utf8")) as Collection;
const fires = JSON.parse(readFileSync("boundaries/provinces_with_fires.geojson", "utf8")) as Collection;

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
  if (kept.length === 0) throw new Error(`split removed province ${code}`);
  feature.geometry = { type: "MultiPolygon", coordinates: kept };
  feature.properties.archipelago = null;
  feature.properties.parent_id = null;
  feature.properties.id = code;
  feature.id = code;
  feature.bbox = bboxOf(kept);
  const check = validityOf(feature.geometry);
  if (!check.valid) throw new Error(`province ${code} invalid after split: ${check.reason}`);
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
      "Provincial polygons keep the OpenStreetMap rings, including offshore islands. They are not clipped to a land mask.",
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
