import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  backfillRunsUrl,
  importLockSql,
  inProgressCount,
  latestImportLock,
  rebuildApplyDecision,
  rebuildApplyRefusal,
} from "../src/backfill/import-lock.ts";
import { fixturePath } from "./helpers.ts";

const LONG_IMPORT =
  "Currently processing a long-running import. Cannot start another import until that completes or times out.";

describe("D1 import lock", () => {
  it("writes one pipeline_runs row both importers share", () => {
    const sql = importLockSql({
      owner: "backfill",
      status: "running",
      startedAt: "2026-10-18T20:40:00.000Z",
      finishedAt: "2026-10-18T20:40:00.000Z",
    });
    expect(sql).toContain("'d1-import'");
    expect(sql).toContain("'lock'");
    expect(sql).toContain("'running'");
    expect(sql).toContain("'backfill'");
    expect(
      latestImportLock(
        `[{"results":[{"status":"running","detail":"rebuild-daily-stats","started_at":"2026-10-18T21:00:00.000Z"}]}]`,
      ),
    ).toEqual({
      status: "running",
      detail: "rebuild-daily-stats",
      startedAt: "2026-10-18T21:00:00.000Z",
    });
    expect(latestImportLock(`[{"results":[]}]`)).toBeNull();
    expect(inProgressCount({ total_count: 1, workflow_runs: [] })).toBe(1);
    expect(backfillRunsUrl("sycu8/wildfire-map")).toBe(
      "https://api.github.com/repos/sycu8/wildfire-map/actions/workflows/backfill.yml/runs?status=in_progress&per_page=5",
    );
  });

  it("refuses to apply while a backfill, the lock, or an import is busy", async () => {
    expect(
      rebuildApplyRefusal({
        lock: { status: "running", detail: "backfill", startedAt: "2026-10-18T20:40:00.000Z" },
        importOutput: "",
        backfillRunsInProgress: 1,
      }),
    ).toBe(
      "Refusing to apply event_daily_stats. A Backfill workflow run is in progress (1). A D1 import lock is held by backfill since 2026-10-18T20:40:00.000Z. This command does not start another import.",
    );
    expect(
      rebuildApplyRefusal({
        lock: { status: "ok", detail: "backfill", startedAt: "2026-10-18T20:40:00.000Z" },
        importOutput: LONG_IMPORT,
        backfillRunsInProgress: 0,
      }),
    ).toContain("D1 is currently processing a long-running import.");
    expect(
      rebuildApplyRefusal({
        lock: { status: "ok", detail: "backfill", startedAt: "2026-10-18T20:40:00.000Z" },
        importOutput: "ok",
        backfillRunsInProgress: null,
      }),
    ).toBeNull();

    const reason = await rebuildApplyDecision({
      probe: async () => {
        throw new Error(LONG_IMPORT);
      },
      readLock: async () => {
        throw new Error("should not read the lock after the import error");
      },
      backfillRunsInProgress: async () => 0,
    });
    expect(reason).toContain("Refusing to apply event_daily_stats.");
    expect(reason).toContain("long-running import");

    await expect(
      rebuildApplyDecision({
        probe: async () => "ok",
        readLock: async () => `[{"results":[{"status":"ok","detail":"backfill","started_at":"2026-10-18T20:40:00.000Z"}]}]`,
        backfillRunsInProgress: async () => {
          throw new Error("GitHub returned HTTP 401 for the Backfill workflow.");
        },
      }),
    ).resolves.toContain("Could not check whether a Backfill workflow run is in progress.");
  });

  it("is used by the remote backfill and the rebuild script", () => {
    const loader = readFileSync(fixturePath("scripts/load-remote-backfill.ts"), "utf8");
    const rebuild = readFileSync(fixturePath("scripts/rebuild-daily-stats.ts"), "utf8");
    const docs = readFileSync(join(fixturePath("."), "../docs/deploy.md"), "utf8");
    expect(loader).toContain('owner: "backfill"');
    expect(loader).toContain('status: "running"');
    expect(loader).toContain('status: "failed"');
    expect(rebuild).toContain("rebuildApplyDecision");
    expect(rebuild).toContain('owner: "rebuild-daily-stats"');
    expect(rebuild).toContain("process.exit(1)");
    expect(docs).toContain("Refusing to apply event_daily_stats.");
    expect(docs).toContain("30s, 60s, 120s, and 240s");
    expect(docs).toContain("d1-import");
    expect(docs).not.toContain("gh workflow run");
  });
});
