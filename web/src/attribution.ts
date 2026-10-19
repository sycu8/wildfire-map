export const DEFAULT_SENTINEL_YEAR = "2026";

export function sentinelAttribution(year = DEFAULT_SENTINEL_YEAR): string {
  return `Contains modified Copernicus Sentinel data ${year}`;
}

/** Required sentence from the GIBS API docs (Data Use Guidance and Acknowledgements). */
export const GIBS_ACKNOWLEDGEMENT =
  "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).";

export const ARTISTIC_ATTRIBUTION = "© OpenStreetMap contributors © OpenMapTiles © OpenFreeMap";

/** Required FIRMS acknowledgement. Shown on the about page for the heat detections. */
export const FIRMS_ACKNOWLEDGEMENT =
  "We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System (FIRMS) (https://earthdata.nasa.gov/firms), part of NASA's Land, Atmosphere Near real-time Capability for Earth observations (LANCE) (https://earthdata.nasa.gov/lance) and NASA's Earth Science Data and Information System (ESDIS).";

/**
 * Required credit for the AWS Open Data Terrain Tiles (Tilezen/Joerd).
 * Wording follows https://github.com/tilezen/joerd/blob/master/docs/attribution.md
 */
export const TERRAIN_ATTRIBUTION =
  "ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736. Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017. Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich. Canada terrain data contains information licensed under the Open Government Licence – Canada. Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers. Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration. Mexico terrain data source: INEGI, Continental relief, 2016. New Zealand terrain data Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved). Norway terrain data © Kartverket. United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved. United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey.";
