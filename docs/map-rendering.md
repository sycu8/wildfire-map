# Map rendering

[Project overview](../README.en.md) · [HTTP API](api.md) · [Data attribution](LICENSES.md)

The production frontend is [web/](../web/). It reads same-origin data, including `/api/detections`, `/api/heat`, `/api/provinces`, `/api/stats`, `/api/meta` and `/api/incidents`. The sample map runs with `?demo=1` or the Vite development server. A failed production request never triggers sample data.

## Points and terrain

Use `/api/heat?format=points` with a date range for original observation locations. The default grid response gives cell centers for aggregate rendering. Never place individual markers at those centers. The selected view also loads cases, so linked observations can be replaced with the published findings. See the [API distinctions](api.md#hotspots-cases-and-review).

The lazy-loaded Three.js scene uses a 58° pitch and a Terrarium elevation grid baked from SRTM. Thermal columns scale logarithmically and are capped at 1,200 columns. Dense views can aggregate heat. Mobile and lower-powered devices can start flat with coarser terrain. The client falls back to MapLibre if the 3D scene fails to mount and supports a static map without WebGL2. Same-origin `/tiles/terrain` can refine the mesh.

## Imagery

With no configured satellite URL, [the map configuration](../web/src/config.ts) uses NASA GIBS Blue Marble Next Generation (January 2004, native zoom 8), covering Vietnam including Hoàng Sa and Trường Sa. Close-range 3D imagery can use the Landsat WELD annual composite. Treat these as geographic context. They cannot establish when a hotspot occurred.

The [manual Sentinel mosaic workflow](../.github/workflows/sentinel-mosaic.yml) prepares tiles in R2. Once populated, `VITE_SATELLITE_TILES=/tiles/sentinel/{z}/{x}/{y}.jpg` selects the Sentinel-2 mosaic with Copernicus attribution. Match `VITE_SENTINEL_YEAR` to the mosaic. Artistic mode reuses the imagery with an off-white base and contour lines.

## News-linked detail view

The legacy route `/fire/{id}` uses a cluster ID from `/api/verified-fires/{id}`. A qualifying press match enables this view. Only the incident review process can establish a confirmed forest fire.

The detail page combines a representative observation with weather, estimated spread and nearby roads and settlements from an OpenStreetMap extract. Local 3D scenes can show terrain, imagery, vegetation, smoke and simulated spread. These are estimates. The renderer adapts to device performance and reduced-motion preferences. Use `?quality=low|mid|high` to test a tier.

## Builds

`npm run build --prefix web` produces `web/dist` with the baked elevation grid. The build does not upload terrain tiles. The Worker serves the static build and reads tile paths from R2. Earlier [engine tests](../prototypes/engine-spike/README.md) and [visual prototypes](../prototypes/look/README.md) are separate from the production build.
