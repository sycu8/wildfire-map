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

D1 database id: `347ebc72-fd60-4ae8-b782-5ba604f5d4d3` (`vn_wildfire`). R2 binding `ASSETS` is the existing bucket `vn-wildfire-assets`. The route is exactly:

```json
[{ "pattern": "chayrung.orangecloud.vn", "custom_domain": true }]
```

`./build.sh` builds `web/` and then runs `wrangler deploy`. It does not apply migrations or set the secret, and it stops when `web/package.json` is missing. Use it only when the frontend, the migrations, and the Worker secret are already in place. Pull requests must not deploy.

Pull-request CI (`.github/workflows/ci.yml`) typechecks, runs tests, and bundles the Worker with `wrangler deploy --dry-run`. It does not deploy and does not call D1. If `web/dist/index.html` is missing it copies the same coming-soon page. It does not overwrite a real frontend build.

## Remote backfill

`.github/workflows/backfill.yml` is `workflow_dispatch` only. The job runs when the ref is `refs/heads/main`. A dispatch from a pull-request branch does nothing. Tech Assistant runs it on `main` after this Worker is merged. It does not run on pull requests or on `cursor/**`.

From `pipeline/` the job:

1. Applies D1 migrations on `vn_wildfire` with `--remote`, so `pipeline_runs` exists.
2. Runs `npm run backfill:remote -- --remote`.

That script regenerates the backfill. Public country CSVs cover 2021–2025 (VIIRS S-NPP and MODIS). A year from 2026 onward is not requested as a country CSV, because those URLs return 404; the log line is `country_csv_skipped`. NOAA-20 and NOAA-21 country files are downloaded only when `EARTHDATA_TOKEN` is set, and only through 2025. A missing token logs `earthdata_archive_skipped` and the public files still load.

The same run then calls the FIRMS area API for 1 January 2026 through today. Each window is at most 5 days, which is the area API day-range limit. Every window requests VIIRS S-NPP, NOAA-20, NOAA-21, and MODIS standard processing. Windows that start within 60 days of today also request the NRT products. A 404 on standard processing retries that sensor's NRT product once. The map key is a path segment and is not logged. When `FIRMS_MAP_KEY` is unset the script logs `firms_area_catchup_skipped` with reason `missing_FIRMS_MAP_KEY` and continues with the country CSVs it already has.

`buildBackfill` assigns provinces and clusters events, then writes `out/sql/`. The script loads each path in `out/sql/order.txt` with:

```bash
npx wrangler d1 execute vn_wildfire --remote --file=<chunk>
```

Detection SQL is `INSERT OR IGNORE` on the primary key and on `UNIQUE (satellite, acq_datetime_utc, lat_e4, lon_e4)`. Loading a chunk again does not add a second detection and does not change the province already stored. Event SQL deletes and rebuilds `fire_events`, `event_detections`, and `event_daily_stats`, which is what makes clustered events match the detections `/api/fires` and `/api/stats` read.

Progress is one `pipeline_runs` row per chunk: `job` `backfill`, `source` the SQL path, `status` `ok` or `failed`, `detail` `<generation>:<sha256>`. The generation is the hash of every chunk path and file hash. A chunk is skipped only when that same generation and file hash already has status `ok`, so a changed SQL set runs again and a stopped run continues at the first chunk that did not finish. After the chunks, one more row records `source` `coverage` and `detail` `<from>..<to> <generation>` from the detections that were built.

Do not run this workflow from a pull request. Do not pass `--remote` locally unless the remote write is intended.

`OPEN_METEO_ENABLED` stays `"false"`. The free Open-Meteo API is non-commercial. Forecast weather is the pipeline's ECMWF open-data path.
