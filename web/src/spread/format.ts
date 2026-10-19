const COMPASS = [
  { at: 22.5, key: "spreadNorth" },
  { at: 67.5, key: "spreadNorthEast" },
  { at: 112.5, key: "spreadEast" },
  { at: 157.5, key: "spreadSouthEast" },
  { at: 202.5, key: "spreadSouth" },
  { at: 247.5, key: "spreadSouthWest" },
  { at: 292.5, key: "spreadWest" },
  { at: 337.5, key: "spreadNorthWest" },
] as const;

export type DirectionKey = (typeof COMPASS)[number]["key"];

/** Spread heading, clockwise from north. The name is the plain compass point. */
export function directionKey(deg: number): DirectionKey {
  const turn = ((deg % 360) + 360) % 360;
  for (const point of COMPASS) {
    if (turn < point.at) return point.key;
  }
  return "spreadNorth";
}

/** Light under 20 km/h, moderate under 39 km/h, otherwise strong. */
export function windKey(kmh: number): "spreadWindLight" | "spreadWindModerate" | "spreadWindStrong" {
  if (kmh < 20) return "spreadWindLight";
  if (kmh < 39) return "spreadWindModerate";
  return "spreadWindStrong";
}

/** Dry under 40%, humid from 70%. */
export function airKey(rhPct: number): "spreadAirDry" | "spreadAirMid" | "spreadAirHumid" {
  if (rhPct < 40) return "spreadAirDry";
  if (rhPct < 70) return "spreadAirMid";
  return "spreadAirHumid";
}

/** Cool under 22 °C, mild under 30 °C, hot under 35 °C. */
export function feelKey(tempC: number): "spreadFeelCool" | "spreadFeelMild" | "spreadFeelHot" | "spreadFeelVeryHot" {
  if (tempC < 22) return "spreadFeelCool";
  if (tempC < 30) return "spreadFeelMild";
  if (tempC < 35) return "spreadFeelHot";
  return "spreadFeelVeryHot";
}

/** Whole kilometres. Under half a kilometre uses the short sentence instead. */
export function leadSentence(copy: Record<string, string>, direction: string, km: number, hours: number): string {
  const template = km < 0.5 ? (copy.spreadLeadShort ?? "") : (copy.spreadLead ?? "");
  return template
    .replace("{direction}", direction)
    .replace("{km}", String(Math.max(1, Math.round(km))))
    .replace("{hours}", String(hours));
}

export function conditionsSentence(copy: Record<string, string>, feel: string, tempC: number, wind: string, air: string): string {
  return (copy.spreadConditions ?? "")
    .replace("{feel}", feel)
    .replace("{c}", String(Math.round(tempC)))
    .replace("{wind}", wind)
    .replace("{air}", air);
}

/** Map label for one shape. A simulated shape never wears the live NOAA name. */
export function mapLabel(simulated: boolean, demo: string, estimate: string): string {
  return simulated ? `${demo} · ${estimate}` : estimate;
}

export function windMs(kmh: number): string {
  const ms = kmh / 3.6;
  return `${ms < 10 ? ms.toFixed(1) : String(Math.round(ms))} m/s`;
}

/** `20261019T06Z` becomes a clock time. Anything else is shown as stored. */
export function gfsRunLabel(run: string | null, none: string): string {
  if (!run) return none;
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})Z$/.exec(run);
  if (!match) return run;
  return `${match[1]}-${match[2]}-${match[3]} ${match[4]}:00 UTC`;
}
