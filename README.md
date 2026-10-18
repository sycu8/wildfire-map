# wildfire-map

Vietnam wildfire 3D map. The public site is [https://firetrace.orangecloud.vn](https://firetrace.orangecloud.vn). There is no login and no Cloudflare Access.

The data pipeline (NASA FIRMS, Canadian FWI from ECMWF and ERA5, Sentinel-2 lookups, province boundaries, D1 migrations) lives in [`pipeline/`](pipeline/README.md). Licences: [`docs/LICENSES.md`](docs/LICENSES.md). The HTTP API and map tiles: [`docs/api.md`](docs/api.md).

`./build.sh` builds `web/` and runs `wrangler deploy`. It does not apply migrations or set secrets. Pull requests must not deploy.

Bilingual (Vietnamese / English) map of satellite heat detections for Vietnam.

The production frontend is in [`web/`](web/). It reads same-origin data:

- `GET /api/detections?from=&to=&bbox=&limit=` (`from` and `to` are `YYYY-MM-DD`; the client asks for 5,000 rows)
- `GET /api/heat?cell=0.25`
- `GET /api/provinces`
- `GET /api/stats?from=&to=`
- `GET /api/meta`

Sample detections are shown only with `?demo=1`, or while running the Vite dev server. A production build never substitutes sample data when those endpoints fail.

Satellite mode uses NASA GIBS Blue Marble Next Generation (January 2004, native zoom 8), including Hoàng Sa and Trường Sa. The credit is the GIBS acknowledgement. After the manual mosaic workflow has filled R2, set `VITE_SATELLITE_TILES=/tiles/sentinel/{z}/{x}/{y}.jpg` so satellite mode uses the Sentinel-2 mosaic and the Copernicus notice. Artistic mode uses OpenFreeMap. Commercial-use notes are in [`docs/LICENSES.md`](docs/LICENSES.md).

3D relief is off in production. Synthetic elevation is built only by `npm run dev`. A later real DEM can be selected with `VITE_TERRAIN_TILES`.

The Worker is expected to serve `web/dist` plus `/tiles/sentinel/*` and `/tiles/terrain/*` from R2 bucket `vn-wildfire-assets`. This repository does not upload those tiles or change Cloudflare config. The mosaic job is [`.github/workflows/sentinel-mosaic.yml`](.github/workflows/sentinel-mosaic.yml), manual dispatch on `main`.

```bash
cd web
npm ci
npm run dev
```

`npm run build` writes `web/dist` and does not include elevation tiles.

Earlier prototypes stay in the repo and are not what `./build.sh` or the deploy workflow publish:

- [`prototypes/engine-spike/`](prototypes/engine-spike/README.md) — CesiumJS and MapLibre GL + deck.gl comparison
- [`prototypes/look/`](prototypes/look/README.md) — FireTrace command-center look draft
