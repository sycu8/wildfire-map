import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { buildBackfill } from "../src/backfill.ts";
import { REMOTE_BACKFILL_INGESTED_AT } from "../src/backfill/remote.ts";
import { SQL_MAX_FILE_BYTES, SQL_MAX_STATEMENT_BYTES } from "../src/config.ts";
import { estimateBackfillImport, sqlString, utf8Size } from "../src/export/sql.ts";
import { fixturePath, readFixture } from "./helpers.ts";

describe("D1 SQL", () => {
  it("escapes quotes", () => {
    expect(sqlString("high'; DROP TABLE detections;--")).toBe("'high''; DROP TABLE detections;--'");
  });

  it("applies the migration and the sample backfill in SQLite", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0003_province.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0010_public_daily_stats.sql"), "utf8"));
    const names = [
      "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
      "fixtures/firms/modis_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
    ];
    const inputs = names.map((name) => ({ name, text: readFixture(name) }));
    const { files } = buildBackfill(inputs, { ingestedAt: "2026-10-18T00:00:00.000Z" });
    const order = files.find((file) => file.relativePath === "sql/order.txt");
    expect(order).toBeDefined();
    const paths = order!.contents
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.endsWith(".sql"));
    for (const path of paths) {
      const file = files.find((item) => item.relativePath === path);
      expect(file, path).toBeDefined();
      db.exec(file!.contents);
    }
    const detections = db.prepare("SELECT COUNT(*) AS n FROM detections").get() as { n: number };
    const events = db.prepare("SELECT COUNT(*) AS n FROM fire_events").get() as { n: number };
    const members = db.prepare("SELECT COUNT(*) AS n FROM event_detections").get() as { n: number };
    const detectionFile = files.find((item) => item.relativePath.includes("sql/detections"));
    expect(detectionFile?.contents).toContain("INSERT OR IGNORE INTO detections");
    expect(detectionFile?.contents).not.toContain("ON CONFLICT");
    expect(files.some((item) => item.relativePath.startsWith("sql/events"))).toBe(true);
    expect(detections.n).toBe(7);
    expect(events.n).toBe(4);
    expect(members.n).toBe(7);
    const dupes = db
      .prepare(
        "SELECT satellite, acq_datetime_utc, lat_e4, lon_e4, COUNT(*) AS n FROM detections GROUP BY 1, 2, 3, 4 HAVING n > 1",
      )
      .all();
    expect(dupes).toEqual([]);
    for (const path of paths.filter((item) => item.startsWith("sql/detections"))) {
      const file = files.find((item) => item.relativePath === path);
      db.exec(file!.contents);
    }
    const after = db.prepare("SELECT COUNT(*) AS n FROM detections").get() as { n: number };
    expect(after.n).toBe(7);
    const biggest = db
      .prepare("SELECT detection_count, max_frp, province FROM fire_events ORDER BY detection_count DESC LIMIT 1")
      .get() as { detection_count: number; max_frp: number; province: null };
    expect(biggest.detection_count).toBe(4);
    expect(biggest.max_frp).toBe(20);
    expect(biggest.province).toBeNull();
    const joined = files.map((file) => file.contents).join("\n");
    expect(joined).not.toContain("DELETE FROM fire_events;");
    expect(joined).not.toContain("DELETE FROM event_detections;");
    expect(files.some((file) => file.relativePath === "sql/events_swap.sql")).toBe(true);
    db.exec(
      `INSERT INTO fire_events (
        id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
        detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
      ) VALUES (
        'cron-2026', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', 16, 108, 108, 16, 108, 16,
        1, 1, 1, 1, '48', 1.5, 36, '2026-10-01T00:00:00Z'
      )`,
    );
    for (const path of paths) db.exec(files.find((file) => file.relativePath === path)!.contents);
    const kept = db.prepare("SELECT COUNT(*) AS n FROM fire_events WHERE id = 'cron-2026'").get() as { n: number };
    expect(kept.n).toBe(1);
    const eventsAfter = db.prepare("SELECT COUNT(*) AS n FROM fire_events").get() as { n: number };
    expect(eventsAfter.n).toBe(5);
  });

  it("chunks a four-satellite backfill under the D1 import caps", () => {
    const low = estimateBackfillImport(800_000, 400_000);
    const high = estimateBackfillImport(1_000_000, 500_000);
    expect(low.bytes_per_detection_statement).toBeLessThan(SQL_MAX_STATEMENT_BYTES);
    expect(high.bytes_per_detection_statement).toBeLessThan(SQL_MAX_STATEMENT_BYTES);
    expect(high.max_file_bytes).toBe(SQL_MAX_FILE_BYTES);
    expect(high.max_file_bytes).toBeLessThan(5 * 1024 * 1024 * 1024);
    expect(low.sql_files).toBeGreaterThan(0);
    expect(high.sql_files).toBeGreaterThan(low.sql_files);
    expect(high.sql_bytes).toBeLessThan(2 * 1024 * 1024 * 1024);
    const sample = buildBackfill(
      [{ name: "viirs-snpp_2024_Vietnam.csv", text: readFixture("fixtures/firms/viirs-snpp_2024_Vietnam.csv") }],
      { ingestedAt: "2026-10-18T00:00:00.000Z", includeNoaa: false },
    );
    for (const file of sample.files.filter((item) => item.relativePath.endsWith(".sql"))) {
      expect(utf8Size(file.contents)).toBeLessThanOrEqual(SQL_MAX_FILE_BYTES);
    }
  });

  it("keeps a stable SQL hash and prefers standard processing over an NRT copy", () => {
    const text = readFixture("fixtures/firms/viirs-snpp_2024_Vietnam.csv");
    const inputs = [
      { name: "viirs-snpp-nrt_2024_Vietnam.csv", text },
      { name: "viirs-snpp_2024_Vietnam.csv", text },
    ];
    const once = buildBackfill(inputs, { ingestedAt: REMOTE_BACKFILL_INGESTED_AT });
    const twice = buildBackfill(inputs, { ingestedAt: REMOTE_BACKFILL_INGESTED_AT });
    expect(twice.files.map((file) => file.contents)).toEqual(once.files.map((file) => file.contents));
    expect(once.files.some((file) => file.contents.includes(REMOTE_BACKFILL_INGESTED_AT))).toBe(true);
    expect(once.detections.every((row) => row.source === "VIIRS_SNPP_SP")).toBe(true);
    expect(once.detections.length).toBeGreaterThan(0);
  });

  it("keeps the same chunk sha256 when ingestedAt falls back to the clock", async () => {
    const text = readFixture("fixtures/firms/viirs-snpp_2024_Vietnam.csv");
    const inputs = [{ name: "viirs-snpp_2024_Vietnam.csv", text }];
    const digest = async (files: { contents: string }[]): Promise<string[]> => {
      const hashes: string[] = [];
      for (const file of files) {
        const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(file.contents));
        hashes.push([...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join(""));
      }
      return hashes;
    };
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-10-18T00:00:00.000Z"));
      const once = buildBackfill(inputs);
      vi.setSystemTime(new Date("2026-10-18T00:00:01.000Z"));
      const twice = buildBackfill(inputs);
      expect(await digest(twice.files)).toEqual(await digest(once.files));
      expect(once.files.some((file) => file.contents.includes(REMOTE_BACKFILL_INGESTED_AT))).toBe(true);
      expect(once.files.some((file) => file.contents.includes("2026-10-18T00:00:00.000Z"))).toBe(false);
      expect(once.files.some((file) => file.contents.includes("2026-10-18T00:00:01.000Z"))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
