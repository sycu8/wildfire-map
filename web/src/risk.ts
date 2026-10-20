/** Same colours as pipeline/src/risk/score.ts. */
export const RISK_BANDS = [1, 2, 3, 4, 5] as const;

export type RiskBand = (typeof RISK_BANDS)[number];

export const RISK_BAND_COLOR: Record<RiskBand, string> = {
  1: "#e7e4f2",
  2: "#c4b7e0",
  3: "#9b7ec4",
  4: "#6d4c9a",
  5: "#3b1d5e",
};

export const RISK_BAND_FILL: Record<RiskBand, [number, number, number, number]> = {
  1: [231, 228, 242, 150],
  2: [196, 183, 224, 170],
  3: [155, 126, 196, 185],
  4: [109, 76, 154, 200],
  5: [59, 29, 94, 215],
};

export interface RiskCell {
  lon: number;
  lat: number;
  chance: number;
  band: RiskBand;
}

export interface RiskDay {
  day: string;
  available: boolean;
  cells: RiskCell[];
}

export interface RiskPayload {
  status: string;
  days: RiskDay[];
  levels: { band: RiskBand; label_vi: string; label_en: string }[];
}

export function parseRisk(body: unknown): RiskPayload | null {
  if (!body || typeof body !== "object") return null;
  const record = body as { status?: unknown; cell_cols?: unknown; days?: unknown; levels?: unknown };
  if (record.status !== "ok" && record.status !== "unavailable") return null;
  if (!Array.isArray(record.days) || !Array.isArray(record.cell_cols)) return null;
  const cols = record.cell_cols.map((col) => String(col));
  const lonAt = cols.indexOf("lon");
  const latAt = cols.indexOf("lat");
  const chanceAt = cols.indexOf("chance");
  const bandAt = cols.indexOf("band");
  if (lonAt < 0 || latAt < 0 || chanceAt < 0 || bandAt < 0) return null;
  const days: RiskDay[] = [];
  for (const day of record.days) {
    if (!day || typeof day !== "object") continue;
    const item = day as { day?: unknown; available?: unknown; cells?: unknown };
    if (typeof item.day !== "string" || !Array.isArray(item.cells)) continue;
    const cells: RiskCell[] = [];
    for (const row of item.cells) {
      if (!Array.isArray(row)) continue;
      const lon = Number(row[lonAt]);
      const lat = Number(row[latAt]);
      const chance = Number(row[chanceAt]);
      const band = Number(row[bandAt]);
      if (!isBand(band) || !Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(chance)) continue;
      cells.push({ lon, lat, chance, band });
    }
    days.push({ day: item.day, available: item.available === true && cells.length > 0, cells });
  }
  const levels = Array.isArray(record.levels)
    ? record.levels.flatMap((level) => {
        if (!level || typeof level !== "object") return [];
        const item = level as { band?: unknown; label_vi?: unknown; label_en?: unknown };
        const band = Number(item.band);
        if (!isBand(band) || typeof item.label_vi !== "string" || typeof item.label_en !== "string") return [];
        return [{ band, label_vi: item.label_vi, label_en: item.label_en }];
      })
    : [];
  return { status: record.status, days, levels };
}

function isBand(value: number): value is RiskBand {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}
