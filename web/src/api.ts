import { demoBundle, type Bundle } from "./demo.ts";
import {
  parseDetections,
  parseFireScar,
  parseHeat,
  parseMeta,
  parseProvinces,
  HEAT_CELL,
  mapWindow,
  parseStats,
  rangeFor,
  type Preset,
} from "./parse.ts";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, url: string) {
    super(`${status} ${url}`);
    this.name = "ApiError";
    this.status = status;
  }
}

export type { Bundle };

const QUERY_BBOX = "102,6.5,117.5,23.5";
/** Default and the cap the map asks for. The API allows 1..10000. */
const DETECT_LIMIT = "5000";

async function readJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new ApiError(response.status, url);
  return response.json() as Promise<unknown>;
}

/**
 * Stats and meta can 500 while a remote SQL file is loading.
 * Retry with a short backoff, then continue without that body.
 * A long Retry-After does not stall the map past the backoff step.
 */
async function readSoft(url: string): Promise<unknown | null> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let response: Response | null = null;
    try {
      response = await fetch(url);
      if (response.ok) return response.json() as Promise<unknown>;
      if (response.status !== 500 && response.status !== 503) throw new ApiError(response.status, url);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      response = null;
    }
    if (attempt < 2) await wait(backoffMs(attempt, response));
  }
  return null;
}

function backoffMs(attempt: number, response: Response | null): number {
  const step = 250 * 2 ** attempt;
  const header = response?.headers.get("retry-after")?.trim() ?? "";
  if (/^\d+$/.test(header)) return Math.min(Number(header) * 1000, step);
  return step;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function fetchBundle(preset: Preset, cursor = 1): Promise<Bundle> {
  const statsRange = rangeFor(preset);
  const points = mapWindow(preset, cursor);
  const windowQuery = new URLSearchParams({ from: points.from, to: points.to, bbox: QUERY_BBOX, cell: HEAT_CELL });
  const detectionQuery = new URLSearchParams({ from: points.from, to: points.to, bbox: QUERY_BBOX, limit: DETECT_LIMIT });
  const statsQuery = new URLSearchParams({ from: statsRange.from, to: statsRange.to });
  const [detections, provinces, stats, meta] = await Promise.all([
    readJson(`/api/detections?${detectionQuery}`),
    readJson("/api/provinces"),
    readSoft(`/api/stats?${statsQuery}`),
    readSoft("/api/meta"),
  ]);
  const page = parseDetections(detections);
  const heat = page.truncated ? parseHeat(await readJson(`/api/heat?${windowQuery}`).catch(() => null)) : null;
  return {
    fires: page.fires,
    heat: heat && heat.length ? heat : null,
    total: page.total,
    truncated: page.truncated,
    provinces: parseProvinces(provinces),
    stats: parseStats(stats),
    statsLive: stats != null,
    metaLive: meta != null,
    meta: parseMeta(meta),
    from: points.from,
    to: points.to,
    demo: false,
  };
}

export function loadBundle(preset: Preset, demo: boolean, cursor = 1): Promise<Bundle> {
  return demo ? Promise.resolve(demoBundle()) : fetchBundle(preset, cursor);
}

/** `GET /api/fire/:id` when the route exists. A missing route leaves the drawn scar in place. */
export async function fetchFireScar(id: string): Promise<[number, number][] | null> {
  try {
    const response = await fetch(`/api/fire/${encodeURIComponent(id)}`);
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("json")) return null;
    return parseFireScar(await response.json());
  } catch {
    return null;
  }
}
