# FireTrace — Vietnam wildfire map (look prototype)

Clickable draft of the command-center look for a public 3D map of wildfires in Vietnam. The figures on the map are **sample data** (`Dữ liệu mẫu / Sample data`). This is not an official warning and it does not deploy anywhere.

The data pipeline (NASA FIRMS, Canadian FWI, Sentinel-2 lookups, D1 migrations, R2 exports) lives in [`pipeline/`](../../pipeline/README.md). Its licence table is [`docs/LICENSES.md`](../../docs/LICENSES.md). This look prototype does not read that pipeline yet. It is not the production site in `web/` and it is not deployed.

## Run

From this directory:

```bash
npm install
npm test
npm run dev
```

Open the URL Vite prints (default `http://localhost:5173`).

Useful query params: `lang=en`, `mode=artistic`, `flat=1`, `incident=sample-kon-plong`, `t=0.55`, `panel=detail`, `tab=about`.

## What you can click

- **Vệ tinh / Satellite** and **Nghệ thuật 3D / Artistic 3D**
- **Làm phẳng 2D / Flatten to 2D** (pitch eases to overhead and the base becomes a light hillshade)
- Incident list or a map pill: eased fly-to, then a playhead that drives the scar, the path, the front, and three charts together
- **VI / EN**
- Timeline play, speed, drag, and the event chips
- **Dự báo** and **Giới thiệu** for the forecast stub and the source licences

## Engine

MapLibre GL draws terrain, imagery, contours, the burn scar, chevrons, and the crisp strokes. deck.gl draws an extra glow on the spread path and hotspots. The UI only talks to `WildfireMapAdapter` (`src/map/adapter.ts`). `createMapAdapter()` in `src/map/maplibre-deck-adapter.ts` is the seam a Cesium (or other) implementation would replace.

MapLibre + deck.gl was chosen for this draft because Terrarium elevation works with no key and deck.gl already has the glow layers. Cesium's globe is stronger, but a keyless quantized-mesh terrain is not sitting on a public URL, so it would not have produced this look as quickly. The parallel engine spike can still replace the adapter.

## Tiles and terrain (no API keys)

| Use | Source | Licence |
|---|---|---|
| Satellite imagery | NASA GIBS Blue Marble Next Generation, January 2004 | Open data via GIBS. Show the GIBS acknowledgement. |
| 3D terrain and hillshade | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), Terrarium PNG, no key | Vietnam coverage in this view is mostly SRTM (public domain, USGS/NASA), with GMTED2010 and ETOPO1 in the mosaic. Attribute as required by [Tilezen](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). |
| Contours | Traced locally from those same tiles (`npm run terrain`) | Same as the DEM. |

The satellite layer is NASA GIBS Blue Marble. Do not switch it to a non-commercial mosaic.

## Sample vs unwired

Working in this draft: shell, VI/EN, both map modes, flatten, fly-to, burn scar, chevron paths, fire front, contour lines, timeline with area / spread rate / elevation charts locked to the playhead, Hoàng Sa and Trường Sa labels.

Not wired into this UI, and labelled as such on screen: FIRMS detections, real burn perimeters (dNBR / MCD64A1), Sentinel-2 before/after chips, weather observations, news links, the FWI grid, and an official boundary layer. The pipeline directory has the data side of several of those. Drones, aircraft, and crews are omitted on purpose.
