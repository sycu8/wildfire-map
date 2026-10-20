/** Parse a wrangler var or env string. Empty means the fallback. */
export function envFlag(value: string | undefined, fallback: boolean): boolean {
  if (value == null) return fallback;
  const text = value.trim().toLowerCase();
  if (text === "") return fallback;
  if (text === "1" || text === "true" || text === "yes" || text === "on") return true;
  if (text === "0" || text === "false" || text === "no" || text === "off") return false;
  return fallback;
}

/** Default on. S-NPP, NOAA-20, NOAA-21, and MODIS. */
export function firmsIncludeNoaa(value: string | undefined): boolean {
  return envFlag(value, true);
}
