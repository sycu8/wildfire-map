# Deploy

Deploy is `.github/workflows/deploy.yml`. It runs on a push to `main` and on `workflow_dispatch`. It does not run on pull requests. A manual run whose ref is `cursor/**` is skipped.

The workflow, from `pipeline/` unless noted:

1. `npm ci`
2. `npm test`
3. Build `web/` when `web/package.json` exists. Until that frontend is on `main`, the step copies `pipeline/public/coming-soon.html` to `web/dist/index.html`. That page is a short Vietnamese "Sắp ra mắt" notice, not a blank document.
4. `npx tsx scripts/hold-import-lock.ts acquire --role deploy`, then `npx wrangler d1 migrations apply vn_wildfire --remote`, then `npm run deploy -- --keep-vars`. The release step runs when the acquire step ran, including after a later failure.

Deploy does not run `wrangler secret put`. Setting `FIRMS_MAP_KEY` on every deploy would replace a good secret with an empty one whenever the GitHub secret is unset. Set the Worker secret once, from a machine that is already logged in to this account, and do not put the value in git:

```bash
(
  set -euo pipefail
  cd pipeline
  printf '%s' "$FIRMS_MAP_KEY" | npx wrangler secret put FIRMS_MAP_KEY
)
```

Repeat it only when the key itself changes.

Secrets already on the GitHub repository: `CLOUDFLARE_API_TOKEN`, `FIRMS_MAP_KEY`. There is no `CLOUDFLARE_ACCOUNT_ID` secret. The workflow sets `CLOUDFLARE_ACCOUNT_ID` to `4c15704ef706b9c8954cd6f9feb678d8`, and `pipeline/wrangler.jsonc` sets the same `account_id`. The account id is not a secret.

The Worker was renamed from `vn-wildfire-pipeline` to `vn-wildfire`. If a Worker named `vn-wildfire-pipeline` still exists in this account, remove its cron triggers so it does not keep pulling beside this one. This change does not delete that Worker.

Deploy and the remote backfill share the concurrency group `vn-wildfire-remote` with `cancel-in-progress: false` and `queue: max`. A migration does not overlap a backfill. Up to 100 pending runs stay queued, so a newer deploy does not cancel a backfill that is already waiting. An in-progress backfill still holds the group until it finishes. GitHub documents `queue` at <https://docs.github.com/en/actions/using-jobs/using-concurrency>. Tracing is off on this Worker (`observability.traces.enabled` is false) because FIRMS puts the map key in the request path and Workers traces record that URL. Logs stay on. The pipeline logger redacts a FIRMS key path segment before it writes a line.

D1 database id: `347ebc72-fd60-4ae8-b782-5ba604f5d4d3` (`vn_wildfire`). R2 binding `ASSETS` is the existing bucket `vn-wildfire-assets`. The canonical host is `https://chayrung.vn`. Keep all three custom domains in `pipeline/wrangler.jsonc`. The `orangecloud.vn` zone redirects both `firetrace.orangecloud.vn` and `chayrung.orangecloud.vn` directly to `https://chayrung.vn` with HTTP 301. The rule uses `concat("https://chayrung.vn", http.request.uri.path)` with query preservation enabled. It runs separately from Wrangler. Send API writes directly to the canonical host because clients may turn a redirected POST into a GET.

`./build.sh` builds `web/` and publishes through the release script described below. It does not apply migrations or set the secret, and it stops when `web/package.json` is missing. Use it only when the frontend, the migrations, and the Worker secret are already in place. Pull requests must not deploy.

The release command in `pipeline/` is `npm run deploy -- --keep-vars`. It uploads the hashed frontend bundles to `vn-wildfire-assets/web-releases/v1/` before calling Wrangler. The deployment token needs object write access to that bucket. Keep these objects available for older tabs and rollbacks. A direct `wrangler deploy` bypasses the upload. With `--dry-run` the release command skips all remote writes. The Worker serves current files from WEB, reads the archive only for missing or invalid bundles, and returns uncached errors for unknown versions.

Pull-request CI (`.github/workflows/ci.yml`) typechecks, runs tests, and bundles the Worker with `wrangler deploy --dry-run`. It does not deploy and does not call D1. If `web/dist/index.html` is missing it copies the same coming-soon page. It does not overwrite a real frontend build.

## Forest filter and daily stats, after merge

Merging this change onto `main` edits `pipeline/src/backfill/stream.ts`. That path is in `.github/workflows/backfill.yml`, so the merge starts Backfill on its own. The workflow applies D1 migrations first (so 0009 and 0010 land if they are not already there) and then loads the backfill, including about 670k `filter_reason` updates and the event swap. The swap writes `public_detection_count`, `public_sum_frp`, and `public_max_frp` from `filter_reason`. It stores 0 when a day has no public detection. It does not leave those columns NULL.

Do not start that workflow from a pull request. This pull request does not apply migrations, does not run the fill or the rebuild, and does not dispatch Backfill.

After the merge, from the repository root, in this order. Each block below is a subshell and starts with `cd pipeline`, so paste it from the repository root.

1. Wait until the Backfill run for the merge commit is green. A red run is not a cue to start the fill. A green check is not enough on its own. Under the guard on #25, a run whose `github.sha` is not the current `main` HEAD prints `Skipping backfill: github.sha … is not the current main HEAD …` and does not load, and the workflow can still finish green. That is the skipped-Backfill path. The load steps did not run, so nothing was imported, `out/r2` was not written on the runner, and `public_detection_count`, `public_sum_frp`, and `public_max_frp` can still be NULL because the swap did not run. Do not export, fill, upload, or rebuild on that path. Wait for a Backfill whose log shows the load imported. After that load, a day with no public detection stores 0, not NULL, and step 4's `null_public` is 0. The ledger also skips detection chunks already marked `ok`. Open the log and confirm that run imported rows before the fill.

   Deploy and Backfill both run `wrangler d1 migrations apply`. Keeping those two from applying migrations at the same time is #28. This order does not add that lock.

   Check the columns the workflow should have added:

   ```sql
   SELECT name FROM pragma_table_info('detections') WHERE name IN ('filter_reason', 'label');
   SELECT name FROM pragma_table_info('event_daily_stats') WHERE name LIKE 'public_%';
   ```

   Expect `filter_reason`, `label`, `public_detection_count`, `public_sum_frp`, and `public_max_frp`.

2. Confirm `0009_filter_reason.sql` and `0010_public_daily_stats.sql` are rows in `d1_migrations`, not only columns on the tables. `wrangler d1 execute --file` adds columns and does not write that table, so a later `wrangler d1 migrations apply` runs the file again and stops on `duplicate column name`.

   ```sql
   SELECT name FROM d1_migrations WHERE name IN ('0009_filter_reason.sql', '0010_public_daily_stats.sql');
   ```

   When a name from that query is missing and the matching columns from step 1 are missing too, apply with the migrations command below. It runs every unapplied file in `migrations/` once, including these two, and inserts each filename into `d1_migrations`. A filename already stored there is skipped.

   ```bash
   (
     set -euo pipefail
     cd pipeline
     npx wrangler d1 migrations apply vn_wildfire --remote
   )
   ```

   `0009_filter_reason.sql` adds `detections.filter_reason` and `label`. Its indexes use `CREATE INDEX IF NOT EXISTS`, so those two statements can run again. `0010_public_daily_stats.sql` adds `public_detection_count`, `public_sum_frp`, and `public_max_frp`. SQLite has no `ADD COLUMN IF NOT EXISTS`, so those ALTER statements cannot run again. `public_*` record the filtered event-day counts and are 0, not NULL, when a day has no public detection. `/api/stats` five-year totals read `province_daily_stats` when `province_daily_coverage` covers the window. That rollup counts a detection only when `filter_reason` is null or empty and `landcover_class` is 10 or 95. `npm run rebuild:daily-stats -- --apply` rewrites the stored rows. The firms cron uses the same predicate once 0009 is present.

   When the columns from step 1 are already present and the filename is still missing from `d1_migrations`, do not execute the migration file. Record it as applied. `INSERT OR IGNORE` matches the `name TEXT UNIQUE` column Wrangler creates. Create the bookkeeping table first when a previous `d1 execute --file` left the columns and never created `d1_migrations`:

   The block is a subshell so a paste into an interactive shell does not close the terminal. It records `0001` through `0006` as well as `0009` and `0010`. Each insert writes a row only when that file's objects are already present. `0001_init.sql` needs its eight tables and seven indexes. `0002_landcover.sql` needs `landcover_class`, the three `fire_events` columns, and its two indexes. `0003_province.sql` needs `detections.province` and its two indexes. `0004_pipeline_runs.sql` needs the `pipeline_runs` table and `idx_pipeline_runs_source`. `0005_heat_index.sql` needs `idx_detections_time_xy`. `0006_daily_stats_day.sql` needs `idx_event_daily_stats_day`. A missing object leaves that name unrecorded, so `migrations apply` can still add it. This recipe does not yet record `0007_province_notices.sql` (#21) or `0008_province_daily_stats.sql` (#27). Update those recipe lines after #21 and #27 rebase.

   ```bash
   (
     set -euo pipefail
     cd pipeline
     status=0
     npx wrangler d1 execute vn_wildfire --remote --command "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);" || status=$?
     if [ "$status" -ne 0 ]; then
       echo "could not ensure d1_migrations" >&2
       exit "$status"
     fi
     while IFS= read -r sql; do
       status=0
       npx wrangler d1 execute vn_wildfire --remote --command "$sql" || status=$?
       if [ "$status" -ne 0 ]; then
         echo "could not record migration" >&2
         exit "$status"
       fi
     done <<'SQL'
INSERT OR IGNORE INTO d1_migrations (name) SELECT '0001_init.sql' WHERE (SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('detections', 'fire_events', 'event_detections', 'event_daily_stats', 'event_detail', 'news_links', 'fwi_cell_state', 'fwi_daily')) = 8 AND (SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name IN ('idx_detections_time', 'idx_detections_lat_lon', 'idx_detections_source_time', 'idx_events_time', 'idx_events_centroid', 'idx_event_detections_detection', 'idx_fwi_daily_day')) = 7;
INSERT OR IGNORE INTO d1_migrations (name) SELECT '0002_landcover.sql' WHERE (SELECT COUNT(*) FROM pragma_table_info('detections') WHERE name = 'landcover_class') = 1 AND (SELECT COUNT(*) FROM pragma_table_info('fire_events') WHERE name IN ('forest_fraction', 'dominant_landcover', 'cropland_burn')) = 3 AND (SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name IN ('idx_detections_landcover', 'idx_events_cropland')) = 2;
INSERT OR IGNORE INTO d1_migrations (name) SELECT '0003_province.sql' WHERE (SELECT COUNT(*) FROM pragma_table_info('detections') WHERE name = 'province') = 1 AND (SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name IN ('idx_detections_province', 'idx_events_province')) = 2;
INSERT OR IGNORE INTO d1_migrations (name) SELECT '0004_pipeline_runs.sql' WHERE (SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'pipeline_runs') = 1 AND (SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_pipeline_runs_source') = 1;
INSERT OR IGNORE INTO d1_migrations (name) SELECT '0005_heat_index.sql' WHERE (SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_detections_time_xy') = 1;
INSERT OR IGNORE INTO d1_migrations (name) SELECT '0006_daily_stats_day.sql' WHERE (SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_event_daily_stats_day') = 1;
INSERT OR IGNORE INTO d1_migrations (name) SELECT '0009_filter_reason.sql' WHERE (SELECT COUNT(*) FROM pragma_table_info('detections') WHERE name IN ('filter_reason', 'label')) = 2 AND (SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name IN ('idx_detections_filter_reason', 'idx_detections_filter_reason_time')) = 2;
INSERT OR IGNORE INTO d1_migrations (name) SELECT '0010_public_daily_stats.sql' WHERE (SELECT COUNT(*) FROM pragma_table_info('event_daily_stats') WHERE name IN ('public_detection_count', 'public_sum_frp', 'public_max_frp')) = 3;
SQL
   )
   ```

   Check the `d1_migrations` query after the inserts. An empty result for a file means that file is not done. A count of 0 rows inserted for one statement is a missing object, not a failed command.

   If `filter_reason` is present and `label` is not, add the missing column, create the indexes, then run the 0009 insert above. The indexes are safe to repeat. The same rule applies to one missing `public_*` column: add that column, then run the 0010 insert. Do not re-run an ALTER for a column that is already there.

   ```sql
   ALTER TABLE detections ADD COLUMN label TEXT;
   CREATE INDEX IF NOT EXISTS idx_detections_filter_reason ON detections (filter_reason);
   CREATE INDEX IF NOT EXISTS idx_detections_filter_reason_time ON detections (filter_reason, acq_datetime_utc);
   INSERT OR IGNORE INTO d1_migrations (name)
   SELECT '0009_filter_reason.sql'
   WHERE (SELECT COUNT(*) FROM pragma_table_info('detections') WHERE name IN ('filter_reason', 'label')) = 2
     AND (SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name IN ('idx_detections_filter_reason', 'idx_detections_filter_reason_time')) = 2;
   ```

   The guarded script is for a local sqlite copy. It skips an ALTER whose column is already there. It does not write `d1_migrations` and it does not touch the remote database:

   ```bash
   (
     set -euo pipefail
     cd pipeline
     npm run migrate:guarded -- --db path/to/vn_wildfire.sqlite migrations/0009_filter_reason.sql
   )
   ```

   Run the two `pragma_table_info` queries and the `d1_migrations` query again before the fill.

3. Fill `filter_reason` on the remote database, then upload the GeoJSON and tiles.

   A running `wrangler d1 export` blocks other requests to that D1 database until it finishes. Cloudflare documents this as: a running export will block other database requests, and the export can take some time for a larger database, during which D1 is unavailable to serve queries. The fill and rebuild `wrangler d1 execute --remote --file` loops block D1 the same way, for the whole loop, and they use this same window. These two exports are the whole set. Do not export a third time for the tile upload.

   Before the first export, read the database size, then time that export with a clock. The measured duration is the number the window uses. Do not substitute a guessed duration.

   ```bash
   (
     set -euo pipefail
     cd pipeline
     npx wrangler d1 info vn_wildfire
   )
   ```

   The firms cron is `0 */3 * * *`: minute 0 of 00, 03, 06, 09, 12, 15, 18, and 21 UTC. The FWI cron is `0 18 * * *`, the same minute as the firms cron that hour. Treat 18:00 UTC the same way as the other cron hours. Start a D1 export, or a fill or rebuild `d1 execute --file` loop, only from HH:15 UTC after one of those hours, and only when the measured duration plus 15 minutes still ends before the next cron hour. The next cron is three hours after HH:00, so the late edge is that next hour minus the measured minutes and minus 15. When that sum is 25 minutes the late edge is HH+2:35, and the window is HH:15 to HH+2:35 UTC. A longer measurement moves the late edge earlier. If the measured duration plus 15 minutes does not fit, wait for the next cron hour and start at that hour's :15.

   The first export, and the first run of each d1 execute --file loop, has no measurement yet. Start it between HH:15 and HH:30 UTC (at least 2 h 15 min before the next cron). Time it. Use the first export's time for the re-check export, and each loop's own time for its second run. If a step is still running at HH+2:45 UTC, do not start the next step in this window.

   Confirm the cron that just fired has finished before HH:15. `finished_at` must be later than that cron minute. At 18:00 UTC both `firms` and `fwi` run, so both rows must be later than `18:00:00Z`. A missing row, or a `finished_at` that is still before the cron minute, means wait.

   ```bash
   (
     set -euo pipefail
     cd pipeline
     npx wrangler d1 execute vn_wildfire --remote --command "SELECT job, status, finished_at FROM pipeline_runs WHERE job IN ('firms', 'fwi') AND id IN (SELECT MAX(id) FROM pipeline_runs WHERE job IN ('firms', 'fwi') GROUP BY job);"
   )
   ```

   The Backfill check looks at `queued`, `in_progress`, `waiting`, `pending`, and `requested`. A successful `gh` call prints a JSON array. Zero runs is the number 0. A failed `gh` call, an empty string, or null is not zero: stop. The block changes into `pipeline` before `gh`, and `gh` still sees this repo. Do not run either export, or either `d1 execute --file` loop, on the skipped-Backfill path.

   The first export is read-only. It writes a SQL file and does not modify D1. Leave `--no-schema` and `--no-data` off: `--no-data` writes the schema only, so the file has no rows to compare, and `--no-schema` writes rows only. Import that file with `sqlite3` into `out/export/after-backfill.sqlite`. The fill reads that exact path.

   ```bash
   (
     set -euo pipefail
     cd pipeline
     for state in queued in_progress waiting pending requested; do
       status=0
       count=$(gh run list --workflow backfill.yml --status "$state" --json databaseId,status,url --jq 'if type == "array" then length else "null" end') || status=$?
       if [ "$status" -ne 0 ]; then
         echo "backfill check failed: gh run list --status ${state}" >&2
         exit "$status"
       fi
       if [ "$count" != "0" ]; then
         echo "backfill check is not zero for ${state} (got ${count:-null})" >&2
         exit 1
       fi
     done
     mkdir -p out/export
     status=0
     npx wrangler d1 export vn_wildfire --remote --output out/export/after-backfill.sql || status=$?
     if [ "$status" -ne 0 ]; then
       echo "d1 export failed" >&2
       exit "$status"
     fi
     rm -f out/export/after-backfill.sqlite
     sqlite3 out/export/after-backfill.sqlite < out/export/after-backfill.sql
   )
   ```

   The classifier reads `out/export/after-backfill.sqlite` and writes SQL. It does not connect to D1 and it does not modify that sqlite. Repeat the Backfill check inside this apply, because the export can outlast the previous check. Take the D1 import lock before the first file and release it after the last file, including when a file fails. The apply blocks D1 until the last file finishes, so start it only inside the quiet window above. Each command records its own exit code, because a failure inside `while read` must stop the loop.

   ```bash
   (
     set -euo pipefail
     cd pipeline
     for state in queued in_progress waiting pending requested; do
       status=0
       count=$(gh run list --workflow backfill.yml --status "$state" --json databaseId,status,url --jq 'if type == "array" then length else "null" end') || status=$?
       if [ "$status" -ne 0 ]; then
         echo "backfill check failed: gh run list --status ${state}" >&2
         exit "$status"
       fi
       if [ "$count" != "0" ]; then
         echo "backfill check is not zero for ${state} (got ${count:-null})" >&2
         exit 1
       fi
     done
     status=0
     npm run fill-filter -- --db out/export/after-backfill.sqlite --sql-out out/sql/fill-filter || status=$?
     if [ "$status" -ne 0 ]; then
       echo "fill-filter export failed" >&2
       exit "$status"
     fi
     npx tsx scripts/hold-import-lock.ts acquire
     order_file=out/sql/fill-filter/order.txt
     while IFS= read -r file; do
       status=0
       npx wrangler d1 execute vn_wildfire --remote --file="$file" || status=$?
       if [ "$status" -ne 0 ]; then
         echo "fill apply stopped: $file" >&2
         npx tsx scripts/hold-import-lock.ts release --status failed || true
         exit "$status"
       fi
     done < "$order_file"
     npx tsx scripts/hold-import-lock.ts release --status ok
   )
   ```

   `--sql-out` does not write the new reason onto the sqlite it read, so a second run against `out/export/after-backfill.sqlite` still plans the same updates. After the apply, take one fresh export in the same quiet window and check that file. Import it with `sqlite3` into `out/export/after-fill.sqlite` and run the generator again. The log must contain `"updates":0`, and the SQL file must contain `-- no rows` and no `UPDATE detections`. The block stops when that assertion fails. Any other count means remote rows still need updates. Do not start the tile upload or the rebuild.

   ```bash
   (
     set -euo pipefail
     cd pipeline
     for state in queued in_progress waiting pending requested; do
       status=0
       count=$(gh run list --workflow backfill.yml --status "$state" --json databaseId,status,url --jq 'if type == "array" then length else "null" end') || status=$?
       if [ "$status" -ne 0 ]; then
         echo "backfill check failed: gh run list --status ${state}" >&2
         exit "$status"
       fi
       if [ "$count" != "0" ]; then
         echo "backfill check is not zero for ${state} (got ${count:-null})" >&2
         exit 1
       fi
     done
     mkdir -p out/export
     status=0
     npx wrangler d1 export vn_wildfire --remote --output out/export/after-fill.sql || status=$?
     if [ "$status" -ne 0 ]; then
       echo "fresh d1 export failed" >&2
       exit "$status"
     fi
     rm -f out/export/after-fill.sqlite
     sqlite3 out/export/after-fill.sqlite < out/export/after-fill.sql
     rm -rf out/sql/fill-filter-check
     status=0
     npm run fill-filter -- --db out/export/after-fill.sqlite --sql-out out/sql/fill-filter-check | tee out/export/after-fill-check.log || status=$?
     if [ "$status" -ne 0 ]; then
       echo "fill re-check failed" >&2
       exit "$status"
     fi
     grep -q '"updates":0' out/export/after-fill-check.log || {
       echo "fill re-check updates is not 0" >&2
       exit 1
     }
     if grep -R 'UPDATE detections' out/sql/fill-filter-check --include='*.sql'; then
       echo "fill re-check still has UPDATE detections" >&2
       exit 1
     fi
     grep -R -q -- '-- no rows' out/sql/fill-filter-check --include='*.sql'
   )
   ```

   Do not change `.github/workflows/backfill.yml`. The workflow writes `out/r2` on the Actions runner and does not upload it, and that disk is gone when the job ends. Rebuild the tree locally only after the re-check above has printed `"updates":0`. That fresh export is the gate. `npm run backfill:remote` with no `--remote` and no `--include-noaa` is the regenerate: it builds `out/r2` from the same FIRMS load the workflow uses, then exits before any D1 execute. It takes no sqlite path. `NODE_OPTIONS=--max-old-space-size=6144` is the same margin the workflow uses.

   ```bash
   read -rsp "FIRMS_MAP_KEY: " FIRMS_MAP_KEY && echo && export FIRMS_MAP_KEY
   ```

   Run it in the same terminal, not inside ( ). It does not echo the key or write it to shell history. The regenerate block then requires `FIRMS_MAP_KEY` and does not print it. It deletes `out/r2`, `data/firms`, and `data/firms-area` first, then writes the log to `out/regen.log`. It stops before any `wrangler r2 object put` when that log contains `firms_area_catchup_skipped`, `firms_area_failed`, `archive_download_failed`, a `firms_area_not_csv` line with no `fallback` field, or any other `"event"` ending in `_failed` or `_skipped`. A partial tree is not published. A complete local run also logs `country_csv_skipped` (a year the country CSV does not serve) and `backfill_remote_skipped` (this command does not pass `--remote`). Those two lines are copied aside and removed before the catch-all, and the full log stays at `out/regen.full.log`. Do not create a bucket. Keys keep the layout already in `vn-wildfire-assets` (`fires/geojson/years/{year}.geojson`, `fires/tiles/{year}/{z}/{x}/{y}.json`, `fires/manifest.json`). Wrangler 4 writes R2 locally and exits 0 unless the put passes `--remote`. Upload every object except the manifest first, then upload `fires/manifest.json`. A pull request does not run this upload.

   ```bash
   (
     set -euo pipefail
     cd pipeline
     : "${FIRMS_MAP_KEY:?set FIRMS_MAP_KEY first}"
     rm -rf out/r2 data/firms data/firms-area
     NODE_OPTIONS=--max-old-space-size=6144 npm run backfill:remote 2>&1 | tee out/regen.log
     grep -q firms_area_catchup_skipped out/regen.log && { echo "regenerate stopped: firms_area_catchup_skipped" >&2; exit 1; }
     grep -q firms_area_failed out/regen.log && { echo "regenerate stopped: firms_area_failed" >&2; exit 1; }
     grep -q archive_download_failed out/regen.log && { echo "regenerate stopped: archive_download_failed" >&2; exit 1; }
     grep '"event":"firms_area_not_csv"' out/regen.log | grep -v -q '"fallback"' && { echo "regenerate stopped: firms_area_not_csv" >&2; exit 1; }
     cp out/regen.log out/regen.full.log
     grep -v -e '"event":"country_csv_skipped"' -e '"event":"backfill_remote_skipped"' out/regen.full.log > out/regen.log
     grep -Eq '"event":"[a-z_]*_(failed|skipped)"' out/regen.log && { echo "regenerate stopped: failure event in out/regen.log" >&2; exit 1; }
     find out/r2 -type f ! -name manifest.json | sort > out/r2-upload.txt
     find out/r2 -type f -name manifest.json | sort >> out/r2-upload.txt
     while IFS= read -r file; do
       key="${file#out/r2/}"
       status=0
       npx wrangler r2 object put "vn-wildfire-assets/${key}" --file="$file" --remote || status=$?
       if [ "$status" -ne 0 ]; then
         echo "export stopped: ${key}" >&2
         exit "$status"
       fi
     done < out/r2-upload.txt
   )
   ```

   `order.txt` lists the batch files. `--dry-run` only checks that plain `tsx` can load the script.

   Before filtering, Vietnam-only detections in the five-year window total **364,137**:

   ```sql
   SELECT COUNT(*) AS vietnam_detections
   FROM detections
   WHERE province IS NOT NULL
     AND acq_datetime_utc >= '2021-01-01T00:00:00Z';
   ```

   Expect 364,137. That count includes rows the map will hide.

   The filtered figure is the public subset. Record it from this query and use it in step 4:

   ```sql
   SELECT COUNT(*) AS filtered
   FROM detections
   WHERE province IS NOT NULL
     AND (filter_reason IS NULL OR filter_reason = '')
     AND acq_datetime_utc >= '2021-01-01T00:00:00Z';
   ```

   `filtered` is lower than 364,137. An empty `filter_reason` counts as public, the same as NULL.

4. Rebuild `event_daily_stats` with `npm run rebuild:daily-stats -- --apply`. That command writes the files and loads them while it holds the D1 import lock. Run the same Backfill check as step 3 first, including `requested`. Stop when any run is listed, and stop when `gh` fails or the count is not 0. The apply blocks D1 until the last file finishes. Start it only inside the same quiet window as the exports: HH:15 UTC after a cron hour, and only when the measured duration plus 15 minutes still ends before the next cron, including the 18:00 UTC FWI cron.

   ```bash
   (
     set -euo pipefail
     cd pipeline
     for state in queued in_progress waiting pending requested; do
       status=0
       count=$(gh run list --workflow backfill.yml --status "$state" --json databaseId,status,url --jq 'if type == "array" then length else "null" end') || status=$?
       if [ "$status" -ne 0 ]; then
         echo "backfill check failed: gh run list --status ${state}" >&2
         exit "$status"
       fi
       if [ "$count" != "0" ]; then
         echo "backfill check is not zero for ${state} (got ${count:-null})" >&2
         exit 1
       fi
     done
     npm run rebuild:daily-stats -- --apply
   )
   ```

   The script writes one SQL file per 31-day window, from `2021-01-01` through tomorrow UTC (exclusive), under `out/sql/rebuild-daily-stats/`. `order.txt` lists them. Each file deletes `event_daily_stats` for its days and inserts them again. `detection_count` is detections whose `province` is not null. `public_detection_count`, `public_sum_frp`, and `public_max_frp` are those same rows whose `filter_reason` is null or empty and whose `landcover_class` is 10 or 95. They are 0 rather than NULL when a day has no public detection. The `province_daily_stats` insert in the same file keeps only that public set, so a five-year `/api/stats` total drops a null class, Sơn La cropland, and every other non-forest row. A detection on two events counts on the event with the latest `updated_at`. Hoàng Sa and Trường Sa stay. The files require 0009 and 0010.

   ```sql
   SELECT COALESCE(SUM(s.detection_count), 0) AS vietnam_total,
          COALESCE(SUM(s.public_detection_count), 0) AS filtered
   FROM event_daily_stats AS s
   JOIN fire_events AS e ON e.id = s.event_id
   WHERE e.province IS NOT NULL
     AND s.day >= '2021-01-01';
   SELECT COUNT(*) AS null_public
   FROM event_daily_stats
   WHERE public_detection_count IS NULL
      OR public_sum_frp IS NULL
      OR public_max_frp IS NULL;
   ```

   `vietnam_total` is 364,137. `filtered` equals the public count from step 3. `null_public` is 0. A swap that omitted `public_*` used to NULL those columns and collapse a local five-year total from 3,662 to 35. That must not happen here.

   Run the apply loop a second time. The second run replaces the same rows. Detection counts for 2026-10-16 through 2026-10-18 must match the first run, and `detections` must be unchanged.

The map, the 3D view, the timeline, `/api/detections`, `/api/fires`, `/api/heat`, `/api/stats`, `/api/fire/{id}`, and `/api/tinh/{slug}` use `province IS NOT NULL` plus `filter_reason IS NULL OR filter_reason = ''` after step 3, and `landcover_class IN (10, 95)` when that column exists. A null province stays out of those reads. A non-empty `filter_reason` stays out too. A null class and Sơn La cropland stay out as soon as `landcover_class` exists, even while `filter_reason` is still empty. There is no layer or toggle for the hidden points. `/api/stats` five-year totals read `province_daily_stats` when the coverage marker covers the window. That rollup is forest-only after step 4. A marker left by an older rebuild still includes non-forest rows until then. A short window, and a long window with no marker, counts `detections` with the same predicate. A firms run classifies only the rows that run inserted, plus current 12-month cells whose detection-day set changed, and a run that inserts nothing writes nothing. The cron rewrites `province_daily_stats` for its days with the same public predicate when `filter_reason` exists, and adds the land-cover predicate when `landcover_class` exists.

A null land-cover class is not a public heat detection. Sơn La cropland is not public. The read hides both as soon as this code is deployed and `landcover_class` exists. Stored `filter_reason` for those rows stays empty until `fill-filter` runs again after this code is on `main`. The Backfill started by the earlier forest-filter merge used the previous classifier, so it does not write these reasons. `npm run rebuild:daily-stats -- --apply` rewrites `province_daily_stats` and `public_*` after that refill. Do not dispatch either from this pull request.

Do not run the fill or the rebuild from a pull request. Do not delete rows from `detections`.

## Remote backfill

`.github/workflows/backfill.yml` runs on a push to `main` that changes this workflow or a backfill script (`pipeline/scripts/backfill.ts`, `pipeline/scripts/load-remote-backfill.ts`, `pipeline/src/backfill.ts`, `pipeline/src/backfill/**`), and on `workflow_dispatch`. The job runs when the ref is `refs/heads/main`. A push always loads with `include_noaa` false. A person starts a manual run from the Actions tab on `main` and can set that input. Pull-request CI does not dispatch this workflow, and the workflow does not call `workflow_dispatch` itself. A dispatch whose ref is not `refs/heads/main` does not run the job.

A queued run can start after `main` has moved. The job fetches `refs/heads/main` with `git fetch --no-tags --depth=1 origin "+refs/heads/main:refs/remotes/origin/main"`, then compares `github.sha` with that commit. When they differ, it prints `::notice title=Backfill moved with main::` and checks out that commit with `git checkout --detach` before the install and the load. When the fetch or the checkout fails, the job prints `::error::` and exits non-zero, so the missing load stays red.

From `pipeline/` the job:

1. Takes the shared D1 import lock with `npx tsx scripts/hold-import-lock.ts acquire`. The job sets `GH_TOKEN` from `github.token` and the workflow permission `actions: read`, so that step can list Backfill and Deploy runs. The row is `pipeline_runs` `job` `d1-import`, `source` `lock`, `detail` `backfill:run:<GITHUB_RUN_ID>`. A SELECT for that row uses `wrangler d1 execute --remote --json --command`. A remote `--file` import does not return SELECT rows.
2. Applies D1 migrations on `vn_wildfire` with `--remote`, so `pipeline_runs` exists before the load. The lock is already held, so a rebuild cannot start during that migration. Deploy takes the same lock, with `detail` `deploy:run:<GITHUB_RUN_ID>`, before its own migration.
3. Runs `npm run backfill:remote -- --remote`. The dispatch input `include_noaa` defaults to false. When it is true, the job runs `npm run backfill:remote -- --remote --include-noaa` instead. With `--remote`, that script takes the same lock before it downloads CSVs or builds SQL. The workflow already holds `backfill:run:<GITHUB_RUN_ID>`, so the script leaves the row in place.
4. Releases the lock with `npx tsx scripts/hold-import-lock.ts release` when the acquire step ran, including when a later step failed. A manual `--remote` run that took the lock itself releases it when that process stops. The lock therefore covers migrations, download, build, and import.

A queued job keeps the workflow file from the commit that queued it. After `git checkout --detach`, that file runs against the new tree. `queue: max` starts the next run only after this one finishes, so the same commit can be loaded twice, once by the old file and once by the new file. The ledger skips a chunk whose hash is already `ok`. When this commit is not `origin/main` and an older active run (queued, waiting, requested, pending, or in progress) has that `origin/main` `head_sha`, this newer run prints `::error::` and exits non-zero. An older run is not failed because a newer run is queued. When the list cannot be read, the job prints `::notice title=Backfill run list unavailable::` and continues. An unknown list does not fail the moved run. That would hide the load.

That script regenerates the backfill. Public country CSVs cover 2021–2025 (VIIRS S-NPP and MODIS). A year from 2026 onward is not requested as a country CSV, because those URLs return 404; the log line is `country_csv_skipped`. NOAA-20 and NOAA-21 are downloaded only when `include_noaa` is true. The archive step still needs `EARTHDATA_TOKEN` and only covers through 2025. A missing token logs `earthdata_archive_skipped` and the public files still load. The loader reads each country CSV one line at a time and writes D1 SQL in bounded chunks. Detection tiles and the year GeoJSON are written one zoom of one year at a time under `out/r2/`; that job does not upload them. The workflow sets `NODE_OPTIONS=--max-old-space-size=6144` as a margin around that working set. Detection SQL is `INSERT OR IGNORE`, so a later NOAA run does not duplicate or rewrite the S-NPP and MODIS rows already stored. Events are built in `*_load` tables. A cron event keeps a different `updated_at` and is copied onto those tables in id and day slices before the swap, so it stays. An event that shares this load's `updated_at` is the previous backfill clustering. It is not copied, so either `include_noaa` mode replaces the other when the old tables are dropped after the rename.

The same run then calls the FIRMS area API for 1 January 2026 through today. That path is the fallback when the Vietnam country CSV returns 404. Before insert, points from those area files are clipped to the Vietnam polygon: the OpenStreetMap provinces in `boundaries/vietnam_provinces_34.geojson`, whose coasts were clipped with Natural Earth. GADM is not used. A point that matches no province is not inserted. Hoàng Sa and Trường Sa are inside that file and are kept. Country CSVs for 2021–2025 are not clipped again. This does not delete detections already stored. At the start it reads `/api/data_availability/csv/<key>/ALL` and, for each sensor and day, requests standard processing when that product covers the day, otherwise NRT. NOAA-21 uses NRT when the availability CSV has no `VIIRS_NOAA21_SP` row. A window that crosses that boundary is split. Each request is at most 5 days. A non-OK or non-CSV response tries the other product only when availability says that product covers the date, not only on HTTP 404. A network error is recorded for that window and the rest of the catch-up continues. HTTP 429 waits for `Retry-After` (capped at 10 minutes) before the next try. If the availability call itself fails, the fallback list includes VIIRS S-NPP, NOAA-20, and MODIS standard processing and NRT, plus NOAA-21 NRT, and does not include `VIIRS_NOAA21_SP`. With `include_noaa` false, NOAA sensors are dropped before any of those requests are made. The map key is a path segment and is not logged. When `FIRMS_MAP_KEY` is unset the script logs `firms_area_catchup_skipped` with reason `missing_FIRMS_MAP_KEY` and continues with the country CSVs it already has.

The streamed loader assigns provinces and clusters events, then writes `out/sql/`. While the import lock is held, the script executes each path in `out/sql/order.txt` on `vn_wildfire` with `--remote`. Do not copy that into a shell loop. A bare `wrangler d1 execute --file` loop bypasses the lock. `order.txt` lists detection files, then the swap reset and indexes, then `sql/filter_reason_*.sql`, then events, membership, daily stats, and the remaining swap files. A glob of `out/sql/*.sql` sorts `filter_reason` after `events_swap` and skips the ledger. Do not paste a glob.

Detection SQL is `INSERT OR IGNORE` on the primary key and on `UNIQUE (satellite, acq_datetime_utc, lat_e4, lon_e4)`. `ingested_at` is the fixed stamp `2021-01-01T00:00:00.000Z`, so an unchanged file keeps the same hash. Loading a chunk again does not add a second detection and does not change the province already stored. When the same detection id appears in both a standard-processing file and an NRT file, the standard-processing row is kept. Event rows are built in `fire_events_load`, `event_detections_load`, and `event_daily_stats_load`. Each index, each cron fold, the count check, the rename, and the drop of the previous tables is its own `wrangler d1 execute --file`. Indexes are created on the empty load tables, before the insert chunks, one index per call. The rename file is only `ALTER TABLE ... RENAME`: `fire_events` to `fire_events_old`, then `fire_events_load` to `fire_events`, and the same for memberships and daily stats. Live rows are not updated until that rename. The workflow does not pass `--reset-events`. A stopped run before the rename leaves the previous events in place. The loader reads `sqlite_master` with `--command` before the first chunk. If a live table is missing and its `*_old` table is present, it renames `*_old` back and logs `event_swap_restored`. Before the count file and again before the rename, it counts stamp rows on the load tables with `--command`. Members must equal the staged count, plus `event_swap_member_delta` when that table records cron detections that share a staged event id. The count file is the step that inserts those rows. Any other difference logs `event_swap_count_mismatch` and does not rename. A non-zero delta logs `event_swap_member_delta`. When the rename already committed and the progress row is missing, those two chunks are marked `ok` without running again, and a later file drops `*_old`.

Progress is one `pipeline_runs` row per chunk: `job` `backfill`, `source` the SQL path, `status` `ok` or `failed`, `detail` `core:<generation>:<sha256>` or `noaa:<generation>:<sha256>`. Detection chunks are skipped when that file hash already has status `ok` in the same mode, including when a later file changed the generation. Event, membership, daily-stat, and swap chunks are skipped only inside the same mode and generation, so a NOAA run reapplies the swap. A push does not execute a chunk the ledger already marks `ok`. Rows written before the mode prefix used `<generation>:<sha256>`. A core run still treats those as done: a detection file when the detail ends in its sha256, and a staging or swap file when the generation is the hash of this same chunk list. A NOAA run does not reuse those older rows. `INSERT OR IGNORE` still leaves the S-NPP and MODIS detection rows unchanged. A second identical run skips every chunk. A run that finished 5 of 12 chunks continues at chunk 6. After the chunks, one more row records `source` `coverage`. Its status is `ok` or `partial`, and `detail` is JSON `{ from, to, partial, missing, generation }`. `missing` is the list of area windows that failed. `/api/meta` `freshness.backfill` repeats `partial` and `missing`. `runs` on that route is the last 10 rows whose source has no `/`, so the SQL paths stay out of the response.

## Recovery after the 2026-10-19 swap failure

Backfill run [39179119124](https://github.com/sycu8/wildfire-map/actions/runs/39179119124) on `f5da8d40` applied 147 chunks and then failed in `sql/events_swap.sql` with `D1 DB exceeded its CPU time limit and was reset`. There was no `backfill_remote_done`. The live tables were still the previous ones (about 669,705 detections). Staging tables were left behind: `event_detections_load` (about 375.8k rows), `fire_events_load` (about 215.1k), and `event_daily_stats_load` (about 229.6k).

After this change is on `main`, re-dispatch Backfill from the Actions tab. Do not run D1 commands by hand. The new run's `sql/events_swap_reset.sql` is `DROP TABLE IF EXISTS` on those `*_load` tables and any `*_old` tables, then the event chunks build the load tables again. Live rows stay where they are until the rename file.

## Recovery after the 2026-10-19 count mismatch

Backfill run [39185640251](https://github.com/sycu8/wildfire-map/actions/runs/39185640251) on `5f480f8e` finished every load chunk and then stopped at `sql/events_swap_count.sql` with `event_swap_count_mismatch`. Expected members were 375769 and `event_detections_load` had 375780. Events and daily stats matched. Nothing was renamed or dropped. Live tables were unchanged. The leftovers are `fire_events_load`, `event_detections_load`, and `event_daily_stats_load` (no `*_old`).

After this change is on `main`, re-dispatch Backfill from the Actions tab. Do not run D1 commands by hand. `sql/events_swap_reset.sql` drops those `*_load` tables first, and the run builds them again.

Do not run this workflow from a pull request. Do not pass `--remote` locally unless the remote write is intended.

## Rebuild daily stats after merge

The 2026 area search stored detections with no province, and 22 cron events still have daily stats that count 62 detections again on 2026-10-16 through 2026-10-18. Public reads already ignore `province IS NULL`. Deploy applies migration `0008_province_daily_stats.sql` before the Worker. Five-year totals read `province_daily_stats` only after the last SQL file writes `province_daily_coverage` for the whole window. A table with some days and no marker is not used. Tech Assistant rebuilds both daily tables, the stored event detection counts, and that marker, after this change is on `main`. The script does not delete detections and does not deploy. The default end day is the next calendar day in Asia/Ho_Chi_Minh.

From `pipeline/`:

```bash
npm run rebuild:daily-stats
```

That writes one SQL file per 31-day window, from `2021-01-01` through the day after today in Asia/Ho_Chi_Minh (exclusive), under `out/sql/rebuild-daily-stats/`, then one last file that updates `fire_events.detection_count` and writes `province_daily_coverage`. `order.txt` lists them in that order. Each day file creates `province_daily_stats` if needed, deletes `event_daily_stats` and `province_daily_stats` for its days, and inserts them again. Event-day `detection_count` is detections whose `province` is not null. Province rows are those detections whose `filter_reason` is also null or empty and whose `landcover_class` is 10 or 95. A day file does not write the coverage marker. A detection on two events counts on the event with the latest `updated_at`. Province rows group by `detections.province`, so a five-year total uses the same province as a one-year total. The last file sets each event's `detection_count` to its winning Vietnam members (0 when none remain) and marks the rollup complete from `--from` through `--to`. It does not delete the event. Hoàng Sa and Trường Sa stay. A later backfill deletes that marker so the map counts detections until the next full rebuild. The cron rewrites every UTC day from the day before `end_day` through today UTC and through the UTC day that contains the end of the current Vietnam day, including days with no fires, and moves `end_day` forward in that same transaction. The same batch also rewrites empty days through the Vietnam day three hours ahead, so `end_day` still covers the next `0 */3 * * *` slot. The past-day range does not change. It does not change `start_day` and does not insert the marker. A gap does not move `end_day`. A failed batch leaves the old `end_day`.

Apply with the same script. It uses the D1 import lock that the remote backfill and Deploy also write (`pipeline_runs` row `job` `d1-import`, `source` `lock`). The lock read is `wrangler d1 execute vn_wildfire --remote --json --command "SELECT status, detail, started_at FROM pipeline_runs WHERE job = 'd1-import' AND source = 'lock' ORDER BY id DESC LIMIT 1"`. A remote `--file` import returns a summary row and no SELECT rows, so it cannot be used for that read. `--apply` checks Backfill and Deploy runs whose status is `queued`, `waiting`, `requested`, `pending`, or `in_progress`. It refuses, and does not execute the SQL, when any of these is true:

- Backfill or Deploy status is null or unknown. That includes no `GITHUB_TOKEN` or `GH_TOKEN`, and `gh` missing or not logged in. The only opt-out is `--i-checked-no-backfill`. That flag prints a warning on stderr and logs `rebuild_apply_unchecked_backfill`. It does not bypass a known active run, a held or unreadable lock, a long-running import, or a lock that is at least 2 hours old. Takeover needs a known status with zero active runs.
- a Backfill or Deploy workflow run is queued, waiting, requested, pending, or in progress
- the lock row cannot be parsed (an unreadable payload is held, not free)
- the latest lock `status` is `running` for another owner and the row is younger than 2 hours, or it is at least 2 hours old while a writer run is still active or the status check is unknown
- D1 answers `Currently processing a long-running import`

```bash
npm run rebuild:daily-stats -- --apply
```

A refusal prints `Refusing to apply event_daily_stats.` and exits non-zero. Backfill and Deploy take the lock before migrations. A `--remote` backfill takes it again before downloads when this process does not already hold `backfill:run:<GITHUB_RUN_ID>`, and releases it when the process stops. `--apply` takes it before the first stats file and releases it after the last file in `order.txt`, and also on SIGINT, SIGTERM, and SIGHUP. A manual run's owner is `user@host:pid:timestamp`. A second `--apply` refuses while that owner still holds the lock. The compare-and-set update matches only when the latest row is not already `running`, and the process then reads the row back with `--command` and continues only when `detail` is its own owner. `meta.changes` alone does not count as acquired. Do not apply with a bare `wrangler d1 execute --file` loop. That bypasses the lock.

A killed run can leave the row at `status` `running`. Do not hand-edit that row while a Backfill or Deploy run is queued, waiting, requested, pending, or in progress. The acquire log prints the owner id. From `pipeline/`:

```text
npm run lock:release -- --owner <id>
```

That releases a running lock whose `detail` is `<id>`. If the row is held by a different owner, the command refuses until you pass `--force`. `--i-checked-no-backfill` does not take over a lock that is at least 2 hours old. Takeover runs only when the GitHub check returns zero active Backfill and Deploy runs. Then `--apply` marks the stale row `failed` and takes the lock.

During the backfill, a transient remote execute, including `Currently processing a long-running import`, is retried after 30s, 60s, 120s, and 240s. The fifth attempt does not wait again. The job then fails, so the missed chunk stays red.

Run `--apply` a second time. The second run replaces the same rows. Detection counts for 2026-10-16 through 2026-10-18 must match the first run, and `detections` must be unchanged.

While a file is loading, `/api/stats` may answer `503` with `{ "error": "stats_unavailable" }` and `/api/meta` may answer `503` with `{ "error": "meta_unavailable" }`, each with `Retry-After: 30` and `Cache-Control: no-store`, instead of `500`. The map retries both and still draws detections, with the status line `Đang cập nhật dữ liệu`. A 503 during this rebuild is not a failed deploy.

### Check the rebuild

From `pipeline/`, after both `--apply` runs. Each command is one statement.

Per-year Vietnam totals. These two results must match year for year:

```bash
npx wrangler d1 execute vn_wildfire --remote --command="SELECT substr(acq_datetime_utc, 1, 4) AS year, COUNT(*) AS detections FROM detections WHERE province IS NOT NULL GROUP BY year ORDER BY year;"
npx wrangler d1 execute vn_wildfire --remote --command="SELECT substr(day, 1, 4) AS year, SUM(detection_count) AS detections FROM province_daily_stats GROUP BY year ORDER BY year;"
```

16–18 October 2026. These three numbers must be equal. A higher total in either stats table means those 62 detections are still counted twice:

```bash
npx wrangler d1 execute vn_wildfire --remote --command="SELECT COUNT(*) AS detections FROM detections WHERE province IS NOT NULL AND acq_datetime_utc >= '2026-10-16' AND acq_datetime_utc < '2026-10-19';"
npx wrangler d1 execute vn_wildfire --remote --command="SELECT COALESCE(SUM(detection_count), 0) AS detections FROM event_daily_stats WHERE day >= '2026-10-16' AND day < '2026-10-19';"
npx wrangler d1 execute vn_wildfire --remote --command="SELECT COALESCE(SUM(detection_count), 0) AS detections FROM province_daily_stats WHERE day >= '2026-10-16' AND day < '2026-10-19';"
```

Stored event counts. `mismatched` must be 0:

```bash
npx wrangler d1 execute vn_wildfire --remote --command="SELECT COUNT(*) AS mismatched FROM fire_events AS fe WHERE fe.detection_count != (SELECT COUNT(*) FROM (SELECT ed.event_id AS event_id, ROW_NUMBER() OVER (PARTITION BY ed.detection_id ORDER BY e.updated_at DESC, e.id DESC) AS rn FROM event_detections AS ed JOIN fire_events AS e ON e.id = ed.event_id JOIN detections AS d ON d.id = ed.detection_id WHERE d.province IS NOT NULL) AS winners WHERE winners.rn = 1 AND winners.event_id = fe.id);"
```

Do not run this from a pull request. Do not delete rows from `detections`.

Forecast weather is the pipeline's ECMWF open-data path, with ERA5 for history. The Worker does not call a weather API.
