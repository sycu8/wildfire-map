# Runbook

Nothing here creates Cloudflare resources. The database and the bucket already exist.

## Daily operation

The Worker cron `0 */3 * * *` pulls FIRMS NRT when `FIRMS_MAP_KEY` is set. A missing key logs `firms_skipped` and, when `pipeline_runs` exists, writes a row with status `skipped`.

`0 18 * * *` steps FWI from `weather/noon/{day}.json` objects already in R2. Those objects are produced by the pipeline's ECMWF/ERA5 scripts, not by this Worker. If the noon files are missing the cron logs `weather_grids_missing` and does not call Open-Meteo. `OPEN_METEO_ENABLED` stays `false`.

`GET /api/meta` shows the last run per source, plus the FIRMS and province attribution strings. `GET /health` returns `{ "ok": true, "service": "vn-wildfire" }`.

## History

FIRMS history is the pipeline backfill in `pipeline/README.md` (`npm run backfill`). This Worker does not download another copy and does not call the FIRMS area API for the archive. Load the SQL it writes only when Cuong wants the remote D1 write, and only after migrations have been applied. Do not run `wrangler d1 execute --remote` from a pull request.

Schema on the remote database is `wrangler d1 migrations apply vn_wildfire --remote`, which applies `0001` through `0004` once. Do not also execute those files with `d1 execute`.

## Tiles

Put satellite bytes at `tiles/sentinel/{z}/{x}/{y}.jpg` and Terrarium DEM bytes at `tiles/terrain/{z}/{x}/{y}.png` in `vn-wildfire-assets`. The Worker also accepts the same path with no extension. It does not upload them. A key that is not there is an empty 404.

## Before a production deploy

- CI on the pull request is green.
- The data-pipeline branch this Worker is based on is merged first.
- `web/` contains a frontend whose `npm run build` writes `web/dist`.
- `OPEN_METEO_ENABLED` is still `false`.
- `FIRMS_MAP_KEY` is the GitHub secret, not a value in git.
- The custom domain route is unchanged.
- A QA pass on the map, as Cuong requires, before merge.
