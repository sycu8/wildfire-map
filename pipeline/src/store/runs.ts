import { log } from "../log.ts";

export interface PipelineRunInsert {
  job: string;
  source: string;
  started_at: string;
  finished_at: string;
  status: string;
  detail: string | null;
}

/** A partial ingest must not advance the last fully successful refresh. */
export function pipelineRunOutcome(result: unknown): { status: string; detail: string | null } {
  if (!result || typeof result !== "object") return { status: "ok", detail: null };
  const record = result as {
    skipped?: boolean;
    reason?: string;
    sourcesFailed?: string[];
    skipped_gap?: number;
    deferred?: number;
    budgetHit?: boolean;
    stage?: string;
    fetched?: number;
    matched?: number;
    stored?: number;
    keyword?: number;
    clusters?: number;
  };
  if (["no_usable_weather","weather_grids_missing","upstream_empty"].includes(record.reason ?? "")) {
    return {status:"failed",detail:record.reason!};
  }
  if (record.skipped) return { status: "skipped", detail: record.reason ?? null };
  const parts: string[] = [];
  if (record.sourcesFailed?.length) parts.push(`incomplete FIRMS sources: ${record.sourcesFailed.join(", ")}`);
  if (record.skipped_gap) parts.push(`FWI cells skipped: ${record.skipped_gap}`);
  if ((record.deferred ?? 0) > 0) parts.push(`deferred ${record.deferred} detections`);
  if (record.budgetHit) parts.push(`stopped before the cron budget${record.stage ? `; stage=${record.stage}` : ""}`);
  if (parts.length > 0) return { status: "partial", detail: parts.join("; ") };
  if (typeof record.fetched === "number" && typeof record.matched === "number" && typeof record.stored === "number") {
    const detail = [`fetched=${record.fetched}`, `matched=${record.matched}`, `stored=${record.stored}`];
    if (typeof record.keyword === "number") detail.push(`keyword=${record.keyword}`);
    if (typeof record.clusters === "number") detail.push(`clusters=${record.clusters}`);
    return { status: "ok", detail: detail.join(" ") };
  }
  return { status: "ok", detail: record.reason ?? null };
}

/**
 * A cron isolate is killed at 15 minutes of wall time. A `running` row older
 * than that cannot still be the live invocation: the platform already stopped
 * it, and the kill skips the finish write. The next tick expires that row and
 * runs. A younger row means this invocation must return without doing the work.
 */
export const CRON_RUN_TTL_MS = 16 * 60 * 1000;

export function cronRunStillOpen(startedAt: string, nowMs: number, ttlMs = CRON_RUN_TTL_MS): boolean {
  const started = Date.parse(startedAt);
  return Number.isFinite(started) && nowMs - started < ttlMs;
}

interface RunQuery {
  bind(...values: unknown[]): RunQuery;
  run(): Promise<unknown>;
  all?<T>(): Promise<{ results?: T[] }>;
}

interface RunDb {
  prepare(sql: string): RunQuery;
}

function isRunDb(value: unknown): value is RunDb {
  return typeof (value as RunDb | null)?.prepare === "function";
}

/** Best-effort. A missing table or a test double must not fail the cron. */
export async function notePipelineRun(db: unknown, row: PipelineRunInsert): Promise<void> {
  if (!isRunDb(db)) return;
  try {
    await db
      .prepare(
        `INSERT INTO pipeline_runs (job, source, started_at, finished_at, status, detail)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      )
      .bind(row.job, row.source, row.started_at, row.finished_at, row.status, row.detail)
      .run();
  } catch (error) {
    log("warn", "pipeline_run_not_recorded", {
      job: row.job,
      message: error instanceof Error ? error.message : "insert failed",
    });
  }
}

const OPEN_RUN_SQL = `SELECT id, started_at FROM pipeline_runs WHERE job = ?1 AND status = 'running' ORDER BY id DESC LIMIT 1`;

/**
 * Insert a `running` row before the heavy work. A CPU kill never reaches the
 * finish write, so the next tick treats a row older than CRON_RUN_TTL_MS as
 * expired and starts. A younger row is another live attempt: return without
 * fetching or labelling, so two invocations cannot stack CPU.
 */
export async function beginCronRun(
  db: unknown,
  job: string,
  source: string,
  startedAt: string,
  nowMs: number,
): Promise<"started" | "overlap"> {
  if (!isRunDb(db)) return "started";
  try {
    const found = await db.prepare(OPEN_RUN_SQL).bind(job).all?.<{ id: number; started_at: string }>();
    const open = found?.results?.[0];
    if (open && cronRunStillOpen(String(open.started_at), nowMs)) return "overlap";
    if (open) {
      await db
        .prepare(
          `UPDATE pipeline_runs SET status = 'expired', finished_at = ?1,
           detail = 'previous run did not finish' || CASE WHEN detail IS NULL THEN '' ELSE '; ' || detail END
           WHERE id = ?2 AND status = 'running'`,
        )
        .bind(new Date(nowMs).toISOString(), open.id)
        .run();
    }
    await db
      .prepare(
        `INSERT INTO pipeline_runs (job, source, started_at, finished_at, status, detail)
         VALUES (?1, ?2, ?3, ?3, 'running', NULL)`,
      )
      .bind(job, source, startedAt)
      .run();
    return "started";
  } catch (error) {
    log("warn", "pipeline_run_not_recorded", {
      job,
      message: error instanceof Error ? error.message : "begin failed",
    });
    return "started";
  }
}

/** Keep the last phase on the exact invocation, including after an isolate kill. */
export async function noteCronProgress(db: unknown, job: string, startedAt: string, stage: string): Promise<void> {
  if (!isRunDb(db)) return;
  try {
    await db.prepare(`UPDATE pipeline_runs SET detail = ?1
      WHERE job = ?2 AND started_at = ?3 AND status = 'running'`)
      .bind(`stage=${stage}`, job, startedAt).run();
  } catch {
    log("warn", "pipeline_progress_not_recorded", { job, stage });
  }
}

/** Close the running row. If the kill already happened, or no row was opened, insert the outcome instead. */
export async function finishCronRun(db: unknown, job: string, row: PipelineRunInsert): Promise<void> {
  if (!isRunDb(db)) return;
  try {
    const result = await db
      .prepare(
        `UPDATE pipeline_runs
         SET finished_at = ?1, status = ?2, detail = ?3
         WHERE id = (
           SELECT id FROM pipeline_runs WHERE job = ?4 AND status = 'running' AND started_at = ?5 ORDER BY id DESC LIMIT 1
         )`,
      )
      .bind(row.finished_at, row.status, row.detail, job, row.started_at)
      .run();
    const changes = (result as { meta?: { changes?: number } } | undefined)?.meta?.changes;
    if (typeof changes === "number" && changes > 0) return;
  } catch (error) {
    log("warn", "pipeline_run_not_recorded", {
      job,
      message: error instanceof Error ? error.message : "finish failed",
    });
  }
  await notePipelineRun(db, row);
}
