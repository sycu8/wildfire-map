import { mkdtempSync, writeFileSync } from "node:fs";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { buildBackfill } from "../src/backfill.ts";
import { SQL_MAX_STATEMENT_BYTES, WORLDCOVER_CROPLAND_CLASS } from "../src/config.ts";
import { utf8Size } from "../src/export/sql.ts";
import { sqliteD1 } from "../src/migrate/sqlite-d1.ts";
import { D1FireStore } from "../src/store/d1.ts";
import type { Detection } from "../src/types.ts";
import { landcoverApplyArgs } from "../src/worldcover/apply.ts";
import { sampleImageClasses } from "../src/worldcover/cog.ts";
import { labelIngestLandcover } from "../src/worldcover/ingest.ts";
import {
  sampleClassLookup,
  sampleClassRaster,
  summarizeLandcover,
  worldcoverCogName,
  worldcoverHttpUrl,
  worldcoverPixel,
  worldcoverS3Key,
} from "../src/worldcover/sample.ts";
import { annotateLandcover, landcoverClassUpdates, landcoverSqlFiles } from "../src/worldcover/sql.ts";
import { fixturePath, readFixture } from "./helpers.ts";

describe("WorldCover grid", () => {
  it("names the 3 degree tile and the 10 m pixel", () => {
    const pixel = worldcoverPixel(16, 108);
    expect(pixel.tile.id).toBe("N15E108");
    expect(pixel.tile.south).toBe(15);
    expect(pixel.tile.west).toBe(108);
    expect(pixel.col).toBe(0);
    expect(pixel.row).toBe(24_000);
    expect(worldcoverCogName("N15E108")).toBe("ESA_WorldCover_10m_2021_v200_N15E108_Map.tif");
    expect(worldcoverS3Key("N15E108")).toBe(
      "s3://esa-worldcover/v200/2021/map/ESA_WorldCover_10m_2021_v200_N15E108_Map.tif",
    );
  });

  it("samples a north-up raster and flags cropland", () => {
    const raster = {
      west: 108,
      north: 16.02,
      pixel_deg: 0.01,
      width: 2,
      height: 3,
      values: [10, 10, 10, 40, 20, 20],
    };
    expect(sampleClassRaster(16.015, 108.005, raster)).toBe(10);
    expect(sampleClassRaster(16.005, 108.015, raster)).toBe(40);
    expect(sampleClassRaster(15, 108, raster)).toBeNull();
    const summary = summarizeLandcover([10, 10, 40, null]);
    expect(summary.forest_fraction).toBeCloseTo(2 / 3);
    expect(summary.dominant_landcover).toBe(10);
    expect(summary.cropland_burn).toBe(0);
    expect(summarizeLandcover([40, 40, 10]).cropland_burn).toBe(1);
    expect(summarizeLandcover([40, 10]).dominant_landcover).toBe(10);
    expect(summarizeLandcover([null]).cropland_burn).toBeNull();
  });
});

describe("WorldCover fixture labels", () => {
  it("writes class, forest fraction, and the cropland flag from the sample grid", () => {
    const samples = JSON.parse(readFixture("fixtures/worldcover/samples.json")) as {
      samples: { lat: number; lon: number; class: number }[];
    };
    const names = [
      "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
      "fixtures/firms/modis_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
    ];
    const built = buildBackfill(
      names.map((name) => ({ name, text: readFixture(name) })),
      { ingestedAt: "2026-10-18T00:00:00.000Z" },
    );
    const annotation = annotateLandcover(built.detections, built.events, (lat, lon) =>
      sampleClassLookup(lat, lon, samples.samples),
    );
    expect(annotation.detections).toHaveLength(7);
    expect(annotation.detections.every((row) => row.landcover_class === 10 || row.landcover_class === 40)).toBe(true);
    const cropland = annotation.events.filter((event) => event.cropland_burn === 1);
    expect(cropland.length).toBeGreaterThan(0);
    expect(cropland.every((event) => event.dominant_landcover === WORLDCOVER_CROPLAND_CLASS)).toBe(true);
    const forest = annotation.events.find((event) => event.forest_fraction === 1);
    expect(forest?.cropland_burn).toBe(0);
    expect(forest?.dominant_landcover).toBe(10);

    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0002_landcover.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0003_province.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0010_public_daily_stats.sql"), "utf8"));
    const order = built.files.find((file) => file.relativePath === "sql/order.txt");
    const paths = order!.contents
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.endsWith(".sql"));
    for (const path of paths) db.exec(built.files.find((file) => file.relativePath === path)!.contents);
    for (const file of landcoverSqlFiles(annotation)) {
      if (file.relativePath.endsWith(".sql")) db.exec(file.contents);
    }
    const labeled = db.prepare("SELECT COUNT(*) AS n FROM detections WHERE landcover_class IS NOT NULL").get() as { n: number };
    const flagged = db.prepare("SELECT COUNT(*) AS n FROM fire_events WHERE cropland_burn = 1").get() as { n: number };
    const province = db.prepare("SELECT COUNT(*) AS n FROM fire_events WHERE province IS NOT NULL").get() as { n: number };
    expect(labeled.n).toBe(7);
    expect(flagged.n).toBe(cropland.length);
    expect(province.n).toBe(0);
  });
});

describe("landcover id updates", () => {
  it("sets one class per statement and stays under the D1 byte cap", () => {
    const rows = [
      { id: "det_a", landcover_class: 95 },
      { id: "det_b", landcover_class: 10 },
      { id: "det_c", landcover_class: 10 },
      { id: "det_skip", landcover_class: 0 },
    ];
    const sql = landcoverClassUpdates(rows);
    expect(sql).toHaveLength(2);
    expect(sql[0]).toBe("UPDATE detections SET landcover_class = 10 WHERE id IN ('det_b', 'det_c');");
    expect(sql[1]).toBe("UPDATE detections SET landcover_class = 95 WHERE id IN ('det_a');");
    const many = Array.from({ length: 4_000 }, (_, index) => ({
      id: `det_${String(index).padStart(8, "0")}_xxxxxxxx`,
      landcover_class: 10,
    }));
    const packed = landcoverClassUpdates(many);
    expect(packed.length).toBeGreaterThan(1);
    expect(packed.every((statement) => utf8Size(statement) <= SQL_MAX_STATEMENT_BYTES)).toBe(true);
    expect(packed.every((statement) => statement.startsWith("UPDATE detections SET landcover_class = 10 WHERE id IN ("))).toBe(true);
    const ids = packed.join("\n").match(/det_\d+_xxxxxxxx/g) ?? [];
    expect(new Set(ids).size).toBe(4_000);
  });

  it("samples a windowed class image", async () => {
    const width = 4;
    const values = [10, 10, 40, 95, 0, 20, 30, 50, 80, 90, 100, 60, 70, 10, 95, 40];
    const image = {
      getOrigin: () => [108, 16],
      getResolution: () => [0.25, -0.25],
      getWidth: () => width,
      getHeight: () => 4,
      readRasters: async ({ window }: { window: [number, number, number, number] }) => {
        const [col0, row0, col1, row1] = window;
        const band: number[] = [];
        for (let row = row0; row < row1; row++) {
          for (let col = col0; col < col1; col++) band.push(values[row * width + col] ?? 0);
        }
        return [band];
      },
    };
    const classes = await sampleImageClasses(image, [
      { lat: 15.9, lon: 108.1 },
      { lat: 15.9, lon: 108.8 },
      { lat: 15.6, lon: 108.1 },
    ], 2);
    expect(classes.get("159000:1081000")).toBe(10);
    expect(classes.get("159000:1088000")).toBe(95);
    expect(classes.get("156000:1081000")).toBeNull();
    expect(worldcoverHttpUrl("N15E108")).toBe(
      "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N15E108_Map.tif",
    );
  });

  it("leaves landcover unset when the tile read fails", async () => {
    const row = detection();
    const result = await labelIngestLandcover([row], async () => {
      throw new Error("worldcover down");
    });
    expect(result).toEqual({ labeled: 0, missed: 1 });
    expect(row.landcover_class).toBeUndefined();
  });

  it("stores the sampled class on insert", async () => {
    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0002_landcover.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0003_province.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8"));
    const store = new D1FireStore(sqliteD1(db));
    const forest = detection({ id: "det_forest", lat: 16.2, lon: 105.2, landcover_class: 10 });
    const field = detection({ id: "det_field", lat: 16.08, lon: 108.23, landcover_class: 40 });
    await store.upsertDetections([forest, field], "2026-10-18T00:00:00.000Z");
    const rows = db.prepare("SELECT id, landcover_class, filter_reason FROM detections ORDER BY id").all() as {
      id: string;
      landcover_class: number;
      filter_reason: string | null;
    }[];
    expect(rows).toEqual([
      { id: "det_field", landcover_class: 40, filter_reason: "cropland" },
      { id: "det_forest", landcover_class: 10, filter_reason: null },
    ]);
  });

  it("lists remote apply commands in file order", () => {
    const dir = mkdtempSync(join(tmpdir(), "landcover-"));
    writeFileSync(join(dir, "landcover_0002.sql"), "SELECT 1;\n");
    writeFileSync(join(dir, "landcover_0001.sql"), "SELECT 1;\n");
    writeFileSync(join(dir, "counts.json"), "{}\n");
    expect(landcoverApplyArgs(dir)).toEqual([
      ["d1", "execute", "vn_wildfire", "--remote", `--file=${join(dir, "landcover_0001.sql")}`],
      ["d1", "execute", "vn_wildfire", "--remote", `--file=${join(dir, "landcover_0002.sql")}`],
    ]);
  });
});

function detection(partial: Partial<Detection> = {}): Detection {
  return {
    id: "det_test",
    satellite: "N",
    instrument: "VIIRS",
    acq_datetime_utc: "2024-04-02T00:00:00Z",
    lat: 16.07,
    lon: 108.22,
    frp: 4,
    confidence: "n",
    brightness: null,
    daynight: "D",
    source: "VIIRS_SNPP_SP",
    type: 0,
    scan: null,
    track: null,
    version: null,
    brightness_2: null,
    province: "48",
    ...partial,
  };
}
