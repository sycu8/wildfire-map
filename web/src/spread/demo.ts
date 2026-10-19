import type { WeatherSample } from "./model.ts";

/**
 * Stand-in wind used until a GFS object is in the cache.
 * The page labels this as a simulation and a model estimate.
 */
export function demoWeather(lat: number, lon: number): WeatherSample {
  const windFromDeg = (45 + (lon - 106) * 3 + (lat - 16) * 2 + 3600) % 360;
  const tempC = Math.round((30 - (lat - 16) * 0.35) * 10) / 10;
  return { tempC, rhPct: 58, windKmh: 18, windFromDeg };
}
