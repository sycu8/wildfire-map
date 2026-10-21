import { BUILTUP_MIN_DISTANCE_KM } from "../config.ts";
import { isForestClass } from "../filter/public.ts";
import { withinBuiltUp } from "../urban/builtup.ts";

export const BUILTUP_BACKFILL_PATH = "/api/admin/builtup";

export interface BuiltUpCandidate {
  id: string;
  lat: number;
  lon: number;
  landcover_class: number | null;
  filter_reason: string | null;
}

export interface BuiltUpDayResult {
  day: string;
  scanned: number;
  marked: number;
  already: number;
}

export interface BuiltUpDayStore {
  markBuiltUpDay(day: string, builtUpKm?: number): Promise<BuiltUpDayResult>;
}

/** One UTC calendar day. A second call for that day writes the same reasons. */
export function builtUpDayWindow(day: string): { start: string; end: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const startMs = Date.parse(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(startMs)) return null;
  if (new Date(startMs).toISOString().slice(0, 10) !== day) return null;
  return {
    start: new Date(startMs).toISOString(),
    end: new Date(startMs + 86_400_000).toISOString(),
  };
}

/**
 * Forest rows inside the distance whose reason is still empty.
 * A row already marked `near_built_up` is counted and not written again.
 * Any other reason is left alone.
 */
export function builtUpMarks(
  rows: readonly BuiltUpCandidate[],
  km = BUILTUP_MIN_DISTANCE_KM,
): { mark: string[]; already: number } {
  const mark: string[] = [];
  let already = 0;
  for (const row of rows) {
    if (!isForestClass(row.landcover_class)) continue;
    if (!withinBuiltUp(row.lat, row.lon, km)) continue;
    const reason = row.filter_reason ?? "";
    if (reason === "") mark.push(row.id);
    else if (reason === "near_built_up") already += 1;
  }
  return { mark, already };
}

function tokensMatch(expected: string, presented: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(expected);
  const b = encoder.encode(presented);
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0 && presented.length > 0;
}

function authorized(request: Request, token: string): boolean {
  const header = request.headers.get("authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  return tokensMatch(token, presented);
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * One UTC day. `REGROUP_TOKEN` is the existing Worker secret.
 * An unset secret answers 404. The call does not read other days.
 */
export async function builtUpBackfillResponse(
  request: Request,
  store: BuiltUpDayStore,
  token: string | undefined,
  builtUpKm = BUILTUP_MIN_DISTANCE_KM,
): Promise<Response> {
  if (!token) return json({ error: "not_found" }, 404);
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!authorized(request, token)) return json({ error: "unauthorized" }, 401);
  const day = new URL(request.url).searchParams.get("day") ?? "";
  if (!builtUpDayWindow(day)) return json({ error: "invalid_day" }, 400);
  return json(await store.markBuiltUpDay(day, builtUpKm), 200);
}
