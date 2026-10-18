import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs, promisify } from "node:util";
import {
  acquireImportLock,
  lockDetail,
  otherActiveBackfillCount,
  releaseLockSql,
} from "../src/backfill/import-lock.ts";
import { withWranglerRetry, wranglerFailureText } from "../src/backfill/wrangler-retry.ts";
import { log } from "../src/log.ts";

/**
 * Workflow holder for the shared D1 import lock.
 * `acquire` runs before migrations. `release` runs even when a later step fails.
 * This file does not start a workflow.
 */
const exec = promisify(execFile);
const command = process.argv[2];
const { values } = parseArgs({
  args: process.argv.slice(3),
  options: {
    status: { type: "string", default: "ok" },
  },
  strict: true,
});

const detail = lockDetail("backfill", process.env.GITHUB_RUN_ID ?? null);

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
        "GitHub Backfill status could not be read. A free lock can still be taken. A stale lock will not be taken over.",
    });
  }
  const outcome = await acquireImportLock({
    execSql: execLockSql,
    detail,
    nowMs: Date.now(),
    otherActiveBackfillRuns: count,
  });
  log("info", "import_lock_acquire", { outcome, detail });
} else if (command === "release") {
  const status = values.status === "failed" ? "failed" : "ok";
  await withWranglerRetry(() => execLockSql(releaseLockSql(detail, status, new Date().toISOString())), { retry: true });
  log("info", "import_lock_release", { status, detail });
} else {
  console.error("Usage: hold-import-lock.ts <acquire|release> [--status ok|failed]");
  process.exit(1);
}

async function ghApi(apiPath: string): Promise<string> {
  const { stdout } = await exec("gh", ["api", apiPath], { maxBuffer: 8 * 1024 * 1024 });
  return stdout;
}

async function execLockSql(sql: string): Promise<string> {
  const path = join("out", "sql", "_lock.sql");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, sql);
  try {
    const { stdout, stderr } = await exec(
      "npx",
      ["wrangler", "d1", "execute", "vn_wildfire", "--remote", "--json", `--file=${path}`],
      { maxBuffer: 64 * 1024 * 1024 },
    );
    return `${stdout}\n${stderr}`;
  } catch (error) {
    throw new Error(wranglerFailureText(error));
  }
}
