# Vietnam wildfire data pipeline

Offline backfill and a Cloudflare Worker cron that load NASA FIRMS active-fire detections, cluster them into fire events, label them with ESA WorldCover, and look up Sentinel-2 scenes for a fire. Canadian FWI from Open-Meteo is implemented and tested, and it stays off unless `OPEN_METEO_ENABLED` is set. The map itself is not in this directory.

The Cloudflare account for this project is Enterprise. This pipeline does not create databases, buckets, or Worker versions.

## Data shapes

`Detection` is one FIRMS row: `id`, `satellite`, `instrument`, `acq_datetime_utc`, `lat`, `lon`, `frp`, `confidence`, `brightness`, `daynight`, `source`, and optional `landcover_class` (ESA WorldCover code). The id is `det_{satellite}_{stamp}_{latE4}_{lonE4}` with coordinates rounded to 1e-4° (about 11 m).

`FireEvent` is a cluster: `id`, `start`, `end`, `centroid`, `bbox`, `detection_count`, `max_frp`, `sum_frp`, `est_area_ha`, `province`, plus `forest_fraction`, `dominant_landcover`, and `cropland_burn` after the WorldCover step. `est_area_ha` is the union of active-fire pixel footprints (VIIRS 375 m = 14.0625 ha, MODIS 1 km = 100 ha), not a burned-area product.

`province` and `district` stay null until Cuong approves a boundary source that includes Hoàng Sa and Trường Sa. Do not fill them from an unapproved dataset.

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

`out/sql/order.txt` lists the files. Apply them in that order, after the migrations. Each statement stays under D1's 100 KB statement cap (a 40-row detection INSERT is about 8.3 KB). Each file stays under 8 MB. D1's import cap is 5 GB per file.

```bash
npx wrangler d1 execute vn_wildfire --local --file=migrations/0001_init.sql
npx wrangler d1 execute vn_wildfire --local --file=migrations/0002_landcover.sql
# then each path in out/sql/order.txt
npx wrangler d1 execute vn_wildfire --local --file=out/sql/detections_0001.sql
```

Do not pass `--remote` from this change. The database id in `wrangler.jsonc` is a placeholder and the database has not been created.

For all four satellites, 2021 through now, the plan's country-file measurements put detections at about **0.8–1.0 million** rows. S-NPP plus MODIS alone is about 450,000. Treating a typical event as about two detections (most fires are 1–3 pixels) gives about **0.4–0.5 million** events. The SQL planner, using the same chunk size as the backfill, then expects:

| Detections | Events | SQL files | SQL text |
| --- | --- | --- | --- |
| 800,000 | 400,000 | 300 | about 323 MB |
| 1,000,000 | 500,000 | 376 | about 404 MB |

That is detections, events, membership, and one daily-stat row per event. An event that spans several UTC days adds more `event_daily_stats` rows and a few more files. GeoJSON and compact tiles are written beside the SQL, under `out/r2/`, for a later upload. This repo does not create the bucket and does not upload.

A full backfill rebuilds `fire_events`, `event_detections`, and `event_daily_stats`. It does not delete `event_detail` or `news_links`. Detections use `INSERT OR IGNORE`; the first row wins. Re-run the WorldCover SQL after a rebuild, because the event rebuild clears `forest_fraction`, `dominant_landcover`, and `cropland_burn`.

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

## Daily incremental (Worker cron)

`wrangler.jsonc` declares two crons. Nothing is deployed by this repo.

| Cron | UTC | Job |
| --- | --- | --- |
| `0 */3 * * *` | every 3 hours | FIRMS area API, `DAY_RANGE=1` |
| `0 18 * * *` | 18:00 UTC = 01:00 ICT | FWI forecast, only when `OPEN_METEO_ENABLED` is true |

With `FIRMS_INCLUDE_NOAA` true (the default), the NRT sources are `VIIRS_SNPP_NRT`, `VIIRS_NOAA20_NRT`, `VIIRS_NOAA21_NRT`, and `MODIS_NRT`. Eight runs times four sources is 32 transactions per day. Set the var to `"false"` to pull only S-NPP and MODIS.

The area is west 102.0, south 6.5, east 117.5, north 23.5, so Hoàng Sa and Trường Sa are inside the request. Ocean detections are dropped when `type` is 3.

`FIRMS_MAP_KEY` is read from the Worker secret of that name. A missing key logs `firms_skipped` and returns without throwing and without calling FIRMS. If every selected source fails, the job throws so the cron can retry. A partial failure continues. The key sits in the URL path; the worker never logs that URL.

The cron writes year-level event GeoJSON, per-event GeoJSON, a daily delta, the manifest, and up to eight Sentinel-2 lookups. It does not rewrite `fires/tiles/`, because a one-day file would replace a year tile. Replacing an event keeps WorldCover columns already stored for that event id.

## Fire Weather Index

Open-Meteo is behind `OPEN_METEO_ENABLED`, default `"false"` in `wrangler.jsonc`. While it is off, the 18:00 UTC cron logs `open_meteo_skipped` and does not call the network, and `npm run fwi-history` exits the same way. The FWI equations stay in the repo and are unit-tested. Turn the flag on only if this deployment is allowed to use Open-Meteo:

```bash
OPEN_METEO_ENABLED=true npm run fwi-history -- --weather data/weather --out out
```

Every exported FWI grid and noon-weather file includes:

`attribution`: `Weather data by Open-Meteo.com (https://open-meteo.com/), CC BY 4.0`

Equations are Van Wagner & Pickett 1985 (Forestry Technical Report 33) and Van Wagner 1987 (Report 35). The fine-fuel coefficient is **147.2**. Day length uses the Lawson & Armitage 2008 latitude bands (the cffdrs tables): most of Vietnam uses the 20°N DMC table and the equatorial DC factor 1.4. The unit test checks the published vector at 45.98°N in April (FFMC 87.69298009277445, DMC 8.5450511359999997, DC 19.013999999999999, ISI 10.853661073655068, BUI 8.490426535837184, FWI 10.096371392382368) and the same weather at 16°N, where DMC and DC differ.

Startup codes are FFMC 85, DMC 6, DC 15. Those are Canadian spring defaults, the wrong climate here. The first 90 days after a startup are flagged `spin_up`. There is no overwintering adjustment. A cell whose stored state is more than one local day behind is skipped rather than filled with forecast weather. Repeating the same issued date does not step the codes twice.

Five display classes, upper bounds inclusive:

| Level | FWI | Vietnamese |
| --- | --- | --- |
| low | ≤ 1 | Thấp |
| moderate | ≤ 6 | Trung bình |
| high | ≤ 13 | Cao |
| very_high | ≤ 30 | Rất cao |
| extreme | > 30 | Cực cao |

The cuts at 1, 6, and 13 match the four ASEAN / Met Malaysia classes. The split of Extreme at 30 is provisional. It is not an ASEAN threshold and it is not calibrated on Vietnam.

### Grid

0.25° cell centers. A cell is kept when its center falls in a coarse mainland polygon, plus nine explicit island cells (Phú Quốc, Côn Đảo, three Hoàng Sa, four Trường Sa). **544 cells.** The polygon is a sampling mask, not an official boundary and not a province layer. Open-Meteo batches 40 cells per request (14 requests per forecast run) when the flag is on.

Forecast: `https://api.open-meteo.com/v1/forecast`. Archive: `https://archive-api.open-meteo.com/v1/archive`. Hourly `temperature_2m`, `relative_humidity_2m`, `wind_speed_10m`, `precipitation`, `timezone=Asia/Ho_Chi_Minh`, `wind_speed_unit=kmh`. Precipitation is the sum of the 24 hourly values from yesterday 13:00 through today 12:00 ICT. An incomplete window is skipped, not treated as a dry day.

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

Binding `DB`, database name `vn_wildfire`, placeholder `database_id` `00000000-0000-0000-0000-000000000000`.

`migrations/0001_init.sql`:

| Table | Role |
| --- | --- |
| `detections` | One FIRMS row. `UNIQUE (satellite, acq_datetime_utc, lat_e4, lon_e4)`. `daynight` is `D` or `N`. |
| `fire_events` | Cluster stats, bbox, centroid, `est_area_ha`, nullable `province`, the eps used. |
| `event_detections` | `(event_id, detection_id)` membership. |
| `event_daily_stats` | Per event, per UTC day. Chart days are UTC. FWI days are ICT. |
| `event_detail` | Weather, forest type, province, district, imagery keys, STAC JSON. Province and district stay null. |
| `news_links` | URL plus a summary of at most 500 characters. This pipeline does not write it. |
| `fwi_cell_state` | Latest codes per cell. |
| `fwi_daily` | `(cell_id, day, kind)` with `kind` `era5` or `forecast` and a five-level class check. |

`migrations/0002_landcover.sql` adds `detections.landcover_class`, and `fire_events.forest_fraction`, `dominant_landcover`, `cropland_burn`.

## R2 layout

Binding `ASSETS`, bucket name `vn-wildfire-assets`. The bucket is not created here. PMTiles are not generated; the GeoJSON is the input for a later `fires/pmtiles/years/{year}.pmtiles`.

| Key | Contents | Written now |
| --- | --- | --- |
| `fires/manifest.json` | Generation time, cluster parameters, counts. | Yes |
| `fires/geojson/years/{yyyy}.geojson` | Event centroids for that year. | Yes |
| `fires/geojson/events/{event_id}.geojson` | Event bbox plus member detections. | Yes |
| `fires/tiles/{yyyy}/{z}/{x}/{y}.json` | Compact points at z = 6, 8, 10. Backfill only. | Yes |
| `fires/deltas/{yyyy-mm-dd}.json` | Detections inserted by one cron run. | Yes |
| `fwi/grids/{day}.json` | Full-grid FWI for one ICT day, with Open-Meteo attribution. | Only when Open-Meteo is enabled |
| `fwi/forecast/{issued}/{valid}.json` | Forecast grid for one valid day. | Only when Open-Meteo is enabled |
| `weather/noon/{day}.json` | Noon inputs, with the same attribution. | Only when Open-Meteo is enabled |
| `imagery/stac/{event_id}.json` | Before/after Sentinel-2 lookup. | Yes |

Terrain and imagery basemap tiles are **not** downloaded by this pipeline. They are to be self-hosted on R2 later:

| Key | Source |
| --- | --- |
| `terrain/copernicus-dem-glo30/terrarium/{z}/{x}/{y}.png` | Copernicus DEM GLO-30, Terrarium RGB |
| `imagery/sentinel2/mosaic/{z}/{x}/{y}.webp` | Sentinel-2 L2A mosaic via Element84 Earth Search |

`imagery/stac/` is the per-event lookup already produced here. The mosaic keys are a later basemap.

## Clustering

Single-linkage ST-DBSCAN with `minPts = 1`, **1.5 km** and **36 h** (midpoints of the requested 1–2 km and 24–48 h windows). A chain of pairs can last longer than 36 hours. An incremental run keeps the existing event id shared by the most members. A new cluster gets `evt_` plus an FNV-1a 64-bit hash of the sorted detection ids.

## Environment

| Name | Where | Default | Required for |
| --- | --- | --- | --- |
| `FIRMS_MAP_KEY` | Worker secret, or `.dev.vars` | unset | The 3-hour FIRMS cron |
| `FIRMS_INCLUDE_NOAA` | wrangler var | `true` | Cron sensor list. CLI: `--include-noaa` / `--no-include-noaa` |
| `OPEN_METEO_ENABLED` | wrangler var | `false` | FWI cron and `fwi-history` |
| `EARTHDATA_TOKEN` | shell env for the backfill script only | unset | NOAA-20/21 archive download. Missing token skips that step |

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
| D1 `fwi_daily`, if Open-Meteo is later turned on and history is stored | 544 cells × about 2,100 days |
| Backfill SQL on disk | about 300–376 files, about 323–404 MB of text |
| R2 for this pipeline (GeoJSON, JSON tiles, STAC JSON) | well under 1 GB |
| Later terrain and Sentinel-2 mosaic | not produced here; the plan's 5–12 GB figure is that basemap |

## Licences and attribution

- **NASA FIRMS** (MODIS, VIIRS S-NPP, NOAA-20, NOAA-21). Acknowledge: “We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System (FIRMS) (https://earthdata.nasa.gov/firms), part of NASA's Earth Science Data and Information System (ESDIS).”
- **ESA WorldCover 2021**, CC BY 4.0, https://esa-worldcover.org/ . AWS open data `s3://esa-worldcover`.
- **Open-Meteo**, CC BY 4.0, https://open-meteo.com/ . Off unless `OPEN_METEO_ENABLED=true`. The exported JSON carries the attribution string above.
- **Copernicus Sentinel-2** and **Copernicus DEM GLO-30**. Free to use, including commercially, with Copernicus attribution. The mosaic and terrain tiles are not downloaded here.
- **Canadian FWI** equations are published Forestry Canada technical reports (Van Wagner 1985/1987; day-length tables Lawson & Armitage 2008).

## Out of scope

No Worker deploy, no `wrangler d1 create`, no R2 bucket create, no remote `d1 execute`, no secret put, no merge. No map UI, no DEM or mosaic download, no province assignment, no news scraping, and no PMTiles.
