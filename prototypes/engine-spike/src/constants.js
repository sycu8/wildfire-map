/** Shared spike constants. No API keys. */

export const TERRAIN_MAX_Z = 8;

/** Web Mercator bbox covering mainland Vietnam plus Hoàng Sa and Trường Sa. */
export const TERRAIN_BBOX = {
  west: 101.5,
  south: 6.0,
  east: 117.8,
  north: 23.6,
};

/**
 * EOX Sentinel-2 cloudless 2025, Web Mercator, no key.
 * Licence is CC BY-NC-SA 4.0 — not cleared for commercial use.
 * Tile matrix `g` is XYZ order {z}/{y}/{x}.
 */
export const EOX_TILES =
  "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg";

export const EOX_ATTRIBUTION =
  "Sentinel-2 cloudless 2025 by EOX IT Services GmbH (modified Copernicus Sentinel data 2025), CC BY-NC-SA 4.0";

export const TERRAIN_ATTRIBUTION =
  "Terrain: AWS Terrain Tiles (Terrarium), self-hosted. Vietnam heights are SRTM and GMTED2010 courtesy of the U.S. Geological Survey, with ETOPO1 bathymetry from NOAA.";

export const VIEW = {
  center: [107.15, 15.35],
  zoom: 5.15,
  pitch: 58,
  bearing: -18,
};

export const FLY = {
  zoom: 9.15,
  pitch: 62,
  bearing: 28,
  duration: 4200,
};
