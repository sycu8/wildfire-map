import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { BOUNDARY_SHARE_ALIKE, PROVINCE_BOUNDARY_SOURCE, provinceIndexFromGeoJson, provincesWithFires } from "../src/admin/provinces.ts";
import { buildBackfill, snapshotAsOf } from "../src/backfill.ts";
import { r2Keys } from "../src/export/keys.ts";
import { latE4, lonE4 } from "../src/ids.ts";
import type { Detection } from "../src/types.ts";
import { worldcoverCogName, worldcoverPixel, worldcoverS3Key } from "../src/worldcover/sample.ts";

/**
 * Provinces with at least one non-cropland fire (WorldCover class not 40).
 * Writes provinces_with_fires.json and the filtered boundary GeoJSON.
 * Pass --download-worldcover to fetch the ESA WorldCover COGs that cover
 * the detections into --tiles (gitignored). Tests do not run this script.
 */

const { values } = parseArgs({
  options: {
    input: { type: "string", default: "data/firms" },
    boundaries: { type: "string", default: "boundaries/vietnam_provinces_34.geojson" },
    out: { type: "string", default: "out" },
    tiles: { type: "string", default: "data/worldcover" },
    "download-worldcover": { type: "boolean", default: false },
    "include-noaa": { type: "boolean", default: true },
  },
});

const names = (await readdir(values.input).catch(() => [] as string[])).filter((name) => name.toLowerCase().endsWith(".csv"));
if (names.length === 0) {
  console.error(JSON.stringify({ level: "error", event: "provinces_no_input", input: values.input }));
  process.exitCode = 1;
} else {
  const boundaries = JSON.parse(await readFile(values.boundaries, "utf8")) as {
    type: string;
    features: { properties: Record<string, unknown> }[];
  };
  const index = provinceIndexFromGeoJson(boundaries);
  const inputs = await Promise.all(
    names.map(async (name) => ({ name, text: await readFile(join(values.input, name), "utf8") })),
  );
  const built = buildBackfill(inputs, {
    includeNoaa: values["include-noaa"],
    provinces: index,
    outputs: "none",
  });
  const classes = await sampleClasses(built.detections, values.tiles, values["download-worldcover"]);
  for (const detection of built.detections) {
    detection.landcover_class = classes.get(`${latE4(detection.lat)}:${lonE4(detection.lon)}`) ?? null;
  }
  const labeled = built.detections.filter((detection) => detection.landcover_class != null).length;
  if (labeled === 0) {
    console.error(
      JSON.stringify({
        level: "error",
        event: "provinces_no_landcover",
        hint: "Pass --download-worldcover or put ESA WorldCover COGs in --tiles. Counts require class not 40.",
        tiles: values.tiles,
        example: worldcoverS3Key("N15E108"),
      }),
    );
    process.exitCode = 1;
  } else {
    const counts = provincesWithFires(index, built.detections, built.events);
    const qualifying = new Map(counts.map((row) => [row.code, row]));
    const filtered = {
      type: "FeatureCollection",
      vn_wildfire: {
        ...PROVINCE_BOUNDARY_SOURCE,
        share_alike: BOUNDARY_SHARE_ALIKE,
        derivative_database: true,
        produced_work:
          "A rendered map is a Produced Work under ODbL. This file is the Derivative Database and is offered at the public_fires_url.",
        as_of: snapshotAsOf(built.detections.map((detection) => detection.acq_datetime_utc)),
        counts: "snapshot",
        counts_note:
          "detection_count and event_count are a snapshot of the CSVs in --input. as_of is the newest acquisition date in those files, not the time this script ran. They are not a live query of D1.",
      },
      features: boundaries.features
        .filter((feature) => qualifying.has(String(feature.properties.code)))
        .map((feature) => {
          const row = qualifying.get(String(feature.properties.code));
          return {
            ...feature,
            properties: {
              ...feature.properties,
              detection_count: row?.detection_count ?? 0,
              event_count: row?.event_count ?? 0,
            },
          };
        }),
    };
    let west = Infinity;
    let south = Infinity;
    let east = -Infinity;
    let north = -Infinity;
    const years = new Set<number>();
    for (const detection of built.detections) {
      if (detection.lon < west) west = detection.lon;
      if (detection.lon > east) east = detection.lon;
      if (detection.lat < south) south = detection.lat;
      if (detection.lat > north) north = detection.lat;
      years.add(Number(detection.acq_datetime_utc.slice(0, 4)));
    }
    const report = {
      qualifying_count: counts.length,
      province_total: index.provinces.length,
      rule: "A province qualifies when at least one detection has a WorldCover class other than 40 (cropland). Unlabeled detections do not qualify.",
      coverage: {
        files: built.summary.files,
        skipped_files: built.summary.skippedFiles,
        detections: built.summary.detections,
        events: built.summary.events,
        labeled_detections: labeled,
        unlabeled_detections: built.summary.detections - labeled,
        years: [...years].sort(),
        bbox: { west, south, east, north },
        landcover: "ESA WorldCover 2021 v200, 10 m, class sampled from the AWS COG for each kept detection",
        sensors_note:
          "Counts use the CSVs in --input after the vegetation filter (FIRMS type 0, or a missing type). Public country files are VIIRS S-NPP and MODIS. NOAA-20 and NOAA-21 are included only when those CSVs are in the input directory.",
        archipelagos:
          "Hoàng Sa and Trường Sa are in the boundary polygons (Đà Nẵng code 48, Khánh Hòa code 56). FIRMS Vietnam country CSVs in this run do not extend east of the bbox above, so detections on those islets are not in the count.",
      },
      provinces: counts,
    };
    await mkdir(values.out, { recursive: true });
    const jsonPath = join(values.out, "provinces_with_fires.json");
    const geoPath = join(values.out, "provinces_with_fires.geojson");
    await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
    await writeFile(geoPath, `${JSON.stringify(filtered)}\n`);
    const r2Dir = join(values.out, "r2");
    await mkdir(join(r2Dir, dirname(r2Keys.provinces())), { recursive: true });
    await mkdir(join(r2Dir, dirname(r2Keys.provinceFireCounts())), { recursive: true });
    await writeFile(join(r2Dir, r2Keys.provinces()), `${JSON.stringify(filtered)}\n`);
    await writeFile(join(r2Dir, r2Keys.provinceFireCounts()), `${JSON.stringify(report, null, 2)}\n`);
    console.log(
      JSON.stringify({
        level: "info",
        event: "provinces_with_fires_wrote",
        qualifying_count: counts.length,
        province_total: index.provinces.length,
        labeled_detections: labeled,
        unlabeled_detections: built.summary.detections - labeled,
        json: jsonPath,
        geojson: geoPath,
        r2_geojson: r2Keys.provinces(),
        r2_json: r2Keys.provinceFireCounts(),
      }),
    );
  }
}

async function sampleClasses(
  detections: readonly Detection[],
  tilesDir: string,
  download: boolean,
): Promise<Map<string, number | null>> {
  const needed = new Map<string, { lat: number; lon: number }[]>();
  for (const detection of detections) {
    const tile = worldcoverPixel(detection.lat, detection.lon).tile.id;
    const list = needed.get(tile);
    if (list) list.push(detection);
    else needed.set(tile, [detection]);
  }
  await mkdir(tilesDir, { recursive: true });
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
  const classes = new Map<string, number | null>();
  const windowPx = 1024;
  for (const [tile, points] of needed) {
    const filename = worldcoverCogName(tile);
    const path = join(tilesDir, filename);
    let tileReady = true;
    try {
      await access(path);
    } catch {
      tileReady = false;
    }
    if (!tileReady) {
      if (!download) {
        for (const point of points) classes.set(`${latE4(point.lat)}:${lonE4(point.lon)}`, null);
        console.log(JSON.stringify({ level: "warn", event: "worldcover_tile_missing", tile, points: points.length }));
        continue;
      }
      const url = `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/${filename}`;
      const response = await fetch(url, { headers: { "user-agent": "vn-wildfire-pipeline" } });
      if (!response.ok) {
        console.log(JSON.stringify({ level: "warn", event: "worldcover_download_failed", tile, status: response.status }));
        for (const point of points) classes.set(`${latE4(point.lat)}:${lonE4(point.lon)}`, null);
        continue;
      }
      await writeFile(path, Buffer.from(await response.arrayBuffer()));
      console.log(JSON.stringify({ level: "info", event: "worldcover_downloaded", tile }));
    }
    const image = await (await geotiff.fromFile(path)).getImage();
    const origin = image.getOrigin();
    const resolution = image.getResolution();
    const originWest = origin[0] ?? 0;
    const originNorth = origin[1] ?? 0;
    const pixelX = Math.abs(resolution[0] ?? 1 / 12_000);
    const pixelY = Math.abs(resolution[1] ?? 1 / 12_000);
    const width = image.getWidth();
    const height = image.getHeight();
    const groups = new Map<string, { col0: number; row0: number; points: { lat: number; lon: number; col: number; row: number }[] }>();
    for (const point of points) {
      const col = Math.floor((point.lon - originWest) / pixelX);
      const row = Math.floor((originNorth - point.lat) / pixelY);
      if (col < 0 || row < 0 || col >= width || row >= height) {
        classes.set(`${latE4(point.lat)}:${lonE4(point.lon)}`, null);
        continue;
      }
      const col0 = Math.floor(col / windowPx) * windowPx;
      const row0 = Math.floor(row / windowPx) * windowPx;
      const key = `${col0}:${row0}`;
      const group = groups.get(key);
      const located = { lat: point.lat, lon: point.lon, col, row };
      if (group) group.points.push(located);
      else groups.set(key, { col0, row0, points: [located] });
    }
    let windowsRead = 0;
    for (const group of groups.values()) {
      const col1 = Math.min(width, group.col0 + windowPx);
      const row1 = Math.min(height, group.row0 + windowPx);
      const rasters = await image.readRasters({ window: [group.col0, group.row0, col1, row1] });
      const raster = rasters[0];
      const span = col1 - group.col0;
      windowsRead++;
      for (const point of group.points) {
        const offset = (point.row - group.row0) * span + (point.col - group.col0);
        const value = Number(raster?.[offset]);
        const key = `${latE4(point.lat)}:${lonE4(point.lon)}`;
        if (!Number.isFinite(value) || value === 0) classes.set(key, null);
        else classes.set(key, value);
      }
    }
    console.log(JSON.stringify({ level: "info", event: "worldcover_tile_sampled", tile, points: points.length, windows: windowsRead }));
  }
  return classes;
}
