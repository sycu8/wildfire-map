import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs, promisify } from "node:util";
import {
  IMPORT_LOCK_QUERY,
  backfillRunsUrl,
  importLockSql,
  inProgressCount,
  rebuildApplyDecision,
} from "../src/backfill/import-lock.ts";
import { isRemoteD1Execute, withWranglerRetry, wranglerFailureText } from "../src/backfill/wrangler-retry.ts";
import { BACKFILL_START_YEAR } from "../src/config.ts";
import { addUtcDays, rebuildBatches } from "../src/export/vietnam-stats.ts";

/**
 * Write idempotent SQL that rebuilds event_daily_stats from Vietnam detections.
 * `--apply` loads those files into remote D1. It refuses while a Backfill
 * workflow run is in progress, while the shared D1 import lock is held, or
 * while D1 is already processing a long-running import.
 */
const exec = promisify(execFile);
const tomorrow = addUtcDays(new Date().toISOString().slice(0, 10), 1);
const { values } = parseArgs({
  options: {
    from: { type: "string", default: `${BACKFILL_START_YEAR}-01-01` },
    to: { type: "string", default: tomorrow },
    "batch-days": { type: "string", default: "31" },
    out: { type: "string", default: "out/sql/rebuild-daily-stats" },
    apply: { type: "boolean", default: false },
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
  const refusal = await rebuildApplyDecision({
    probe: () => wranglerOnce(["d1", "execute", "vn_wildfire", "--remote", "--json", "--command", "SELECT 1"]),
    readLock: () => wranglerOnce(["d1", "execute", "vn_wildfire", "--remote", "--json", "--command", IMPORT_LOCK_QUERY]),
    backfillRunsInProgress,
  });
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
  const started = new Date().toISOString();
  await runSql(importLockSql({ owner: "rebuild-daily-stats", status: "running", startedAt: started, finishedAt: started }));
  try {
    for (const file of paths) {
      await wrangler(["d1", "execute", "vn_wildfire", "--remote", `--file=${file}`]);
    }
    await runSql(importLockSql({ owner: "rebuild-daily-stats", status: "ok", startedAt: started, finishedAt: new Date().toISOString() }));
    console.log(JSON.stringify({ event: "rebuild_daily_stats_applied", files: paths.length }));
  } catch (error) {
    await runSql(
      importLockSql({ owner: "rebuild-daily-stats", status: "failed", startedAt: started, finishedAt: new Date().toISOString() }),
    ).catch(() => undefined);
    console.error(error instanceof Error ? error.message : "apply failed");
    process.exit(1);
  }
}

async function backfillRunsInProgress(): Promise<number | null> {
  const repo = process.env.GITHUB_REPOSITORY || "sycu8/wildfire-map";
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) {
    const response = await fetch(backfillRunsUrl(repo), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "vn-wildfire-pipeline",
      },
    });
    if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for the Backfill workflow.`);
    return inProgressCount(await response.json());
  }
  try {
    const { stdout } = await exec("gh", ["api", `repos/${repo}/actions/workflows/backfill.yml/runs?status=in_progress&per_page=5`]);
    return inProgressCount(JSON.parse(stdout));
  } catch {
    return null;
  }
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

async function runSql(sql: string): Promise<void> {
  const path = join(values.out, "_lock.sql");
  writeFileSync(path, sql);
  await wrangler(["d1", "execute", "vn_wildfire", "--remote", `--file=${path}`]);
}
