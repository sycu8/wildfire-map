# Engine spike — Vietnam wildfire map

Date: 18 October 2026. One-day comparison of two static prototypes on the same data, the same imagery, and the same terrain. This is not an official warning service.

**Recommendation: MapLibre GL 5.24.0 + deck.gl 9.4.0 for the public site.**

CesiumJS 1.146.0 draws a more cinematic globe, and it is a reasonable fallback if a later milestone needs a true globe camera. It is the worse default for a public page: the first load is several times heavier, the first frame is slower, and the 2D mode does not match the FireTrace flatten (a beige hillshade). Frame rate on the machine used here does not separate the two engines.

## What each prototype shows

Both pages are the same beige command-center shell (VI by default, EN toggle, disclaimer, layer toggles, a timeline, and three charts: hotspot count, FRP, and elevation along the path).

| Piece | CesiumJS | MapLibre GL + deck.gl |
| --- | --- | --- |
| Vietnam, pitched | Globe, vertical exaggeration 1.4, pitch about 58° | Terrain exaggeration 1.45, pitch 58° |
| Satellite | EOX Sentinel-2 cloudless 2025 | Same tiles |
| Terrain | Self-hosted Terrarium, zoom 0–8, overzoomed above that | Same tiles, `raster-dem` encoding `terrarium` |
| Fire points | 958 real VIIRS, padded with labelled synthetic points | Same |
| Burn scar | One translucent polygon, classified on terrain | `PolygonLayer`, same ring |
| Progression | Glow polyline, time-filtered | Two `TripsLayer`s (wide glow + core) plus a path |
| Fly-to | ~4.2 s ease toward the north-central cluster | Same duration and target |
| 2D | Near-nadir camera, exaggeration 0, satellite stays on | Satellite hidden, hillshade on, exaggeration 0, beige ground |

The scar is an expanded hull around the densest 7-day cluster (194 detections, center 105.42734° E, 19.14022° N, Bắc Trung Bộ). It is an illustration. It is not a dNBR burn area. The path is 18 time-ordered detections from that cluster.

Count control: real only, 5,000, or 50,000. The default is 5,000 (958 real + 4,042 synthetic). Synthetic points use a fixed mulberry32 seed, `source: "synthetic"`, and are drawn smaller and dimmer than VIIRS.

## Measurements

Method: headless Chrome 154.0.8037.92, SwiftShader, no GPU, DevTools protocol, production build served by `vite preview`. First render is `performance.now()` when the map reports idle and the points are added. FPS is a 3-second `requestAnimationFrame` sample while the camera yaws, with every point visible (`?bench=1`). Desktop is 1440×900 at 1×. Mobile is 390×844 at 2×. **These are not mid-laptop GPU numbers.** No discrete GPU was available in this environment. Use them to compare the two engines, not as the frame rate a laptop will ship.

Bundle size is the gzip of every JS and CSS file reachable from the HTML entry (Vite manifest), plus `Cesium.js` for the Cesium page. The `files` list in `public/data/bench.json` is truncated to the eight largest files; the byte totals are not.

| | CesiumJS | MapLibre + deck.gl |
| --- | ---: | ---: |
| JS + CSS gzip | 1,759 KB | 525 KB |
| JS + CSS raw | 6,127 KB | 1,991 KB |
| Extra static (Cesium workers, assets, third party) | 13.1 MB | — |
| First render, 5k, desktop | 8,068 ms | 4,730 ms |
| First render, 50k, desktop | 8,121 ms | 7,087 ms |
| FPS, 5k (median frame) | 2.0 fps (483 ms) | 3.3 fps (483 ms) |
| FPS, 50k (median frame) | 1.7 fps (533 ms) | 1.6 fps (883 ms) |
| First render, 5k, mobile viewport | 4,266 ms | 3,457 ms |
| FPS, 5k, mobile viewport | 2.8 fps (333 ms) | 2.8 fps (300 ms) |
| JS heap at 5k | 53 MB | 35 MB |
| JS heap at 50k | 80 MB | 53 MB |

Median frame time at 5k is the same. MapLibre's higher average FPS is a few fast frames, not a smoother typical frame. At 50k both engines are fill-rate bound on SwiftShader: ten times the points does not pick a winner. A laptop GPU should be much faster for both; the spike does not claim a number for that machine.

During the bench, both pages reported an empty error list and no requests whose URL contained `cesium.com`, `arcgis.com`, or `ion.cesium`.

`dist/` is about 39 MB. Terrain is 23.1 MB (236 PNGs). Cesium's copied static folder is 13.1 MB. Workers static assets allow 20,000 files on the free plan and 100,000 on paid, and 25 MiB per file ([limits](https://developers.cloudflare.com/workers/platform/limits/)). This build fits. Do not add a national zoom-0–12 terrain pyramid to the same deploy without moving it to R2 or PMTiles.

## Mobile

The shell collapses the side panel into a bottom sheet under 860 px and hides the engine switcher. Both prototypes render the country, the scar, and the path at 390×844. Neither is interactive at ~3 fps under SwiftShader. On a phone the practical gap is the download: ~525 KB gzip versus ~1.8 MB gzip plus Cesium's workers and assets, on top of the shared terrain and satellite tiles. MapLibre is the one that can reach a first satellite frame on a slow connection without hauling a globe runtime.

## Licences

Nothing in the prototypes uses an API key. Each source below is what a public page is actually loading.

### Imagery — EOX Sentinel-2 cloudless 2025 (in use, not commercially cleared)

Tiles: `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg`

The WMTS abstract says **CC BY-NC-SA 4.0**. Required credit, shown on both maps: “Sentinel-2 cloudless 2025 by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2025)”. Commercial use is pointed at <https://cloudless.eox.at>.

That NC-SA term is not acceptable for a commercial `orangecloud.vn` product. The spike shows the mosaic so the engines can be compared. Production should self-host Sentinel-2 (Copernicus, commercial use allowed with the usual attribution) or NASA GIBS, or buy a commercial licence from EOX. Do not keep hotlinking this endpoint on the public site.

### Imagery — Esri World Imagery (rejected)

Not used. The Esri Master License Agreement, and the Living Atlas FAQ dated 21 April 2025, limit Esri-owned ArcGIS Online items to use with Esri software or an ArcGIS Online subscription. They also forbid systematically harvesting or redistributing basemap tiles, and they require contacting Esri before commercial use of Living Atlas content. A keyless public website fails those terms, so the spike does not request those tiles.

### Terrain — AWS Terrain Tiles, Terrarium encoding (self-hosted)

The public bucket `elevation-tiles-prod` still serves Terrarium PNGs (objects last modified in 2017, fetched again on 18 October 2026). A browser cannot use them directly: responses have no `Access-Control-Allow-Origin`, so WebGL and `raster-dem` reads are blocked. `scripts/fetch-terrain.mjs` copies zoom 0–8 for west 101.5, south 6.0, east 117.8, north 23.6 (mainland plus Hoàng Sa and Trường Sa). 236 tiles, about 23 MB, gitignored under `public/terrain/`. `npm run build` fetches them (`prebuild`). Height is `R * 256 + G + B / 256 − 32768`. Row 0 is north.

In this bounding box the land heights are SRTM and GMTED2010, courtesy of the U.S. Geological Survey (public domain; credit requested), and the ocean cells include ETOPO1 from NOAA. The wider Terrarium set is a Tilezen/joerd composite; keep that attribution when the tiles are shown:

> Terrain: AWS Terrain Tiles (Terrarium), self-hosted. Vietnam heights are SRTM and GMTED2010 courtesy of the U.S. Geological Survey, with ETOPO1 bathymetry from NOAA.

Zoom 8 is a coarse DEM. Cesium overzooms by sampling the parent tile. MapLibre does the same with `maxzoom: 8`. Production should move this to PMTiles or a quantized-mesh tileset on R2 so the bucket CORS problem and the 23 MB copy both go away.

### Fires — NASA FIRMS VIIRS, no key

Public 7-day Southeast Asia CSVs, downloaded 18 October 2026, no `MAP_KEY`:

- Suomi NPP: `SUOMI_VIIRS_C2_SouthEast_Asia_7d.csv`
- NOAA-20: `J1_VIIRS_C2_SouthEast_Asia_7d.csv`
- NOAA-21: `J2_VIIRS_C2_SouthEast_Asia_7d.csv`

Window in the snapshot: 11–18 October 2026. After a mainland mask, **958 real detections**. Credit NASA FIRMS (VNP14IMGT / VJ114IMGT / VJ214IMGT). The 7-day files are a near-real-time feed, not an archive. `scripts/prepare-data.mjs` can refresh `public/data/firms-vietnam.json`.

Synthetic points exist only to reach 5k and 50k. They are labelled in the data and in the UI.

### Coastline mask — geoBoundaries

`geoBoundaries` gbOpen VNM ADM0 simplified, **CC BY 4.0**. It does **not** include Hoàng Sa or Trường Sa. The camera frame does. The fire mask does not use a sea box, because VIIRS also detects boats in the East Sea. This spike does not draw an official maritime boundary. That data set is a decision for Cuong before launch.

### Code

Cesium is Apache-2.0. MapLibre GL is BSD-3-Clause. deck.gl is MIT. Be Vietnam Pro is loaded from Google Fonts for the spike; self-host it before a production deploy so the UI does not depend on that request.

No Cesium ion token is set. The viewer is created with an explicit imagery layer and an explicit terrain provider, and the default access token is cleared to an empty string before the viewer starts. Do not turn the default imagery or terrain helpers back on; those call ion.

## Why MapLibre, and why the pin

1. **Payload.** 525 KB gzip against 1,759 KB gzip, and Cesium still copies 13.1 MB of static runtime beside that script. On Workers static assets the HTML is small either way; the thing a phone downloads first is not.
2. **First frame.** 4.7 s versus 8.1 s at 5k on the same headless browser. Mobile viewport: 3.5 s versus 4.3 s.
3. **Memory.** About 35 MB of JS heap versus 53 MB at 5k.
4. **The reference look.** The FireTrace flatten is a styled 2D map, not a globe photographed from above. MapLibre hides the satellite, shows a hillshade, and drops the exaggeration. Cesium keeps the satellite and tips the camera to nadir.
5. **The progression layer.** deck.gl `TripsLayer` is already a time-filtered glowing trail, which is the piece the timeline has to drive. Cesium's glow polyline works, and it is more code to keep in sync.
6. **FPS is not the reason.** Under SwiftShader the median frame at 5k is ~480 ms for both. At 50k both are about 2 fps. Picking Cesium for “the 3D engine” does not buy frame rate on this evidence.

MapLibre is pinned to **5.24.0** with no caret. MapLibre 6 removed the default export and the public `map.transform` object. deck.gl 9.4 reads `map.transform.elevation` while terrain is on, throws, and stops the render loop (a black canvas that still reports ready). Stay on 5.x until a deck.gl release supports MapLibre 6, then re-test terrain before upgrading.

Cesium remains in the repo as the other prototype. Revisit it if a later version needs a globe that MapLibre's Mercator terrain cannot fake (a full-Earth context shot, for example). Do not load both engines on one page.

## Effort still between this spike and the reference

Already shared, so it does not depend on the engine: bilingual shell, disclaimer, beige panels, timeline playhead, three synced charts, fly-to, 2D/3D toggle, real-versus-synthetic styling.

Still to build for the FireTrace screen, mostly UI on top of MapLibre:

- Chevron or pill markers along the progression, not only a glowing stroke
- A before/after Sentinel slider
- Contours, and a tighter incident dossier than one hull
- Chart crosshair styling matched to the reference
- Self-hosted font, self-hosted commercial-ok imagery, and a real DEM (PMTiles or quantized mesh)

Out of scope for this spike, and called out in the product spec rather than the engine choice: FWI, the forecast model, accounts, and any drone layer. The spec also forbids exact military or border-installation locations; this sample does not add any.

## Deploy later — do not run this now

`wrangler.jsonc` is an assets-only Worker: `assets.directory` is `./dist`, observability logs and traces are on, and there is no Worker script, route, binding, or secret. This prototype lives in `prototypes/engine-spike/` and is not the production Worker. Production CI and deploy run from `pipeline/` and `web/`. They do not deploy `firetrace-engine-spike`. The prototype build needs network access to fetch terrain.

When Cuong has approved DNS and the Cloudflare config:

```bash
npm run build
npx wrangler deploy
```

That publishes the Worker name `firetrace-engine-spike` (`chayrung-engine-spike`) to the account's `workers.dev` subdomain. It does not attach `firetrace.orangecloud.vn`.

## Before any deploy, Cuong approves

- DNS and Cloudflare account configuration for the public hostname
- Replacing the EOX NC-SA mosaic (or a written commercial licence from EOX)
- The boundary source for Hoàng Sa and Trường Sa
- Whether a `workers.dev` preview of this spike is allowed to be published at all
