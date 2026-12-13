# HTTP API

Base URL: `https://chayrung.vn`. The site is public. Cloudflare Access protects the staff area and its API.

Map reads use GET and HEAD with UTF-8 JSON. Same-host OPTIONS on these routes returns 204. Tile routes return image bytes or an empty 404. Community submissions and staff actions have their own method, authentication and consent checks.

## CORS

Same-origin only. A missing `Origin` sends no `Access-Control-Allow-Origin`. A present `Origin` must have the same host as the request, and the response echoes it. Any other origin is `403` `{ "error": "cross_origin" }`. `Access-Control-Allow-Origin: *` is never sent.

## Caching

| Path | `Cache-Control` |
| --- | --- |
| `/api/detections`, `/api/fires`, `/api/heat`, `/api/stats` | `public, max-age=300` |
| The same map endpoints with `filter=selected` | `no-store` |
| `/api/fwi` when a grid is stored | `public, max-age=600` |
| `/api/fwi` when no grid is stored | `503`, `no-store` |
| `/api/risk` | `public, max-age=600` |
| `/api/ahp?debug=1` | `public, max-age=0` |
| `/api/ahp` without `debug=1` | `404`, `no-store` |
| `/api/spread` when `mode` is `cache` | `public, max-age=300` |
| `/api/spread` when `mode` is `simulation` | `no-store`. Not written to the Workers Cache API |
| `/api/meta` | `public, max-age=120` |
| `/api/provinces` | `public, max-age=3600` |
| `/data/provinces.geojson`, `/data/provinces_with_fires.geojson` | `public, max-age=86400` |
| `/tiles/sentinel/...`, `/tiles/terrain/...` when the object exists | `public, max-age=31536000, immutable` |
| those tile paths when the object is missing | `public, max-age=60` |

Cacheable JSON and both tile statuses are also stored in the Workers Cache API, except `GET /api/spread` when `mode` is `simulation`. Tile entries use the request URL. JSON entries use that URL with the Worker version id (`CF_VERSION_METADATA.id`) in the path, so a deploy does not serve the previous JSON. Error JSON uses `Cache-Control: no-store`.

## `GET /health`

`{ "ok": true, "service": "vn-wildfire" }`

## Hotspots, cases and review

For `/api/detections`, `/api/heat` and `/api/stats` the default is all eligible forest detections. With `filter=selected` the query keeps `likely_fire` observations or matches to qualifying news and omits detections already linked to a public case. Load published cases separately. Never sum detections to count unique incidents.

The legacy `verified` flag and `verified_fire_id` refer to news matching. For a verified forest fire, check the **published incident** with `evidence_state=confirmed` and `fire_kind=forest`. Use `incident_type` for classification. A `suggested_type` is a review hint only.

| Route | Purpose |
| --- | --- |
| `GET /api/incidents` | Browse public cases by `province`, `state`, `incident_type`, `from` or `to`. Use `cursor` for pagination and `limit` from 1 to 100 (default 50). |
| `GET /api/incidents/{id}` | Read a public case and its visible evidence. |
| `GET /api/incidents/observation/{id}` | Resolve a detection to its public case decision. |
| `POST /api/reports` | Submit multipart form data with Turnstile verification. For a linked report, `observation_id` must match the submitted coordinates. `reported_type` defaults to `unknown`. |
| `GET /api/ops/review?province={code}` | Authorized officers and reviewers can request a queue or select an `observation` or `event` in their province. |
| `GET /api/ops/notifications` | Pending linked reports by authorized area. An administrator can see aggregate counts nationwide. |
| `POST /api/ops/notifications` | Check, enable with consent or disable a staff push endpoint using `status`, `enable` or `disable`. |

See [shared type definitions](../shared/incidents.ts), [report validation](../pipeline/src/reports/api.ts) and the [review guide](p2-review.md). Staff routes require Cloudflare Access and application permissions.

## `GET /api/detections`

`GET /api/fires` is the same response. Use `/api/detections`.

| Param | Required | Rule |
| --- | --- | --- |
| `from` | yes | `YYYY-MM-DD`, inclusive, years 2000–2100 |
| `to` | yes | `YYYY-MM-DD`, inclusive, `from` ≤ `to`, span ≤ 2,200 days |
| `bbox` | no | `minLon,minLat,maxLon,maxLat`. `min < max`. Longitude −180..180, latitude −90..90 |
| `limit` | no | integer 1..10000, default 5000 |

The window is UTC. `from` starts at `T00:00:00Z`. `to` includes that calendar day. For rolling map windows, the client can supply `period=24h|7d|30d` and `asof` (Unix milliseconds). The end must be within the final two days of the requested range, otherwise the date window applies.

`400` is `{ "error", "param" }` with `error` one of `invalid_date`, `invalid_range`, `invalid_bbox`, `invalid_limit`.

Rows are ordered by `acq_datetime_utc` descending, then `id` descending, so a capped window keeps the newest detections. `total` is the full match count before the limit. `truncated` is true when `total` is greater than the number of rows returned. `landcoverPending` is true when more than 5% of detections in that window have a null `landcover_class`. This flag does not relax the forest filter. Points awaiting classification remain hidden.

```json
{
  "cols": ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code", "id", "label"],
  "rows": [[16.0, 108.0, 10.0, "n", "N", "2024-03-01T00:00:00Z", "48", "det_N_20240301T000000Z_160000_1080000", "heat"]],
  "total": 1,
  "truncated": false,
  "limit": 5000,
  "landcoverPending": false
}
```

`frp` and `province_code` may be null. `province_code` is `hoang-sa` or `truong-sa` when the point is on that archipelago, otherwise the Decision 19 code.

Rows are public heat inside Vietnam. A point is left out when it is outside the OpenStreetMap land boundary (including China and Hainan), when FIRMS `type` is not vegetation, when a stored ESA WorldCover class is not tree cover (10) or mangrove (95), or when the same ~1 km cell is detected in at least 8 distinct months of a rolling 12-month window and those days are not concentrated in February–April. Repeat burning across years is not persistent. A null `landcover_class` is not public. It counts as `not_forest`. WorldCover cropland (40), including Sơn La, is `cropland` and is not public. Only tree cover (10) and mangrove (95) stay. A forest point within 400 m of WorldCover class 50, or within 500 m of OpenStreetMap residential, commercial, or retail land, is `urban` and is not public. A forest point within 1 km of OpenStreetMap industrial land, a factory (`man_made=works`), a power plant, or a named KCN, KCX, or CCN polygon is `industrial` and is not public. A forest point closer than 5 km (`BUILTUP_MIN_DISTANCE_KM`) to the bundled built-up layer is `near_built_up` and is not public on any window, including 1 year and 5 years. That layer is OpenStreetMap residential, commercial, and retail land, city, town, and suburb nodes, industrial land, works, plants, and the KCN/KCX/factory list. Villages are not in it. The same ~375 m pixel on at least 12 distinct days in 3 years, when those days are not mostly February–April, is `static` and is not public. A stored `filter_reason` hides the point on the 24-hour, 7-day, 30-day, 1-year, 3-year, and 5-year maps and on the province stats. Kept rows are deduped across MODIS, VIIRS, and NOAA within 1 km of the earliest point and 24 hours, so a fire front is not chained into one dot. `id` is the representative detection. `label` on a public point is `heat` or `likely_fire`. Both use điểm nhiệt trong vùng rừng / hotspot in forest. `likely_fire` is a hotspot in forest. It is not a confirmed fire. It needs forest cover, confidence that is not low, and a second satellite or pass in that 1 km / 24 hour window. A single forest detection stays the internal label `heat` and uses that same wording. `agricultural_burning` is not issued. A row still stored with that label is returned as `heat` with the forest wording. Times stay UTC. The map shows them in UTC+7. Coordinates are stored as FIRMS sent them and shown to 4 decimal degrees. A phường, or an old thành phố, thị xã, or thị trấn stored on the detection, is `urban_unit` and is not public unless the pixel is WorldCover 10 or 95 and the cluster has a news match of at least 0.75. The firms ingest writes `commune_vi`, `commune_en`, `commune_kind`, `district_vi`, `district_en`, and `district_kind` from the bundled OpenStreetMap commune polygons (ODbL 1.0) and sets that reason before insert. `urban`, `industrial`, and `static` are unchanged. An English popup uses `commune_en` and, when that is empty, the Vietnamese commune name. `GET /api/fire/:id` adds `commune_vi`, `commune_en`, `district_vi`, and `district_en` from migration 0012. Those names are OpenStreetMap, ODbL 1.0.

`GET /api/filter-summary` returns counts for each drop reason and for `kept` and `public`. It does not return coordinates.

Checked-in examples of this body, and of heat, stats, and meta, are in `pipeline/test/fixtures/api/`.

## `GET /api/heat`

By default this route returns grid aggregates. `from`, `to` and `bbox` follow `/api/detections`. Cell centers are unsuitable as observation coordinates.

For the point map use `format=points`. Each entry in `points` is `[lon, lat, frp, id, province]` at the original detection location. If a query exceeds 20,000 entries, split the window and retry on HTTP 413 `split_window`.

| Param | Required | Rule |
| --- | --- | --- |
| `cell` | no | `0.1`, `0.25`, or `0.5`. Default `0.25`. Degrees. |

`400` uses `error` `invalid_cell` when `cell` is anything else.

`lon` and `lat` are the bin centre: `round(coordinate / cell) * cell`. Bins are ordered by `count` descending.

```json
{
  "from": "2024-01-01",
  "to": "2024-03-15",
  "cell": 0.25,
  "bbox": [102, 6.5, 117.5, 23.5],
  "bins": [{ "lon": 108.0, "lat": 16.0, "count": 12, "frp_sum": 40.5, "frp_max": 13.2 }]
}
```

`frp_sum` ignores null FRP and is 0 when every value in the bin is null. `frp_max` is null in that case.

## `GET /api/provinces`

GeoJSON `FeatureCollection` of the 34 provincial units plus Hoàng Sa and Trường Sa, from `pipeline/boundaries/vietnam_provinces_34.geojson`. No query parameters. The Worker serves the two đặc khu under the zone titles in the table below. The committed file keeps the short catalog names. The file is the pipeline's OpenStreetMap derivative (ODbL 1.0). Coastal units are clipped to land, then each province's own offshore islands are added back, so territorial sea is not inside a province. Hoàng Sa and Trường Sa are separate features. Đặc khu Hoàng Sa belongs to TP. Đà Nẵng. Đặc khu Trường Sa belongs to tỉnh Khánh Hòa. Both are part of Vietnam.

Archipelago features:

| `id` / `code` | `name_vi` | `name_en` | `parent_id` |
| --- | --- | --- | --- |
| `hoang-sa` | Đặc khu Hoàng Sa (TP Đà Nẵng) | Hoang Sa Special Zone (Da Nang) | `48` (Đà Nẵng) |
| `truong-sa` | Đặc khu Trường Sa (tỉnh Khánh Hòa) | Truong Sa Special Zone (Khanh Hoa) | `56` (Khánh Hòa) |

Their `kind` is `archipelago`. Geometry is the OpenStreetMap island and reef polygons. A provincial feature has `parent_id` null and `id` equal to its Decision 19 `code`.

Other feature properties are `name_en`, `full_name_vi`, `full_name_en`, `kind`, `old_provinces`, `archipelago`, `osm_relation` (provinces only), plus `in_scope`.

`in_scope` is true when that `code` has at least one detection on or after the UTC day five years before the request. The collection also has `attribution` (`© OpenStreetMap contributors`), `licence` (`ODbL-1.0`), `in_scope_since`, and the pipeline `vn_wildfire` metadata block.

The same geometries, without `in_scope`, are the public files below.

## `GET /api/stats`

`from` and `to` use the same date rules as `/api/detections`, including the 2,200-day maximum. A span of 366 days or less is counted from `detections`, grouped by `detections.province`. A longer span is the sum of `province_daily_stats` (one row per province per UTC day, built from those same detections) only when `province_daily_coverage` covers that window. The coverage row is written by a full rebuild and holds an inclusive `start_day` and an exclusive `end_day`. `end_day` means coverage is complete through that day. The read compares it with the Vietnam dates converted to UTC: the `from` day starts at 17:00Z on the previous date, and `to` runs through 17:00Z on that date, so the exclusive UTC end is the next date. The read does not change `start_day`. The cron does not insert the marker. After a successful run it rewrites every UTC day from the day before `end_day` through today UTC and through the UTC day that contains the end of the current Vietnam day, including a day with no fires, in the same transaction as the `end_day` update. That same batch also rewrites empty days through the Vietnam day that contains three hours after the run, matching the `0 */3 * * *` slot, and `end_day` becomes the later of the current bound and the exclusive UTC day that covers that Vietnam day. The past-day range does not change. A gap in that set does not move `end_day`. A failed batch leaves `end_day` where it is. A partial table, a gap, or a cleared marker uses the detection query instead, and the JSON sets `totals_from` to `detections`. Eligible covered windows set `totals_from` to `daily` subject to the overrides below. A detection is attributed to the province stored on the detection in both windows, not to the event's province. The default cache duration is 300 seconds. Selected queries bypass this cache. If the read fails, the route retries once and then returns 503 `{ "error": "stats_unavailable" }` with `Cache-Control: no-store` and `Retry-After: 30`. It does not answer 200 with empty totals, and that 503 is not cached.

While `landcoverPending` is true for this window, the total is counted from `detections` even when `province_daily_coverage` covers a longer span, and `totals_from` is `detections`. A detection with `province` null is outside Vietnam and is omitted from `/api/detections`, `/api/heat`, and these totals (one year, five years, and any other window). Hoàng Sa (`hoang-sa`) and Trường Sa (`truong-sa`) have province codes and are included. The rows stay in D1. The predicate is `publicWhere`, which composes `vietnamScopeWhere` (`province IS NOT NULL`). A later forest filter is added in `publicWhere` only.

```json
{
  "from": "2024-01-01",
  "to": "2024-12-31",
  "total": 3,
  "total_frp": 20.5,
  "unassigned": 1,
  "unassigned_frp": 1,
  "unassigned_frp_max": 1,
  "last_updated": "2026-10-18T03:00:00.000Z",
  "landcoverPending": false,
  "provinces": [
    {
      "id": "01",
      "province_code": "01",
      "code": "01",
      "name": "Hà Nội",
      "name_vi": "Hà Nội",
      "name_en": "Ha Noi",
      "parent_id": null,
      "count": 0,
      "frp_sum": 0,
      "frp_max": null,
      "in_scope": false
    },
    {
      "id": "hoang-sa",
      "province_code": "hoang-sa",
      "code": "hoang-sa",
      "name": "Đặc khu Hoàng Sa (TP Đà Nẵng)",
      "name_vi": "Đặc khu Hoàng Sa (TP Đà Nẵng)",
      "name_en": "Hoang Sa Special Zone (Da Nang)",
      "parent_id": "48",
      "count": 1,
      "frp_sum": 3,
      "frp_max": 3,
      "in_scope": false
    }
  ]
}
```

`provinces` always has 36 rows: each of the 34 units, with `hoang-sa` immediately after `48` and `truong-sa` immediately after `56`. `count` is detections in the requested window. `frp_sum` is the sum of non-null FRP. `frp_max` is the maximum, or null when the count is 0 or every FRP is null. `in_scope` uses the five-year rule, not the window. `unassigned` is a null or empty province, plus any code outside those 36. `total` is assigned plus unassigned. `total_frp` is the sum of every matched detection's FRP, including unassigned. `last_updated` is `finished_at` of the latest `pipeline_runs` row whose `status` is `ok` and whose `job` is not `fwi` (newest `finished_at`, then greatest `id`). A `failed`, `skipped`, or `partial` row is never that time. An FWI-only `ok` is never that time. It is null when no other successful row exists. It is not `detections.ingested_at`.

A window longer than a year reads `province_daily_stats` when `province_daily_coverage` covers that window, and `totals_from` is `daily`. When `news_matches` exists, the long window counts from `detections` instead, and `totals_from` is `detections`, because the daily rollup is not verification-aware. Otherwise the route counts `detections` and `totals_from` is `detections`. After migration 0009, both paths omit a non-empty `filter_reason`. When `landcover_class` exists, they also keep only WorldCover 10 or 95, including rows whose `filter_reason` is still empty. That is the same set the map keeps. A short window searches `idx_detections_filter_reason_time` twice. The daily table is forest-only after `npm run rebuild:daily-stats`. Until that rebuild, a coverage marker written by an older rollup still includes non-forest rows. The audit counts are `GET /api/filter-summary`.

## `GET /api/tinh/{slug}`

Page data for `/tinh/{slug}`. The Worker function `loadProvincePage` in `pipeline/src/province/page.ts` builds this object. Server rendering can call that function. The SPA reads this route and draws the page.

`slug` is the catalog `source_dir` with the Decision 19 prefix removed (`48_da_nang` → `da-nang`). Hoàng Sa and Trường Sa use `hoang-sa` and `truong-sa`. An unknown slug is `404` `{ "error": "not_found" }`.

The route covers all 36 `/api/provinces` features. `parent_province` is a page slug, or null. Hoàng Sa (`hoang-sa`) has `parent_province: "da-nang"`: Đặc khu Hoàng Sa is part of Vietnam and belongs to TP. Đà Nẵng. Trường Sa (`truong-sa`) has `parent_province: "khanh-hoa"`: Đặc khu Trường Sa is part of Vietnam and belongs to tỉnh Khánh Hòa. `note_vi` and `note_en` say that. `parent_label_vi` and `parent_label_en` are the link text for `/tinh/{parent_province}`. Other pages have `parent_province: null`. For those two zones, `name_en` is the full English title, the same string as `full_name_en`: `Hoang Sa Special Zone (Da Nang)` and `Truong Sa Special Zone (Khanh Hoa)`.

`disclaimer` is always `{ "vi": "Điểm nhiệt không phải đám cháy đã xác nhận", "en": "A hotspot is not a confirmed fire" }`.

`stats.days_7` and `stats.days_30` are inclusive UTC calendar windows ending on the request day. `count`, `frp_sum`, and `frp_max` match `/api/stats` for that province code, including the forest filter. `hotspots` is the newest public detections for that code inside the 7-day window, capped at 100. A non-empty `filter_reason` is left out. A null class, Sơn La cropland, and every class other than 10 or 95 are left out once `landcover_class` exists. `front_matter` is `slug`, `title_vi`, `title_en`, `description_vi`, `description_en`, and `updated` (the store refresh time, or null). `notices` is the notices read below. An unapplied `province_notices` table yields `notices: []`.

Cached for 60 seconds: `public, max-age=60`.

## `GET /api/notices?province={slug}`

Official notices for one province slug. `{ "province_slug", "notices" }`. Each notice has `id`, `province_slug`, `title_vi`, `title_en`, `body_vi`, `body_en`, `source_url`, `source_name`, `published_at`, `created_at`. Rows are newest `published_at` first. A `source_url` that is not `http` or `https` is omitted. An unknown slug is `400` `{ "error": "invalid_province", "param": "province" }`. A known slug with no rows is `200` and `"notices": []`.

The table is `province_notices` in `pipeline/migrations/0007_province_notices.sql`. This API does not create the table.

## `GET /api/meta`

```json
{
  "service": "vn-wildfire",
  "runs": [
    { "source": "FIRMS", "job": "firms", "started_at": "2026-10-18T00:00:00.000Z", "finished_at": "2026-10-18T00:05:00.000Z", "status": "ok", "detail": null },
    { "source": "rss", "job": "news", "started_at": "2026-10-21T13:00:00.000Z", "finished_at": "2026-10-21T13:00:49.000Z", "status": "ok", "detail": "fetched=40 matched=0 stored=0 keyword=2 clusters=12" }
  ],
  "sources": [
    { "id": "nasa-firms", "name": "NASA FIRMS", "title": "NASA FIRMS (MODIS, VIIRS S-NPP, NOAA-20, NOAA-21)", "licence": "NASA Earthdata open data", "attribution": "We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System (FIRMS) ..." },
    { "id": "osm-provinces", "name": "Vietnam provincial boundaries", "title": "Vietnam provincial boundaries (34 units, Resolution 202/2025/QH15)", "licence": "ODbL-1.0", "attribution": "© OpenStreetMap contributors. https://www.openstreetmap.org/copyright https://opendatacommons.org/licenses/odbl/1-0/ https://chayrung.vn/data/provinces.geojson https://chayrung.vn/data/provinces_with_fires.geojson" }
  ],
  "freshness": {
    "latest_detection_utc": "2026-10-18T02:40:00Z",
    "backfill": { "from": "2021-01-01", "to": "2026-10-18", "partial": false, "missing": [] },
    "crons": [
      { "job": "firms", "finished_at": "2026-10-18T03:00:00.000Z", "status": "ok" },
      { "job": "fwi", "finished_at": "2026-10-17T18:05:00.000Z", "status": "ok" }
    ]
  },
  "attribution": ["..."],
  "province_scope": "A province is in_scope when it has at least one detection in the last 5 years.",
  "builtup_min_distance_km": 5
}
```

If the read fails, the route retries once and then returns 503 `{ "error": "meta_unavailable" }` with `Cache-Control: no-store` and `Retry-After: 30`. That 503 is not cached.

`builtup_min_distance_km` is the Worker var `BUILTUP_MIN_DISTANCE_KM` as a number. The default is 5. The map's 5 km explanation uses this number. A missing or non-numeric var is served as 5.

`sources[].name` is the label the map prints. `attribution` repeats `sources[].attribution`. The province attribution includes the two public boundary URLs. FIRMS and the province boundary source are always present. `runs` is the last 10 `pipeline_runs` rows whose `source` has no `/`, newest first. `detail` is that row's text. A news run that stored nothing is still `status: "ok"` and its detail is `fetched=N matched=N stored=N keyword=N clusters=N`. Rows whose `source` contains `/` stay out, so SQL paths are not listed.

`freshness` is the data the map should use for "Cập nhật lúc …". `latest_detection_utc` is `MAX(detections.acq_datetime_utc)`, the newest fire time actually stored, not the time the row was ingested. `backfill.from` and `backfill.to` are the dates of the oldest and newest stored detections. `backfill.partial` is true when the area catch-up left windows out, and `backfill.missing` lists those windows as `{ "source", "date", "day_range" }`. A complete load has `"partial": false` and `"missing": []`. `backfill` is null when `detections` is empty and there is no coverage row. `crons` is the latest `pipeline_runs` row with status `ok` for each of `firms` and `fwi`. A skipped or failed cron is not in that list.

```json
"backfill": {
  "from": "2021-01-01",
  "to": "2026-10-18",
  "partial": true,
  "missing": [{ "source": "VIIRS_NOAA21_NRT", "date": "2026-10-16", "day_range": 3 }]
}
```

## `GET /api/fwi`

Fire-danger forecast for today and the next 6 days in Asia/Ho_Chi_Minh. No query is required. `day=YYYY-MM-DD` returns one day and must be inside that week, or the response is `400` `{ "error": "invalid_day", "param": "day", "horizon": [...] }`.

The Worker reads `fwi/forecast/{issued}/{day}.json` and `fwi/grids/{day}.json` from R2. A grid is used only when `source` is a string that is exactly `ecmwf_ifs`, `ecmwf_aifs`, or `era5` (ECMWF open data or ERA5). A missing `source`, a non-string, or any other string is ignored. When no allowed grid remains, the response is `503` with `Cache-Control: no-store`:

```json
{
  "schema": "vn-wildfire-fwi-api-v1",
  "status": "unavailable",
  "reason": "weather_grids_missing",
  "disclaimer": { "vi": "Đây không phải cảnh báo chính thức. …", "en": "This is not an official warning. …" },
  "days": [{ "day": "2026-10-18", "available": false, "spin_up": false, "source": null, "cells": [] }]
}
```

`title` is `{ "vi": "Chỉ số mô hình FWI", "en": "FWI model index" }`. Do not relabel this layer as Vietnam’s official forest-fire forecast (Cấp I–V). `days` has 7 entries unless `day` is set. `cell_cols` is `["lon", "lat", "fwi", "class"]`. `class` is one of `low`, `moderate`, `high`, `very_high`, `extreme`. `levels` carries the bilingual band names (Nhóm 1–5 / Band 1–5), the inclusive upper bounds, and the legend colours. Those names are this map’s own scale. `calibration.extreme_cut` is 27 and `extreme_cut_status` is `calibrated` on a 10-cell VIIRS S-NPP sample joined to NASA POWER noon, 2023-04-02 through 2025-12-31. That cut is not a national ECMWF fit. `spin_up` is true when the grid is still on the Canadian startup codes. `disclaimer` is the "not an official warning" note in both languages. `note` says the bands are not the official forecast.

## `GET /api/risk`

Experimental chance for the same seven Asia/Ho_Chi_Minh days as `/api/fwi`. `title` is `{ "vi": "Xác suất mô hình thử nghiệm", "en": "Experimental model chance" }`. This is not the official forest-fire forecast and not Cấp I–V, and it is not the FWI model index or the AHP index. `experimental` is true. `metrics` is the 2025 holdout (AUC, precision, recall) for the logistic model shipped in the Worker, plus `ahp_auc`, `ahp_precision`, and `ahp_recall` for the static AHP index on the same days. `levels` are five chance bands from the training sample, with numeric names such as `Tới 0.14`. `cell_cols` is `["lon", "lat", "chance", "band"]`. A missing grid is still `200` with `status: unavailable` and `reason: weather_grids_missing`. A stored grid whose `source` is `open_meteo` is ignored. The live score reads the ECMWF or ERA5 noon grid already stored for FWI. Training weather is NASA POWER. The model uses the nine 1–5 AHP scores as features. It does not use the weighted AHP index itself.

## `GET /api/ahp?debug=1`

Debug read of the static AHP grid. Without `debug=1` the response is `404`. This is not a public map layer. The Worker reads a bundled grid. It does not call R2 and it does not call a weather API.

`citation` names Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, and Phạm Xuân Cảnh, VNU Journal of Science: Earth and Environmental Sciences 33(3):53–66 (2017), DOI `10.25073/2588-1094/vnuees.4088`, consistency ratio 0.065, and R² 0.711 against Sơn La district fire counts for 2011–2015. That fit is not national. On the 10-cell 2025 holdout the index alone has AUC 0.461, which is worse than chance, so the map does not draw it. The logistic model on those same days has AUC 0.825. Forest type is an ESA WorldCover stand-in, humidity is NASA POWER's driest month, roads and streams and settlements are OpenStreetMap, and elevation, slope, and aspect are Copernicus DEM. `cell_cols` is `["lon", "lat", "score", "band"]`. The public citation and the one-line result are on `/about`.

## `GET /api/spread`

No query parameters. Reads one R2 object, `weather/spread/latest.json`. It does not call NOAA, ECMWF, or D1.

The object is written by the `30 */6 * * *` cron for up to 12 grid cells. Those cells come from the same public detection read as `/api/detections` over the last 48 hours, at most 400 points. That read keeps WorldCover tree cover (10) and mangrove (95) only, and only a cluster a news article has confirmed once `news_matches` exists. A fresh object with cells is `mode: "cache"` and may be cached for 300 seconds. A missing, empty, or expired object is `mode: "simulation"` and `cells: []`, with `Cache-Control: no-store`, and that reply is not stored in the Workers Cache API. The map then draws a labelled simulation instead of treating the gap as a forecast. The ellipses are drawn on the points the map already shows.

`model_index` is a 0–100 number from humidity, temperature, and wind. The field is not named FWI.

```json
{
  "mode": "cache",
  "fresh": true,
  "source": "noaa_gfs",
  "attribution": "NOAA GFS 0.25° forecast…",
  "fetched_at": "2026-10-19T06:30:00.000Z",
  "expires_at": "2026-10-19T12:30:00.000Z",
  "run": "20261019T00Z",
  "cells": [
    {
      "id": "c16.00_108.00",
      "lat": 16,
      "lon": 108,
      "temp_c": 31,
      "rh_pct": 55,
      "wind_kmh": 18,
      "wind_from_deg": 45,
      "model_index": 48
    }
  ]
}
```

## `GET /api/fire/{id}`

One public fire. `id` is the detection id returned in `/api/detections`. A missing id, or a point the forest filter dropped, is `404` `{ "error": "not_found" }`. The body does not guess. Null means there is no data.

`time_utc` is the stored FIRMS instant. `time_utc7` is the same instant in Asia/Ho_Chi_Minh (UTC+7, no daylight-saving shift). `display_lat` and `display_lon` are rounded to 4 decimal degrees. The pixel is still about 375 m (VIIRS) or 1 km (MODIS).

`label` is `heat` or `likely_fire`, with `label_vi` and `label_en`. Both strings are điểm nhiệt trong vùng rừng / hotspot in forest. A null class, cropland, and any other non-forest class are `404`. `agricultural_burning` is not returned. A stored value of that label on a forest point comes back as `heat`. `district` is the curated `event_detail.district` value, or null. `burned_area_ha` is null: the pixel footprint is not a burn scar. `news` lists `news_matches` rows with `match_score` at least 0.75 when that table exists. `summary` is the article title, `source_name` is the outlet, and `published_at` is the article time. A forest point with no match at that threshold is `404`. Before the table exists, `news` is rows already stored in `news_links`.

`forest_susceptibility` is present only for Sơn La (`province_code` `14`). WorldCover cropland sets `type_vi` to nương rẫy and `type_en` to swidden field, the Table 2 class names from Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017). Other land cover in Sơn La leaves those type fields null: WorldCover tree cover is not the paper's forest types. `scale` lists the class names (rich evergreen broadleaf IIIa, nương rẫy, and bamboo, nứa, Loi, regenerating NR, and pine or acacia plantation RT) and does not include the paper's rung numbers. `historical_record` is a qualitative sentence in `vi` and `en`, the three-author byline, and `https://doi.org/10.25073/2588-1094/vnuees.4088`. It has no coordinates and is not a list of map points. Both fields are null outside Sơn La.

`imagery.before` and `imagery.after` use the Sentinel-2 pick in `event_detail.stac_json` or R2 `imagery/stac/{event_id}.json` when that pick has an https thumbnail or visual link. Otherwise each side is a NASA GIBS VIIRS true-color JPEG for the day before and the day after the UTC detection date. A GIBS date that is today or later uses the previous UTC day, which is the latest day that tile is available.

`weather` is a NASA POWER daily point for the UTC+7 date, or null when that call is not configured or returns nothing. It is not Open-Meteo. A hit is cached with the fire response.

`verified_fire_id`, when present, is the id of the news-linked cluster this detection belongs to. The fire card then links to `/fire/{verified_fire_id}`.

## `GET /api/verified-fires/{id}`

The deep dive for one news-linked satellite cluster. `id` is the cluster's `event_id` (`evt_…`) and matches `[A-Za-z0-9_-]{1,96}`. A fire is served when `news_matches` has an http(s) article for that event with `match_score` of at least 0.75, and the event still has a detection the public map shows. Its points are the event's members that the filter kept, newest 1,500 plus the earliest. Anything else, including every id before migration 0011 or while `news_matches` is empty, is `404` `{ "error": "not_found" }`. `/api/fire/{id}` returns the same id as `verified_fire_id`. `VERIFIED_FIRES_DEMO=true` (local `wrangler dev` only) serves two fixtures instead, `demo-nghe-an` and `demo-lao-cai`, with `demo: true`.

Every derived field carries `estimate: true`.

- `origin` is the earliest detection in the cluster.
- `severity` holds `state`, `intensity` and the counts. `state` is `active` when there was a point in the last 24 hours, `smoldering_risk` after 24–48 hours without one, and `quiet` after more than 48 hours. `intensity` is `low`, `medium` or `high`, using the map legend's FRP thresholds.
- `weather` is the nearest NOAA GFS cell from the spread cache (`weather/spread/latest.json`), or null. `ecmwf` is the nearest cell of the stored ECMWF noon grid for the UTC+7 day, or null. Neither is Open-Meteo, and the Worker makes no weather call for this route.
- `projection` is the 24-hour wind-driven ellipse (`head_km`, `heading_deg`, `area_ha`, and the outline in `ring`). It is null when there is no weather or the fire is `quiet`. Then no place is `in_path`, the summary says there is no NOAA GFS wind yet, and the page's 3D timeline ends at the last detection.
- `impact` lists communes, settlements and roads from the bundled OpenStreetMap extract (`web/public/osm/v1`). Each item has its distance and an `in_path` flag for the projected area.
- `summary_vi` and `summary_en` are that same estimate as one plain sentence.
- `articles` are the confirming news links. `points` are the cluster detections. `tech` holds the raw inputs.

## `GET /api/verified-fires/{id}/scene`

Grids for the local 3D scene, covering a 10–20 km box around the fire.

- `dem` is int16 metres resampled from Copernicus DEM GLO-30 COGs (`copernicus-dem-30m.s3.amazonaws.com`).
- `landcover` is uint8 ESA WorldCover 2021 classes (`esa-worldcover.s3.eu-central-1.amazonaws.com`).

Both are read with HTTP range requests and nothing is stored. A 200 is cached for 7 days. When both reads fail the route returns `503` `{ "error": "scene_unavailable" }`, which is not cached. The browser adds NASA GIBS Landsat WELD tiles itself.

`GET /fire/{id}` is a `noindex` HTML page. It loads the SPA, which renders the deep dive from these two routes.

## `GET /api/filter-summary`

Counts only. `counts` has `outside_vn`, `non_vegetation`, `cropland`, `built_up`, `not_forest`, `persistent`, `duplicate`, `kept`, and `public`. A null land-cover class is `not_forest`, not `public`, when `landcover_class` exists and `filter_reason` is still empty. Class 40 is `cropland` and class 50 is `built_up` in that same case. There is no `no_landcover` reason. `rules` restates the thresholds. There is no point list. Optional `from` and `to` (both, or neither) limit the aggregate to that window. The count is a `GROUP BY filter_reason` over that range, not a capped row sample.

`migrations/0009_filter_reason.sql` adds nullable `detections.filter_reason` and `detections.label`, plus indexes on `filter_reason` and `(filter_reason, acq_datetime_utc)`. It is 0009 because 0006 is the daily-stats migration on #14, 0007 is province notices on #21, and 0008 is province daily stats on #27. After that file is applied, a public read searches that time index twice (`filter_reason IS NULL`, then `filter_reason = ''`) and keeps a known province code. An empty reason is the same as null. An OR of the two reasons scans the index, so the read is a `UNION ALL` of the two searches. A null reason with no province is not public. The read does not scan the table to recompute which cells burn year-round. The detection list, the detection count, the heat grid, `/api/stats`, and province-page hotspots use that predicate. `/api/stats` also keeps `province IS NOT NULL`. This summary is one `GROUP BY` over the requested range. A null reason with no province is counted as `outside_vn` until the fill stores that reason.

The firms cron writes the columns for rows that run inserted, and recomputes only those rows plus detections in the current 12-month window whose cell gained a detection day. A run that inserts nothing writes nothing. If that recompute throws, clustering and the export still run. The full history, including rows already stored with no province, is `npm run fill-filter` (`scripts/fill-filter.ts`; see `docs/deploy.md`). It walks one month at a time and can be stopped and started again. The backfill also writes `sql/filter_reason_*.sql`, one year at a time. Running a finished month again writes the same reason and label.

`migrations/0010_public_daily_stats.sql` adds `public_detection_count`, `public_sum_frp`, and `public_max_frp` on `event_daily_stats`. Those columns record the filtered event-day counts. They are 0, not NULL, when a day has no public detection. `event_daily_stats.detection_count` still counts every Vietnam member of that event-day. The public event-day total is `public_detection_count`. `/api/stats` five-year totals read `province_daily_stats` when the coverage marker covers the window, and that rollup uses the same public set (`filter_reason` null or empty, and `landcover_class` 10 or 95). The event swap and `npm run rebuild:daily-stats` write `public_*` from those rows. `fill-filter` does not. TA applies both migrations after QA PASS. This pull request does not apply them.

SQLite has no `ADD COLUMN IF NOT EXISTS`. 0009 creates its indexes with `IF NOT EXISTS`, so those statements can run again. The three `ADD COLUMN` statements in 0010 cannot. Remote apply is `wrangler d1 migrations apply vn_wildfire --remote`, which stores the filename in `d1_migrations` and skips a name already stored. `wrangler d1 execute --file` does not store that row. When the columns are already present, record the filename instead of executing the file again. `scripts/apply-guarded-migration.ts` skips an `ADD COLUMN` whose name is already on a local sqlite file. It does not write `d1_migrations`. See `docs/deploy.md`.

## Tiles

| Request | R2 key in `vn-wildfire-assets` |
| --- | --- |
| `GET /tiles/sentinel/{z}/{x}/{y}` | `tiles/sentinel/{z}/{x}/{y}` |
| `GET /tiles/sentinel/{z}/{x}/{y}.jpg` | `tiles/sentinel/{z}/{x}/{y}.jpg` |
| `GET /tiles/terrain/{z}/{x}/{y}` | `tiles/terrain/{z}/{x}/{y}` |
| `GET /tiles/terrain/{z}/{x}/{y}.png` | `tiles/terrain/{z}/{x}/{y}.png` |

`z` is 0..22. `x` and `y` must fall inside that zoom. `.jpeg`, `.png`, and `.webp` are accepted the same way. A hit uses the object's content type when R2 stored one, otherwise jpeg for sentinel and png for terrain.

A missing object, or a path under `/tiles/` that is not one of those patterns, is an empty `404`. The body is not HTML and not the SPA shell.

## Boundary files

| Request | Body |
| --- | --- |
| `GET /data/provinces.geojson` | The province collection, including `hoang-sa` and `truong-sa` |
| `GET /data/provinces_with_fires.geojson` | The same geometries, with a snapshot of WorldCover tree-cover (10) and mangrove (95) counts |

Both are `application/geo+json` and carry the ODbL licence and the OpenStreetMap attribution. Cuong approved publishing them. There is no approval gate. `provinces_with_fires.geojson` has `vn_wildfire.as_of` (`2025-12-31T00:00:00.000Z`, the newest acquisition date in the public country CSVs) and `vn_wildfire.counts` set to `snapshot`: those counts are that file, not a live D1 query. The generator counts only WorldCover 10 and 95. The file committed in this repository is still the 2026-10-18 snapshot of every class except cropland (Sơn La `detection_count` is 18040). Regenerating it needs the public country CSVs and the ESA WorldCover COGs, which are not in the repository and are not read from remote D1. The command is in the pull request. Until that file is replaced, the served counts are the older snapshot.

`GET /data` and any other `/data/*` path is JSON `404` `{ "error": "not_found" }`. It is not the site HTML.

## Other paths

`GET /api` and any other `/api/*` path is `404` `{ "error": "not_found" }` with `content-type: application/json`. `/data` and `/data/*` are reserved for the boundary files above; a bare `/data` or a name that is not one of those files is the JSON 404, not `index.html`.

`GET /`, `GET /about`, `GET /tinh/{slug}`, and `GET /bai-viet/{slug}` are HTML from the Worker. `/robots.txt`, `/sitemap.xml`, and `/llms.txt` are plain text or XML from the Worker, not `index.html`. A page that is not one of those routes is HTML with status 404. `/assets/*` and `/licenses/*` are static files. The canonical host on those documents is `https://chayrung.vn`.

## Open incident data v1

Use [JSON](https://chayrung.vn/api/open/v1/incidents) or [GeoJSON](https://chayrung.vn/api/open/v1/incidents?format=geojson) with GET. Public, read-only and CORS-enabled. Only currently published, unmerged source-reviewed or field-verified forest cases are eligible. The feed excludes user submissions, reviewer identities, free text, pending leads and satellite detections.

| Parameter | Meaning |
| --- | --- |
| year | Vietnam calendar year from 2021 through the current year |
| province | Two-digit current province code, e.g. 52 |
| layer | source or verified |
| format | json (default) or geojson |
| limit | 1–50, default 25 |
| cursor | next_cursor from the prior response. Preserve the other filters until null |

Reference points are rounded to three decimal places. GeoJSON uses longitude first. The day is the local source start date if present, otherwise the Vietnam observation date. references_count counts public HTTPS evidence links, not independent confirmations. Link back to the incident and credit FireTrace. No rights to third-party content are transferred. Recheck corrections and withdrawals. The feed is a live view, not a national fire census.

The DATA_LIMIT binding throttles each client IP per Cloudflare location, separately for open data and comparison requests. On HTTP 429 respect Retry-After. No client IP is persisted by this feature. The API fails closed if the binding is missing.

## Image comparison

GET /api/incidents/{id}/comparison checks current publication, location, start day and merged status before returning a prepared R2 product. Empty products mean unavailable quantitative coverage. Optional preview contains individually masked images without comparable area figures. The public endpoint does not search remote archives on demand.

From pipeline, run `uv run scripts/case-imagery.py <new-private-directory> [case-ids...]`. Review the imagery, alignment, cloud masks and numbers for each sensor before uploading. For an uncovered record, set CONTEXT_ONLY=1 and rerun with that ID to try individually masked previews. Keep output outside web/dist. Store each approved JSON object with Wrangler in vn-wildfire-assets under case-comparison/v1/{id}.json, content type application/json and cache policy no-store. Never copy temporary signed URLs into output. This is an operator-run workflow and does not change incident decisions.

Both dates are reprojected to a shared 2.4 km square UTM grid at 20 m (Sentinel-2 L2A B8A/B12) or 30 m (Landsat 8/9 Collection 2 L2 NIR/SWIR2). Local dates span 2–75 days before and 3–75 days after the reported start. Clear pixels pass SCL or QA_PIXEL screening, blue reflectance screening and valid bands. Both dates must have at least 65% usable common coverage. Use [ESA WorldCover 2021](https://esa-worldcover.org/en/data-access) classes 10 and 95 as a fixed tree/mangrove mask. NDVI >= 0.5 and dNBR >= 0.27 are screening choices. [USGS NBR definition](https://www.usgs.gov/landsat-missions/landsat-normalized-burn-ratio). Green area and spectral decline within the window cannot establish burned hectares, deforestation or legal forest boundaries. Never add across sensors or adjacent cases.
