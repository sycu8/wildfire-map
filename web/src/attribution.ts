export const DEFAULT_SENTINEL_YEAR = "2026";

export function sentinelAttribution(year = DEFAULT_SENTINEL_YEAR): string {
  return `Contains modified Copernicus Sentinel data ${year}`;
}

/** Required sentence from the GIBS API docs (Data Use Guidance and Acknowledgements). */
export const GIBS_ACKNOWLEDGEMENT =
  "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).";

export const ARTISTIC_ATTRIBUTION = "© OpenStreetMap contributors © OpenMapTiles © OpenFreeMap";
