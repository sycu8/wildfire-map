import type { CopyKey } from "./i18n.ts";

/** Same hex values as pipeline/src/fwi/levels.ts. */
export const FWI_LEVELS = ["low", "moderate", "high", "very_high", "extreme"] as const;

export type FwiLevelName = (typeof FWI_LEVELS)[number];

export const FWI_LEVEL_COLOR: Record<FwiLevelName, string> = {
  low: "#efe6d6",
  moderate: "#f0c14a",
  high: "#e07a2f",
  very_high: "#d6452f",
  extreme: "#6b1d3a",
};

export const FWI_LEVEL_FILL: Record<FwiLevelName, [number, number, number, number]> = {
  low: [239, 230, 214, 150],
  moderate: [240, 193, 74, 175],
  high: [224, 122, 47, 190],
  very_high: [214, 69, 47, 205],
  extreme: [107, 29, 58, 220],
};

export const FWI_LEVEL_KEY: Record<FwiLevelName, CopyKey> = {
  low: "fwiLow",
  moderate: "fwiModerate",
  high: "fwiHigh",
  very_high: "fwiVeryHigh",
  extreme: "fwiExtreme",
};

export interface FwiCell {
  lon: number;
  lat: number;
  fwi: number;
  level: FwiLevelName;
}

export interface FwiDay {
  day: string;
  available: boolean;
  spinUp: boolean;
  source: string | null;
  cells: FwiCell[];
}

export interface FwiPayload {
  status: "ok" | "unavailable";
  days: FwiDay[];
}

export function parseFwi(body: unknown): FwiPayload | null {
  if (!body || typeof body !== "object") return null;
  const record = body as { status?: unknown; days?: unknown; cell_cols?: unknown };
  if (record.status !== "ok" && record.status !== "unavailable") return null;
  if (!Array.isArray(record.days)) return null;
  const cols = Array.isArray(record.cell_cols) ? record.cell_cols.map((col) => String(col)) : ["lon", "lat", "fwi", "class"];
  const lonAt = cols.indexOf("lon");
  const latAt = cols.indexOf("lat");
  const fwiAt = cols.indexOf("fwi");
  const classAt = cols.indexOf("class");
  if (lonAt < 0 || latAt < 0 || fwiAt < 0 || classAt < 0) return null;
  const days: FwiDay[] = [];
  for (const entry of record.days) {
    if (!entry || typeof entry !== "object") continue;
    const day = entry as { day?: unknown; available?: unknown; spin_up?: unknown; source?: unknown; cells?: unknown };
    if (typeof day.day !== "string") continue;
    const cells: FwiCell[] = [];
    if (Array.isArray(day.cells)) {
      for (const row of day.cells) {
        if (!Array.isArray(row)) continue;
        const level = row[classAt];
        const lon = Number(row[lonAt]);
        const lat = Number(row[latAt]);
        const fwi = Number(row[fwiAt]);
        if (!isLevel(level) || !Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(fwi)) continue;
        cells.push({ lon, lat, fwi, level });
      }
    }
    days.push({
      day: day.day,
      available: day.available === true && cells.length > 0,
      spinUp: day.spin_up === true,
      source: typeof day.source === "string" ? day.source : null,
      cells,
    });
  }
  return { status: record.status, days };
}

export function forecastCreditKey(source: string | null): CopyKey {
  if (source === "era5") return "forecastCreditEra5";
  if (source === "ecmwf_ifs" || source === "ecmwf_aifs") return "forecastCreditEcmwf";
  return "forecastCreditOther";
}

export function cellRing(lon: number, lat: number): [number, number][] {
  const half = 0.125;
  return [
    [lon - half, lat - half],
    [lon + half, lat - half],
    [lon + half, lat + half],
    [lon - half, lat + half],
  ];
}

function isLevel(value: unknown): value is FwiLevelName {
  return value === "low" || value === "moderate" || value === "high" || value === "very_high" || value === "extreme";
}
