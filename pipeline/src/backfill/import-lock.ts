import { sqlString } from "../export/sql.ts";
import { parseWranglerJsonArray } from "./remote.ts";
import { isLongRunningImport } from "./wrangler-retry.ts";

/** One row the Backfill workflow and `rebuild:daily-stats --apply` share. */
export const IMPORT_LOCK_JOB = "d1-import";
export const IMPORT_LOCK_SOURCE = "lock";

/** A running lock older than this can be taken only when no Backfill run is active. */
export const IMPORT_LOCK_TTL_MS = 2 * 60 * 60 * 1000;

export const BACKFILL_ACTIVE_STATUSES = ["in_progress", "queued", "waiting", "requested"] as const;

export const IMPORT_LOCK_QUERY =
  "SELECT status, detail, started_at FROM pipeline_runs WHERE job = 'd1-import' AND source = 'lock' ORDER BY id DESC LIMIT 1";

export const UNCHECKED_BACKFILL_WARNING =
  "WARNING: --i-checked-no-backfill: GitHub Backfill status was not checked. You said no Backfill run is queued, waiting, requested, or in progress. This apply will continue.";

export const FILL_FILTER_LOOP_WARNING =
  "Do not apply fill-filter with a bare wrangler --file loop. Use npm run fill-filter -- --apply so the D1 import lock and the Backfill status check run first.";

export type ImportLockOwner = "backfill" | "rebuild-daily-stats";

export function lockDetail(owner: ImportLockOwner, runId: string | null): string {
  return runId ? `${owner}:run:${runId}` : owner;
}

export interface ImportLockRow {
  status: string;
  detail: string | null;
  startedAt: string | null;
}

export type ImportLockRead = { parsed: true; row: ImportLockRow | null } | { parsed: false };

/** An unparsable payload is locked. An empty result list is a free lock. */
export function readImportLock(text: string): ImportLockRead {
  const parsed = parseWranglerJsonArray(text);
  if (!Array.isArray(parsed)) return { parsed: false };
  for (const item of parsed) {
    if (!item || typeof item !== "object") return { parsed: false };
    const results = (item as { results?: unknown }).results;
    if (!Array.isArray(results)) return { parsed: false };
    if (results.length === 0) continue;
    const row = results[0];
    if (!row || typeof row !== "object") return { parsed: false };
    const record = row as Record<string, unknown>;
    if (typeof record.status !== "string") return { parsed: false };
    return {
      parsed: true,
      row: {
        status: record.status,
        detail: typeof record.detail === "string" ? record.detail : null,
        startedAt: typeof record.started_at === "string" ? record.started_at : null,
      },
    };
  }
  return { parsed: true, row: null };
}

export function wranglerChanges(text: string): number | null {
  const parsed = parseWranglerJsonArray(text);
  if (!Array.isArray(parsed)) return null;
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const changes = (item as { meta?: { changes?: unknown } }).meta?.changes;
    if (typeof changes === "number") return changes;
  }
  return null;
}

export function backfillRunsUrl(repo: string, status: (typeof BACKFILL_ACTIVE_STATUSES)[number]): string {
  return `https://api.github.com/repos/${repo}/actions/workflows/backfill.yml/runs?status=${status}&per_page=100`;
}

type RunListResponse = { ok: boolean; status: number; json: () => Promise<unknown> };

/**
 * Active Backfill runs, or null when the list cannot be read.
 * Null is unknown: `--apply` refuses, and a stale lock is not taken over.
 * An HTTP error, a missing token, and a missing `gh` login are all unknown.
 */
export async function listBackfillRuns(input: {
  repo: string;
  token: string | null;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<RunListResponse>;
  ghApi?: (apiPath: string) => Promise<string>;
}): Promise<BackfillRunRef[] | null> {
  try {
    const bodies: unknown[] = [];
    if (input.token) {
      const fetchImpl = input.fetchImpl ?? fetch;
      for (const status of BACKFILL_ACTIVE_STATUSES) {
        const response = await fetchImpl(backfillRunsUrl(input.repo, status), {
          headers: {
            Authorization: `Bearer ${input.token}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "vn-wildfire-pipeline",
          },
        });
        if (!response.ok) return null;
        bodies.push(await response.json());
      }
    } else if (input.ghApi) {
      for (const status of BACKFILL_ACTIVE_STATUSES) {
        const text = await input.ghApi(
          `repos/${input.repo}/actions/workflows/backfill.yml/runs?status=${status}&per_page=100`,
        );
        bodies.push(JSON.parse(text));
      }
    } else {
      return null;
    }
    const runs: BackfillRunRef[] = [];
    for (const body of bodies) {
      const parsed = runsFromGithubBody(body);
      if (!parsed) return null;
      runs.push(...parsed);
    }
    return runs;
  } catch {
    return null;
  }
}

export async function otherActiveBackfillCount(input: {
  repo: string;
  token: string | null;
  ownRunId: string | null;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<RunListResponse>;
  ghApi?: (apiPath: string) => Promise<string>;
}): Promise<number | null> {
  const runs = await listBackfillRuns(input);
  if (!runs) return null;
  return countOtherActiveRuns(runs, input.ownRunId);
}

export interface BackfillRunRef {
  id: number;
  status: string;
  headSha: string | null;
}

/** null when the payload is not a workflow run list. */
export function runsFromGithubBody(body: unknown): BackfillRunRef[] | null {
  if (!body || typeof body !== "object") return null;
  const runs = (body as { workflow_runs?: unknown }).workflow_runs;
  if (!Array.isArray(runs)) return null;
  const parsed: BackfillRunRef[] = [];
  for (const run of runs) {
    if (!run || typeof run !== "object") return null;
    const id = (run as { id?: unknown }).id;
    const status = (run as { status?: unknown }).status;
    const headSha = (run as { head_sha?: unknown }).head_sha;
    if (typeof id !== "number" || typeof status !== "string") return null;
    parsed.push({ id, status, headSha: typeof headSha === "string" ? headSha : null });
  }
  return parsed;
}

export function countOtherActiveRuns(runs: readonly BackfillRunRef[], ownRunId: string | null): number {
  const active = new Set<string>(BACKFILL_ACTIVE_STATUSES);
  return runs.filter((run) => active.has(run.status) && String(run.id) !== ownRunId).length;
}

/** Another active run whose head is this commit. Used when a queued workflow file checks out a newer tree. */
export function otherActiveRunForSha(runs: readonly BackfillRunRef[], ownRunId: string | null, sha: string): number | null {
  const active = new Set<string>(BACKFILL_ACTIVE_STATUSES);
  const hit = runs.find((run) => active.has(run.status) && run.headSha === sha && String(run.id) !== ownRunId);
  return hit ? hit.id : null;
}

export function casUpdateLockSql(detail: string, nowIso: string): string {
  return `UPDATE pipeline_runs
SET status = 'running', started_at = ${sqlString(nowIso)}, finished_at = ${sqlString(nowIso)}, detail = ${sqlString(detail)}
WHERE id = (
  SELECT id FROM pipeline_runs
  WHERE job = '${IMPORT_LOCK_JOB}' AND source = '${IMPORT_LOCK_SOURCE}'
  ORDER BY id DESC LIMIT 1
)
AND status != 'running';
`;
}

export function insertLockIfFreeSql(detail: string, nowIso: string): string {
  return `INSERT INTO pipeline_runs (job, source, started_at, finished_at, status, detail)
SELECT '${IMPORT_LOCK_JOB}', '${IMPORT_LOCK_SOURCE}', ${sqlString(nowIso)}, ${sqlString(nowIso)}, 'running', ${sqlString(detail)}
WHERE NOT EXISTS (
  SELECT 1 FROM pipeline_runs
  WHERE job = '${IMPORT_LOCK_JOB}' AND source = '${IMPORT_LOCK_SOURCE}' AND status = 'running'
);
`;
}

export function failStaleLockSql(nowIso: string, cutoffIso: string): string {
  return `UPDATE pipeline_runs
SET status = 'failed', finished_at = ${sqlString(nowIso)}, detail = COALESCE(detail, '') || ':stale'
WHERE job = '${IMPORT_LOCK_JOB}' AND source = '${IMPORT_LOCK_SOURCE}'
  AND status = 'running'
  AND started_at <= ${sqlString(cutoffIso)};
`;
}

export function releaseLockSql(detail: string, status: "ok" | "failed", nowIso: string): string {
  return `UPDATE pipeline_runs
SET status = ${sqlString(status)}, finished_at = ${sqlString(nowIso)}
WHERE job = '${IMPORT_LOCK_JOB}' AND source = '${IMPORT_LOCK_SOURCE}'
  AND status = 'running'
  AND detail = ${sqlString(detail)};
`;
}

export type AcquirePlan =
  | { action: "already-ours" }
  | { action: "refuse"; message: string }
  | { action: "cas" }
  | { action: "takeover"; cutoffIso: string };

export function planImportLockAcquire(input: {
  read: ImportLockRead;
  detail: string;
  nowMs: number;
  otherActiveBackfillRuns: number | null;
}): AcquirePlan {
  if (!input.read.parsed) {
    return { action: "refuse", message: "Refusing to take the D1 import lock. The lock row could not be read, so it is treated as held." };
  }
  const row = input.read.row;
  if (!row || row.status !== "running") return { action: "cas" };
  if (row.detail === input.detail) return { action: "already-ours" };
  const age = lockAgeMs(row, input.nowMs);
  if (age == null || age < IMPORT_LOCK_TTL_MS) {
    const who = row.detail ?? "an unknown owner";
    const since = row.startedAt ? ` since ${row.startedAt}` : "";
    return {
      action: "refuse",
      message: `Refusing to take the D1 import lock. It is held by ${who}${since}.`,
    };
  }
  if (input.otherActiveBackfillRuns !== 0) {
    return {
      action: "refuse",
      message:
        "Refusing to take over a stale D1 import lock. Takeover needs the lock to be older than 2h and no Backfill run queued, waiting, requested, or in progress.",
    };
  }
  return { action: "takeover", cutoffIso: new Date(input.nowMs - IMPORT_LOCK_TTL_MS).toISOString() };
}

function lockAgeMs(row: ImportLockRow, nowMs: number): number | null {
  if (!row.startedAt) return null;
  const started = Date.parse(row.startedAt);
  if (Number.isNaN(started)) return null;
  return nowMs - started;
}

export async function acquireImportLock(deps: {
  execSql: (sql: string) => Promise<string>;
  detail: string;
  nowMs: number;
  otherActiveBackfillRuns: number | null;
}): Promise<"acquired" | "already-ours"> {
  const read = readImportLock(await deps.execSql(IMPORT_LOCK_QUERY));
  const plan = planImportLockAcquire({
    read,
    detail: deps.detail,
    nowMs: deps.nowMs,
    otherActiveBackfillRuns: deps.otherActiveBackfillRuns,
  });
  if (plan.action === "refuse") throw new Error(plan.message);
  if (plan.action === "already-ours") return "already-ours";
  const nowIso = new Date(deps.nowMs).toISOString();
  if (plan.action === "takeover") {
    await deps.execSql(failStaleLockSql(nowIso, plan.cutoffIso));
  }
  const updated = await deps.execSql(casUpdateLockSql(deps.detail, nowIso));
  const updatedChanges = wranglerChanges(updated);
  if (updatedChanges === 1) return "acquired";
  if (updatedChanges === null) {
    throw new Error("Refusing to take the D1 import lock. The compare-and-set result could not be read, so it is treated as held.");
  }
  const inserted = await deps.execSql(insertLockIfFreeSql(deps.detail, nowIso));
  const insertedChanges = wranglerChanges(inserted);
  if (insertedChanges === 1) return "acquired";
  throw new Error("Refusing to take the D1 import lock. Another writer holds it.");
}

export interface RebuildApplyDecision {
  refusal: string | null;
  warning: string | null;
}

/**
 * Fail closed when Backfill status is missing.
 * `--i-checked-no-backfill` is the only opt-out, and it does not bypass a known run or a held lock.
 */
export function decideRebuildApply(input: {
  lock: ImportLockRead;
  importOutput: string;
  otherActiveBackfillRuns: number | null;
  allowUncheckedBackfill: boolean;
  nowMs: number;
  detail: string;
}): RebuildApplyDecision {
  if (isLongRunningImport(input.importOutput)) {
    return {
      refusal: "Refusing to apply event_daily_stats. D1 is currently processing a long-running import. This command does not start another import.",
      warning: null,
    };
  }
  if (!input.lock.parsed) {
    return {
      refusal: "Refusing to apply event_daily_stats. The D1 import lock could not be read, so it is treated as held. This command does not start another import.",
      warning: null,
    };
  }
  if (input.otherActiveBackfillRuns == null && !input.allowUncheckedBackfill) {
    return {
      refusal:
        "Refusing to apply event_daily_stats. Backfill workflow status is unknown. Pass --i-checked-no-backfill only after you have checked that no Backfill run is queued, waiting, requested, or in progress.",
      warning: null,
    };
  }
  if (input.otherActiveBackfillRuns != null && input.otherActiveBackfillRuns > 0) {
    return {
      refusal: `Refusing to apply event_daily_stats. A Backfill workflow run is active (${input.otherActiveBackfillRuns} queued, waiting, requested, or in progress). This command does not start another import.`,
      warning: null,
    };
  }
  const plan = planImportLockAcquire({
    read: input.lock,
    detail: input.detail,
    nowMs: input.nowMs,
    otherActiveBackfillRuns: input.allowUncheckedBackfill ? 0 : input.otherActiveBackfillRuns,
  });
  if (plan.action === "refuse") {
    return { refusal: `Refusing to apply event_daily_stats. ${plan.message}`, warning: null };
  }
  return {
    refusal: null,
    warning: input.otherActiveBackfillRuns == null ? UNCHECKED_BACKFILL_WARNING : null,
  };
}
