import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { buildBackfill, type OutputFile } from "../src/backfill.ts";
import { REMOTE_BACKFILL_INGESTED_AT } from "../src/backfill/remote.ts";
import { fixturePath, readFixture } from "./helpers.ts";

const CORE = ["fixtures/firms/viirs-snpp_2024_Vietnam.csv", "fixtures/firms/modis_2024_Vietnam.csv"];
const NOAA = ["fixtures/firms/viirs-noaa20_2024_Vietnam.csv", "fixtures/firms/viirs-noaa21_2024_Vietnam.csv"];

function inputs(names: readonly string[]) {
  return names.map((name) => ({ name, text: readFixture(name) }));
}

function detectionSql(files: readonly OutputFile[]): string {
  return files
    .filter((file) => file.relativePath.startsWith("sql/detections_"))
    .map((file) => file.contents)
    .join("\n");
}

function openDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0004_pipeline_runs.sql", "0005_heat_index.sql", "0009_filter_reason.sql"]) {
    db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
  }
  return db;
}

function rows(db: DatabaseSync): string {
  return JSON.stringify(
    db
      .prepare(
        "SELECT id, satellite, instrument, acq_datetime_utc, lat, lon, frp, confidence, source, ingested_at, province FROM detections ORDER BY id",
      )
      .all(),
  );
}

describe("NOAA backfill idempotence", () => {
  it("keeps S-NPP and MODIS rows when a later run also loads NOAA", () => {
    const core = buildBackfill(inputs(CORE), { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, includeNoaa: false });
    const again = buildBackfill(inputs([...CORE, ...NOAA]), { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, includeNoaa: true });
    expect(core.summary.detections).toBe(5);
    expect(again.summary.detections).toBe(7);
    expect(detectionSql(core.files)).toContain("INSERT OR IGNORE");
    expect(detectionSql(again.files)).toContain("INSERT OR IGNORE");

    const db = openDb();
    db.exec(detectionSql(core.files));
    const before = rows(db);
    const beforeRows = JSON.parse(before) as { id: string; source: string }[];
    const beforeIds = new Set(beforeRows.map((row) => row.id));
    expect(beforeRows).toHaveLength(5);
    expect(beforeRows.every((row) => !row.source.includes("NOAA"))).toBe(true);

    db.exec(detectionSql(again.files));
    const after = JSON.parse(rows(db)) as { id: string; source: string }[];
    const kept = after.filter((row) => beforeIds.has(row.id));
    expect(JSON.stringify(kept)).toBe(before);
    expect(after).toHaveLength(7);
    expect(after.filter((row) => !beforeIds.has(row.id)).map((row) => row.source).sort()).toEqual([
      "VIIRS_NOAA20_SP",
      "VIIRS_NOAA21_SP",
    ]);
    const ids = after.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
