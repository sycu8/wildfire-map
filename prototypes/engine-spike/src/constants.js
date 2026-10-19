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
 * NASA GIBS Blue Marble Next Generation, January 2004. Public domain imagery.
 * Native zoom 8. Tile matrix is XYZ order {z}/{y}/{x}.
 */
export const GIBS_TILES =
  "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/2004-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpg";

export const GIBS_ATTRIBUTION =
  "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).";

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
