/**
 * Mark public forest points that sit near built-up land.
 *
 * WorldCover class 50 is searched out to 500 m so the 300 / 400 / 500 m
 * counts come from one pass. The SQL uses 400 m: one VIIRS pixel (375 m).
 * OpenStreetMap place nodes and landuse centers add villages the 2021 map
 * still calls trees. Do not regenerate sql/urban-mask. The live rule is
 * sql/industrial-mask: OpenStreetMap urban land at 500 m and WorldCover
 * class 50 at 400 m. This script does not connect to remote D1.
 *
 *   npm run urban:mask -- --points /tmp/landcover/points --tiles data/worldcover --osm /tmp/urban --out sql/urban-mask
 *
 * Tech Assistant applies the files with `npm run urban:apply -- --apply`.
 */
import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { SQL_MAX_FILE_BYTES, URBAN_BUFFER_M } from "../src/config.ts";
import { packSqlFiles } from "../src/export/sql.ts";
import { buildOsmIndex, nearestOsmMetres, osmPlacesFromOverpass, type OsmIndex, type OsmPlace } from "../src/urban/osm.ts";
import { urbanMaskStatements } from "../src/urban/sql.ts";
import { coordKey, sampleClassesAndUrban, type ClassImage } from "../src/worldcover/cog.ts";
import { worldcoverCogName, worldcoverPixel } from "../src/worldcover/sample.ts";

const { values } = parseArgs({
  options: {
    points: { type: "string" },
    tiles: { type: "string", default: "data/worldcover" },
    osm: { type: "string" },
    out: { type: "string", default: "sql/urban-mask" },
  },
});

if (!values.points) {
  console.error("usage: npm run urban:mask -- --points <file-or-dir> [--tiles data/worldcover] [--osm <dir>] [--out sql/urban-mask]");
  process.exit(1);
}

const started = Date.now();
const points = (await readPoints(values.points)).filter((point) => point.candidate);
const osm = values.osm ? await readOsm(values.osm) : buildOsmIndex([]);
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

let forest = 0;
let within300 = 0;
let within400 = 0;
let within500 = 0;
let osmHits = 0;
let unsampled = 0;
const dropped: string[] = [];
const missingTiles: string[] = [];

for (const [tile, tilePoints] of [...byTile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const path = join(values.tiles, worldcoverCogName(tile));
  if (!(await exists(path))) {
    missingTiles.push(tile);
    unsampled += tilePoints.length;
    console.log(JSON.stringify({ event: "urban_tile_missing", tile, points: tilePoints.length }));
    continue;
  }
  const image = await (await geotiff.fromFile(path)).getImage();
  const samples = await sampleClassesAndUrban(image, tilePoints, 500);
  let tileForest = 0;
  let tileDrop = 0;
  for (const point of tilePoints) {
    const sample = samples.get(coordKey(point.lat, point.lon));
    if (!sample || sample.klass == null) {
      unsampled += 1;
      continue;
    }
    if (sample.klass !== 10 && sample.klass !== 95) continue;
    forest += 1;
    tileForest += 1;
    const metres = sample.metres;
    if (metres != null && metres <= 300) within300 += 1;
    if (metres != null && metres <= 400) within400 += 1;
    if (metres != null && metres <= 500) within500 += 1;
    const osmMetres = nearestOsmMetres(osm, point.lat, point.lon);
    if (osmMetres != null) osmHits += 1;
    if ((metres != null && metres <= URBAN_BUFFER_M) || osmMetres != null) {
      dropped.push(point.id);
      tileDrop += 1;
    }
  }
  console.log(JSON.stringify({ event: "urban_tile", tile, points: tilePoints.length, forest: tileForest, drop: tileDrop }));
}

const statements = urbanMaskStatements(dropped);
const banner =
  "-- Public forest points within 500 m of WorldCover class 50, or inside an OSM town buffer.\n" +
  "-- Idempotent. An existing filter_reason is left as it is.\n" +
  "-- Apply after migrations/0011_verified_fires.sql.\n" +
  "--   npx wrangler d1 execute vn_wildfire --remote --file=<path>";
const files = packSqlFiles("sql/urban-mask/urban", statements, banner, 40);
await mkdir(values.out, { recursive: true });
const written: string[] = [];
for (const file of files) {
  const name = file.relativePath.split("/").pop() ?? file.relativePath;
  const path = join(values.out, name);
  if (Buffer.byteLength(file.contents) > SQL_MAX_FILE_BYTES) throw new Error(`${name} exceeds ${SQL_MAX_FILE_BYTES} bytes`);
  await writeFile(path, file.contents);
  written.push(name);
}
const counts = {
  buffer_m: URBAN_BUFFER_M,
  justification:
    "500 m is one VIIRS pixel (375 m) plus the geolocation margin. 400 m left city-edge and residential pixels on the 1-year and 5-year maps.",
  search_step_m: 20,
  candidates: points.length,
  public_forest: forest,
  within_300m_worldcover: within300,
  within_400m_worldcover: within400,
  within_500m_worldcover: within500,
  within_osm: osmHits,
  public_dropped: dropped.length,
  osm_places: osm.places.length,
  unsampled,
  missing_tiles: missingTiles,
  sql_files: written,
  statements: statements.length,
  seconds: Math.round((Date.now() - started) / 1000),
};
await writeFile(join(values.out, "counts.json"), `${JSON.stringify(counts, null, 2)}\n`);
console.log(JSON.stringify({ event: "urban_mask_wrote", ...counts }));

interface Point {
  id: string;
  lat: number;
  lon: number;
  candidate: boolean;
}

async function readPoints(path: string): Promise<Point[]> {
  const files = await pointFiles(path);
  const points: Point[] = [];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      const [id, latText, lonText, candText] = line.split(/\s+/);
      const latE4 = Number(latText);
      const lonE4 = Number(lonText);
      if (!id || !Number.isFinite(latE4) || !Number.isFinite(lonE4)) continue;
      points.push({ id, lat: latE4 / 10_000, lon: lonE4 / 10_000, candidate: candText === "1" });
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

async function readOsm(dir: string): Promise<OsmIndex> {
  const names = (await readdir(dir)).filter((name) => name.endsWith(".json")).sort();
  const places: OsmPlace[] = [];
  for (const name of names) {
    const body = JSON.parse(await readFile(join(dir, name), "utf8")) as unknown;
    places.push(...osmPlacesFromOverpass(body));
  }
  return buildOsmIndex(places);
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
