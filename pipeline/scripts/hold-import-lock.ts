import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import { dirname, join } from "node:path";
import { parseArgs, promisify } from "node:util";
import {
  acquireImportLock,
  lockDetail,
  manualRunOwner,
  onProcessSignal,
  otherActiveBackfillCount,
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
  await withWranglerRetry(() => execLockSql(releaseLockSql(detail, status, new Date().toISOString())), { retry: true });
  log("info", "import_lock_release", { status, owner: detail, role });
} else {
  console.error("Usage: hold-import-lock.ts <acquire|release> [--status ok|failed] [--role backfill|deploy]");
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
