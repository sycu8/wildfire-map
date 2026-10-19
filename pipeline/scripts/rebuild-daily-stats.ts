import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { parseArgs, promisify } from "node:util";
import {
  IMPORT_LOCK_QUERY,
  UNCHECKED_BACKFILL_WARNING,
  acquireImportLock,
  decideRebuildApply,
  lockDetail,
  manualRunOwner,
  onProcessSignal,
  otherActiveBackfillCount,
  readImportLockSelect,
  releaseLockSql,
  wranglerD1ExecuteArgs,
} from "../src/backfill/import-lock.ts";
import { isRemoteD1Execute, withWranglerRetry, wranglerFailureText } from "../src/backfill/wrangler-retry.ts";
import { BACKFILL_START_YEAR } from "../src/config.ts";
import { addUtcDays, rebuildBatches, rebuildFinalSql, vietnamDay } from "../src/export/vietnam-stats.ts";

/**
 * Write idempotent SQL that rebuilds event_daily_stats from Vietnam detections.
 * `--apply` loads every path in `paths` into remote D1 while the shared import
 * lock is held. It refuses when Backfill status is null or unknown.
 * `--i-checked-no-backfill` is the only opt-out, and it does not bypass a
 * known active run, a held or unreadable lock, or a long-running import.
 *
 * #27 appends one last file to this list: fire_events.detection_count and
 * province_daily_coverage. Keep that file in `paths` and in order.txt so
 * `--apply` loads it under the same lock. The default end is the next
 * Asia/Ho_Chi_Minh day.
 */
const exec = promisify(execFile);
const tomorrow = addUtcDays(vietnamDay(Date.now()), 1);
const { values } = parseArgs({
  options: {
    from: { type: "string", default: `${BACKFILL_START_YEAR}-01-01` },
    to: { type: "string", default: tomorrow },
    "batch-days": { type: "string", default: "31" },
    out: { type: "string", default: "out/sql/rebuild-daily-stats" },
    apply: { type: "boolean", default: false },
    "i-checked-no-backfill": { type: "boolean", default: false },
  },
});

const batchDays = Number(values["batch-days"]);
const batches = rebuildBatches(values.from, values.to, batchDays);
mkdirSync(values.out, { recursive: true });
const paths: string[] = [];
batches.forEach((batch, index) => {
  const name = `${String(index + 1).padStart(4, "0")}.sql`;
  const relative = join(values.out, name);
  writeFileSync(relative, batch.sql);
  paths.push(relative);
});
const countName = `${String(paths.length + 1).padStart(4, "0")}.sql`;
const countPath = join(values.out, countName);
writeFileSync(countPath, rebuildFinalSql(values.from, values.to));
paths.push(countPath);
const order = join(values.out, "order.txt");
writeFileSync(order, `${paths.join("\n")}\n`);
console.log(
  JSON.stringify({
    event: "rebuild_daily_stats_wrote",
    files: paths.length,
    from: values.from,
    to: values.to,
    order,
    apply: values.apply,
  }),
);

if (values.apply) {
  await applyRebuild(paths);
}

async function applyRebuild(files: string[]): Promise<void> {
  const runId = process.env.GITHUB_RUN_ID;
  const detail = runId
    ? lockDetail("rebuild-daily-stats", runId)
    : manualRunOwner({ user: os.userInfo().username, host: os.hostname(), pid: process.pid, nowMs: Date.now() });
  const allowUnchecked = values["i-checked-no-backfill"];
  const runs = await otherActiveBackfillCount({
    repo: process.env.GITHUB_REPOSITORY || "sycu8/wildfire-map",
    token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN || null,
    ownRunId: process.env.GITHUB_RUN_ID ?? null,
    ghApi,
  });
  if ((runs == null && !allowUnchecked) || (runs != null && runs > 0)) {
    const early = decideRebuildApply({
      lock: { parsed: true, row: null },
      importOutput: "",
      otherActiveBackfillRuns: runs,
      allowUncheckedBackfill: allowUnchecked,
      nowMs: Date.now(),
      detail,
    });
    console.error(early.refusal);
    process.exit(1);
  }

  let importOutput = "";
  try {
    importOutput = await wranglerOnce(["d1", "execute", "vn_wildfire", "--remote", "--json", "--command", "SELECT 1"]);
  } catch (error) {
    importOutput = error instanceof Error ? error.message : String(error);
  }
  let lockText = "";
  try {
    lockText = await wranglerOnce(["d1", "execute", "vn_wildfire", "--remote", "--json", "--command", IMPORT_LOCK_QUERY]);
  } catch (error) {
    lockText = error instanceof Error ? error.message : String(error);
  }
  const decision = decideRebuildApply({
    lock: readImportLockSelect(lockText),
    importOutput,
    otherActiveBackfillRuns: runs,
    allowUncheckedBackfill: allowUnchecked,
    nowMs: Date.now(),
    detail,
  });
  if (decision.refusal) {
    console.error(decision.refusal);
    process.exit(1);
  }
  if (decision.warning) {
    console.error(decision.warning);
    console.log(
      JSON.stringify({
        level: "warn",
        event: "rebuild_apply_unchecked_backfill",
        flag: "--i-checked-no-backfill",
        message: UNCHECKED_BACKFILL_WARNING,
      }),
    );
  }

  let held: "acquired" | "already-ours" | null = null;
  let released = false;
  let exitCode = 0;
  const releaseHeld = async (status: "ok" | "failed"): Promise<void> => {
    if (released || held !== "acquired") return;
    released = true;
    const sql = releaseLockSql(detail, status, new Date().toISOString());
    await wrangler(wranglerD1ExecuteArgs(sql, writeLockFile(sql)));
  };
  onProcessSignal(() => releaseHeld("failed"));
  try {
    held = await acquireImportLock({
      execSql: execLockSql,
      detail,
      nowMs: Date.now(),
      otherActiveBackfillRuns: runs,
    });
    console.log(JSON.stringify({ event: "import_lock_acquire", outcome: held, owner: detail }));
    for (const file of files) {
      await wrangler(["d1", "execute", "vn_wildfire", "--remote", `--file=${file}`]);
    }
    console.log(JSON.stringify({ event: "rebuild_daily_stats_applied", files: files.length }));
  } catch (error) {
    exitCode = 1;
    console.error(error instanceof Error ? error.message : "apply failed");
  } finally {
    try {
      await releaseHeld(exitCode === 0 ? "ok" : "failed");
    } catch (error) {
      exitCode = 1;
      console.error(error instanceof Error ? error.message : "could not release the D1 import lock");
    }
  }
  if (exitCode !== 0) process.exit(exitCode);
}

async function ghApi(apiPath: string): Promise<string> {
  const { stdout } = await exec("gh", ["api", apiPath], { maxBuffer: 8 * 1024 * 1024 });
  return stdout;
}

function writeLockFile(sql: string): string {
  const path = join(values.out, "_lock.sql");
  writeFileSync(path, sql);
  return path;
}

async function execLockSql(sql: string): Promise<string> {
  const path = writeLockFile(sql);
  return wranglerOnce(wranglerD1ExecuteArgs(sql, path));
}

async function wranglerOnce(args: string[]): Promise<string> {
  try {
    const { stdout, stderr } = await exec("npx", ["wrangler", ...args], { maxBuffer: 64 * 1024 * 1024 });
    return `${stdout}\n${stderr}`;
  } catch (error) {
    throw new Error(wranglerFailureText(error));
  }
}

async function wrangler(args: string[]): Promise<string> {
  return withWranglerRetry(() => wranglerOnce(args), { retry: isRemoteD1Execute(args) });
}
