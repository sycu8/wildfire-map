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
| `0 */3 * * *` | every 3 hours | FIRMS area API, `DAY_RANGE=1`, for the NRT sources |
| `0 18 * * *` | 18:00 UTC | FWI from ECMWF/ERA5 noon objects. Open-Meteo only when the flag is true |

Each invocation writes one `pipeline_runs` row (`0004_pipeline_runs.sql`) when that table exists. `/api/meta` returns the last 10 rows whose source has no `/`, and `freshness`: the newest detection time, the stored detection date range (with `partial` and `missing` when the area catch-up left windows out), and the last successful FIRMS and FWI cron. The row does not contain the map key. The 2021–2025 load and the 2026 area catch-up are the manual backfill workflow, not this cron.

## Provinces and tiles

`/api/provinces` parses `pipeline/boundaries/vietnam_provinces_34.geojson` and adds `in_scope` from D1. The geometry, names, and ODbL block are the pipeline file. A province is `in_scope` when it has at least one detection in the last 5 years. Each feature also gets a `slug` for `/tinh/{slug}`.

`loadProvincePage` in `pipeline/src/province/page.ts` is the province page payload. `GET /api/tinh/{slug}` returns it, and a server render can call the function. The SPA still draws the page when the document is the map shell. The Worker HTML for `/tinh/{slug}` stays in place. Hoàng Sa links to `/tinh/da-nang` and Trường Sa links to `/tinh/khanh-hoa`. `/sitemap.xml` lists `/`, `/about`, every `/tinh/{slug}` for those 36 pages, and each published `/bai-viet/{slug}`. `GET /api/notices` reads `province_notices` when that table exists.

`/tiles/sentinel/{z}/{x}/{y}` and `/tiles/terrain/{z}/{x}/{y}` (extension optional) read `tiles/sentinel/` and `tiles/terrain/` in the R2 bucket. Hits are cached for a year and marked immutable. A missing key is an empty 404 cached for 60 seconds. The Worker does not build those tiles.
