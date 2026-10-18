import { demoBundle, type Bundle } from "./demo.ts";
import {
  parseDetections,
  parseHeat,
  parseMeta,
  parseProvinces,
  HEAT_CELL,
  parseStats,
  rangeFor,
  type Preset,
} from "./parse.ts";

export type { Bundle };

const QUERY_BBOX = "102,6.5,117.5,23.5";
/** Default and the cap the map asks for. The API allows 1..10000. */
const DETECT_LIMIT = "5000";

async function readJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json() as Promise<unknown>;
}

export async function fetchBundle(preset: Preset): Promise<Bundle> {
  const { from, to } = rangeFor(preset);
  const windowQuery = new URLSearchParams({ from, to, bbox: QUERY_BBOX, cell: HEAT_CELL });
  const detectionQuery = new URLSearchParams({ from, to, bbox: QUERY_BBOX, limit: DETECT_LIMIT });
  const statsQuery = new URLSearchParams({ from, to });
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
    from,
    to,
    demo: false,
  };
}

export function loadBundle(preset: Preset, demo: boolean): Promise<Bundle> {
  return demo ? Promise.resolve(demoBundle()) : fetchBundle(preset);
}
