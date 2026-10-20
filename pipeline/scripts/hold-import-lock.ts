import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import { dirname, join } from "node:path";
import { parseArgs, promisify } from "node:util";
import {
  acquireImportLock,
  HOLD_LOCK_QUERY,
  lockDetail,
  manualRunOwner,
  onProcessSignal,
  otherActiveBackfillCount,
  planHoldLockRelease,
  readImportLockSelect,
  releaseLockByIdSql,
  releaseLockSql,
  wranglerD1ExecuteArgs,
  type ImportLockOwner,
} from "../src/backfill/import-lock.ts";
import { withWranglerRetry, wranglerFailureText } from "../src/backfill/wrangler-retry.ts";
import { log } from "../src/log.ts";

/**
 * Workflow holder for the shared D1 import lock.
 * `acquire` runs before migrations. `release` runs when that step ran, including after a later failure.
 * This file does not start a workflow.
 */
const exec = promisify(execFile);
const command = process.argv[2];
const { values } = parseArgs({
  args: process.argv.slice(3),
  options: {
    status: { type: "string", default: "ok" },
    role: { type: "string", default: "backfill" },
    owner: { type: "string" },
    id: { type: "string" },
  },
  strict: true,
});

const role = lockRole(values.role);
const runId = process.env.GITHUB_RUN_ID;
const detail = runId
  ? lockDetail(role, runId)
  : manualRunOwner({ user: os.userInfo().username, host: os.hostname(), pid: process.pid, nowMs: Date.now() });

let releaseOnExit = false;
onProcessSignal(async () => {
  if (!releaseOnExit) return;
  await execLockSql(releaseLockSql(detail, "failed", new Date().toISOString()));
});

if (command === "acquire") {
  const count = await otherActiveBackfillCount({
    repo: process.env.GITHUB_REPOSITORY || "sycu8/wildfire-map",
    token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN || null,
    ownRunId: process.env.GITHUB_RUN_ID ?? null,
    ghApi,
  });
  if (count == null) {
    log("warn", "backfill_status_unknown", {
      message:
        "GitHub Backfill and Deploy status could not be read. A free lock can still be taken. A stale lock will not be taken over.",
    });
  }
  const outcome = await acquireImportLock({
    execSql: execLockSql,
    detail,
    nowMs: Date.now(),
    otherActiveBackfillRuns: count,
  });
  releaseOnExit = outcome === "acquired";
  log("info", "import_lock_acquire", { outcome, owner: detail, role });
} else if (command === "release") {
  const status = values.status === "failed" ? "failed" : "ok";
  const ownerFlag = values.owner ?? null;
  const idFlag = values.id ?? null;
  const before = readImportLockSelect(await execLockSql(HOLD_LOCK_QUERY));
  const plan = planHoldLockRelease({ read: before, currentDetail: detail, owner: ownerFlag, id: idFlag });
  if (plan.action === "refuse") {
    console.error(plan.message);
    process.exit(1);
  }
  if (plan.action === "none") {
    log("warn", "import_lock_release_missed", { owner: ownerFlag ?? detail, id: idFlag, message: plan.message });
    console.error(plan.message);
    const missedHeldLock = before.parsed && before.row?.status === "running";
    process.exit(missedHeldLock || ownerFlag || idFlag ? 1 : 0);
  }
  const nowIso = new Date().toISOString();
  const sql = plan.id ? releaseLockByIdSql(plan.id, status, nowIso) : releaseLockSql(plan.detail ?? "", status, nowIso);
  await withWranglerRetry(() => execLockSql(sql), { retry: true });
  const after = readImportLockSelect(await execLockSql(HOLD_LOCK_QUERY));
  const still =
    !after.parsed ||
    (after.row?.status === "running" &&
      ((plan.id != null && String(after.row.id ?? "") === plan.id) || (plan.id == null && after.row.detail === plan.detail)));
  if (still) {
    const message = "Nothing was released. The lock is still running.";
    log("warn", "import_lock_release_missed", { owner: plan.detail, id: plan.id, message });
    console.error(message);
    process.exit(1);
  }
  log("info", "import_lock_release", { status, owner: plan.detail, id: plan.id, role });
} else {
  console.error(
    "Usage: hold-import-lock.ts <acquire|release> [--status ok|failed] [--role backfill|deploy] [--owner <lock name>] [--id <pipeline_runs id>]",
  );
  process.exit(1);
}

function lockRole(value: string): ImportLockOwner {
  if (value === "backfill" || value === "deploy" || value === "rebuild-daily-stats") return value;
  throw new Error(`--role must be backfill or deploy, got ${value}`);
}

async function ghApi(apiPath: string): Promise<string> {
  const { stdout } = await exec("gh", ["api", apiPath], { maxBuffer: 8 * 1024 * 1024 });
  return stdout;
}

async function execLockSql(sql: string): Promise<string> {
  const path = join("out", "sql", "_lock.sql");
  const args = wranglerD1ExecuteArgs(sql, path);
  if (args.some((arg) => arg.startsWith("--file="))) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, sql);
  }
  try {
    const { stdout, stderr } = await exec("npx", ["wrangler", ...args], { maxBuffer: 64 * 1024 * 1024 });
    return `${stdout}\n${stderr}`;
  } catch (error) {
    throw new Error(wranglerFailureText(error));
  }
}
