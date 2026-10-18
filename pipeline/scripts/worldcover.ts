import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { buildBackfill } from "../src/backfill.ts";
import { latE4, lonE4 } from "../src/ids.ts";
import type { ClassSample } from "../src/worldcover/sample.ts";
import { sampleClassLookup, worldcoverCogName, worldcoverPixel, worldcoverS3Key } from "../src/worldcover/sample.ts";
import { annotateLandcover, landcoverSqlFiles } from "../src/worldcover/sql.ts";

/**
 * Offline WorldCover sampler. Reads the same FIRMS CSVs as the backfill,
 * samples ESA WorldCover 2021 v200, and writes SQL updates for
 * `wrangler d1 execute --file`. It does not download COGs and does not
 * call the network.
 *
 * Put tiles in --tiles, named ESA_WorldCover_10m_2021_v200_{TILE}_Map.tif,
 * copied from s3://esa-worldcover/v200/2021/map/ . Or pass --samples, a JSON
 * file `{ "samples": [{ "lat", "lon", "class" }] }`.
 */
const { values } = parseArgs({
  options: {
    input: { type: "string", default: "data/firms" },
    out: { type: "string", default: "out" },
    tiles: { type: "string", default: "data/worldcover" },
    samples: { type: "string" },
    "include-noaa": { type: "boolean", default: true },
  },
});

const names = (await readdir(values.input).catch(() => [] as string[])).filter((name) => name.toLowerCase().endsWith(".csv"));
if (names.length === 0) {
  console.error(
    JSON.stringify({
      level: "error",
      event: "worldcover_no_input",
      input: values.input,
      hint: "Point --input at the FIRMS country CSVs used for the backfill.",
    }),
  );
  process.exitCode = 1;
} else {
  const inputs = await Promise.all(
    names.map(async (name) => ({ name, text: await readFile(join(values.input, name), "utf8") })),
  );
  const built = buildBackfill(inputs, { includeNoaa: values["include-noaa"] });
  const sample = values.samples
    ? lookupSampler(JSON.parse(await readFile(values.samples, "utf8")) as { samples?: ClassSample[] })
    : await cogSampler(values.tiles, built.detections);

  if (!sample) {
    console.warn(
      JSON.stringify({
        level: "warn",
        event: "worldcover_skipped",
        reason: "no_tiles",
        tiles: values.tiles,
        hint: `Copy ESA WorldCover COGs into that directory. Example key: ${worldcoverS3Key("N15E108")}`,
      }),
    );
  } else {
    const annotation = annotateLandcover(built.detections, built.events, sample);
    const files = landcoverSqlFiles(annotation);
    for (const file of files) {
      const path = join(values.out, file.relativePath);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.contents);
    }
    console.log(
      JSON.stringify({
        level: "info",
        event: "worldcover_wrote",
        out: values.out,
        labeled_detections: annotation.detections.length,
        labeled_events: annotation.events.length,
        cropland_events: annotation.events.filter((event) => event.cropland_burn === 1).length,
      }),
    );
  }
}

function lookupSampler(body: { samples?: ClassSample[] }): (lat: number, lon: number) => number | null {
  const samples = body.samples ?? [];
  return (lat, lon) => sampleClassLookup(lat, lon, samples);
}

async function cogSampler(
  tilesDir: string,
  detections: readonly { lat: number; lon: number }[],
): Promise<((lat: number, lon: number) => number | null) | null> {
  const names = new Set((await readdir(tilesDir).catch(() => [] as string[])).filter((name) => name.endsWith(".tif")));
  if (names.size === 0) return null;
  const geotiff = (await import("geotiff")) as {
    fromFile: (path: string) => Promise<{
      getImage: () => Promise<{
        getOrigin: () => number[];
        getResolution: () => number[];
        getWidth: () => number;
        getHeight: () => number;
        readRasters: (args: { window: [number, number, number, number] }) => Promise<ArrayLike<number>[]>;
      }>;
    }>;
  };
  const images = new Map<string, Awaited<ReturnType<Awaited<ReturnType<typeof geotiff.fromFile>>["getImage"]>>>();
  const classes = new Map<string, number>();
  for (const detection of detections) {
    const pixel = worldcoverPixel(detection.lat, detection.lon);
    const filename = worldcoverCogName(pixel.tile.id);
    if (!names.has(filename)) continue;
    let image = images.get(filename);
    if (!image) {
      const tiff = await geotiff.fromFile(join(tilesDir, filename));
      image = await tiff.getImage();
      images.set(filename, image);
    }
    const origin = image.getOrigin();
    const resolution = image.getResolution();
    const originWest = origin[0] ?? pixel.tile.west;
    const originNorth = origin[1] ?? pixel.tile.north;
    const pixelX = Math.abs(resolution[0] ?? 1 / 12_000);
    const pixelY = Math.abs(resolution[1] ?? 1 / 12_000);
    const col = Math.floor((detection.lon - originWest) / pixelX);
    const row = Math.floor((originNorth - detection.lat) / pixelY);
    if (col < 0 || row < 0 || col >= image.getWidth() || row >= image.getHeight()) continue;
    const rasters = await image.readRasters({ window: [col, row, col + 1, row + 1] });
    const value = Number(rasters[0]?.[0]);
    if (!Number.isFinite(value) || value === 0) continue;
    classes.set(`${latE4(detection.lat)}:${lonE4(detection.lon)}`, value);
  }
  return (lat, lon) => classes.get(`${latE4(lat)}:${lonE4(lon)}`) ?? null;
}
