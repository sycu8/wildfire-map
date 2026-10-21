# Vietnam wildfire data pipeline

Offline backfill and a Cloudflare Worker cron that load NASA FIRMS active-fire detections, cluster them into fire events, label them with ESA WorldCover, and look up Sentinel-2 scenes for a fire. Canadian FWI uses noon weather from ECMWF open data (forecast) and ERA5 (history), decoded offline because GRIB is too heavy for a Worker. The map itself is not in this directory. Licence table: [`docs/LICENSES.md`](../docs/LICENSES.md).

The Cloudflare account for this project is Enterprise. This pipeline does not create databases, buckets, or Worker versions.

The public Worker is `vn-wildfire` on `https://firetrace.orangecloud.vn` (`firetrace.orangecloud.vn`). It serves the JSON API, `web/dist`, and R2 map tiles. Province geometry is the file this pipeline already commits (`boundaries/vietnam_provinces_34.geojson`). FIRMS history stays the country-CSV backfill below. There is no second boundary file and no second backfill. API, deploy, and tile details: [`docs/api.md`](../docs/api.md), [`docs/deploy.md`](../docs/deploy.md).

## Data shapes

`Detection` is one FIRMS row: `id`, `satellite`, `instrument`, `acq_datetime_utc`, `lat`, `lon`, `frp`, `confidence`, `brightness`, `daynight`, `source`, and optional `landcover_class` (ESA WorldCover code) and `province` (Decision 19/2025/QĐ-TTg code). The id is `det_{satellite}_{stamp}_{latE4}_{lonE4}` with coordinates rounded to 1e-4° (about 11 m).

`FireEvent` is a cluster: `id`, `start`, `end`, `centroid`, `bbox`, `detection_count`, `max_frp`, `sum_frp`, `est_area_ha`, `province`, plus `forest_fraction`, `dominant_landcover`, and `cropland_burn` after the WorldCover step. `est_area_ha` is the union of active-fire pixel footprints (VIIRS 375 m = 14.0625 ha, MODIS 1 km = 100 ha), not a burned-area product.

`province` is the two-digit code of the post-July 2025 unit that contains the point. An event takes the code shared by the most member detections. A tie uses the province that contains the centroid when that code is one of the tied codes, otherwise the lower code. Open water stays null. `district` stays null, and `event_detail.province` stays null. The code lives on `detections.province` and `fire_events.province`.

`NoonWeather` is one grid cell at local noon: temperature (°C), relative humidity (%), wind speed (km/h), and precipitation over the preceding 24 hours (mm).

## Setup

```bash
cd pipeline
npm install
npm test
npm run typecheck
```

Tests and typecheck do not call the network. They use the CSVs and JSON under `fixtures/`. `npm run typecheck` regenerates `worker-configuration.d.ts` (gitignored) and runs `tsc --noEmit`. `@types/node` is not installed: it would be pulled into the Worker compilation and clash with those runtime types. The offline scripts run under `tsx` and sit outside `tsc`.

## FIRMS backfill (2021 to now)

The backfill reads country/year CSVs and writes **bulk SQL files** for `wrangler d1 execute --file`. It does not write through the Worker cron, and it does not call the FIRMS area API.

Default sensors are all four: VIIRS S-NPP, VIIRS NOAA-20, VIIRS NOAA-21, and MODIS (Terra + Aqua). `--no-include-noaa` keeps only S-NPP and MODIS. The Worker var `FIRMS_INCLUDE_NOAA` defaults to `"true"` and controls the cron the same way.

Public files, no login (HTTP 200 checked 2026-10-18):

- `https://firms.modaps.eosdis.nasa.gov/data/country/viirs-snpp/{year}/viirs-snpp_{year}_Vietnam.csv`
- `https://firms.modaps.eosdis.nasa.gov/data/country/modis/{year}/modis_{year}_Vietnam.csv`

NOAA-20 and NOAA-21 country URLs returned HTTP 404 on that check. `--download` still tries them when `EARTHDATA_TOKEN` is set, with `Authorization: Bearer` (the token is not put in the URL and is not logged). If the token is unset, that step logs `earthdata_archive_skipped` / `missing_EARTHDATA_TOKEN` and continues. S-NPP and MODIS are unaffected. A non-CSV response is logged and skipped.

How to get the token:

1. Create an [Earthdata Login](https://urs.earthdata.nasa.gov/).
2. Open your profile and generate a token: https://urs.earthdata.nasa.gov/profile
3. Request the archive on the [FIRMS Archive Download](https://firms.modaps.eosdis.nasa.gov/download/) page (Vietnam, VIIRS NOAA-20 and NOAA-21, CSV, 2021 through today). FIRMS emails a link when the request is ready. The script's bearer download looks for `viirs-noaa20_{year}_Vietnam.csv` and `viirs-noaa21_{year}_Vietnam.csv`. NOAA-21's record starts 2024-01-17. If FIRMS still does not serve the country path, save the emailed CSV under those filenames in `data/firms/`.

```bash
# Public S-NPP and MODIS, plus NOAA when EARTHDATA_TOKEN is set.
# data/ and out/ are gitignored.
export EARTHDATA_TOKEN=   # omit, or leave empty, to skip NOAA history
npm run backfill -- --download --input data/firms --out out

# Offline, after the CSVs are already in data/firms/:
npm run backfill -- --input data/firms --out out

# S-NPP and MODIS only:
npm run backfill -- --no-include-noaa --input data/firms --out out
```

`--keep-non-vegetation` keeps FIRMS `type` 1, 2, and 3. The default keeps type 0 (vegetation) and rows whose type column is missing. Type 2 (static land source) and type 3 (offshore) are dropped. WorldCover, below, is a second label and does not delete rows.

### Bulk SQL import

`out/sql/order.txt` lists the files. Apply them in that order, after the migrations. Each statement stays under D1's 100 KB statement cap (a 40-row detection INSERT is about 8.6 KB). Each file stays under 8 MB. D1's import cap is 5 GB per file.

```bash
npx wrangler d1 execute vn_wildfire --local --file=migrations/0001_init.sql
npx wrangler d1 execute vn_wildfire --local --file=migrations/0002_landcover.sql
npx wrangler d1 execute vn_wildfire --local --file=migrations/0003_province.sql
npx wrangler d1 execute vn_wildfire --local --file=migrations/0004_pipeline_runs.sql
# then each path in out/sql/order.txt
npx wrangler d1 execute vn_wildfire --local --file=out/sql/detections_0001.sql
```

Do not pass `--remote` from a pull request. The live database is `vn_wildfire` (`347ebc72-fd60-4ae8-b782-5ba604f5d4d3`). Remote migration apply is the deploy workflow on `main`, after this branch's base has merged.

For all four satellites, 2021 through now, the plan's country-file measurements put detections at about **0.8–1.0 million** rows. S-NPP plus MODIS alone is about 450,000. Treating a typical event as about two detections (most fires are 1–3 pixels) gives about **0.4–0.5 million** events. The SQL planner, using the same chunk size as the backfill, then expects:

| Detections | Events | SQL files | SQL text |
| --- | --- | --- | --- |
| 800,000 | 400,000 | 300 | about 329 MB |
| 1,000,000 | 500,000 | 376 | about 412 MB |

That is detections, events, membership, and one daily-stat row per event. An event that spans several UTC days adds more `event_daily_stats` rows and a few more files. GeoJSON and compact tiles are written beside the SQL, under `out/r2/`, for a later upload. This repo does not create the bucket and does not upload.

A full backfill stages `fire_events`, `event_detections`, and `event_daily_stats`, then swaps those rows into the live tables in one transaction. The swap deletes events that share this load's `updated_at` and are not in the load, so turning `include_noaa` on or off replaces the previous clustering. Events with a different `updated_at` (the cron) stay. It does not delete `event_detail` or `news_links`. Pass `--reset-events` only when every event outside the file should also be removed. A detection insert is `INSERT OR IGNORE` on the primary key and on `UNIQUE (satellite, acq_datetime_utc, lat_e4, lon_e4)`. The first row wins, including its province. The swap updates cluster columns and keeps `forest_fraction`, `dominant_landcover`, and `cropland_burn`. The cron does not recompute province. Replacing an event keeps the stored province when the new cluster row has none.

Remote D1 is loaded by `.github/workflows/backfill.yml` (`npm run backfill:remote -- --remote` from this directory). The job sets `NODE_OPTIONS=--max-old-space-size=6144`. The loader parses each country CSV one line at a time and writes bounded SQL chunks, instead of holding every year in one string. Detection tiles are written one zoom of one year at a time and dropped before the next zoom. A push to `main` that changes the workflow or a backfill script runs that command once with `include_noaa` false. The dispatch input `include_noaa` defaults to false. Set it to load NOAA-20 and NOAA-21 as well (`npm run backfill:remote -- --remote --include-noaa`). That run does not pass `--reset-events`. A NOAA run uses `INSERT OR IGNORE`, so S-NPP and MODIS rows already in D1 stay as they were, and the swap drops events from the other mode. It regenerates these SQL chunks, including the 2026 area-API catch-up, clusters events, and records each chunk in `pipeline_runs`. See `docs/deploy.md`. Pull-request CI does not dispatch that workflow. A queued run checks out the current `main` before it loads, and fails if that checkout cannot be done. Do not pass `--remote` from a pull request.

## WorldCover

ESA WorldCover 10 m, 2021 v200, CC BY 4.0, AWS open data `s3://esa-worldcover`. Tiles are 3° COGs named by the south-west corner:

`s3://esa-worldcover/v200/2021/map/ESA_WorldCover_10m_2021_v200_{TILE}_Map.tif`

Pixel size is 1/12000 degree (about 10 m). A point on a pixel edge falls in the eastern or southern pixel. Copy the tiles you need into `data/worldcover/` yourself. The script does not download them.

```bash
npm run worldcover -- --input data/firms --tiles data/worldcover --out out
```

The script uses the same clustering as the backfill, so event ids match. It writes `out/sql/worldcover_order.txt`. Each detection gets `landcover_class`. Each event gets:

- `forest_fraction` — share of sampled members in class 10 (tree cover) or 95 (mangroves)
- `dominant_landcover` — majority class; ties take the lower class code
- `cropland_burn` — 1 when class 40 is the majority or at least half the samples, so the map can separate field burns

Null means that row was not sampled. The 2021 map is applied to every year. It is a land-cover label, not a burn scar.

Rows already in D1 are filled from the same COGs. `npm run landcover:fill` reads a points file (`id lat_e4 lon_e4 candidate`) and the tiles in `data/worldcover/`, then writes `sql/landcover-fill/*.sql`. Each statement is `UPDATE detections SET landcover_class = <class> WHERE id IN (...)`. It does not connect to remote D1. Tech Assistant applies the files:

```bash
npm run landcover:apply -- --apply
```

That runs `npx wrangler d1 execute vn_wildfire --remote --file=...` once per file. Without `--apply` the script only prints those commands. The firms cron samples the same tiles over HTTP before insert, so a new detection stores `landcover_class` on the way in.

Until that fill is on D1, a public read whose window is more than 5% null `landcover_class` returns the other public points (province set, no drop reason) and sets `landcoverPending` to true. The map shows “Đang cập nhật lớp phủ rừng” / “Updating forest cover”. At 5% or below, only classes 10 and 95 are public and the flag is false. A five-year `/api/stats` counts from `detections` while the flag is true, so an empty `province_daily_stats` table does not zero that total. After the fill, the forest rule returns and a covered five-year window reads the daily table again.

## Provinces

The map uses Vietnam's 34 provincial units from Resolution 202/2025/QH15 (in force 1 July 2025). Codes are Decision 19/2025/QĐ-TTg. `old_provinces` lists the pre-merger provinces named in Article 1 of that resolution. Units the resolution left unchanged have an empty list. Huế was already a centrally-run city and is one of those eleven unchanged units.

Resolutions 36/2026/QH16 and 39/2026/QH16 later made Quảng Ninh and Bắc Ninh centrally-run cities. The polygons did not change. Names in the GeoJSON are the 1 July 2025 names (`Tỉnh Quảng Ninh`, `Tỉnh Bắc Ninh`).

Geometry is OpenStreetMap, licence ODbL 1.0 ([copyright](https://www.openstreetmap.org/copyright), [legal code](https://opendatacommons.org/licenses/odbl/1-0/)). The committed file is a Derivative Database. Share-alike applies to that GeoJSON: it stays under ODbL, which this repo does by publishing it. Share-alike does not apply to the Worker, the FIRMS tables, or the other layers, as long as they stay separate. A rendered map can use another licence; the boundary file is still this one. GADM is not used. geoBoundaries gbOpen Vietnam is the 2008 64-unit layer, so it is not this 34-unit file.

The 34 polygons are the OSM `admin_level=4` relations listed in `OSM_PROVINCE_RELATIONS` (Overpass on 2026-10-18). `scripts/build-provinces.ts` downloads each relation as GeoJSON from `polygons.openstreetmap.fr`. Relation [2417005](https://www.openstreetmap.org/relation/2417005) (`name:vi` = Quần đảo Hoàng Sa) is not inside the Đà Nẵng relation. `scripts/clip-coasts.ts` keeps those parts, and the Trường Sa parts already inside Khánh Hòa, as their own features `hoang-sa` (parent `48`) and `truong-sa` (parent `56`). Other provincial rings are clipped to Natural Earth 1:10m land (buffered by 0.03°) so territorial sea is removed, then each province's own offshore islands are unioned back. Archipelago rings are not clipped. Names and `old_provinces` come from Resolution 202/2025/QH15 and Decision 19/2025/QĐ-TTg, not from the OSM `name` tag. OSM already tags Quảng Ninh, Bắc Ninh, and Đồng Nai as Thành phố; the properties here keep the 1 July 2025 catalog names.

Processing, in `scripts/build-provinces.ts`:

- Read or download each province GeoJSON (cached under `data/province-source/`, gitignored).
- Douglas-Peucker at 0.002° (about 220 m) on rings whose centroid is west of 110.5°.
- Rings east of 110.5° (the Hoàng Sa and Trường Sa islets) are rounded to 5 decimals and kept as the `hoang-sa` and `truong-sa` features. A point on an islet is that id, not Đà Nẵng or Khánh Hòa. Open water between islets stays null.

```bash
npm run build-provinces
```

That writes `boundaries/vietnam_provinces_34.geojson` (about 570 KB, 34 features). `npm run backfill` reads it and assigns `province` before writing the bulk SQL. The Worker cron does not load the polygons.

The province layer on the map is the subset with at least one WorldCover tree-cover (10) or mangrove (95) detection. Cropland, a null class, and every other class are left out.

```bash
npm run provinces-with-fires -- --input data/firms --tiles data/worldcover --out out/provinces
# optional, fetches the COGs the detections touch into data/worldcover (gitignored):
npm run provinces-with-fires -- --download-worldcover --input data/firms --out out/provinces
```

The script writes `provinces_with_fires.json` (code, name_vi, name_en, old_provinces, detection_count, event_count) and `provinces_with_fires.geojson`. The same two files are also written under `out/provinces/r2/` at the R2 keys below. `detection_count` counts WorldCover class 10 and 95 detections in the province. `event_count` counts events assigned to the province that include at least one such detection.

A run on 2026-10-18 used the public country CSVs only (no `EARTHDATA_TOKEN`, no `FIRMS_MAP_KEY`). That output is still committed as `boundaries/provinces_with_fires.json` and `boundaries/provinces_with_fires.geojson`. It counted every known class except 40, so Sơn La `detection_count` is 18040. Those numbers are not the forest-only count. Regenerating them needs the CSVs and WorldCover COGs, which are not in this repository. Do not read them from remote D1. From `pipeline/`:

```bash
npm run backfill -- --download --no-include-noaa --input data/firms --out out/backfill
npm run provinces-with-fires -- --download-worldcover --input data/firms --tiles data/worldcover --out out/provinces
cp out/provinces/provinces_with_fires.geojson boundaries/provinces_with_fires.geojson
cp out/provinces/provinces_with_fires.json boundaries/provinces_with_fires.json
```

`vn_wildfire.as_of` on the committed file is `2025-12-31T00:00:00.000Z`, the newest acquisition date in those CSVs, and `vn_wildfire.counts` is `snapshot`: the counts are that file, not a live read of D1.

- Sensors: VIIRS S-NPP and MODIS. NOAA-20 and NOAA-21 country files are not public, and no archive token was set, so they are not in the count.
- Years: 2021, 2022, 2023, 2024, and 2025. The 2026 country URLs returned HTTP 404 that day.
- Vegetation filter kept **319,370** detections (FIRMS type 0) in **182,544** events. Bbox of those points: 102.1234°E–109.42776°E, 8.61367°N–23.3409°N.
- WorldCover 2021 v200 labeled **319,364** of them at 10 m from the AWS COGs. Six detections had no class (nodata) and were not counted.
- **34 of 34** provinces have at least one detection whose class is not 40. The six unlabeled points could not add or remove a province, because every province already had a labeled non-cropland detection.
- The same CSVs and WorldCover tiles were counted again after the polygons were swapped to OpenStreetMap. Headline totals are unchanged. Per-province counts moved by a few detections where the coastline differs (about 380 fewer qualifying detections sit inside a province). 34 of 34 still qualify. FIRMS country CSVs still do not reach Hoàng Sa or Trường Sa.
- Hoàng Sa and Trường Sa lie east of 109.43°, so this count has no islet detections. The polygons still contain those islets, and the unit tests check point-in-polygon there.

## Daily incremental (Worker cron)

`wrangler.jsonc` declares four crons. Nothing is deployed by this change.

| Cron | UTC | Job |
| --- | --- | --- |
| `0 */3 * * *` | every 3 hours | FIRMS area API, `DAY_RANGE=2` (re-reads yesterday; inserts dedupe). Labels at most 400 new rows, then returns. |
| `0 18 * * *` | 18:00 UTC = 01:00 ICT | FWI forecast from ECMWF and ERA5 noon grids already in R2 |
| `30 */6 * * *` | every 6 hours at :30 | NOAA GFS wind, humidity, and temperature for cells near verified fires. Writes `weather/spread/latest.json` on the existing R2 bucket. |
| `0 1,7,13,19 * * *` | 01:00, 07:00, 13:00, 19:00 UTC = 08:00, 14:00, 20:00, 02:00 ICT | Forest-fire news crawl (`cháy rừng`, `cháy thực bì`, `cháy đồi`). RSS plus each site's own search. Stores `news_matches` and, when no detection matches, `ground_truth_incidents`. Offset from 01:00, 04:00, and 07:00 ICT and from the other crons. Not a GitHub Action. |

The news cron reads VnExpress, Tuổi Trẻ, Thanh Niên, VTV, VietnamPlus, Nhân Dân, Báo Chính phủ, Dân trí, Báo Quảng Ninh, and Báo Gia Lai. VTV robots allow `/tim-kiem.htm`, so the cron also reads that site's own search for `cháy rừng`, `cháy thực bì`, and `cháy đồi`. Tuổi Trẻ and Thanh Niên disallow `/tim-kiem.htm`, so those two stay on RSS. Dân trí search is the site's own `/tim-kiem/` page. A headline that names only the province is matched again from the page's `og:description` (at most 12 pages per run). An ok news row in `pipeline_runs.detail` is `fetched=N matched=N stored=N keyword=N clusters=N`, including when `stored` is 0. `/api/meta` returns that `detail`. Kiểm lâm (`kiemlam.org.vn`, `kiemlam.gov.vn`) did not complete TLS, and the ministry origins `mae.gov.vn` / `mard.gov.vn` refused or timed out, so government copy is read from Báo Chính phủ. Each host is checked against `robots.txt` and waited on for at least 1.5 s. Egress hosts add `dantri.com.vn`, `baoquangninh.vn`, and `baogialai.com.vn` to the previous list. Overpass is used only by the offline mask script.

New detections are named at insert from the commune polygons in `src/admin/commune-polygons.json` (OpenStreetMap `admin_level=6`, Geofabrik Vietnam 2026-10-18T20:25:06Z sequence 4943, ODbL 1.0, © OpenStreetMap contributors). The file is about 3.5 MB and gzips to under 1 MB, so the Worker labels `commune_*` and `district_*` and sets `filter_reason` to `urban_unit` before the row is stored. Each island has its own box in a 0.1° grid, so a multi-island unit is not ring-tested in full. Rows already stored are not labelled again. One cron labels at most 400 new rows and returns within 8 minutes, writing `pipeline_runs` as `partial` when rows are deferred. A `running` firms row older than 16 minutes is expired by the next tick; a younger one makes that tick return `skipped` / `overlap` without fetching. A phường, or an old thành phố, thị xã, or thị trấn, is `urban_unit` unless the pixel is WorldCover 10 or 95 and the cluster already has an http(s) news match of at least 0.75. Xã and đặc khu are not urban units. Migration `0012` must already be applied; this does not add one.

Event regrouping for a backfill is one UTC day per request, not a cron. `POST /api/admin/regroup?day=YYYY-MM-DD` with `Authorization: Bearer $REGROUP_TOKEN` reclusters that day plus the 36 hours before it. `REGROUP_TOKEN` is a Worker secret. When the secret is unset the route answers 404. A second call for the same day writes the same events. The read does not pull every detection that shares an event, so an 8-day backfill is eight calls. Run the days in order. This change does not call the route.

```bash
cd pipeline
npx wrangler secret put REGROUP_TOKEN
for day in 2026-10-13 2026-10-14 2026-10-15 2026-10-16 2026-10-17 2026-10-18; do
  curl -sS -X POST "https://firetrace.orangecloud.vn/api/admin/regroup?day=$day" \
    -H "Authorization: Bearer $REGROUP_TOKEN"
done
```

`wrangler dev` without `--remote` uses the local D1 and does not touch production. `--remote` uses the live database. Do not run that loop until the Worker you are calling is the one that should be regrouped.

The 5 km built-up rule is applied when a detection is ingested. The distance is the Worker var `BUILTUP_MIN_DISTANCE_KM` (default `"5"`). The same number is returned as `builtup_min_distance_km` on `GET /api/meta` and fills the map's explanation. Rows already in D1 need one UTC day per request after the Worker that contains this rule is deployed. `POST /api/admin/builtup?day=YYYY-MM-DD` with the same `Authorization: Bearer $REGROUP_TOKEN` sets `filter_reason` to `near_built_up` on forest rows that day that are still public and closer than 5 km. A second call for that day changes nothing. An unset secret answers 404. This does not write D1 from the pull request.

```bash
cd pipeline
# REGROUP_TOKEN is already a Worker secret. Do not print it.
start=2021-01-01
end=$(date -u +%F)
day=$start
while [ "$day" != "$end" ]; do
  curl -sS -X POST "https://firetrace.orangecloud.vn/api/admin/builtup?day=$day" \
    -H "Authorization: Bearer $REGROUP_TOKEN"
  day=$(date -u -d "$day + 1 day" +%F)
done
curl -sS -X POST "https://firetrace.orangecloud.vn/api/admin/builtup?day=$end" \
  -H "Authorization: Bearer $REGROUP_TOKEN"
```

Tech Assistant applies the urban mask after migration 0011, and does not run it from a pull request:

```bash
cd pipeline
npx wrangler d1 migrations apply vn_wildfire --remote
npm run urban:apply -- --apply
```

`npm run urban:apply` without `--apply` only prints the `wrangler d1 execute` commands. The current map (24 hours, 7 days, and 30 days) stays empty until `news_matches` has a row at or above 0.75. One year and five years show every forest detection outside the urban and industrial buffers, and a verified match is drawn on top when one exists. The five-year total is counted from detections. `sql/urban-mask` is the earlier 400 m pass and stays as it was applied. Do not regenerate it.

The industrial and static mask is `sql/industrial-mask`. It does not add a migration: `filter_reason` and `near_built_up` already exist. Apply it after the 400 m mask, in file-name order, and do not deploy from the pull request:

```bash
cd pipeline
npm run urban:apply -- --dir sql/industrial-mask
npm run urban:apply -- --dir sql/industrial-mask --apply
```

That order is `01_urban_*.sql` (500 m residential, commercial, and retail, plus WorldCover class 50 within 400 m), `02_industrial_*.sql` (1 km KCN/KCX/CCN, factories, and power plants), `03_static_*.sql` (the same 375 m pixel on at least 12 distinct days in 3 years, burn-season share at most half), then `04_rebuild_*.sql` (province daily stats and the coverage marker from 2021-01-01 through 2026-10-21 exclusive). Deploy the Worker after those files so new ingests use the 500 m OpenStreetMap buffer, the 400 m class-50 buffer, the bundled KCN/KCX/CCN and plant polygons, and the static-cell list. Skip the 01:00, 04:00, and 07:00 ICT cron ticks.

Documented fires and the `news_matches` backfill are `data/ground-truth/` and `sql/ground-truth-news/`. Apply the news files after the industrial mask, still without a migration. `news_matches` already exists. Do not pass `--apply` from a pull request:

```bash
cd pipeline
npm run urban:apply -- --dir sql/ground-truth-news
npm run urban:apply -- --dir sql/ground-truth-news --apply
```

The inserts are `INSERT ... SELECT ... WHERE NOT EXISTS` on `(url, event_id)`, so a second apply does not replace a match the news cron already stored. These articles are 2024 and 2025, so they do not change the 24-hour, 7-day, or 30-day totals for 20 October 2026. One-year and five-year dots are not news-gated. The links show up on a verified cluster and in the deep dive.

`data/ground-truth/fires-v1.json` is 26 documented fires. Recall is a surviving public forest detection inside the row's radius and within 2 days of the fire date. At a 500 m class-50 buffer that is 11/26. At 400 m it is 12/26: the 11 June 2024 Tràm Chim detection is 432 m from class 50 and comes back, along with 6,386 other public forest pixels in that band. OpenStreetMap urban land stays at 500 m. Every kept point is WorldCover 10 or 95, so the non-forest share is 0 before and after. The match score cutoff stays 0.75. A headline such as "Cháy 400 ha rừng" now counts as a forest fire; a province-only article still scores 0.70 and stays off the map. A forecast that only says nguy cơ or cảnh báo cháy rừng does not link unless the headline names the place, so a WMO warning that mentions Điện Biên Phủ in the body stays off the map. `sql/ground-truth-news/summary.json` lists the 12 accepted article rows.

A local 30-day check does not write D1. Pass a cluster export if you have one; without it the script still counts keyword articles and ground-truth incidents:

```bash
cd pipeline
npx tsx scripts/news-backfill.ts --clusters /path/to/clusters.json --out data/news-crawl/backfill-30d.json
```

The news job matches `xã` / `phường` / `thị trấn` / `đặc khu` and `X commune` against the committed commune list in `src/news/communes.json`. That file is OpenStreetMap centroids for the post-2025 commune names and the older settlement names. It is bundled with the Worker. Only `http` and `https` links are stored, and the read API drops any other scheme. A keyword article with a xã or huyện and no detection in the match window is inserted into `ground_truth_incidents` (migration `0014_ground_truth_incidents.sql`), deduped by URL. The same URL is not inserted twice.

Commune names are OpenStreetMap `admin_level=6` relations from the Geofabrik Vietnam extract, replication timestamp 2026-10-18T20:25:06Z, sequence 4943. Licence: ODbL 1.0 (https://opendatacommons.org/licenses/odbl/1-0/, https://www.openstreetmap.org/copyright). © OpenStreetMap contributors. A relation named Xã, Phường, or Đặc khu is the post-July 2025 commune, ward, or special zone. The same extract has no huyện or thị xã polygons. `district_vi` is set only when an OSM place node whose official name is Huyện, Thành phố (not one of the 34 provinces), Thị xã, or Thị trấn sits inside that commune. Migration `0012_admin_units.sql` adds the columns. `0013_event_detections_detection_id.sql` creates `idx_event_detections_detection` if `0001_init.sql` has not already created it. `sql/admin-forest` fills the names and then sets `filter_reason` to `urban_unit` for a phường, or for an old thành phố, thị xã, or thị trấn, unless the pixel is WorldCover 10 or 95 and a `news_matches` row for its event scores at least 0.75. `02_urban_unit.sql` updates only rows whose `filter_reason` is null or empty, and uses `id IN (SELECT ed.detection_id FROM event_detections ed ...)` instead of a per-row subquery. An existing `urban`, `industrial`, or `static` reason is left as it is. A new detection is named by the firms cron from `src/admin/commune-polygons.json`, the same extract simplified to about 150 m. Do not apply from a pull request. `0012` and `01_commune_*.sql` are already applied; do not run them again. Skip 01:00, 04:00, and 07:00 ICT:

```bash
cd pipeline
npx wrangler d1 migrations apply vn_wildfire --remote
npx wrangler d1 execute vn_wildfire --remote --file=sql/admin-forest/02_urban_unit.sql
```

That order is migration `0013` (and `0014` for ground-truth incidents) through `wrangler d1 migrations apply`, then only `02_urban_unit.sql`. `01_commune_*.sql` already wrote the names. `01_commune_0001.sql` and `01_commune_0002.sql` cover the empty-reason export through 2026-10-19 (220,319 rows, 220,104 inside a commune). `01_commune_0003.sql` names the 21 Vietnam detections from 2026-10-20. A row that already had a filter_reason is not in this batch and stays off the public map. A later news match clears `urban_unit` when the pixel is still class 10 or 95. It does not clear `urban`. When `commune_vi` is already present, record `0012_admin_units.sql` in `d1_migrations` instead of running the ALTER again. `sql/admin-forest/counts.json` is the live before and after count for 20 October 2026. The rewritten statement keeps that same drop set.

With `FIRMS_INCLUDE_NOAA` true (the default), the NRT sources are `VIIRS_SNPP_NRT`, `VIIRS_NOAA20_NRT`, `VIIRS_NOAA21_NRT`, and `MODIS_NRT`. Eight runs times four sources is 32 transactions per day. Set the var to `"false"` to pull only S-NPP and MODIS.

The area is west 102.0, south 6.5, east 117.5, north 23.5, so Hoàng Sa and Trường Sa are inside the request. Ocean detections are dropped when `type` is 3.

`FIRMS_MAP_KEY` is read from the Worker secret of that name. A missing key logs `firms_skipped` and returns without throwing and without calling FIRMS. If every selected source fails, the job throws so the cron can retry. A partial failure continues. The key sits in the URL path; the worker never logs that URL.

The cron writes year-level event GeoJSON, per-event GeoJSON, a daily delta, the manifest, and up to eight Sentinel-2 lookups. It does not rewrite `fires/tiles/`, because a one-day file would replace a year tile. Replacing an event keeps WorldCover columns already stored for that event id, and keeps `province` when the new cluster row has none. A brand-new cron event stays null until the next backfill import.

## Fire Weather Index

The default weather path is ECMWF open data for the 7-day forecast and ERA5 for history. Both are CC BY 4.0 and allow commercial use with attribution. GRIB decoding does not run in the Worker. An offline script, or the `fwi-open-data` GitHub Action (`workflow_dispatch` only), writes `weather/noon/{day}.json`. The Action uploads those noon files and the FWI grids to the live R2 bucket only when the dispatch input `upload_r2` is true. That input defaults to false and needs Cuong's OK. The 18:00 UTC cron reads those objects and steps FWI. If the noon files are missing it logs `fwi_weather_missing` / `weather_grids_missing`. `GET /api/fwi` reads `fwi/grids` and `fwi/forecast` from R2. A missing grid is HTTP 503 with `Cache-Control: no-store`. A stored grid is HTTP 200, cached for 600 seconds.

```bash
# 1. Optional. Needs cfgrib/eccodes. ECMWF open data needs no key.
#    ERA5 needs CDSAPI_KEY or CDS_API_KEY; a missing key skips ERA5.
ECMWF_RUN_DATE=20261017 python3 scripts/decode_opendata.py
# 2. Turn decoded JSON into noon grids and FWI SQL/JSON. No network.
npm run fwi-open-data -- --input data/ecmwf --out out
# 3. History from noon files already on disk.
npm run fwi-history -- --weather data/weather --out out
```

IFS and AIFS files live at `https://data.ecmwf.int/forecasts/{YYYYMMDD}/{HH}z/{ifs|aifs-single}/0p25/oper/{YYYYMMDD}{HH}0000-{step}h-oper-fc.grib2`. The index beside each file lists surface parameters `2t`, `2d`, `10u`, `10v`, and `tp` (confirmed on the 2026-10-17 00z IFS step). ERA5 is CDS dataset `reanalysis-era5-single-levels` (DOI 10.24381/cds.adbb2d47). Local noon is 05:00 UTC. Hourly ERA5 uses the 24 hour-ending totals from 13:00 ICT yesterday through 12:00 ICT today. IFS/AIFS steps are 3-hourly, so temperature, RH, and wind at 05:00 UTC are the interpolation of 03:00 and 06:00 UTC, and rainfall is the eight steps from 09:00 UTC yesterday through 06:00 UTC today (13:00 ICT yesterday through 13:00 ICT today).

Exported FWI grids carry the attribution of the weather that produced them:

- IFS: `ECMWF IFS forecast, © European Centre for Medium-Range Weather Forecasts (ECMWF), accessed from ECMWF open data (https://data.ecmwf.int/). Licensed under CC BY 4.0.`
- AIFS: the same sentence with `ECMWF AIFS forecast`.
- ERA5: `ECMWF Reanalysis data (ERA5), © European Centre for Medium-Range Weather Forecasts (ECMWF), retrieved via the Copernicus Climate Data Store. Licensed under CC BY 4.0. Contains modified Copernicus Climate Change Service information. Neither the European Commission nor ECMWF is responsible for any use that may be made of the Copernicus information or data it contains.`

Equations are Van Wagner & Pickett 1985 (Forestry Technical Report 33) and Van Wagner 1987 (Report 35). The fine-fuel coefficient is **147.2**. Day length uses the Lawson & Armitage 2008 latitude bands (the cffdrs tables): most of Vietnam uses the 20°N DMC table and the equatorial DC factor 1.4. The unit test checks the published vector at 45.98°N in April (FFMC 87.69298009277445, DMC 8.5450511359999997, DC 19.013999999999999, ISI 10.853661073655068, BUI 8.490426535837184, FWI 10.096371392382368) and the same weather at 16°N, where DMC and DC differ.

Startup codes are FFMC 85, DMC 6, DC 15. Those are Canadian spring defaults, the wrong climate here. The first 90 days after a startup are flagged `spin_up`. There is no overwintering adjustment. A cell whose stored state is more than one local day behind is skipped rather than filled with forecast weather. Repeating the same issued date does not step the codes twice.

Five display bands, upper bounds inclusive. The map calls the layer “Chỉ số mô hình FWI” / “FWI model index”. The band names are this map’s own scale. They are not Vietnam’s official forest-fire forecast levels (Cấp I–V).

| Code | FWI | Name |
| --- | --- | --- |
| low | ≤ 1 | Nhóm 1 / Band 1 |
| moderate | ≤ 6 | Nhóm 2 / Band 2 |
| high | ≤ 13 | Nhóm 3 / Band 3 |
| very_high | ≤ 27 | Nhóm 4 / Band 4 |
| extreme | > 27 | Nhóm 5 / Band 5 |

The cuts at 1, 6, and 13 match the four ASEAN / Met Malaysia classes. Band 5 starts above 27. That cut was fit on a 10-cell VIIRS S-NPP sample joined to NASA POWER noon, 2023-04-02 through 2025-12-31. It is not an ASEAN threshold and it is not a national ECMWF fit.

`GET /api/risk` is a separate experimental layer, titled “Xác suất mô hình thử nghiệm” / “Experimental model chance”. It is a logistic model in `src/risk/model.ts`, trained offline by `scripts/train-risk.ts` on the same 10-cell POWER noon sample and VIIRS S-NPP vegetation days, plus the nine 1–5 AHP scores. 2025 is held out: AUC 0.825, precision 0.281, recall 0.372. The static AHP index alone on those same days has AUC 0.461, precision 0.082, recall 0.203, which is worse than chance on this sample. The elevation score did not vary across the 10 places (all below the paper’s 1,100 m step), so its coefficient is 0. The Worker only multiplies the stored coefficients. It does not upload a risk grid. The chance bands are not Cấp I–V and they are not the FWI bands. A stored noon grid whose `source` is `open_meteo` is refused. Live scores use the ECMWF or ERA5 noon grid already stored for FWI.

The same nine scores are the 2017 AHP index of Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, and Phạm Xuân Cảnh, VNU Journal of Science: Earth and Environmental Sciences 33(3):53–66 (2017), https://doi.org/10.25073/2588-1094/vnuees.4088. The paper’s consistency ratio is 0.065 and its R² is 0.711 against Sơn La district fire counts for 2011–2015. On this 2025 holdout the weighted index alone has AUC 0.461, which is worse than chance, so the map does not draw it. The citation and that one-line result are on `/about`. `GET /api/ahp` is `404` unless `debug=1`. The grid is bundled in `src/risk/ahp-grid.ts` (539 of 544 weather cells). Five offshore cells have no Copernicus DEM tile and are omitted. It is built offline by `scripts/build-ahp-grid.py` and `scripts/emit-ahp-grid.ts` from ESA WorldCover 2021, Copernicus DEM GLO-30, OpenStreetMap, and NASA POWER climatology. It is not the paper’s map, not Cấp I–V, and not stored in R2.

### Grid

0.25° cell centers. A cell is kept when its center falls in a coarse mainland polygon, plus nine explicit island cells (Phú Quốc, Côn Đảo, three Hoàng Sa, four Trường Sa). **544 cells.** The polygon is a sampling mask, not an official boundary and not a province layer.

Historical noon files, one JSON per local day:

```json
{ "date": "2024-04-14", "cells": [{ "cell_id": "c16.00_108.00", "lat": 16, "lon": 108, "temp_c": 32, "rh_pct": 55, "wind_kmh": 12, "precip_mm": 3.5 }] }
```

## Sentinel-2 lookups

Element84 Earth Search, `POST https://earth-search.aws.element84.com/v1/search`, collection `sentinel-2-l2a`. For each event the cron searches a bbox padded by 0.05° and cloud cover ≤ 30:

- before: `[start − 30 days, start]`
- after: `[end + 1 day, end + 30 days]`

The clearest scene wins. Ties prefer the latest scene before the fire and the earliest scene after it. The result stores the `visual`, `swir22` (else `swir16`), and `thumbnail` asset hrefs under `imagery/stac/{event_id}.json`. A STAC failure is logged and does not fail the FIRMS job. At most eight events are looked up per cron run.

## D1 schema

Binding `DB`, database name `vn_wildfire`, `database_id` `347ebc72-fd60-4ae8-b782-5ba604f5d4d3`. Account `4c15704ef706b9c8954cd6f9feb678d8`.

`migrations/0001_init.sql`:

| Table | Role |
| --- | --- |
| `detections` | One FIRMS row. `UNIQUE (satellite, acq_datetime_utc, lat_e4, lon_e4)`. `daynight` is `D` or `N`. |
| `fire_events` | Cluster stats, bbox, centroid, `est_area_ha`, nullable `province`, the eps used. |
| `event_detections` | `(event_id, detection_id)` membership. |
| `event_daily_stats` | Per event, per UTC day. Chart days are UTC. FWI days are ICT. |
| `event_detail` | Weather, forest type, province, district, imagery keys, STAC JSON. This table's province and district stay null. |
| `news_links` | URL plus a summary of at most 500 characters. This pipeline does not write it. |
| `fwi_cell_state` | Latest codes per cell. |
| `fwi_daily` | `(cell_id, day, kind)` with `kind` `era5` or `forecast` and a five-level class check. |

`migrations/0002_landcover.sql` adds `detections.landcover_class`, and `fire_events.forest_fraction`, `dominant_landcover`, `cropland_burn`.

`migrations/0003_province.sql` adds `detections.province` (the Decision 19 code) and indexes on `detections.province` and `fire_events.province`. `fire_events.province` already exists in `0001`.

`migrations/0004_pipeline_runs.sql` records one row per FIRMS, FWI, or spread cron invocation. `GET /api/meta` lists recent rows. It does not store the map key.

## R2 layout

Binding `ASSETS`, bucket name `vn-wildfire-assets`. The bucket is not created here. PMTiles are not generated; the GeoJSON is the input for a later `fires/pmtiles/years/{year}.pmtiles`.

| Key | Contents | Written now |
| --- | --- | --- |
| `fires/manifest.json` | Generation time, cluster parameters, counts. | Yes |
| `fires/geojson/years/{yyyy}.geojson` | Event centroids for that year. | Yes |
| `fires/geojson/provinces.geojson` | Boundaries of provinces with at least one WorldCover class 10 or 95 detection. | By `provinces-with-fires`, not the cron |
| `fires/provinces_with_fires.json` | Qualifying provinces: code, names, old_provinces, detection_count, event_count. | By `provinces-with-fires`, not the cron |
| `fires/geojson/events/{event_id}.geojson` | Event bbox plus member detections. | Yes |
| `fires/tiles/{yyyy}/{z}/{x}/{y}.json` | Compact points at z = 6, 8, 10. Backfill only. | Yes |
| `fires/deltas/{yyyy-mm-dd}.json` | Detections inserted by one cron run. | Yes |
| `fwi/grids/{day}.json` | Full-grid FWI for one ICT day, with the ECMWF or ERA5 attribution. | Cron, when noon grids are already in R2. Also `fwi-open-data` |
| `fwi/forecast/{issued}/{valid}.json` | Forecast grid for one valid day. | Same |
| `weather/noon/{day}.json` | Noon inputs. `source` is `ecmwf_ifs`, `ecmwf_aifs`, or `era5`. | Offline open-data step |
| `weather/spread/latest.json` | NOAA GFS temperature, humidity, and wind for up to 12 cells near active fires. `GET /api/spread` reads only this object. | Spread cron, when the previous copy has expired |
| `imagery/stac/{event_id}.json` | Before/after Sentinel-2 lookup. | Yes |

Terrain and imagery basemap tiles are **not** downloaded by this pipeline. They are to be self-hosted on R2 later:

| Key | Source |
| --- | --- |
| `terrain/copernicus-dem-glo30/terrarium/{z}/{x}/{y}.png` | Copernicus DEM GLO-30, Terrarium RGB |
| `imagery/sentinel2/mosaic/{z}/{x}/{y}.webp` | Sentinel-2 L2A mosaic via Element84 Earth Search |

`imagery/stac/` is the per-event lookup already produced here. The mosaic keys above are not what the map requests.

The public Worker reads these prefixes instead. A missing object is HTTP 404. The Worker does not download the bytes.

| Request | R2 key |
| --- | --- |
| `GET /tiles/sentinel/{z}/{x}/{y}` or `.../{y}.jpg` | `tiles/sentinel/{z}/{x}/{y}` or `tiles/sentinel/{z}/{x}/{y}.jpg` |
| `GET /tiles/terrain/{z}/{x}/{y}` or `.../{y}.png` | `tiles/terrain/{z}/{x}/{y}` or `tiles/terrain/{z}/{x}/{y}.png` |

## Clustering

Single-linkage ST-DBSCAN with `minPts = 1`, **1.5 km** and **36 h** (midpoints of the requested 1–2 km and 24–48 h windows). A chain of pairs can last longer than 36 hours. An incremental run keeps the existing event id shared by the most members. A new cluster gets `evt_` plus an FNV-1a 64-bit hash of the sorted detection ids.

## Environment

| Name | Where | Default | Required for |
| --- | --- | --- | --- |
| `FIRMS_MAP_KEY` | Worker secret, or `.dev.vars` | unset | The 3-hour FIRMS cron |
| `FIRMS_INCLUDE_NOAA` | wrangler var | `true` | Cron sensor list. CLI: `--include-noaa` / `--no-include-noaa` |
| `BUILTUP_MIN_DISTANCE_KM` | wrangler var | `"5"` | Minimum kilometres from built-up land. The cron, the day route, and `/api/meta` use this value |
| `EARTHDATA_TOKEN` | shell env for the backfill script only | unset | NOAA-20/21 archive download. Missing token skips that step |
| `CDSAPI_KEY` or `CDS_API_KEY` | shell env for `decode_opendata.py` only | unset | ERA5 download. Missing key skips ERA5. ECMWF open data needs no key |

Copy `.dev.vars.example` to `.dev.vars` for `wrangler dev`. `.dev.vars` is gitignored. Do not commit a key or a token. `npx wrangler secret put` was not run.

## Volume

Counts are from the team plan's measurements of the public country files (checked 2026-10-18), not a new full download.

| Source | Rows per year (Vietnam) | CSV size |
| --- | --- | --- |
| MODIS (Terra + Aqua) | about 14,600–17,000 | 1.2–1.4 MB |
| VIIRS S-NPP | about 43,500–60,000 (2025 looks partial at ~43,500) | 3.4–4.8 MB |
| NOAA-20 and NOAA-21 | included in the plan's 0.8–1.0 million total, not re-counted here | archive download |

| Store | Estimate for four satellites, 2021–now |
| --- | --- |
| D1 `detections` | 0.8–1.0 million rows, about 250–400 MB with indexes at the top of that range |
| D1 `fire_events` | about 0.4–0.5 million if the mean cluster is two detections |
| D1 `fwi_daily`, once ERA5 history is stored | 544 cells × about 2,100 days |
| Backfill SQL on disk | 300 files and about 329 MB at 800k detections / 400k events; 376 files and about 412 MB at 1.0M / 500k. One 40-row detection statement is 8,583 bytes |
| R2 for this pipeline (GeoJSON, JSON tiles, STAC JSON) | well under 1 GB |
| Later terrain and Sentinel-2 mosaic | not produced here; the plan's 5–12 GB figure is that basemap |

## Licences and attribution

The table, the commercial-use column, and the exact UI strings are in [`docs/LICENSES.md`](../docs/LICENSES.md) under `## Data pipeline`. Short form:

- **NASA FIRMS** (MODIS, VIIRS S-NPP, NOAA-20, NOAA-21). CC0 unless a product is marked otherwise. Commercial use is allowed. Do not imply NASA endorsement. Acknowledge: “We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System (FIRMS) (https://earthdata.nasa.gov/firms), part of NASA's Land, Atmosphere Near real-time Capability for Earth observations (LANCE) (https://earthdata.nasa.gov/lance) and NASA's Earth Science Data and Information System (ESDIS).”
- **ECMWF IFS and AIFS** open data, CC BY 4.0, commercial use with attribution. Default forecast path.
- **ERA5**, Copernicus CC BY 4.0, commercial use with attribution. Default history path. CDS key skips the download when unset; the licence is still CC BY 4.0.
- **ESA WorldCover 2021**, CC BY 4.0, https://esa-worldcover.org/en/data-access . AWS open data `s3://esa-worldcover`.
- **Copernicus Sentinel-2** and **Copernicus DEM GLO-30**. Free to use, including commercially, with the notices in `docs/LICENSES.md`. The mosaic and terrain tiles are not downloaded here.
- **Canadian FWI** equations are published Forestry Canada technical reports (Van Wagner 1985/1987; day-length tables Lawson & Armitage 2008).
- **Province boundaries.** OpenStreetMap ODbL. The GeoJSON is a Derivative Database (share-alike on that file). See Provinces above. The previous MIT Vietnamese Provinces Database is no longer the geometry source.

## Out of scope

No Worker deploy, no `wrangler d1 create`, no R2 bucket create, no remote `d1 execute`, no secret put, no merge. No map UI, no DEM or mosaic download, and no PMTiles. The forest-fire news crawl is the Worker cron above, not a GitHub Action.
