/** Windowed comparison of documented fires with FIRMS detections. */

export interface GroundTruthFire {
  id: string;
  fire_date: string;
  lat: number | null;
  lon: number | null;
  radius_km: number;
}

export interface DetectionHit {
  id: string;
  lat: number;
  lon: number;
  /** YYYYMMDD */
  day: string;
}

const DAY_MS = 86_400_000;

/** Whole calendar days between two YYYY-MM-DD or YYYYMMDD dates. */
export function daysBetween(a: string, b: string): number | null {
  const left = parseDay(a);
  const right = parseDay(b);
  if (left == null || right == null) return null;
  return Math.round(Math.abs(left - right) / DAY_MS);
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6371;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * A documented fire is recalled when at least one detection sits inside its
 * radius and within `dayWindow` whole days of the fire date.
 */
export function fireRecalled(
  fire: GroundTruthFire,
  detections: readonly DetectionHit[],
  dayWindow: number,
): DetectionHit | null {
  if (fire.lat == null || fire.lon == null) return null;
  let best: DetectionHit | null = null;
  let bestKm = Infinity;
  for (const detection of detections) {
    const days = daysBetween(fire.fire_date, detection.day);
    if (days == null || days > dayWindow) continue;
    const km = haversineKm(fire.lat, fire.lon, detection.lat, detection.lon);
    if (km > fire.radius_km || km >= bestKm) continue;
    best = detection;
    bestKm = km;
  }
  return best;
}

export function recallRate(
  fires: readonly GroundTruthFire[],
  detections: readonly DetectionHit[],
  dayWindow: number,
): { located: number; hit: number; rate: number | null } {
  const located = fires.filter((fire) => fire.lat != null && fire.lon != null);
  let hit = 0;
  for (const fire of located) {
    if (fireRecalled(fire, detections, dayWindow)) hit += 1;
  }
  return { located: located.length, hit, rate: located.length === 0 ? null : hit / located.length };
}

/**
 * Share of a labelled sample that is non-forest.
 * Uncertain rows stay out of the denominator.
 */
export function nonForestShare(labels: readonly ("forest" | "non_forest" | "uncertain")[]): {
  forest: number;
  non_forest: number;
  uncertain: number;
  share: number | null;
} {
  let forest = 0;
  let non_forest = 0;
  let uncertain = 0;
  for (const label of labels) {
    if (label === "forest") forest += 1;
    else if (label === "non_forest") non_forest += 1;
    else uncertain += 1;
  }
  const decided = forest + non_forest;
  return { forest, non_forest, uncertain, share: decided === 0 ? null : non_forest / decided };
}

function parseDay(value: string): number | null {
  const digits = value.replace(/-/g, "");
  if (!/^\d{8}$/.test(digits)) return null;
  const year = Number(digits.slice(0, 4));
  const month = Number(digits.slice(4, 6));
  const day = Number(digits.slice(6, 8));
  const time = Date.UTC(year, month - 1, day);
  return Number.isFinite(time) ? time : null;
}
