import { describe, expect, it } from "vitest";
import { coverageSql, ledgerGeneration, legacyLedgerGeneration, pendingChunks, progressSql, rowsFromWranglerJson } from "../src/backfill/remote.ts";

const generation = "abc";
const chunks = [
  { path: "sql/detections_0001.sql", sha256: "one" },
  { path: "sql/events_0001.sql", sha256: "two" },
];

describe("remote backfill resume", () => {
  it("skips detection files by hash across generations, and staging files only inside one generation", () => {
    const done = [
      { source: "sql/detections_0001.sql", detail: "core:abc:one", status: "ok" },
      { source: "sql/events_0001.sql", detail: "core:abc:two", status: "ok" },
    ];
    expect(pendingChunks(chunks, generation, done, "core").map((chunk) => chunk.path)).toEqual([]);
    // Same events bytes, recorded under an older generation, must be applied again.
    expect(pendingChunks(chunks, "next-generation", done, "core").map((chunk) => chunk.path)).toEqual(["sql/events_0001.sql"]);
    const failed = [
      { source: "sql/detections_0001.sql", detail: "core:abc:one", status: "ok" },
      { source: "sql/events_0001.sql", detail: "core:abc:two", status: "failed" },
    ];
    expect(pendingChunks(chunks, generation, failed, "core").map((chunk) => chunk.path)).toEqual(["sql/events_0001.sql"]);
  });

  it("keeps a core ledger from satisfying a NOAA run", () => {
    const done = [
      { source: "sql/detections_0001.sql", detail: "core:abc:one", status: "ok" },
      { source: "sql/events_0001.sql", detail: "core:abc:two", status: "ok" },
    ];
    expect(pendingChunks(chunks, generation, done, "noaa").map((chunk) => chunk.path)).toEqual([
      "sql/detections_0001.sql",
      "sql/events_0001.sql",
    ]);
    const noaaDone = [
      { source: "sql/detections_0001.sql", detail: "noaa:abc:one", status: "ok" },
      { source: "sql/events_0001.sql", detail: "noaa:abc:two", status: "ok" },
    ];
    expect(pendingChunks(chunks, generation, noaaDone, "core").map((chunk) => chunk.path)).toEqual([
      "sql/detections_0001.sql",
      "sql/events_0001.sql",
    ]);
    expect(pendingChunks(chunks, "next-generation", noaaDone, "noaa").map((chunk) => chunk.path)).toEqual([
      "sql/events_0001.sql",
    ]);
  });

  it("does not re-run chunks a pre-mode core ledger already marked ok", () => {
    const legacy = legacyLedgerGeneration(chunks);
    const generationNow = ledgerGeneration("core", chunks);
    expect(legacy).not.toBe(generationNow);
    const done = [
      { source: "sql/detections_0001.sql", detail: `${legacy}:one`, status: "ok" },
      { source: "sql/events_0001.sql", detail: `${legacy}:two`, status: "ok" },
    ];
    expect(pendingChunks(chunks, generationNow, done, "core").map((chunk) => chunk.path)).toEqual([]);
    // A bare detection hash from the first ledger shape still counts for core.
    const bare = [{ source: "sql/detections_0001.sql", detail: "one", status: "ok" }];
    expect(pendingChunks(chunks, generationNow, bare, "core").map((chunk) => chunk.path)).toEqual(["sql/events_0001.sql"]);
    // NOAA must load its own rows. The older ledger was a core run.
    expect(pendingChunks(chunks, ledgerGeneration("noaa", chunks), done, "noaa").map((chunk) => chunk.path)).toEqual([
      "sql/detections_0001.sql",
      "sql/events_0001.sql",
    ]);
    // A new detection changes the chunk list, so staging is applied again. The unchanged detection file stays skipped.
    const shifted = [...chunks, { path: "sql/detections_0002.sql", sha256: "three" }];
    expect(pendingChunks(shifted, ledgerGeneration("core", shifted), done, "core").map((chunk) => chunk.path)).toEqual([
      "sql/events_0001.sql",
      "sql/detections_0002.sql",
    ]);
  });

  it("skips every chunk on a second identical run, and resumes at chunk 6 of 12", () => {
    const twelve = Array.from({ length: 12 }, (_, index) => ({
      path: `sql/detections_${String(index + 1).padStart(4, "0")}.sql`,
      sha256: `hash-${index + 1}`,
    }));
    const finished = twelve.map((chunk) => ({
      source: chunk.path,
      detail: `core:generation:${chunk.sha256}`,
      status: "ok",
    }));
    expect(pendingChunks(twelve, "generation", finished, "core")).toEqual([]);
    const killed = finished.slice(0, 5);
    expect(pendingChunks(twelve, "generation", killed, "core").map((chunk) => chunk.path)).toEqual(
      twelve.slice(5).map((chunk) => chunk.path),
    );
  });

  it("reads wrangler --json rows and writes progress SQL", () => {
    const text = `wrangler note\n[{"results":[{"source":"sql/detections_0001.sql","detail":"abc:one","status":"ok"}],"success":true}]\n`;
    expect(rowsFromWranglerJson(text)).toEqual([
      { source: "sql/detections_0001.sql", detail: "abc:one", status: "ok" },
    ]);
    expect(rowsFromWranglerJson("no json")).toEqual([]);
    // wrangler 4.151.1 pretty-prints --json, so the array is "[\n  {" not "[{".
    const pretty = `[
  {
    "results": [
      {
        "source": "sql/detections_0001.sql",
        "detail": "core:abc:one",
        "status": "ok"
      }
    ],
    "success": true,
    "meta": {
      "duration": 0
    }
  }
]
`;
    const done = rowsFromWranglerJson(`wrangler note\n${pretty}done\n`);
    expect(done).toEqual([{ source: "sql/detections_0001.sql", detail: "core:abc:one", status: "ok" }]);
    expect(pendingChunks(chunks, generation, done, "core").map((chunk) => chunk.path)).toEqual(["sql/events_0001.sql"]);
    const progress = progressSql(chunks[0], generation, "2026-10-18T00:00:00.000Z", "2026-10-18T00:01:00.000Z", "ok", "core");
    expect(progress).toContain("INSERT INTO pipeline_runs");
    expect(progress).toContain("'backfill'");
    expect(progress).toContain("'sql/detections_0001.sql'");
    expect(progress).toContain("'core:abc:one'");
    const coverage = coverageSql("2021-01-01", "2026-10-18", generation, "2026-10-18T00:00:00.000Z", "2026-10-18T01:00:00.000Z");
    expect(coverage).toContain("'coverage'");
    expect(coverage).toContain("'ok'");
    expect(coverage).toContain('"partial":false');
    const partial = coverageSql("2021-01-01", "2026-10-18", generation, "2026-10-18T00:00:00.000Z", "2026-10-18T01:00:00.000Z", [
      { source: "VIIRS_NOAA21_NRT", date: "2026-10-16", day_range: 3 },
    ]);
    expect(partial).toContain("'partial'");
    expect(partial).toContain("VIIRS_NOAA21_NRT");
  });
});
