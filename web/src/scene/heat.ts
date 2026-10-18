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
