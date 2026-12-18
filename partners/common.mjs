import { PROVINCE_CATALOG } from "../pipeline/src/admin/provinces.ts";
export const codes = PROVINCE_CATALOG.map((p) => p.code);
export const hour = 3600000,
  day = 24 * hour;
export const iso = (ms) => new Date(ms).toISOString();
export const localDay = (ms) => iso(ms + 7 * hour).slice(0, 10);
export const uid = (prefix) => prefix + crypto.randomUUID().replaceAll("-", "");
export const rows = async (db, sql, ...params) =>
  (
    await db
      .prepare(sql)
      .bind(...params)
      .all()
  ).results;
export const json = (body, status = 200, headers = {}) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
export const object = (x) =>
  x !== null && typeof x === "object" && !Array.isArray(x);
export const inVN = (lat, lon) =>
  Number.isFinite(lat) &&
  Number.isFinite(lon) &&
  lat >= 6.5 &&
  lat <= 23.5 &&
  lon >= 102 &&
  lon <= 117.5;
export const layers = ["hotspot", "wildfire", "danger", "risk"];
export function distance(a, b) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((a.lon - b.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function riskIndex({ fwi, vegetation, history, density }) {
  if (
    ![fwi, vegetation, history, density].every(
      (x) => Number.isFinite(x) && x >= 0,
    ) ||
    vegetation > 1
  )
    return null;
  // Transparent pilot weights. A score, never a calibrated probability.
  return Math.round(
    45 * Math.min(1, fwi / 50) +
      20 * vegetation +
      15 * Math.min(1, history / 10) +
      20 * Math.min(1, density / 5),
  );
}
export const allowedName = (value) =>
  typeof value === "string" && /^[\p{L}\p{M}\d .’'()-]{2,90}$/u.test(value)
    ? value
    : null;
export const urn = /^ft_[hwdr]_[0-9a-f]{32}$/;
