import type { SpreadCell } from "./state.ts";

export type SpreadFeed = {
  live: boolean;
  attribution: string | null;
  /** GFS cycle id, such as `20261019T06Z`. Null in the labelled simulation. */
  run: string | null;
  cells: SpreadCell[];
};

function number(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Cache payload from GET /api/spread. Anything else is the labelled simulation. */
export function parseSpreadFeed(value: unknown): SpreadFeed {
  if (!value || typeof value !== "object") return { live: false, attribution: null, run: null, cells: [] };
  const body = value as { mode?: unknown; attribution?: unknown; run?: unknown; cells?: unknown };
  if (body.mode !== "cache" || !Array.isArray(body.cells)) return { live: false, attribution: null, run: null, cells: [] };
  const cells: SpreadCell[] = [];
  for (const row of body.cells) {
    if (!row || typeof row !== "object") continue;
    const cell = row as Record<string, unknown>;
    const lat = number(cell.lat);
    const lon = number(cell.lon);
    const tempC = number(cell.temp_c);
    const rhPct = number(cell.rh_pct);
    const windKmh = number(cell.wind_kmh);
    const windFromDeg = number(cell.wind_from_deg);
    const modelIndex = number(cell.model_index);
    if (lat == null || lon == null || tempC == null || rhPct == null || windKmh == null || windFromDeg == null || modelIndex == null) continue;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || rhPct < 0 || rhPct > 100 || windKmh < 0 || windKmh > 200 || windFromDeg < 0 || windFromDeg > 360) continue;
    cells.push({
      id: typeof cell.id === "string" ? cell.id : `${lat},${lon}`,
      lat,
      lon,
      tempC,
      rhPct,
      windKmh,
      windFromDeg,
      modelIndex,
    });
  }
  return {
    live: cells.length > 0,
    attribution: typeof body.attribution === "string" ? body.attribution : null,
    run: typeof body.run === "string" && body.run ? body.run : null,
    cells,
  };
}

export async function loadSpreadFeed(signal?: AbortSignal): Promise<SpreadFeed> {
  try {
    const response = await fetch("/api/spread", { signal });
    if (!response.ok) return { live: false, attribution: null, run: null, cells: [] };
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("json")) return { live: false, attribution: null, run: null, cells: [] };
    return parseSpreadFeed(await response.json());
  } catch {
    return { live: false, attribution: null, run: null, cells: [] };
  }
}
