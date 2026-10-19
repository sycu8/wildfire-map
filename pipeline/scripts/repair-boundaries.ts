import { readFile, writeFile } from "node:fs/promises";
import { BOUNDARY_SHARE_ALIKE, PROVINCE_BOUNDARY_SOURCE } from "../src/admin/provinces.ts";
import { repairMultiPolygon, validityOf } from "../src/admin/repair.ts";

/**
 * Rewrites the committed boundary files in place.
 * Does not download OSM. Run after the geometry repair changes.
 */
const provincesPath = "boundaries/vietnam_provinces_34.geojson";
const firesPath = "boundaries/provinces_with_fires.geojson";

type Feature = {
  type: string;
  id?: string;
  bbox?: number[];
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates: [number, number][][][] };
};

const provinces = JSON.parse(await readFile(provincesPath, "utf8")) as {
  type: string;
  vn_wildfire: Record<string, unknown>;
  features: Feature[];
};

for (const feature of provinces.features) {
  feature.geometry = {
    type: "MultiPolygon",
    coordinates: repairMultiPolygon(feature.geometry.coordinates),
  };
  feature.bbox = bboxOf(feature.geometry.coordinates);
  const check = validityOf(feature.geometry);
  if (!check.valid) throw new Error(`${String(feature.properties.code)} still invalid: ${check.reason}`);
}

provinces.vn_wildfire = {
  ...provinces.vn_wildfire,
  ...PROVINCE_BOUNDARY_SOURCE,
  share_alike: BOUNDARY_SHARE_ALIKE,
};
await writeFile(provincesPath, `${JSON.stringify(provinces)}\n`);

const fires = JSON.parse(await readFile(firesPath, "utf8")) as {
  type: string;
  vn_wildfire?: Record<string, unknown>;
  features: Feature[];
};
const byCode = new Map(provinces.features.map((feature) => [String(feature.properties.code), feature]));
for (const feature of fires.features) {
  const source = byCode.get(String(feature.properties.code));
  if (!source) throw new Error(`fires file has unknown code ${String(feature.properties.code)}`);
  feature.geometry = source.geometry;
  feature.bbox = source.bbox;
}
fires.vn_wildfire = {
  ...PROVINCE_BOUNDARY_SOURCE,
  share_alike: BOUNDARY_SHARE_ALIKE,
  derivative_database: true,
  produced_work:
    "A rendered map is a Produced Work under ODbL. This file is the Derivative Database and is offered at the public_fires_url.",
  note: "Features are the provinces that had at least one WorldCover class 10 or 95 detection. Geometry matches vietnam_provinces_34.geojson.",
};
await writeFile(firesPath, `${JSON.stringify(fires)}\n`);
console.log(JSON.stringify({ event: "boundaries_repaired", provinces: provinces.features.length, fires: fires.features.length }));

function bboxOf(polygons: [number, number][][][]): number[] {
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
