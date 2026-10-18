# wildfire-map

Vietnam wildfire 3D map. The public site is `chayrung.orangecloud.vn`. There is no login and no Cloudflare Access.

The data pipeline (NASA FIRMS, Canadian FWI from ECMWF and ERA5, Sentinel-2 lookups, province boundaries, D1 migrations) lives in [`pipeline/`](pipeline/README.md). Licences: [`docs/LICENSES.md`](docs/LICENSES.md). The HTTP API and map tiles: [`docs/api.md`](docs/api.md).

`./build.sh` builds `web/` and runs `wrangler deploy`. It does not apply migrations or set secrets. Pull requests must not deploy.
