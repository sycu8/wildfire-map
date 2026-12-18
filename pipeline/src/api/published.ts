import { corsDecision } from "./cors.ts";
import { parseFireQuery, parseHeatQuery, parseStatsQuery } from "./validate.ts";

// Installed only during cutover. Never fall back to the legacy store on a reader error.
export async function publishedMap(
  request: Request,
  reader: Fetcher,
): Promise<Response | null> {
  const { pathname: map, searchParams: q } = new URL(request.url);
  const reply = (error: string, status: number) =>
    Response.json(
      { error },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  if (
    map === "/api/incidents/reportable" ||
    map.startsWith("/api/incidents/observation/")
  )
    return reply("retired", 410);
  if (
    /^\/(?:api\/(?:pcccr|fire|filter-summary|open\/v1\/incidents)(?:\/|$)|data\/)/.test(
      map,
    )
  )
    return reply("retired", 410);
  if (
    ![
      "/api/meta",
      "/api/stats",
      "/api/detections",
      "/api/fires",
      "/api/heat",
    ].includes(map)
  )
    return null;
  if (!corsDecision(request).allow) return reply("forbidden", 403);
  if (request.method !== "GET") return reply("method", 405);
  if (map !== "/api/meta") {
    const parsed =
      map === "/api/heat"
        ? parseHeatQuery(q)
        : map === "/api/stats"
          ? parseStatsQuery(q)
          : parseFireQuery(q);
    if (!parsed.ok) return reply("invalid_query", 400);
  }
  const args = Object.fromEntries(
    [
      "from",
      "to",
      "province",
      "period",
      "limit",
      "format",
      "cell",
      "bbox",
      "filter",
    ].flatMap((k) => (q.has(k) ? [[k, q.get(k)]] : [])),
  );
  try {
    return await reader.fetch("https://read.internal/", {
      method: "POST",
      body: JSON.stringify({ map, args }),
    });
  } catch {
    return reply("publication_unavailable", 503);
  }
}

import type { FireRead, FirePoint, ProvinceCount } from "../store/read.ts";
export function publishedProvinces(api: FireRead, reader: Fetcher): FireRead {
  async function query<T>(map: string, args: Record<string, unknown>) {
    const r = await reader.fetch("https://read.internal/", {
      method: "POST",
      body: JSON.stringify({ map, args }),
    });
    if (!r.ok) throw Error("Publication unavailable");
    return r.json<T>();
  }
  const period = (start: string, end: string) =>
    Date.parse(end) - Date.parse(start) > 7 * 86400000 ? "30d" : "7d";
  return Object.assign(api, {
    counts: async (start: string, end: string) =>
      (
        await query<{ provinces: ProvinceCount[] }>("/api/stats", {
          period: period(start, end),
        })
      ).provinces,
    queryProvinceFires: async ({
      province,
      start,
      end,
      limit,
    }: Parameters<FireRead["queryProvinceFires"]>[0]) =>
      (
        await query<{ detections: FirePoint[] }>("/api/detections", {
          province,
          period: period(start, end),
          limit,
        })
      ).detections,
    lastUpdated: async () =>
      (await query<{ as_of: string }>("/api/meta", {})).as_of,
    forestPasses: async () => [],
  });
}
