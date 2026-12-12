# Runbook

P1 cases, community reports, staff access and the Gia Lai pilot: see [P1 pilot runbook](p1-pilot.md). This distinguishes delivered software from the remaining human/data acceptance checks.

Nothing here creates Cloudflare resources. The database and the bucket already exist.

## Daily operation

The Worker cron `0 */3 * * *` pulls FIRMS NRT when `FIRMS_MAP_KEY` is set. A missing key logs `firms_skipped` and, when `pipeline_runs` exists, writes a row with status `skipped`.

`0 18 * * *` steps FWI from `weather/noon/{day}.json` objects already in R2. Those objects are produced by the pipeline's ECMWF and ERA5 scripts, not by this Worker. If the noon files are missing the cron logs `weather_grids_missing`.

`GET /api/meta` shows the last 10 runs whose source has no `/`, plus the FIRMS and province attribution strings. `freshness.latest_detection_utc` is the value to print as "Cập nhật lúc …". `freshness.backfill` is the oldest and newest detection dates in D1, and `partial` plus `missing` when a catch-up window failed. `freshness.crons` is the last successful FIRMS and FWI cron. `GET /health` returns `{ "ok": true, "service": "vn-wildfire" }`.

## History

FIRMS history for 2021–2025, the 2026 area-API catch-up, and the event clustering are loaded by `.github/workflows/backfill.yml`. See `docs/deploy.md`. A push to `main` that changes that workflow or a backfill script starts one run with `include_noaa` false. A person starts a manual run from the Actions tab on `main`. Pull-request CI does not dispatch that workflow, and the workflow does not call `workflow_dispatch` itself. A queued run whose commit is no longer `main` checks out the new `main` and loads that tree. If that checkout cannot be done, the run fails. It is resumable: a chunk that already has an `ok` row in `pipeline_runs` for the same SQL hash is not executed again. The 3-hour Worker cron keeps pulling NRT after that load. It does not backfill 2021–2025. Do not run `wrangler d1 execute --remote` from a pull request.

Schema on the remote database is `wrangler d1 migrations apply vn_wildfire --remote`, which applies each unapplied file in `migrations/` once and stores the filename in `d1_migrations`. That includes `0009_filter_reason.sql` and `0010_public_daily_stats.sql` after this change is on `main`. Do not also execute those files with `d1 execute`. That command skips the bookkeeping row, and a later apply tries the `ALTER` again.

## Tiles

Put satellite bytes at `tiles/sentinel/{z}/{x}/{y}.jpg` and Terrarium DEM bytes at `tiles/terrain/{z}/{x}/{y}.png` in `vn-wildfire-assets`. The Worker also accepts the same path with no extension. It does not upload them. A key that is not there is an empty 404.

## Before a production deploy

- CI on the pull request is green.
- The data-pipeline branch this Worker is based on is merged first.
- `web/` contains a frontend whose `npm run build` writes `web/dist`, or the deploy is expected to serve `pipeline/public/coming-soon.html` until that frontend is merged.
- `FIRMS_MAP_KEY` is set once as a Worker secret. Deploy does not write it. The value is not in git.
- The custom domain route is unchanged.
- A QA pass on the map, as Cuong requires, before merge.
