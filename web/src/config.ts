import { DEFAULT_SENTINEL_YEAR } from "./attribution.ts";

export const SATELLITE_TILES =
  import.meta.env.VITE_SATELLITE_TILES || "/tiles/sentinel/{z}/{x}/{y}.jpg";

export const SENTINEL_YEAR = import.meta.env.VITE_SENTINEL_YEAR || DEFAULT_SENTINEL_YEAR;

export const ARTISTIC_STYLE = "https://tiles.openfreemap.org/styles/dark";

export function isDemoMode(): boolean {
  const query = new URLSearchParams(location.search);
  return query.get("demo") === "1" || import.meta.env.DEV;
}
