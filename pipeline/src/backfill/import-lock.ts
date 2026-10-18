import { sqlString } from "../export/sql.ts";
import { parseWranglerJsonArray } from "./remote.ts";
import { isLongRunningImport } from "./wrangler-retry.ts";

/** One row both the Backfill workflow and `rebuild:daily-stats --apply` write. */
export const IMPORT_LOCK_JOB = "d1-import";
export const IMPORT_LOCK_SOURCE = "lock";

export const IMPORT_LOCK_QUERY =
  "SELECT status, detail, started_at FROM pipeline_runs WHERE job = 'd1-import' AND source = 'lock' ORDER BY id DESC LIMIT 1";

export type ImportLockOwner = "backfill" | "rebuild-daily-stats";

export function importLockSql(input: {
  owner: ImportLockOwner;
  status: "running" | "ok" | "failed";
  startedAt: string;
  finishedAt: string;
}): string {
  return `INSERT INTO pipeline_runs (job, source, started_at, finished_at, status, detail)
VALUES ('${IMPORT_LOCK_JOB}', '${IMPORT_LOCK_SOURCE}', ${sqlString(input.startedAt)}, ${sqlString(input.finishedAt)}, ${sqlString(input.status)}, ${sqlString(input.owner)});
`;
}

export interface ImportLockRow {
  status: string;
  detail: string | null;
  startedAt: string | null;
}

/** Newest lock row from `wrangler d1 execute --json`, or null when none exists. */
export function latestImportLock(text: string): ImportLockRow | null {
  const parsed = parseWranglerJsonArray(text);
  if (!Array.isArray(parsed)) return null;
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const results = (item as { results?: unknown }).results;
    if (!Array.isArray(results) || results.length === 0) continue;
    const row = results[0];
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    return {
      status: typeof record.status === "string" ? record.status : "",
      detail: typeof record.detail === "string" ? record.detail : null,
      startedAt: typeof record.started_at === "string" ? record.started_at : null,
    };
  }
  return null;
}

export function backfillRunsUrl(repo: string): string {
  return `https://api.github.com/repos/${repo}/actions/workflows/backfill.yml/runs?status=in_progress&per_page=5`;
}

export function inProgressCount(body: unknown): number {
  if (!body || typeof body !== "object") return 0;
  const record = body as { total_count?: unknown; workflow_runs?: unknown };
  if (typeof record.total_count === "number") return record.total_count;
  if (Array.isArray(record.workflow_runs)) return record.workflow_runs.length;
  return 0;
}

/**
 * Why `--apply` must stop, or null when the import lock is free.
 * `backfillRunsInProgress` null means the GitHub check was not available.
 */
export function rebuildApplyRefusal(input: {
  lock: ImportLockRow | null;
  importOutput: string;
  backfillRunsInProgress: number | null;
}): string | null {
  const parts: string[] = [];
  if (input.backfillRunsInProgress != null && input.backfillRunsInProgress > 0) {
    parts.push(`A Backfill workflow run is in progress (${input.backfillRunsInProgress}).`);
  }
  if (input.lock?.status === "running") {
    const who = input.lock.detail ?? "an unknown owner";
    const since = input.lock.startedAt ? ` since ${input.lock.startedAt}` : "";
    parts.push(`A D1 import lock is held by ${who}${since}.`);
  }
  if (isLongRunningImport(input.importOutput)) {
    parts.push("D1 is currently processing a long-running import.");
  }
  if (parts.length === 0) return null;
  return `Refusing to apply event_daily_stats. ${parts.join(" ")} This command does not start another import.`;
}

export async function rebuildApplyDecision(deps: {
  probe: () => Promise<string>;
  readLock: () => Promise<string>;
  backfillRunsInProgress: () => Promise<number | null>;
}): Promise<string | null> {
  let importOutput = "";
  try {
    importOutput = await deps.probe();
  } catch (error) {
    importOutput = error instanceof Error ? error.message : String(error);
  }
  let lock: ImportLockRow | null = null;
  if (!isLongRunningImport(importOutput)) {
    try {
      lock = latestImportLock(await deps.readLock());
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (!isLongRunningImport(text)) throw error;
      importOutput = text;
    }
  }
  let runs: number | null;
  try {
    runs = await deps.backfillRunsInProgress();
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return `Refusing to apply event_daily_stats. Could not check whether a Backfill workflow run is in progress. ${text}`;
  }
  return rebuildApplyRefusal({ lock, importOutput, backfillRunsInProgress: runs });
}
