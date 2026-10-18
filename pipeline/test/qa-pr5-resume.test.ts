import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildBackfill, type OutputFile } from "../src/backfill.ts";
import {
  REMOTE_BACKFILL_INGESTED_AT,
  pendingChunks,
  rowsFromWranglerJson,
  type RecordedRun,
  type SqlChunk,
} from "../src/backfill/remote.ts";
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
 * One statement per file, three detection rows per statement: the four sample
 * CSVs become 13 SQL files, and events_0001 is only the first staging statement.
 */
const CHUNKING = { statementsPerFile: 1, rowsPerStatement: 3, includeNoaa: true } as const;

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
  return sha256("sha256")
    .update(chunks.map((chunk) => `${chunk.path}:${chunk.sha256}`).join("\n"))
    .digest("hex");
}

/** Same shape as `wrangler d1 execute --json` (JSON.stringify with two-space indent). */
function prettyWranglerJson(rows: readonly { source: string; detail: string; status: string }[]): string {
  const body = JSON.stringify([{ results: rows, success: true, meta: { duration: 0 } }], null, 2);
  return `wrangler note\n${body}\n`;
}

describe("WM5-RESUME-02 pretty wrangler JSON", () => {
  it("parses pretty-printed wrangler --json output", () => {
    const text = readFixture("test/fixtures/wrangler/d1-execute-pretty.txt");
    expect(text).toContain("[\n  {");
    expect(text).not.toContain("[{");
    expect(rowsFromWranglerJson(text)).toEqual([
      { source: "sql/detections_0001.sql", detail: "abc:one", status: "ok" },
    ]);
  });

  it("skips all 13 files on an identical re-run", () => {
    const built = buildBackfill(inputsOf(false), { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, ...CHUNKING });
    const again = buildBackfill(inputsOf(false), { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, ...CHUNKING });
    const chunks = chunksOf(built.files);
    expect(chunks).toHaveLength(13);
    expect(chunksOf(again.files)).toEqual(chunks);
    const generation = generationOf(chunks);
    const done = chunks.map((chunk) => ({
      source: chunk.path,
      detail: `${generation}:${chunk.sha256}`,
      status: "ok",
    }));
    const parsed = rowsFromWranglerJson(prettyWranglerJson(done));
    expect(parsed).toEqual(done);
    const recorded: RecordedRun[] = parsed.map((row) => ({
      source: row.source ?? "",
      detail: row.detail,
      status: row.status ?? "",
    }));
    expect(pendingChunks(chunks, generation, recorded)).toEqual([]);
  });
});

describe("WM5-STAGE-SKIP-01 changed-input re-run", () => {
  it("does not fail with no such table when events_0001 is skipped", () => {
    const base = buildBackfill(inputsOf(false), { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, ...CHUNKING });
    const changed = buildBackfill(inputsOf(true), { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, ...CHUNKING });
    const baseEvents = base.files.find((file) => file.relativePath === "sql/events_0001.sql")!.contents;
    const changedEvents = changed.files.find((file) => file.relativePath === "sql/events_0001.sql")!.contents;
    expect(sha256("sha256").update(changedEvents).digest("hex")).toBe(sha256("sha256").update(baseEvents).digest("hex"));

    const baseChunks = chunksOf(base.files);
    const changedChunks = chunksOf(changed.files);
    const done = baseChunks.map((chunk) => ({ source: chunk.path, detail: chunk.sha256, status: "ok" }));
    const pending = pendingChunks(changedChunks, generationOf(changedChunks), done);
    expect(pending.some((chunk) => chunk.path.startsWith("sql/events_"))).toBe(true);

    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0004_pipeline_runs.sql", "0005_heat_index.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    let failure: string | null = null;
    try {
      for (const chunk of pending) {
        db.exec(changed.files.find((file) => file.relativePath === chunk.path)!.contents);
      }
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
    expect(failure).toBeNull();
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('fire_events_load', 'event_detections_load', 'event_daily_stats_load') ORDER BY name",
      )
      .all() as { name: string }[];
    expect(tables.map((row) => row.name)).toEqual(["event_daily_stats_load", "event_detections_load", "fire_events_load"]);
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
