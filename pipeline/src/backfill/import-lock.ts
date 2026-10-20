import { sqlString } from "../export/sql.ts";
import { parseWranglerJsonArray } from "./remote.ts";
import { isLongRunningImport } from "./wrangler-retry.ts";

/** One row the Backfill workflow and `rebuild:daily-stats --apply` share. */
export const IMPORT_LOCK_JOB = "d1-import";
export const IMPORT_LOCK_SOURCE = "lock";

/** A running lock at least this old can be taken only when writer status is known and zero runs are active. */
export const IMPORT_LOCK_TTL_MS = 2 * 60 * 60 * 1000;

export const ACTIVE_RUN_STATUSES = ["in_progress", "queued", "waiting", "requested", "pending"] as const;

export const WATCHED_WORKFLOWS = ["backfill.yml", "deploy.yml"] as const;

export const IMPORT_LOCK_QUERY =
  "SELECT status, detail, started_at FROM pipeline_runs WHERE job = 'd1-import' AND source = 'lock' ORDER BY id DESC LIMIT 1";

export const SELECT_RETURNED_NO_ROWS =
  "SELECT returned no rows. Read it with wrangler d1 execute --remote --json --command. A --file import does not return the query rows.";

export const UNCHECKED_BACKFILL_WARNING =
  "WARNING: --i-checked-no-backfill: GitHub Backfill and Deploy status was not checked. You said no run is queued, waiting, requested, pending, or in progress. This apply will continue. A lock older than 2 hours is not taken over.";

export const FILL_FILTER_LOOP_WARNING =
  "Do not apply fill-filter with a bare wrangler --file loop. Use npm run fill-filter -- --apply so the D1 import lock and the Backfill status check run first.";

export type ImportLockOwner = "backfill" | "deploy" | "rebuild-daily-stats";

export const LOCK_RELEASE_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

export function lockDetail(owner: ImportLockOwner, runId: string): string {
  return `${owner}:run:${runId}`;
}

/** One owner per manual process: `user@host:pid:timestamp`. */
export function manualRunOwner(parts: { user: string; host: string; pid: number; nowMs: number }): string {
  const user = ownerToken(parts.user);
  const host = ownerToken(parts.host);
  if (!Number.isInteger(parts.pid) || parts.pid < 0) throw new Error("pid must be a non-negative integer");
  return `${user}@${host}:${parts.pid}:${new Date(parts.nowMs).toISOString()}`;
}

function ownerToken(value: string): string {
  const cleaned = value.replaceAll(/[\r\n]/g, "").trim();
  return cleaned.length > 0 ? cleaned : "unknown";
}

/** A SELECT is read with `--command`. Writes stay on `--file`. */
export function isSelectSql(sql: string): boolean {
  const stripped = sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ").trim();
  return /^select\b/i.test(stripped);
}

export function wranglerD1ExecuteArgs(sql: string, filePath: string): string[] {
  const args = ["d1", "execute", "vn_wildfire", "--remote", "--json"];
  if (isSelectSql(sql)) {
    args.push("--command", sql);
    return args;
  }
  args.push(`--file=${filePath}`);
  return args;
}

/**
 * Wrangler 4.151.1 remote `--file` JSON is an import summary. It has a results
 * row, and that row is not the SELECT. `--command` returns the query rows.
 */
export function isRemoteFileImportSummary(text: string): boolean {
  const parsed = parseWranglerJsonArray(text);
  if (!Array.isArray(parsed)) return false;
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const results = (item as { results?: unknown }).results;
    if (!Array.isArray(results)) continue;
    for (const row of results) {
      if (row && typeof row === "object" && "Total queries executed" in row) return true;
    }
  }
  return false;
}

export interface ImportLockRow {
  status: string;
  detail: string | null;
  startedAt: string | null;
  /** pipeline_runs.id when the SELECT included it. */
  id?: string | null;
}

/** Same lock row as IMPORT_LOCK_QUERY, plus the numeric id used by --id. */
export const HOLD_LOCK_QUERY =
  "SELECT id, status, detail, started_at FROM pipeline_runs WHERE job = 'd1-import' AND source = 'lock' ORDER BY id DESC LIMIT 1";

export type ImportLockRead = { parsed: true; row: ImportLockRow | null } | { parsed: false };

/**
 * A SELECT must return query rows. Wrangler 4.151.1 remote `--file` returns an
 * import summary instead, and that is not a free lock.
 */
export function readImportLockSelect(text: string): ImportLockRead {
  if (isRemoteFileImportSummary(text)) throw new Error(SELECT_RETURNED_NO_ROWS);
  return readImportLock(text);
}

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
    const rawId = record.id;
    const id = typeof rawId === "number" && Number.isInteger(rawId) ? String(rawId) : typeof rawId === "string" && /^\d+$/.test(rawId) ? rawId : null;
    return {
      parsed: true,
      row: {
        status: record.status,
        detail: typeof record.detail === "string" ? record.detail : null,
        startedAt: typeof record.started_at === "string" ? record.started_at : null,
        ...(id ? { id } : {}),
      },
    };
  }
  return { parsed: true, row: null };
}

export function workflowRunsUrl(
  repo: string,
  workflow: (typeof WATCHED_WORKFLOWS)[number],
  status: (typeof ACTIVE_RUN_STATUSES)[number],
): string {
  return `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/runs?status=${status}&per_page=100`;
}

export function backfillRunsUrl(repo: string, status: (typeof ACTIVE_RUN_STATUSES)[number]): string {
  return workflowRunsUrl(repo, "backfill.yml", status);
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
      for (const workflow of WATCHED_WORKFLOWS) {
        for (const status of ACTIVE_RUN_STATUSES) {
          const response = await fetchImpl(workflowRunsUrl(input.repo, workflow, status), {
            headers: {
              Authorization: `Bearer ${input.token}`,
              Accept: "application/vnd.github+json",
              "User-Agent": "vn-wildfire-pipeline",
            },
          });
          if (!response.ok) return null;
          bodies.push(await response.json());
        }
      }
    } else if (input.ghApi) {
      for (const workflow of WATCHED_WORKFLOWS) {
        for (const status of ACTIVE_RUN_STATUSES) {
          const text = await input.ghApi(
            `repos/${input.repo}/actions/workflows/${workflow}/runs?status=${status}&per_page=100`,
          );
          bodies.push(JSON.parse(text));
        }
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
  const active = new Set<string>(ACTIVE_RUN_STATUSES);
  return runs.filter((run) => active.has(run.status) && String(run.id) !== ownRunId).length;
}

/**
 * An older active run for this commit. The newer run stops.
 * A newer id must not fail the older run.
 */
export function olderActiveRunForSha(runs: readonly BackfillRunRef[], ownRunId: string | null, sha: string): number | null {
  const own = Number(ownRunId);
  if (!Number.isFinite(own)) return null;
  const active = new Set<string>(ACTIVE_RUN_STATUSES);
  const older = runs.find((run) => active.has(run.status) && run.headSha === sha && run.id < own);
  return older ? older.id : null;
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

export function releaseLockByIdSql(id: string, status: "ok" | "failed", nowIso: string): string {
  if (!/^\d+$/.test(id)) throw new Error("--id must be the numeric pipeline_runs id of the lock.");
  return `UPDATE pipeline_runs
SET status = ${sqlString(status)}, finished_at = ${sqlString(nowIso)}
WHERE job = '${IMPORT_LOCK_JOB}' AND source = '${IMPORT_LOCK_SOURCE}'
  AND status = 'running'
  AND id = ${id};
`;
}

export type HoldReleasePlan =
  | { action: "release"; detail: string | null; id: string | null }
  | { action: "none"; message: string }
  | { action: "refuse"; message: string };

/**
 * Release the running lock named by `--owner` (its detail) or `--id` (pipeline_runs.id).
 * Without either flag, only the current process detail matches.
 * A miss is `none` so the caller can say that nothing was released.
 */
export function planHoldLockRelease(input: {
  read: ImportLockRead;
  currentDetail: string;
  owner: string | null;
  id: string | null;
}): HoldReleasePlan {
  if (!input.read.parsed) {
    return {
      action: "refuse",
      message: "Refusing to release the D1 import lock. The lock row could not be read, so it is treated as held.",
    };
  }
  const row = input.read.row;
  const running = row?.status === "running";
  if (input.id) {
    if (!/^\d+$/.test(input.id)) return { action: "refuse", message: "--id must be the numeric pipeline_runs id of the lock." };
    if (!running || String(row?.id ?? "") !== input.id) {
      return { action: "none", message: `Nothing was released. No running lock has id ${input.id}.` };
    }
    return { action: "release", detail: row?.detail ?? null, id: input.id };
  }
  const named = input.owner;
  const owner = named ?? input.currentDetail;
  if (!running || row?.detail !== owner) {
    if (!running) {
      return {
        action: "none",
        message: named
          ? `Nothing was released. No running lock is named ${named}.`
          : "Nothing was released. No running lock is held by this process.",
      };
    }
    const who = row?.detail ?? "an unknown owner";
    return {
      action: "none",
      message: named
        ? `Nothing was released. The running lock is held by ${who}.`
        : `Nothing was released. This process is ${input.currentDetail}, and the running lock is held by ${who}. Pass --owner or --id to release another process.`,
    };
  }
  return { action: "release", detail: owner, id: null };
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
        "Refusing to take over a stale D1 import lock. Takeover needs the lock to be at least 2h old and a known status with zero Backfill or Deploy runs queued, waiting, requested, pending, or in progress.",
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
  const read = await readLockRow(deps.execSql);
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
  await deps.execSql(casUpdateLockSql(deps.detail, nowIso));
  if ((await confirmOwner(deps.execSql, deps.detail)) === "ours") return "acquired";
  await deps.execSql(insertLockIfFreeSql(deps.detail, nowIso));
  if ((await confirmOwner(deps.execSql, deps.detail)) === "ours") return "acquired";
  throw new Error("Refusing to take the D1 import lock. Another writer holds it.");
}

async function readLockRow(execSql: (sql: string) => Promise<string>): Promise<ImportLockRead> {
  return readImportLockSelect(await execSql(IMPORT_LOCK_QUERY));
}

/** The row we just wrote is ours only when a later SELECT says so. `meta.changes` is not enough. */
async function confirmOwner(execSql: (sql: string) => Promise<string>, detail: string): Promise<"ours" | "not-ours"> {
  const read = await readLockRow(execSql);
  if (!read.parsed) {
    throw new Error("Refusing to take the D1 import lock. The lock row could not be read after the write, so it is treated as held.");
  }
  if (read.row?.status === "running" && read.row.detail === detail) return "ours";
  return "not-ours";
}

export function planLockRelease(input: {
  read: ImportLockRead;
  owner: string;
  force: boolean;
}): { action: "none" } | { action: "release"; detail: string } | { action: "refuse"; message: string } {
  if (!input.read.parsed) {
    return {
      action: "refuse",
      message: "Refusing to release the D1 import lock. The lock row could not be read, so it is treated as held.",
    };
  }
  if (!input.read.row || input.read.row.status !== "running") return { action: "none" };
  if (input.read.row.detail === input.owner) return { action: "release", detail: input.owner };
  if (!input.force) {
    const who = input.read.row.detail ?? "an unknown owner";
    return {
      action: "refuse",
      message: `Refusing to release the D1 import lock. It is held by ${who}. Re-run with --force to release another owner.`,
    };
  }
  return { action: "release", detail: input.read.row.detail ?? input.owner };
}

type SignalTarget = {
  on: (event: string, listener: () => void) => void;
  exit?: (code: number) => void;
};

export function onProcessSignal(release: () => Promise<void>, target: SignalTarget = signalProcess()): void {
  let running = false;
  const listener = (signal: string) => {
    if (running) return;
    running = true;
    void release().finally(() => {
      target.exit?.(signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 129);
    });
  };
  for (const signal of LOCK_RELEASE_SIGNALS) target.on(signal, () => listener(signal));
}

function signalProcess(): SignalTarget {
  return process as unknown as SignalTarget;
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
        "Refusing to apply event_daily_stats. Backfill and Deploy workflow status is unknown. Pass --i-checked-no-backfill only after you have checked that no run is queued, waiting, requested, pending, or in progress.",
      warning: null,
    };
  }
  if (input.otherActiveBackfillRuns != null && input.otherActiveBackfillRuns > 0) {
    return {
      refusal: `Refusing to apply event_daily_stats. A Backfill or Deploy workflow run is active (${input.otherActiveBackfillRuns} queued, waiting, requested, pending, or in progress). This command does not start another import.`,
      warning: null,
    };
  }
  const plan = planImportLockAcquire({
    read: input.lock,
    detail: input.detail,
    nowMs: input.nowMs,
    otherActiveBackfillRuns: input.otherActiveBackfillRuns,
  });
  if (plan.action === "refuse") {
    return { refusal: `Refusing to apply event_daily_stats. ${plan.message}`, warning: null };
  }
  return {
    refusal: null,
    warning: input.otherActiveBackfillRuns == null ? UNCHECKED_BACKFILL_WARNING : null,
  };
}
