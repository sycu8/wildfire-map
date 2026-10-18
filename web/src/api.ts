import { demoBundle, type Bundle } from "./demo.ts";
import {
  parseDetections,
  parseFireDetail,
  parseFireScar,
  parseHeat,
  parseMeta,
  parseProvinces,
  HEAT_CELL,
  mapWindow,
  parseStats,
  rangeFor,
  type FireDetail,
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

export async function fetchBundle(preset: Preset, cursor = 1): Promise<Bundle> {
  const statsRange = rangeFor(preset);
  const points = mapWindow(preset, cursor);
  const windowQuery = new URLSearchParams({ from: points.from, to: points.to, bbox: QUERY_BBOX, cell: HEAT_CELL });
  const detectionQuery = new URLSearchParams({ from: points.from, to: points.to, bbox: QUERY_BBOX, limit: DETECT_LIMIT });
  const statsQuery = new URLSearchParams({ from: statsRange.from, to: statsRange.to });
  const [detections, provinces, stats, meta] = await Promise.all([
    readJson(`/api/detections?${detectionQuery}`),
    readJson("/api/provinces"),
    readJson(`/api/stats?${statsQuery}`),
    readJson("/api/meta"),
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
    meta: parseMeta(meta),
    from: points.from,
    to: points.to,
    demo: false,
  };
}

export function loadBundle(preset: Preset, demo: boolean, cursor = 1): Promise<Bundle> {
  return demo ? Promise.resolve(demoBundle()) : fetchBundle(preset, cursor);
}

/** One public fire. A 404 or a bad body is null, so the panel can say there is no record. */
export async function fetchFire(id: string): Promise<FireDetail | null> {
  const response = await fetch(`/api/fire/${encodeURIComponent(id)}`);
  if (!response.ok) return null;
  return parseFireDetail(await response.json());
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
