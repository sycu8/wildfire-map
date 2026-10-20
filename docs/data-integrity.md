# Data integrity and refresh recovery

The ingestion and forecast jobs validate upstream data before publishing it.
These controls prevent corrupt inputs and stale projections; they do not measure
wildfire detection precision or recall against independently confirmed fires.

## Runtime dependencies

| Binding | Purpose | Failure handling |
| --- | --- | --- |
| `DB` (D1) | Detections, daily FWI values, forecast seed history, run status | Failed writes fail the job; daily forecast values can be recomputed on retry |
| `ASSETS` (R2) | Source weather, exported FWI grids, fire exports | Forecast retries republish the full issue window after a failed export |
| `WEB` (static assets) | Frontend files | Unchanged by these pipeline fixes |

## FIRMS ingestion

- Each request has a 15-second timeout covering both the response and its body.
  Network failures, invalid successful responses, HTTP 429, and HTTP 5xx have
  at most three attempts with jittered backoff. Retry-After delays are capped
  at five seconds. Other HTTP errors fail immediately.
- A response must have a recognizable FIRMS CSV header, including satellite,
  instrument, and day/night fields. A valid header with no rows means no
  detections. HTML, error text, and empty bodies mean failed ingestion.
- Blank coordinates and acquisition times, impossible calendar dates, and
  incorrect column counts are rejected. Explicit numeric zero and unpadded
  FIRMS times such as `0` remain valid.
- Good rows from incomplete sources are retained, but the run is `partial`.
  Partial runs do not advance the existing `status = 'ok'` freshness queries.
  Total source failure occurs before database or export mutations.
- Error messages omit raw request URLs and upstream bodies because the map
  key is part of the FIRMS URL path.

## Forecast recalculation

Each forecast issue starts with the latest available FWI seed strictly before
the issue date, then recomputes the entire available forecast window. ERA5 wins
over a forecast for the same seed day. Existing future-dated checkpoints are
ignored by this bounded read; no migration or deletion is needed.

Forecast days remain in `fwi_daily`, while the cron checkpoints only the seed
from a past day. A prior forecast may supply that seed when reanalysis is not
available: this is still model-derived state, not an observation. Gaps require
the existing historical backfill. The no-argument state read remains available
to history tooling and retains its original behavior.

Repeating an issue with revised weather updates its overlapping days. Repeating
after an R2 write failure also republishes the grids even if D1 already saved
the daily rows. Stored ECMWF/ERA5 noon inputs are not overwritten with the
subset of cells whose forecast calculation succeeded.

The previous day's startup warning is conservatively carried forward. Complete
the historical spin-up workflow to replace that seed with a spun-up historical
grid; a new forecast issue alone must not clear the warning. The flag is
grid-wide, so it can conservatively flag cells with otherwise adequate history.

No computable cells produce a skipped run. Missing or rejected cells in an
otherwise productive run produce a partial run rather than a successful one.

## Weather validation and rainfall

FWI rainfall covers the 24 hours ending at 12:00 Asia/Ho_Chi_Minh (05:00 UTC).
Hourly values must cover that window contiguously. Duplicate timestamps cannot
compensate for a missing hour. A negative accumulation of 0.1 mm or less is ECMWF
GRIB packing noise (one unit is 1/65536 m, about 0.0156 mm) and counts as dry.
A larger negative, an accumulation reset, and an accumulation difference that
spans a missing step are not treated as dry weather. Relative humidity is clamped
to 0–100 before a noon is stored, including a dewpoint a fraction of a degree
above temperature. Wind speed is stored as at least 0.

A missing noon inside one cell's series does not fail the run. FFMC, DMC, and DC
are carried forward unchanged: the gap does not dry or wet the fuels, and the next
observed noon is a single daily step. No row is written for the missing day. A
stored state that is more than one day behind the first noon still skips that cell.

Three-hour ECMWF totals are apportioned by interval overlap with the exact
noon-to-noon window. This assumes uniform rain within each three-hour interval;
it does not recover the actual hourly distribution of a storm. Temperature,
humidity, and wind continue to use the existing noon interpolation.

Stored grids must have a valid date, the expected timezone, unique known grid
cells at their canonical coordinates, matching per-cell dates, finite numbers,
humidity within 0–100%, and nonnegative wind and rainfall. A file stored under
the wrong date fails the job before writes. `source` is `ecmwf_ifs`, `ecmwf_aifs`, or `era5`.

Reference contracts:

- [NASA FIRMS area API](https://firms.modaps.eosdis.nasa.gov/api/area)
- [ECMWF open data](https://www.ecmwf.int/en/forecasts/datasets/open-data)
- [CWFIS local-noon weather observations](https://cwfis.cfs.nrcan.gc.ca/maps/wx?day=14&month=05&type=precip)

## Verification and rollout

Run `npm ci`, `npm run typecheck`, and `npm test` from `pipeline/`.
The focused regressions are `ingestion-reliability.test.ts`,
`weather-integrity.test.ts`, `forecast-refresh.test.ts`, and `jobs.test.ts`.
They include SQLite-backed D1 seed selection and injected network/R2 failures.

No bindings, secrets, database migrations, or deployment workflows change.
After a reviewed deployment, inspect `pipeline_runs` for partial/skipped runs
and verify that a second FWI issue contains all overlapping forecast days.
Previously decoded noon objects are not repaired retroactively: regenerate
them with the updated decoder before expecting the new rainfall integration.
Historical bad detections are also not automatically removed.
Rollback is a code revert; no schema rollback is needed.
