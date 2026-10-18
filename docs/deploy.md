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
(
  set -euo pipefail
  cd pipeline
  printf '%s' "$FIRMS_MAP_KEY" | npx wrangler secret put FIRMS_MAP_KEY
)
```

Repeat it only when the key itself changes.

Secrets already on the GitHub repository: `CLOUDFLARE_API_TOKEN`, `FIRMS_MAP_KEY`. There is no `CLOUDFLARE_ACCOUNT_ID` secret. The workflow sets `CLOUDFLARE_ACCOUNT_ID` to `4c15704ef706b9c8954cd6f9feb678d8`, and `pipeline/wrangler.jsonc` sets the same `account_id`. The account id is not a secret.

The Worker was renamed from `vn-wildfire-pipeline` to `vn-wildfire`. If a Worker named `vn-wildfire-pipeline` still exists in this account, remove its cron triggers so it does not keep pulling beside this one. This change does not delete that Worker.

Deploy uses the concurrency group `vn-wildfire-remote`. The remote backfill uses group `backfill` with `cancel-in-progress: false`, so a second backfill waits and does not cancel the one already running. Tracing is off on this Worker (`observability.traces.enabled` is false) because FIRMS puts the map key in the request path and Workers traces record that URL. Logs stay on. The pipeline logger redacts a FIRMS key path segment before it writes a line.

D1 database id: `347ebc72-fd60-4ae8-b782-5ba604f5d4d3` (`vn_wildfire`). R2 binding `ASSETS` is the existing bucket `vn-wildfire-assets`. The canonical public host is `https://firetrace.orangecloud.vn`. The Worker is attached to both public hostnames. `chayrung.orangecloud.vn` stays so the zone 301 still has a Worker route:

```json
[{ "pattern": "firetrace.orangecloud.vn", "custom_domain": true }, { "pattern": "chayrung.orangecloud.vn", "custom_domain": true }]
```

`https://firetrace.orangecloud.vn` is the canonical public URL. The previous hostname returns HTTP 301 to it, and it stays on this Worker so that zone redirect still has a route. This file records the routes. It does not deploy them.

`./build.sh` builds `web/` and then runs `wrangler deploy`. It does not apply migrations or set the secret, and it stops when `web/package.json` is missing. Use it only when the frontend, the migrations, and the Worker secret are already in place. Pull requests must not deploy.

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

   `0009_filter_reason.sql` adds `detections.filter_reason` and `label`. Its indexes use `CREATE INDEX IF NOT EXISTS`, so those two statements can run again. `0010_public_daily_stats.sql` adds `public_detection_count`, `public_sum_frp`, and `public_max_frp`. SQLite has no `ADD COLUMN IF NOT EXISTS`, so those ALTER statements cannot run again. Five-year totals sum `public_*`. They do not fall back to `detection_count`.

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

   The classifier reads `out/export/after-backfill.sqlite` and writes SQL. It does not connect to D1 and it does not modify that sqlite. Repeat the Backfill check inside this apply, because the export can outlast the previous check. The `d1 execute --file` loop blocks D1 until the last file finishes, so start it only inside the quiet window above. Each command records its own exit code, because a failure inside `while read` must stop the loop.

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
     while IFS= read -r file; do
       status=0
       npx wrangler d1 execute vn_wildfire --remote --file="$file" || status=$?
       if [ "$status" -ne 0 ]; then
         echo "fill apply stopped: $file" >&2
         exit "$status"
       fi
     done < out/sql/fill-filter/order.txt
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

   Do not change `.github/workflows/backfill.yml`. The workflow writes `out/r2` on the Actions runner and does not upload it, and that disk is gone when the job ends. Rebuild the tree locally only after the re-check above has printed `"updates":0`. That fresh export is the gate. `npm run backfill:remote` with no `--remote` and no `--include-noaa` is the regenerate: it builds `out/r2` from the same FIRMS load the workflow uses, then exits before any D1 execute. It takes no sqlite path. `NODE_OPTIONS=--max-old-space-size=6144` is the same margin the workflow uses. Put the key in the environment with `export` before the block. Do not echo it, and do not print `$FIRMS_MAP_KEY`.

   ```bash
   (
     set -euo pipefail
     cd pipeline
     export FIRMS_MAP_KEY=...
   )
   ```

   Replace `...` with the key. The regenerate block then requires `FIRMS_MAP_KEY` and does not print it. It deletes `out/r2`, `data/firms`, and `data/firms-area` first, then writes the log to `out/regen.log`. It stops before any `wrangler r2 object put` when that log contains `firms_area_catchup_skipped`, `firms_area_failed`, `archive_download_failed`, a `firms_area_not_csv` line with no `fallback` field, or any other `"event"` ending in `_failed` or `_skipped`. A partial tree is not published. A complete local run also logs `country_csv_skipped` (a year the country CSV does not serve) and `backfill_remote_skipped` (this command does not pass `--remote`). Those two lines are copied aside and removed before the catch-all, and the full log stays at `out/regen.full.log`. Do not create a bucket. Keys keep the layout already in `vn-wildfire-assets` (`fires/geojson/years/{year}.geojson`, `fires/tiles/{year}/{z}/{x}/{y}.json`, `fires/manifest.json`). Wrangler 4 writes R2 locally and exits 0 unless the put passes `--remote`. Upload every object except the manifest first, then upload `fires/manifest.json`. A pull request does not run this upload.

   ```bash
   (
     set -euo pipefail
     set -o pipefail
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

4. Rebuild `event_daily_stats`, then apply the files. Run the same Backfill check as step 3 first, including `requested`. Stop when any run is listed, and stop when `gh` fails or the count is not 0. The `d1 execute --file` loop blocks D1 until the last file finishes. Start it only inside the same quiet window as the exports: HH:15 UTC after a cron hour, and only when the measured duration plus 15 minutes still ends before the next cron, including the 18:00 UTC FWI cron.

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
     npm run rebuild:daily-stats || status=$?
     if [ "$status" -ne 0 ]; then
       echo "rebuild export failed" >&2
       exit "$status"
     fi
     while IFS= read -r file; do
       status=0
       npx wrangler d1 execute vn_wildfire --remote --file="$file" || status=$?
       if [ "$status" -ne 0 ]; then
         echo "rebuild apply stopped: $file" >&2
         exit "$status"
       fi
     done < out/sql/rebuild-daily-stats/order.txt
   )
   ```

   The script writes one SQL file per 31-day window, from `2021-01-01` through tomorrow UTC (exclusive), under `out/sql/rebuild-daily-stats/`. `order.txt` lists them. Each file deletes `event_daily_stats` for its days and inserts them again. `detection_count` is detections whose `province` is not null. `public_detection_count`, `public_sum_frp`, and `public_max_frp` are those same rows whose `filter_reason` is null or empty, and they are 0 rather than NULL when a day has no public detection. A detection on two events counts on the event with the latest `updated_at`. Hoàng Sa and Trường Sa stay. The files require 0009 and 0010.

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

The public read uses one province predicate, `province IS NOT NULL`, plus `filter_reason IS NULL OR filter_reason = ''` after step 3. A null province stays out of the map and the totals. A firms run classifies only the rows that run inserted, plus current 12-month cells whose detection-day set changed, and a run that inserts nothing writes nothing.

WorldCover is not on production yet. A null land-cover class stays a public heat detection. After land cover is stored, run step 3 again and then step 4. That rerun is a follow-up, not a blocker for this deploy.

Do not run the fill or the rebuild from a pull request. Do not delete rows from `detections`.

## Remote backfill

`.github/workflows/backfill.yml` runs on a push to `main` that changes this workflow or a backfill script (`pipeline/scripts/backfill.ts`, `pipeline/scripts/load-remote-backfill.ts`, `pipeline/src/backfill.ts`, `pipeline/src/backfill/**`), and on `workflow_dispatch`. The job runs when the ref is `refs/heads/main`. A push always loads with `include_noaa` false. A manual run can set that input. A dispatch from a pull-request branch does nothing. It does not run on pull requests.

From `pipeline/` the job:

1. Applies D1 migrations on `vn_wildfire` with `--remote`, so `pipeline_runs` exists.
2. Runs `npm run backfill:remote -- --remote`. The dispatch input `include_noaa` defaults to false. When it is true, the job runs `npm run backfill:remote -- --remote --include-noaa` instead.

That script regenerates the backfill. Public country CSVs cover 2021–2025 (VIIRS S-NPP and MODIS). A year from 2026 onward is not requested as a country CSV, because those URLs return 404; the log line is `country_csv_skipped`. NOAA-20 and NOAA-21 are downloaded only when `include_noaa` is true. The archive step still needs `EARTHDATA_TOKEN` and only covers through 2025. A missing token logs `earthdata_archive_skipped` and the public files still load. The loader reads each country CSV one line at a time and writes D1 SQL in bounded chunks. Detection tiles and the year GeoJSON are written one zoom of one year at a time under `out/r2/`; that job does not upload them. The workflow sets `NODE_OPTIONS=--max-old-space-size=6144` as a margin around that working set. Detection SQL is `INSERT OR IGNORE`, so a later NOAA run does not duplicate or rewrite the S-NPP and MODIS rows already stored. The event swap deletes events that share this load's `updated_at` and are not in the new clustering, so either `include_noaa` mode replaces the other. Cron events keep a different `updated_at` and stay.

The same run then calls the FIRMS area API for 1 January 2026 through today. That path is the fallback when the Vietnam country CSV returns 404. Before insert, points from those area files are clipped to the Vietnam polygon: the OpenStreetMap provinces in `boundaries/vietnam_provinces_34.geojson`, whose coasts were clipped with Natural Earth. GADM is not used. A point that matches no province is not inserted. Hoàng Sa and Trường Sa are inside that file and are kept. Country CSVs for 2021–2025 are not clipped again. This does not delete detections already stored. At the start it reads `/api/data_availability/csv/<key>/ALL` and, for each sensor and day, requests standard processing when that product covers the day, otherwise NRT. NOAA-21 uses NRT when the availability CSV has no `VIIRS_NOAA21_SP` row. A window that crosses that boundary is split. Each request is at most 5 days. A non-OK or non-CSV response tries the other product only when availability says that product covers the date, not only on HTTP 404. A network error is recorded for that window and the rest of the catch-up continues. HTTP 429 waits for `Retry-After` (capped at 10 minutes) before the next try. If the availability call itself fails, the fallback list includes VIIRS S-NPP, NOAA-20, and MODIS standard processing and NRT, plus NOAA-21 NRT, and does not include `VIIRS_NOAA21_SP`. With `include_noaa` false, NOAA sensors are dropped before any of those requests are made. The map key is a path segment and is not logged. When `FIRMS_MAP_KEY` is unset the script logs `firms_area_catchup_skipped` with reason `missing_FIRMS_MAP_KEY` and continues with the country CSVs it already has.

The streamed loader assigns provinces and clusters events, then writes `out/sql/`. `out/sql/order.txt` is the apply order: detection files, then `sql/filter_reason_*.sql`, then events, membership, daily stats, and `sql/events_swap.sql` last. A glob of `out/sql/*.sql` sorts `filter_reason` after `events_swap` and does not write the ledger. The script applies each path in that file, then records one `pipeline_runs` row per chunk and a final `coverage` row. It runs the loop below. Do not paste it.

```text
# the script runs this; do not paste
while IFS= read -r f; do
  case "$f" in
    ''|--*) continue ;;
  esac
  npx wrangler d1 execute vn_wildfire --remote --file="out/$f"
  npx wrangler d1 execute vn_wildfire --remote --file=out/sql/_progress.sql
done < out/sql/order.txt
npx wrangler d1 execute vn_wildfire --remote --file=out/sql/_progress.sql
```

Detection SQL is `INSERT OR IGNORE` on the primary key and on `UNIQUE (satellite, acq_datetime_utc, lat_e4, lon_e4)`. `ingested_at` is the fixed stamp `2021-01-01T00:00:00.000Z`, so an unchanged file keeps the same hash. Loading a chunk again does not add a second detection and does not change the province already stored. When the same detection id appears in both a standard-processing file and an NRT file, the standard-processing row is kept. Event rows are built in staging tables and swapped in one transaction. The swap does not delete live events up front, and the workflow does not pass `--reset-events`. A stopped run before the swap leaves the previous events in place.

Progress is one `pipeline_runs` row per chunk: `job` `backfill`, `source` the SQL path, `status` `ok` or `failed`, `detail` `<generation>:<sha256>`. Detection chunks are skipped when that file hash already has status `ok`, including when a later file changed the generation. Event, membership, daily-stat, and swap chunks are skipped only inside the same generation, so a NOAA run reapplies the swap. `INSERT OR IGNORE` still leaves the S-NPP and MODIS detection rows unchanged. A second identical run skips every chunk. A run that finished 5 of 12 chunks continues at chunk 6. After the chunks, one more row records `source` `coverage`. Its status is `ok` or `partial`, and `detail` is JSON `{ from, to, partial, missing, generation }`. `missing` is the list of area windows that failed. `/api/meta` `freshness.backfill` repeats `partial` and `missing`. `runs` on that route is the last 10 rows whose source has no `/`, so the SQL paths stay out of the response.

Do not run this workflow from a pull request. Do not pass `--remote` locally unless the remote write is intended.

The 2026 area search stored detections with no province, and 22 cron events still have daily stats that count 62 detections again on 2026-10-16 through 2026-10-18. Public reads already ignore `province IS NULL`. Step 4 above is the rebuild that fixes those totals. The script does not delete detections and does not deploy.

`OPEN_METEO_ENABLED` stays `"false"`. Open-Meteo is disabled and is not a production source. Forecast weather is the pipeline's ECMWF open-data path.
