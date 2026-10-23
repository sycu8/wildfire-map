# wildfire-map

Vietnam wildfire 3D map. Live site: [https://firetrace.orangecloud.vn](https://firetrace.orangecloud.vn) (`firetrace.orangecloud.vn`). There is no login and no Cloudflare Access. The hub is [https://orangecloud.vn](https://orangecloud.vn).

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

Satellite mode drapes NASA GIBS Blue Marble Next Generation (January 2004, native zoom 8), including Hoàng Sa and Trường Sa. The credit is the GIBS acknowledgement. Sharper public GIBS layers were checked and not used: daily VIIRS and MODIS true colour are cloudier over Vietnam, and Landsat WELD is sharper on land but returns black tiles over Hoàng Sa and Trường Sa. Blue Marble stays the basemap and the fallback. After the manual mosaic workflow has filled R2, set `VITE_SATELLITE_TILES=/tiles/sentinel/{z}/{x}/{y}.jpg` so satellite mode uses the Sentinel-2 mosaic and the Copernicus notice. Artistic mode keeps that same cleared imagery and draws it on an off-white ground with contour lines. Commercial-use notes are in [`docs/LICENSES.md`](docs/LICENSES.md).

The 3D view is a lazy-loaded three.js scene, pitched at 58°. A Terrarium elevation grid baked from SRTM covers Vietnam, including Hoàng Sa and Trường Sa. Columns use a log scale of heat, stay within 30 km, and stop at 1,200 columns, the same cap and notice as the MapLibre view. Past that cap, or when the land is flat or the style is artistic, both views aggregate the heat. Phones and weak GPUs start flat and draw a coarser mesh. Without WebGL2 the page draws a static map. If WebGL2 is present but the three.js scene fails to mount, the page uses the MapLibre adapter. Same-origin `/tiles/terrain` can refine the mesh. The page does not request AWS elevation tiles at runtime.

Each news-verified forest fire has a deep-dive page at `/fire/{id}`, linked from the fire card as “Xem chi tiết” / “See details”. It shows the origin point, NOAA GFS wind, humidity, and temperature, a severity estimate, the projected 24-hour spread, and nearby communes, settlements, and roads from a bundled OpenStreetMap extract, all labelled as estimates. The page also has a lazy local 3D scene of the 10–20 km around the fire: Copernicus DEM relief, GIBS Landsat imagery, and trees placed by ESA WorldCover class, with an animated front, smoke, and a burn scar. The scene picks a GPU tier, lowers quality when frames are slow, and respects reduced motion. `?quality=low|mid|high` forces a tier. The API is described under `/api/verified-fires/{id}` in [`docs/api.md`](docs/api.md).

The Worker is expected to serve `web/dist` plus `/tiles/sentinel/*` and `/tiles/terrain/*` from R2 bucket `vn-wildfire-assets`. This repository does not upload those tiles or change Cloudflare config. The mosaic job is [`.github/workflows/sentinel-mosaic.yml`](.github/workflows/sentinel-mosaic.yml), manual dispatch on `main`.

```bash
cd web
npm ci
npm run dev
```

`npm run build` writes `web/dist`, including the baked elevation grid in `web/public/dem`. It does not fetch or upload Copernicus terrain tiles.

Earlier prototypes stay in the repo and are not what `./build.sh` or the deploy workflow publish:

- [`prototypes/engine-spike/`](prototypes/engine-spike/README.md) — CesiumJS and MapLibre GL + deck.gl comparison
- [`prototypes/look/`](prototypes/look/README.md) — FireTrace command-center look draft
