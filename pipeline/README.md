# Vietnam wildfire data pipeline

Offline backfill and a Cloudflare Worker cron that load NASA FIRMS active-fire detections, cluster them into fire events, compute the Canadian Fire Weather Index on a Vietnam grid, and look up Sentinel-2 scenes for a fire. The map itself is not in this directory.

## Data shapes

`Detection` is one FIRMS row: `id`, `satellite`, `instrument`, `acq_datetime_utc`, `lat`, `lon`, `frp`, `confidence`, `brightness`, `daynight`, `source`. The id is `det_{satellite}_{stamp}_{latE4}_{lonE4}` with coordinates rounded to 1e-4° (about 11 m).

`FireEvent` is a cluster: `id`, `start`, `end`, `centroid`, `bbox`, `detection_count`, `max_frp`, `sum_frp`, `est_area_ha`, `province`. `province` is always null until an approved boundary source is attached. `est_area_ha` is the union of active-fire pixel footprints (VIIRS 375 m = 14.0625 ha, MODIS 1 km = 100 ha), not a burned-area product.

`NoonWeather` is one grid cell at local noon: temperature (°C), relative humidity (%), wind speed (km/h), and precipitation over the preceding 24 hours (mm).

## Setup

```bash
cd pipeline
npm install
```

Tests and typecheck do not call the network. They use the CSVs and JSON under `fixtures/`.

```bash
npm test
npm run typecheck
```

`npm run typecheck` regenerates `worker-configuration.d.ts` (gitignored) and runs `tsc --noEmit`. Runtime types come from that generated file. `@types/node` is not installed: it would be pulled into the Worker compilation and clash with those runtime types. The offline scripts are run with `tsx` and sit outside `tsc`. The test shim declares the few `node:` modules the tests import.

## FIRMS backfill (2021 to now)

The backfill reads country/year CSVs. It does not call the FIRMS area API.

Public files, no login (HTTP 200 checked 2026-10-18):

- `https://firms.modaps.eosdis.nasa.gov/data/country/viirs-snpp/{year}/viirs-snpp_{year}_Vietnam.csv`
- `https://firms.modaps.eosdis.nasa.gov/data/country/modis/{year}/modis_{year}_Vietnam.csv`

VIIRS NOAA-20 and NOAA-21 country URLs returned HTTP 404 on that check. Download those from the [FIRMS Archive Download](https://firms.modaps.eosdis.nasa.gov/download/) tool (Earthdata login or email code) and save them as:

- `viirs-noaa20_{year}_Vietnam.csv` (record starts 2018-04-01)
- `viirs-noaa21_{year}_Vietnam.csv` (record starts 2024-01-17)

```bash
# Optional: fetch the public S-NPP and MODIS files into data/firms/ (gitignored).
npm run backfill -- --download --input data/firms --out out

# Offline, after the CSVs are already in data/firms/:
npm run backfill -- --input data/firms --out out
```

`--keep-non-vegetation` keeps FIRMS `type` 1, 2, and 3. The default keeps type 0 (vegetation) and rows whose type column is missing. Type 2 (static land source) and type 3 (offshore) are dropped. This is not a land-cover mask; WorldCover is a later step.

`out/` then contains:

- `sql/order.txt` and the SQL files it lists. Apply them in that order, after the migration, with local D1 only:

  ```bash
  npx wrangler d1 execute vn_wildfire --local --file=migrations/0001_init.sql
  # then each path in out/sql/order.txt
  npx wrangler d1 execute vn_wildfire --local --file=out/sql/detections_0001.sql
  ```

  Do not pass `--remote`. The database id in `wrangler.jsonc` is a placeholder and the database has not been created.

- GeoJSON and compact detection tiles under the R2 keys below, ready to upload once the bucket exists. This repo does not create the bucket and does not upload.

A full backfill rebuilds `fire_events`, `event_detections`, and `event_daily_stats` (it deletes those three tables in the SQL). It does not delete `event_detail` or `news_links`, so a stable event id keeps imagery and news already stored. Detections use `INSERT OR IGNORE`; the first row wins.

## Daily incremental (Worker cron)

`wrangler.jsonc` declares two crons. Nothing is deployed by this repo.

| Cron | UTC | Job |
| --- | --- | --- |
| `0 */3 * * *` | every 3 hours | FIRMS area API, `DAY_RANGE=1`, four NRT sources |
| `0 18 * * *` | 18:00 UTC = 01:00 ICT | 7-day Open-Meteo forecast and FWI |

NRT sources: `VIIRS_SNPP_NRT`, `VIIRS_NOAA20_NRT`, `VIIRS_NOAA21_NRT`, `MODIS_NRT`. Eight runs times four sources is 32 transactions per day, inside the FIRMS 5,000-per-10-minutes limit.

The area is west 102.0, south 6.5, east 117.5, north 23.5, so Hoàng Sa and Trường Sa are inside the request. The country CSVs and this bbox are not the same footprint; ocean detections are dropped when `type` is 3.

`FIRMS_MAP_KEY` is read from the Worker secret of that name. A missing key logs `firms_skipped` and returns without throwing and without calling FIRMS, so the cron does not retry-storm. If every source fails, the job throws so the cron can retry. A partial failure continues. The key sits in the URL path; the worker never logs that URL.

The cron writes year-level event GeoJSON, per-event GeoJSON, a daily delta, the manifest, and up to eight Sentinel-2 lookups. It does not rewrite `fires/tiles/`, because a one-day file would replace a year tile.

## Fire Weather Index

Equations are Van Wagner & Pickett 1985 (Forestry Technical Report 33) and Van Wagner 1987 (Report 35). The fine-fuel coefficient is **147.2**. Day length uses the Lawson & Armitage 2008 latitude bands (the cffdrs tables): most of Vietnam uses the 20°N DMC table and the equatorial DC factor 1.4. The unit test checks the published vector at 45.98°N in April (FFMC 87.69298009277445, DMC 8.5450511359999997, DC 19.013999999999999, ISI 10.853661073655068, BUI 8.490426535837184, FWI 10.096371392382368) and the same weather at 16°N, where DMC and DC differ.

Startup codes are FFMC 85, DMC 6, DC 15. Those are Canadian spring defaults, the wrong climate here. The first 90 days after a startup are flagged `spin_up` (`FWI_SPIN_UP_DAYS`). There is no overwintering adjustment. A cell whose stored state is more than one local day behind is skipped rather than filled with forecast weather. Repeating the same issued date does not step the codes twice.

Five display classes, upper bounds inclusive:

| Level | FWI | Vietnamese |
| --- | --- | --- |
| low | ≤ 1 | Thấp |
| moderate | ≤ 6 | Trung bình |
| high | ≤ 13 | Cao |
| very_high | ≤ 30 | Rất cao |
| extreme | > 30 | Cực cao |

The cuts at 1, 6, and 13 match the four ASEAN / Met Malaysia classes (Low 0–1, Moderate 2–6, High 7–13, Extreme above 13). The split of that Extreme class at 30 is provisional. It is not an ASEAN threshold and it is not calibrated on Vietnam. Replace it with 2021–2025 percentiles when that grid exists.

### Grid

0.25° cell centers on multiples of 0.25°. A cell is kept when its center falls in a coarse mainland polygon, plus nine explicit island cells (Phú Quốc, Côn Đảo, three Hoàng Sa, four Trường Sa). **544 cells.** The polygon is a sampling mask, not an official boundary. Open-Meteo batches 40 cells per request (14 requests per forecast run).

Forecast: `https://api.open-meteo.com/v1/forecast` with hourly `temperature_2m`, `relative_humidity_2m`, `wind_speed_10m`, `precipitation`, `timezone=Asia/Ho_Chi_Minh`, `wind_speed_unit=kmh`, `forecast_days=7`, `past_days=1`. Archive: `https://archive-api.open-meteo.com/v1/archive`. Precipitation is the sum of the 24 hourly values from yesterday 13:00 through today 12:00 ICT. An incomplete window is skipped, not treated as a dry day.

Historical FWI does not download inside the script. Write one JSON file per local day under `data/weather/`:

```json
{ "date": "2024-04-14", "cells": [{ "cell_id": "c16.00_108.00", "lat": 16, "lon": 108, "temp_c": 32, "rh_pct": 55, "wind_kmh": 12, "precip_mm": 3.5 }] }
```

```bash
npm run fwi-history -- --weather data/weather --out out
```

## Sentinel-2

Element84 Earth Search, `POST https://earth-search.aws.element84.com/v1/search`, collection `sentinel-2-l2a`. For each event the cron searches a bbox padded by 0.05° and cloud cover ≤ 30:

- before: `[start − 30 days, start]`
- after: `[end + 1 day, end + 30 days]`

The clearest scene wins. Ties prefer the latest scene before the fire and the earliest scene after it. The result stores the `visual`, `swir22` (else `swir16`), and `thumbnail` asset hrefs. A STAC failure is logged and does not fail the FIRMS job. At most eight events are looked up per cron run.

## D1 schema

Migration: `migrations/0001_init.sql`. Binding `DB`, database name `vn_wildfire`, placeholder `database_id` `00000000-0000-0000-0000-000000000000`.

| Table | Role |
| --- | --- |
| `detections` | One FIRMS row. `UNIQUE (satellite, acq_datetime_utc, lat_e4, lon_e4)`. `daynight` is `D` or `N`. |
| `fire_events` | Cluster stats, bbox, centroid, `est_area_ha`, nullable `province`, the eps used. |
| `event_detections` | `(event_id, detection_id)` membership. |
| `event_daily_stats` | Per event, per UTC day: count, max FRP, sum FRP, footprint hectares. Chart days are UTC. FWI days are ICT. |
| `event_detail` | Weather, forest type, province, district, imagery keys, STAC JSON. Empty until a later job fills it. |
| `news_links` | URL plus a summary of at most 500 characters. This pipeline does not write it. |
| `fwi_cell_state` | Latest codes per cell, carried into the next local day. |
| `fwi_daily` | One row per `(cell_id, day, kind)` with `kind` of `era5` or `forecast`. Class check matches the five levels. |

## R2 layout

Binding `ASSETS`, bucket name `vn-wildfire-assets`. The bucket is not created here. PMTiles are not generated; the GeoJSON is the input for a later `fires/pmtiles/years/{year}.pmtiles` (tippecanoe or equivalent).

| Key | Contents |
| --- | --- |
| `fires/manifest.json` | Generation time, cluster parameters, counts. |
| `fires/geojson/years/{yyyy}.geojson` | Event centroids for that year. |
| `fires/geojson/events/{event_id}.geojson` | Event bbox polygon plus member detections. |
| `fires/tiles/{yyyy}/{z}/{x}/{y}.json` | Compact points at z = 6, 8, 10. Backfill only. |
| `fires/deltas/{yyyy-mm-dd}.json` | Detections inserted by one cron run. |
| `fwi/grids/{day}.json` | Full-grid FWI for one ICT day. |
| `fwi/forecast/{issued}/{valid}.json` | Forecast grid for one valid day. |
| `weather/noon/{day}.json` | Noon inputs that produced that day's codes. |
| `imagery/stac/{event_id}.json` | Before/after Sentinel-2 lookup. |

## Clustering

Single-linkage ST-DBSCAN with `minPts = 1` (a lone VIIRS pixel is still an event), **1.5 km** and **36 h**. Those are the midpoints of the requested 1–2 km and 24–48 h windows. A chain of pairs can last longer than 36 hours. The implementation is a union-find over a 0.02° grid and a sliding time window, so a multi-year backfill stays near-linear in the number of detections.

An incremental run keeps the existing event id shared by the most members of the new cluster (lexicographic tie-break). A new cluster gets `evt_` plus an FNV-1a 64-bit hash of the sorted detection ids.

## Environment

| Name | Where | Required for |
| --- | --- | --- |
| `FIRMS_MAP_KEY` | Worker secret, or `.dev.vars` locally | The 3-hour FIRMS cron only |

Copy `.dev.vars.example` to `.dev.vars` for `wrangler dev`. `.dev.vars` is gitignored. Do not commit a key. `npx wrangler secret put FIRMS_MAP_KEY` creates a Worker version and needs an explicit go-ahead; this change does not run it.

Open-Meteo’s free API has no key. The free tier is non-commercial. See the licence note below.

## Volume

Counts below are from the team plan’s measurements of the public country files (checked 2026-10-18), not a new full download in this change.

| Source | Rows per year (Vietnam country CSV) | CSV size |
| --- | --- | --- |
| MODIS (Terra + Aqua) | about 14,600–17,000 | 1.2–1.4 MB |
| VIIRS S-NPP | about 43,500–60,000 (2025 file looks partial at ~43,500) | 3.4–4.8 MB (2023 file ~4.68 MB) |

2021–2026 S-NPP + MODIS is on the order of **450,000 detections**. Adding NOAA-20 and NOAA-21 brings the plan’s estimate to **0.8–1.0 million** detections.

| Store | Estimate |
| --- | --- |
| D1 `detections` at ~1M rows with indexes | about 250–400 MB |
| D1 `fire_events` | tens of thousands of rows (most events are 1–3 detections) |
| D1 `fwi_daily` if every cell and day is stored | 544 cells × ~2,100 days × 2 kinds ≈ 2.3 million rows once history and forecast overlap; forecast alone is 544 × 7 per issued day and is overwritten by primary key |
| R2 for this pipeline (GeoJSON, JSON tiles, FWI grids, STAC JSON) | well under 1 GB |
| Plan’s 5–12 GB | imagery basemap and terrain, not produced here |

D1’s free 500 MB cap is borderline once NOAA-20/21 are loaded. The free plan also caps writes at about 100,000 rows per day, so a one-shot remote backfill of ~1M detections would have to be spread out. Workers Paid is the plan’s recommendation before that load. This change does not create the database or write to it remotely.

## Licences and attribution

- **NASA FIRMS** active-fire data (MODIS, VIIRS). Acknowledge: “We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System (FIRMS) (https://earthdata.nasa.gov/firms), part of NASA's Earth Science Data and Information System (ESDIS).” https://firms.modaps.eosdis.nasa.gov/
- **Open-Meteo** forecast and ERA5 archive, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Attribute Open-Meteo (https://open-meteo.com/) and the underlying ERA5 reanalysis. The non-commercial free API is a separate term from the CC BY licence on the data.
- **Copernicus Sentinel-2 L2A** via Element84 Earth Search. Free to use, including commercially, with attribution to Copernicus Sentinel data.
- **Canadian FWI** equations are published Forestry Canada technical reports (Van Wagner 1985/1987; day-length tables Lawson & Armitage 2008).

## Out of scope

No Worker deploy, no `wrangler d1 create`, no R2 bucket create, no remote `d1 execute`, no secret put, no merge. No map UI, terrain tiles, WorldCover mask, province assignment, news scraping, or PMTiles.
