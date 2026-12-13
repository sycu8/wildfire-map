import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildBackfill, type OutputFile } from "../src/backfill.ts";
import {
  REMOTE_BACKFILL_INGESTED_AT,
  ledgerGeneration,
  ledgerMode,
  pendingChunks,
  rowsFromWranglerJson,
  type RecordedRun,
  type SqlChunk,
} from "../src/backfill/remote.ts";
import { SWAP_ID_SLICES, SWAP_INDEXES, yearRanges } from "../src/export/event-swap.ts";
import { fixturePath, readFixture } from "./helpers.ts";

const require = createRequire(import.meta.url);
const sha256 = (require("node:crypto") as { createHash(algorithm: "sha256"): { update(value: string): { digest(encoding: "hex"): string } } })
  .createHash;

const FIXTURES = [
  "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
  "fixtures/firms/modis_2024_Vietnam.csv",
  "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
  "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
];

/**
 * One statement per file, three detection rows per statement. The swap is one
 * SQL file per bounded D1 call (reset, each index, each id or day fold, the
 * count check, the rename, and the drop), and events_0001 is only the first
 * staging statement.
 */
const SWAP_FILES = 1 + SWAP_INDEXES.length + SWAP_ID_SLICES * 2 + 1 + yearRanges().length + 3;
const CHUNKING = { statementsPerFile: 1, rowsPerStatement: 3, includeNoaa: true } as const;
const MODE = ledgerMode(true);

function inputsOf(extra = false) {
  const inputs = FIXTURES.map((name) => ({ name, text: readFixture(name) }));
  if (extra) {
    inputs.push({
      name: "viirs-snpp_2026_Vietnam.csv",
      text: readFixture("test/fixtures/firms/viirs-snpp_2026_Vietnam.csv"),
    });
  }
  return inputs;
}

function sqlPaths(files: readonly OutputFile[]): string[] {
  const order = files.find((file) => file.relativePath === "sql/order.txt");
  return (order?.contents ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.endsWith(".sql"));
}

function chunksOf(files: readonly OutputFile[]): SqlChunk[] {
  return sqlPaths(files).map((path) => {
    const file = files.find((item) => item.relativePath === path);
    if (!file) throw new Error(`missing ${path}`);
    return { path, sha256: sha256("sha256").update(file.contents).digest("hex") };
  });
}

function generationOf(chunks: readonly SqlChunk[]): string {
  return ledgerGeneration(MODE, chunks);
}

/** Same shape as `wrangler d1 execute --json` (JSON.stringify with two-space indent). */
function prettyWranglerJson(rows: readonly { source: string; detail: string; status: string }[]): string {
  const body = JSON.stringify([{ results: rows, success: true, meta: { duration: 0 } }], null, 2);
  return `wrangler note\n${body}\n`;
}

describe("WM5-RESUME-02 pretty wrangler JSON", () => {
  it("parses pretty-printed wrangler --json output", () => {
    const text = readFixture("test/fixtures/wrangler/d1-execute-pretty.txt");
    expect(text).toMatch(/\[\r?\n  \{/);
    expect(text).not.toContain("[{");
    expect(rowsFromWranglerJson(text)).toEqual([
      { source: "sql/detections_0001.sql", detail: "abc:one", status: "ok" },
    ]);
  });

  it("skips every file on an identical re-run", () => {
    const built = buildBackfill(inputsOf(false), { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, ...CHUNKING });
    const again = buildBackfill(inputsOf(false), { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, ...CHUNKING });
    const chunks = chunksOf(built.files);
    expect(chunks.filter((chunk) => chunk.path.startsWith("sql/events_swap"))).toHaveLength(SWAP_FILES);
    expect(chunks.filter((chunk) => chunk.path.startsWith("sql/filter_reason_")).length).toBeGreaterThan(0);
    expect(chunks.filter((chunk) => !chunk.path.startsWith("sql/events_swap") && !chunk.path.startsWith("sql/filter_reason_"))).toHaveLength(12);
    expect(chunksOf(again.files)).toEqual(chunks);
    const generation = generationOf(chunks);
    const done = chunks.map((chunk) => ({
      source: chunk.path,
      detail: `${MODE}:${generation}:${chunk.sha256}`,
      status: "ok",
    }));
    const parsed = rowsFromWranglerJson(prettyWranglerJson(done));
    expect(parsed).toEqual(done);
    const recorded: RecordedRun[] = parsed.map((row) => ({
      source: row.source ?? "",
      detail: row.detail,
      status: row.status ?? "",
    }));
    expect(pendingChunks(chunks, generation, recorded, MODE)).toEqual([]);
  });
});

const MIGRATIONS = ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0004_pipeline_runs.sql", "0005_heat_index.sql", "0009_filter_reason.sql", "0010_public_daily_stats.sql"];

function openDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const name of MIGRATIONS) db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
  return db;
}

function applyChunks(db: DatabaseSync, files: readonly OutputFile[], chunks: readonly SqlChunk[]): void {
  for (const chunk of chunks) db.exec(files.find((file) => file.relativePath === chunk.path)!.contents);
}

function tableDump(db: DatabaseSync, sql: string): string {
  return JSON.stringify(db.prepare(sql).all());
}

describe("WM5-STAGE-SKIP-01 changed-input re-run", () => {
  it("still applies a killed run when events_0001 is already done", () => {
    const built = buildBackfill(inputsOf(false), { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, ...CHUNKING });
    const chunks = chunksOf(built.files);
    const generation = generationOf(chunks);
    const done = chunks
      .filter((chunk) => chunk.path === "sql/events_0001.sql" || chunk.path.startsWith("sql/detections_"))
      .map((chunk) => ({ source: chunk.path, detail: `${MODE}:${generation}:${chunk.sha256}`, status: "ok" }));
    const pending = pendingChunks(chunks, generation, done, MODE);
    expect(pending.some((chunk) => chunk.path === "sql/events_0001.sql")).toBe(false);
    expect(pending.some((chunk) => chunk.path.startsWith("sql/events_"))).toBe(true);
    expect(pending.some((chunk) => chunk.path === "sql/events_swap.sql")).toBe(true);

    const resumed = openDb();
    applyChunks(
      resumed,
      built.files,
      chunks.filter((chunk) => !pending.some((item) => item.path === chunk.path)),
    );
    applyChunks(resumed, built.files, pending);
    const fresh = openDb();
    applyChunks(fresh, built.files, chunks);
    expect(tableDump(resumed, "SELECT id FROM fire_events ORDER BY id")).toEqual(
      tableDump(fresh, "SELECT id FROM fire_events ORDER BY id"),
    );
    expect(tableDump(resumed, "SELECT id FROM detections ORDER BY id")).toEqual(
      tableDump(fresh, "SELECT id FROM detections ORDER BY id"),
    );
    const tables = resumed
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('fire_events_load', 'event_detections_load', 'event_daily_stats_load')",
      )
      .all();
    expect(tables).toEqual([]);
  });

  it("reapplies staging and the swap when the input changes, matching a fresh load", () => {
    const base = buildBackfill(inputsOf(false), { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, ...CHUNKING });
    const changed = buildBackfill(inputsOf(true), { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, ...CHUNKING });
    const baseEvents = base.files.find((file) => file.relativePath === "sql/events_0001.sql")!.contents;
    const changedEvents = changed.files.find((file) => file.relativePath === "sql/events_0001.sql")!.contents;
    expect(sha256("sha256").update(changedEvents).digest("hex")).toBe(sha256("sha256").update(baseEvents).digest("hex"));

    const baseChunks = chunksOf(base.files);
    const changedChunks = chunksOf(changed.files);
    const baseGeneration = generationOf(baseChunks);
    const changedGeneration = generationOf(changedChunks);
    expect(changedGeneration).not.toBe(baseGeneration);
    const swap = changedChunks.find((chunk) => chunk.path === "sql/events_swap.sql");
    const previousSwap = baseChunks.find((chunk) => chunk.path === "sql/events_swap.sql");
    const expectLine = (files: readonly OutputFile[]): string => {
      const line = files
        .find((file) => file.relativePath === "sql/events_swap.sql")
        ?.contents.split("\n")
        .find((item) => item.startsWith("-- swap-expect "));
      if (!line) throw new Error("rename file has no expected counts");
      return line;
    };
    // The rename file embeds staged counts, so a larger input changes its hash.
    // A new generation still reapplies it either way.
    if (expectLine(base.files) === expectLine(changed.files)) expect(swap?.sha256).toBe(previousSwap?.sha256);
    else expect(swap?.sha256).not.toBe(previousSwap?.sha256);

    const done = baseChunks.map((chunk) => ({ source: chunk.path, detail: `${MODE}:${baseGeneration}:${chunk.sha256}`, status: "ok" }));
    const pending = pendingChunks(changedChunks, changedGeneration, done, MODE);
    expect(pending.map((chunk) => chunk.path)).toContain("sql/events_swap.sql");
    expect(pending.some((chunk) => chunk.path.startsWith("sql/events_"))).toBe(true);
    expect(pending.some((chunk) => chunk.path.startsWith("sql/event_detections_"))).toBe(true);
    expect(pending.some((chunk) => chunk.path.startsWith("sql/event_daily_stats_"))).toBe(true);
    for (const chunk of changedChunks) {
      if (!chunk.path.startsWith("sql/detections_")) continue;
      const same = baseChunks.find((item) => item.path === chunk.path && item.sha256 === chunk.sha256);
      if (same) expect(pending.some((item) => item.path === chunk.path)).toBe(false);
    }

    const fresh = openDb();
    applyChunks(fresh, changed.files, changedChunks);
    const resumed = openDb();
    applyChunks(resumed, base.files, baseChunks);
    applyChunks(resumed, changed.files, pending);
    const queries = [
      "SELECT id, satellite, acq_datetime_utc, lat, lon, frp, province FROM detections ORDER BY id",
      "SELECT id, start, end, detection_count, province FROM fire_events ORDER BY id",
      "SELECT event_id, detection_id FROM event_detections ORDER BY event_id, detection_id",
      "SELECT event_id, day, detection_count, sum_frp FROM event_daily_stats ORDER BY event_id, day",
    ];
    for (const sql of queries) expect(tableDump(resumed, sql)).toEqual(tableDump(fresh, sql));
  });
});

describe("WM5-MUT-01 ingested_at", () => {
  it("fails when ingested_at is mutated or dropped from the chunk hash", () => {
    const loader = readFixture("scripts/load-remote-backfill.ts");
    expect(loader).toMatch(/ingestedAt:\s*REMOTE_BACKFILL_INGESTED_AT\b/);
    expect(loader).not.toMatch(/ingestedAt:\s*new Date\s*\(/);
    expect(REMOTE_BACKFILL_INGESTED_AT).toBe("2021-01-01T00:00:00.000Z");

    const inputs = inputsOf(false);
    const once = buildBackfill(inputs, { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, includeNoaa: true });
    const twice = buildBackfill(inputs, { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, includeNoaa: true });
    const hashFiles = (files: readonly OutputFile[]) =>
      files.filter((file) => file.relativePath.endsWith(".sql")).map((file) => sha256("sha256").update(file.contents).digest("hex"));
    expect(hashFiles(twice.files)).toEqual(hashFiles(once.files));
    const sql = once.files.map((file) => file.contents).join("\n");
    expect(sql).toContain("ingested_at");
    expect(sql).toContain(REMOTE_BACKFILL_INGESTED_AT);

    const mutated = buildBackfill(inputs, { ingestedAt: "2024-06-01T00:00:00.000Z", includeNoaa: true });
    expect(hashFiles(mutated.files)).not.toEqual(hashFiles(once.files));
    expect(mutated.files.map((file) => file.contents).join("\n")).not.toContain(REMOTE_BACKFILL_INGESTED_AT);
  });
});
