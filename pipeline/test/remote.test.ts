import { describe, expect, it } from "vitest";
import { coverageSql, pendingChunks, progressSql, rowsFromWranglerJson } from "../src/backfill/remote.ts";

const generation = "abc";
const chunks = [
  { path: "sql/detections_0001.sql", sha256: "one" },
  { path: "sql/events_0001.sql", sha256: "two" },
];

describe("remote backfill resume", () => {
  it("skips a chunk only when this generation and file hash already succeeded", () => {
    const done = [
      { source: "sql/detections_0001.sql", detail: "abc:one", status: "ok" },
      { source: "sql/events_0001.sql", detail: "abc:stale", status: "ok" },
      { source: "sql/events_0001.sql", detail: "abc:two", status: "failed" },
    ];
    expect(pendingChunks(chunks, generation, done).map((chunk) => chunk.path)).toEqual(["sql/events_0001.sql"]);
    expect(pendingChunks(chunks, "next-generation", done)).toHaveLength(2);
  });

  it("reads wrangler --json rows and writes progress SQL", () => {
    const text = `wrangler note\n[{"results":[{"source":"sql/detections_0001.sql","detail":"abc:one","status":"ok"}],"success":true}]\n`;
    expect(rowsFromWranglerJson(text)).toEqual([
      { source: "sql/detections_0001.sql", detail: "abc:one", status: "ok" },
    ]);
    expect(rowsFromWranglerJson("no json")).toEqual([]);
    const progress = progressSql(chunks[0], generation, "2026-10-18T00:00:00.000Z", "2026-10-18T00:01:00.000Z", "ok");
    expect(progress).toContain("INSERT INTO pipeline_runs");
    expect(progress).toContain("'backfill'");
    expect(progress).toContain("'sql/detections_0001.sql'");
    expect(progress).toContain("'abc:one'");
    const coverage = coverageSql("2021-01-01", "2026-10-18", generation, "2026-10-18T00:00:00.000Z", "2026-10-18T01:00:00.000Z");
    expect(coverage).toContain("'coverage'");
    expect(coverage).toContain("'2021-01-01..2026-10-18 abc'");
  });
});
