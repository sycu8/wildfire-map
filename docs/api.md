# HTTP API

Base URL: `https://firetrace.orangecloud.vn`. The site is public. There is no Cloudflare Access.

JSON routes are UTF-8, GET and HEAD. OPTIONS returns 204 for the same host. Tile routes return image bytes or an empty 404.

## CORS

Same-origin only. A missing `Origin` sends no `Access-Control-Allow-Origin`. A present `Origin` must have the same host as the request, and the response echoes it. Any other origin is `403` `{ "error": "cross_origin" }`. `Access-Control-Allow-Origin: *` is never sent.

## Caching

| Path | `Cache-Control` |
| --- | --- |
| `/api/detections`, `/api/fires`, `/api/heat`, `/api/stats`, `/api/spread` | `public, max-age=300` |
| `/api/meta` | `public, max-age=120` |
| `/api/provinces` | `public, max-age=3600` |
| `/data/provinces.geojson`, `/data/provinces_with_fires.geojson` | `public, max-age=86400` |
| `/tiles/sentinel/...`, `/tiles/terrain/...` when the object exists | `public, max-age=31536000, immutable` |
| those tile paths when the object is missing | `public, max-age=60` |

Successful JSON and both tile statuses are also stored in the Workers Cache API under the request URL. Error JSON uses `Cache-Control: no-store`.

## `GET /health`

`{ "ok": true, "service": "vn-wildfire" }`

## `GET /api/detections`

`GET /api/fires` is the same response. Use `/api/detections`.

| Param | Required | Rule |
| --- | --- | --- |
| `from` | yes | `YYYY-MM-DD`, inclusive, years 2000–2100 |
| `to` | yes | `YYYY-MM-DD`, inclusive, `from` ≤ `to`, span ≤ 366 days |
| `bbox` | no | `minLon,minLat,maxLon,maxLat`. `min < max`. Longitude −180..180, latitude −90..90 |
| `limit` | no | integer 1..10000, default 5000 |

The window is UTC. `from` starts at `T00:00:00Z`. `to` includes that calendar day.

`400` is `{ "error", "param" }` with `error` one of `invalid_date`, `invalid_range`, `invalid_bbox`, `invalid_limit`.

Rows are ordered by `acq_datetime_utc` descending, then `id` descending, so a capped window keeps the newest detections. `total` is the full match count before the limit. `truncated` is true when `total` is greater than the number of rows returned.

```json
{
  "cols": ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"],
  "rows": [[16.0, 108.0, 10.0, "n", "N", "2024-03-01T00:00:00Z", "48"]],
  "total": 1,
  "truncated": false,
  "limit": 5000
}
```

`frp` and `province_code` may be null. `province_code` is `hoang-sa` or `truong-sa` when the point is on that archipelago, otherwise the Decision 19 code.

Checked-in examples of this body, and of heat, stats, and meta, are in `pipeline/test/fixtures/api/`.

## `GET /api/heat`

Aggregated grid for a window that is too large to draw as points. `from`, `to`, and `bbox` follow `/api/detections`.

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

`from` and `to` use the same date rules as `/api/detections`, except the inclusive span may be up to 2,200 days. A span of 366 days or less is counted from `detections`, grouped by `detections.province`. A longer span is the sum of `province_daily_stats` (one row per province per UTC day, built from those same detections) only when `province_daily_coverage` covers that window. The coverage row is written by a full rebuild and holds an inclusive `start_day` and an exclusive `end_day`. `end_day` means coverage is complete through that day. The read compares it with the Vietnam dates converted to UTC: the `from` day starts at 17:00Z on the previous date, and `to` runs through 17:00Z on that date, so the exclusive UTC end is the next date. The read does not change `start_day`. The cron does not insert the marker. After a successful run it rewrites every UTC day from the day before `end_day` through today UTC and through the UTC day that contains the end of the current Vietnam day, including a day with no fires, in the same transaction as the `end_day` update. That same batch also rewrites empty days through the Vietnam day that contains three hours after the run, matching the `0 */3 * * *` slot, and `end_day` becomes the later of the current bound and the exclusive UTC day that covers that Vietnam day. The past-day range does not change. A gap in that set does not move `end_day`. A failed batch leaves `end_day` where it is. A partial table, a gap, or a cleared marker uses the detection query instead, and the JSON sets `totals_from` to `detections`. A covered window sets `totals_from` to `daily`. A detection is attributed to the province stored on the detection in both windows, not to the event's province. `Cache-Control` on a 200 is `public, max-age=300`. If the read fails, the route retries once and then returns 503 `{ "error": "stats_unavailable" }` with `Cache-Control: no-store` and `Retry-After: 30`. It does not answer 200 with empty totals, and that 503 is not cached.

A detection with `province` null is outside Vietnam and is omitted from `/api/detections`, `/api/heat`, and these totals (one year, five years, and any other window). Hoàng Sa (`hoang-sa`) and Trường Sa (`truong-sa`) have province codes and are included. The rows stay in D1. The predicate is `publicWhere`, which composes `vietnamScopeWhere` (`province IS NOT NULL`). A later forest filter is added in `publicWhere` only.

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

## `GET /api/tinh/{slug}`

Page data for `/tinh/{slug}`. The Worker function `loadProvincePage` in `pipeline/src/province/page.ts` builds this object. Server rendering can call that function. The SPA reads this route and draws the page.

`slug` is the catalog `source_dir` with the Decision 19 prefix removed (`48_da_nang` → `da-nang`). Hoàng Sa and Trường Sa use `hoang-sa` and `truong-sa`. An unknown slug is `404` `{ "error": "not_found" }`.

The route covers all 36 `/api/provinces` features. `parent_province` is a page slug, or null. Hoàng Sa (`hoang-sa`) has `parent_province: "da-nang"`: Đặc khu Hoàng Sa is part of Vietnam and belongs to TP. Đà Nẵng. Trường Sa (`truong-sa`) has `parent_province: "khanh-hoa"`: Đặc khu Trường Sa is part of Vietnam and belongs to tỉnh Khánh Hòa. `note_vi` and `note_en` say that. `parent_label_vi` and `parent_label_en` are the link text for `/tinh/{parent_province}`. Other pages have `parent_province: null`. For those two zones, `name_en` is the full English title, the same string as `full_name_en`: `Hoang Sa Special Zone (Da Nang)` and `Truong Sa Special Zone (Khanh Hoa)`.

`disclaimer` is always `{ "vi": "Điểm nhiệt không phải đám cháy đã xác nhận", "en": "A hotspot is not a confirmed fire" }`.

`stats.days_7` and `stats.days_30` are inclusive UTC calendar windows ending on the request day. `count`, `frp_sum`, and `frp_max` match `/api/stats` for that province code. `hotspots` is the newest detections for that code inside the 7-day window, capped at 100. `front_matter` is `slug`, `title_vi`, `title_en`, `description_vi`, `description_en`, and `updated` (the store refresh time, or null). `notices` is the notices read below. An unapplied `province_notices` table yields `notices: []`.

Cached for 60 seconds: `public, max-age=60`.

## `GET /api/notices?province={slug}`

Official notices for one province slug. `{ "province_slug", "notices" }`. Each notice has `id`, `province_slug`, `title_vi`, `title_en`, `body_vi`, `body_en`, `source_url`, `source_name`, `published_at`, `created_at`. Rows are newest `published_at` first. A `source_url` that is not `http` or `https` is omitted. An unknown slug is `400` `{ "error": "invalid_province", "param": "province" }`. A known slug with no rows is `200` and `"notices": []`.

The table is `province_notices` in `pipeline/migrations/0007_province_notices.sql`. This API does not create the table.

## `GET /api/meta`

```json
{
  "service": "vn-wildfire",
  "open_meteo_enabled": false,
  "runs": [
    { "source": "FIRMS", "job": "firms", "started_at": "2026-10-18T00:00:00.000Z", "finished_at": "2026-10-18T00:05:00.000Z", "status": "ok" }
  ],
  "sources": [
    { "id": "nasa-firms", "name": "NASA FIRMS", "title": "NASA FIRMS (MODIS, VIIRS S-NPP, NOAA-20, NOAA-21)", "licence": "NASA Earthdata open data", "attribution": "We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System (FIRMS) ..." },
    { "id": "osm-provinces", "name": "Vietnam provincial boundaries", "title": "Vietnam provincial boundaries (34 units, Resolution 202/2025/QH15)", "licence": "ODbL-1.0", "attribution": "© OpenStreetMap contributors. https://www.openstreetmap.org/copyright https://opendatacommons.org/licenses/odbl/1-0/ https://firetrace.orangecloud.vn/data/provinces.geojson https://firetrace.orangecloud.vn/data/provinces_with_fires.geojson" }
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
  "province_scope": "A province is in_scope when it has at least one detection in the last 5 years."
}
```

If the read fails, the route retries once and then returns 503 `{ "error": "meta_unavailable" }` with `Cache-Control: no-store` and `Retry-After: 30`. That 503 is not cached.

`sources[].name` is the label the map prints. `attribution` repeats `sources[].attribution`. The province attribution includes the two public boundary URLs. FIRMS and the province boundary source are always present. Open-Meteo is disabled and is not a production source: its line is omitted while `open_meteo_enabled` is false, which is the deployed value. `runs` is the last 10 `pipeline_runs` rows whose `source` has no `/`, newest first, and does not include `detail` or SQL paths.

`freshness` is the data the map should use for "Cập nhật lúc …". `latest_detection_utc` is `MAX(detections.acq_datetime_utc)`, the newest fire time actually stored, not the time the row was ingested. `backfill.from` and `backfill.to` are the dates of the oldest and newest stored detections. `backfill.partial` is true when the area catch-up left windows out, and `backfill.missing` lists those windows as `{ "source", "date", "day_range" }`. A complete load has `"partial": false` and `"missing": []`. `backfill` is null when `detections` is empty and there is no coverage row. `crons` is the latest `pipeline_runs` row with status `ok` for each of `firms` and `fwi`. A skipped or failed cron is not in that list.

```json
"backfill": {
  "from": "2021-01-01",
  "to": "2026-10-18",
  "partial": true,
  "missing": [{ "source": "VIIRS_NOAA21_NRT", "date": "2026-10-16", "day_range": 3 }]
}
```

## `GET /api/spread`

No query parameters. Reads one R2 object, `weather/spread/latest.json`. It does not call NOAA, ECMWF, or D1.

The object is written by the `30 */6 * * *` cron for up to 12 grid cells that contain a detection in the last 48 hours. A fresh object with cells is `mode: "cache"`. A missing, empty, or expired object is `mode: "simulation"` and `cells: []`. The map then draws a labelled simulation instead of treating the gap as a forecast.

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
| `GET /data/provinces_with_fires.geojson` | The same geometries, with a snapshot of the non-cropland fire counts |

Both are `application/geo+json` and carry the ODbL licence and the OpenStreetMap attribution. Cuong approved publishing them. There is no approval gate. `provinces_with_fires.geojson` has `vn_wildfire.as_of` (`2025-12-31T00:00:00.000Z`, the newest acquisition date in the public country CSVs) and `vn_wildfire.counts` set to `snapshot`: those counts are that file, not a live D1 query.

`GET /data` and any other `/data/*` path is JSON `404` `{ "error": "not_found" }`. It is not the site HTML.

## Other paths

`GET /api` and any other `/api/*` path is `404` `{ "error": "not_found" }` with `content-type: application/json`. `/data` and `/data/*` are reserved for the boundary files above; a bare `/data` or a name that is not one of those files is the JSON 404, not `index.html`.

`GET /`, `GET /about`, `GET /tinh/{slug}`, and `GET /bai-viet/{slug}` are HTML from the Worker. `/robots.txt`, `/sitemap.xml`, and `/llms.txt` are plain text or XML from the Worker, not `index.html`. A page that is not one of those routes is HTML with status 404. `/assets/*` and `/licenses/*` are static files. The canonical host on those documents is `https://firetrace.orangecloud.vn`.
