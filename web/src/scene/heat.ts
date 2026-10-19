/** Overview camera. Same zoom and field of view as the three.js scene. */
export const OVERVIEW_ZOOM = 4.62;
export const OVERVIEW_FOV_DEG = 38;

/**
 * Disc radius for one raw fire, in metres.
 * A quiet spot is about 12 km across the diameter's radius; a hot one stops at 36 km.
 * Neighbours do not shrink it.
 */
export function fireDiscRadius(intensity: number): number {
  return Math.min(36_000, 10_000 + Math.sqrt(Math.max(intensity, 0.4)) * 4_000);
}

/** On-screen diameter of a ground disc at the overview, in CSS pixels. */
export function overviewDiscPixels(radiusMetres: number, viewportHeight: number): number {
  return (radiusMetres * 2) / overviewMetresPerPixel(viewportHeight);
}

/** Ground radius whose overview diameter is `pixels` CSS pixels. */
export function overviewRadiusForPixels(pixels: number, viewportHeight: number): number {
  return (pixels * overviewMetresPerPixel(viewportHeight)) / 2;
}

function overviewMetresPerPixel(viewportHeight: number): number {
  const distance = 1_520_000 * 2 ** (5 - OVERVIEW_ZOOM);
  const fov = (OVERVIEW_FOV_DEG * Math.PI) / 180;
  return (2 * distance * Math.tan(fov / 2)) / Math.max(1, viewportHeight);
}

/** Smallest raw disc at the overview, as a diameter in CSS pixels. */
export const RAW_DISC_MIN_PX = 10;

function metresBetween(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const dx = (a.lon - b.lon) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  const dy = (a.lat - b.lat) * 110_540;
  return Math.hypot(dx, dy);
}

/**
 * Radius for each raw fire, in metres.
 * A fire keeps its intensity radius. It shrinks only when its disc overlaps a
 * neighbour on screen and the two can still separate at a 10 px disc.
 * Stacked detections, like a normal week of fires a kilometre apart, stay at
 * the intensity radius instead of dropping to a shared floor.
 */
export function rawDiscRadii(
  spots: { lon: number; lat: number; intensity: number }[],
  viewportHeight: number,
): number[] {
  const natural = spots.map((spot) => fireDiscRadius(spot.intensity));
  if (spots.length < 2) return natural;
  const minRadius = overviewRadiusForPixels(RAW_DISC_MIN_PX, viewportHeight);
  const cell = 0.35;
  const buckets = new Map<string, number[]>();
  for (let index = 0; index < spots.length; index += 1) {
    const spot = spots[index];
    if (!spot) continue;
    const key = `${Math.floor(spot.lon / cell)}:${Math.floor(spot.lat / cell)}`;
    const list = buckets.get(key);
    if (list) list.push(index);
    else buckets.set(key, [index]);
  }
  const radii = natural.slice();
  for (let index = 0; index < spots.length; index += 1) {
    const origin = spots[index];
    if (!origin) continue;
    const cx = Math.floor(origin.lon / cell);
    const cy = Math.floor(origin.lat / cell);
    let nearest = Infinity;
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const list = buckets.get(`${cx + dx}:${cy + dy}`);
        if (!list) continue;
        for (const otherIndex of list) {
          if (otherIndex === index) continue;
          const other = spots[otherIndex];
          if (!other) continue;
          const dist = metresBetween(origin, other);
          if (dist <= 80) continue;
          const reach = (natural[index] ?? 0) + (natural[otherIndex] ?? 0);
          if (dist >= reach || dist >= nearest) continue;
          nearest = dist;
        }
      }
    }
    const separated = nearest * 0.48;
    radii[index] = Number.isFinite(nearest) && separated >= minRadius ? Math.max(minRadius, separated) : (natural[index] ?? 0);
  }
  return radii;
}

/**
 * Radius for one disc. Binned heat of any preset uses the shared gap.
 * A raw fire keeps the intensity radius unless `overlapRadius` separated it.
 */
export function shownDiscRadius(intensity: number, gapRadius: number, overlapRadius = 0): number {
  if (gapRadius > 0) return gapRadius;
  return overlapRadius > 0 ? overlapRadius : fireDiscRadius(intensity);
}

/** Disc radius in metres. Neighbouring heat cells keep a gap instead of fusing. */
export function separatedHeatRadius(spots: { lon: number; lat: number }[]): number {
  if (spots.length < 2) return 8_000;
  const step = Math.max(1, Math.ceil(spots.length / 48));
  let nearest = Infinity;
  for (let i = 0; i < spots.length; i += step) {
    const origin = spots[i];
    if (!origin) continue;
    let best = Infinity;
    for (let j = 0; j < spots.length; j += 1) {
      if (j === i) continue;
      const other = spots[j];
      if (!other) continue;
      const dx = (origin.lon - other.lon) * 111_320 * Math.cos((origin.lat * Math.PI) / 180);
      const dy = (origin.lat - other.lat) * 110_540;
      const dist = Math.hypot(dx, dy);
      if (dist > 150 && dist < best) best = dist;
    }
    if (best < nearest) nearest = best;
  }
  if (!Number.isFinite(nearest)) return 8_000;
  return Math.min(11_000, Math.max(1_200, nearest * 0.34));
}
