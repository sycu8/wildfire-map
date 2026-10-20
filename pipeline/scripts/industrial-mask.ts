/**
 * Mark detections that sit in urban or industrial land, or on a static heat pixel.
 *
 * OpenStreetMap polygons: landuse residential/industrial/commercial/retail,
 * man_made=works, power=plant, industrial=*, and named KCN/KCX/CCN.
 * WorldCover class 50 within 400 m is urban. Industrial land, works, plants,
 * and named KCN/KCX/CCN within 1 km are industrial. Static cells are the
 * 375 m keys in `--static`. This script does not connect to remote D1.
 *
 *   npm run industrial:mask -- --points /tmp/mask/points --osm /tmp/mask/osm/features.jsonl \
 *     --tiles /tmp/mask/worldcover --static /tmp/mask/static-cells.txt --out sql/industrial-mask
 *
 * Tech Assistant applies the SQL with `npm run urban:apply -- --dir sql/industrial-mask --apply`
 * after the detection files and before the rebuild files. The directory order is the file name.
 */
import { createReadStream } from "node:fs";
import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { BUILT_UP_BUFFER_M, INDUSTRIAL_BUFFER_M, SQL_MAX_FILE_BYTES, STATIC_CELL_SCALE, URBAN_BUFFER_M } from "../src/config.ts";
import { packSqlFiles } from "../src/export/sql.ts";
import { staticCell } from "../src/filter/static-heat.ts";
import { buildMaskIndex, maskHit, type MaskFeature } from "../src/urban/geom.ts";
import { maskStatements, type MaskSqlReason } from "../src/urban/sql.ts";
import { coordKey, sampleClassesAndUrban, type ClassImage } from "../src/worldcover/cog.ts";
import { worldcoverCogName, worldcoverPixel } from "../src/worldcover/sample.ts";

/** Inclusive Vietnam calendar days. Matches the public API window on 2026-10-20. */
const VIEWS: readonly (readonly [string, string, string])[] = [
  ["24h", "20261019", "20261020"],
  ["7d", "20261013", "20261020"],
  ["30d", "20260920", "20261020"],
  ["1y", "20251020", "20261020"],
  ["5y", "20211020", "20261020"],
  ["5y_map_2026", "20260101", "20261020"],
];

const { values } = parseArgs({
  options: {
    points: { type: "string" },
    osm: { type: "string" },
    tiles: { type: "string", default: "data/worldcover" },
    static: { type: "string" },
    out: { type: "string", default: "sql/industrial-mask" },
  },
});

if (!values.points || !values.osm) {
  console.error("usage: npm run industrial:mask -- --points <dir> --osm <features.jsonl> [--tiles dir] [--static cells.txt] [--out sql/industrial-mask]");
  process.exit(1);
}

const started = Date.now();
const points = await readPoints(values.points);
const features = await readFeatures(values.osm);
const index = buildMaskIndex(features);
const staticCells = values.static ? await readStatic(values.static) : new Set<string>();
const byTile = new Map<string, Point[]>();
for (const point of points) {
  const tile = worldcoverPixel(point.lat, point.lon).tile.id;
  const list = byTile.get(tile);
  if (list) list.push(point);
  else byTile.set(tile, [point]);
}

const geotiff = (await import("geotiff")) as {
  fromFile: (path: string) => Promise<{ getImage: () => Promise<ClassImage> }>;
};

const dropped = new Map<MaskSqlReason, string[]>();
dropped.set("urban", []);
dropped.set("industrial", []);
dropped.set("static", []);
let worldcover500 = 0;
let worldcover1000 = 0;
let unsampled = 0;
const missingTiles: string[] = [];
const metresById = new Map<string, number | null>();

for (const [tile, tilePoints] of [...byTile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const path = join(values.tiles, worldcoverCogName(tile));
  if (!(await exists(path))) {
    missingTiles.push(tile);
    unsampled += tilePoints.length;
    console.log(JSON.stringify({ event: "industrial_tile_missing", tile, points: tilePoints.length }));
    continue;
  }
  const image = await (await geotiff.fromFile(path)).getImage();
  const unique: Point[] = [];
  const seen = new Set<string>();
  for (const point of tilePoints) {
    const key = coordKey(point.lat, point.lon);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(point);
  }
  const samples = await sampleClassesAndUrban(image, unique, BUILT_UP_BUFFER_M, 1024, false);
  for (const point of tilePoints) {
    const sample = samples.get(coordKey(point.lat, point.lon));
    metresById.set(point.id, sample?.metres ?? null);
    if (sample?.metres != null && sample.metres <= BUILT_UP_BUFFER_M) worldcover500 += 1;
    if (sample?.metres != null && sample.metres <= INDUSTRIAL_BUFFER_M) worldcover1000 += 1;
  }
  console.log(JSON.stringify({ event: "industrial_tile", tile, points: tilePoints.length, unique: unique.length }));
}

let osmUrban = 0;
let osmIndustrial = 0;
const reasonById = new Map<string, MaskSqlReason>();
for (const point of points) {
  const hit = maskHit(index, point.lat, point.lon);
  const metres = metresById.get(point.id) ?? null;
  if (hit?.reason === "industrial") osmIndustrial += 1;
  else if (hit?.reason === "urban") osmUrban += 1;
  let reason: MaskSqlReason | null = null;
  if (hit?.reason === "industrial") reason = "industrial";
  else if (hit?.reason === "urban" || (metres != null && metres <= BUILT_UP_BUFFER_M)) reason = "urban";
  else if (staticCells.has(staticCell(point.lat, point.lon))) reason = "static";
  if (reason) {
    dropped.get(reason)?.push(point.id);
    reasonById.set(point.id, reason);
  }
}

const banners: Record<MaskSqlReason, string> = {
  urban:
    "-- Residential, commercial, retail within 500 m, or WorldCover class 50 within 400 m.\n" +
    "-- Idempotent. An existing filter_reason is left as it is.\n" +
    "--   npx wrangler d1 execute vn_wildfire --remote --file=<path>",
  industrial:
    "-- Industrial landuse, works, power plants, industrial=*, and named KCN/KCX/CCN within 1 km.\n" +
    "-- Idempotent. An existing filter_reason is left as it is.\n" +
    "--   npx wrangler d1 execute vn_wildfire --remote --file=<path>",
  static:
    "-- Same 375 m pixel on at least 12 distinct days in 3 years, burn-season share at most half.\n" +
    "-- Idempotent. An existing filter_reason is left as it is. Does not set near_built_up.\n" +
    "--   npx wrangler d1 execute vn_wildfire --remote --file=<path>",
};

await mkdir(values.out, { recursive: true });
const written: string[] = [];
for (const reason of ["industrial", "urban", "static"] as const) {
  const ids = dropped.get(reason) ?? [];
  const statements = maskStatements(ids, reason);
  const prefix = reason === "industrial" ? "02_industrial" : reason === "urban" ? "01_urban" : "03_static";
  const files = packSqlFiles(`sql/industrial-mask/${prefix}`, statements, banners[reason], 40);
  for (const file of files) {
    const name = file.relativePath.split("/").pop() ?? file.relativePath;
    if (Buffer.byteLength(file.contents) > SQL_MAX_FILE_BYTES) throw new Error(`${name} exceeds ${SQL_MAX_FILE_BYTES} bytes`);
    await writeFile(join(values.out, name), file.contents);
    written.push(name);
  }
}

const counts = {
  urban_buffer_m: URBAN_BUFFER_M,
  built_up_buffer_m: BUILT_UP_BUFFER_M,
  industrial_buffer_m: INDUSTRIAL_BUFFER_M,
  static_cell_scale: STATIC_CELL_SCALE,
  static_cells: staticCells.size,
  points: points.length,
  osm_features: index.features.length,
  osm_urban: osmUrban,
  osm_industrial: osmIndustrial,
  worldcover_within_built_up_m: worldcover500,
  worldcover_within_1000m: worldcover1000,
  dropped_urban: dropped.get("urban")?.length ?? 0,
  dropped_industrial: dropped.get("industrial")?.length ?? 0,
  dropped_static: dropped.get("static")?.length ?? 0,
  unsampled,
  missing_tiles: missingTiles,
  sql_files: written,
  views: viewCounts(points, reasonById),
  seconds: Math.round((Date.now() - started) / 1000),
};
await writeFile(join(values.out, "counts.json"), `${JSON.stringify(counts, null, 2)}\n`);
console.log(JSON.stringify({ event: "industrial_mask_wrote", ...counts }));

interface Point {
  id: string;
  lat: number;
  lon: number;
  /** YYYYMMDD */
  day: string;
  landcover: number | null;
  nearBuilt: boolean;
  province: string;
}

function viewCounts(points: readonly Point[], reasonById: ReadonlyMap<string, MaskSqlReason>) {
  const views: Record<string, { before: number; after: number; dropped_urban: number; dropped_industrial: number; dropped_static: number; provinces_before: number; provinces_after: number }> = {};
  for (const [name, from, to] of VIEWS) {
    let before = 0;
    let after = 0;
    let urban = 0;
    let industrial = 0;
    let stat = 0;
    const provincesBefore = new Set<string>();
    const provincesAfter = new Set<string>();
    for (const point of points) {
      if (!point.day || point.day < from || point.day > to) continue;
      if (!isPublicForest(point)) continue;
      before += 1;
      if (point.province) provincesBefore.add(point.province);
      const reason = reasonById.get(point.id);
      if (!reason) {
        after += 1;
        if (point.province) provincesAfter.add(point.province);
        continue;
      }
      if (reason === "urban") urban += 1;
      else if (reason === "industrial") industrial += 1;
      else stat += 1;
    }
    views[name] = {
      before,
      after,
      dropped_urban: urban,
      dropped_industrial: industrial,
      dropped_static: stat,
      provinces_before: provincesBefore.size,
      provinces_after: provincesAfter.size,
    };
  }
  return views;
}

function isPublicForest(point: Point): boolean {
  return (point.landcover === 10 || point.landcover === 95) && !point.nearBuilt && point.province !== "";
}

async function readPoints(path: string): Promise<Point[]> {
  const files = await pointFiles(path);
  const points: Point[] = [];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      const [id, latText, lonText, day, lcText, nbText, province] = line.split(/\s+/);
      const latE4 = Number(latText);
      const lonE4 = Number(lonText);
      if (!id || !Number.isFinite(latE4) || !Number.isFinite(lonE4)) continue;
      const landcover = lcText && lcText !== "x" ? Number(lcText) : null;
      points.push({
        id,
        lat: latE4 / 10_000,
        lon: lonE4 / 10_000,
        day: day ?? "",
        landcover: landcover != null && Number.isFinite(landcover) ? landcover : null,
        nearBuilt: nbText === "1",
        province: province ?? "",
      });
    }
  }
  return points;
}

async function pointFiles(path: string): Promise<string[]> {
  try {
    const names = await readdir(path);
    return names.filter((name) => name.endsWith(".txt")).sort().map((name) => join(path, name));
  } catch {
    return [path];
  }
}

async function readFeatures(path: string): Promise<MaskFeature[]> {
  const features: MaskFeature[] = [];
  const stream = createReadStream(path, { encoding: "utf8" });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line) continue;
    features.push(JSON.parse(line) as MaskFeature);
  }
  return features;
}

async function readStatic(path: string): Promise<Set<string>> {
  const text = await readFile(path, "utf8");
  return new Set(text.split("\n").map((line) => line.trim()).filter(Boolean));
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
