import type { DataFreshness, PipelineRunRow } from "../store/read.ts";
import { CRON_RUN_TTL_MS } from "../store/runs.ts";

export type HealthState = "ok" | "running" | "delayed" | "partial" | "failed" | "missing";
const schedules = { firms: 4, fwi: 30, spread: 7, news: 7 } as const;
const time = (value: string | null | undefined) => value ? Date.parse(value) : NaN;

/** Job freshness is based on successful refreshes, never on the age of a hotspot. */
export function dataHealth(runs: PipelineRunRow[], freshness: DataFreshness, sourceRuns: PipelineRunRow[], now = new Date()) {
  const nowMs = now.getTime();
  const effective = (run: PipelineRunRow): string => run.status === "running" && nowMs - time(run.started_at) >= CRON_RUN_TTL_MS ? "expired" : run.status;
  const unusable = (detail?: string | null) => /upstream_empty|no_usable_weather|weather_grids_missing/.test(detail ?? "");
  const summarize = (id: string, rows: PipelineRunRow[], maxAgeHours: number, fallback?: string) => {
    rows = rows.filter((run) => run.status !== "skipped").sort((a, b) => time(b.started_at) - time(a.started_at));
    const latest = rows[0];
    const success = rows.find((run) => run.status === "ok" && !unusable(run.detail));
    const lastSuccess = success?.finished_at ?? (rows.some(row => row.finished_at === fallback && unusable(row.detail)) ? null : fallback) ?? null;
    let failures = 0;
    for (const row of rows) {
      if (effective(row) === "running") continue;
      if (!["failed", "expired", "partial"].includes(effective(row))) break;
      failures++;
    }
    const latestStatus = latest ? effective(latest) : null;
    let status: HealthState = !latest && !lastSuccess ? "missing" : "ok";
    if (!latest && !lastSuccess) status = "missing";
    else if (latestStatus === "running") status = "running";
    else if (latestStatus === "failed" || latestStatus === "expired") status = "failed";
    else if (latestStatus === "partial") status = "partial";
    else if (!lastSuccess || !Number.isFinite(time(lastSuccess)) || nowMs - time(lastSuccess) > maxAgeHours * 3_600_000) status = "delayed";
    if (unusable(latest?.detail)) status = "missing";
    return { id, status, last_success_at: lastSuccess, last_attempt_at: latest?.started_at ?? null,
      last_finished_at: latest && latestStatus !== "running" && latest.status !== "running" ? latest.finished_at : null,
      consecutive_failures: failures, alert: failures >= 2 || ["missing", "delayed", "failed"].includes(status) };
  };
  const jobs = Object.entries(schedules).map(([id, hours]) => summarize(id, runs.filter((run) => run.job === id), hours,
    freshness.crons.find((run) => run.job === id && run.status === "ok")?.finished_at));
  const sources = ["VIIRS_SNPP_NRT", "MODIS_NRT", "VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT"].map((id) => {
    const rows = sourceRuns.filter((run) => run.source === id);
    const health = summarize(id, rows, 4);
    const received = rows.filter((run) => ["ok", "partial"].includes(run.status)).sort((a, b) => time(b.finished_at) - time(a.finished_at))[0];
    let detail: { observations?: number; latest_observation_utc?: string } = {};
    try { const parsed: unknown = JSON.parse(received?.detail ?? "{}"); if (parsed && typeof parsed === "object") detail = parsed; } catch { /* old run */ }
    return { ...health, received_at: received?.finished_at ?? null, latest_observation_utc: detail.latest_observation_utc ?? null,
      observations: typeof detail.observations === "number" ? detail.observations : null };
  });
  return { checked_at: now.toISOString(), status: [...jobs, ...sources].some((job) => job.alert || job.status === "partial") ? "degraded" : "ok",
    jobs, sources, latest_observation_utc: freshness.latest_source_detection_utc ?? freshness.latest_detection_utc,
    last_complete_refresh_at: jobs.find((job) => job.id === "firms")?.last_success_at ?? null,
    missing_landcover: freshness.missing_landcover ?? null,
    history: { status: freshness.coverage?.partial || freshness.backfill?.partial ? "partial" : freshness.coverage ? "checked" : "unverified",
      coverage: freshness.coverage ?? null, observed_span: freshness.backfill, note: "Observed dates do not establish continuous source coverage." } };
}
