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

/**
 * Cap for a crowded raw set, in metres. Zero when the typical gap is already
 * wider than a quiet fire, so a normal 7-day disc keeps its intensity radius.
 * The cap never drops the overview disc under 6 px.
 */
export function rawSpacingCap(spots: { lon: number; lat: number }[], viewportHeight: number): number {
  if (spots.length < 12) return 0;
  const step = Math.max(1, Math.ceil(spots.length / 64));
  const nearest: number[] = [];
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
      if (dist > 80 && dist < best) best = dist;
    }
    if (Number.isFinite(best)) nearest.push(best);
  }
  if (nearest.length < 6) return 0;
  nearest.sort((a, b) => a - b);
  const median = nearest[Math.floor(nearest.length / 2)] ?? 0;
  const gap = median * 0.34;
  if (gap >= fireDiscRadius(0.4)) return 0;
  return Math.max(overviewRadiusForPixels(6, viewportHeight), gap);
}

/**
 * Radius for one disc. Binned heat of any preset uses the shared gap.
 * A raw fire keeps the intensity radius, so a quiet spot stays visible.
 */
export function shownDiscRadius(intensity: number, gapRadius: number): number {
  return gapRadius > 0 ? gapRadius : fireDiscRadius(intensity);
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
