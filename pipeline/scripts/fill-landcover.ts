/**
 * Label every detection in a points file from local ESA WorldCover 2021 v200 COGs.
 *
 * The points file is whitespace-separated: `id lat_e4 lon_e4 candidate`.
 * `candidate` is 1 when filter_reason is null and province is set. This script
 * does not connect to remote D1 and does not apply the SQL.
 *
 *   npm run landcover:fill -- --points /tmp/landcover/points --tiles data/worldcover --out sql/landcover-fill
 *
 * Tech Assistant applies the files with `npm run landcover:apply -- --apply`.
 */
import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { SQL_MAX_FILE_BYTES } from "../src/config.ts";
import { packSqlFiles } from "../src/export/sql.ts";
import { sampleImageClasses, type ClassImage } from "../src/worldcover/cog.ts";
import { worldcoverCogName, worldcoverHttpUrl, worldcoverPixel } from "../src/worldcover/sample.ts";
import { landcoverClassUpdates } from "../src/worldcover/sql.ts";

const { values } = parseArgs({
  options: {
    points: { type: "string" },
    tiles: { type: "string", default: "data/worldcover" },
    out: { type: "string", default: "sql/landcover-fill" },
    download: { type: "boolean", default: false },
  },
});

if (!values.points) {
  console.error("usage: npm run landcover:fill -- --points <file-or-dir> [--tiles data/worldcover] [--out sql/landcover-fill] [--download]");
  process.exit(1);
}

const started = Date.now();
const points = await readPoints(values.points);
const byTile = new Map<string, Point[]>();
for (const point of points) {
  const tile = worldcoverPixel(point.lat, point.lon).tile.id;
  const list = byTile.get(tile);
  if (list) list.push(point);
  else byTile.set(tile, [point]);
}

await mkdir(values.tiles, { recursive: true });
const geotiff = (await import("geotiff")) as {
  fromFile: (path: string) => Promise<{ getImage: () => Promise<ClassImage> }>;
};

const labeled: { id: string; landcover_class: number }[] = [];
const byClass: Record<string, number> = {};
const publicByClass: Record<string, number> = {};
const missingTiles: string[] = [];
let unsampled = 0;

for (const [tile, tilePoints] of [...byTile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const filename = worldcoverCogName(tile);
  const path = join(values.tiles, filename);
  if (!(await exists(path))) {
    if (values.download) {
      const response = await fetch(worldcoverHttpUrl(tile), { headers: { "user-agent": "vn-wildfire-pipeline" } });
      if (!response.ok) {
        missingTiles.push(tile);
        unsampled += tilePoints.length;
        console.log(JSON.stringify({ event: "worldcover_download_failed", tile, status: response.status, points: tilePoints.length }));
        continue;
      }
      await writeFile(path, Buffer.from(await response.arrayBuffer()));
      console.log(JSON.stringify({ event: "worldcover_downloaded", tile }));
    } else {
      missingTiles.push(tile);
      unsampled += tilePoints.length;
      console.log(JSON.stringify({ event: "worldcover_tile_missing", tile, points: tilePoints.length }));
      continue;
    }
  }
  const image = await (await geotiff.fromFile(path)).getImage();
  const classes = await sampleImageClasses(image, tilePoints);
  let tileLabeled = 0;
  for (const point of tilePoints) {
    const value = classes.get(`${point.latE4}:${point.lonE4}`);
    if (value == null) {
      unsampled++;
      continue;
    }
    labeled.push({ id: point.id, landcover_class: value });
    const key = String(value);
    byClass[key] = (byClass[key] ?? 0) + 1;
    if (point.candidate) publicByClass[key] = (publicByClass[key] ?? 0) + 1;
    tileLabeled++;
  }
  console.log(JSON.stringify({ event: "worldcover_tile_sampled", tile, points: tilePoints.length, labeled: tileLabeled }));
}

const statements = landcoverClassUpdates(labeled);
const banner =
  "-- ESA WorldCover 2021 v200 class for existing detections.\n" +
  "-- Idempotent: UPDATE detections SET landcover_class = <class> WHERE id IN (...).\n" +
  "-- Safe to re-run. Does not change filter_reason, province, or daily stats.\n" +
  "-- Apply with: npm run landcover:apply -- --apply\n" +
  "--   npx wrangler d1 execute vn_wildfire --remote --file=<path>";
const files = packSqlFiles("sql/landcover-fill/landcover", statements, banner, 10_000);
await mkdir(values.out, { recursive: true });
const written: string[] = [];
for (const file of files) {
  const name = file.relativePath.split("/").pop() ?? file.relativePath;
  const path = join(values.out, name);
  if (Buffer.byteLength(file.contents) > SQL_MAX_FILE_BYTES) {
    throw new Error(`${name} exceeds ${SQL_MAX_FILE_BYTES} bytes`);
  }
  await writeFile(path, file.contents);
  written.push(name);
}
const counts = {
  detections: points.length,
  labeled: labeled.length,
  unsampled,
  by_class: byClass,
  class_10: byClass["10"] ?? 0,
  class_95: byClass["95"] ?? 0,
  public_candidates: points.filter((point) => point.candidate).length,
  public_by_class: publicByClass,
  public_class_10: publicByClass["10"] ?? 0,
  public_class_95: publicByClass["95"] ?? 0,
  public_forest: (publicByClass["10"] ?? 0) + (publicByClass["95"] ?? 0),
  tiles: [...byTile.keys()].sort(),
  missing_tiles: missingTiles,
  sql_files: written,
  statements: statements.length,
  seconds: Math.round((Date.now() - started) / 1000),
};
await writeFile(join(values.out, "counts.json"), `${JSON.stringify(counts, null, 2)}\n`);
console.log(JSON.stringify({ event: "landcover_fill_wrote", ...counts }));

interface Point {
  id: string;
  latE4: number;
  lonE4: number;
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
      points.push({
        id,
        latE4,
        lonE4,
        lat: latE4 / 10_000,
        lon: lonE4 / 10_000,
        candidate: candText === "1",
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

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
