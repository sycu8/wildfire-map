import { maskBBox, pointInMask } from "./mask.js";

export function createRng(seed) {
  let state = seed >>> 0;
  return function rng() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic load-test points inside the Vietnam mask.
 * These are not fire detections.
 */
export function generateSynthetic(mask, count, seed, t0, t1) {
  const rng = createRng(seed);
  const box = maskBBox(mask);
  const points = [];
  let guard = 0;
  const limit = Math.max(count * 80, 1000);
  while (points.length < count && guard < limit) {
    guard += 1;
    const lon = box.west + rng() * (box.east - box.west);
    const lat = box.south + rng() * (box.north - box.south);
    if (!pointInMask(lon, lat, mask)) continue;
    const t = Math.round(t0 + rng() * (t1 - t0));
    const frp = Math.round(Math.exp(rng() * 2.6) * 10) / 10;
    points.push({
      lon: Math.round(lon * 1e5) / 1e5,
      lat: Math.round(lat * 1e5) / 1e5,
      frp,
      t,
      source: "synthetic",
    });
  }
  if (points.length < count) {
    throw new Error(`synthetic fill stopped at ${points.length} of ${count}`);
  }
  return points;
}
