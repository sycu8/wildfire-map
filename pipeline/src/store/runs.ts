import { log } from "../log.ts";

export interface PipelineRunInsert {
  job: string;
  source: string;
  started_at: string;
  finished_at: string;
  status: string;
  detail: string | null;
}

interface RunStatement {
  bind(...values: unknown[]): { run(): Promise<unknown> };
}

interface RunDb {
  prepare(sql: string): RunStatement;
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
