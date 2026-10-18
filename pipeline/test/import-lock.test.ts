import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FILL_FILTER_LOOP_WARNING,
  IMPORT_LOCK_TTL_MS,
  UNCHECKED_BACKFILL_WARNING,
  acquireImportLock,
  backfillRunsUrl,
  casUpdateLockSql,
  countOtherActiveRuns,
  decideRebuildApply,
  insertLockIfFreeSql,
  listBackfillRuns,
  lockDetail,
  otherActiveRunForSha,
  planImportLockAcquire,
  readImportLock,
  type ImportLockRead,
} from "../src/backfill/import-lock.ts";
import { fixturePath } from "./helpers.ts";

const LONG_IMPORT =
  "Currently processing a long-running import. Cannot start another import until that completes or times out.";
const NOW = Date.parse("2026-10-18T22:00:00.000Z");
const DETAIL = lockDetail("rebuild-daily-stats", null);
const FREE: ImportLockRead = { parsed: true, row: null };

function decide(overrides: Partial<Parameters<typeof decideRebuildApply>[0]> = {}) {
  return decideRebuildApply({
    lock: FREE,
    importOutput: "ok",
    otherActiveBackfillRuns: 0,
    allowUncheckedBackfill: false,
    nowMs: NOW,
    detail: DETAIL,
    ...overrides,
  });
}

describe("D1 import lock", () => {
  it("treats an unreadable lock as held and an empty result as free", () => {
    expect(readImportLock("not json")).toEqual({ parsed: false });
    expect(readImportLock("")).toEqual({ parsed: false });
    expect(readImportLock(`[{"results":[]}]`)).toEqual({ parsed: true, row: null });
    expect(
      readImportLock(
        `[{"results":[{"status":"running","detail":"rebuild-daily-stats","started_at":"2026-10-18T21:00:00.000Z"}]}]`,
      ),
    ).toEqual({
      parsed: true,
      row: {
        status: "running",
        detail: "rebuild-daily-stats",
        startedAt: "2026-10-18T21:00:00.000Z",
      },
    });
    expect(casUpdateLockSql("backfill:run:9", "2026-10-18T22:00:00.000Z")).toContain("status != 'running'");
    expect(insertLockIfFreeSql("backfill", "2026-10-18T22:00:00.000Z")).toContain("NOT EXISTS");
    expect(backfillRunsUrl("sycu8/wildfire-map", "queued")).toBe(
      "https://api.github.com/repos/sycu8/wildfire-map/actions/workflows/backfill.yml/runs?status=queued&per_page=100",
    );
    expect(countOtherActiveRuns([{ id: 9, status: "queued", headSha: "abc" }], "1")).toBe(1);
    expect(
      countOtherActiveRuns(
        [
          { id: 2, status: "waiting", headSha: null },
          { id: 3, status: "requested", headSha: null },
          { id: 4, status: "in_progress", headSha: "abc" },
        ],
        null,
      ),
    ).toBe(3);
    expect(countOtherActiveRuns([{ id: 5, status: "in_progress", headSha: "abc" }], "5")).toBe(0);
    expect(otherActiveRunForSha([{ id: 4, status: "queued", headSha: "abc" }], "1", "abc")).toBe(4);
    expect(otherActiveRunForSha([{ id: 1, status: "queued", headSha: "abc" }], "1", "abc")).toBeNull();
  });

  it("refuses --apply when Backfill status is null unless the flag is set", () => {
    const unknown = decide({ otherActiveBackfillRuns: null });
    expect(unknown.refusal).toContain("Refusing to apply event_daily_stats.");
    expect(unknown.refusal).toContain("Backfill workflow status is unknown");
    expect(unknown.refusal).toContain("--i-checked-no-backfill");
    expect(unknown.warning).toBeNull();

    const flagged = decide({ otherActiveBackfillRuns: null, allowUncheckedBackfill: true });
    expect(flagged.refusal).toBeNull();
    expect(flagged.warning).toBe(UNCHECKED_BACKFILL_WARNING);

    const queued = decide({ otherActiveBackfillRuns: 1 });
    expect(queued.refusal).toContain("queued, waiting, requested, or in progress");
    expect(queued.warning).toBeNull();
    const flaggedBusy = decide({ otherActiveBackfillRuns: 1, allowUncheckedBackfill: true });
    expect(flaggedBusy.refusal).toContain("queued, waiting, requested, or in progress");

    expect(decide({ importOutput: LONG_IMPORT, allowUncheckedBackfill: true }).refusal).toContain(
      "D1 is currently processing a long-running import.",
    );
    expect(decide({ lock: { parsed: false }, allowUncheckedBackfill: true }).refusal).toContain("treated as held");
  });

  it("takes over a stale lock only after the TTL when no Backfill run is active", () => {
    const stale: ImportLockRead = {
      parsed: true,
      row: { status: "running", detail: "backfill:run:1", startedAt: "2026-10-18T19:00:00.000Z" },
    };
    expect(NOW - Date.parse("2026-10-18T19:00:00.000Z")).toBeGreaterThan(IMPORT_LOCK_TTL_MS);
    expect(planImportLockAcquire({ read: stale, detail: DETAIL, nowMs: NOW, otherActiveBackfillRuns: 0 })).toEqual({
      action: "takeover",
      cutoffIso: new Date(NOW - IMPORT_LOCK_TTL_MS).toISOString(),
    });
    expect(planImportLockAcquire({ read: stale, detail: DETAIL, nowMs: NOW, otherActiveBackfillRuns: 1 }).action).toBe(
      "refuse",
    );
    expect(planImportLockAcquire({ read: stale, detail: DETAIL, nowMs: NOW, otherActiveBackfillRuns: null }).action).toBe(
      "refuse",
    );
    const fresh: ImportLockRead = {
      parsed: true,
      row: { status: "running", detail: "backfill", startedAt: "2026-10-18T21:30:00.000Z" },
    };
    expect(planImportLockAcquire({ read: fresh, detail: DETAIL, nowMs: NOW, otherActiveBackfillRuns: 0 }).action).toBe(
      "refuse",
    );
    expect(
      planImportLockAcquire({
        read: { parsed: true, row: { status: "running", detail: DETAIL, startedAt: "2026-10-18T19:00:00.000Z" } },
        detail: DETAIL,
        nowMs: NOW,
        otherActiveBackfillRuns: 0,
      }).action,
    ).toBe("already-ours");
    expect(planImportLockAcquire({ read: { parsed: false }, detail: DETAIL, nowMs: NOW, otherActiveBackfillRuns: 0 }).action).toBe(
      "refuse",
    );
  });

  it("acquires with compare-and-set and does not treat an unreadable write as free", async () => {
    const calls: string[] = [];
    const outcome = await acquireImportLock({
      detail: DETAIL,
      nowMs: NOW,
      otherActiveBackfillRuns: 0,
      execSql: async (sql) => {
        calls.push(sql);
        if (sql.startsWith("SELECT")) return `[{"results":[]}]`;
        if (sql.includes("status != 'running'")) return `[{"meta":{"changes":0}}]`;
        if (sql.includes("NOT EXISTS")) return `[{"meta":{"changes":1}}]`;
        return `[{"meta":{"changes":0}}]`;
      },
    });
    expect(outcome).toBe("acquired");
    expect(calls.some((sql) => sql.includes("status != 'running'"))).toBe(true);
    expect(calls.at(-1)).toContain("NOT EXISTS");

    const takeover: string[] = [];
    await acquireImportLock({
      detail: DETAIL,
      nowMs: NOW,
      otherActiveBackfillRuns: 0,
      execSql: async (sql) => {
        takeover.push(sql);
        if (sql.startsWith("SELECT")) {
          return `[{"results":[{"status":"running","detail":"backfill:run:1","started_at":"2026-10-18T19:00:00.000Z"}]}]`;
        }
        if (sql.includes(":stale")) return `[{"meta":{"changes":1}}]`;
        return `[{"meta":{"changes":1}}]`;
      },
    });
    expect(takeover[1]).toContain(":stale");
    expect(takeover[1]).toContain("2026-10-18T20:00:00.000Z");
    expect(takeover[2]).toContain("status != 'running'");

    await expect(
      acquireImportLock({
        detail: DETAIL,
        nowMs: NOW,
        otherActiveBackfillRuns: 0,
        execSql: async (sql) => {
          if (sql.startsWith("SELECT")) return `[{"results":[]}]`;
          return "not json";
        },
      }),
    ).rejects.toThrow(/treated as held/);
  });

  it("counts a queued run and returns null when gh is missing", async () => {
    const queued = await listBackfillRuns({
      repo: "sycu8/wildfire-map",
      token: "token",
      fetchImpl: async (url) => {
        const status = new URL(String(url)).searchParams.get("status");
        return {
          ok: true,
          status: 200,
          json: async () => ({
            workflow_runs: status === "queued" ? [{ id: 7, status: "queued", head_sha: "abc" }] : [],
          }),
        };
      },
    });
    expect(countOtherActiveRuns(queued ?? [], null)).toBe(1);

    expect(
      await listBackfillRuns({
        repo: "sycu8/wildfire-map",
        token: null,
        ghApi: async () => {
          throw new Error("gh not logged in");
        },
      }),
    ).toBeNull();
    expect(
      await listBackfillRuns({
        repo: "sycu8/wildfire-map",
        token: "token",
        fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }),
      }),
    ).toBeNull();
  });

  it("is used by the remote backfill, the rebuild script, and the workflow", () => {
    const loader = readFileSync(fixturePath("scripts/load-remote-backfill.ts"), "utf8");
    const rebuild = readFileSync(fixturePath("scripts/rebuild-daily-stats.ts"), "utf8");
    const holder = readFileSync(fixturePath("scripts/hold-import-lock.ts"), "utf8");
    const docs = readFileSync(join(fixturePath("."), "../docs/deploy.md"), "utf8");
    const workflow = readFileSync(join(fixturePath("."), "../.github/workflows/backfill.yml"), "utf8");

    expect(loader.indexOf("await acquireImportLock(")).toBeLessThan(loader.indexOf("archive_downloaded"));
    expect(loader).toContain('releaseOnExit = outcome === "acquired"');
    expect(loader).toContain("releaseLockSql");
    expect(loader).not.toContain("importLockSql");
    expect(loader.indexOf("streamBackfill({")).toBeLessThan(loader.indexOf("releaseLockSql(detail"));

    expect(rebuild).toContain("decideRebuildApply");
    expect(rebuild).toContain('"i-checked-no-backfill"');
    expect(rebuild).toContain("rebuild_apply_unchecked_backfill");
    expect(rebuild).toContain("acquireImportLock");
    expect(rebuild).toContain("process.exit(1)");
    expect(rebuild).toContain("detection_count");
    expect(rebuild).not.toContain("does not connect to D1");
    expect(rebuild.indexOf("decideRebuildApply({")).toBeLessThan(rebuild.indexOf("`--file=${file}`"));

    expect(holder).toContain('command === "acquire"');
    expect(holder).toContain('command === "release"');
    expect(holder).not.toContain("workflow_dispatch");

    expect(docs).toContain("Refusing to apply event_daily_stats.");
    expect(docs).toContain("30s, 60s, 120s, and 240s");
    expect(docs).toContain("d1-import");
    expect(docs).toContain("--i-checked-no-backfill");
    expect(docs).toContain("2 hours");
    expect(docs).toContain("queued, waiting, requested, or in progress");
    expect(docs).toContain(FILL_FILTER_LOOP_WARNING);
    expect(docs).toContain("npm run rebuild:daily-stats -- --apply");
    expect(docs).toContain("npm run fill-filter -- --apply");
    expect(docs).toContain("This does not connect to D1. Tech Assistant applies the files after merge.");
    expect(docs).toContain("fire_events.detection_count");
    expect(docs).not.toContain("done < out/sql/fill-filter");
    expect(docs).not.toContain("done < out/sql/rebuild-daily-stats");
    expect(docs).not.toContain("gh workflow run");

    expect(workflow.indexOf("hold-import-lock.ts acquire")).toBeLessThan(workflow.indexOf("migrations apply"));
    expect(workflow.indexOf("migrations apply")).toBeLessThan(workflow.indexOf("hold-import-lock.ts release"));
    expect(workflow).toContain("always() && steps.import-lock.outcome != 'skipped'");
    expect(workflow).toContain("actions: read");
    expect(workflow).toContain("::notice title=Backfill workflow file::");
    expect(workflow).toContain("::notice title=Backfill run list unavailable::");
    expect(workflow).toContain("::error::Another Backfill run");
    expect(workflow).toContain("for status in in_progress queued waiting requested");
    expect(workflow).not.toContain("gh workflow run");
  });
});
