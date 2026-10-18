import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { buildBackfill } from "../src/backfill.ts";
import { WORLDCOVER_CROPLAND_CLASS } from "../src/config.ts";
import {
  sampleClassLookup,
  sampleClassRaster,
  summarizeLandcover,
  worldcoverCogName,
  worldcoverPixel,
  worldcoverS3Key,
} from "../src/worldcover/sample.ts";
import { annotateLandcover, landcoverSqlFiles } from "../src/worldcover/sql.ts";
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
    db.exec(readFileSync(fixturePath("migrations/0008_filter_reason.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0009_public_daily_stats.sql"), "utf8"));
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
