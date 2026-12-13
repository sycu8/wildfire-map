# FIRMS runtime recovery

## Observed on 2026-12-11

Production `pipeline_runs` showed FIRMS invocations at 09:00 and 12:00 UTC expired with `previous run did not finish`. Successful 03:00 and 06:00 runs took roughly 9 and 12 minutes despite an 8-minute application budget. Historical Cloudflare telemetry was inaccessible with the available credentials, so the precise failure cause remains unconfirmed.

The code checked its budget around ingestion but did not check clustering, exports or imagery. WorldCover range requests and Sentinel STAC requests had no timeout covering response bodies.

## Recovery changes

- Abort external fetches at the existing 8-minute job deadline, including response bodies. WorldCover and STAC also have a 20-second per-request timeout.
- Check the budget between expensive phases and individual exports/imagery lookups. Persist already processed detections before returning a partial result.
- Do not advance the export manifest after stopping an incomplete export. Individual existing export objects can already have changed; this is not an atomic snapshot.
- Persist `stage=...` on the exact running invocation. Preserve that detail when the next invocation marks it expired. Failures and budget stops retain the last phase.
- Reject WorldCover servers that ignore Range, avoiding accidental whole-tile downloads.

These are cooperative wall-time controls. They cannot preempt synchronous CPU work or cancel an in-flight D1/R2 operation. A later successful run rebuilds the current clustering/export window; this change does not provide a durable export cursor or repair older historical gaps.

## Acceptance after deployment

Use the admin endpoint `/api/ops/data-health` and a read-only query of recent `pipeline_runs` for `job='firms'`. Check the next scheduled invocation for its final status, duration, last stage and newest acquisition time. An HTTP 200 from `/health` alone does not prove ingestion is healthy. Observe multiple scheduled invocations before claiming reliability.

If expiry persists, use the retained stage to choose the next investigation: WorldCover CPU/chunk sizes, D1 query cost, clustering volume, or export volume. A repeated partial outcome needs follow-up too. Do not increase runtime limits blindly.

FWI weather inputs remain a separate unresolved issue. This deployment does not restore the missing weather-grid producer or establish five-year historical completeness.

## Validation and rollback

49 focused pipeline tests cover interrupted response bodies, caller cancellation, shared job deadline, partial exports, persistence/retry, and cron phase retention, alongside ingestion and job regressions. TypeScript checking passed.

Deploy through the repository's local Wrangler using the existing account and Worker configuration. No migration or secret change is needed. Roll back to the preceding Worker version if public endpoints regress; data already ingested remains in D1.

Reference: [Cloudflare Worker duration limits](https://developers.cloudflare.com/workers/platform/limits/).
