import type { AhpScores } from "./ahp.ts";

/** Weather, season, place, then the nine 1–5 AHP scores. The weighted index is not a feature. */

export const RISK_FEATURES = [
  "fwi",
  "rh",
  "wind",
  "log_precip",
  "temp",
  "sin_doy",
  "cos_doy",
  "lat",
  "lon",
  "ahp_forest",
  "ahp_humidity",
  "ahp_elevation",
  "ahp_roads",
  "ahp_slope",
  "ahp_streams",
  "ahp_aspect",
  "ahp_fields",
  "ahp_settlements",
] as const;

export interface RiskWeather {
  day: string;
  lat: number;
  lon: number;
  fwi: number;
  rh: number;
  wind: number;
  precip: number;
  temp: number;
}

export function dayOfYear(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  const start = Date.UTC(year, 0, 1);
  const current = Date.UTC(year, month - 1, day);
  return Math.round((current - start) / 86_400_000) + 1;
}

export function ahpFeatureValues(scores: AhpScores): number[] {
  return [
    scores.forest,
    scores.humidity,
    scores.elevation,
    scores.roads,
    scores.slope,
    scores.streams,
    scores.aspect,
    scores.fields,
    scores.settlements,
  ];
}

export function riskVector(input: RiskWeather, scores: AhpScores): number[] {
  const angle = (2 * Math.PI * dayOfYear(input.day)) / 365.25;
  return [
    input.fwi,
    input.rh,
    input.wind,
    Math.log1p(Math.max(0, input.precip)),
    input.temp,
    Math.sin(angle),
    Math.cos(angle),
    input.lat,
    input.lon,
    ...ahpFeatureValues(scores),
  ];
}
