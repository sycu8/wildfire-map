# HTTP API

Base URL: `https://firetrace.orangecloud.vn`. The site is public. There is no Cloudflare Access.

JSON routes are UTF-8, GET and HEAD. OPTIONS returns 204 for the same host. Tile routes return image bytes or an empty 404.

## CORS

Same-origin only. A missing `Origin` sends no `Access-Control-Allow-Origin`. A present `Origin` must have the same host as the request, and the response echoes it. Any other origin is `403` `{ "error": "cross_origin" }`. `Access-Control-Allow-Origin: *` is never sent.

## Caching

| Path | `Cache-Control` |
| --- | --- |
| `/api/detections`, `/api/fires`, `/api/heat`, `/api/stats` | `public, max-age=300` |
| `/api/fwi` when a grid is stored | `public, max-age=600` |
| `/api/fwi` when no grid is stored | `503`, `no-store` |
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

GeoJSON `FeatureCollection` of the 34 provincial units plus two archipelago features, from `pipeline/boundaries/vietnam_provinces_34.geojson`. No query parameters. The file is the pipeline's OpenStreetMap derivative (ODbL 1.0). Coastal units are clipped to land, then each province's own offshore islands are added back, so territorial sea is not inside a province. Hoàng Sa and Trường Sa are not merged into Đà Nẵng or Khánh Hòa.

Archipelago features:

| `id` / `code` | `name_vi` | `parent_id` |
| --- | --- | --- |
| `hoang-sa` | Hoàng Sa | `48` (Đà Nẵng) |
| `truong-sa` | Trường Sa | `56` (Khánh Hòa) |

Their `kind` is `archipelago`. Geometry is the OpenStreetMap island and reef polygons. A provincial feature has `parent_id` null and `id` equal to its Decision 19 `code`.

Other feature properties are `name_en`, `full_name_vi`, `full_name_en`, `kind`, `old_provinces`, `archipelago`, `osm_relation` (provinces only), plus `in_scope`.

`in_scope` is true when that `code` has at least one detection on or after the UTC day five years before the request. The collection also has `attribution` (`© OpenStreetMap contributors`), `licence` (`ODbL-1.0`), `in_scope_since`, and the pipeline `vn_wildfire` metadata block.

The same geometries, without `in_scope`, are the public files below.

## `GET /api/stats`

`from` and `to` follow `/api/detections`.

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
      "name": "Hoàng Sa",
      "name_vi": "Hoàng Sa",
      "name_en": "Hoàng Sa",
      "parent_id": "48",
      "count": 1,
      "frp_sum": 3,
      "frp_max": 3,
      "in_scope": false
    }
  ]
}
```

`provinces` always has 36 rows: each of the 34 units, with `hoang-sa` immediately after `48` and `truong-sa` immediately after `56`. `count` is detections in the requested window. `frp_sum` is the sum of non-null FRP. `frp_max` is the maximum, or null when the count is 0 or every FRP is null. `in_scope` uses the five-year rule, not the window. `unassigned` is a null or empty province, plus any code outside those 36. `total` is assigned plus unassigned. `total_frp` is the sum of every matched detection's FRP, including unassigned. `last_updated` is the later of max `detections.ingested_at` and max `pipeline_runs.finished_at`, or null.

## `GET /api/meta`

```json
{
  "service": "vn-wildfire",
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

`sources[].name` is the label the map prints. `attribution` repeats `sources[].attribution`. The province attribution includes the two public boundary URLs. FIRMS and the province boundary source are always present. `runs` is the last 10 `pipeline_runs` rows whose `source` has no `/`, newest first, and does not include `detail` or SQL paths.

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
