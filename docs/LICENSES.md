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
| Natural Earth 1:10m land and minor islands | Land mask for the province clip, and the small-island outlines added back after that clip. Cồn Cỏ is the OSM coastline, not this file | Public domain | Yes | No separate line. The province file's attribution stays OpenStreetMap | https://www.naturalearthdata.com/about/terms-of-use/ |
| Canadian Forest Fire Weather Index | Equations only (Van Wagner & Pickett 1985; Van Wagner 1987; day length from Lawson & Armitage 2008). No report text is copied | Published Forestry Canada method | Yes | Cite the reports in documentation. No data attribution line | https://cfs.nrcan.gc.ca/publications?id=19927 |

### ODbL share-alike for the province file

`pipeline/boundaries/vietnam_provinces_34.geojson` and the filtered `provinces_with_fires.geojson` are Derivative Databases of OpenStreetMap under the Open Database License 1.0. This GitHub repository is private, so keeping the files here is not a public offer. Cuong approved publishing both files on the site. They are served at:

- https://chayrung.orangecloud.vn/data/provinces.geojson
- https://chayrung.orangecloud.vn/data/provinces_with_fires.geojson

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
- Province boundaries: `© OpenStreetMap contributors` with links to `https://www.openstreetmap.org/copyright`, `https://opendatacommons.org/licenses/odbl/1-0/`, `https://chayrung.orangecloud.vn/data/provinces.geojson`, and `https://chayrung.orangecloud.vn/data/provinces_with_fires.geojson`

## Public site

The Worker on `chayrung.orangecloud.vn` does not add a data source. It serves the pipeline already described above.

`GET /api/meta` returns the FIRMS acknowledgement and the province line `© OpenStreetMap contributors`, with the OpenStreetMap copyright URL, the ODbL URL, and the two boundary-file URLs, on every response. It also returns the WorldCover, Sentinel-2, Copernicus DEM, ECMWF IFS, and ERA5 lines from the list above. Open-Meteo is disabled and is not a production source, so that line is not returned.

`GET /data/provinces.geojson` and `GET /data/provinces_with_fires.geojson` serve the Derivative Databases. Satellite and terrain images, when they exist, are objects already stored under `tiles/sentinel/` and `tiles/terrain/` in the `vn-wildfire-assets` bucket. A missing object is a 404. This Worker does not download Sentinel-2 or Copernicus DEM.

# Licence audit

Commercial use is allowed for every asset this frontend ships or requests, with the attribution below. A non-commercial cloudless mosaic (CC BY-NC-SA) is not a source, is not linked, and is not credited.

| Asset | What we use | Licence | Commercial | Attribution we show |
| --- | --- | --- | --- | --- |
| Satellite basemap | Copernicus Sentinel-2-derived raster tiles from `VITE_SATELLITE_TILES` (default `/tiles/sentinel/{z}/{x}/{y}.jpg`) | Copernicus Sentinel data terms: free, including commercial use, with acknowledgement | Yes | `Contains modified Copernicus Sentinel data [year]` |
| Artistic basemap | [OpenFreeMap](https://openfreemap.org/) Dark style | Style and tiles offered for commercial use. Map data © OpenStreetMap contributors (ODbL). Vector tiles © OpenMapTiles (BSD). | Yes, with attribution | `© OpenStreetMap © OpenMapTiles © OpenFreeMap` |
| Map labels | Noto Sans glyphs served by OpenFreeMap | SIL Open Font License 1.1 | Yes | Covered by the OpenFreeMap credit |
| Preview relief | Synthetic elevation masked with a simplified Vietnam coastline | Coastline: geoBoundaries, CC BY 4.0. Elevation values are generated for this preview, not a copy of a DEM product. | Yes, with attribution | geoBoundaries credit in the sources list |
| Production relief (when the tile pipeline serves it) | Copernicus DEM GLO-30 | Copernicus DEM licence: free, including commercial use, with acknowledgement | Yes | `Contains modified Copernicus DEM data [year]` |
| Heat detections | NASA FIRMS rows from `/api/fires` | NASA FIRMS data policy: free to use, including commercially, with acknowledgement | Yes | FIRMS credit from `/api/meta`, plus the on-map note that points are heat detections |
| Provinces | `/api/provinces` GeoJSON, including Hoàng Sa and Trường Sa | Whatever the API publisher clears. The client does not vendor a boundary file. | Depends on the API | Named in `/api/meta` |
| UI type | [Be Vietnam Pro](https://fontsource.org/fonts/be-vietnam-pro) via `@fontsource/be-vietnam-pro` | SIL Open Font License 1.1. The licence text is served at `/licenses/BeVietnamPro-OFL.txt`. | Yes | Font is embedded; no extra credit required by OFL |
| Icons | Inline SVG in the page | Original, same terms as this repository | Yes | None |
| MapLibre GL 5.24 | `maplibre-gl` | BSD-3-Clause | Yes | — |
| deck.gl 9.4 | `@deck.gl/core`, `layers`, `mapbox`, `aggregation-layers` | MIT | Yes | — |
| Vite, TypeScript, Playwright | Build and test only | MIT | Yes | Not shipped as content |

## Satellite tiles

The year in the Sentinel sentence comes from `VITE_SENTINEL_YEAR` (default `2026`). The tile URL is the only imagery request in satellite mode. Do not point it at a product whose licence forbids commercial use.

## Preview terrain

`web/scripts/build-terrain.mjs` writes Terrarium PNG tiles under `web/public/terrain/` at build time. They exist so the 3D camera has relief before a Copernicus DEM tile set is deployed. They are not Copernicus pixels and are not credited as such.

## Fonts

Be Vietnam Pro is the only webfont. The UI does not request Google Fonts or Adobe Fonts.
