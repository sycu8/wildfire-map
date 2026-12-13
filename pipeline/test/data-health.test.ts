import { expect, it } from "vitest";
import { dataHealth } from "../src/api/data-health.ts";
import type { PipelineRunRow } from "../src/store/read.ts";

const now = new Date("2026-12-11T12:20:00Z");
const row = (status: string, started = "2026-12-11T12:00:00Z"): PipelineRunRow => ({ job: "firms", source: "FIRMS", status,
  started_at: started, finished_at: "2026-12-11T12:01:00Z" });
const freshness = { latest_detection_utc: "2024-01-01T00:00:00Z", backfill: null, crons: [] };

it("a successful zero-detection refresh stays healthy despite old observations", () => {
  const health = dataHealth([row("ok")], freshness, [], now);
  expect(health.jobs[0]).toMatchObject({ status: "ok", alert: false });
  expect(health.latest_observation_utc).toBe(freshness.latest_detection_utc);
  expect(health.last_complete_refresh_at).toBe("2026-12-11T12:01:00Z");
  expect(health.sources[0].status).toBe("missing");
});

it("flags an expired running invocation and two consecutive failures without a future cron tick", () => {
  const health = dataHealth([row("running"), row("expired", "2026-12-11T09:00:00Z")], freshness, [], now);
  expect(health.jobs[0]).toMatchObject({ status: "failed", consecutive_failures: 2, alert: true, last_finished_at: null });
});

it("does not let an overlap skip hide a failed run and handles FWI's older successful refresh", () => {
  const health = dataHealth([row("skipped"), row("failed", "2026-12-11T09:00:00Z")],
    { ...freshness, crons: [{ job: "fwi", status: "ok", finished_at: "2026-10-24T18:00:00Z" }] }, [], now);
  expect(health.jobs[0].status).toBe("failed");
  expect(health.jobs.find((job) => job.id === "fwi")?.status).toBe("delayed");
  expect(health.history.status).toBe("unverified");
});

it("keeps source receipt time separate from observation and complete publication time", () => {
  const source = { ...row("ok"), job: "firms_source", source: "VIIRS_SNPP_NRT", detail: JSON.stringify({ observations: 0, latest_observation_utc: null }) };
  const health = dataHealth([row("partial")], freshness, [source], now);
  expect(health.sources[0]).toMatchObject({ status: "ok", observations: 0, latest_observation_utc: null, received_at: "2026-12-11T12:01:00Z" });
  expect(health.last_complete_refresh_at).toBeNull();
});

it("distinguishes the checked period, missing classifications and empty refreshes", () => {
  const coverage = {from: "2021-01-01", to: "2026-12-08", partial: false, missing: []};
  const bad = {...row("ok"), job: "fwi", detail: '{"reason":"no_usable_weather"}'};
  const health = dataHealth([bad], {...freshness, coverage, missing_landcover: 4, crons: [bad]}, [], now);
  expect(health.history).toMatchObject({status: "checked", coverage});
  expect(health.missing_landcover).toBe(4);
  expect(health.jobs[1]).toMatchObject({status:"missing", last_success_at:null});
  expect(health.status).toBe("degraded");
});
