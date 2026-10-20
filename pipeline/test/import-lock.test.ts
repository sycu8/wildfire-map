import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  IMPORT_LOCK_QUERY,
  IMPORT_LOCK_TTL_MS,
  SELECT_RETURNED_NO_ROWS,
  UNCHECKED_BACKFILL_WARNING,
  acquireImportLock,
  backfillRunsUrl,
  casUpdateLockSql,
  countOtherActiveRuns,
  decideRebuildApply,
  insertLockIfFreeSql,
  isRemoteFileImportSummary,
  listBackfillRuns,
  lockDetail,
  manualRunOwner,
  olderActiveRunForSha,
  onProcessSignal,
  planImportLockAcquire,
  planHoldLockRelease,
  planLockRelease,
  readImportLock,
  readImportLockSelect,
  wranglerD1ExecuteArgs,
  type ImportLockRead,
} from "../src/backfill/import-lock.ts";
import { fixturePath } from "./helpers.ts";

const LONG_IMPORT =
  "Currently processing a long-running import. Cannot start another import until that completes or times out.";
const NOW = Date.parse("2026-10-18T22:00:00.000Z");
const DETAIL = lockDetail("rebuild-daily-stats", "9");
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
    expect(backfillRunsUrl("sycu8/wildfire-map", "pending")).toContain("status=pending");
    expect(countOtherActiveRuns([{ id: 9, status: "queued", headSha: "abc" }], "1")).toBe(1);
    expect(countOtherActiveRuns([{ id: 8, status: "pending", headSha: "abc" }], null)).toBe(1);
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
    expect(olderActiveRunForSha([{ id: 4, status: "queued", headSha: "abc" }], "10", "abc")).toBe(4);
    expect(olderActiveRunForSha([{ id: 11, status: "queued", headSha: "abc" }], "10", "abc")).toBeNull();
    expect(olderActiveRunForSha([{ id: 4, status: "pending", headSha: "abc" }], "10", "other")).toBeNull();
    expect(manualRunOwner({ user: "cuong", host: "box", pid: 9, nowMs: NOW })).toBe(
      "cuong@box:9:2026-10-18T22:00:00.000Z",
    );
    expect(manualRunOwner({ user: "cuong", host: "box", pid: 10, nowMs: NOW })).not.toBe(
      manualRunOwner({ user: "cuong", host: "box", pid: 9, nowMs: NOW }),
    );
    expect(wranglerD1ExecuteArgs(IMPORT_LOCK_QUERY, "out/sql/_lock.sql")).toEqual([
      "d1",
      "execute",
      "vn_wildfire",
      "--remote",
      "--json",
      "--command",
      IMPORT_LOCK_QUERY,
    ]);
    expect(wranglerD1ExecuteArgs("UPDATE pipeline_runs SET status = 'ok';", "out/sql/_lock.sql")).toContain(
      "--file=out/sql/_lock.sql",
    );
  });

  it("refuses --apply when Backfill status is null unless the flag is set", () => {
    const unknown = decide({ otherActiveBackfillRuns: null });
    expect(unknown.refusal).toContain("Refusing to apply event_daily_stats.");
    expect(unknown.refusal).toContain("Backfill and Deploy workflow status is unknown");
    expect(unknown.refusal).toContain("--i-checked-no-backfill");
    expect(unknown.warning).toBeNull();

    const flagged = decide({ otherActiveBackfillRuns: null, allowUncheckedBackfill: true });
    expect(flagged.refusal).toBeNull();
    expect(flagged.warning).toBe(UNCHECKED_BACKFILL_WARNING);

    const queued = decide({ otherActiveBackfillRuns: 1 });
    expect(queued.refusal).toContain("queued, waiting, requested, pending, or in progress");
    expect(queued.warning).toBeNull();
    const flaggedBusy = decide({ otherActiveBackfillRuns: 1, allowUncheckedBackfill: true });
    expect(flaggedBusy.refusal).toContain("queued, waiting, requested, pending, or in progress");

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
    const exactStart = new Date(NOW - IMPORT_LOCK_TTL_MS).toISOString();
    const exact: ImportLockRead = { parsed: true, row: { status: "running", detail: "backfill:run:1", startedAt: exactStart } };
    expect(planImportLockAcquire({ read: exact, detail: DETAIL, nowMs: NOW, otherActiveBackfillRuns: 0 })).toEqual({
      action: "takeover",
      cutoffIso: exactStart,
    });
    const younger: ImportLockRead = {
      parsed: true,
      row: { status: "running", detail: "backfill:run:1", startedAt: new Date(NOW - IMPORT_LOCK_TTL_MS + 1).toISOString() },
    };
    expect(planImportLockAcquire({ read: younger, detail: DETAIL, nowMs: NOW, otherActiveBackfillRuns: 0 }).action).toBe(
      "refuse",
    );
    expect(planImportLockAcquire({ read: { parsed: true, row: { status: "failed", detail: "x", startedAt: exactStart } }, detail: DETAIL, nowMs: NOW, otherActiveBackfillRuns: 0 }).action).toBe(
      "cas",
    );
    expect(planImportLockAcquire({ read: stale, detail: DETAIL, nowMs: NOW, otherActiveBackfillRuns: 0 })).toEqual({
      action: "takeover",
      cutoffIso: new Date(NOW - IMPORT_LOCK_TTL_MS).toISOString(),
    });
    expect(decide({ lock: stale, otherActiveBackfillRuns: null, allowUncheckedBackfill: true }).refusal).toContain(
      "stale",
    );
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

  it("parses real wrangler JSON: --file has no SELECT rows and --command does", () => {
    const file = readFileSync(fixturePath("test/fixtures/wrangler-d1-file.json"), "utf8");
    const command = readFileSync(fixturePath("test/fixtures/wrangler-d1-command.json"), "utf8");
    const empty = readFileSync(fixturePath("test/fixtures/wrangler-d1-command-empty.json"), "utf8");
    const wrangler = readFileSync(fixturePath("node_modules/wrangler/wrangler-dist/cli.js"), "utf8");
    expect(wrangler).toContain('"Total queries executed": num_queries');
    expect(isRemoteFileImportSummary(file)).toBe(true);
    expect(readImportLock(file).parsed).toBe(false);
    expect(() => readImportLockSelect(file)).toThrow(SELECT_RETURNED_NO_ROWS);
    expect(readImportLockSelect(command)).toEqual({
      parsed: true,
      row: { status: "running", detail: "backfill:run:9", startedAt: "2026-10-18T20:00:00.000Z" },
    });
    expect(readImportLockSelect(empty)).toEqual({ parsed: true, row: null });
    expect(isRemoteFileImportSummary(command)).toBe(false);
    expect(isRemoteFileImportSummary(empty)).toBe(false);
  });

  it("acquires only after a re-read shows this owner, and a --file SELECT is not a row", async () => {
    const calls: string[] = [];
    let selects = 0;
    const outcome = await acquireImportLock({
      detail: DETAIL,
      nowMs: NOW,
      otherActiveBackfillRuns: 0,
      execSql: async (sql) => {
        calls.push(sql);
        if (sql.startsWith("SELECT")) {
          selects += 1;
          if (selects === 1) return readFileSync(fixturePath("test/fixtures/wrangler-d1-command-empty.json"), "utf8");
          return JSON.stringify([
            {
              results: [{ status: "running", detail: DETAIL, started_at: "2026-10-18T22:00:00.000Z" }],
              success: true,
              meta: { changes: 0 },
            },
          ]);
        }
        return `[{"results":[{"Total queries executed":1}],"success":true,"meta":{"changes":0}}]`;
      },
    });
    expect(outcome).toBe("acquired");
    expect(calls.filter((sql) => sql.includes("status != 'running'"))).toHaveLength(1);
    expect(calls.at(-1)).toBe(IMPORT_LOCK_QUERY);
    expect(calls.some((sql) => sql.includes("NOT EXISTS"))).toBe(false);

    const takeover: string[] = [];
    let takeoverSelects = 0;
    const taken = await acquireImportLock({
      detail: DETAIL,
      nowMs: NOW,
      otherActiveBackfillRuns: 0,
      execSql: async (sql) => {
        takeover.push(sql);
        if (sql.startsWith("SELECT")) {
          takeoverSelects += 1;
          if (takeoverSelects === 1) {
            return `[{"results":[{"status":"running","detail":"backfill:run:1","started_at":"2026-10-18T19:00:00.000Z"}],"meta":{"changes":1}}]`;
          }
          return `[{"results":[{"status":"running","detail":${JSON.stringify(DETAIL)},"started_at":"2026-10-18T22:00:00.000Z"}],"meta":{"changes":0}}]`;
        }
        return `[{"meta":{"changes":0}}]`;
      },
    });
    expect(taken).toBe("acquired");
    expect(takeover[1]).toContain(":stale");
    expect(takeover[1]).toContain("2026-10-18T20:00:00.000Z");
    expect(takeover[2]).toContain("status != 'running'");
    expect(takeover.at(-1)).toBe(IMPORT_LOCK_QUERY);

    await expect(
      acquireImportLock({
        detail: DETAIL,
        nowMs: NOW,
        otherActiveBackfillRuns: 0,
        execSql: async (sql) => {
          if (sql.startsWith("SELECT")) return readFileSync(fixturePath("test/fixtures/wrangler-d1-command-empty.json"), "utf8");
          return `[{"meta":{"changes":1}}]`;
        },
      }),
    ).rejects.toThrow(/Another writer holds it/);

    let raced = 0;
    await expect(
      acquireImportLock({
        detail: DETAIL,
        nowMs: NOW,
        otherActiveBackfillRuns: 0,
        execSql: async (sql) => {
          if (sql.startsWith("SELECT")) {
            raced += 1;
            if (raced === 1) return readFileSync(fixturePath("test/fixtures/wrangler-d1-command-empty.json"), "utf8");
            return `[{"results":[{"status":"running","detail":"other@host:1:2026-10-18T22:00:00.000Z","started_at":"2026-10-18T22:00:00.000Z"}],"meta":{"changes":1}}]`;
          }
          return `[{"meta":{"changes":1}}]`;
        },
      }),
    ).rejects.toThrow(/Another writer holds it/);

    await expect(
      acquireImportLock({
        detail: DETAIL,
        nowMs: NOW,
        otherActiveBackfillRuns: 0,
        execSql: async (sql) => {
          if (sql.startsWith("SELECT")) return readFileSync(fixturePath("test/fixtures/wrangler-d1-file.json"), "utf8");
          return `[{"meta":{"changes":1}}]`;
        },
      }),
    ).rejects.toThrow(SELECT_RETURNED_NO_ROWS);

    let unreadable = 0;
    await expect(
      acquireImportLock({
        detail: DETAIL,
        nowMs: NOW,
        otherActiveBackfillRuns: 0,
        execSql: async (sql) => {
          if (sql.startsWith("SELECT")) {
            unreadable += 1;
            if (unreadable === 1) return readFileSync(fixturePath("test/fixtures/wrangler-d1-command-empty.json"), "utf8");
            return "not json";
          }
          return `[{"meta":{"changes":1}}]`;
        },
      }),
    ).rejects.toThrow(/could not be read after the write, so it is treated as held/);
  });

  it("releases another process by lock name or id and reports a miss", () => {
    const running = (detail: string, id = "42"): ImportLockRead => ({
      parsed: true,
      row: { status: "running", detail, startedAt: "2026-10-18T21:00:00.000Z", id },
    });
    const current = "cuong@box:99:2026-10-20T00:00:00.000Z";
    const other = "cuong@box:7:2026-10-18T22:00:00.000Z";
    expect(planHoldLockRelease({ read: running(current), currentDetail: current, owner: null, id: null })).toEqual({
      action: "release",
      detail: current,
      id: null,
    });
    const missed = planHoldLockRelease({ read: running(other), currentDetail: current, owner: null, id: null });
    expect(missed.action).toBe("none");
    if (missed.action === "none") expect(missed.message).toContain("Nothing was released");
    expect(planHoldLockRelease({ read: running(other), currentDetail: current, owner: other, id: null })).toEqual({
      action: "release",
      detail: other,
      id: null,
    });
    expect(planHoldLockRelease({ read: running(other, "42"), currentDetail: current, owner: null, id: "42" })).toEqual({
      action: "release",
      detail: other,
      id: "42",
    });
    const wrong = planHoldLockRelease({ read: running(other, "42"), currentDetail: current, owner: null, id: "9" });
    expect(wrong.action).toBe("none");
    if (wrong.action === "none") expect(wrong.message).toContain("Nothing was released");
    const free = planHoldLockRelease({
      read: { parsed: true, row: { status: "ok", detail: other, startedAt: null, id: "42" } },
      currentDetail: current,
      owner: other,
      id: null,
    });
    expect(free.action).toBe("none");
    if (free.action === "none") expect(free.message).toContain("Nothing was released");
    expect(planHoldLockRelease({ read: { parsed: false }, currentDetail: current, owner: other, id: null }).action).toBe("refuse");
  });

  it("releases this owner and requires --force for a different one", () => {
    const running = (detail: string): ImportLockRead => ({
      parsed: true,
      row: { status: "running", detail, startedAt: "2026-10-18T21:00:00.000Z" },
    });
    expect(planLockRelease({ read: { parsed: false }, owner: "a", force: true }).action).toBe("refuse");
    expect(planLockRelease({ read: FREE, owner: "a", force: false })).toEqual({ action: "none" });
    expect(
      planLockRelease({
        read: { parsed: true, row: { status: "failed", detail: "a", startedAt: null } },
        owner: "a",
        force: false,
      }),
    ).toEqual({ action: "none" });
    expect(planLockRelease({ read: running("cuong@box:9:2026-10-18T22:00:00.000Z"), owner: "cuong@box:9:2026-10-18T22:00:00.000Z", force: false })).toEqual({
      action: "release",
      detail: "cuong@box:9:2026-10-18T22:00:00.000Z",
    });
    const other = planLockRelease({ read: running("other@host:2:2026-10-18T22:00:00.000Z"), owner: "cuong@box:9:2026-10-18T22:00:00.000Z", force: false });
    expect(other.action).toBe("refuse");
    if (other.action === "refuse") expect(other.message).toContain("--force");
    expect(planLockRelease({ read: running("other@host:2:2026-10-18T22:00:00.000Z"), owner: "cuong@box:9:2026-10-18T22:00:00.000Z", force: true })).toEqual({
      action: "release",
      detail: "other@host:2:2026-10-18T22:00:00.000Z",
    });
    const first = manualRunOwner({ user: "cuong", host: "box", pid: 9, nowMs: NOW });
    const second = manualRunOwner({ user: "cuong", host: "box", pid: 10, nowMs: NOW });
    expect(
      planImportLockAcquire({
        read: running(first),
        detail: second,
        nowMs: NOW,
        otherActiveBackfillRuns: 0,
      }).action,
    ).toBe("refuse");
  });

  it("runs the release trap once on the first signal", async () => {
    const listeners = new Map<string, Array<() => void>>();
    const target = {
      on(event: string, listener: () => void) {
        const list = listeners.get(event) ?? [];
        list.push(listener);
        listeners.set(event, list);
      },
    };
    let calls = 0;
    let finish = () => {};
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    onProcessSignal(async () => {
      calls += 1;
      finish();
    }, target);
    expect(listeners.get("SIGINT")).toHaveLength(1);
    expect(listeners.get("SIGTERM")).toHaveLength(1);
    expect(listeners.get("SIGHUP")).toHaveLength(1);
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
      for (const listener of listeners.get(signal) ?? []) listener();
    }
    await done;
    expect(calls).toBe(1);
  });

  it("counts a queued run and returns null when gh is missing", async () => {
    const queued = await listBackfillRuns({
      repo: "sycu8/wildfire-map",
      token: "token",
      fetchImpl: async (url) => {
        const parsed = new URL(String(url));
        const status = parsed.searchParams.get("status");
        const backfill = parsed.pathname.includes("/backfill.yml/");
        return {
          ok: true,
          status: 200,
          json: async () => ({
            workflow_runs: backfill && status === "queued" ? [{ id: 7, status: "queued", head_sha: "abc" }] : [],
          }),
        };
      },
    });
    expect(countOtherActiveRuns(queued ?? [], null)).toBe(1);

    const pendingDeploy = await listBackfillRuns({
      repo: "sycu8/wildfire-map",
      token: "token",
      fetchImpl: async (url) => {
        const parsed = new URL(String(url));
        const deployPending = parsed.pathname.includes("/deploy.yml/") && parsed.searchParams.get("status") === "pending";
        return {
          ok: true,
          status: 200,
          json: async () => ({
            workflow_runs: deployPending ? [{ id: 8, status: "pending", head_sha: "def" }] : [],
          }),
        };
      },
    });
    expect(countOtherActiveRuns(pendingDeploy ?? [], null)).toBe(1);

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
    const releaser = readFileSync(fixturePath("scripts/release-import-lock.ts"), "utf8");
    const packageJson = readFileSync(fixturePath("package.json"), "utf8");
    const docs = readFileSync(join(fixturePath("."), "../docs/deploy.md"), "utf8");
    const workflow = readFileSync(join(fixturePath("."), "../.github/workflows/backfill.yml"), "utf8");
    const deploy = readFileSync(join(fixturePath("."), "../.github/workflows/deploy.yml"), "utf8");

    expect(loader.indexOf("await acquireImportLock(")).toBeLessThan(loader.indexOf("archive_downloaded"));
    expect(loader).toContain('releaseOnExit = outcome === "acquired"');
    expect(loader).toContain("releaseLockSql");
    expect(loader).not.toContain("importLockSql");
    expect(loader.indexOf("streamBackfill({")).toBeLessThan(loader.indexOf("await releaseHeld("));

    expect(rebuild).toContain("decideRebuildApply");
    expect(rebuild).toContain('"i-checked-no-backfill"');
    expect(rebuild).toContain("rebuild_apply_unchecked_backfill");
    expect(rebuild).toContain("acquireImportLock");
    expect(rebuild).toContain("process.exit(1)");
    expect(rebuild).toContain("detection_count");
    expect(rebuild).toContain("readImportLockSelect");
    expect(rebuild).toContain("wranglerD1ExecuteArgs");
    expect(rebuild).toContain("onProcessSignal");
    expect(rebuild).toContain("manualRunOwner");
    expect(rebuild).not.toContain("does not connect to D1");
    expect(rebuild).not.toContain("allowUnchecked ? 0");
    expect(rebuild.indexOf("decideRebuildApply({")).toBeLessThan(rebuild.indexOf("`--file=${file}`"));

    expect(loader).toContain("wranglerD1ExecuteArgs");
    expect(loader).toContain("onProcessSignal");
    expect(loader).toContain("manualRunOwner");

    expect(holder).toContain('command === "acquire"');
    expect(holder).toContain('command === "release"');
    expect(holder).toContain("planHoldLockRelease");
    expect(holder).toContain("--owner");
    expect(holder).toContain("--id");
    expect(holder).toContain("import_lock_release_missed");
    expect(holder).toContain("wranglerD1ExecuteArgs");
    expect(holder).toContain("onProcessSignal");
    expect(holder).toContain('value === "deploy"');
    expect(holder).not.toContain("workflow_dispatch");

    expect(releaser).toContain("readImportLockSelect");
    expect(releaser).toContain("planLockRelease");
    expect(releaser).toContain("--force");
    expect(packageJson).toContain('"lock:release"');

    expect(docs).toContain("Refusing to apply event_daily_stats.");
    expect(docs).toContain("30s, 60s, 120s, and 240s");
    expect(docs).toContain("d1-import");
    expect(docs).toContain("--i-checked-no-backfill");
    expect(docs).toContain("2 hours");
    expect(docs).toContain("pending");
    expect(docs).toContain("--command");
    expect(docs).toContain("user@host:pid:timestamp");
    expect(docs).toContain("npm run lock:release -- --owner <id>");
    expect(docs).toContain("--force");
    expect(docs).toContain("GH_TOKEN");
    expect(docs).toContain("meta.changes");
    expect(docs).toContain("npm run rebuild:daily-stats -- --apply");
    expect(docs).not.toContain("npm run fill-filter -- --apply");
    expect(docs).not.toContain("This does not connect to D1. Tech Assistant applies the files after merge.");
    expect(docs).not.toContain("done < out/sql/fill-filter");
    expect(docs).not.toContain("done < out/sql/rebuild-daily-stats");
    expect(docs).not.toContain("gh workflow run");

    expect(workflow.indexOf("hold-import-lock.ts acquire")).toBeLessThan(workflow.indexOf("migrations apply"));
    expect(workflow.indexOf("migrations apply")).toBeLessThan(workflow.indexOf("hold-import-lock.ts release"));
    expect(workflow.indexOf("GH_TOKEN: ${{ github.token }}")).toBeLessThan(workflow.indexOf("hold-import-lock.ts acquire"));
    expect(workflow).toContain("always() && steps.import-lock.outcome != 'skipped'");
    expect(workflow).toContain("actions: read");
    expect(workflow).toContain("::notice title=Backfill workflow file::");
    expect(workflow).toContain("::notice title=Backfill run list unavailable::");
    expect(workflow).toContain("::error::An older Backfill run");
    expect(workflow).toContain("This newer run stops so the older run is not failed.");
    expect(workflow).toContain("(.id | tonumber) < ($self | tonumber)");
    expect(workflow).toContain("for status in in_progress queued waiting requested pending");
    expect(workflow).not.toContain("gh workflow run");

    expect(deploy.indexOf("hold-import-lock.ts acquire --role deploy")).toBeLessThan(deploy.indexOf("migrations apply"));
    expect(deploy.indexOf("migrations apply")).toBeLessThan(deploy.indexOf("hold-import-lock.ts release --status ok --role deploy"));
    expect(deploy).toContain("GH_TOKEN: ${{ github.token }}");
    expect(deploy).toContain("actions: read");
    expect(deploy).toContain("Skipping deploy: github.sha");
    expect(deploy).toContain("always() && steps.import-lock.outcome != 'skipped'");
  });
});
