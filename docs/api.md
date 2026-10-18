# HTTP API

Base URL: `https://chayrung.orangecloud.vn`. The site is public. There is no Cloudflare Access.

JSON routes are UTF-8, GET and HEAD. OPTIONS returns 204 for the same host. Tile routes return image bytes or an empty 404.

## CORS

Same-origin only. A missing `Origin` sends no `Access-Control-Allow-Origin`. A present `Origin` must have the same host as the request, and the response echoes it. Any other origin is `403` `{ "error": "cross_origin" }`. `Access-Control-Allow-Origin: *` is never sent.

## Caching

| Path | `Cache-Control` |
| --- | --- |
| `/api/fires`, `/api/stats` | `public, max-age=300` |
| `/api/meta` | `public, max-age=120` |
| `/api/provinces` | `public, max-age=3600` |
| `/tiles/sentinel/...`, `/tiles/terrain/...` when the object exists | `public, max-age=31536000, immutable` |
| those tile paths when the object is missing | `public, max-age=60` |

Successful JSON and both tile statuses are also stored in the Workers Cache API under the request URL. Error JSON uses `Cache-Control: no-store`.

## `GET /health`

`{ "ok": true, "service": "vn-wildfire" }`

## `GET /api/fires`

| Param | Required | Rule |
| --- | --- | --- |
| `from` | yes | `YYYY-MM-DD`, inclusive, years 2000–2100 |
| `to` | yes | `YYYY-MM-DD`, inclusive, `from` ≤ `to`, span ≤ 366 days |
| `bbox` | no | `minLon,minLat,maxLon,maxLat`. `min < max`. Longitude −180..180, latitude −90..90 |
| `limit` | no | integer 1..20000, default 5000 |

The window is UTC. `from` starts at `T00:00:00Z`. `to` includes that calendar day.

`400` is `{ "error", "param" }` with `error` one of `invalid_date`, `invalid_range`, `invalid_bbox`, `invalid_limit`.

`200` is only:

```json
{
  "cols": ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"],
  "rows": [[16.0, 108.0, 10.0, "n", "N", "2024-03-01T00:00:00Z", "48"]]
}
```

`frp` and `province_code` may be null. Rows are detections, ordered by time then id. `province_code` is the Decision 19 code stored by the pipeline backfill.

## `GET /api/provinces`

GeoJSON `FeatureCollection` of the 34 units in `pipeline/boundaries/vietnam_provinces_34.geojson`. No query parameters. The file is the pipeline's OpenStreetMap derivative (ODbL 1.0). Hoàng Sa is unioned into Đà Nẵng (`48`). Trường Sa is inside Khánh Hòa (`56`).

Feature properties are the pipeline properties (`code`, `name_vi`, `name_en`, `full_name_vi`, `full_name_en`, `kind`, `old_provinces`, `archipelago`, `osm_relation`) plus `in_scope`.

`in_scope` is true when that code has at least one detection on or after the UTC day five years before the request. The collection also has `attribution` (`© OpenStreetMap contributors`), `licence` (`ODbL-1.0`), `in_scope_since`, and the pipeline `vn_wildfire` metadata block.

## `GET /api/stats`

`from` and `to` follow `/api/fires`.

```json
{
  "from": "2024-01-01",
  "to": "2024-12-31",
  "total": 3,
  "unassigned": 1,
  "last_updated": "2026-10-18T03:00:00.000Z",
  "provinces": [
    { "province_code": "01", "code": "01", "name": "Hà Nội", "name_vi": "Hà Nội", "count": 0, "in_scope": false }
  ]
}
```

`provinces` always has 34 rows, sorted by code. `count` is detections in the requested window. `in_scope` uses the five-year rule, not the window. `unassigned` is a null or empty province, plus any code outside the 34. `total` is assigned plus unassigned. `last_updated` is the later of max `detections.ingested_at` and max `pipeline_runs.finished_at`, or null.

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
    { "id": "osm-provinces", "name": "Vietnam provincial boundaries", "title": "Vietnam provincial boundaries (34 units, Resolution 202/2025/QH15)", "licence": "ODbL-1.0", "attribution": "© OpenStreetMap contributors. https://www.openstreetmap.org/copyright https://opendatacommons.org/licenses/odbl/1-0/" }
  ],
  "freshness": {
    "latest_detection_utc": "2026-10-18T02:40:00Z",
    "backfill": { "from": "2021-01-01", "to": "2026-10-18" },
    "crons": [
      { "job": "firms", "finished_at": "2026-10-18T03:00:00.000Z", "status": "ok" },
      { "job": "fwi", "finished_at": "2026-10-17T18:05:00.000Z", "status": "ok" }
    ]
  },
  "attribution": ["..."],
  "province_scope": "A province is in_scope when it has at least one detection in the last 5 years."
}
```

`sources[].name` is the label the map prints. `attribution` repeats `sources[].attribution`. FIRMS and the province boundary source are always present. The Open-Meteo source is present only when `open_meteo_enabled` is true. `runs` is the latest `pipeline_runs` row per `source` and does not include `detail`.

`freshness` is the data the map should use for "Cập nhật lúc …". `latest_detection_utc` is `MAX(detections.acq_datetime_utc)`, the newest fire time actually stored, not the time the row was ingested. `backfill.from` and `backfill.to` are the dates of the oldest and newest stored detections. Both are null, and `backfill` is null, when `detections` is empty, including before the remote backfill has been loaded. `crons` is the latest `pipeline_runs` row with status `ok` for each of `firms` and `fwi`. A skipped or failed cron is not in that list. `runs` can still show that latest attempt.

## Tiles

| Request | R2 key in `vn-wildfire-assets` |
| --- | --- |
| `GET /tiles/sentinel/{z}/{x}/{y}` | `tiles/sentinel/{z}/{x}/{y}` |
| `GET /tiles/sentinel/{z}/{x}/{y}.jpg` | `tiles/sentinel/{z}/{x}/{y}.jpg` |
| `GET /tiles/terrain/{z}/{x}/{y}` | `tiles/terrain/{z}/{x}/{y}` |
| `GET /tiles/terrain/{z}/{x}/{y}.png` | `tiles/terrain/{z}/{x}/{y}.png` |

`z` is 0..22. `x` and `y` must fall inside that zoom. `.jpeg`, `.png`, and `.webp` are accepted the same way. A hit uses the object's content type when R2 stored one, otherwise jpeg for sentinel and png for terrain.

A missing object, or a path under `/tiles/` that is not one of those patterns, is an empty `404`. The body is not HTML and not the SPA shell.

## Other paths

Any other `/api/*` path is `404` `{ "error": "not_found" }`. A path that is not `/api`, `/health`, or `/tiles` is a static file from `web/dist`, or `index.html` when no file matches.
