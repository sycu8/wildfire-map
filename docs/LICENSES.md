## Data pipeline

Commercial use is allowed for every source below, with the conditions in the table. Open-Meteo is disabled and is not a production source. `OPEN_METEO_ENABLED` stays false, and the site does not show an Open-Meteo credit.

GADM is not used. geoBoundaries gbOpen Vietnam ADM1 is the 2008 64-unit layer (`https://www.geoboundaries.org/api/current/gbOpen/VNM/ADM1/`), so it is not the July 2025 province layer either.

| Source | What we use it for | Licence | Commercial use | Attribution required | URL |
| --- | --- | --- | --- | --- | --- |
| NASA FIRMS (MODIS, VIIRS S-NPP, VIIRS NOAA-20, VIIRS NOAA-21) | Active-fire detections, 2021–present | NASA Earthdata: CC0 for NASA-led mission data unless a product is marked otherwise. Do not imply NASA endorsement. | Yes | Yes, when the data is shown or passed on | https://www.earthdata.nasa.gov/data/tools/firms and https://www.earthdata.nasa.gov/engage/open-data-services-software-policies/data-use-guidance |
| ECMWF open data, IFS | 7-day forecast noon inputs (2 m temperature, 2 m dewpoint, 10 m wind, total precipitation) at 0.25° | CC BY 4.0, plus the ECMWF open-data terms | Yes, with attribution | Yes | https://www.ecmwf.int/en/forecasts/datasets/open-data |
| ECMWF open data, AIFS | Same forecast inputs when the IFS run is not the one decoded | CC BY 4.0 (the AIFS page writes this “CC-4.0-BY”) | Yes, with attribution | Yes | https://www.ecmwf.int/en/forecasts/dataset/aifs-machine-learning-data |
| ERA5 single levels | Historical noon inputs for FWI | CC BY 4.0 (Copernicus Climate Data Store). Cite Hersbach et al. (2023), DOI 10.24381/cds.adbb2d47 | Yes, with attribution and the dataset citation. A free CDS account key is an access control, not a non-commercial clause | Yes | https://cds.climate.copernicus.eu/datasets/reanalysis-era5-single-levels and https://doi.org/10.24381/cds.adbb2d47 |
| Open-Meteo hosted API | Disabled. Not a production source. `OPEN_METEO_ENABLED` stays false and this deployment does not call it | Not used | No | No | — |
| ESA WorldCover 2021 v200 | Land-cover class, forest fraction, cropland flag | CC BY 4.0 | Yes, with attribution | Yes | https://esa-worldcover.org/en/data-access |
| Copernicus DEM GLO-30 | Documented terrain tiles. Not downloaded by this pipeline | Free and open Copernicus WorldDEM-30 licence (not CC BY). GLO-10 is a different, restricted licence and is not used | Yes, free of charge, if the source notice, the modified-data notice, and the no-liability sentence are kept | Yes | https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM and https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf |
| Sentinel-2 L2A | Per-event STAC scene lookup. Mosaic tiles are documented and not downloaded | Copernicus Sentinel data legal notice: free, full, and open | Yes, with the Sentinel attribution. Lawful use only | Yes | https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice |
| Element84 Earth Search | STAC search API for Sentinel-2 on AWS. The API is an index, not the imagery licence | Earth Search README: free to use, no service guarantee. Imagery remains Copernicus Sentinel | Yes for the lookup. The pixels, if later stored, stay under the Sentinel notice | The Sentinel line, when a scene is shown | https://github.com/Element84/earth-search/blob/main/README.md |
| OpenStreetMap | 34 province polygons, with territorial sea removed and offshore islands kept, plus Hoàng Sa (`hoang-sa`, parent Đà Nẵng) and Trường Sa (`truong-sa`, parent Khánh Hòa) as their own features | ODbL 1.0 | Yes, with attribution and share-alike on the derived database | Yes | https://www.openstreetmap.org/copyright and https://opendatacommons.org/licenses/odbl/1-0/ |
| Natural Earth 1:10m land (`ne_10m_land` 5.1.1) and minor islands (`ne_10m_minor_islands` 4.1.0) | Land mask for the province clip, and the small-island outlines added back after that clip. Cồn Cỏ is the OSM coastline, not this file. Version, URL, and SHA-256 of each zip are in `pipeline/boundaries/natural-earth.json` | Public domain | Yes | No separate line. The province file's attribution stays OpenStreetMap | https://naciscdn.org/naturalearth/10m/physical/ne_10m_land.zip and https://naciscdn.org/naturalearth/10m/physical/ne_10m_minor_islands.zip |
| Canadian Forest Fire Weather Index | Equations only (Van Wagner & Pickett 1985; Van Wagner 1987; day length from Lawson & Armitage 2008). No report text is copied | Published Forestry Canada method | Yes | Cite the reports in documentation. No data attribution line | https://cfs.nrcan.gc.ca/publications?id=19927 |

### ODbL share-alike for the province file

`pipeline/boundaries/vietnam_provinces_34.geojson` and the filtered `provinces_with_fires.geojson` are Derivative Databases of OpenStreetMap under the Open Database License 1.0. This GitHub repository is private, so keeping the files here is not a public offer. Cuong approved publishing both files on the site. They are served at:

- https://firetrace.orangecloud.vn/data/provinces.geojson
- https://firetrace.orangecloud.vn/data/provinces_with_fires.geojson

Those URLs are the ODbL §4.6 offer of the Derivative Database, free of charge, in machine-readable form. Each file carries an ODbL licence and attribution block. Share-alike does not pull the Worker, the FIRMS tables, the FWI grids, or the WorldCover samples into ODbL, as long as those stay separate databases. A rendered map is a Produced Work and can use another licence; the boundary files stay under ODbL and remain available at the URLs above. The build script (`pipeline/scripts/build-provinces.ts`) is the method that produced them.

### Attribution strings the UI must show

Show each line for data that is actually on screen. Open-Meteo is disabled and is not a production source, so do not show an Open-Meteo line.

- NASA FIRMS: `We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System (FIRMS) (https://earthdata.nasa.gov/firms), part of NASA's Land, Atmosphere Near real-time Capability for Earth observations (LANCE) (https://earthdata.nasa.gov/lance) and NASA's Earth Science Data and Information System (ESDIS).`
- ECMWF IFS forecast grids: `ECMWF IFS forecast, © European Centre for Medium-Range Weather Forecasts (ECMWF), accessed from ECMWF open data (https://data.ecmwf.int/). Licensed under CC BY 4.0.`
- ECMWF AIFS forecast grids: `ECMWF AIFS forecast, © European Centre for Medium-Range Weather Forecasts (ECMWF), accessed from ECMWF open data (https://data.ecmwf.int/). Licensed under CC BY 4.0.`
- ERA5 history grids: `Hersbach, H., Bell, B., Berrisford, P., Biavati, G., Horányi, A., Muñoz Sabater, J., Nicolas, J., Peubey, C., Radu, R., Rozum, I., Schepers, D., Simmons, A., Soci, C., Dee, D., Thépaut, J-N. (2023): ERA5 hourly data on single levels from 1940 to present. Copernicus Climate Change Service (C3S) Climate Data Store (CDS). DOI: 10.24381/cds.adbb2d47 (https://doi.org/10.24381/cds.adbb2d47). ECMWF Reanalysis data (ERA5), © European Centre for Medium-Range Weather Forecasts (ECMWF), retrieved via the Copernicus Climate Data Store. Licensed under CC BY 4.0. Contains modified Copernicus Climate Change Service information 2023. Neither the European Commission nor ECMWF is responsible for any use that may be made of the Copernicus information or data it contains.`
- ESA WorldCover: `© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium`
- Sentinel-2 scene or mosaic: `Contains modified Copernicus Sentinel data [year]`
- Copernicus DEM GLO-30, when terrain tiles are shown: `Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The Copernicus DEM is provided without warranty of any kind, either express or implied, including fitness for a particular purpose. Neither the European Union nor ESA nor the data providers are liable for any use of the Copernicus DEM.`
- Province boundaries: `© OpenStreetMap contributors` with links to `https://www.openstreetmap.org/copyright`, `https://opendatacommons.org/licenses/odbl/1-0/`, `https://firetrace.orangecloud.vn/data/provinces.geojson`, and `https://firetrace.orangecloud.vn/data/provinces_with_fires.geojson`

## Public site

The Worker on `https://firetrace.orangecloud.vn` (`firetrace.orangecloud.vn`) does not add a data source. It serves the pipeline already described above.

`GET /api/meta` returns the FIRMS acknowledgement and the province line `© OpenStreetMap contributors`, with the OpenStreetMap copyright URL, the ODbL URL, and the two boundary-file URLs, on every response. It also returns the WorldCover, Sentinel-2, Copernicus DEM, ECMWF IFS, and ERA5 lines from the list above. Open-Meteo is disabled and is not a production source, so that line is not returned.

`GET /data/provinces.geojson` and `GET /data/provinces_with_fires.geojson` serve the Derivative Databases. Satellite and terrain images, when they exist, are objects already stored under `tiles/sentinel/` and `tiles/terrain/` in the `vn-wildfire-assets` bucket. A missing object is a 404. This Worker does not download Sentinel-2 or Copernicus DEM.

# Licence audit

Checked against the primary pages linked below on 18 October 2026. A non-commercial cloudless mosaic is not a source, is not linked, and is not credited.

| Asset | What we use | Licence, from the primary source | Commercial | Attribution we show |
| --- | --- | --- | --- | --- |
| Production satellite | [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) Blue Marble Next Generation, January 2004, Web Mercator `GoogleMapsCompatible_Level8` (native zoom 8). Template verified with HTTP 200 JPEGs over mainland Vietnam, Hoàng Sa, and Trường Sa. Zoom 9 on that matrix returns HTTP 400. | The GIBS docs say NASA promotes full and open sharing of data and ask clients to show the acknowledgement below. https://nasa-gibs.github.io/gibs-api-docs/ | Yes, with that acknowledgement. Do not imply NASA endorsement. | `We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).` |
| Sentinel-2 mosaic (follow-up, not the live basemap) | `basemap/build_sentinel_mosaic.py` and [`.github/workflows/sentinel-mosaic.yml`](../.github/workflows/sentinel-mosaic.yml). Dry-season median of `visual` COGs from collection `sentinel-2-l2a` on https://earth-search.aws.element84.com/v1/search. Objects live in `s3://sentinel-cogs`, `RequesterPays: false`. https://registry.opendata.aws/sentinel-2-l2a-cogs/ | [Legal notice on the use of Copernicus Sentinel Data and Service Information](https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice): free, full and open access for reproduction, distribution, communication to the public, and adaptation, modification and combination, where lawful. Modified data must carry `Contains modified Copernicus Sentinel data [Year]`. The AWS registry page says access is free, full and open for the user community. | Yes, with that notice, once the tiles exist. | Shown only when `VITE_SATELLITE_TILES` points at `/tiles/sentinel/`. |
| Artistic basemap | The same cleared satellite image as satellite mode, restyled: off-white ground, hillshade, and contour lines. No third-party vector style is requested. | Same licence as the imagery on screen (GIBS, or Sentinel-2 when `VITE_SATELLITE_TILES` points at `/tiles/sentinel/`). | Yes, with that imagery credit | The imagery acknowledgement, with the “drawn map” lead-in |
| Dev-only coastline mask | Simplified ring in `web/scripts/coast.json`, used only to build synthetic elevation for `npm run dev` | geoBoundaries gbOpen Viet Nam ADM0, boundary `VNM-ADM0-46766057`, `boundaryLicense` Creative Commons Attribution 4.0 International (CC BY 4.0), build date Dec 12, 2023. https://www.geoboundaries.org/api/current/gbOpen/VNM/ADM0/ | Yes, with attribution | Named in the dev sources list. Not a production layer. |
| Production relief | `web/public/dem/vietnam.bin`, a Terrarium sample of SRTM baked from [AWS Open Data Terrain Tiles](https://registry.opendata.aws/terrain-tiles/). The browser does not request those tiles again. Same-origin `/tiles/terrain` can refine a patch. Vietnam in this grid is SRTM. This is not Copernicus DEM GLO-30. | The registry page points at the Tilezen/Joerd attribution: https://github.com/tilezen/joerd/blob/master/docs/attribution.md. SRTM is public domain, courtesy of the U.S. Geological Survey. | Yes, with the full credit block while the land is raised. | The block in `TERRAIN_ATTRIBUTION`, after the lead-in "Địa hình nổi." / "Raised terrain." |
| three.js | `three` package, loaded only when the 3D scene opens | MIT | Yes | — |
| Heat detections | Rows from `GET /api/detections` | The client shows the `sources` strings returned by `GET /api/meta`. It does not add a second FIRMS licence of its own. | As stated by the API | On-map note that points are heat detections, plus the API credits |
| Provinces | `GET /api/provinces` | The client does not vendor a boundary file. The API collection on the backend branch reports `licence` `ODbL-1.0` and `attribution` `© OpenStreetMap contributors`. | As stated by the API | Named from `/api/meta` |
| UI type | [Be Vietnam Pro](https://fontsource.org/fonts/be-vietnam-pro) via `@fontsource/be-vietnam-pro` 5.2.8 (`license: OFL-1.1`) | SIL Open Font License 1.1. Text shipped at `/licenses/BeVietnamPro-OFL.txt`. | Yes | No extra credit required by the OFL |
| MapLibre GL 6.14 | `maplibre-gl` package `license: BSD-3-Clause`. Loaded only when WebGL2 works and the three.js scene fails to mount. Without WebGL2 the page draws a static map. | BSD-3-Clause | Yes | — |
| deck.gl 9.4 | `@deck.gl/core` package `license: MIT`. Loaded with MapLibre, only when WebGL2 works and the three.js scene fails to mount. | MIT | Yes | — |

## What production requests

Satellite mode, with `VITE_SATELLITE_TILES` unset, requests only the GIBS Blue Marble template above. The before/after control also requests NASA GIBS MODIS Terra true colour and MODIS Aqua bands 7-2-1 for the selected day. The Copernicus Sentinel sentence is not shown over Blue Marble pixels. Daily VIIRS and MODIS true colour on GIBS are one zoom sharper but were cloudy on sampled dates over Vietnam. Landsat WELD (`Landsat_WELD_CorrectedReflectance_TrueColor_Global_Annual`, year 2000, matrix Level12) is sharper on the mainland and is public data via GIBS, but Hoàng Sa and Trường Sa tiles are black nodata, so it is not the basemap. Blue Marble stays, including as the fallback.

The raised view uses the baked SRTM grid. The sources list and the map credit show the Tilezen/Joerd block while the land is raised. They do not credit Copernicus DEM GLO-30 for that grid, and the page does not request the AWS tiles again.

The elevation grid shipped in `web/public/dem/vietnam.bin` is decoded from Terrarium tiles at build time. The page does not request those tiles again. Configured `VITE_TERRAIN_TILES`, dev `/terrain`, or same-origin `/tiles/terrain` are the only live elevation requests, and only the Copernicus sentence is added when a configured non-demo set is showing.

Set `VITE_SATELLITE_TILES=/tiles/sentinel/{z}/{x}/{y}.jpg` after the mosaic workflow has uploaded `tiles/sentinel/` to R2 bucket `vn-wildfire-assets`. That switch changes the credit to `Contains modified Copernicus Sentinel data [year]` (`VITE_SENTINEL_YEAR`, default 2026) and the source max zoom to 11. The before/after “after” image then uses that mosaic.

`?demo=1` on a production build still uses sample detections. `npm run terrain` writes synthetic rasters under `web/.terrain`, and the dev server exposes `/terrain/`. Set `VITE_TERRAIN_TILES` to a `/terrain/…` template to use them. Those rasters are not in the deployment.

## Sentinel mosaic follow-up

The workflow is `workflow_dispatch` and runs only on `main`, with `CLOUDFLARE_API_TOKEN` and account `4c15704ef706b9c8954cd6f9feb678d8`. It is not part of pull-request CI. Dispatch it after this branch is on `main`. Do not treat GIBS as the long-term basemap once those tiles exist.
