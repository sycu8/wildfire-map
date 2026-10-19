import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { provinceIndexFromGeoJson } from "../src/admin/provinces.ts";
import { buildBackfill, snapshotAsOf } from "../src/backfill.ts";
import { REMOTE_BACKFILL_INGESTED_AT } from "../src/backfill/remote.ts";
import { streamBackfill } from "../src/backfill/stream.ts";
import { SQL_MAX_FILE_BYTES } from "../src/config.ts";
import { detectionTiles } from "../src/export/tiles.ts";
import { fixturePath, readFixture } from "./helpers.ts";

const NAMES = [
  "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
  "fixtures/firms/modis_2024_Vietnam.csv",
  "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
  "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
];

function applySql(db: DatabaseSync, files: { path: string; contents: string }[]): void {
  for (const name of ["0001_init.sql", "0003_province.sql", "0009_filter_reason.sql", "0010_public_daily_stats.sql"]) {
    db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
  }
  for (const file of files) db.exec(file.contents);
}

function ids(db: DatabaseSync, sql: string): string[] {
  return db
    .prepare(sql)
    .all()
    .map((row) => String(row.id));
}

describe("streamed backfill", () => {
  it("stamps as_of from the newest acquisition day", () => {
    expect(snapshotAsOf(["2024-03-01T12:00:00Z", "2025-12-31T23:50:00Z", "2021-01-02T00:00:00Z"])).toBe(
      "2025-12-31T00:00:00.000Z",
    );
  });

  it("matches an in-memory backfill and keeps each SQL chunk bounded", () => {
    const outDir = mkdtempSync(join(tmpdir(), "vn-stream-"));
    try {
      const streamed = streamBackfill({
        files: NAMES.map((name) => ({ name, path: fixturePath(name) })),
        outDir,
        ingestedAt: REMOTE_BACKFILL_INGESTED_AT,
        includeNoaa: true,
        statementsPerFile: 1,
      });
      const built = buildBackfill(
        NAMES.map((name) => ({ name, text: readFixture(name) })),
        { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, includeNoaa: true },
      );
      expect(streamed.summary.detections).toBe(built.summary.detections);
      expect(streamed.summary.events).toBe(built.summary.events);
      expect(streamed.chunks.length).toBeGreaterThan(1);
      expect(streamed.peakRssBytes).toBeGreaterThan(0);
      const eventIdByDetection = new Map<string, string>();
      for (const event of built.events) {
        for (const id of event.detection_ids) eventIdByDetection.set(id, event.id);
      }
      const expectedTiles = detectionTiles(2024, built.detections, eventIdByDetection);
      expect(streamed.tiles).toBe(expectedTiles.length);
      expect(expectedTiles.length).toBeGreaterThan(0);
      const sample = expectedTiles[0]!;
      expect(JSON.parse(readFileSync(join(outDir, "r2", sample.key), "utf8"))).toEqual(sample.body);

      const streamDb = new DatabaseSync(":memory:");
      const memoryDb = new DatabaseSync(":memory:");
      applySql(
        streamDb,
        streamed.chunks.map((chunk) => ({ path: chunk.path, contents: readFileSync(join(outDir, chunk.path), "utf8") })),
      );
      const order = built.files.find((file) => file.relativePath === "sql/order.txt")!.contents;
      const builtFiles = order
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.endsWith(".sql"))
        .map((path) => ({ path, contents: built.files.find((file) => file.relativePath === path)!.contents }));
      applySql(memoryDb, builtFiles);
      expect(ids(streamDb, "SELECT id FROM detections ORDER BY id")).toEqual(ids(memoryDb, "SELECT id FROM detections ORDER BY id"));
      expect(ids(streamDb, "SELECT id FROM fire_events ORDER BY id")).toEqual(ids(memoryDb, "SELECT id FROM fire_events ORDER BY id"));
      for (const chunk of streamed.chunks) {
        const text = readFileSync(join(outDir, chunk.path), "utf8");
        expect(text.length).toBeLessThanOrEqual(SQL_MAX_FILE_BYTES);
      }
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("does not keep a growing SQL buffer while a long CSV is parsed", () => {
    const outDir = mkdtempSync(join(tmpdir(), "vn-stream-long-"));
    const csv = join(outDir, "viirs-snpp_2024_Vietnam.csv");
    const lines = ["latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight,type"];
    for (let i = 0; i < 500; i++) {
      const lat = (10 + (i % 50) * 0.05).toFixed(4);
      const lon = (105 + Math.floor(i / 50) * 0.05).toFixed(4);
      lines.push(`${lat},${lon},300,0.4,0.4,2024-06-01,0${i % 10}00,N,VIIRS,n,2.0,290,${i},D,0`);
    }
    writeFileSync(csv, lines.join("\n"));
    try {
      const streamed = streamBackfill({
        files: [{ name: "viirs-snpp_2024_Vietnam.csv", path: csv }],
        outDir,
        ingestedAt: REMOTE_BACKFILL_INGESTED_AT,
        includeNoaa: false,
        statementsPerFile: 1,
        rowsPerStatement: 40,
      });
      expect(streamed.summary.detections).toBe(500);
      const detectionChunks = streamed.chunks.filter((chunk) => chunk.path.startsWith("sql/detections_"));
      expect(detectionChunks.length).toBeGreaterThan(1);
      expect(streamed.peakRssBytes).toBeLessThan(512 * 1024 * 1024);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("clusters one year at a time and keeps a fire that crosses 1 January", () => {
    const header = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight,type";
    const row = (lat: number, lon: number, date: string, time: string) =>
      `${lat.toFixed(4)},${lon.toFixed(4)},300,0.4,0.4,${date},${time},N,VIIRS,n,2.0,290,4,D,0`;
    const lines = [header];
    for (let i = 0; i < 40; i++) lines.push(row(10 + i * 0.2, 105, "2024-06-15", "1200"));
    for (let i = 0; i < 40; i++) lines.push(row(10 + i * 0.2, 107, "2025-06-15", "1200"));
    // One fire every 24 h from 20 Dec through 1 Jan. The 36 h window does not
    // cover the whole chain, so the next year has to keep the earlier members.
    for (let day = 20; day <= 31; day++) lines.push(row(21, 105, `2024-12-${String(day).padStart(2, "0")}`, "1200"));
    lines.push(row(21, 105, "2025-01-01", "0400"));
    const csv = lines.join("\n");
    const outDir = mkdtempSync(join(tmpdir(), "vn-stream-years-"));
    const path = join(outDir, "viirs-snpp_2024_Vietnam.csv");
    writeFileSync(path, csv);
    try {
      const streamed = streamBackfill({
        files: [{ name: "viirs-snpp_2024_Vietnam.csv", path }],
        outDir,
        ingestedAt: REMOTE_BACKFILL_INGESTED_AT,
        includeNoaa: false,
      });
      const built = buildBackfill([{ name: "viirs-snpp_2024_Vietnam.csv", text: csv }], {
        ingestedAt: REMOTE_BACKFILL_INGESTED_AT,
        includeNoaa: false,
      });
      expect(streamed.summary.detections).toBe(93);
      expect(streamed.summary.events).toBe(built.summary.events);
      expect(streamed.peakLoadedDetections).toBeLessThan(streamed.summary.detections);
      expect(streamed.peakLoadedDetections).toBeLessThanOrEqual(53);
      const streamDb = new DatabaseSync(":memory:");
      const memoryDb = new DatabaseSync(":memory:");
      applySql(
        streamDb,
        streamed.chunks.map((chunk) => ({ path: chunk.path, contents: readFileSync(join(outDir, chunk.path), "utf8") })),
      );
      const order = built.files.find((file) => file.relativePath === "sql/order.txt")!.contents;
      const builtFiles = order
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.endsWith(".sql"))
        .map((sqlPath) => ({ path: sqlPath, contents: built.files.find((file) => file.relativePath === sqlPath)!.contents }));
      applySql(memoryDb, builtFiles);
      const membership = "SELECT event_id, detection_id FROM event_detections ORDER BY detection_id";
      expect(streamDb.prepare(membership).all()).toEqual(memoryDb.prepare(membership).all());
      const crossing = streamDb
        .prepare(
          `SELECT COUNT(*) AS n FROM event_detections
           WHERE event_id = (
             SELECT event_detections.event_id FROM event_detections
             JOIN detections ON detections.id = event_detections.detection_id
             WHERE detections.acq_datetime_utc = '2025-01-01T04:00:00Z'
           )`,
        )
        .get() as { n: number };
      expect(crossing.n).toBe(13);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("clips an area-search fallback to Vietnam and leaves a country CSV unclipped", () => {
    const header = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight,type";
    const row = (lat: number, lon: number, date: string) =>
      `${lat.toFixed(4)},${lon.toFixed(4)},300,0.4,0.4,${date},1200,N,VIIRS,n,2.0,290,4,D,0`;
    const provinces = provinceIndexFromGeoJson(JSON.parse(readFixture("boundaries/vietnam_provinces_34.geojson")));
    const area = [
      header,
      row(21.028, 105.854, "2026-06-01"),
      row(16.8352, 112.3086, "2026-06-01"),
      row(17.97, 102.63, "2026-06-01"),
      row(10, 113, "2026-06-01"),
    ].join("\n");
    const country = [header, row(17.97, 102.63, "2024-06-01")].join("\n");
    const outDir = mkdtempSync(join(tmpdir(), "vn-stream-clip-"));
    const areaPath = join(outDir, "viirs-snpp_2026_Vietnam.csv");
    const countryPath = join(outDir, "viirs-snpp_2024_Vietnam.csv");
    writeFileSync(areaPath, area);
    writeFileSync(countryPath, country);
    try {
      const clipped = streamBackfill({
        files: [{ name: "viirs-snpp_2026_Vietnam.csv", path: areaPath }],
        outDir,
        ingestedAt: REMOTE_BACKFILL_INGESTED_AT,
        includeNoaa: false,
        provinces,
      });
      expect(clipped.summary.files[0]).toMatchObject({ kept: 2, droppedOutsideVietnam: 2 });
      const stored = new DatabaseSync(":memory:");
      stored.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
      stored.exec(readFileSync(fixturePath("migrations/0003_province.sql"), "utf8"));
      stored.exec(readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8"));
      stored.exec(readFileSync(join(outDir, "sql/detections_0001.sql"), "utf8"));
      expect(stored.prepare("SELECT lat, lon, province FROM detections ORDER BY lat").all()).toEqual([
        { lat: 16.8352, lon: 112.3086, province: "hoang-sa" },
        { lat: 21.028, lon: 105.854, province: "01" },
      ]);

      const kept = streamBackfill({
        files: [{ name: "viirs-snpp_2024_Vietnam.csv", path: countryPath }],
        outDir,
        ingestedAt: REMOTE_BACKFILL_INGESTED_AT,
        includeNoaa: false,
        provinces,
      });
      expect(kept.summary.files[0]).toMatchObject({ kept: 1, droppedOutsideVietnam: 0 });
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
