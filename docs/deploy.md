# Deploy

Deploy is `.github/workflows/deploy.yml`. It runs on a push to `main` and on `workflow_dispatch`. It does not run on pull requests. A manual run whose ref is `cursor/**` is skipped.

The workflow, from `pipeline/` unless noted:

1. `npm ci`
2. `npm test`
3. Build `web/` when `web/package.json` exists. Until that frontend is on `main`, the step copies `pipeline/public/coming-soon.html` to `web/dist/index.html`. That page is a short Vietnamese "Sắp ra mắt" notice, not a blank document.
4. `npx wrangler d1 migrations apply vn_wildfire --remote`
5. `npx wrangler deploy`

Deploy does not run `wrangler secret put`. Setting `FIRMS_MAP_KEY` on every deploy would replace a good secret with an empty one whenever the GitHub secret is unset. Set the Worker secret once, from a machine that is already logged in to this account, and do not put the value in git:

```bash
printf '%s' "$FIRMS_MAP_KEY" | npx wrangler secret put FIRMS_MAP_KEY
```

Run that from `pipeline/`. Repeat it only when the key itself changes.

Secrets already on the GitHub repository: `CLOUDFLARE_API_TOKEN`, `FIRMS_MAP_KEY`. There is no `CLOUDFLARE_ACCOUNT_ID` secret. The workflow sets `CLOUDFLARE_ACCOUNT_ID` to `4c15704ef706b9c8954cd6f9feb678d8`, and `pipeline/wrangler.jsonc` sets the same `account_id`. The account id is not a secret.

The Worker was renamed from `vn-wildfire-pipeline` to `vn-wildfire`. If a Worker named `vn-wildfire-pipeline` still exists in this account, remove its cron triggers so it does not keep pulling beside this one. This change does not delete that Worker.

Deploy and the remote backfill share the concurrency group `vn-wildfire-remote` with `cancel-in-progress: false` and `queue: max`. A migration does not overlap a backfill. Up to 100 pending runs stay queued, so a newer deploy does not cancel a backfill that is already waiting. An in-progress backfill still holds the group until it finishes. GitHub documents `queue` at <https://docs.github.com/en/actions/using-jobs/using-concurrency>. Tracing is off on this Worker (`observability.traces.enabled` is false) because FIRMS puts the map key in the request path and Workers traces record that URL. Logs stay on. The pipeline logger redacts a FIRMS key path segment before it writes a line.

D1 database id: `347ebc72-fd60-4ae8-b782-5ba604f5d4d3` (`vn_wildfire`). R2 binding `ASSETS` is the existing bucket `vn-wildfire-assets`. The canonical public host is `https://firetrace.orangecloud.vn`. The Worker is attached to both public hostnames. `chayrung.orangecloud.vn` stays so the zone 301 still has a Worker route:

```json
[{ "pattern": "firetrace.orangecloud.vn", "custom_domain": true }, { "pattern": "chayrung.orangecloud.vn", "custom_domain": true }]
```

`./build.sh` builds `web/` and then runs `wrangler deploy`. It does not apply migrations or set the secret, and it stops when `web/package.json` is missing. Use it only when the frontend, the migrations, and the Worker secret are already in place. Pull requests must not deploy.

Pull-request CI (`.github/workflows/ci.yml`) typechecks, runs tests, and bundles the Worker with `wrangler deploy --dry-run`. It does not deploy and does not call D1. If `web/dist/index.html` is missing it copies the same coming-soon page. It does not overwrite a real frontend build.

## Remote backfill

`.github/workflows/backfill.yml` runs on a push to `main` that changes this workflow or a backfill script (`pipeline/scripts/backfill.ts`, `pipeline/scripts/load-remote-backfill.ts`, `pipeline/src/backfill.ts`, `pipeline/src/backfill/**`), and on `workflow_dispatch`. The job runs when the ref is `refs/heads/main`. A push always loads with `include_noaa` false. A person starts a manual run from the Actions tab on `main` and can set that input. Pull-request CI does not dispatch this workflow, and the workflow does not call `workflow_dispatch` itself. A dispatch whose ref is not `refs/heads/main` does not run the job.

A queued run can start after `main` has moved. The job fetches `refs/heads/main` with `git fetch --no-tags --depth=1 origin "+refs/heads/main:refs/remotes/origin/main"`, then compares `github.sha` with that commit. When they differ, it prints `::notice title=Backfill moved with main::` and checks out that commit with `git checkout --detach` before the install and the load. When the fetch or the checkout fails, the job prints `::error::` and exits non-zero, so the missing load stays red.

From `pipeline/` the job:

1. Applies D1 migrations on `vn_wildfire` with `--remote`, so `pipeline_runs` exists.
2. Runs `npm run backfill:remote -- --remote`. The dispatch input `include_noaa` defaults to false. When it is true, the job runs `npm run backfill:remote -- --remote --include-noaa` instead.

That script regenerates the backfill. Public country CSVs cover 2021–2025 (VIIRS S-NPP and MODIS). A year from 2026 onward is not requested as a country CSV, because those URLs return 404; the log line is `country_csv_skipped`. NOAA-20 and NOAA-21 are downloaded only when `include_noaa` is true. The archive step still needs `EARTHDATA_TOKEN` and only covers through 2025. A missing token logs `earthdata_archive_skipped` and the public files still load. The loader reads each country CSV one line at a time and writes D1 SQL in bounded chunks. Detection tiles and the year GeoJSON are written one zoom of one year at a time under `out/r2/`; that job does not upload them. The workflow sets `NODE_OPTIONS=--max-old-space-size=6144` as a margin around that working set. Detection SQL is `INSERT OR IGNORE`, so a later NOAA run does not duplicate or rewrite the S-NPP and MODIS rows already stored. The event swap deletes events that share this load's `updated_at` and are not in the new clustering, so either `include_noaa` mode replaces the other. Cron events keep a different `updated_at` and stay.

The same run then calls the FIRMS area API for 1 January 2026 through today. That path is the fallback when the Vietnam country CSV returns 404. Before insert, points from those area files are clipped to the Vietnam polygon: the OpenStreetMap provinces in `boundaries/vietnam_provinces_34.geojson`, whose coasts were clipped with Natural Earth. GADM is not used. A point that matches no province is not inserted. Hoàng Sa and Trường Sa are inside that file and are kept. Country CSVs for 2021–2025 are not clipped again. This does not delete detections already stored. At the start it reads `/api/data_availability/csv/<key>/ALL` and, for each sensor and day, requests standard processing when that product covers the day, otherwise NRT. NOAA-21 uses NRT when the availability CSV has no `VIIRS_NOAA21_SP` row. A window that crosses that boundary is split. Each request is at most 5 days. A non-OK or non-CSV response tries the other product only when availability says that product covers the date, not only on HTTP 404. A network error is recorded for that window and the rest of the catch-up continues. HTTP 429 waits for `Retry-After` (capped at 10 minutes) before the next try. If the availability call itself fails, the fallback list includes VIIRS S-NPP, NOAA-20, and MODIS standard processing and NRT, plus NOAA-21 NRT, and does not include `VIIRS_NOAA21_SP`. With `include_noaa` false, NOAA sensors are dropped before any of those requests are made. The map key is a path segment and is not logged. When `FIRMS_MAP_KEY` is unset the script logs `firms_area_catchup_skipped` with reason `missing_FIRMS_MAP_KEY` and continues with the country CSVs it already has.

The streamed loader assigns provinces and clusters events, then writes `out/sql/`. The script loads each path in `out/sql/order.txt` with:

```bash
npx wrangler d1 execute vn_wildfire --remote --file=<chunk>
```

Detection SQL is `INSERT OR IGNORE` on the primary key and on `UNIQUE (satellite, acq_datetime_utc, lat_e4, lon_e4)`. `ingested_at` is the fixed stamp `2021-01-01T00:00:00.000Z`, so an unchanged file keeps the same hash. Loading a chunk again does not add a second detection and does not change the province already stored. When the same detection id appears in both a standard-processing file and an NRT file, the standard-processing row is kept. Event rows are built in staging tables and swapped in one transaction. The swap does not delete live events up front, and the workflow does not pass `--reset-events`. A stopped run before the swap leaves the previous events in place.

Progress is one `pipeline_runs` row per chunk: `job` `backfill`, `source` the SQL path, `status` `ok` or `failed`, `detail` `core:<generation>:<sha256>` or `noaa:<generation>:<sha256>`. Detection chunks are skipped when that file hash already has status `ok` in the same mode, including when a later file changed the generation. Event, membership, daily-stat, and swap chunks are skipped only inside the same mode and generation, so a NOAA run reapplies the swap. A push does not execute a chunk the ledger already marks `ok`. Rows written before the mode prefix used `<generation>:<sha256>`. A core run still treats those as done: a detection file when the detail ends in its sha256, and a staging or swap file when the generation is the hash of this same chunk list. A NOAA run does not reuse those older rows. `INSERT OR IGNORE` still leaves the S-NPP and MODIS detection rows unchanged. A second identical run skips every chunk. A run that finished 5 of 12 chunks continues at chunk 6. After the chunks, one more row records `source` `coverage`. Its status is `ok` or `partial`, and `detail` is JSON `{ from, to, partial, missing, generation }`. `missing` is the list of area windows that failed. `/api/meta` `freshness.backfill` repeats `partial` and `missing`. `runs` on that route is the last 10 rows whose source has no `/`, so the SQL paths stay out of the response.

Do not run this workflow from a pull request. Do not pass `--remote` locally unless the remote write is intended.

## Rebuild daily stats after merge

The 2026 area search stored detections with no province, and 22 cron events still have daily stats that count 62 detections again on 2026-10-16 through 2026-10-18. Public reads already ignore `province IS NULL`. Five-year totals read `event_daily_stats`, so Tech Assistant rebuilds that table after this change is on `main`. The script does not delete detections and does not deploy.

From `pipeline/`:

```bash
npm run rebuild:daily-stats
```

That writes one SQL file per 31-day window, from `2021-01-01` through tomorrow UTC (exclusive), under `out/sql/rebuild-daily-stats/`. `order.txt` lists them. Each file deletes `event_daily_stats` for its days and inserts them again from detections whose `province` is not null. A detection on two events counts on the event with the latest `updated_at`. Hoàng Sa and Trường Sa stay.

Apply with the same script. It uses the D1 import lock that the remote backfill also writes (`pipeline_runs` row `job` `d1-import`, `source` `lock`). `--apply` refuses, and does not execute the SQL, when any of these is true:

- a Backfill workflow run is in progress (GitHub lists in-progress runs of `.github/workflows/backfill.yml` when `GITHUB_TOKEN`, `GH_TOKEN`, or `gh` auth is available)
- that lock row's latest `status` is `running` (`detail` is `backfill` or `rebuild-daily-stats`)
- D1 answers `Currently processing a long-running import`

```bash
npm run rebuild:daily-stats -- --apply
```

A refusal prints `Refusing to apply event_daily_stats.` and exits non-zero. The backfill writes the lock row before its remote imports and replaces it with `ok` or `failed` when that load stops. `--apply` writes the same row around its own imports. Do not apply with a bare `wrangler d1 execute --file` loop. That bypasses the lock.

During the backfill, that same long-running import error is retried after 30s, 60s, 120s, and 240s. The job then fails, so the missed chunk stays red.

Run `--apply` a second time. The second run replaces the same rows. Detection counts for 2026-10-16 through 2026-10-18 must match the first run, and `detections` must be unchanged.

Do not run this from a pull request. Do not delete rows from `detections`.

`OPEN_METEO_ENABLED` stays `"false"`. Open-Meteo is disabled and is not a production source. Forecast weather is the pipeline's ECMWF open-data path.
