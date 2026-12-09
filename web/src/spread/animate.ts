import { demoWeather } from "./demo.ts";
import { modelIndex, spreadShape, type WeatherSample } from "./model.ts";
import type { SpreadCell, SpreadFire, SpreadSnapshot } from "./state.ts";

export type SpreadFront = {
  lon: number;
  lat: number;
  provinceCode: string;
  frp: number | null;
  weather: WeatherSample;
  modelIndex: number;
  /** Hours after the detection, capped at the chosen horizon. */
  shownHours: number;
  ring: [number, number][];
  head: [number, number];
  headKm: number;
  headingDeg: number;
  backKm: number;
  flankKm: number;
  simulated: boolean;
};

/** A cone needs a real wind. Missing or absurd samples draw nothing. */
export function windUsable(sample: WeatherSample): boolean {
  return (
    Number.isFinite(sample.windKmh) &&
    sample.windKmh >= 0 &&
    sample.windKmh <= 200 &&
    Number.isFinite(sample.windFromDeg)
  );
}

const MATCH_DEG = 0.38;

function nearestCell(lat: number, lon: number, cells: readonly SpreadCell[]): SpreadCell | null {
  let best: SpreadCell | null = null;
  let bestDistance = MATCH_DEG;
  for (const cell of cells) {
    const distance = Math.hypot(cell.lat - lat, cell.lon - lon);
    if (distance < bestDistance) {
      best = cell;
      bestDistance = distance;
    }
  }
  return best;
}

function weatherOf(cell: SpreadCell): WeatherSample {
  return { tempC: cell.tempC, rhPct: cell.rhPct, windKmh: cell.windKmh, windFromDeg: cell.windFromDeg };
}

/**
 * Fronts for the fires visible at the playhead.
 * Each front grows for up to the chosen horizon after that detection, then holds.
 * Playing or scrubbing the timeline moves the cut, so the shapes grow and shrink.
 */
export function spreadFronts(snapshot: SpreadSnapshot, limit = 8): SpreadFront[] {
  if (!snapshot.enabled) return [];
  const span = Math.max(1, snapshot.toMs - snapshot.fromMs);
  const cut = snapshot.fromMs + span * Math.min(1, Math.max(0, snapshot.cursor));
  const visible = snapshot.fires.filter((fire) => fire.time >= snapshot.fromMs && fire.time <= cut);
  const pool = snapshot.selected ? visible.filter((fire) => fire.provinceCode === snapshot.selected) : visible;
  const ranked = (pool.length ? pool : visible).slice().sort((a, b) => (b.frp ?? 0) - (a.frp ?? 0) || a.time - b.time);
  const live = snapshot.live && snapshot.cells.length > 0;
  const cycle = /^(\d{4})(\d{2})(\d{2})T(\d{2})Z$/.exec(snapshot.run ?? "");
  const cycleMs = cycle ? Date.parse(`${cycle[1]}-${cycle[2]}-${cycle[3]}T${cycle[4]}:00:00Z`) : NaN;
  const drawn = ranked
    .flatMap((fire) => {
      const inCycle = Math.abs(cycleMs - fire.time) <= 6 * 3_600_000;
      const cell = live && (snapshot.demo || inCycle) ? nearestCell(fire.lat, fire.lon, snapshot.cells) : null;
      if (!cell && !snapshot.demo) return [];
      return [frontFor(fire, cut, snapshot.horizonHours, cell)];
    })
    .filter((front) => front.ring.length > 3);
  return drawn.slice(0, limit);
}

function frontFor(fire: SpreadFire, cut: number, horizonHours: number, cell: SpreadCell | null): SpreadFront {
  const elapsed = Math.max(0, (cut - fire.time) / 3_600_000);
  const shownHours = Math.min(horizonHours, elapsed);
  const weather = cell ? weatherOf(cell) : demoWeather(fire.lat, fire.lon);
  const usable = windUsable(weather);
  const shape = usable ? spreadShape({ lon: fire.lon, lat: fire.lat }, weather, Math.max(shownHours, 0.05)) : null;
  const drawn = usable && shownHours >= 0.08 && shape != null;
  return {
    lon: fire.lon,
    lat: fire.lat,
    provinceCode: fire.provinceCode,
    frp: fire.frp,
    weather,
    modelIndex: cell?.modelIndex ?? (usable ? modelIndex(weather) : 0),
    shownHours,
    ring: drawn ? shape.ring : [],
    head: shape?.head ?? [fire.lon, fire.lat],
    headKm: drawn ? shape.headKm : 0,
    headingDeg: shape?.headingDeg ?? 0,
    backKm: drawn ? shape.backKm : 0,
    flankKm: drawn ? shape.flankKm : 0,
    simulated: cell == null,
  };
}

export function spreadCollection(fronts: readonly SpreadFront[]): {
  type: "FeatureCollection";
  features: { type: "Feature"; properties: { km: number }; geometry: { type: "Polygon"; coordinates: [number, number][][] } }[];
} {
  return {
    type: "FeatureCollection",
    features: fronts
      .filter((front) => front.ring.length > 3)
      .map((front) => ({
        type: "Feature" as const,
        properties: { km: Math.round(front.headKm * 10) / 10 },
        geometry: { type: "Polygon" as const, coordinates: [front.ring] },
      })),
  };
}
