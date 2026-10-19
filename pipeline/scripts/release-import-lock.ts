import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs, promisify } from "node:util";
import {
  IMPORT_LOCK_QUERY,
  planLockRelease,
  readImportLockSelect,
  releaseLockSql,
  wranglerD1ExecuteArgs,
} from "../src/backfill/import-lock.ts";
import { wranglerFailureText } from "../src/backfill/wrangler-retry.ts";
import { log } from "../src/log.ts";

/**
 * Release a stuck D1 import lock by owner id.
 * `npm run lock:release -- --owner <id>` releases that owner.
 * Releasing a different holder requires `--force`.
 */
const exec = promisify(execFile);
const { values } = parseArgs({
  options: {
    owner: { type: "string" },
    force: { type: "boolean", default: false },
  },
  strict: true,
});

if (!values.owner) {
  console.error("Usage: npm run lock:release -- --owner <id> [--force]");
  process.exit(1);
}

const text = await execLockSql(IMPORT_LOCK_QUERY);
const plan = planLockRelease({ read: readImportLockSelect(text), owner: values.owner, force: values.force });
if (plan.action === "refuse") {
  console.error(plan.message);
  process.exit(1);
}
if (plan.action === "none") {
  log("info", "import_lock_release_skipped", { owner: values.owner, reason: "no running lock" });
} else {
  await execLockSql(releaseLockSql(plan.detail, "failed", new Date().toISOString()));
  log("info", "import_lock_release", { status: "failed", owner: plan.detail, force: values.force });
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
