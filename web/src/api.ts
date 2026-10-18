import { demoBundle, type Bundle } from "./demo.ts";
import { parseFires, parseMeta, parseProvinces, parseStats, rangeFor, type Preset } from "./parse.ts";

export type { Bundle };

async function readJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json() as Promise<unknown>;
}

export async function fetchBundle(preset: Preset): Promise<Bundle> {
  const { from, to } = rangeFor(preset);
  const firesQuery = new URLSearchParams({
    from,
    to,
    bbox: "102,6.5,117.5,23.5",
    limit: "5000",
  });
  const statsQuery = new URLSearchParams({ from, to });
  const [fires, provinces, stats, meta] = await Promise.all([
    readJson(`/api/fires?${firesQuery}`),
    readJson("/api/provinces"),
    readJson(`/api/stats?${statsQuery}`),
    readJson("/api/meta"),
  ]);
  return {
    fires: parseFires(fires),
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
