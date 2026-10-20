# Architecture

One Cloudflare Worker, `vn-wildfire`, built from `pipeline/`. Account `4c15704ef706b9c8954cd6f9feb678d8` (Cloudspace). The canonical hostname is `https://firetrace.orangecloud.vn`. The hostname `firetrace.orangecloud.vn` is a Worker custom domain on the zone `orangecloud.vn`. The site is public: there is no Cloudflare Access application. The Worker route in `wrangler.jsonc` is left as published; this repo does not change the zone or the custom domain.

This Worker sits on the data-pipeline branch. It does not replace that pipeline's province file, FIRMS backfill, or ECMWF/ERA5 FWI path.

## Bindings

| Binding | Kind | Target |
| --- | --- | --- |
| `DB` | D1 | database `vn_wildfire`, id `347ebc72-fd60-4ae8-b782-5ba604f5d4d3` |
| `ASSETS` | R2 | bucket `vn-wildfire-assets` (already created) |
| `WEB` | Workers static assets | directory `web/dist` |

The static-assets binding is `WEB` because the R2 bucket already uses `ASSETS`. `not_found_handling` stays `single-page-application` for hashed files under `/assets/*`. `run_worker_first` is `/*`, with `!/assets/*` and `!/licenses/*` left on the asset server. That sends `/api`, `/health`, `/tiles/*`, `/data`, `/`, `/about`, `/tinh/*`, `/bai-viet/*`, `/robots.txt`, `/sitemap.xml`, and `/llms.txt` to the Worker first. The Worker writes the HTML for `/`, `/tinh/{slug}`, and `/bai-viet/{slug}`. An unknown page is HTML with status 404, not `index.html` with status 200.

`FIRMS_MAP_KEY` is a Worker secret. It is not in `wrangler.jsonc`. `OPEN_METEO_ENABLED` is `"false"`. The 18:00 UTC cron steps FWI from noon grids already in R2. It calls Open-Meteo only when that flag is true.

## Crons

| Cron | UTC | Work |
| --- | --- | --- |
| `0 */3 * * *` | every 3 hours | FIRMS area API, `DAY_RANGE=2`, for the NRT sources |
| `0 18 * * *` | 18:00 UTC | FWI from ECMWF/ERA5 noon objects. Open-Meteo only when the flag is true |
| `30 */6 * * *` | every 6 hours at :30 | NOAA GFS temperature, humidity, and wind for cells near active fires. One R2 object. |

`POST /api/admin/regroup?day=YYYY-MM-DD` regroups one UTC day plus the 36 hours before it. It is not a cron. The Worker secret `REGROUP_TOKEN` is required; an unset secret answers 404. Each call reads only that window, so an 8-day backfill does not load every detection that shares an event. Run 2026-10-13 through 2026-10-18 in order. A second call for the same day is safe. This repository does not call the route.

The spread cron uses the existing `ASSETS` R2 binding. It does not add a bucket, a KV namespace, a queue, or a secret. `GET /api/spread` reads `weather/spread/latest.json` from that bucket and does not call NOMADS. The cron itself runs one public detection read, the same `queryFires` path as the map, for the last 48 hours (limit 400) and, when the cache is stale, at most 12 NOMADS requests.

Each invocation writes one `pipeline_runs` row (`0004_pipeline_runs.sql`) when that table exists. `/api/meta` returns the last 10 rows whose source has no `/`, and `freshness`: the newest detection time, the stored detection date range (with `partial` and `missing` when the area catch-up left windows out), and the last successful FIRMS and FWI cron. The row does not contain the map key. The 2021–2025 load and the 2026 area catch-up are the manual backfill workflow, not this cron.

## Provinces and tiles

`/api/provinces` parses `pipeline/boundaries/vietnam_provinces_34.geojson` and adds `in_scope` from D1. The geometry and ODbL block are the pipeline file. The two đặc khu are served as Đặc khu Hoàng Sa (TP Đà Nẵng) / Hoang Sa Special Zone (Da Nang) and Đặc khu Trường Sa (tỉnh Khánh Hòa) / Truong Sa Special Zone (Khanh Hoa). A province is `in_scope` when it has at least one detection in the last 5 years. Each feature also gets a `slug` for `/tinh/{slug}`.

`loadProvincePage` in `pipeline/src/province/page.ts` is the province page payload. `GET /api/tinh/{slug}` returns it. The Worker renders that same payload inside the `/tinh/{slug}` HTML (114 card, 7- and 30-day stats, recent hotspots, notices), and the SPA hydrates that markup. A map shell with no server page still opens the province view on its own. Hoàng Sa is Đặc khu Hoàng Sa (TP Đà Nẵng) and links to `/tinh/da-nang`. Trường Sa is Đặc khu Trường Sa (tỉnh Khánh Hòa) and links to `/tinh/khanh-hoa`. Both sit under that parent in the home list, `sitemap.xml`, and `llms.txt`. `/sitemap.xml` lists `/`, `/about`, every `/tinh/{slug}` for those 36 pages, and each published `/bai-viet/{slug}`. `GET /api/tinh/{slug}` is cached for 60 seconds. `GET /api/notices` reads `province_notices` when that table exists and is not cached. The checklist is `GET /lam-gi` (200). `GET /lam-gi.html` redirects there.

`/tiles/sentinel/{z}/{x}/{y}` and `/tiles/terrain/{z}/{x}/{y}` (extension optional) read `tiles/sentinel/` and `tiles/terrain/` in the R2 bucket. Hits are cached for a year and marked immutable. A missing key is an empty 404 cached for 60 seconds. The Worker does not build those tiles.
