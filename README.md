# wildfire-map

Vietnam wildfire 3D map. The public site is `chayrung.orangecloud.vn`. There is no login and no Cloudflare Access.

The data pipeline (NASA FIRMS, Canadian FWI from ECMWF and ERA5, Sentinel-2 lookups, province boundaries, D1 migrations) lives in [`pipeline/`](pipeline/README.md). Licences: [`docs/LICENSES.md`](docs/LICENSES.md). The HTTP API and map tiles: [`docs/api.md`](docs/api.md).

`./build.sh` builds `web/` and runs `wrangler deploy`. It does not apply migrations or set secrets. Pull requests must not deploy.

Bilingual (Vietnamese / English) map of satellite heat detections for Vietnam.

The production frontend is in [`web/`](web/). It reads same-origin data:

- `GET /api/fires?from=&to=&bbox=&limit=`
- `GET /api/provinces`
- `GET /api/stats?from=&to=`
- `GET /api/meta`

Sample data is shown only with `?demo=1`, or while running the Vite dev server. A production build never substitutes sample data when those endpoints fail.

Satellite imagery is Copernicus Sentinel-2-derived tiles. Set `VITE_SATELLITE_TILES` to the tile template. The default is `/tiles/sentinel/{z}/{x}/{y}.jpg`. Artistic mode uses OpenFreeMap vector tiles. Commercial-use notes are in [`docs/LICENSES.md`](docs/LICENSES.md).

```bash
cd web
npm ci
npm run dev
```

`npm run build` writes `web/dist`.
